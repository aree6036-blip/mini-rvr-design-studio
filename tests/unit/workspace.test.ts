import { describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import { createVariant, duplicateEntity, LockedDesignError, redo, removeEntity, saveEntity, undo, whereUsed, write } from '@/db/repo';
import { exportWorkspace, migrateData, restoreWorkspace, validateBackup } from '@/db/workspace';
import { newAbility, newBuild, newClass, newPassive, newWeapon } from '@/domain/factories';
import { createSnapshot, diffContent, verifySnapshot, type WorkspaceData } from '@/domain/snapshot';
import { q } from '@/domain/quantity';
import type { StudioDB } from '@/db/db';

async function data(db: StudioDB): Promise<WorkspaceData> {
  return { classes: await db.classes.toArray(), abilities: await db.abilities.toArray(), passives: await db.passives.toArray(), weapons: await db.weapons.toArray(), builds: await db.builds.toArray(), rules: (await db.rules.get('global'))!, scenarios: await db.scenarios.toArray(), targets: await db.targets.toArray() };
}

async function seed(db: StudioDB) {
  const a1 = await saveEntity(newAbility({ name: 'Shield Bash', cooldown: q(10, 's') }), { db });
  const a2 = await saveEntity(newAbility({ name: 'Taunt', cooldown: q(15, 's') }), { db });
  const p1 = await saveEntity(newPassive({ name: 'Bulwark' }), { db });
  const cls = newClass('Tank', { name: 'Test Tank' });
  cls.baseAbilityIds[0] = a1.id;
  cls.baseAbilityIds[1] = a2.id;
  cls.masteryPaths[0]!.nodes[0]!.refId = p1.id;
  cls.masteryPaths[0]!.nodes[1]!.refId = a2.id;
  await saveEntity(cls, { db });
  const other = newClass('Healer', { name: 'Other' });
  other.baseAbilityIds[0] = a1.id;
  await saveEntity(other, { db });
  const w = await saveEntity(newWeapon({ name: 'Sword and Board', abilityIds: [a1.id, null, null, null], compatibleClassIds: [cls.id] }), { db });
  await saveEntity(newBuild(cls.id, { name: 'B1', weaponSetIds: [w.id, null] }), { db });
  return { a1, a2, p1, cls, other, w };
}

describe('repository and versioning', () => {
  it('bumps revision on content change only', async () => {
    const db = await freshDb();
    const a = await saveEntity(newAbility({ name: 'X' }), { db });
    expect(a.revision).toBe(1);
    const b = await saveEntity({ ...a, name: 'Y' }, { db });
    expect(b.revision).toBe(2);
    const c = await saveEntity({ ...b, status: 'experimental' }, { db });
    expect(c.revision).toBe(2);
  });
  it('undo and redo', async () => {
    const db = await freshDb();
    const a = await saveEntity(newAbility({ name: 'X' }), { db });
    await saveEntity({ ...a, name: 'Y' }, { db });
    await undo(db);
    expect((await db.abilities.get(a.id))!.name).toBe('X');
    await redo(db);
    expect((await db.abilities.get(a.id))!.name).toBe('Y');
    await undo(db);
    await undo(db);
    expect(await db.abilities.get(a.id)).toBeUndefined();
  });
  it('usage indicators and shared ability variants', async () => {
    const db = await freshDb();
    const { a1, cls, other, w } = await seed(db);
    const u = await whereUsed(a1.id, db);
    expect(new Set(u.classes.map((c) => c.id))).toEqual(new Set([cls.id, other.id]));
    expect(u.weapons.map((x) => x.id)).toEqual([w.id]);
    const v = await createVariant(a1, { replaceIn: { kind: 'class', id: cls.id }, changes: { cooldown: q(5, 's') } }, db);
    expect((await db.classes.get(cls.id))!.baseAbilityIds[0]).toBe(v.id);
    expect((await db.classes.get(other.id))!.baseAbilityIds[0]).toBe(a1.id);
    expect((await db.abilities.get(a1.id))!.cooldown.value).toBe(10);
    expect(v.variantOf).toBe(a1.id);
  });
  it('archives referenced definitions instead of deleting', async () => {
    const db = await freshDb();
    const { a1 } = await seed(db);
    expect(await removeEntity(a1, db)).toBe('archived');
    expect((await db.abilities.get(a1.id))!.archived).toBe(true);
    const lone = await saveEntity(newAbility({ name: 'Lone' }), { db });
    expect(await removeEntity(lone, db)).toBe('deleted');
  });
  it('approved designs are locked', async () => {
    const db = await freshDb();
    const { cls } = await seed(db);
    const c = (await db.classes.get(cls.id))!;
    const approved = await saveEntity({ ...c, status: 'approved' }, { db });
    await expect(saveEntity({ ...approved, name: 'Changed' }, { db })).rejects.toBeInstanceOf(LockedDesignError);
    await expect(saveEntity({ ...approved, status: 'draft' }, { db })).resolves.toBeTruthy();
  });
  it('duplicating a class keeps weapon compatibility', async () => {
    const db = await freshDb();
    const { cls, w } = await seed(db);
    const copy = await duplicateEntity((await db.classes.get(cls.id))!, db);
    expect((await db.weapons.get(w.id))!.compatibleClassIds).toContain(copy.id);
    expect(copy.masteryPaths[0]!.id).not.toBe(cls.masteryPaths[0]!.id);
  });
});

describe('snapshot integrity (18.2 / 24.5)', () => {
  it('captures dependencies and is immune to later shared edits', async () => {
    const db = await freshDb();
    const { a1, p1, cls, w } = await seed(db);
    const snap = await createSnapshot((await db.classes.get(cls.id))!, await data(db), { name: 'v1', status: 'approved' });
    await db.snapshots.add(snap);
    expect(snap.content.abilities.map((a) => a.id).sort()).toEqual([a1.id, cls.baseAbilityIds[1]].sort());
    expect(snap.content.passives.map((p) => p.id)).toEqual([p1.id]);
    expect(snap.content.weapons.map((x) => x.id)).toEqual([w.id]);
    expect(snap.content.builds).toHaveLength(1);
    expect(snap.locked).toBe(true);
    // Edit the shared ability
    await saveEntity({ ...(await db.abilities.get(a1.id))!, cooldown: q(99, 's') }, { db });
    const stored = (await db.snapshots.get(snap.id))!;
    expect(stored.content.abilities.find((a) => a.id === a1.id)!.cooldown.value).toBe(10);
    expect(await verifySnapshot(stored)).toBe(true);
    // Direct modification attempts fail
    await expect(db.snapshots.update(snap.id, { content: { ...stored.content, abilities: [] } })).rejects.toThrow(/immutable/);
    await expect(db.snapshots.delete(snap.id)).rejects.toThrow(/locked/);
    await db.snapshots.update(snap.id, { note: 'notes are editable' });
    // Version comparison identifies the change
    const now = await createSnapshot((await db.classes.get(cls.id))!, await data(db), { name: 'v2' });
    const diff = diffContent(stored.content, now.content);
    const ch = diff.find((d) => d.kind === 'ability' && d.afterId === a1.id)!;
    expect(ch.changes.map((c) => c.path)).toContain('cooldown.value');
    expect(ch.changes.find((c) => c.path === 'cooldown.value')).toMatchObject({ before: 10, after: 99 });
  });
  it('tampered snapshots fail verification', async () => {
    const db = await freshDb();
    const { cls } = await seed(db);
    const snap = await createSnapshot((await db.classes.get(cls.id))!, await data(db), { name: 'v1' });
    const t = structuredClone(snap);
    t.content.class.name = 'tampered';
    expect(await verifySnapshot(t)).toBe(false);
  });
  it('diff matches experimental variants to originals', async () => {
    const db = await freshDb();
    const { a1, cls } = await seed(db);
    const before = await createSnapshot((await db.classes.get(cls.id))!, await data(db), { name: 'a' });
    const copy = await duplicateEntity((await db.classes.get(cls.id))!, db);
    await createVariant(a1, { replaceIn: { kind: 'class', id: copy.id }, changes: { cooldown: q(7, 's') } }, db);
    const after = await createSnapshot((await db.classes.get(copy.id))!, await data(db), { name: 'b' });
    const d = diffContent(before.content, after.content);
    // a1 is still used by the shared weapon, so the variant shows as an added ability linked by variantOf
    const added = d.find((x) => x.kind === 'ability' && x.change === 'added')!;
    expect(added).toBeTruthy();
    const cc = d.find((x) => x.kind === 'class')!;
    expect(cc.changes.find((c) => c.path === 'baseAbilityIds[0]')).toMatchObject({ before: a1.id, after: added.afterId });
    // When the original is not part of the new design, the variant is matched to it
    const before2 = { ...before.content, weapons: [] };
    const after2 = { ...after.content, weapons: [], abilities: after.content.abilities.filter((x) => x.id !== a1.id) };
    const ab = diffContent({ ...before2, abilities: before.content.abilities }, after2).find((x) => x.kind === 'ability' && x.beforeId === a1.id)!;
    expect(ab.change).toBe('changed');
    expect(ab.changes.find((c) => c.path === 'cooldown.value')).toMatchObject({ before: 10, after: 7 });
  });
});

describe('backup and restore (24.7)', () => {
  it('round-trips the workspace and survives cleared storage', async () => {
    const db = await freshDb();
    await seed(db);
    const backup = await exportWorkspace('manual', 'test', db);
    expect((await validateBackup(backup, db)).ok).toBe(true);
    const db2 = await freshDb(); // simulates cleared browser storage
    expect(await db2.abilities.count()).toBe(0);
    await restoreWorkspace(JSON.parse(JSON.stringify(backup)), db2);
    expect(await db2.abilities.count()).toBe(await db.abilities.count());
    expect(await db2.classes.toArray()).toEqual(await db.classes.toArray());
  });
  it('rejects corrupt backups without touching the workspace', async () => {
    const db = await freshDb();
    await seed(db);
    const backup = await exportWorkspace('manual', '', db);
    const bad = structuredClone(backup);
    (bad.data.abilities![0] as { name: string }).name = 'tampered';
    const v = await validateBackup(bad, db);
    expect(v.ok).toBe(false);
    expect(v.errors.join()).toMatch(/Checksum/);
    const before = await db.abilities.count();
    await expect(restoreWorkspace(bad, db)).rejects.toThrow();
    expect(await db.abilities.count()).toBe(before);
    // schema-invalid record with a recomputed checksum is also rejected
    const bad2 = structuredClone(backup);
    (bad2.data.classes![0] as { baseAbilityIds: unknown[] }).baseAbilityIds = [1, 2];
    const { sha256Hex } = await import('@/domain/snapshot');
    const { stableStringify } = await import('@/domain/validation');
    bad2.payloadHash = await sha256Hex(stableStringify(bad2.data));
    expect((await validateBackup(bad2, db)).ok).toBe(false);
  });
  it('rejects backups from a newer schema and runs migrations in order', () => {
    expect(() => migrateData({}, 99)).toThrow(/newer/);
    const reg = { 0: (d: Record<string, unknown[]>) => ({ ...d, abilities: (d.abilities ?? []).map((a) => ({ ...(a as object), migrated: true })) }) };
    const out = migrateData({ abilities: [{ id: 'x' }] }, 0, 1, reg);
    expect(out.abilities).toEqual([{ id: 'x', migrated: true }]);
    expect(() => migrateData({}, 0, 2, reg)).toThrow(/No migration/);
  });
});
