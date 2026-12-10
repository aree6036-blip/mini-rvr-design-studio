/**
 * Import of exported designs (DS-12 §19.1, §19.2).
 *
 * Pipeline: parseImportFile (safe, no DB) -> buildImportPreview (classifies every record against
 * the workspace) -> choices per record (skip / update / create independent variant / compare in
 * the UI) -> applyImport (ONE repo write() transaction, so it is atomic and undoable).
 * Full backups and research archives are detected here and delegated to their existing flows.
 */
import { unzipSync } from 'fflate';
import type { z } from 'zod';
import { getDb, type StudioDB } from './db';
import { LockedDesignError, write } from './repo';
import { BACKUP_FORMAT } from './workspace';
import { isUnsafeZipPath } from './research';
import { ENTITY_SCHEMAS, rulesSchema, validateRecords } from '@/domain/schemas';
import { PACKAGE_FORMAT, parseEnvelopeShell, manifestSchema, collapseQuantityChanges, type Envelope } from '@/domain/export';
import { deepDiff, sha256Hex, type PropertyChange } from '@/domain/snapshot';
import { newId, nowIso } from '@/domain/ids';
import { stableStringify } from '@/domain/validation';
import type { Id, ImportExportRecord } from '@/domain/types';

export const IMPORT_LIMITS = {
  maxFileBytes: 200 * 1024 * 1024,
  maxJsonBytes: 60 * 1024 * 1024,
  maxZipEntries: 300,
  maxEntryBytes: 40 * 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
};
export type ImportLimits = typeof IMPORT_LIMITS;

export class TransferImportError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'TransferImportError';
  }
}

const EXECUTABLE_EXT = /\.(exe|dll|bat|cmd|com|scr|msi|ps1|psm1|vbs|vbe|js|mjs|cjs|jar|sh|bash|zsh|app|apk|bin|so|dylib|lnk|reg|hta|wsf|py|pl|rb|php|zip|7z|rar|gz|tar)$/i;
const ALLOWED_EXT = /\.(json|md|csv|txt)$/i;
/** Bundled class/mastery icon assets of a package (ICON-05): only checksum-verified, never rendered or stored on import. */
const PACKAGE_ICON = /(^|\/)icons\/(classes|masteries(\/[a-z]+)?)\/[a-z]+\.svg$/;
const UNSAFE_SVG = /<\s*(script|foreignObject|iframe|image|use|style|animate|set)\b|\bon[a-z]+\s*=|javascript:|<!(ENTITY|DOCTYPE)|<\?xml-stylesheet/i;
const allowedEntry = (name: string): boolean => ALLOWED_EXT.test(name) || PACKAGE_ICON.test(name);

function looksExecutable(b: Uint8Array): boolean {
  if (b.length < 4) return false;
  if (b[0] === 0x4d && b[1] === 0x5a) return true; // MZ (PE)
  if (b[0] === 0x7f && b[1] === 0x45 && b[2] === 0x4c && b[3] === 0x46) return true; // ELF
  if (b[0] === 0x23 && b[1] === 0x21) return true; // #! script
  if ((b[0] === 0xcf || b[0] === 0xce) && b[1] === 0xfa && b[2] === 0xed && b[3] === 0xfe) return true; // Mach-O
  return false;
}

export type ImportTable = 'abilities' | 'passives' | 'weapons' | 'classes' | 'builds' | 'scenarios' | 'targets' | 'rules';
export type ImportKind = 'abilities' | 'passives' | 'weapons' | 'class' | 'class_bundle' | 'class_package' | 'balance_config' | 'backup' | 'research';

export interface RawTableRecords {
  table: ImportTable;
  records: unknown[];
}

export interface ParsedImport {
  kind: ImportKind;
  fileName: string;
  /** Description of where the data came from (exported class, snapshot, time). */
  origin: string;
  tables: RawTableRecords[];
  warnings: string[];
  /** Raw JSON (backups) or bytes (research) for delegated flows. */
  backup?: unknown;
  bytes?: Uint8Array;
}

