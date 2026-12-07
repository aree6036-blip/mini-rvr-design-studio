/**
 * Class Builder writes that touch more than one record. Each is one atomic, undoable step.
 */
import { getDb, type StudioDB } from './db';
import { LockedDesignError, saveEntity, write } from './repo';
import { buildAdaptation } from './annotations';
import type { Ability, ClassDesign, Id, Passive, PlayerBuild, ResearchAnnotation, ResearchEntry, WeaponSet } from '@/domain/types';
import { assignToSlot, rejectReason, setWeaponCompat, slotAccepts, type SlotRef } from '@/domain/classEdit';
import { reconcileBuild } from '@/domain/mastery';
import { nowIso } from '@/domain/ids';

const LOCKED = new Set(['approved', 'implemented']);

function bump<T extends { revision: number; updatedAt: string }>(x: T): T {
  return { ...x, revision: x.revision + 1, updatedAt: nowIso() };
}

/** Save a class edit and keep its builds legal (unlocks, selections). */
export async function saveClass(cls: ClassDesign, opts: { label?: string; coalesce?: boolean; db?: StudioDB } = {}): Promise<ClassDesign> {
  const db = opts.db ?? getDb();
  const saved = await saveEntity(cls, { label: opts.label, coalesce: opts.coalesce, db });
  const builds = await db.builds.where('classId').equals(cls.id).toArray();
  const changed = builds.map((b) => [b, reconcileBuild(b, saved)] as const).filter(([a, b]) => JSON.stringify(a) !== JSON.stringify(b));
  if (changed.length)
    await write(`Update builds of ${cls.name}`, async (w) => {
      for (const [, b] of changed) await w.put('builds', { ...b, updatedAt: nowIso() });
    }, { db, coalesceKey: `class:${cls.id}` });
  return saved;
}

/**
 * Adapt a research record into a new Mini RvR definition and place it in a class slot.
 * The adapted kind follows the slot; the record's own kind must match (type rule).
 */
export async function adaptIntoSlot(
  cls: ClassDesign,
  slot: SlotRef,
  entry: ResearchEntry,
  annotations: Map<string, ResearchAnnotation>,
  db: StudioDB = getDb(),
): Promise<{ def: Ability | Passive; cls: ClassDesign }> {
  if (LOCKED.has(cls.status)) throw new LockedDesignError(cls.name);
  const want = slotAccepts(cls, slot);
  const kind = entry.kind === 'passive' ? 'passive' : 'ability';
  const reason = rejectReason(cls, slot, kind);
  if (reason) throw new Error(`${entry.original_name} is ${kind === 'passive' ? 'a passive' : 'an active'} record. ${reason}`);
  let def = buildAdaptation([entry], annotations, want);
  if (def.kind === 'ability') def = { ...def, category: slot.area === 'base' ? 'class' : 'mastery' };
  if (cls.sample) def = { ...def, sample: true }; // content created inside a sample class is sample content
  const r = assignToSlot(cls, slot, def);
  if (!r.ok) throw new Error(r.reason);
  const next = bump(r.cls);
  await write(`Adapt ${def.name} into ${cls.name}`, async (w) => {
    await w.put(def.kind === 'ability' ? 'abilities' : 'passives', def);
    await w.put('classes', next);
  }, { db });
  return { def, cls: next };
}

/** Create a new blank definition directly in a slot. */
export async function createInSlot(cls: ClassDesign, slot: SlotRef, def: Ability | Passive, db: StudioDB = getDb()): Promise<ClassDesign> {
  if (LOCKED.has(cls.status)) throw new LockedDesignError(cls.name);
  if (cls.sample) def = { ...def, sample: true } as typeof def; // content created inside a sample class is sample content
  const r = assignToSlot(cls, slot, def);
  if (!r.ok) throw new Error(r.reason);
  const next = bump(r.cls);
  await write(`Create ${def.name} in ${cls.name}`, async (w) => {
    await w.put(def.kind === 'ability' ? 'abilities' : 'passives', def);
    await w.put('classes', next);
  }, { db });
  return next;
}

/** Toggle weapon compatibility for one weapon/class pair (matrix cell). */
export async function toggleCompat(weapon: WeaponSet, classId: Id, on: boolean, db: StudioDB = getDb()): Promise<void> {
  const next = setWeaponCompat(weapon, classId, on);
  if (next === weapon) return;
  if (LOCKED.has(weapon.status)) throw new LockedDesignError(weapon.name);
  await write(`${on ? 'Allow' : 'Remove'} ${weapon.name} compatibility`, (w) => w.put('weapons', bump(next)), { db });
}

/** Persist a player build (reconciled against its class first). */
export async function saveBuild(build: PlayerBuild, cls: ClassDesign | undefined, opts: { label?: string; coalesce?: boolean; db?: StudioDB } = {}): Promise<PlayerBuild> {
  let b = cls ? reconcileBuild(build, cls) : build;
  if (cls?.sample && !b.sample) b = { ...b, sample: true }; // builds of a sample class are sample content
  return saveEntity(b, { label: opts.label ?? `Edit build ${b.name}`, coalesce: opts.coalesce ?? true, db: opts.db });
}

/** Place an ability in a weapon slot (0-3). */
export function assignWeaponSlot(w: WeaponSet, index: number, abilityId: Id | null): WeaponSet {
  const abilityIds = [...w.abilityIds];
  while (abilityIds.length < 4) abilityIds.push(null);
  abilityIds[index] = abilityId;
  return { ...w, abilityIds };
}

/** Move/reorder weapon slots (swap). */
export function swapWeaponSlots(w: WeaponSet, a: number, b: number): WeaponSet {
  const abilityIds = [...w.abilityIds];
  [abilityIds[a], abilityIds[b]] = [abilityIds[b] ?? null, abilityIds[a] ?? null];
  return { ...w, abilityIds };
}

/** Adapt an active research record into a new weapon ability and place it (one undo step). */
export async function adaptIntoWeaponSlot(w: WeaponSet, index: number, entry: ResearchEntry, annotations: Map<string, ResearchAnnotation>, db: StudioDB = getDb()): Promise<{ def: Ability; weapon: WeaponSet }> {
  if (LOCKED.has(w.status)) throw new LockedDesignError(w.name);
  if (entry.kind === 'passive') throw new Error(`${entry.original_name} is a passive record. Weapon slots hold active abilities.`);
  const def = { ...(buildAdaptation([entry], annotations, 'ability') as Ability), category: 'weapon' as const };
  const next = bump(assignWeaponSlot(w, index, def.id));
  await write(`Adapt ${def.name} into ${w.name}`, async (wr) => {
    await wr.put('abilities', def);
    await wr.put('weapons', next);
  }, { db });
  return { def, weapon: next };
}

/** Create a new weapon ability directly in a weapon slot. */
export async function createInWeaponSlot(w: WeaponSet, index: number, def: Ability, db: StudioDB = getDb()): Promise<WeaponSet> {
  if (LOCKED.has(w.status)) throw new LockedDesignError(w.name);
  const next = bump(assignWeaponSlot(w, index, def.id));
  await write(`Create ${def.name} in ${w.name}`, async (wr) => {
    await wr.put('abilities', def);
    await wr.put('weapons', next);
  }, { db });
  return next;
}
