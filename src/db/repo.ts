/**
 * Repository: all writes to design data go through here so that we get
 *  - revision bumps and timestamps,
 *  - approved-design locking,
 *  - undo / redo,
 *  - change tracking for autosave backups,
 *  - archival instead of destructive deletion of referenced definitions.
 */
import type { Table } from 'dexie';
import { getDb, type StudioDB, type UserTable } from './db';
import type { Ability, ClassDesign, DesignEntity, Id, Passive, PlayerBuild, WeaponSet, WorkspaceMeta } from '@/domain/types';
import { newId, nowIso } from '@/domain/ids';
import { stableStringify } from '@/domain/validation';

export class LockedDesignError extends Error {
  constructor(name: string) {
    super(`"${name}" is approved and locked. Create a new draft to make changes.`);
    this.name = 'LockedDesignError';
  }
}

// ---------------------------------------------------------------------------------------------
// Change tracking
// ---------------------------------------------------------------------------------------------

type Listener = () => void;
const changeListeners = new Set<Listener>();
export function onWorkspaceChange(fn: Listener): () => void {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

export async function getMeta(db: StudioDB = getDb()): Promise<WorkspaceMeta | undefined> {
  return db.meta.get('workspace');
}

export async function markChanged(db: StudioDB = getDb()): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    const m = await db.meta.get('workspace');
    if (m) await db.meta.put({ ...m, changeCounter: m.changeCounter + 1, lastChangeAt: nowIso() });
  });
  for (const l of changeListeners) l();
}

// ---------------------------------------------------------------------------------------------
// Undo / redo
// ---------------------------------------------------------------------------------------------

interface Op {
  table: UserTable;
  key: string;
  before: unknown | undefined;
  after: unknown | undefined;
}
interface UndoEntry {
  label: string;
  ops: Op[];
  at: number;
  coalesceKey?: string;
}

const UNDO_LIMIT = 200;
const COALESCE_MS = 1500;
const undoStack: UndoEntry[] = [];
const redoStack: UndoEntry[] = [];
const undoListeners = new Set<Listener>();
export function onUndoChange(fn: Listener): () => void {
  undoListeners.add(fn);
  return () => undoListeners.delete(fn);
}
const notifyUndo = () => undoListeners.forEach((l) => l());

export function undoState() {
  return {
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    undoLabel: undoStack[undoStack.length - 1]?.label ?? null,
    redoLabel: redoStack[redoStack.length - 1]?.label ?? null,
  };
}

export function clearUndo() {
  undoStack.length = 0;
  redoStack.length = 0;
  notifyUndo();
}

function pushUndo(entry: UndoEntry) {
  const last = undoStack[undoStack.length - 1];
  if (entry.coalesceKey && last && last.coalesceKey === entry.coalesceKey && entry.at - last.at < COALESCE_MS) {
    // Merge: keep earliest `before`, latest `after`.
    for (const op of entry.ops) {
      const existing = last.ops.find((o) => o.table === op.table && o.key === op.key);
      if (existing) existing.after = op.after;
      else last.ops.push(op);
    }
    last.at = entry.at;
  } else {
    undoStack.push(entry);
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  }
  redoStack.length = 0;
  notifyUndo();
}

async function applyOps(db: StudioDB, ops: Op[], dir: 'before' | 'after') {
  const tables = [...new Set(ops.map((o) => o.table))].map((t) => db.table(t));
  await db.transaction('rw', tables, async () => {
    const seq = dir === 'before' ? [...ops].reverse() : ops;
    for (const op of seq) {
      const v = op[dir];
      if (v === undefined) await db.table(op.table).delete(op.key);
      else await db.table(op.table).put(structuredClone(v));
    }
  });
}

export async function undo(db: StudioDB = getDb()): Promise<string | null> {
  const e = undoStack.pop();
  if (!e) return null;
  await applyOps(db, e.ops, 'before');
  redoStack.push(e);
  notifyUndo();
  await markChanged(db);
  return e.label;
}

export async function redo(db: StudioDB = getDb()): Promise<string | null> {
  const e = redoStack.pop();
  if (!e) return null;
  await applyOps(db, e.ops, 'after');
  undoStack.push(e);
  notifyUndo();
  await markChanged(db);
  return e.label;
}

// ---------------------------------------------------------------------------------------------
// Write transactions
// ---------------------------------------------------------------------------------------------

export interface Writer {
  put<T extends { id: string } | { key: string }>(table: UserTable, value: T): Promise<void>;
  del(table: UserTable, key: string): Promise<void>;
  get<T>(table: UserTable, key: string): Promise<T | undefined>;
}