const decoder = new TextDecoder('utf-8', { fatal: true });
const decode = (b: Uint8Array): string => {
  try {
    return decoder.decode(b);
  } catch {
    throw new TransferImportError('A file is not valid UTF-8 text.');
  }
};

function parseJson(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new TransferImportError(`${what} is not valid JSON: ${(e as Error).message}`);
  }
}

const isResearchMaster = (name: string) => /(^|\/)data\/master_research_library\.json$/.test(name.replace(/\\/g, '/'));

/** Inspect a ZIP without decompressing: reject unsafe paths, executables and oversize content. */
export function inspectZip(bytes: Uint8Array, limits: ImportLimits = IMPORT_LIMITS, opts: { research?: boolean } = {}): { name: string; size: number }[] {
  const entries: { name: string; size: number }[] = [];
  let total = 0;
  try {
    unzipSync(bytes, {
      filter(f) {
        entries.push({ name: f.name, size: f.originalSize });
        return false;
      },
    });
  } catch (e) {
    throw new TransferImportError(`Could not read ZIP archive: ${(e as Error).message}`);
  }
  if (entries.length > limits.maxZipEntries) throw new TransferImportError(`The archive contains too many files (${entries.length}; limit ${limits.maxZipEntries}).`);
  for (const e of entries) {
    if (isUnsafeZipPath(e.name)) throw new TransferImportError(`Unsafe path in archive: "${e.name}". Import rejected.`);
    if (e.name.endsWith('/') || opts.research) continue;
    if (EXECUTABLE_EXT.test(e.name)) throw new TransferImportError(`The archive contains an executable or nested archive ("${e.name}"). Import rejected.`);
    if (e.size > limits.maxEntryBytes) throw new TransferImportError(`"${e.name}" is larger than the per-file limit.`);
    total += e.size;
  }
  if (total > limits.maxTotalBytes) throw new TransferImportError('The archive expands beyond the total size limit.');
  return entries;
}

function looksLikeResearch(bytes: Uint8Array): boolean {
  const names: string[] = [];
  try {
    unzipSync(bytes, { filter: (f) => (names.push(f.name), false) });
  } catch {
    return false;
  }
  return names.some(isResearchMaster);
}

function readZipFiles(bytes: Uint8Array, entries: { name: string }[], limits: ImportLimits): Record<string, string> {
  const wanted = new Set(entries.filter((e) => !e.name.endsWith('/') && allowedEntry(e.name)).map((e) => e.name));
  const ignored = entries.filter((e) => !e.name.endsWith('/') && !allowedEntry(e.name));
  if (ignored.length) throw new TransferImportError(`The archive contains unexpected file types ("${ignored[0]!.name}"). Only JSON, Markdown, CSV and text files are accepted.`);
  const raw = unzipSync(bytes, { filter: (f) => wanted.has(f.name) });
  const out: Record<string, string> = {};
  let total = 0;
  for (const [name, data] of Object.entries(raw)) {
    total += data.length;
    if (data.length > limits.maxEntryBytes || total > limits.maxTotalBytes) throw new TransferImportError('The archive expands beyond the size limit.');
    if (looksExecutable(data)) throw new TransferImportError(`"${name}" contains executable content. Import rejected.`);
    const text = decode(data);
    if (PACKAGE_ICON.test(name) && UNSAFE_SVG.test(text)) throw new TransferImportError(`"${name}" contains active SVG content. Import rejected.`);
    out[name] = text;
  }
  return out;
}

async function verifyManifest(files: Record<string, string>, prefix: string): Promise<string[]> {
  const mtext = files[`${prefix}manifest.json`];
  if (!mtext) throw new TransferImportError('The package has no manifest.json.');
  const m = manifestSchema.safeParse(parseJson(mtext, 'manifest.json'));
  if (!m.success) throw new TransferImportError(`manifest.json is invalid: ${m.error.issues[0]?.path.join('.')}: ${m.error.issues[0]?.message}`);
  const warnings: string[] = [];
  for (const f of m.data.files) {
    const t = files[`${prefix}${f.path}`];
    if (t === undefined) throw new TransferImportError(`The package is missing ${f.path} listed in its manifest.`);
    if ((await sha256Hex(t)) !== f.sha256) throw new TransferImportError(`${f.path} does not match its manifest checksum: the package was modified or is corrupt.`);
  }
  return warnings;
}

