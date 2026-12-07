/**
 * Research annotation layer, shortlists, custom mechanic families and the Adapt workflow.
 * All writes go through `write` (undoable, tracked for backups). Research records themselves are
 * never written here.
 */
import { getDb, type StudioDB, type UserTable } from './db';
import { saveEntity, write } from './repo';
import type { Ability, MechanicFamily, Passive, ResearchAnnotation, ResearchEntry, Shortlist } from '@/domain/types';
import { ARCHETYPES } from '@/domain/types';
import { newId, nowIso } from '@/domain/ids';
import { newAbility, newPassive } from '@/domain/factories';

export function emptyAnnotation(id: string): ResearchAnnotation {
  return {
    id,
    primaryArchetype: null,
    secondaryArchetypes: null,
    addedTags: [],
    removedTags: [],
    customFamilyIds: [],
    favorite: false,
    shortlistIds: [],
    notes: '',
    reviewStatus: 'unreviewed',
    relevance: 'unrated',
    applicability: null,
    updatedAt: nowIso(),
  };
}

/** True if the annotation carries no information (it is then removed instead of stored). */
export function isBlankAnnotation(a: ResearchAnnotation): boolean {
  return (
    a.primaryArchetype === null &&
    a.secondaryArchetypes === null &&
    !a.addedTags.length &&
    !a.removedTags.length &&
    !a.customFamilyIds.length &&
    !a.favorite &&
    !a.shortlistIds.length &&
    !a.notes.trim() &&
    a.reviewStatus === 'unreviewed' &&
    a.relevance === 'unrated' &&
    a.applicability === null
  );
}

/** Patch one or more annotations in one undoable step. */
export async function annotate(ids: string[], patch: (a: ResearchAnnotation) => Partial<ResearchAnnotation>, label = 'Edit research annotation', opts: { coalesceKey?: string; db?: StudioDB } = {}): Promise<void> {
  await write(
    label,
    async (w) => {
      for (const id of ids) {
        const prev = (await w.get<ResearchAnnotation>('annotations', id)) ?? emptyAnnotation(id);
        const next: ResearchAnnotation = { ...prev, ...patch(prev), id, updatedAt: nowIso() };
        if (isBlankAnnotation(next)) await w.del('annotations', id);
        else await w.put('annotations', next);
      }
    },
    { coalesceKey: opts.coalesceKey, db: opts.db },
  );
}

/** Add or remove a tag relative to the source classification. */
export function tagPatch(source: ResearchEntry, a: ResearchAnnotation, tag: string, on: boolean): Partial<ResearchAnnotation> {
  const inSource = source.mechanic_tags.includes(tag);
  let added = a.addedTags.filter((t) => t !== tag);
  let removed = a.removedTags.filter((t) => t !== tag);
  if (on && !inSource) added = [...added, tag];
  if (!on && inSource) removed = [...removed, tag];
  return { addedTags: added, removedTags: removed };
}

// --- Shortlists --------------------------------------------------------------------------------

export async function createShortlist(name: string, description = '', db?: StudioDB): Promise<Shortlist> {
  const t = nowIso();
  const s: Shortlist = { id: newId('shl'), name: name.trim() || 'Shortlist', description, createdAt: t, updatedAt: t };
  await write(`Create shortlist ${s.name}`, (w) => w.put('shortlists', s), { db });
  return s;
}

export async function updateShortlist(s: Shortlist, db?: StudioDB): Promise<void> {
  await write(`Edit shortlist ${s.name}`, (w) => w.put('shortlists', { ...s, updatedAt: nowIso() }), { db });
}

/** Deleting a shortlist removes membership from annotations; research is untouched. */
export async function deleteShortlist(id: string, db: StudioDB = getDb()): Promise<void> {
  const members = await db.annotations.where('shortlistIds').equals(id).toArray();
  await write(
    'Delete shortlist',
    async (w) => {
      await w.del('shortlists', id);
      for (const a of members) {
        const next = { ...a, shortlistIds: a.shortlistIds.filter((x) => x !== id), updatedAt: nowIso() };
        if (isBlankAnnotation(next)) await w.del('annotations', a.id);
        else await w.put('annotations', next);
      }
    },
    { db },
  );
}

// --- Custom families ---------------------------------------------------------------------------