/**
 * Run several writes as one atomic, undoable step.
 * `coalesceKey` merges rapid successive edits (e.g. typing) into one undo entry.
 */
export async function write<R>(label: string, fn: (w: Writer) => Promise<R>, opts: { coalesceKey?: string; undoable?: boolean; db?: StudioDB } = {}): Promise<R> {
  const db = opts.db ?? getDb();
  const ops: Op[] = [];
  const allTables = db.tables.filter((t) => t.name !== 'research');
  const result = await db.transaction('rw', allTables, async () => {
    const w: Writer = {
      async put(table, value) {
        const t = db.table(table) as Table<unknown, string>;
        const key = 'id' in value ? (value as { id: string }).id : (value as { key: string }).key;
        const before = await t.get(key);
        await t.put(structuredClone(value));
        ops.push({ table, key, before: before === undefined ? undefined : structuredClone(before), after: structuredClone(value) });
      },
      async del(table, key) {
        const t = db.table(table) as Table<unknown, string>;
        const before = await t.get(key);
        if (before === undefined) return;
        await t.delete(key);
        ops.push({ table, key, before: structuredClone(before), after: undefined });
      },
      async get<T>(table: UserTable, key: string) {
        return (await db.table(table).get(key)) as T | undefined;
      },
    };
    return fn(w);
  });
  if (ops.length) {
    if (opts.undoable !== false) pushUndo({ label, ops, at: Date.now(), coalesceKey: opts.coalesceKey });
    await markChanged(db);
  }
  return result;
}

// ---------------------------------------------------------------------------------------------
// Design entities
// ---------------------------------------------------------------------------------------------

export const TABLE_FOR_KIND = {
  ability: 'abilities',
  passive: 'passives',
  class: 'classes',
  weapon: 'weapons',
  build: 'builds',
} as const satisfies Record<DesignEntity['kind'], UserTable>;

const LOCKED_STATUSES = new Set(['approved', 'implemented']);

function contentKey(e: DesignEntity): string {
  const { updatedAt: _u, revision: _r, status: _s, changeNote: _c, archived: _a, ...rest } = e as DesignEntity & Record<string, unknown>;
  return stableStringify(rest);
}

/**
 * Save a design entity. Bumps revision when content changes. Approved/implemented entities
 * reject content changes (status changes and archival are allowed).
 */
export async function saveEntity<T extends DesignEntity>(entity: T, opts: { label?: string; coalesce?: boolean; db?: StudioDB } = {}): Promise<T> {
  const table = TABLE_FOR_KIND[entity.kind];
  return write(
    opts.label ?? `Edit ${entity.name}`,
    async (w) => {
      const prev = await w.get<T>(table, entity.id);
      if (prev && LOCKED_STATUSES.has(prev.status) && LOCKED_STATUSES.has(entity.status) && contentKey(prev) !== contentKey(entity))
        throw new LockedDesignError(prev.name);
      const changed = !prev || stableStringify(prev) !== stableStringify(entity);
      const next = changed ? { ...entity, updatedAt: nowIso(), revision: prev ? Math.max(prev.revision, entity.revision) + (contentKey(prev) !== contentKey(entity) ? 1 : 0) : entity.revision } : entity;
      if (changed) await w.put(table, next);
      return next;
    },
    { coalesceKey: opts.coalesce ? `${entity.kind}:${entity.id}` : undefined, db: opts.db },
  );
}

export interface Usage {
  classes: { id: Id; name: string; where: string }[];
  weapons: { id: Id; name: string; slot: number }[];
  passives: { id: Id; name: string; where: string }[];
  builds: { id: Id; name: string }[];
  snapshots: { id: Id; name: string }[];
}

/** Where is an ability / passive / weapon referenced? */
export async function whereUsed(id: Id, db: StudioDB = getDb()): Promise<Usage> {
  const [classes, weapons, passives, builds, snapshots] = await Promise.all([db.classes.toArray(), db.weapons.toArray(), db.passives.toArray(), db.builds.toArray(), db.snapshots.toArray()]);
  return usageFrom(id, { classes, weapons, passives, builds, snapshots });
}