function envelopeTables(env: Envelope): RawTableRecords[] {
  const d = env.data as Record<string, unknown>;
  const arr = (x: unknown) => (Array.isArray(x) ? x : []);
  switch (env.kind) {
    case 'abilities':
      return [{ table: 'abilities', records: arr(d.abilities) }];
    case 'passives':
      return [{ table: 'passives', records: arr(d.passives) }];
    case 'weapons':
      return [{ table: 'weapons', records: arr(d.weapons) }];
    case 'class':
      return [{ table: 'classes', records: d.class ? [d.class] : [] }, { table: 'builds', records: arr(d.builds) }];
    case 'class_bundle':
      return [
        { table: 'abilities', records: arr(d.abilities) },
        { table: 'passives', records: arr(d.passives) },
        { table: 'weapons', records: arr(d.weapons) },
        { table: 'classes', records: d.class ? [d.class] : [] },
        { table: 'builds', records: arr(d.builds) },
        { table: 'rules', records: d.rules ? [d.rules] : [] },
        { table: 'scenarios', records: arr(d.scenarios) },
        { table: 'targets', records: arr(d.balanceTargets) },
      ];
    case 'balance_config':
      return [
        { table: 'rules', records: d.rules ? [d.rules] : [] },
        { table: 'scenarios', records: arr(d.scenarios) },
        { table: 'targets', records: arr(d.balanceTargets) },
      ];
    default:
      throw new TransferImportError(`"${env.kind}" files are handoff documents for coding agents and cannot be imported into the studio.`);
  }
}

const originOf = (env: Envelope) => `${env.kind} export from ${env.exportedAt}${env.source.snapshotId ? ` (snapshot ${env.source.snapshotId})` : ''}`;

export async function parseImportFile(bytes: Uint8Array, fileName: string, limits: ImportLimits = IMPORT_LIMITS): Promise<ParsedImport> {
  if (bytes.byteLength === 0) throw new TransferImportError('The file is empty.');
  if (bytes.byteLength > limits.maxFileBytes) throw new TransferImportError(`The file is larger than the ${Math.round(limits.maxFileBytes / 1048576)} MB import limit.`);
  if (looksExecutable(bytes) && !(bytes[0] === 0x50 && bytes[1] === 0x4b)) throw new TransferImportError('The file looks like an executable program, not a design export. Import rejected.');
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (isZip) {
    // Research archives legitimately ship generator scripts; the research importer reads only whitelisted JSON files and never executes anything.
    const isResearch = looksLikeResearch(bytes);
    const entries = inspectZip(bytes, limits, { research: isResearch });
    if (isResearch) return { kind: 'research', fileName, origin: 'research archive', tables: [], warnings: [], bytes };
    const files = readZipFiles(bytes, entries, limits);
    const manifestPath = Object.keys(files).find((n) => /(^|\/)manifest\.json$/.test(n) && n.split('/').length <= 2);
    if (!manifestPath) throw new TransferImportError('Unrecognized archive: no manifest.json (class implementation package) and no research library.');
    const prefix = manifestPath.slice(0, manifestPath.length - 'manifest.json'.length);
    const mj = parseJson(files[manifestPath]!, 'manifest.json') as { format?: string };
    if (mj.format !== PACKAGE_FORMAT) throw new TransferImportError('Unrecognized archive: manifest.json is not a Mini RvR class package manifest.');
    const warnings = await verifyManifest(files, prefix);
    const tables: RawTableRecords[] = [];
    let source = 'class package';
    let hasClass = false;
    for (const name of ['class.json', 'abilities.json', 'passives.json', 'weapons.json', 'combat_rules.json']) {
      const t = files[`${prefix}${name}`];
      if (t === undefined) {
        warnings.push(`${name} is missing from the package.`);
        continue;
      }
      const env = parseEnvelopeShell(parseJson(t, name));
      if (!env.ok) throw new TransferImportError(`${name}: ${env.errors[0]}`);
      if (name === 'class.json') {
        hasClass = true;
        source = `class package from ${env.envelope.exportedAt}`;
      }
      tables.push(...envelopeTables(env.envelope));
    }
    if (!hasClass) throw new TransferImportError('The package has no class.json.');
    return { kind: 'class_package', fileName, origin: source, tables, warnings };
  }
  const text = decode(bytes);
  const json = parseJson(text, fileName);
  if (!json || typeof json !== 'object') throw new TransferImportError('The file is not a JSON object.');
  const obj = json as Record<string, unknown>;
  if (obj.format === BACKUP_FORMAT) return { kind: 'backup', fileName, origin: 'complete project backup', tables: [], warnings: [], backup: json };
  if (Array.isArray(obj.entries) && obj.meta) return { kind: 'research', fileName, origin: 'research library JSON', tables: [], warnings: [], bytes };
  const env = parseEnvelopeShell(json);
  if (!env.ok) throw new TransferImportError(env.errors[0] ?? 'Unrecognized file.');
  return { kind: env.envelope.kind as ImportKind, fileName, origin: originOf(env.envelope), tables: envelopeTables(env.envelope), warnings: [] };
}