export async function createCustomFamily(name: string, description: string, db?: StudioDB): Promise<MechanicFamily> {
  const f: MechanicFamily = {
    id: newId('cfm'),
    name: name.trim() || 'Custom family',
    description,
    archetypes: [],
    related_research_ids: [],
    member_count: 0,
    trigger_patterns: [],
    effect_patterns: [],
    implementation_complexity: 'unknown',
    design_notes: '',
    origin: 'custom',
  };
  await write(`Create family ${f.name}`, (w) => w.put('families' as UserTable, f), { db });
  return f;
}

export async function updateCustomFamily(f: MechanicFamily, db?: StudioDB): Promise<void> {
  if (f.origin !== 'custom') throw new Error('Research mechanic families are read-only.');
  await write(`Edit family ${f.name}`, (w) => w.put('families' as UserTable, f), { db });
}

export async function deleteCustomFamily(id: string, db: StudioDB = getDb()): Promise<void> {
  const fam = await db.families.get(id);
  if (!fam || fam.origin !== 'custom') throw new Error('Only custom families can be deleted.');
  const members = await db.annotations.where('customFamilyIds').equals(id).toArray();
  await write(
    `Delete family ${fam.name}`,
    async (w) => {
      await w.del('families' as UserTable, id);
      for (const a of members) {
        const next = { ...a, customFamilyIds: a.customFamilyIds.filter((x) => x !== id), updatedAt: nowIso() };
        if (isBlankAnnotation(next)) await w.del('annotations', a.id);
        else await w.put('annotations', next);
      }
    },
    { db },
  );
}

// --- Adaptation (§9.4) --------------------------------------------------------------------------

const archetypeOrNull = (x: unknown) => ((ARCHETYPES as readonly string[]).includes(String(x)) ? (x as Ability['primaryArchetype']) : null);

function sourceNote(entries: ResearchEntry[]): string {
  return entries
    .map(
      (e) =>
        `Source: ${e.original_name} (${e.source_game} ${e.profession}${e.specialization ? ` / ${e.specialization}` : ''}, ${e.content_type}, ${e.id})\n` +
        `${e.description}\n` +
        'Source numbers are reference only and were not copied as Mini RvR values.',
    )
    .join('\n\n');
}

/**
 * Build (but do not save) a Mini RvR definition adapted from one or more research records.
 * Active sources produce an ability, passive sources a passive (override with `as`).
 * Classification and tags carry over (effective values, including annotations); numeric values
 * do NOT (source numbers are never Mini RvR balance values). The research record is not touched.
 */
export function buildAdaptation(entries: ResearchEntry[], annotations: Map<string, ResearchAnnotation>, as?: 'ability' | 'passive'): Ability | Passive {
  if (!entries.length) throw new Error('Nothing to adapt.');
  const first = entries[0]!;
  const ann = annotations.get(first.id);
  const kind = as ?? (first.kind === 'passive' ? 'passive' : 'ability');
  const tags = [...new Set(entries.flatMap((e) => {
    const a = annotations.get(e.id);
    return a ? [...e.mechanic_tags.filter((t) => !a.removedTags.includes(t)), ...a.addedTags] : e.mechanic_tags;
  }))];
  const common = {
    name: first.original_name,
    primaryArchetype: archetypeOrNull(ann?.primaryArchetype ?? first.primary_archetype),
    secondaryArchetypes: (ann?.secondaryArchetypes ?? first.secondary_archetypes).filter((x) => archetypeOrNull(x)),
    mechanicTags: tags,
    sourceResearchIds: entries.map((e) => e.id),
    designNotes: sourceNote(entries),
    status: 'draft' as const,
  };
  if (kind === 'passive') {
    const appl = ann?.applicability;
    return newPassive({ ...common, category: appl === 'ability_modifier' ? 'ability_modifier' : appl === 'class_mechanic' ? 'class_mechanic' : 'permanent_attribute' });
  }
  const appl = ann?.applicability;
  return newAbility({ ...common, category: appl === 'weapon_mechanic' ? 'weapon' : 'class' });
}

export async function adaptResearch(entries: ResearchEntry[], annotations: Map<string, ResearchAnnotation>, as?: 'ability' | 'passive', db?: StudioDB): Promise<Ability | Passive> {
  const draft = buildAdaptation(entries, annotations, as);
  return saveEntity(draft, { label: `Adapt ${draft.name}`, db });
}
