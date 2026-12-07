/**
 * Versions and experiments (DS-11, spec §18). Every write goes through repo `write`, so undo,
 * revisions and backup tracking work. Snapshots are never mutated here: only their name, note
 * and archived flag can change (the Dexie hook refuses anything else); locked snapshots can be
 * archived but never deleted.
 */
import { getDb, type StudioDB } from './db';
import { LockedDesignError, saveEntity, write } from './repo';
import { loadWorkspaceData } from '@/state/data';
import type { Ability, ClassDesign, DesignStatus, Experiment, Id, Passive, PlayerBuild, Snapshot, SnapshotContent, WeaponSet } from '@/domain/types';
import { DESIGN_STATUS_LABELS } from '@/domain/types';
import { collectSnapshotContent, createSnapshot, diffContent, verifySnapshot, type EntityChange, type WorkspaceData } from '@/domain/snapshot';
import { stableStringify } from '@/domain/validation';
import { newId, nowIso } from '@/domain/ids';
import { fmtQ, isQuantity } from '@/domain/quantity';

export const LOCKED_STATUSES: ReadonlySet<DesignStatus> = new Set<DesignStatus>(['approved', 'implemented']);
export const isLockedStatus = (s: DesignStatus) => LOCKED_STATUSES.has(s);

export class VersionError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'VersionError';
  }
}

async function dataFor(db: StudioDB): Promise<WorkspaceData> {
  // loadWorkspaceData reads the active db (tests call setDb); `db` is accepted for symmetry.
  void db;
  return loadWorkspaceData();
}

// ---------------------------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------------------------

/** Store a snapshot. Locked snapshots are written outside the undo stack (undo would have to delete them). */
async function storeSnapshot(snap: Snapshot, label: string, db: StudioDB): Promise<void> {
  await write(label, (w) => w.put('snapshots', snap), { db, undoable: !snap.locked });
}

export interface NamedSnapshotOptions {
  name?: string;
  note?: string;
  experimentId?: Id | null;
  /** Force the snapshot's status (defaults to the class status). */
  status?: DesignStatus;
  /** Baselines of experiments are never locked, so the experiment can be undone. */
  unlocked?: boolean;
}