// ---------------------------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------------------------

export type ImportChoice = 'skip' | 'update' | 'variant' | 'create';
export type PlanState = 'new' | 'unchanged' | 'changed' | 'conflict';

export interface ImportPlan {
  key: string;
  table: ImportTable;
  id: Id;
  name: string;
  entityKind: string;
  incoming: Record<string, unknown>;
  local: Record<string, unknown> | null;
  state: PlanState;
  reasons: string[];
  lockedLocal: boolean;
  /** References that exist neither locally nor in the file (hard: class slots, weapon slots, build class). */
  missingDeps: string[];
  /** Soft missing references (passive targets, compatibility lists): warnings only. */
  softMissing: string[];
  diff: PropertyChange[];
  allowed: ImportChoice[];
  choice: ImportChoice;
}

export interface InvalidRecord {
  table: ImportTable;
  id: string | null;
  message: string;
}

export interface ImportPreview {
  parsed: ParsedImport;
  plans: ImportPlan[];
  invalid: InvalidRecord[];
  warnings: string[];
}

const SCHEMA_FOR: Record<ImportTable, z.ZodType> = {
  abilities: ENTITY_SCHEMAS.abilities,
  passives: ENTITY_SCHEMAS.passives,
  weapons: ENTITY_SCHEMAS.weapons,
  classes: ENTITY_SCHEMAS.classes,
  builds: ENTITY_SCHEMAS.builds,
  scenarios: ENTITY_SCHEMAS.scenarios,
  targets: ENTITY_SCHEMAS.targets,
  rules: rulesSchema,
};
const PREFIX: Record<ImportTable, string> = { abilities: 'abl', passives: 'psv', weapons: 'wpn', classes: 'cls', builds: 'bld', scenarios: 'scn', targets: 'tgt', rules: 'rul' };
const KIND_LABEL: Record<ImportTable, string> = { abilities: 'ability', passives: 'passive', weapons: 'weapon set', classes: 'class', builds: 'player build', scenarios: 'scenario', targets: 'balance target', rules: 'combat rules' };
const TABLE_ORDER: ImportTable[] = ['abilities', 'passives', 'weapons', 'classes', 'builds', 'scenarios', 'targets', 'rules'];
const IGNORED_FOR_EQUALITY = ['updatedAt', 'createdAt', 'revision', 'changeNote'];
const LOCKED = new Set(['approved', 'implemented']);

const stripVolatile = (r: Record<string, unknown>) => Object.fromEntries(Object.entries(r).filter(([k]) => !IGNORED_FOR_EQUALITY.includes(k)));
const nameOf = (table: ImportTable, r: Record<string, unknown>): string => String(table === 'targets' ? r.label : table === 'rules' ? 'Global combat rules' : r.name ?? r.id);