export function usageFrom(
  id: Id,
  d: { classes: ClassDesign[]; weapons: WeaponSet[]; passives: Passive[]; builds: PlayerBuild[]; snapshots?: { id: Id; name: string; content: { abilities: { id: Id }[]; passives: { id: Id }[]; weapons: { id: Id }[] } }[] },
): Usage {
  const u: Usage = { classes: [], weapons: [], passives: [], builds: [], snapshots: [] };
  for (const c of d.classes) {
    if (c.archived) continue;
    c.baseAbilityIds.forEach((a, i) => a === id && u.classes.push({ id: c.id, name: c.name, where: `Base slot ${i + 1}` }));
    c.masteryPaths.forEach((p) => p.nodes.forEach((n) => n.refId === id && u.classes.push({ id: c.id, name: c.name, where: `${p.name} rank ${n.rank}` })));
  }
  for (const w of d.weapons) {
    if (w.archived) continue;
    w.abilityIds.forEach((a, i) => a === id && u.weapons.push({ id: w.id, name: w.name, slot: i + 1 }));
  }
  for (const p of d.passives) {
    if (p.archived) continue;
    for (const r of p.rules) {
      if (r.trigger.abilityIds.includes(id)) u.passives.push({ id: p.id, name: p.name, where: 'trigger' });
      for (const m of r.modifiers) if (m.targetAbilityIds.includes(id)) u.passives.push({ id: p.id, name: p.name, where: `modifies ${m.property.replace('_', ' ')}` });
    }
  }
  for (const b of d.builds) {
    if (b.classId === id || b.selectedBaseAbilityIds.includes(id) || b.equippedMasteryActiveIds.includes(id) || b.weaponSetIds.includes(id)) u.builds.push({ id: b.id, name: b.name });
  }
  for (const s of d.snapshots ?? []) {
    if (s.content.abilities.some((a) => a.id === id) || s.content.passives.some((p) => p.id === id) || s.content.weapons.some((w) => w.id === id)) u.snapshots.push({ id: s.id, name: s.name });
  }
  return u;
}

/** Number of distinct working designs (classes + weapons) that reference this id. */
export function sharedCount(u: Usage): number {
  return new Set([...u.classes.map((c) => c.id), ...u.weapons.map((w) => w.id)]).size;
}

function copyBase<T extends DesignEntity>(e: T, name: string, variantOf: Id | null): T {
  const t = nowIso();
  const prefix = { ability: 'abl', passive: 'psv', class: 'cls', weapon: 'wpn', build: 'bld' }[e.kind];
  return { ...structuredClone(e), id: newId(prefix), name, createdAt: t, updatedAt: t, revision: 1, status: e.status === 'approved' || e.status === 'implemented' ? 'draft' : e.status, archived: false, variantOf, changeNote: '' };
}

/** Re-id effects, rules, conditions and modifiers so copies do not share nested ids. */
function reIdNested<T extends Ability | Passive>(e: T): T {
  if (e.kind === 'ability') return { ...e, effects: e.effects.map((x) => ({ ...x, id: newId('eff') })) } as T;
  const p = e as Passive;
  return {
    ...p,
    rules: p.rules.map((r) => ({
      ...r,
      id: newId('rul'),
      effects: r.effects.map((x) => ({ ...x, id: newId('eff') })),
      conditions: r.conditions.map((x) => ({ ...x, id: newId('cnd') })),
      modifiers: r.modifiers.map((x) => ({ ...x, id: newId('mod') })),
    })),
  } as T;
}

/** Plain duplicate (no variant relation). */
export async function duplicateEntity<T extends DesignEntity>(e: T, db: StudioDB = getDb(), opts: { variant?: boolean; name?: string } = {}): Promise<T> {
  let copy = copyBase(e, opts.name ?? `${e.name} (${opts.variant ? 'variant' : 'copy'})`, opts.variant ? e.id : null);
  if (copy.kind === 'ability' || copy.kind === 'passive') copy = reIdNested(copy as Ability | Passive) as T;
  if (copy.kind === 'class') copy = { ...copy, masteryPaths: (copy as ClassDesign).masteryPaths.map((p) => ({ ...p, id: newId('mpt') })) } as T;
  await write(`${opts.variant ? 'Create variant of' : 'Duplicate'} ${e.name}`, async (w) => {
    await w.put(TABLE_FOR_KIND[e.kind], copy);
    if (copy.kind === 'class') {
      // Keep weapon compatibility for the copied class.
      const weapons = await db.weapons.toArray();
      for (const wp of weapons) if (wp.compatibleClassIds.includes(e.id)) await w.put('weapons', { ...wp, compatibleClassIds: [...wp.compatibleClassIds, copy.id], updatedAt: nowIso() });
    }
  }, { db });
  return copy;
}

/**
 * Create an independent variant of an ability/passive and (optionally) swap the reference in
 * one class or weapon only. Other designs keep using the original (DS-05 §12.2).
 */