export function defaultSnapshotName(cls: ClassDesign, at = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${cls.name} · ${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())} ${p(at.getHours())}:${p(at.getMinutes())}`;
}

/** Create a named snapshot of the stored state of a class (deep copy of the class and all dependencies). */
export async function createNamedSnapshot(classId: Id, opts: NamedSnapshotOptions = {}, db: StudioDB = getDb()): Promise<Snapshot> {
  const cls = await db.classes.get(classId);
  if (!cls) throw new VersionError('That class no longer exists.');
  const data = await dataFor(db);
  const name = opts.name?.trim() || defaultSnapshotName(cls);
  let snap = await createSnapshot(cls, data, { name, note: opts.note ?? '', status: opts.status, experimentId: opts.experimentId });
  if (opts.unlocked) snap = { ...snap, locked: false };
  await storeSnapshot(snap, `Create snapshot ${name}`, db);
  return snap;
}

export async function setSnapshotArchived(id: Id, archived: boolean, db: StudioDB = getDb()): Promise<void> {
  const s = await db.snapshots.get(id);
  if (!s) throw new VersionError('Snapshot not found.');
  if (s.archived === archived) return;
  await write(`${archived ? 'Archive' : 'Unarchive'} snapshot ${s.name}`, (w) => w.put('snapshots', { ...s, archived }), { db });
}

/** Rename or change the note of a snapshot (content, hash and class are immutable). */
export async function updateSnapshotMeta(id: Id, patch: { name?: string; note?: string }, db: StudioDB = getDb()): Promise<void> {
  const s = await db.snapshots.get(id);
  if (!s) throw new VersionError('Snapshot not found.');
  const next = { ...s, name: patch.name?.trim() ? patch.name.trim() : s.name, note: patch.note ?? s.note };
  if (next.name === s.name && next.note === s.note) return;
  await write(`Edit snapshot ${s.name}`, (w) => w.put('snapshots', next), { db, coalesceKey: `snapshot:${id}` });
}

/** Delete an unlocked snapshot. Locked (approved/implemented) snapshots are never deleted. */
export async function deleteSnapshot(id: Id, db: StudioDB = getDb()): Promise<void> {
  const s = await db.snapshots.get(id);
  if (!s) return;
  if (s.locked) throw new VersionError('Approved snapshots are locked and cannot be deleted. Archive it instead.');
  const exp = await db.experiments.filter((e) => e.baseSnapshotId === id && e.status !== 'archived').count();
  if (exp) throw new VersionError('This snapshot is the baseline of an active experiment. Archive the experiment first.');
  await write(`Delete snapshot ${s.name}`, (w) => w.del('snapshots', id), { db });
}

export const verify = verifySnapshot;

// ---------------------------------------------------------------------------------------------
// Status changes and approval locking
// ---------------------------------------------------------------------------------------------

export type ApprovalBackup = { state: 'not-requested' } | { state: 'written'; name: string } | { state: 'skipped' } | { state: 'failed'; error: string };

export interface StatusResult {
  class: ClassDesign;
  snapshot: Snapshot | null;
  backup: ApprovalBackup;
}

export type BackupFn = (kind: 'approved-snapshot', label: string) => Promise<{ name: string; skipped: boolean }>;

const defaultBackup: BackupFn = async (kind, label) => {
  const { writeBackup } = await import('@/services/backup');
  return writeBackup(kind, label);
};

/**
 * THE single path for changing a class status. Approving (or marking implemented) creates a
 * locked snapshot and requests an 'approved-snapshot' backup. A failed backup never fails the
 * status change but is reported honestly in `backup`.
 */
export async function setClassStatus(cls: ClassDesign, status: DesignStatus, opts: { note?: string; backup?: BackupFn | null; db?: StudioDB } = {}): Promise<StatusResult> {
  const db = opts.db ?? getDb();
  const prev = await db.classes.get(cls.id);
  if (prev && prev.status === status) return { class: prev, snapshot: null, backup: { state: 'not-requested' } };
  const saved = await saveEntity({ ...cls, status }, { label: `Set ${cls.name} status to ${DESIGN_STATUS_LABELS[status]}`, db });
  if (!isLockedStatus(status)) return { class: saved, snapshot: null, backup: { state: 'not-requested' } };
  const label = status === 'approved' ? 'Approved' : 'Implemented';
  const snap = await createNamedSnapshot(
    saved.id,
    { name: `${label}: ${saved.name} (rev ${saved.revision})`, note: opts.note ?? `Created automatically when the class was marked ${DESIGN_STATUS_LABELS[status].toLowerCase()}.`, status },
    db,
  );
  const fn = opts.backup === undefined ? defaultBackup : opts.backup;
  if (!fn) return { class: saved, snapshot: snap, backup: { state: 'not-requested' } };
  try {
    const r = await fn('approved-snapshot', `${label} snapshot of ${saved.name}`);
    return { class: saved, snapshot: snap, backup: r.skipped ? { state: 'skipped' } : { state: 'written', name: r.name } };
  } catch (e) {
    return { class: saved, snapshot: snap, backup: { state: 'failed', error: (e as Error).message } };
  }
}

/** Human summary of a status result for toasts: never claims a backup that did not happen. */
export function describeStatusResult(r: StatusResult): { text: string; tone: 'ok' | 'warn' } {
  if (!r.snapshot) return { text: `Status set to ${DESIGN_STATUS_LABELS[r.class.status]}.`, tone: 'ok' };
  const base = `${r.class.name} is ${DESIGN_STATUS_LABELS[r.class.status].toLowerCase()}; locked snapshot "${r.snapshot.name}" created.`;
  switch (r.backup.state) {
    case 'written':
      return { text: `${base} Backup written.`, tone: 'ok' };
    case 'skipped':
      return { text: `${base} Backup service reports nothing new to back up.`, tone: 'ok' };
    case 'failed':
      return { text: `${base} The approval backup FAILED (${r.backup.error}). The snapshot is stored in the workspace only; retry with Ctrl+S once the service is available.`, tone: 'warn' };
    default:
      return { text: base, tone: 'ok' };
  }
}

// ---------------------------------------------------------------------------------------------
// Restore as new draft
// ---------------------------------------------------------------------------------------------

export interface RestoredVariant {
  kind: 'ability' | 'passive' | 'weapon';
  originalId: Id;
  variantId: Id;
  name: string;
  reason: 'changed' | 'missing' | 'archived' | 'references changed' | 'locked';
}

export interface RestoreResult {
  class: ClassDesign;
  variants: RestoredVariant[];
  reusedCount: number;
  builds: PlayerBuild[];
  weaponsCompat: Id[];
}

type Def = Ability | Passive | WeaponSet;

/** Content key ignoring bookkeeping that changes without altering the design. */
function sameDef(live: Def, snap: Def): boolean {
  const strip = (d: Def) => {
    const { updatedAt: _u, revision: _r, changeNote: _c, status: _s, ...rest } = d as Def & Record<string, unknown>;
    if (d.kind === 'weapon') delete (rest as Record<string, unknown>).compatibleClassIds;
    return stableStringify(rest);
  };
  return strip(live) === strip(snap);
}

const remap = (id: Id | null, m: Map<Id, Id>): Id | null => (id === null ? null : (m.get(id) ?? id));

function remapPassive(p: Passive, m: Map<Id, Id>): Passive {
  return {
    ...p,
    rules: p.rules.map((r) => ({
      ...r,
      trigger: { ...r.trigger, abilityIds: r.trigger.abilityIds.map((a) => m.get(a) ?? a) },
      modifiers: r.modifiers.map((x) => ({ ...x, targetAbilityIds: x.targetAbilityIds.map((a) => m.get(a) ?? a) })),
    })),
  };
}

function asVariant<T extends Def>(src: T, prefix: string, note: string): T {
  const t = nowIso();
  return {
    ...structuredClone(src),
    id: newId(prefix),
    variantOf: src.id,
    createdAt: t,
    updatedAt: t,
    revision: 1,
    status: isLockedStatus(src.status) ? 'draft' : src.status,
    archived: false,
    changeNote: note,
  };
}

export interface RestoreOptions {
  name?: string;
  status?: DesignStatus;
}

/**
 * Restore a snapshot as a NEW draft class. The original class and the snapshot are never
 * touched. Dependencies whose live record differs from the snapshot copy (or is missing /
 * archived) are recreated as independent variants (variantOf = original id); unchanged ones are
 * reused. One undoable step.
 */
export async function restoreSnapshotAsDraft(snapshotId: Id, opts: RestoreOptions = {}, db: StudioDB = getDb()): Promise<RestoreResult> {
  const snap = await db.snapshots.get(snapshotId);
  if (!snap) throw new VersionError('Snapshot not found.');
  const c = snap.content;
  const data = await dataFor(db);
  const liveA = new Map(data.abilities.map((x) => [x.id, x]));
  const liveP = new Map(data.passives.map((x) => [x.id, x]));
  const liveW = new Map(data.weapons.map((x) => [x.id, x]));
  const note = `Recreated from snapshot "${snap.name}"`;
  const variants: RestoredVariant[] = [];
  const idMap = new Map<Id, Id>();
  const newAbilities: Ability[] = [];
  const newPassives: Passive[] = [];
  const newWeapons: WeaponSet[] = [];
  let reused = 0;

  const reasonFor = (live: Def | undefined, snapDef: Def): RestoredVariant['reason'] | null => {
    if (!live) return 'missing';
    if (live.archived) return 'archived';
    if (!sameDef(live, snapDef)) return 'changed';
    return null;
  };

  for (const a of c.abilities) {
    const reason = reasonFor(liveA.get(a.id), a);
    if (!reason) {
      reused++;
      continue;
    }
    const v = asVariant(a, 'abl', note);
    idMap.set(a.id, v.id);
    newAbilities.push(v);
    variants.push({ kind: 'ability', originalId: a.id, variantId: v.id, name: a.name, reason });
  }
  for (const p of c.passives) {
    const remapped = remapPassive(p, idMap);
    const refsChanged = stableStringify(remapped) !== stableStringify(p);
    const reason = reasonFor(liveP.get(p.id), p) ?? (refsChanged ? 'references changed' : null);
    if (!reason) {
      reused++;
      continue;
    }
    const v = asVariant(remapped, 'psv', note);
    v.variantOf = p.id;
    idMap.set(p.id, v.id);
    newPassives.push(v);
    variants.push({ kind: 'passive', originalId: p.id, variantId: v.id, name: p.name, reason });
  }

  const classId = newId('cls');
  for (const w of c.weapons) {
    const remappedIds = w.abilityIds.map((a) => remap(a, idMap));
    const refsChanged = remappedIds.join('|') !== w.abilityIds.join('|');
    const liveWeapon = liveW.get(w.id);
    // An approved/implemented live weapon cannot gain the restored class in its compatibility list
    // (that would edit a locked definition), so it is recreated as a variant instead.
    const lockedCompat = !!liveWeapon && isLockedStatus(liveWeapon.status) && w.compatibleClassIds.includes(c.class.id);
    const reason = reasonFor(liveWeapon, w) ?? (refsChanged ? 'references changed' : null) ?? (lockedCompat ? 'locked' : null);
    if (!reason) {
      reused++;
      continue;
    }
    const v = asVariant({ ...w, abilityIds: remappedIds }, 'wpn', note);
    v.variantOf = w.id;
    v.compatibleClassIds = c.class.id && w.compatibleClassIds.includes(c.class.id) ? [classId] : [];
    idMap.set(w.id, v.id);
    newWeapons.push(v);
    variants.push({ kind: 'weapon', originalId: w.id, variantId: v.id, name: w.name, reason });
  }

  const t = nowIso();
  const restored: ClassDesign = {
    ...structuredClone(c.class),
    id: classId,
    name: opts.name?.trim() || `${c.class.name} (restored from ${snap.name})`,
    createdAt: t,
    updatedAt: t,
    revision: 1,
    status: opts.status ?? 'draft',
    archived: false,
    variantOf: null,
    changeNote: note,
    baseAbilityIds: c.class.baseAbilityIds.map((id) => remap(id, idMap)),
    masteryPaths: c.class.masteryPaths.map((p) => ({ ...structuredClone(p), id: newId('mpt'), nodes: p.nodes.map((n) => ({ ...n, refId: remap(n.refId, idMap) })) })),
    derivedFromClassId: c.class.id,
    derivedFromSnapshotId: snap.id,
  };

  const builds: PlayerBuild[] = c.builds
    .filter((b) => b.classId === c.class.id)
    .map((b) => {
      const toggles: Record<Id, boolean> = {};
      for (const [k, v] of Object.entries(b.passiveToggles)) toggles[idMap.get(k) ?? k] = v;
      return {
        ...structuredClone(b),
        id: newId('bld'),
        classId,
        createdAt: t,
        updatedAt: t,
        revision: 1,
        status: 'draft' as const,
        archived: false,
        variantOf: b.id,
        selectedBaseAbilityIds: b.selectedBaseAbilityIds.map((x) => idMap.get(x) ?? x),
        equippedMasteryActiveIds: b.equippedMasteryActiveIds.map((x) => idMap.get(x) ?? x),
        passiveToggles: toggles,
        weaponSetIds: b.weaponSetIds.map((x) => remap(x, idMap)),
      };
    });

  const compat: Id[] = [];
  await write(
    `Restore snapshot ${snap.name} as draft`,
    async (w) => {
      for (const a of newAbilities) await w.put('abilities', a);
      for (const p of newPassives) await w.put('passives', p);
      for (const x of newWeapons) await w.put('weapons', x);
      await w.put('classes', restored);
      for (const b of builds) await w.put('builds', b);
      // Compatibility: reused live weapons that the snapshot class was compatible with.
      for (const sw of c.weapons) {
        if (!sw.compatibleClassIds.includes(c.class.id) || idMap.has(sw.id)) continue;
        const live = await w.get<WeaponSet>('weapons', sw.id);
        if (live && !isLockedStatus(live.status) && !live.compatibleClassIds.includes(classId)) {
          await w.put('weapons', { ...live, compatibleClassIds: [...live.compatibleClassIds, classId], revision: live.revision + 1, updatedAt: t });
          compat.push(live.id);
        }
      }
      for (const v of newWeapons) if (v.compatibleClassIds.includes(classId)) compat.push(v.id);
      // Scenarios referenced by restored builds that no longer exist are recreated from the snapshot.
      const liveScn = new Set(data.scenarios.map((s) => s.id));
      for (const s of c.scenarios) if (!liveScn.has(s.id) && builds.some((b) => b.scenarioId === s.id)) await w.put('scenarios', structuredClone(s));
    },
    { db },
  );
  return { class: restored, variants, reusedCount: reused, builds, weaponsCompat: compat };
}

// ---------------------------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------------------------

export const KIND_ORDER: EntityChange['kind'][] = ['class', 'ability', 'passive', 'weapon', 'build', 'rules', 'scenario', 'target'];
export const KIND_LABEL: Record<EntityChange['kind'], string> = {
  class: 'Class',
  ability: 'Abilities',
  passive: 'Passives',
  weapon: 'Weapon sets',
  build: 'Saved builds',
  rules: 'Global combat rules',
  scenario: 'Scenarios',
  target: 'Balance targets',
};

/** Diff of two contents (snapshots or live). Quantities are reported as whole values. */
export function versionDiff(before: SnapshotContent, after: SnapshotContent): EntityChange[] {
  return diffContent(before, after, { quantityLeaf: true });
}

export function groupChanges(changes: EntityChange[]): { kind: EntityChange['kind']; label: string; items: EntityChange[] }[] {
  return KIND_ORDER.map((kind) => ({ kind, label: KIND_LABEL[kind], items: changes.filter((c) => c.kind === kind) })).filter((g) => g.items.length > 0);
}

/** Display text for a before/after value. Quantities use fmtQ (unknown is never shown as 0). */
export function fmtDiffValue(v: unknown): string {
  if (v === undefined) return '(absent)';
  if (v === null) return '(none)';
  if (isQuantity(v)) return fmtQ(v);
  if (typeof v === 'string') return v === '' ? '(empty)' : v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const s = stableStringify(v);
  return s.length > 160 ? `${s.slice(0, 157)}…` : s;
}

/** Live content of a class, as a snapshot would capture it now. */
export async function liveContent(classId: Id, db: StudioDB = getDb()): Promise<SnapshotContent | null> {
  const cls = await db.classes.get(classId);
  if (!cls) return null;
  return collectSnapshotContent(cls, await dataFor(db));
}

// ---------------------------------------------------------------------------------------------
// Experiments (spec §18.3)
// ---------------------------------------------------------------------------------------------

export type ExperimentSource = { kind: 'class'; classId: Id } | { kind: 'snapshot'; snapshotId: Id };

export async function createExperiment(source: ExperimentSource, opts: { name?: string; hypothesis?: string; notes?: string } = {}, db: StudioDB = getDb()): Promise<{ experiment: Experiment; workingClass: ClassDesign; baseline: Snapshot; variants: RestoredVariant[] }> {
  const t = nowIso();
  const expId = newId('exp');
  if (source.kind === 'snapshot') {
    const snap = await db.snapshots.get(source.snapshotId);
    if (!snap) throw new VersionError('Snapshot not found.');
    const name = opts.name?.trim() || `Experiment on ${snap.content.class.name}`;
    const r = await restoreSnapshotAsDraft(snap.id, { name, status: 'experimental' }, db);
    const experiment: Experiment = { id: expId, name, hypothesis: opts.hypothesis ?? '', notes: opts.notes ?? '', baseClassId: snap.classId, baseSnapshotId: snap.id, workingClassId: r.class.id, status: 'active', createdAt: t, updatedAt: t, sample: snap.sample };
    await write(`Create experiment ${name}`, (w) => w.put('experiments', experiment), { db });
    return { experiment, workingClass: r.class, baseline: snap, variants: r.variants };
  }
  const base = await db.classes.get(source.classId);
  if (!base) throw new VersionError('That class no longer exists.');
  const name = opts.name?.trim() || `Experiment on ${base.name}`;
  const data = await dataFor(db);
  const baseline = { ...(await createSnapshot(base, data, { name: `Baseline for ${name}`, note: 'Automatic baseline taken when the experiment was created.', experimentId: expId })), locked: false };
  const working: ClassDesign = {
    ...structuredClone(base),
    id: newId('cls'),
    name,
    createdAt: t,
    updatedAt: t,
    revision: 1,
    status: 'experimental',
    archived: false,
    variantOf: null,
    changeNote: '',
    masteryPaths: base.masteryPaths.map((p) => ({ ...structuredClone(p), id: newId('mpt') })),
    derivedFromClassId: base.id,
    derivedFromSnapshotId: null,
  };
  const experiment: Experiment = { id: expId, name, hypothesis: opts.hypothesis ?? '', notes: opts.notes ?? '', baseClassId: base.id, baseSnapshotId: baseline.id, workingClassId: working.id, status: 'active', createdAt: t, updatedAt: t, sample: base.sample };
  // Approved weapons are locked: instead of editing their compatibility list, the experiment gets independent variants.
  const variants: RestoredVariant[] = [];
  const weaponMap = new Map<Id, Id>();
  const weaponVariants: WeaponSet[] = [];
  const compatUpdates: WeaponSet[] = [];
  for (const wp of data.weapons) {
    if (!wp.compatibleClassIds.includes(base.id)) continue;
    if (!isLockedStatus(wp.status)) {
      compatUpdates.push({ ...wp, compatibleClassIds: [...wp.compatibleClassIds, working.id], revision: wp.revision + 1, updatedAt: t });
      continue;
    }
    const v = asVariant(wp, 'wpn', `Weapon variant for experiment "${name}"`);
    v.compatibleClassIds = [working.id];
    weaponMap.set(wp.id, v.id);
    weaponVariants.push(v);
    variants.push({ kind: 'weapon', originalId: wp.id, variantId: v.id, name: wp.name, reason: 'locked' });
  }
  const builds: PlayerBuild[] = data.builds
    .filter((b) => b.classId === base.id)
    .map((b) => ({ ...structuredClone(b), id: newId('bld'), classId: working.id, createdAt: t, updatedAt: t, revision: 1, status: 'draft' as const, archived: false, variantOf: b.id, weaponSetIds: b.weaponSetIds.map((x) => remap(x, weaponMap)) }));
  await write(`Create experiment ${name}`, async (w) => {
    await w.put('snapshots', baseline);
    await w.put('classes', working);
    for (const x of weaponVariants) await w.put('weapons', x);
    for (const x of compatUpdates) await w.put('weapons', x);
    for (const b of builds) await w.put('builds', b);
    await w.put('experiments', experiment);
  }, { db });
  return { experiment, workingClass: working, baseline, variants };
}

export async function updateExperiment(id: Id, patch: Partial<Pick<Experiment, 'name' | 'hypothesis' | 'notes'>>, db: StudioDB = getDb()): Promise<Experiment> {
  const e = await db.experiments.get(id);
  if (!e) throw new VersionError('Experiment not found.');
  const next: Experiment = { ...e, ...patch, name: patch.name !== undefined ? patch.name.trim() || e.name : e.name };
  if (stableStringify(next) === stableStringify(e)) return e;
  const saved = { ...next, updatedAt: nowIso() };
  await write(`Edit experiment ${e.name}`, (w) => w.put('experiments', saved), { db, coalesceKey: `experiment:${id}` });
  return saved;
}

export interface ExperimentComparison {
  changes: EntityChange[];
  baseLabel: string;
  /** True when the stable baseline snapshot was used; false = fell back to the live base class. */
  stableBaseline: boolean;
  columns: { baseSnapshotId: Id | null; baseClassId: Id; workingClassId: Id };
}

/** Compare with original: baseline snapshot vs the working class as it is now. */
export async function compareExperiment(e: Experiment, db: StudioDB = getDb()): Promise<ExperimentComparison> {
  const working = await liveContent(e.workingClassId, db);
  if (!working) throw new VersionError('The experiment\'s working class no longer exists.');
  const snap = e.baseSnapshotId ? await db.snapshots.get(e.baseSnapshotId) : undefined;
  let before: SnapshotContent | null = snap?.content ?? null;
  let label = snap ? `baseline "${snap.name}"` : '';
  if (!before) {
    before = await liveContent(e.baseClassId, db);
    label = 'the original class as it is now (no baseline snapshot)';
  }
  if (!before) throw new VersionError('Neither the baseline snapshot nor the original class exists any more.');
  // Compatibility lists naturally differ in class ids between original and copy: normalise
  // "this class" so only real differences remain; content-identical replacements are dropped.
  const norm = (c: SnapshotContent, ids: Id[]): SnapshotContent => ({
    ...c,
    weapons: c.weapons.map((w) => ({ ...w, compatibleClassIds: w.compatibleClassIds.some((x) => ids.includes(x)) ? ['(this class)'] : [] })),
    builds: c.builds.map((b) => ({ ...b, classId: '(this class)' })),
  });
  const changes = versionDiff(norm(before, [e.baseClassId, before.class.id]), norm(working, [e.workingClassId])).filter((c) => c.change !== 'changed' || c.changes.length > 0);
  return { changes, baseLabel: label, stableBaseline: !!snap, columns: { baseSnapshotId: snap ? snap.id : null, baseClassId: e.baseClassId, workingClassId: e.workingClassId } };
}

/** Save the experiment: snapshot of the working class + status "saved". */
export async function saveExperiment(id: Id, db: StudioDB = getDb()): Promise<{ experiment: Experiment; snapshot: Snapshot }> {
  const e = await db.experiments.get(id);
  if (!e) throw new VersionError('Experiment not found.');
  const cls = await db.classes.get(e.workingClassId);
  if (!cls) throw new VersionError('The experiment\'s working class no longer exists.');
  const snap = await createNamedSnapshot(cls.id, { name: `Experiment saved: ${e.name}`, note: e.hypothesis ? `Hypothesis: ${e.hypothesis}` : '', experimentId: e.id }, db);
  const next: Experiment = { ...e, status: 'saved', updatedAt: nowIso() };
  await write(`Save experiment ${e.name}`, (w) => w.put('experiments', next), { db });
  return { experiment: next, snapshot: snap };
}

/** Archive the experiment and its working class in one undoable step (nothing is deleted). */
export async function archiveExperiment(id: Id, db: StudioDB = getDb()): Promise<void> {
  const e = await db.experiments.get(id);
  if (!e) throw new VersionError('Experiment not found.');
  const cls = await db.classes.get(e.workingClassId);
  const t = nowIso();
  await write(`Archive experiment ${e.name}`, async (w) => {
    await w.put('experiments', { ...e, status: 'archived', updatedAt: t });
    if (cls && !cls.archived) await w.put('classes', { ...cls, archived: true, updatedAt: t });
  }, { db });
}

export async function unarchiveExperiment(id: Id, db: StudioDB = getDb()): Promise<void> {
  const e = await db.experiments.get(id);
  if (!e) throw new VersionError('Experiment not found.');
  const cls = await db.classes.get(e.workingClassId);
  const t = nowIso();
  await write(`Restore experiment ${e.name}`, async (w) => {
    await w.put('experiments', { ...e, status: 'active', updatedAt: t });
    if (cls && cls.archived) await w.put('classes', { ...cls, archived: false, updatedAt: t });
  }, { db });
}

export { LockedDesignError };