function hardRefs(table: ImportTable, r: Record<string, unknown>): { id: string; tables: ImportTable[] }[] {
  const out: { id: string; tables: ImportTable[] }[] = [];
  if (table === 'classes') {
    for (const id of (r.baseAbilityIds as (string | null)[]) ?? []) if (id) out.push({ id, tables: ['abilities'] });
    for (const p of (r.masteryPaths as { nodes: { refId: string | null; slotType: string }[] }[]) ?? [])
      for (const n of p.nodes) if (n.refId) out.push({ id: n.refId, tables: [n.slotType === 'active' ? 'abilities' : 'passives'] });
  } else if (table === 'weapons') {
    for (const id of (r.abilityIds as (string | null)[]) ?? []) if (id) out.push({ id, tables: ['abilities'] });
  } else if (table === 'builds') out.push({ id: String(r.classId), tables: ['classes'] });
  return out;
}

function softRefs(table: ImportTable, r: Record<string, unknown>): { id: string; tables: ImportTable[] }[] {
  const out: { id: string; tables: ImportTable[] }[] = [];
  if (table === 'passives')
    for (const rule of (r.rules as { trigger: { abilityIds: string[] }; modifiers: { targetAbilityIds: string[] }[] }[]) ?? []) {
      for (const id of rule.trigger.abilityIds) out.push({ id, tables: ['abilities'] });
      for (const m of rule.modifiers) for (const id of m.targetAbilityIds) out.push({ id, tables: ['abilities'] });
    }
  if (table === 'weapons') for (const id of (r.compatibleClassIds as string[]) ?? []) out.push({ id, tables: ['classes'] });
  if (table === 'builds') {
    for (const id of [...((r.selectedBaseAbilityIds as string[]) ?? []), ...((r.equippedMasteryActiveIds as string[]) ?? [])]) out.push({ id, tables: ['abilities'] });
    for (const id of (r.weaponSetIds as (string | null)[]) ?? []) if (id) out.push({ id, tables: ['weapons'] });
  }
  return out;
}

export async function buildImportPreview(parsed: ParsedImport, db: StudioDB = getDb()): Promise<ImportPreview> {
  const invalid: InvalidRecord[] = [];
  const plans: ImportPlan[] = [];
  const valid: Record<ImportTable, Record<string, unknown>[]> = { abilities: [], passives: [], weapons: [], classes: [], builds: [], scenarios: [], targets: [], rules: [] };
  for (const t of parsed.tables) {
    const { valid: ok, errors } = validateRecords(SCHEMA_FOR[t.table], t.records);
    valid[t.table].push(...(ok as Record<string, unknown>[]));
    for (const e of errors) invalid.push({ table: t.table, id: e.id, message: e.message });
  }
  const local: Record<ImportTable, Map<string, Record<string, unknown>>> = {} as never;
  for (const t of TABLE_ORDER) local[t] = new Map(((await db.table(t).toArray()) as Record<string, unknown>[]).map((r) => [String(r.id), r]));
  const exists = (id: string, tables: ImportTable[]) => tables.some((t) => local[t].has(id) || valid[t].some((r) => r.id === id));

  const seen = new Set<string>();
  for (const table of TABLE_ORDER) {
    for (const rec of valid[table]) {
      const id = String(rec.id);
      const key = `${table}:${id}`;
      if (seen.has(key)) {
        invalid.push({ table, id, message: 'Duplicate id within the import file.' });
        continue;
      }
      seen.add(key);
      const loc = local[table].get(id) ?? null;
      const reasons: string[] = [];
      let state: PlanState;
      let diff: PropertyChange[] = [];
      const lockedLocal = !!loc && LOCKED.has(String(loc.status));
      if (!loc) state = 'new';
      else if (stableStringify(stripVolatile(loc)) === stableStringify(stripVolatile(rec))) state = 'unchanged';
      else {
        diff = collapseQuantityChanges(loc, rec, deepDiff(loc, rec));
        const incomingNewer = Number(rec.revision) > Number(loc.revision);
        if (lockedLocal) {
          state = 'conflict';
          reasons.push('The local record is approved/locked and cannot be overwritten.');
        } else if (!incomingNewer) {
          state = 'conflict';
          reasons.push(`Same id with different content, and the local revision (${String(loc.revision)}) is not older than the imported one (${String(rec.revision)}).`);
        } else state = 'changed';
      }
      const missingDeps = [...new Set(hardRefs(table, rec).filter((r) => !exists(r.id, r.tables)).map((r) => r.id))];
      const softMissing = [...new Set(softRefs(table, rec).filter((r) => !exists(r.id, r.tables)).map((r) => r.id))];
      if (missingDeps.length) reasons.push(`Missing dependencies: ${missingDeps.join(', ')}.`);
      const allowed: ImportChoice[] =
        state === 'new' ? ['create', 'skip'] : state === 'unchanged' ? ['skip', ...(table === 'rules' ? [] : (['variant'] as ImportChoice[]))] : ['skip', ...(lockedLocal ? [] : (['update'] as ImportChoice[])), ...(table === 'rules' ? [] : (['variant'] as ImportChoice[]))];
      const choice: ImportChoice = missingDeps.length ? 'skip' : state === 'new' ? 'create' : state === 'changed' ? 'update' : 'skip';
      plans.push({ key, table, id, name: nameOf(table, rec), entityKind: KIND_LABEL[table], incoming: rec, local: loc, state, reasons, lockedLocal, missingDeps, softMissing, diff, allowed, choice });
    }
  }
  const warnings = [...parsed.warnings];
  if (plans.some((p) => p.softMissing.length)) warnings.push('Some records reference abilities, weapons or classes that are not in the workspace or file; those references stay inactive.');
  return { parsed, plans, invalid, warnings };
}

