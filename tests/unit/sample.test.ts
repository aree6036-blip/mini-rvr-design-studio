import { describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import { newAbility, newBuild, newClass, newWeapon } from '@/domain/factories';
import { q } from '@/domain/quantity';
import { saveEntity } from '@/db/repo';
import { createInSlot, saveBuild } from '@/db/classOps';
import { createExperiment, createNamedSnapshot } from '@/db/versionOps';
import { fillSampleSlots, loadSampleTank, planSampleRemoval, removeSampleContent, sampleCounts, SampleError, setClassSample } from '@/db/sampleOps';
import { buildSampleTank, SAMPLE_CLASS_NAME } from '@/domain/sampleTank';
import { validateClass, validatePassive, validateAbility } from '@/domain/validation';
import { isQuantity } from '@/domain/quantity';
import { MASTERY_NODE_LAYOUT } from '@/domain/types';

describe('sample Tank fixture', () => {
  it('is complete, sample-flagged, original and not approved', () => {
    const t = buildSampleTank();
    expect(t.cls.name).toBe(SAMPLE_CLASS_NAME);
    expect(t.cls.status).not.toBe('approved');
    expect(t.cls.baseAbilityIds.filter(Boolean)).toHaveLength(10);
    const nodes = t.cls.masteryPaths.flatMap((p) => p.nodes);
    expect(nodes).toHaveLength(15);
    expect(nodes.every((n) => n.refId)).toBe(true);
    expect(nodes.filter((n) => n.slotType === 'active')).toHaveLength(6);
    expect(nodes.filter((n) => n.slotType === 'passive')).toHaveLength(9);
    t.cls.masteryPaths.forEach((p) => p.nodes.forEach((n, i) => expect(n.slotType).toBe(MASTERY_NODE_LAYOUT[i]!.slotType)));
    expect(t.weapons).toHaveLength(2);
    for (const e of [t.cls, ...t.abilities, ...t.passives, ...t.weapons]) {
      expect(e.sample).toBe(true);
      expect(e.status).not.toBe('approved');
    }
    // unique ids and names (ability names double as the "original names" check)
    const names = [...t.abilities, ...t.passives].map((x) => x.name);
    expect(new Set(names).size).toBe(names.length);
    for (const w of t.weapons) expect(w.abilityIds.filter(Boolean)).toHaveLength(4);
  });
  it('has provisional but real numbers, never 0 for unknown, and validates without errors', () => {
    const t = buildSampleTank();
    const abilities = new Map(t.abilities.map((a) => [a.id, a]));
    for (const a of t.abilities) {
      expect(a.cooldown.status).toBe('set');
      expect(a.cooldown.value).toBeGreaterThan(0);
      expect(validateAbility(a).filter((w) => w.severity === 'error')).toEqual([]);
      for (const e of a.effects) for (const v of Object.values(e.params)) if (isQuantity(v) && v.status === 'unknown') expect(v.value).toBeNull();
    }
    for (const p of t.passives) expect(validatePassive(p, abilities).filter((w) => w.severity === 'error')).toEqual([]);
    const errors = validateClass(t.cls, abilities, new Map(t.passives.map((p) => [p.id, p])), t.weapons).filter((w) => w.severity === 'error');
    expect(errors).toEqual([]);
  });
});

describe('sample load / remove', () => {
  it('loads once, includes a legal build, and removes everything', async () => {
    const db = await freshDb();
    const r = await loadSampleTank(db);
    expect(r.counts).toEqual({ abilities: 24, passives: 9, weapons: 2 });
    await expect(loadSampleTank(db)).rejects.toBeInstanceOf(SampleError);
    const [b] = await db.builds.toArray();
    expect(b!.sample).toBe(true);
    expect(b!.masteryPoints).toEqual([8, 4, 0]);
    expect(b!.equippedMasteryActiveIds).toHaveLength(2);
    expect(b!.selectedBaseAbilityIds).toHaveLength(4);
    await createNamedSnapshot(r.cls.id, { name: 'Sample snap' }, db);
    const exp = await createExperiment({ kind: 'class', classId: r.cls.id }, {}, db);
    expect(exp.experiment.sample).toBe(true);
    expect(exp.workingClass.sample).toBe(true);
    const c = await sampleCounts(db);
    expect(c.classes).toBe(2);
    expect(c.snapshots).toBe(2); // named + experiment baseline
    expect(c.experiments).toBe(1);
    const removed = await removeSampleContent(db);
    expect(removed.classes).toBe(2);
    for (const t of ['classes', 'abilities', 'passives', 'weapons', 'builds', 'snapshots', 'experiments'] as const) expect(await db.table(t).count()).toBe(0);
  });

  it('never touches owner data and cleans owner weapon compatibility', async () => {
    const db = await freshDb();
    const own = await saveEntity(newAbility({ name: 'Owner Strike', cooldown: q(5, 's') }), { db });
    const ownCls = await saveEntity(newClass('Melee DPS', { name: 'Owner class' }), { db });
    const sample = await loadSampleTank(db);
    const ownWeapon = await saveEntity(newWeapon({ name: 'Owner Sword', abilityIds: [own.id, null, null, null], compatibleClassIds: [ownCls.id, sample.cls.id] }), { db });
    await removeSampleContent(db);
    expect((await db.abilities.get(own.id))!.name).toBe('Owner Strike');
    expect(await db.classes.get(ownCls.id)).toBeTruthy();
    expect((await db.weapons.get(ownWeapon.id))!.compatibleClassIds).toEqual([ownCls.id]);
    expect(await db.abilities.count()).toBe(1);
  });

  it('is blocked, changing nothing, when an owner class uses a sample ability', async () => {
    const db = await freshDb();
    const s = await loadSampleTank(db);
    const owner = newClass('Tank', { name: 'My Tank' });
    owner.baseAbilityIds[0] = s.cls.baseAbilityIds[0]!;
    await saveEntity(owner, { db });
    const before = await sampleCounts(db);
    const plan = await planSampleRemoval(db);
    expect(plan.blockers).toEqual([expect.objectContaining({ ownerKind: 'class', ownerName: 'My Tank' })]);
    await expect(removeSampleContent(db)).rejects.toMatchObject({ name: 'SampleError' });
    expect(await sampleCounts(db)).toEqual(before);
    // Fix: owner removes the reference, removal succeeds.
    await saveEntity({ ...owner, baseAbilityIds: owner.baseAbilityIds.map(() => null) }, { db });
    await removeSampleContent(db);
    expect(await db.classes.get(owner.id)).toBeTruthy();
    expect(await db.abilities.count()).toBe(0);
  });

  it('owner weapon / passive / build references block too', async () => {
    const db = await freshDb();
    const s = await loadSampleTank(db);
    await saveEntity(newWeapon({ name: 'Owner Axe', abilityIds: [s.cls.baseAbilityIds[1]!, null, null, null] }), { db });
    const wp = (await db.weapons.toArray()).find((w) => w.sample)!;
    const ownCls = await saveEntity(newClass('Utility', { name: 'U' }), { db });
    await saveEntity(newBuild(ownCls.id, { name: 'Owner build', weaponSetIds: [wp.id, null] }), { db });
    const plan = await planSampleRemoval(db);
    expect(plan.blockers.map((b) => b.ownerKind).sort()).toEqual(['build', 'weapon']);
  });

  it('a surviving class keeps its snapshots after unmarking', async () => {
    const db = await freshDb();
    const s = await loadSampleTank(db);
    const snap = await createNamedSnapshot(s.cls.id, { name: 'Keep me' }, db);
    expect(snap.sample).toBe(true);
    const r = await setClassSample(s.cls.id, false, db);
    expect(r.marked.classes).toBe(1);
    expect(r.marked.abilities).toBe(24);
    await removeSampleContent(db);
    expect(await db.classes.get(s.cls.id)).toBeTruthy();
    expect(await db.snapshots.get(snap.id)).toBeTruthy();
    expect(await db.abilities.count()).toBe(24);
  });
});

describe('marking and filling', () => {
  it('marks only what belongs to the class and skips shared owner definitions', async () => {
    const db = await freshDb();
    const shared = await saveEntity(newAbility({ name: 'Shared', cooldown: q(5, 's') }), { db });
    const mine = await saveEntity(newAbility({ name: 'Mine', cooldown: q(5, 's') }), { db });
    const other = newClass('Healer', { name: 'Other' });
    other.baseAbilityIds[0] = shared.id;
    await saveEntity(other, { db });
    const cls = newClass('Tank', { name: 'T' });
    cls.baseAbilityIds[0] = shared.id;
    cls.baseAbilityIds[1] = mine.id;
    await saveEntity(cls, { db });
    const w = await saveEntity(newWeapon({ name: 'W', compatibleClassIds: [cls.id] }), { db });
    const w2 = await saveEntity(newWeapon({ name: 'W2', compatibleClassIds: [cls.id, other.id] }), { db });
    const r = await setClassSample(cls.id, true, db);
    expect(r.marked).toMatchObject({ classes: 1, abilities: 1, weapons: 1 });
    expect(r.skipped.join()).toContain('Shared');
    expect(r.skipped.join()).toContain('W2');
    expect((await db.abilities.get(shared.id))!.sample).toBe(false);
    expect((await db.abilities.get(mine.id))!.sample).toBe(true);
    expect((await db.weapons.get(w.id))!.sample).toBe(true);
    expect((await db.weapons.get(w2.id))!.sample).toBe(false);
    // Removal is now blocked because the sample class... no: the sample class holds `shared` (owner) which is fine; owner "Other" is unaffected.
    await removeSampleContent(db);
    expect(await db.abilities.get(shared.id)).toBeTruthy();
    expect(await db.classes.get(other.id)).toBeTruthy();
  });

  it('content created in a sample class and its builds inherit the sample flag', async () => {
    const db = await freshDb();
    const cls = await saveEntity(newClass('Tank', { name: 'T', sample: true }), { db });
    const a = newAbility({ name: 'New thing' });
    await createInSlot(cls, { area: 'base', index: 0 }, a, db);
    expect((await db.abilities.get(a.id))!.sample).toBe(true);
    const b = await saveBuild(newBuild(cls.id), cls, { db });
    expect(b.sample).toBe(true);
  });

  it('fill completes a hand-made sample class without replacing hand-made content', async () => {
    const db = await freshDb();
    const cls = await saveEntity(newClass('Tank', { name: 'Hand made', sample: true }), { db });
    const hand = newAbility({ name: 'Hand ability', cooldown: q(9, 's') });
    const c1 = await createInSlot(cls, { area: 'base', index: 0 }, hand, db);
    const w = await saveEntity(newWeapon({ name: 'Hand weapon', sample: true, compatibleClassIds: [cls.id] }), { db });
    const r = await fillSampleSlots(cls.id, db);
    expect(r).toEqual({ abilities: 9 + 6, passives: 9, weaponAbilities: 4 });
    const after = (await db.classes.get(cls.id))!;
    expect(after.baseAbilityIds[0]).toBe(hand.id);
    expect(after.masteryPaths.map((p) => p.name)).toEqual(['Bulwark', 'Vanguard', 'Warden']);
    expect(after.baseAbilityIds.filter(Boolean)).toHaveLength(10);
    expect(after.masteryPaths.flatMap((p) => p.nodes).every((n) => n.refId)).toBe(true);
    expect((await db.weapons.get(w.id))!.abilityIds.filter(Boolean)).toHaveLength(4);
    expect((await sampleCounts(db)).abilities).toBe(1 + 15 + 4);
    expect(await fillSampleSlots(cls.id, db)).toEqual({ abilities: 0, passives: 0, weaponAbilities: 0 });
    expect(c1.revision).toBeLessThan(after.revision);
  });

  it('marking includes abilities modified by the class\'s own passives', async () => {
    const db = await freshDb();
    const { newPassive, newPassiveRule, newModifier } = await import('@/domain/factories');
    const a = await saveEntity(newAbility({ name: 'Target', cooldown: q(5, 's') }), { db });
    const p = await saveEntity(newPassive({ name: 'Mod', rules: [newPassiveRule({ modifiers: [newModifier({ targetAbilityIds: [a.id], property: 'cooldown', operation: 'percent', value: q(-10, '%') })] })] }), { db });
    const cls = newClass('Tank', { name: 'T' });
    cls.baseAbilityIds[0] = a.id;
    cls.masteryPaths[0]!.nodes[0]!.refId = p.id;
    await saveEntity(cls, { db });
    const r = await setClassSample(cls.id, true, db);
    expect(r.marked).toMatchObject({ classes: 1, abilities: 1, passives: 1 });
    expect(r.skipped).toEqual([]);
  });

  it('refuses to fill a non-sample class', async () => {
    const db = await freshDb();
    const cls = await saveEntity(newClass('Tank', { name: 'Mine' }), { db });
    await expect(fillSampleSlots(cls.id, db)).rejects.toBeInstanceOf(SampleError);
  });
});
