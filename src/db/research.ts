/**
 * Research dataset import (DS-02). The archive is parsed in the browser; only whitelisted JSON
 * files are decompressed, paths are validated, sizes are capped, and nothing is executed.
 */
import { unzipSync } from 'fflate';
import { z } from 'zod';
import type { MechanicFamily, MechanicTag, ResearchDatasetInfo, ResearchEntry } from '@/domain/types';
import { ARCHETYPES } from '@/domain/types';
import { getDb, type StudioDB } from './db';
import { sha256Hex } from '@/domain/snapshot';
import { nowIso } from '@/domain/ids';
import { stableStringify } from '@/domain/validation';

export const RESEARCH_LIMITS = {
  maxArchiveBytes: 200 * 1024 * 1024,
  maxFileBytes: 150 * 1024 * 1024,
  maxTotalBytes: 400 * 1024 * 1024,
  maxEntries: 20000,
  maxZipEntries: 5000,
};

const WANTED = {
  master: 'data/master_research_library.json',
  families: 'data/mechanic_families.json',
  categories: 'data/mechanic_categories.json',
  archetypes: 'data/archetype_index.json',
  sources: 'data/research_sources.json',
  manifest: 'manifest.json',
} as const;
type WantedKey = keyof typeof WANTED;

export class ResearchImportError extends Error {}

export function isUnsafeZipPath(name: string): boolean {
  if (!name || name.length > 500) return true;
  if (name.includes('\0')) return true;
  const n = name.replace(/\\/g, '/');
  if (n.startsWith('/') || /^[a-zA-Z]:/.test(n)) return true;
  return n.split('/').some((seg) => seg === '..');
}

function matchWanted(name: string): WantedKey | null {
  const n = name.replace(/\\/g, '/');
  for (const [k, suffix] of Object.entries(WANTED) as [WantedKey, string][]) {
    // Accept files at the archive root or under one top-level folder.
    if (n === suffix) return k;
    const parts = n.split('/');
    if (parts.length === suffix.split('/').length + 1 && n.endsWith(`/${suffix}`)) return k;
  }
  return null;
}

export interface ParsedResearch {
  sourceLabel: string;
  master: { meta: Record<string, unknown>; entries: ResearchEntry[] };
  masterText: string;
  families: MechanicFamily[];
  tags: MechanicTag[];
  categories: Record<string, string>;
  archetypeIndex?: Record<string, { primary: string[]; secondary: string[] }>;
  sources?: unknown[];
  manifest?: Record<string, unknown>;
  ignoredFiles: number;
  unsafeFiles: string[];
}