/** Problems that prevent applying the current choices (shown next to the Apply button). */
export function choiceProblems(preview: ImportPreview): string[] {
  const out: string[] = [];
  const chosen = preview.plans.filter((p) => p.choice !== 'skip');
  for (const p of chosen) {
    if (!p.allowed.includes(p.choice)) out.push(`${p.entityKind} "${p.name}": the choice "${p.choice}" is not allowed.`);
    if (p.missingDeps.length) out.push(`${p.entityKind} "${p.name}" has missing dependencies (${p.missingDeps.join(', ')}); choose Skip.`);
  }
  // A chosen record must not depend on an incoming record that is skipped and absent locally.
  const incomingIds = new Map(preview.plans.map((p) => [p.id, p]));
  for (const p of chosen) {
    for (const r of hardRefs(p.table, p.incoming)) {
      const dep = incomingIds.get(r.id);
      if (dep && dep.choice === 'skip' && !dep.local) out.push(`${p.entityKind} "${p.name}" needs "${dep.name}", which is skipped and does not exist in this workspace.`);
    }
  }
  return [...new Set(out)];
}

// ---------------------------------------------------------------------------------------------
// Apply
// ---------------------------------------------------------------------------------------------

function walkIds(v: unknown, out: string[], root = true): void {
  if (Array.isArray(v)) v.forEach((x) => walkIds(x, out, false));
  else if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (!root && typeof o.id === 'string') out.push(o.id);
    for (const x of Object.values(o)) walkIds(x, out, false);
  }
}

/** Replace every id (values and object keys such as passive toggles) according to the map. */
export function remapIds<T>(v: T, map: Map<string, string>): T {
  const go = (x: unknown): unknown => {
    if (typeof x === 'string') return map.get(x) ?? x;
    if (Array.isArray(x)) return x.map(go);
    if (x && typeof x === 'object') return Object.fromEntries(Object.entries(x as Record<string, unknown>).map(([k, val]) => [map.get(k) ?? k, go(val)]));
    return x;
  };
  return go(v) as T;
}

export interface ImportResult {
  created: number;
  updated: number;
  variants: number;
  skipped: number;
  idMap: Record<string, string>;
}

function prefixOf(id: string, fallback: string): string {
  const i = id.indexOf('_');
  return i > 0 && i < 8 ? id.slice(0, i) : fallback;
}

/**
 * Apply the chosen actions in ONE transaction. Any error (locked record, invalid choice, write
 * failure) rolls everything back. Undoable with Ctrl+Z as one step.
 */