export async function createVariant<T extends Ability | Passive>(
  e: T,
  opts: { replaceIn?: { kind: 'class'; id: Id } | { kind: 'weapon'; id: Id }; name?: string; changes?: Partial<T> } = {},
  db: StudioDB = getDb(),
): Promise<T> {
  const v = { ...reIdNested(copyBase(e, opts.name ?? `${e.name} (variant)`, e.id)), ...(opts.changes ?? {}) } as T;
  // Preserve effect ids when changes don't include effects? Effects were re-ided; modifiers that
  // target effect ids of the original keep pointing at the original, which is intended.
  await write(`Create variant of ${e.name}`, async (w) => {
    await w.put(TABLE_FOR_KIND[e.kind], v);
    if (opts.replaceIn?.kind === 'class') {
      const c = await w.get<ClassDesign>('classes', opts.replaceIn.id);
      if (c) {
        if (LOCKED_STATUSES.has(c.status)) throw new LockedDesignError(c.name);
        await w.put('classes', {
          ...c,
          baseAbilityIds: c.baseAbilityIds.map((x) => (x === e.id ? v.id : x)),
          masteryPaths: c.masteryPaths.map((p) => ({ ...p, nodes: p.nodes.map((n) => (n.refId === e.id ? { ...n, refId: v.id } : n)) })),
          revision: c.revision + 1,
          updatedAt: nowIso(),
        });
        // Builds of this class follow the variant.
        const builds = await db.builds.where('classId').equals(c.id).toArray();
        for (const b of builds) {
          if (b.selectedBaseAbilityIds.includes(e.id) || b.equippedMasteryActiveIds.includes(e.id) || e.id in b.passiveToggles) {
            const toggles = { ...b.passiveToggles };
            if (e.id in toggles) {
              toggles[v.id] = toggles[e.id]!;
              delete toggles[e.id];
            }
            await w.put('builds', {
              ...b,
              selectedBaseAbilityIds: b.selectedBaseAbilityIds.map((x) => (x === e.id ? v.id : x)),
              equippedMasteryActiveIds: b.equippedMasteryActiveIds.map((x) => (x === e.id ? v.id : x)),
              passiveToggles: toggles,
              updatedAt: nowIso(),
            });
          }
        }
      }
    } else if (opts.replaceIn?.kind === 'weapon') {
      const wp = await w.get<WeaponSet>('weapons', opts.replaceIn.id);
      if (wp) await w.put('weapons', { ...wp, abilityIds: wp.abilityIds.map((x) => (x === e.id ? v.id : x)), revision: wp.revision + 1, updatedAt: nowIso() });
    }
  }, { db });
  return v;
}

/**
 * Delete if unreferenced, otherwise archive (safe archival; DS-14 / §22).
 * Returns what happened.
 */
export async function removeEntity(e: DesignEntity, db: StudioDB = getDb()): Promise<'deleted' | 'archived'> {
  const u = await whereUsed(e.id, db);
  const referenced = u.classes.length + u.weapons.length + u.passives.length + u.builds.length + u.snapshots.length > 0;
  const table = TABLE_FOR_KIND[e.kind];
  if (e.kind === 'class') {
    const snaps = await db.snapshots.where('classId').equals(e.id).count();
    const builds = await db.builds.where('classId').equals(e.id).count();
    if (snaps || builds || LOCKED_STATUSES.has(e.status)) {
      await write(`Archive ${e.name}`, (w) => w.put(table, { ...e, archived: true, updatedAt: nowIso() }));
      return 'archived';
    }
  }
  if (referenced || LOCKED_STATUSES.has(e.status)) {
    await write(`Archive ${e.name}`, (w) => w.put(table, { ...e, archived: true, updatedAt: nowIso() }));
    return 'archived';
  }
  await write(`Delete ${e.name}`, async (w) => {
    await w.del(table, e.id);
    if (e.kind === 'class') {
      const weapons = await db.weapons.toArray();
      for (const wp of weapons) if (wp.compatibleClassIds.includes(e.id)) await w.put('weapons', { ...wp, compatibleClassIds: wp.compatibleClassIds.filter((x) => x !== e.id) });
    }
  });
  return 'deleted';
}

export async function restoreArchived(e: DesignEntity): Promise<void> {
  await write(`Restore ${e.name}`, (w) => w.put(TABLE_FOR_KIND[e.kind], { ...e, archived: false, updatedAt: nowIso() }));
}

// ---------------------------------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------------------------------

export async function getPref<T>(key: string, fallback: T, db: StudioDB = getDb()): Promise<T> {
  const p = await db.prefs.get(key);
  return p === undefined ? fallback : (p.value as T);
}

/** Preferences are saved without undo entries and without triggering backups. */
export async function setPref(key: string, value: unknown, db: StudioDB = getDb()): Promise<void> {
  await db.prefs.put({ key, value: structuredClone(value) });
}