/** Parse "['a', 'b']" style strings (the archive stores some family fields as Python repr). */
export function parseListish(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String);
  if (typeof v !== 'string') return [];
  const s = v.trim();
  if (!s.startsWith('[')) return s ? [s] : [];
  try {
    const j = JSON.parse(s);
    if (Array.isArray(j)) return j.map(String);
  } catch {
    /* fall through */
  }
  const out: string[] = [];
  const re = /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push((m[1] ?? m[2] ?? '').replace(/\\'/g, "'"));
  return out;
}

function normalizeFamily(f: Record<string, unknown>): MechanicFamily {
  const ids = parseListish(f.related_research_ids);
  return {
    id: String(f.id),
    name: String(f.name ?? f.id),
    description: String(f.description ?? ''),
    archetypes: parseListish(f.archetypes),
    related_research_ids: ids,
    member_count: Number.parseInt(String(f.member_count ?? ids.length), 10) || ids.length,
    trigger_patterns: parseListish(f.trigger_patterns),
    effect_patterns: parseListish(f.effect_patterns),
    implementation_complexity: String(f.implementation_complexity ?? ''),
    design_notes: String(f.design_notes ?? ''),
    fact_basis: f.fact_basis ? String(f.fact_basis) : undefined,
    origin: 'research',
  };
}

const decoder = new TextDecoder('utf-8');

/** Minimal structural schema for research entries (the archive's JSON Schema is stricter). */
const entrySchema = z
  .object({
    id: z.string().regex(/^(gw2|ror):[a-z0-9-]+(:[a-z0-9-]+)+$/),
    original_name: z.string().min(1),
    source_game: z.enum(['GW2', 'RoR']),
    profession: z.string(),
    specialization: z.string().nullable(),
    content_type: z.string(),
    kind: z.enum(['active', 'passive']),
    description: z.string(),
    source_description: z.string().nullable().optional(),
    primary_archetype: z.enum(ARCHETYPES),
    secondary_archetypes: z.array(z.enum(ARCHETYPES)),
    classification_rationale: z.string(),
    mechanic_tags: z.array(z.string()),
    mechanic_families: z.array(z.string()),
    source_urls: z.array(z.string()),
    retrieved_at: z.string(),
    source_version: z.string(),
    verification_status: z.string(),
    research_status: z.string(),
    design_status: z.string(),
  })
  .passthrough();

export function parseResearchFiles(files: Partial<Record<WantedKey, string>>, sourceLabel: string, extras: { ignoredFiles?: number; unsafeFiles?: string[] } = {}): ParsedResearch {
  if (!files.master) throw new ResearchImportError('The archive does not contain data/master_research_library.json.');
  let master: unknown;
  try {
    master = JSON.parse(files.master);
  } catch (e) {
    throw new ResearchImportError(`master_research_library.json is not valid JSON: ${(e as Error).message}`);
  }
  if (!master || typeof master !== 'object' || !Array.isArray((master as { entries?: unknown }).entries))
    throw new ResearchImportError('master_research_library.json must be an object with "meta" and "entries".');
  const m = master as { meta?: Record<string, unknown>; entries: ResearchEntry[] };
  if (m.entries.length > RESEARCH_LIMITS.maxEntries) throw new ResearchImportError(`Too many research entries (${m.entries.length}).`);

  let families: MechanicFamily[] = [];
  if (files.families) {
    const fj = JSON.parse(files.families) as { families?: Record<string, unknown>[] };
    families = (fj.families ?? []).map(normalizeFamily);
  }
  let tags: MechanicTag[] = [];
  let categories: Record<string, string> = {};
  if (files.categories) {
    const cj = JSON.parse(files.categories) as { categories?: Record<string, string>; tags?: MechanicTag[] };
    categories = cj.categories ?? {};
    tags = (cj.tags ?? []).map((t) => ({ id: t.id, category: t.category, label: t.label, definition: t.definition, aliases: t.aliases }));
  }
  let archetypeIndex: ParsedResearch['archetypeIndex'];
  if (files.archetypes) {
    const aj = JSON.parse(files.archetypes) as { archetypes?: Record<string, { primary: string[]; secondary: string[] }> };
    archetypeIndex = aj.archetypes;
  }
  const sources = files.sources ? (JSON.parse(files.sources) as { sources?: unknown[] }).sources : undefined;
  const manifest = files.manifest ? (JSON.parse(files.manifest) as Record<string, unknown>) : undefined;
  return {
    sourceLabel,
    master: { meta: m.meta ?? {}, entries: m.entries },
    masterText: files.master,
    families,
    tags,
    categories,
    archetypeIndex,
    sources,
    manifest,
    ignoredFiles: extras.ignoredFiles ?? 0,
    unsafeFiles: extras.unsafeFiles ?? [],
  };
}

/** Parse a research ZIP (or a bare master JSON file). */
export function parseResearchArchive(bytes: Uint8Array, fileName: string): ParsedResearch {
  if (bytes.byteLength > RESEARCH_LIMITS.maxArchiveBytes) throw new ResearchImportError('Archive is larger than the 200 MB import limit.');
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!isZip) {
    const text = decoder.decode(bytes);
    return parseResearchFiles({ master: text }, fileName);
  }
  const unsafe: string[] = [];
  let ignored = 0;
  let total = 0;
  let count = 0;
  const picked = new Map<string, WantedKey>();
  let out: Record<string, Uint8Array>;
  try {
    out = unzipSync(bytes, {
      filter(f) {
        count++;
        if (count > RESEARCH_LIMITS.maxZipEntries) throw new ResearchImportError('Archive contains too many files.');
        if (isUnsafeZipPath(f.name)) {
          unsafe.push(f.name);
          return false;
        }
        const k = matchWanted(f.name);
        if (!k || [...picked.values()].includes(k)) {
          ignored++;
          return false;
        }
        if (f.originalSize > RESEARCH_LIMITS.maxFileBytes) throw new ResearchImportError(`${f.name} is larger than the per-file limit.`);
        total += f.originalSize;
        if (total > RESEARCH_LIMITS.maxTotalBytes) throw new ResearchImportError('Archive expands beyond the size limit.');
        picked.set(f.name, k);
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ResearchImportError) throw e;
    throw new ResearchImportError(`Could not read ZIP archive: ${(e as Error).message}`);
  }
  const files: Partial<Record<WantedKey, string>> = {};
  for (const [name, data] of Object.entries(out)) {
    const k = picked.get(name);
    if (k) files[k] = decoder.decode(data);
  }
  return parseResearchFiles(files, fileName, { ignoredFiles: ignored, unsafeFiles: unsafe });
}

export interface ResearchValidation {
  ok: boolean;
  recordCount: number;
  errors: { id: string | null; message: string }[];
  duplicateIds: string[];
  familyCount: number;
  tagCount: number;
  unknownTagRefs: number;
  unknownFamilyRefs: number;
  unresolvedArchetypeRefs: number;
  unknownNumbersAsZero: number;
  bySource: Record<string, number>;
  byKind: Record<string, number>;
  conflicts: number;
}

/** Detects unknown values encoded as zero (value 0 with status unknown) — must never happen. */
function countZeroUnknown(o: unknown): number {
  let n = 0;
  const walk = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') {
      const r = x as Record<string, unknown>;
      if ('value' in r && 'status' in r && r.status === 'unknown' && r.value === 0) n++;
      Object.values(r).forEach(walk);
    }
  };
  walk(o);
  return n;
}