export async function applyImport(preview: ImportPreview, db: StudioDB = getDb()): Promise<ImportResult> {
  const problems = choiceProblems(preview);
  if (problems.length) throw new TransferImportError(problems[0]!);
  const idMap = new Map<string, string>();
  for (const p of preview.plans) {
    if (p.choice !== 'variant') continue;
    idMap.set(p.id, newId(PREFIX[p.table]));
    const nested: string[] = [];
    walkIds(p.incoming, nested);
    for (const n of nested) if (!idMap.has(n)) idMap.set(n, newId(prefixOf(n, 'nst')));
  }
  const result: ImportResult = { created: 0, updated: 0, variants: 0, skipped: 0, idMap: {} };
  const now = nowIso();
  const label = `Import ${preview.parsed.fileName}`;
  await write(
    label,
    async (w) => {
      for (const table of TABLE_ORDER) {
        for (const p of preview.plans.filter((x) => x.table === table)) {
          if (p.choice === 'skip') {
            result.skipped++;
            continue;
          }
          const cur = await w.get<Record<string, unknown>>(table, p.id);
          if (p.choice === 'variant') {
            const rec = remapIds(p.incoming, idMap) as Record<string, unknown>;
            if (table === 'targets') rec.label = `${String(rec.label)} (imported variant)`;
            else if (table === 'scenarios') Object.assign(rec, { name: `${String(rec.name)} (imported variant)`, builtin: false });
            else {
              // Design entities (abilities, passives, weapons, classes, builds).
              const wasLocked = LOCKED.has(String(rec.status));
              Object.assign(rec, {
                name: `${String(rec.name)} (imported variant)`,
                createdAt: now,
                updatedAt: now,
                revision: 1,
                archived: false,
                variantOf: p.id,
                changeNote: '',
                ...(wasLocked ? { status: 'draft' } : {}),
              });
            }
            await w.put(table, rec as { id: string });
            result.variants++;
            continue;
          }
          const rec = remapIds(p.incoming, idMap) as Record<string, unknown>;
          if (p.choice === 'create') {
            if (cur) throw new TransferImportError(`${p.entityKind} "${p.name}" now exists in the workspace; refresh the preview.`);
            await w.put(table, rec as { id: string });
            result.created++;
          } else {
            if (!cur) throw new TransferImportError(`${p.entityKind} "${p.name}" no longer exists; refresh the preview.`);
            if (LOCKED.has(String(cur.status))) throw new LockedDesignError(String(cur.name ?? p.name));
            // Never overwrite local edits made after the preview was built.
            if (p.local && stableStringify(cur) !== stableStringify(p.local)) throw new TransferImportError(`${p.entityKind} "${p.name}" changed in the workspace after the preview was built; refresh the preview.`);
            // Keep the imported revision when it is newer, so exact versions survive a round trip.
            const revision = Math.max(Number(cur.revision) + 1, Number(rec.revision) || 0);
            const book = 'revision' in cur ? { revision, updatedAt: now } : {}; // balance targets carry no revision
            await w.put(table, { ...rec, ...book } as unknown as { id: string });
            result.updated++;
          }
        }
      }
      const rec: ImportExportRecord = {
        id: newId('rec'),
        at: now,
        direction: 'import',
        kind: preview.parsed.kind,
        label: preview.parsed.fileName,
        summary: `${result.created} new, ${result.updated} updated, ${result.variants} variants, ${result.skipped} skipped (${preview.parsed.origin})`,
        counts: { created: result.created, updated: result.updated, variants: result.variants, skipped: result.skipped, invalid: preview.invalid.length },
      };
      await w.put('records', rec);
    },
    { db },
  );
  result.idMap = Object.fromEntries(idMap);
  return result;
}

/** Record an export in the import/export history (no design data is changed). */
export async function recordExport(kind: string, label: string, summary: string, counts: Record<string, number> = {}, db: StudioDB = getDb()): Promise<void> {
  await db.records.put({ id: newId('rec'), at: nowIso(), direction: 'export', kind, label, summary, counts });
}
