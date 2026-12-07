import { describe, expect, it } from 'vitest';
import { newAbility, newBuild, newClass, newPassive, newWeapon } from '@/domain/factories';
import { accessibleAbilityIds, allocationErrors, buildIssues, canIncrease, computeUnlocks, hotbar, isPassiveEnabled, normalizeAllocation, reconcileBuild, unlockCounts, activePassiveIds } from '@/domain/mastery';
import type { ClassDesign } from '@/domain/types';

function fullClass(): { cls: ClassDesign; actives: string[][]; passives: string[][] } {
  const cls = newClass('Tank');
  const actives: string[][] = [];
  const passives: string[][] = [];
  cls.masteryPaths.forEach((p, pi) => {
    actives.push([]);
    passives.push([]);
    p.nodes.forEach((n) => {
      const id = n.slotType === 'active' ? newAbility({ category: 'mastery' }).id : newPassive().id;
      n.refId = id;
      (n.slotType === 'active' ? actives[pi]! : passives[pi]!).push(id);
    });
  });
  cls.baseAbilityIds = cls.baseAbilityIds.map(() => newAbility().id);
  return { cls, actives, passives };
}

describe('mastery structure (CA-04)', () => {
  it('8/2/2 unlocks five passives and one active', () => {
    expect(unlockCounts([8, 2, 2])).toEqual({ actives: 1, passives: 5 });
  });
  it('10/2/0 unlocks four passives and two actives', () => {
    expect(unlockCounts([10, 2, 0])).toEqual({ actives: 2, passives: 4 });
  });
  it('8/4/0 and 6/6/0 unlock four passives and two actives', () => {
    expect(unlockCounts([8, 4, 0])).toEqual({ actives: 2, passives: 4 });
    expect(unlockCounts([6, 6, 0])).toEqual({ actives: 2, passives: 4 });
  });
  it('4/4/4 unlocks three actives but only two can be equipped', () => {
    const { cls, actives } = fullClass();
    const u = computeUnlocks(cls, [4, 4, 4]);
    expect(u.actives.length).toBe(3);
    expect(u.passives.length).toBe(3);
    const b = reconcileBuild(newBuild(cls.id, { masteryPoints: [4, 4, 4], equippedMasteryActiveIds: [actives[0]![0]!, actives[1]![0]!, actives[2]![0]!] }), cls);
    expect(b.equippedMasteryActiveIds).toHaveLength(2);
  });
  it('max five unlocked passives for any legal allocation', () => {
    for (let a = 0; a <= 10; a++) for (let b = 0; b <= 10 && a + b <= 12; b++) {
      const c = Math.min(10, 12 - a - b);
      expect(unlockCounts([a, b, c]).passives).toBeLessThanOrEqual(5);
    }
  });
  it('enforces 10-rank maximum and 12 points', () => {
    expect(normalizeAllocation([11, 5, 5])).toEqual([10, 2, 0]);
    expect(allocationErrors([11, 0, 0])).not.toHaveLength(0);
    expect(allocationErrors([6, 6, 1])).not.toHaveLength(0);
    expect(allocationErrors([8, 2, 2])).toHaveLength(0);
    expect(canIncrease([10, 2, 0], 0)).toBe(false);
    expect(canIncrease([8, 4, 0], 2)).toBe(false);
    expect(canIncrease([8, 2, 0], 2)).toBe(true);
  });
  it('reducing ranks removes illegal equipped actives', () => {
    const { cls, actives } = fullClass();
    let b = newBuild(cls.id, { masteryPoints: [10, 2, 0], equippedMasteryActiveIds: [actives[0]![0]!, actives[0]![1]!] });
    b = reconcileBuild(b, cls);
    expect(b.equippedMasteryActiveIds).toHaveLength(2);
    b = reconcileBuild({ ...b, masteryPoints: [8, 2, 0] }, cls);
    expect(b.equippedMasteryActiveIds).toEqual([actives[0]![0]]);
    b = reconcileBuild({ ...b, masteryPoints: [2, 2, 0] }, cls);
    expect(b.equippedMasteryActiveIds).toEqual([]);
  });
  it('passive toggles preserve spent points and survive re-unlock', () => {
    const { cls, passives } = fullClass();
    const pmap = new Map(passives.flat().map((id) => [id, newPassive({ id })]));
    let b = newBuild(cls.id, { masteryPoints: [8, 2, 2] });
    expect(activePassiveIds(b, cls, pmap)).toHaveLength(5);
    b = { ...b, passiveToggles: { [passives[0]![1]!]: false } };
    expect(activePassiveIds(b, cls, pmap)).toHaveLength(4);
    expect(b.masteryPoints).toEqual([8, 2, 2]);
    // lower then raise again: still disabled
    b = reconcileBuild({ ...b, masteryPoints: [4, 2, 2] }, cls);
    b = reconcileBuild({ ...b, masteryPoints: [8, 2, 2] }, cls);
    expect(isPassiveEnabled(b, passives[0]![1]!, pmap.get(passives[0]![1]!))).toBe(false);
    expect(computeUnlocks(cls, b.masteryPoints).passives).toHaveLength(5);
  });
  it('selects at most four class abilities from the class', () => {
    const { cls } = fullClass();
    const ids = cls.baseAbilityIds as string[];
    const b = reconcileBuild(newBuild(cls.id, { selectedBaseAbilityIds: [...ids.slice(0, 6), 'abl_foreign'] }), cls);
    expect(b.selectedBaseAbilityIds).toEqual(ids.slice(0, 4));
  });
});

describe('weapons and hotbar (CA-07, 5.1)', () => {
  it('swapping weapon sets changes only slots 1-4', () => {
    const { cls, actives } = fullClass();
    const w1 = newWeapon({ abilityIds: [newAbility().id, newAbility().id, newAbility().id, newAbility().id], compatibleClassIds: [cls.id] });
    const w2 = newWeapon({ abilityIds: [newAbility().id, newAbility().id, newAbility().id, newAbility().id], compatibleClassIds: [cls.id] });
    const weapons = new Map([w1, w2].map((w) => [w.id, w]));
    const b = newBuild(cls.id, { weaponSetIds: [w1.id, w2.id], selectedBaseAbilityIds: (cls.baseAbilityIds as string[]).slice(0, 4), masteryPoints: [10, 2, 0], equippedMasteryActiveIds: actives[0]! });
    const h0 = hotbar(b, weapons, 0);
    const h1 = hotbar(b, weapons, 1);
    expect(h0.map((s) => s.key).join('')).toBe('1234567890');
    for (let i = 0; i < 4; i++) expect(h0[i]!.abilityId).not.toBe(h1[i]!.abilityId);
    for (let i = 4; i < 10; i++) expect(h0[i]!.abilityId).toBe(h1[i]!.abilityId);
    expect(accessibleAbilityIds(b, weapons)).toHaveLength(14);
  });
  it('flags incompatible weapons', () => {
    const { cls } = fullClass();
    const w = newWeapon({ compatibleClassIds: [] });
    const issues = buildIssues(newBuild(cls.id, { weaponSetIds: [w.id, null] }), cls, new Map([[w.id, w]]));
    expect(issues.some((i) => i.code === 'incompatible_weapon')).toBe(true);
  });
});
