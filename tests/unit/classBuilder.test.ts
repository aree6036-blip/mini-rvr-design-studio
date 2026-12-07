import { describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import { newAbility, newBuild, newClass, newWeapon } from '@/domain/factories';
import { assignToSlot, classFromTemplate, clearPath, clearSlot, duplicatePathInto, moveSlot, normalizeStructure, parseSlotKey, rejectReason, slotAccepts, slotKey, swapPaths, setWeaponCompat, type SlotRef } from '@/domain/classEdit';
import { adaptIntoSlot, createInSlot, saveBuild, saveClass, toggleCompat } from '@/db/classOps';
import { duplicateEntity, saveEntity, undo } from '@/db/repo';
import { hotbar } from '@/domain/mastery';
import { ARCHETYPES, type ResearchEntry } from '@/domain/types';

const base = (index: number): SlotRef => ({ area: 'base', index });
const node = (pathIndex: number, nodeIndex: number): SlotRef => ({ area: 'node', pathIndex, nodeIndex });

describe('class structure editing (CA-01..04)', () => {
  it('templates give empty, correctly structured classes for all six archetypes', () => {
    for (const a of ARCHETYPES) {
      const c = classFromTemplate(a);
      expect(c.archetype).toBe(a);
      expect(c.baseAbilityIds).toHaveLength(10);
      expect(c.baseAbilityIds.every((x) => x === null)).toBe(true);
      expect(c.masteryPaths).toHaveLength(3);
      for (const p of c.masteryPaths) expect(p.nodes.map((n) => `${n.rank}${n.slotType[0]}`)).toEqual(['2p', '4a', '6p', '8p', '10a']);
    }
    expect(classFromTemplate('Tank', ['New Tank']).name).toBe('New Tank 2');
  });

  it('enforces active/passive slot types with explanatory reasons', () => {
    const c = newClass();
    expect(slotAccepts(c, base(0))).toBe('ability');
    expect(slotAccepts(c, node(0, 0))).toBe('passive');
    expect(slotAccepts(c, node(0, 1))).toBe('ability');
    expect(slotAccepts(c, node(2, 4))).toBe('ability');
    expect(rejectReason(c, base(3), 'passive')).toMatch(/active abilities only/);
    expect(rejectReason(c, node(1, 2), 'ability')).toMatch(/holds a passive/);
    expect(rejectReason(c, node(1, 1), 'passive')).toMatch(/holds an active/);
    const bad = assignToSlot(c, node(0, 0), { id: 'a1', kind: 'ability' });
    expect(bad.ok).toBe(false);
    const good = assignToSlot(c, node(0, 0), { id: 'p1', kind: 'passive' });
    expect(good.ok && good.cls.masteryPaths[0]!.nodes[0]!.refId).toBe('p1');
    expect(c.masteryPaths[0]!.nodes[0]!.refId).toBeNull(); // immutable
  });

  it('reorders base slots and swaps nodes only when types fit', () => {
    let c = newClass();
    c.baseAbilityIds = ['a', 'b', 'c', null, null, null, null, null, null, null];
    let r = moveSlot(c, base(0), base(2));
    expect(r.ok && r.cls.baseAbilityIds.slice(0, 3)).toEqual(['b', 'c', 'a']);
    c = assignToSlot(c, node(0, 1), { id: 'm1', kind: 'ability' }).ok ? (assignToSlot(c, node(0, 1), { id: 'm1', kind: 'ability' }) as { cls: typeof c }).cls : c;
    r = moveSlot(c, node(0, 1), node(1, 4));
    expect(r.ok && [r.cls.masteryPaths[0]!.nodes[1]!.refId, r.cls.masteryPaths[1]!.nodes[4]!.refId]).toEqual([null, 'm1']);
    expect(moveSlot(c, node(0, 1), node(1, 0)).ok).toBe(false);
    r = moveSlot(c, base(1), node(2, 1));
    expect(r.ok && [r.cls.baseAbilityIds[1], r.cls.masteryPaths[2]!.nodes[1]!.refId]).toEqual([null, 'b']);
    expect(moveSlot(c, base(5), base(1)).ok).toBe(false); // empty source
    expect(clearSlot(c, base(0)).baseAbilityIds[0]).toBeNull();
  });

  it('duplicates, clears and swaps paths; normalizes drifted structure', () => {
    let c = newClass();
    c.masteryPaths[0] = { ...c.masteryPaths[0]!, name: 'Bulwark', nodes: c.masteryPaths[0]!.nodes.map((n) => ({ ...n, refId: `x${n.rank}` })) };
    const d = duplicatePathInto(c, 0, 2);
    expect(d.masteryPaths[2]!.name).toBe('Bulwark (copy)');
    expect(d.masteryPaths[2]!.id).toBe(c.masteryPaths[2]!.id);
    expect(d.masteryPaths[2]!.nodes.map((n) => n.refId)).toEqual(['x2', 'x4', 'x6', 'x8', 'x10']);
    expect(clearPath(d, 2).masteryPaths[2]!.nodes.every((n) => !n.refId)).toBe(true);
    expect(swapPaths(c, 0, 1).masteryPaths[1]!.name).toBe('Bulwark');
    c = { ...c, baseAbilityIds: ['a'], masteryPaths: c.masteryPaths.map((p) => ({ ...p, nodes: p.nodes.slice(0, 2) })) };
    const n = normalizeStructure(c);
    expect(n.baseAbilityIds).toHaveLength(10);
    expect(n.masteryPaths[0]!.nodes).toHaveLength(5);
    expect(n.masteryPaths[0]!.nodes[1]!.refId).toBe('x4');
  });

  it('parses slot keys defensively', () => {
    expect(parseSlotKey(slotKey(base(9)))).toEqual(base(9));
    expect(parseSlotKey(slotKey(node(2, 4)))).toEqual(node(2, 4));
    expect(parseSlotKey('base:10')).toBeNull();
    expect(parseSlotKey('node:3:0')).toBeNull();
    expect(parseSlotKey('junk')).toBeNull();
  });

  it('toggles weapon compatibility without duplicates', () => {
    const w = newWeapon();
    const on = setWeaponCompat(w, 'c1', true);
    expect(on.compatibleClassIds).toEqual(['c1']);
    expect(setWeaponCompat(on, 'c1', true)).toBe(on);
    expect(setWeaponCompat(on, 'c1', false).compatibleClassIds).toEqual([]);
  });
});

describe('class builder persistence', () => {
  const entry = (kind: 'active' | 'passive'): ResearchEntry =>
    ({ id: `R-${kind}`, original_name: kind === 'active' ? 'Shield Bash' : 'Stalwart', source_game: 'RoR', profession: 'Ironbreaker', specialization: null, content_type: 'ability', kind, description: 'desc', source_description: null, primary_archetype: 'Tank', secondary_archetypes: [], archetype_tags: [], mechanic_tags: ['stun'], mechanic_families: [] }) as unknown as ResearchEntry;

  it('adapts research into a matching slot in one undo step, never copying numbers', async () => {
    const db = await freshDb();
    const c = await saveEntity(newClass('Tank'), { db });
    const { def, cls } = await adaptIntoSlot(c, base(0), entry('active'), new Map(), db);
    expect(def.kind).toBe('ability');
    expect(def.kind === 'ability' && def.category).toBe('class');
    expect(def.kind === 'ability' && def.cooldown.status).toBe('unknown');
    expect(def.sourceResearchIds).toEqual(['R-active']);
    expect(cls.baseAbilityIds[0]).toBe(def.id);
    expect((await db.classes.get(c.id))!.baseAbilityIds[0]).toBe(def.id);
    await expect(adaptIntoSlot(cls, base(1), entry('passive'), new Map(), db)).rejects.toThrow(/passive record/);
    const p = await adaptIntoSlot(cls, node(0, 0), entry('passive'), new Map(), db);
    expect(p.def.kind).toBe('passive');
    await undo(db);
    expect(await db.passives.get(p.def.id)).toBeUndefined();
    expect((await db.classes.get(c.id))!.masteryPaths[0]!.nodes[0]!.refId).toBeNull();
  });

  it('creates new definitions in slots and refuses locked classes', async () => {
    const db = await freshDb();
    const c = await saveEntity(newClass('Healer'), { db });
    const next = await createInSlot(c, node(1, 1), newAbility({ name: 'Mend', category: 'mastery' }), db);
    expect(next.masteryPaths[1]!.nodes[1]!.refId).toBeTruthy();
    await expect(createInSlot(c, node(1, 0), newAbility({ name: 'X' }), db)).rejects.toThrow();
    const locked = await saveEntity({ ...next, status: 'approved' as const }, { db });
    await expect(createInSlot(locked, base(0), newAbility(), db)).rejects.toThrow(/locked/);
  });

  it('keeps builds legal when the class changes (unequips removed mastery actives)', async () => {
    const db = await freshDb();
    const a = await saveEntity(newAbility({ name: 'Cap', category: 'mastery' }), { db });
    const b0 = await saveEntity(newAbility({ name: 'Base' }), { db });
    const c = newClass('Tank');
    c.baseAbilityIds[0] = b0.id;
    c.masteryPaths[0]!.nodes[1]!.refId = a.id;
    await saveEntity(c, { db });
    const build = await saveBuild(newBuild(c.id, { masteryPoints: [4, 0, 0], selectedBaseAbilityIds: [b0.id], equippedMasteryActiveIds: [a.id] }), c, { db });
    expect(build.equippedMasteryActiveIds).toEqual([a.id]);
    await saveClass({ ...c, baseAbilityIds: c.baseAbilityIds.map(() => null), masteryPaths: c.masteryPaths.map((p) => ({ ...p, nodes: p.nodes.map((n) => ({ ...n, refId: null })) })) }, { db });
    const after = (await db.builds.get(build.id))!;
    expect(after.equippedMasteryActiveIds).toEqual([]);
    expect(after.selectedBaseAbilityIds).toEqual([]);
  });

  it('duplicates classes (copy and variant) keeping weapon compatibility', async () => {
    const db = await freshDb();
    const c = await saveEntity(newClass('Utility', { name: 'Engineer' }), { db });
    const w = await saveEntity(newWeapon({ name: 'Wrench', compatibleClassIds: [c.id] }), { db });
    const copy = await duplicateEntity(c, db);
    const v = await duplicateEntity(c, db, { variant: true });
    expect(copy.name).toBe('Engineer (copy)');
    expect(v.name).toBe('Engineer (variant)');
    expect(v.variantOf).toBe(c.id);
    expect(v.masteryPaths[0]!.id).not.toBe(c.masteryPaths[0]!.id);
    expect((await db.weapons.get(w.id))!.compatibleClassIds).toEqual([c.id, copy.id, v.id]);
    await toggleCompat((await db.weapons.get(w.id))!, copy.id, false, db);
    expect((await db.weapons.get(w.id))!.compatibleClassIds).toEqual([c.id, v.id]);
  });

  it('hotbar swaps only slots 1-4 between weapon sets', () => {
    const b = newBuild('c', { weaponSetIds: ['w1', 'w2'], selectedBaseAbilityIds: ['c1', 'c2'], equippedMasteryActiveIds: ['m1'] });
    const ws = new Map([
      ['w1', newWeapon({ id: 'w1', abilityIds: ['a', 'b', 'c', 'd'] })],
      ['w2', newWeapon({ id: 'w2', abilityIds: ['e', null, 'g', 'h'] })],
    ]);
    const h0 = hotbar(b, ws, 0).map((s) => s.abilityId);
    const h1 = hotbar(b, ws, 1).map((s) => s.abilityId);
    expect(h0).toEqual(['a', 'b', 'c', 'd', 'c1', 'c2', null, null, 'm1', null]);
    expect(h1.slice(0, 4)).toEqual(['e', null, 'g', 'h']);
    expect(h1.slice(4)).toEqual(h0.slice(4));
  });
});

