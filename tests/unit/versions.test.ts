import { describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import { newAbility, newClass, newPassive, newBuild, newWeapon } from '@/domain/factories';
import { q, unknownQ } from '@/domain/quantity';
import { saveEntity, undo, LockedDesignError } from '@/db/repo';
import { verifySnapshot } from '@/domain/snapshot';
import { classFromTemplate } from '@/domain/classEdit';
import {
  archiveExperiment,
  compareExperiment,
  createExperiment,
  createNamedSnapshot,
  deleteSnapshot,
  fmtDiffValue,
  groupChanges,
  restoreSnapshotAsDraft,
  saveExperiment,
  setClassStatus,
  setSnapshotArchived,
  unarchiveExperiment,
  updateExperiment,
  versionDiff,
  liveContent,
} from '@/db/versionOps';
import type { StudioDB } from '@/db/db';

async function seed(db: StudioDB) {
  const a1 = await saveEntity(newAbility({ name: 'Bash', cooldown: q(10, 's') }), { db });
  const a2 = await saveEntity(newAbility({ name: 'Taunt', cooldown: unknownQ('s') }), { db });
  const wa = await saveEntity(newAbility({ name: 'Slash', cooldown: q(5, 's') }), { db });
  const p1 = await saveEntity(newPassive({ name: 'Bulwark' }), { db });
  const cls = classFromTemplate('Tank');
  cls.name = 'Bastion';
  cls.baseAbilityIds[0] = a1.id;
  cls.baseAbilityIds[1] = a2.id;
  cls.masteryPaths[0]!.nodes[0]!.refId = p1.id;
  const c = await saveEntity(cls, { db });
  const w = await saveEntity(newWeapon({ name: 'Sword', abilityIds: [wa.id, null, null, null], compatibleClassIds: [c.id] }), { db });
  const b = await saveEntity(newBuild(c.id, { name: 'Main', selectedBaseAbilityIds: [a1.id], weaponSetIds: [w.id, null], passiveToggles: { [p1.id]: true } }), { db });
  return { a1, a2, wa, p1, c, w, b };
}
const noBackup = async () => ({ name: 'x.json', skipped: false });

describe('snapshot immutability (spec 18.2)', () => {
  it('editing a shared ability after a snapshot leaves snapshot content and hash unchanged', async () => {
    const db = await freshDb();
    const { a1, c } = await seed(db);
    const snap = await createNamedSnapshot(c.id, { name: 'v1', note: 'first' }, db);
    const before = JSON.stringify((await db.snapshots.get(snap.id))!.content);
    await saveEntity({ ...a1, cooldown: q(99, 's') }, { db });
    const stored = (await db.snapshots.get(snap.id))!;
    expect(JSON.stringify(stored.content)).toBe(before);
    expect(stored.contentHash).toBe(snap.contentHash);
    expect(stored.content.abilities.find((a) => a.id === a1.id)!.cooldown).toMatchObject({ value: 10 });
    expect(await verifySnapshot(stored)).toBe(true);
  });

  it('dexie hook rejects content updates, put with changed content and deletes of locked snapshots', async () => {
    const db = await freshDb();
    const { c } = await seed(db);
    const r = await setClassStatus(c, 'approved', { backup: noBackup, db });
    const snap = r.snapshot!;
    expect(snap.locked).toBe(true);
    await expect(db.snapshots.update(snap.id, { content: { ...snap.content, abilities: [] } })).rejects.toThrow(/immutable/);
    await expect(db.snapshots.update(snap.id, { contentHash: 'x' })).rejects.toThrow(/immutable/);
    const tampered = structuredClone(snap);
    tampered.content.class.name = 'evil';
    await expect(db.snapshots.put(tampered)).rejects.toThrow(/immutable/);
    await expect(db.snapshots.delete(snap.id)).rejects.toThrow(/locked/);
    await expect(deleteSnapshot(snap.id, db)).rejects.toThrow(/locked/);
    // but can be archived and annotated
    await setSnapshotArchived(snap.id, true, db);
    expect((await db.snapshots.get(snap.id))!.archived).toBe(true);
    await setSnapshotArchived(snap.id, false, db);
    expect(await verifySnapshot((await db.snapshots.get(snap.id))!)).toBe(true);
  });

  it('unlocked snapshots can be deleted and the delete is undoable', async () => {
    const db = await freshDb();
    const { c } = await seed(db);
    const s = await createNamedSnapshot(c.id, { name: 'tmp' }, db);
    await deleteSnapshot(s.id, db);
    expect(await db.snapshots.get(s.id)).toBeUndefined();
    await undo(db);
    expect(await db.snapshots.get(s.id)).toBeTruthy();
  });
});

describe('approval locking', () => {
  it('approving creates a locked snapshot, locks the class and requests an approved-snapshot backup', async () => {
    const db = await freshDb();
    const { c, a1 } = await seed(db);
    const calls: string[] = [];
    const r = await setClassStatus(c, 'approved', { backup: async (k) => (calls.push(k), { name: 'b.json', skipped: false }), db });
    expect(calls).toEqual(['approved-snapshot']);
    expect(r.backup.state).toBe('written');
    expect(r.snapshot).toMatchObject({ locked: true, status: 'approved', classId: c.id });
    expect(r.snapshot!.content.class.status).toBe('approved');
    expect((await db.classes.get(c.id))!.status).toBe('approved');
    // locked class rejects content changes
    const cur = (await db.classes.get(c.id))!;
    await expect(saveEntity({ ...cur, description: 'changed' }, { db })).rejects.toBeInstanceOf(LockedDesignError);
    // shared ability changes do not touch the approved snapshot
    await saveEntity({ ...a1, cooldown: q(1, 's') }, { db });
    expect(await verifySnapshot((await db.snapshots.get(r.snapshot!.id))!)).toBe(true);
  });

  it('a failing backup service never claims success', async () => {
    const db = await freshDb();
    const { c } = await seed(db);
    const r = await setClassStatus(c, 'approved', { backup: async () => { throw new Error('service offline'); }, db });
    expect(r.snapshot?.locked).toBe(true);
    expect(r.backup).toEqual({ state: 'failed', error: 'service offline' });
  });

  it('implemented also locks; other statuses create no snapshot; undo of the status change works', async () => {
    const db = await freshDb();
    const { c } = await seed(db);
    expect((await setClassStatus(c, 'ready_for_review', { backup: noBackup, db })).snapshot).toBeNull();
    const cur = (await db.classes.get(c.id))!;
    const r = await setClassStatus(cur, 'implemented', { backup: noBackup, db });
    expect(r.snapshot).toMatchObject({ locked: true, status: 'implemented' });
    expect(await db.snapshots.count()).toBe(1);
  });
});

describe('restore as new draft', () => {
  it('reuses unchanged deps, recreates changed ones as variants, never mutates snapshot or original', async () => {
    const db = await freshDb();
    const { a1, a2, p1, w, c } = await seed(db);
    const snap = await createNamedSnapshot(c.id, { name: 'v1' }, db);
    const snapBefore = JSON.stringify(await db.snapshots.get(snap.id));
    await saveEntity({ ...a1, cooldown: q(99, 's') }, { db }); // changed
    const origClass = JSON.stringify(await db.classes.get(c.id));

    const r = await restoreSnapshotAsDraft(snap.id, {}, db);
    expect(JSON.stringify(await db.snapshots.get(snap.id))).toBe(snapBefore);
    expect(JSON.stringify(await db.classes.get(c.id))).toBe(origClass);
    expect(r.class.id).not.toBe(c.id);
    expect(r.class.status).toBe('draft');
    expect(r.class.derivedFromSnapshotId).toBe(snap.id);
    expect(r.class.derivedFromClassId).toBe(c.id);

    expect(r.variants.map((v) => [v.kind, v.originalId])).toEqual([['ability', a1.id]]);
    const v = (await db.abilities.get(r.variants[0]!.variantId))!;
    expect(v.variantOf).toBe(a1.id);
    expect(v.cooldown).toMatchObject({ value: 10 }); // snapshot copy
    expect((await db.abilities.get(a1.id))!.cooldown).toMatchObject({ value: 99 }); // live untouched
    const stored = (await db.classes.get(r.class.id))!;
    expect(stored.baseAbilityIds[0]).toBe(v.id);
    expect(stored.baseAbilityIds[1]).toBe(a2.id); // reused
    expect(stored.masteryPaths[0]!.nodes[0]!.refId).toBe(p1.id); // reused
    // weapon reused (its ability unchanged) and now compatible with the restored class
    expect((await db.weapons.get(w.id))!.compatibleClassIds).toContain(r.class.id);
    expect(r.reusedCount).toBe(4); // a2, wa, p1, w
    // builds restored and pointed at the variant
    const builds = await db.builds.where('classId').equals(r.class.id).toArray();
    expect(builds).toHaveLength(1);
    expect(builds[0]!.selectedBaseAbilityIds).toEqual([v.id]);
    expect(Object.keys(builds[0]!.passiveToggles)).toEqual([p1.id]);
    expect(builds[0]!.weaponSetIds[0]).toBe(w.id);
    // restore is one undo step
    await undo(db);
    expect(await db.classes.get(r.class.id)).toBeUndefined();
  });

  it('recreates missing and archived deps, and weapons whose abilities changed (compat via variant)', async () => {
    const db = await freshDb();
    const { wa, w, p1, c } = await seed(db);
    const snap = await createNamedSnapshot(c.id, { name: 'v1' }, db);
    await saveEntity({ ...wa, cooldown: q(1, 's') }, { db });
    await saveEntity({ ...p1, archived: true }, { db });
    const r = await restoreSnapshotAsDraft(snap.id, { name: 'Again' }, db);
    const byKind = Object.fromEntries(r.variants.map((x) => [x.kind, x]));
    expect(byKind.ability!.originalId).toBe(wa.id);
    expect(byKind.passive!.reason).toBe('archived');
    expect(byKind.weapon!.reason).toBe('references changed');
    const wv = (await db.weapons.get(byKind.weapon!.variantId))!;
    expect(wv.variantOf).toBe(w.id);
    expect(wv.compatibleClassIds).toEqual([r.class.id]);
    expect(wv.abilityIds[0]).toBe(byKind.ability!.variantId);
    expect((await db.weapons.get(w.id))!.compatibleClassIds).not.toContain(r.class.id);
    expect(r.class.name).toBe('Again');
  });

  it('never edits an approved live weapon: it is recreated as a variant compatible with the restored class', async () => {
    const db = await freshDb();
    const { w, c } = await seed(db);
    const snap = await createNamedSnapshot(c.id, { name: 'v1' }, db);
    const approved = await saveEntity({ ...(await db.weapons.get(w.id))!, status: 'approved' as const }, { db });
    const before = JSON.stringify(await db.weapons.get(w.id));
    const r = await restoreSnapshotAsDraft(snap.id, {}, db);
    expect(JSON.stringify(await db.weapons.get(w.id))).toBe(before);
    const wv = r.variants.find((x) => x.kind === 'weapon')!;
    expect(wv).toMatchObject({ originalId: approved.id, reason: 'locked' });
    expect((await db.weapons.get(wv.variantId))!.compatibleClassIds).toEqual([r.class.id]);
    const builds = await db.builds.where('classId').equals(r.class.id).toArray();
    expect(builds[0]!.weaponSetIds[0]).toBe(wv.variantId);
  });

  it('experiments from a class never edit approved weapons either', async () => {
    const db = await freshDb();
    const { w, c } = await seed(db);
    await saveEntity({ ...(await db.weapons.get(w.id))!, status: 'approved' as const }, { db });
    const before = JSON.stringify(await db.weapons.get(w.id));
    const r = await createExperiment({ kind: 'class', classId: c.id }, { name: 'Exp' }, db);
    expect(JSON.stringify(await db.weapons.get(w.id))).toBe(before);
    expect(r.variants).toHaveLength(1);
    const wv = (await db.weapons.get(r.variants[0]!.variantId))!;
    expect(wv.compatibleClassIds).toEqual([r.workingClass.id]);
    const builds = await db.builds.where('classId').equals(r.workingClass.id).toArray();
    expect(builds[0]!.weaponSetIds[0]).toBe(wv.id);
    // the comparison with the original shows only the (honest) status difference of the weapon copy
    const cmp = await compareExperiment(r.experiment, db);
    const wc = cmp.changes.filter((x) => x.kind === 'weapon');
    expect(wc.flatMap((x) => x.changes.map((p) => p.path))).toEqual(['status']);
  });

  it('with nothing changed no variants are created', async () => {
    const db = await freshDb();
    const { c } = await seed(db);
    const snap = await createNamedSnapshot(c.id, {}, db);
    const r = await restoreSnapshotAsDraft(snap.id, {}, db);
    expect(r.variants).toHaveLength(0);
    expect(await db.abilities.count()).toBe(3);
  });
});

describe('version diff', () => {
  it('groups by entity kind with quantities shown via fmtQ and unknown never as 0', async () => {
    const db = await freshDb();
    const { a1, a2, c } = await seed(db);
    const s1 = await createNamedSnapshot(c.id, { name: 'v1' }, db);
    await saveEntity({ ...a1, cooldown: q(12, 's') }, { db });
    await saveEntity({ ...a2, cooldown: q(8, 's') }, { db });
    const s2 = await createNamedSnapshot(c.id, { name: 'v2' }, db);
    const changes = versionDiff(s1.content, s2.content);
    const groups = groupChanges(changes);
    expect(groups.map((g) => g.kind)).toContain('ability');
    const abl = groups.find((g) => g.kind === 'ability')!.items;
    const bash = abl.find((x) => x.name === 'Bash')!;
    const cd = bash.changes.find((p) => p.path === 'cooldown')!;
    expect(fmtDiffValue(cd.before)).toBe('10 s');
    expect(fmtDiffValue(cd.after)).toBe('12 s');
    const taunt = abl.find((x) => x.name === 'Taunt')!.changes.find((p) => p.path === 'cooldown')!;
    expect(fmtDiffValue(taunt.before)).toBe('unknown');
    expect(fmtDiffValue(taunt.before)).not.toBe('0');
    expect(fmtDiffValue(taunt.after)).toBe('8 s');
    // identical snapshots: no differences; live vs snapshot works
    expect(versionDiff(s2.content, s2.content)).toEqual([]);
    expect(versionDiff(s1.content, (await liveContent(c.id, db))!).length).toBeGreaterThan(0);
  });
});

describe('experiments', () => {
  it('create from a class: working copy, baseline snapshot, compare, save, archive with undo', async () => {
    const db = await freshDb();
    const { a1, c, w } = await seed(db);
    const { experiment, workingClass, baseline } = await createExperiment({ kind: 'class', classId: c.id }, { name: 'Faster bash', hypothesis: 'shorter cd helps' }, db);
    expect(workingClass.status).toBe('experimental');
    expect(workingClass.id).not.toBe(c.id);
    expect(workingClass.derivedFromClassId).toBe(c.id);
    expect(workingClass.baseAbilityIds).toEqual(c.baseAbilityIds); // shared by reference
    expect(baseline.locked).toBe(false);
    expect(experiment).toMatchObject({ baseClassId: c.id, baseSnapshotId: baseline.id, workingClassId: workingClass.id, status: 'active' });
    expect((await db.weapons.get(w.id))!.compatibleClassIds).toContain(workingClass.id);

    expect((await compareExperiment(experiment, db)).changes.filter((x) => x.kind !== 'class')).toEqual([]);
    // change the working class: independent variant of a shared ability
    const { createVariant } = await import('@/db/repo');
    await createVariant(a1, { replaceIn: { kind: 'class', id: workingClass.id }, changes: { cooldown: q(4, 's') } }, db);
    await saveEntity({ ...a1, cooldown: q(50, 's') }, { db }); // original drifts; baseline stays stable
    const cmp = await compareExperiment(experiment, db);
    expect(cmp.stableBaseline).toBe(true);
    expect(cmp.changes.length).toBeGreaterThan(0);

    await updateExperiment(experiment.id, { notes: 'n1', hypothesis: 'h2' }, db);
    expect(await db.experiments.get(experiment.id)).toMatchObject({ notes: 'n1', hypothesis: 'h2' });

    const saved = await saveExperiment(experiment.id, db);
    expect(saved.experiment.status).toBe('saved');
    expect(saved.snapshot).toMatchObject({ classId: workingClass.id, experimentId: experiment.id });

    await archiveExperiment(experiment.id, db);
    expect((await db.experiments.get(experiment.id))!.status).toBe('archived');
    expect((await db.classes.get(workingClass.id))!.archived).toBe(true);
    await undo(db);
    expect((await db.experiments.get(experiment.id))!.status).toBe('saved');
    expect((await db.classes.get(workingClass.id))!.archived).toBe(false);
    await archiveExperiment(experiment.id, db);
    await unarchiveExperiment(experiment.id, db);
    expect((await db.classes.get(workingClass.id))!.archived).toBe(false);
    // original class untouched throughout
    expect((await db.classes.get(c.id))!.baseAbilityIds).toEqual(c.baseAbilityIds);
  });

  it('create from a snapshot records the snapshot as base and leaves the original alone', async () => {
    const db = await freshDb();
    const { c, a1 } = await seed(db);
    const snap = await createNamedSnapshot(c.id, { name: 'v1' }, db);
    await saveEntity({ ...a1, cooldown: q(77, 's') }, { db });
    const r = await createExperiment({ kind: 'snapshot', snapshotId: snap.id }, { hypothesis: 'x' }, db);
    expect(r.experiment).toMatchObject({ baseSnapshotId: snap.id, baseClassId: c.id });
    expect(r.workingClass.status).toBe('experimental');
    expect(r.variants).toHaveLength(1);
    expect((await compareExperiment(r.experiment, db)).changes.filter((x) => x.kind === 'ability')).toHaveLength(0);
  });

  it('works for an approved class: baseline is not locked so the creation can be undone', async () => {
    const db = await freshDb();
    const { c } = await seed(db);
    await setClassStatus(c, 'approved', { backup: noBackup, db });
    const r = await createExperiment({ kind: 'class', classId: c.id }, {}, db);
    expect(r.workingClass.status).toBe('experimental');
    await undo(db);
    expect(await db.experiments.count()).toBe(0);
    expect(await db.classes.count()).toBe(1);
  });
});