export function validateResearch(p: ParsedResearch): ResearchValidation {
  const errors: { id: string | null; message: string }[] = [];
  const seen = new Set<string>();
  const dups: string[] = [];
  const bySource: Record<string, number> = {};
  const byKind: Record<string, number> = {};
  let conflicts = 0;
  let zeroUnknown = 0;
  for (const e of p.master.entries) {
    const r = entrySchema.safeParse(e);
    if (!r.success) errors.push({ id: typeof (e as { id?: unknown })?.id === 'string' ? (e as { id: string }).id : null, message: r.error.issues.slice(0, 2).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
    if (seen.has(e.id)) dups.push(e.id);
    seen.add(e.id);
    bySource[e.source_game] = (bySource[e.source_game] ?? 0) + 1;
    byKind[e.kind] = (byKind[e.kind] ?? 0) + 1;
    if (e.verification_status === 'conflict') conflicts++;
    zeroUnknown += countZeroUnknown(e.active) + countZeroUnknown(e.passive);
  }
  const tagIds = new Set(p.tags.map((t) => t.id));
  const famIds = new Set(p.families.map((f) => f.id));
  let unknownTagRefs = 0;
  let unknownFamilyRefs = 0;
  if (tagIds.size) for (const e of p.master.entries) for (const t of e.mechanic_tags ?? []) if (!tagIds.has(t)) unknownTagRefs++;
  if (famIds.size) for (const e of p.master.entries) for (const f of e.mechanic_families ?? []) if (!famIds.has(f)) unknownFamilyRefs++;
  let unresolvedArchetypeRefs = 0;
  for (const a of Object.values(p.archetypeIndex ?? {})) for (const id of [...(a.primary ?? []), ...(a.secondary ?? [])]) if (!seen.has(id)) unresolvedArchetypeRefs++;
  for (const f of p.families) for (const id of f.related_research_ids) if (!seen.has(id)) unresolvedArchetypeRefs++;
  return {
    ok: errors.length === 0 && dups.length === 0 && p.master.entries.length > 0,
    recordCount: p.master.entries.length,
    errors: errors.slice(0, 200),
    duplicateIds: dups,
    familyCount: p.families.length,
    tagCount: p.tags.length,
    unknownTagRefs,
    unknownFamilyRefs,
    unresolvedArchetypeRefs,
    unknownNumbersAsZero: zeroUnknown,
    bySource,
    byKind,
    conflicts,
  };
}

export interface ResearchDiff {
  added: string[];
  changed: string[];
  removed: string[];
  unchanged: number;
  annotationsPreserved: number;
  annotationsOnRemoved: number;
  designRefsToRemoved: number;
}

export async function diffResearch(p: ParsedResearch, db: StudioDB = getDb()): Promise<ResearchDiff> {
  const current = await db.research.toArray();
  const cur = new Map(current.filter((e) => !e._retired).map((e) => [e.id, e]));
  const incoming = new Map(p.master.entries.map((e) => [e.id, e]));
  const added: string[] = [];
  const changed: string[] = [];
  let unchanged = 0;
  for (const [id, e] of incoming) {
    const c = cur.get(id);
    if (!c) added.push(id);
    else if (stableStringify({ ...c, _retired: undefined }) !== stableStringify(e)) changed.push(id);
    else unchanged++;
  }
  const removed = [...cur.keys()].filter((id) => !incoming.has(id));
  const removedSet = new Set(removed);
  const anns = await db.annotations.toArray();
  const abilities = await db.abilities.toArray();
  const passives = await db.passives.toArray();
  const designRefs = [...abilities, ...passives].flatMap((x) => x.sourceResearchIds).filter((id) => removedSet.has(id)).length;
  return {
    added,
    changed,
    removed,
    unchanged,
    annotationsPreserved: anns.filter((a) => incoming.has(a.id)).length,
    annotationsOnRemoved: anns.filter((a) => removedSet.has(a.id)).length,
    designRefsToRemoved: designRefs,
  };
}

/**
 * Apply a validated research import in ONE transaction. Annotations are never touched.
 * Records removed by the new version are kept, flagged `_retired`, so historical design
 * references and annotations still resolve.
 */
export async function applyResearchImport(p: ParsedResearch, db: StudioDB = getDb()): Promise<ResearchDatasetInfo> {
  const v = validateResearch(p);
  if (!v.ok) throw new ResearchImportError(`Research data failed validation: ${v.errors[0]?.message ?? (v.duplicateIds.length ? 'duplicate ids' : 'no records')}`);
  const hash = await sha256Hex(p.masterText);
  const info: ResearchDatasetInfo = {
    key: 'current',
    name: String(p.manifest?.name ?? 'mini-rvr-research'),
    schemaVersion: String(p.master.meta.schema_version ?? p.manifest?.schema_version ?? 'unknown'),
    generatedAt: String(p.master.meta.generated_at ?? p.manifest?.generated_at ?? ''),
    gw2Build: typeof p.master.meta.gw2_build === 'number' ? p.master.meta.gw2_build : null,
    recordCount: p.master.entries.length,
    contentHash: hash,
    importedAt: nowIso(),
    sourceLabel: p.sourceLabel,
    categories: p.categories,
    totals: (p.manifest?.totals as Record<string, unknown>) ?? undefined,
    archetypeIndex: p.archetypeIndex,
    sources: p.sources,
  };
  await db.transaction('rw', [db.research, db.researchInfo, db.tags, db.families], async () => {
    const incoming = new Set(p.master.entries.map((e) => e.id));
    const old = await db.research.toArray();
    const retired = old.filter((e) => !incoming.has(e.id)).map((e) => ({ ...e, _retired: true }));
    await db.research.clear();
    await db.research.bulkPut(p.master.entries);
    if (retired.length) await db.research.bulkPut(retired);
    if (p.tags.length) {
      await db.tags.clear();
      await db.tags.bulkPut(p.tags);
    }
    if (p.families.length) {
      await db.families.where('origin').equals('research').delete();
      await db.families.bulkPut(p.families);
    }
    await db.researchInfo.put(info);
  });
  return info;
}

export async function researchInfo(db: StudioDB = getDb()): Promise<ResearchDatasetInfo | undefined> {
  return db.researchInfo.get('current');
}
