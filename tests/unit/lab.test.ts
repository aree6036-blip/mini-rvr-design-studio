import { describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import { newAbility, newBuild, newClass, newModifier, newPassive, newPassiveRule, newWeapon, defaultRules, defaultScenarios } from '@/domain/factories';
import { newEffect } from '@/domain/effects';
import { EFFECT_CATALOG } from '@/domain/effects';
import { q } from '@/domain/quantity';
import type { Ability, Effect, PlayerBuild, Snapshot } from '@/domain/types';
import { abilitySetLoadout, buildLoadout, classLoadout, resolveSubject, snapshotLoadout, weaponLoadout, type LoadoutData } from '@/domain/loadout';
import { analyzeLoadout } from '@/domain/lab';
import { DIMENSIONS, dimensionProfiles, effectDimensions, strictSum } from '@/domain/dimensions';
import { coverageCsv, coverageMatrix } from '@/domain/coverage';
import { acknowledgeWarning, deleteScenario, deleteTarget, newScenario, newTarget, reopenWarning, resetRules, resetScenario, rulesIssues, saveRules, saveScenario, saveTarget, scenarioIssues } from '@/db/balanceOps';
import { undo } from '@/db/repo';
import { checkTargets, partitionWarnings, warningKey } from '@/domain/validation';
import { analyzeAbility } from '@/domain/balance';

function eff(type: string, params: Record<string, number | string>, target?: Effect['target']): Effect {
  const e = newEffect(type, target);
  for (const [k, v] of Object.entries(params)) {
    const cur = e.params[k];
    e.params[k] = typeof v === 'number' && cur && typeof cur === 'object' ? q(v, cur.unit) : String(v);
  }
  return e;
}
const dmgAbility = (amount: number, cd: number | null, partial: Partial<Ability> = {}) =>
  newAbility({ cooldown: cd === null ? newAbility().cooldown : q(cd, 's'), effects: [eff('direct_damage', { amount })], ...partial });

const rules = { ...defaultRules(), globalCooldown: 1 };
const scenario = { ...defaultScenarios()[0]!, targetMitigation: 0, hitProbability: 100, critProbability: 0 };

/** A class with 10 base abilities, full mastery, a weapon and a build. */
function world() {
  const base = Array.from({ length: 4 }, (_, i) => dmgAbility(100 * (i + 1), 10, { name: `Base${i}` }));
  const mastery: Ability[] = [];
  const passives = [] as ReturnType<typeof newPassive>[];
  const cls = newClass('Tank');
  cls.baseAbilityIds = [...base.map((a) => a.id), ...Array(6).fill(null)];
  cls.masteryPaths.forEach((p, pi) =>
    p.nodes.forEach((n) => {
      if (n.slotType === 'active') {
        const a = dmgAbility(50, 5, { name: `M${pi}-${n.rank}`, category: 'mastery' });
        mastery.push(a);
        n.refId = a.id;
      } else {
        const ps = newPassive({ name: `P${pi}-${n.rank}`, enabledByDefault: n.rank !== 8 });
        passives.push(ps);
        n.refId = ps.id;
      }
    }),
  );
  const wAbl = dmgAbility(70, 8, { name: 'WeaponAbl', category: 'weapon' });
  const shared = base[0]!; // also on weapon -> two sources
  const weapon = newWeapon({ name: 'Sword', compatibleClassIds: [cls.id], abilityIds: [wAbl.id, shared.id, null, null] });
  const archivedW = newWeapon({ name: 'Old', compatibleClassIds: [cls.id], archived: true, abilityIds: [dmgAbility(1, 1).id, null, null, null] });
  const otherW = newWeapon({ name: 'Other', compatibleClassIds: ['cls_x'], abilityIds: [null, null, null, null] });
  const abilities = [...base, ...mastery, wAbl];
  const data: LoadoutData = { classes: [cls], abilities, passives, weapons: [weapon, archivedW, otherW], builds: [] };
  return { cls, base, mastery, passives, weapon, wAbl, data, abilities };
}

describe('classLoadout', () => {
  it('collects base, mastery (capstone flagged), weapon abilities and default-enabled passives', () => {
    const w = world();
    const lo = classLoadout(w.cls, w.data);
    expect(lo.problems).toEqual([]);
    const ids = lo.abilities.map((a) => a.ability.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(4 + 6 + 1); // 4 base + 6 mastery actives + 1 weapon-only
    const shared = lo.abilities.find((a) => a.ability.id === w.base[0]!.id)!;
    expect(shared.sources).toEqual(['base', 'weapon']);
    expect(shared.weaponIds).toEqual([w.weapon.id]);
    const caps = lo.abilities.filter((a) => a.capstone);
    expect(caps).toHaveLength(3);
    for (const c of caps) expect(c.sources).toEqual(['mastery']);
    expect(lo.weapons.map((x) => x.name)).toEqual(['Sword']);
    expect(lo.passives).toHaveLength(9);
    expect(lo.passives.filter((p) => !p.enabled)).toHaveLength(3); // rank 8 disabled by default
    expect(lo.passives.every((p) => p.unlocked)).toBe(true);
  });
  it('missing ids are problems, not crashes', () => {
    const w = world();
    w.cls.baseAbilityIds[5] = 'abl_gone';
    w.cls.masteryPaths[0]!.nodes[0]!.refId = 'psv_gone';
    const lo = classLoadout(w.cls, w.data);
    expect(lo.problems.some((p) => p.includes('abl_gone'))).toBe(true);
    expect(lo.problems.some((p) => p.includes('psv_gone'))).toBe(true);
    expect(lo.abilities.length).toBeGreaterThan(0);
  });
});

describe('buildLoadout', () => {
  function mk() {
    const w = world();
    const bp = w.cls.masteryPaths[0]!;
    const build = newBuild(w.cls.id, {
      selectedBaseAbilityIds: [w.base[1]!.id, w.base[2]!.id],
      masteryPoints: [10, 0, 0],
      equippedMasteryActiveIds: [bp.nodes[1]!.refId!, bp.nodes[4]!.refId!],
      weaponSetIds: [w.weapon.id, null],
    });
    return { ...w, build };
  }
  it('contains only selected base, equipped mastery, weapon abilities; passives unlocked by allocation', () => {
    const w = mk();
    const lo = buildLoadout(w.build, w.data);
    const names = lo.abilities.map((a) => a.ability.name).sort();
    expect(names).toEqual(['Base0', 'Base1', 'Base2', 'M0-10', 'M0-4', 'WeaponAbl'].sort());
    expect(lo.abilities.find((a) => a.ability.name === 'M0-10')!.capstone).toBe(true);
    expect(lo.abilities.find((a) => a.ability.name === 'M0-4')!.capstone).toBe(false);
    // 10 points on path 0: passives at ranks 2, 6, 8; rank 8 disabled by default
    expect(lo.passives).toHaveLength(3);
    expect(lo.passives.filter((p) => p.enabled)).toHaveLength(2);
    expect(lo.activeWeapon?.id).toBe(w.weapon.id);
  });
  it('respects toggles in both directions', () => {
    const w = mk();
    const p2 = w.cls.masteryPaths[0]!.nodes[0]!.refId!;
    const p8 = w.cls.masteryPaths[0]!.nodes[3]!.refId!;
    const lo = buildLoadout({ ...w.build, passiveToggles: { [p2]: false, [p8]: true } }, w.data);
    expect(lo.passives.find((p) => p.passive.id === p2)!.enabled).toBe(false);
    expect(lo.passives.find((p) => p.passive.id === p8)!.enabled).toBe(true);
  });
  it('overrides apply temporarily, reconcile illegal state and never mutate the build', () => {
    const w = mk();
    const before = JSON.stringify(w.build);
    const lo = buildLoadout(w.build, w.data, { masteryPoints: [2, 0, 0], passiveToggles: { [w.cls.masteryPaths[0]!.nodes[3]!.refId!]: true }, activeWeaponIndex: 1 });
    expect(JSON.stringify(w.build)).toBe(before);
    // lowering the path unequips both mastery actives
    expect(lo.abilities.some((a) => a.sources.includes('mastery'))).toBe(false);
    expect(lo.build!.equippedMasteryActiveIds).toEqual([]);
    expect(lo.passives).toHaveLength(1);
    expect(lo.label).toContain('(modified)');
    expect(lo.build!.activeWeaponIndex).toBe(1);
    expect(lo.activeWeapon?.id).toBe(w.weapon.id); // slot 1 empty -> falls back to first weapon
    // illegal total is clamped to 12
    const big = buildLoadout(w.build, w.data, { masteryPoints: [10, 10, 10] });
    expect(big.build!.masteryPoints.reduce((a, b) => a + b, 0)).toBe(12);
    expect(w.build.masteryPoints).toEqual([10, 0, 0]);
  });
  it('missing class gives an empty loadout with a problem', () => {
    const w = mk();
    const lo = buildLoadout({ ...w.build, classId: 'cls_gone' }, w.data);
    expect(lo.cls).toBeNull();
    expect(lo.abilities).toEqual([]);
    expect(lo.problems).toHaveLength(1);
  });
  it('missing weapon / ability ids become problems', () => {
    const w = mk();
    const lo = buildLoadout({ ...w.build, weaponSetIds: ['wpn_gone', null], selectedBaseAbilityIds: [w.base[1]!.id] }, w.data);
    expect(lo.problems.some((p) => p.includes('wpn_gone'))).toBe(true);
  });
});

describe('weapon, ability-set, snapshot and resolveSubject', () => {
  it('weaponLoadout / abilitySetLoadout', () => {
    const w = world();
    const wl = weaponLoadout(w.weapon, w.data);
    expect(wl.abilities.map((a) => a.ability.name).sort()).toEqual(['Base0', 'WeaponAbl']);
    expect(wl.passives).toEqual([]);
    const al = abilitySetLoadout([w.base[0]!.id, 'abl_gone'], [w.passives[0]!.id, 'psv_gone'], w.data);
    expect(al.abilities).toHaveLength(1);
    expect(al.abilities[0]!.sources).toEqual(['selected']);
    expect(al.passives).toHaveLength(1);
    expect(al.passives[0]!.enabled).toBe(true);
    expect(al.problems).toHaveLength(2);
  });
  it('snapshotLoadout uses the snapshot copies, not the live workspace', () => {
    const w = world();
    const snapCls = structuredClone(w.cls);
    const snapAbl = structuredClone(w.base[0]!);
    const snap = {
      id: 'snp_1', name: 'v1', classId: w.cls.id, createdAt: '2026-01-02T00:00:00Z',
      content: { class: snapCls, abilities: [snapAbl, ...w.abilities.slice(1).map((a) => structuredClone(a))], passives: w.passives.map((p) => structuredClone(p)), weapons: [], rules: rules, scenarios: [], builds: [], balanceTargets: [] },
    } as unknown as Snapshot;
    // live workspace changes afterwards
    w.base[0]!.name = 'LIVE CHANGED';
    w.data.snapshots = [snap];
    const lo = snapshotLoadout(snap);
    const e = lo.abilities.find((a) => a.ability.id === snapAbl.id)!;
    expect(e.ability.name).toBe('Base0');
    expect(e.ability).toBe(snapAbl);
    expect(lo.weapons).toEqual([]);
    expect(lo.subject).toEqual({ kind: 'snapshot', snapshotId: 'snp_1' });
    expect(resolveSubject({ kind: 'snapshot', snapshotId: 'snp_1' }, w.data)!.abilities.length).toBe(lo.abilities.length);
  });
  it('resolveSubject handles every kind and unknown ids', () => {
    const w = world();
    const b = newBuild(w.cls.id);
    w.data.builds = [b];
    expect(resolveSubject({ kind: 'class', classId: w.cls.id }, w.data)!.cls).toBe(w.cls);
    expect(resolveSubject({ kind: 'build', buildId: b.id }, w.data)!.build).toBe(b);
    expect(resolveSubject({ kind: 'weapon', weaponId: w.weapon.id }, w.data)!.weapons).toEqual([w.weapon]);
    expect(resolveSubject({ kind: 'abilities', abilityIds: [], passiveIds: [] }, w.data)).not.toBeNull();
    expect(resolveSubject({ kind: 'class', classId: 'x' }, w.data)).toBeNull();
    expect(resolveSubject({ kind: 'build', buildId: 'x' }, w.data)).toBeNull();
    expect(resolveSubject({ kind: 'weapon', weaponId: 'x' }, w.data)).toBeNull();
    expect(resolveSubject({ kind: 'snapshot', snapshotId: 'x' }, w.data)).toBeNull();
  });
});

describe('analyzeLoadout', () => {
  const metric = (ms: { key: string; value: number | null }[], k: string) => ms.find((m) => m.key === k)?.value;
  function setup(mods: ReturnType<typeof newModifier>[], opts: { enabled?: boolean; always?: boolean } = {}) {
    const a = dmgAbility(1000, 20, { name: 'Hit' });
    const rule = newPassiveRule({ modifiers: mods.map((m) => ({ ...m, targetAbilityIds: [a.id] })) });
    if (opts.always === false) rule.trigger.type = 'successful_block';
    const p = newPassive({ rules: [rule], enabledByDefault: opts.enabled ?? true });
    const lo = abilitySetLoadout([a.id], [p.id], { classes: [], abilities: [a], passives: [p], weapons: [], builds: [] });
    lo.passives[0]!.enabled = opts.enabled ?? true;
    return { a, p, lo };
  }
  it('modified = (base + sum add) * (1 + sum percent / 100), original untouched', () => {
    const { lo } = setup([
      newModifier({ property: 'cooldown', operation: 'add', value: q(4, 's') }),
      newModifier({ property: 'cooldown', operation: 'percent', value: q(-25, '%') }),
      newModifier({ property: 'cooldown', operation: 'percent', value: q(-25, '%') }),
      newModifier({ property: 'damage', operation: 'percent', value: q(10, '%') }),
    ]);
    const r = analyzeLoadout(lo, rules, scenario, []);
    const la = r.abilities[0]!;
    expect(la.changed).toBe(true);
    expect(metric(la.original.metrics, 'damage_per_use')).toBe(1000);
    expect(metric(la.modified.metrics, 'damage_per_use')).toBeCloseTo(1100, 6);
    // cooldown (20 + 4) * (1 - 0.5) = 12 -> 1100 / 12
    expect(metric(la.modified.metrics, 'damage_per_cooldown_second')).toBeCloseTo(1100 / 12, 6);
    expect(metric(la.original.metrics, 'damage_per_cooldown_second')).toBeCloseTo(50, 6);
    expect(lo.abilities[0]!.ability.cooldown.value).toBe(20);
  });
  it('disabled passive has no effect', () => {
    const { lo } = setup([newModifier({ property: 'cooldown', operation: 'percent', value: q(-50, '%') })], { enabled: false });
    const la = analyzeLoadout(lo, rules, scenario, []).abilities[0]!;
    expect(la.changed).toBe(false);
    expect(metric(la.modified.metrics, 'damage_per_cooldown_second')).toBe(metric(la.original.metrics, 'damage_per_cooldown_second'));
  });
  it('includeConditional=false excludes conditional modifiers', () => {
    const { lo } = setup([newModifier({ property: 'cooldown', operation: 'percent', value: q(-50, '%') })], { always: false });
    const withC = analyzeLoadout(lo, rules, scenario, []).abilities[0]!;
    const without = analyzeLoadout(lo, rules, scenario, [], { includeConditional: false }).abilities[0]!;
    expect(metric(withC.modified.metrics, 'damage_per_cooldown_second')).toBeCloseTo(100, 6);
    expect(without.changed).toBe(false);
    expect(metric(without.modified.metrics, 'damage_per_cooldown_second')).toBeCloseTo(50, 6);
  });
  it('targets are checked on modified values; capstone and archetype scope; warnings de-duplicated', () => {
    const { lo } = setup([newModifier({ property: 'damage', operation: 'percent', value: q(100, '%') })]);
    const t = (scope: ReturnType<typeof newTarget>['scope']) => newTarget({ metric: 'damage_per_use', max: 1500, scope });
    // 1000 original (<1500), 2000 modified (>1500)
    let r = analyzeLoadout(lo, rules, scenario, [t({ kind: 'all' })]);
    expect(r.warnings.filter((w) => w.code === 'target_above_max')).toHaveLength(1);
    // capstone scope: not a capstone -> nothing
    r = analyzeLoadout(lo, rules, scenario, [t({ kind: 'capstone' })]);
    expect(r.warnings.filter((w) => w.code === 'target_above_max')).toHaveLength(0);
    // archetype scope uses class archetype (ad-hoc has none -> ability primaryArchetype null -> no match)
    r = analyzeLoadout(lo, rules, scenario, [t({ kind: 'archetype', archetype: 'Tank' })]);
    expect(r.warnings.filter((w) => w.code === 'target_above_max')).toHaveLength(0);
    // duplicate targets with same id -> one warning
    const dup = t({ kind: 'all' });
    r = analyzeLoadout(lo, rules, scenario, [dup, dup]);
    expect(r.warnings.filter((w) => w.code === 'target_above_max')).toHaveLength(1);
  });
  it('capstone and class archetype scope in a class loadout; build validation + activeWeaponId', () => {
    const w = world();
    const lo = classLoadout(w.cls, w.data);
    const capT = newTarget({ metric: 'damage_per_use', max: 10, scope: { kind: 'capstone' } });
    const r = analyzeLoadout(lo, rules, scenario, [capT]);
    const flagged = r.warnings.filter((x) => x.code === 'target_above_max').map((x) => x.entityId);
    expect(flagged.sort()).toEqual(lo.abilities.filter((a) => a.capstone).map((a) => a.ability.id).sort());
    const archT = newTarget({ metric: 'damage_per_use', max: 10, scope: { kind: 'archetype', archetype: 'Tank' } });
    expect(analyzeLoadout(lo, rules, scenario, [archT]).warnings.filter((x) => x.code === 'target_above_max')).toHaveLength(lo.abilities.length);
    const healerT = newTarget({ metric: 'damage_per_use', max: 10, scope: { kind: 'archetype', archetype: 'Healer' } });
    expect(analyzeLoadout(lo, rules, scenario, [healerT]).warnings.filter((x) => x.code === 'target_above_max')).toHaveLength(0);
    expect(r.activeWeaponId).toBe(w.weapon.id);
    expect(r.weapons).toHaveLength(1);
    // build validation warnings flow into build loadouts
    const bad = newBuild(w.cls.id, { selectedBaseAbilityIds: [w.base[0]!.id], masteryPoints: [0, 0, 0], equippedMasteryActiveIds: [w.mastery[0]!.id] });
    const br = analyzeLoadout(buildLoadout(bad, w.data), rules, scenario, []);
    expect(br.warnings.some((x) => x.entityKind === 'build')).toBe(true);
    expect(analyzeLoadout(lo, rules, scenario, []).warnings.some((x) => x.entityKind === 'build')).toBe(false);
  });
});

describe('effectDimensions polarity', () => {
  it('damage_modifier buff/debuff', () => {
    expect(effectDimensions(eff('damage_modifier', { polarity: 'buff' }, 'self'))).toEqual(['offense']);
    expect(effectDimensions(eff('damage_modifier', { polarity: 'buff' }, 'self_and_allies')).sort()).toEqual(['group_support', 'offense']);
    expect(effectDimensions(eff('damage_modifier', { polarity: 'debuff' }, 'target'))).toEqual(['enemy_suppression']);
    expect(effectDimensions(eff('damage_modifier', { polarity: 'buff' }, 'target'))).toContain('offense'); // explicit buff stays buff
    // polarity default is buff, but a hostile target with no explicit polarity => debuff
    const e = eff('damage_modifier', {}, 'enemies_in_area');
    delete e.params.polarity;
    expect(effectDimensions(e)).toEqual(['enemy_suppression']);
  });
  it('armor_modifier debuff -> enemy_suppression', () => {
    expect(effectDimensions(eff('armor_modifier', { polarity: 'debuff' }, 'target'))).toEqual(['enemy_suppression']);
    expect(effectDimensions(eff('armor_modifier', { polarity: 'buff' }, 'self'))).toEqual(['survivability']);
  });
  it('damage_mitigation self vs allies', () => {
    expect(effectDimensions(eff('damage_mitigation', {}, 'self'))).toEqual(['survivability']);
    expect(effectDimensions(eff('damage_mitigation', {}, 'allies_in_area'))).toContain('ally_protection');
  });
  it('unknown type -> custom definition or none, never throws', () => {
    expect(() => effectDimensions({ ...newEffect('direct_damage'), type: 'nonexistent_xyz' })).not.toThrow();
  });
});

describe('strictSum', () => {
  it('unknown part makes the sum null and reports the known part', () => {
    expect(strictSum([1, 2, 3])).toEqual({ value: 6, known: 3, total: 3, knownSum: 6 });
    expect(strictSum([1, null, 3])).toEqual({ value: null, known: 2, total: 3, knownSum: 4 });
    expect(strictSum([])).toEqual({ value: null, known: 0, total: 0, knownSum: 0 });
    expect(strictSum([NaN, 1]).value).toBeNull();
  });
});

describe('dimensionProfiles', () => {
  const lo = (abilities: Ability[], passives: ReturnType<typeof newPassive>[] = []) =>
    abilitySetLoadout(abilities.map((a) => a.id), passives.map((p) => p.id), { classes: [], abilities, passives, weapons: [], builds: [] });
  const profiles = (l: ReturnType<typeof lo>, r = rules) => dimensionProfiles(analyzeLoadout(l, r, scenario, []));
  const metricOf = (ps: ReturnType<typeof profiles>, dim: string, key: string) => ps.find((p) => p.dimension === dim)!.metrics.find((m) => m.key === key);
  const allNumbers = (ps: ReturnType<typeof profiles>) => ps.flatMap((p) => p.metrics.map((m) => m.value)).filter((v) => v !== null);

  it('nine profiles, each with contributors count, no overall score', () => {
    const ps = profiles(lo([dmgAbility(100, 10)]));
    expect(ps).toHaveLength(9);
    expect(DIMENSIONS).toHaveLength(9);
    for (const p of ps) {
      const c = p.metrics.find((m) => m.key === `${p.dimension}_contributors`)!;
      expect(c.value).toBe(p.contributors.length);
      for (const m of p.metrics) expect(`${m.key} ${m.label}`).not.toMatch(/overall|total score|grand|\bscore\b/i);
    }
    expect(ps.map((p) => p.label).join(' ')).not.toMatch(/overall|score/i);
  });
  it('combined damage per cooldown second equals the hand-computed sum', () => {
    const a = dmgAbility(1000, 10); // 100
    const b = dmgAbility(300, 6); // 50
    const ps = profiles(lo([a, b]));
    expect(metricOf(ps, 'offense', 'offense_sum_dpcs')!.value).toBeCloseTo(150, 6);
    expect(metricOf(ps, 'offense', 'offense_sum_dpcs')!.label).not.toMatch(/dps/i);
  });
  it('is unknown with a note when one cooldown is unknown (not zero)', () => {
    const ps = profiles(lo([dmgAbility(1000, 10), dmgAbility(300, null)]));
    const m = metricOf(ps, 'offense', 'offense_sum_dpcs')!;
    expect(m.value).toBeNull();
    expect(m.status).toBe('unknown');
    expect(m.note).toMatch(/unknown/);
    expect(m.note).toContain('100');
  });
  it('never yields NaN or Infinity in edge cases', () => {
    const zeroCd = dmgAbility(500, 0);
    const dot = newAbility({ cooldown: q(10, 's'), effects: [eff('damage_over_time', { amountPerTick: 10, tickInterval: 0, duration: 5 })] });
    const mit = newAbility({ cooldown: q(10, 's'), effects: [eff('damage_mitigation', { percent: 100, duration: 5 }, 'self')] });
    const heal = newAbility({ cooldown: q(0, 's'), effects: [eff('self_heal', { amount: 100 })] });
    const pass = newPassive({ rules: [newPassiveRule({ effects: [eff('direct_damage', { amount: 10 })] })] });
    const weapon = newWeapon({ attackInterval: q(0, 's'), baseDamage: q(10, 'hp') });
    for (const r of [rules, { ...rules, mitigationCap: 100 }, { ...rules, globalCooldown: 0 }]) {
      for (const l of [lo([zeroCd, dot, mit, heal], [pass]), lo([]), { ...weaponLoadout(weapon, { classes: [], abilities: [], passives: [], weapons: [weapon], builds: [] }) }]) {
        const ps = profiles(l, r);
        for (const v of allNumbers(ps)) expect(Number.isFinite(v as number)).toBe(true);
        expect(JSON.stringify(ps)).not.toMatch(/NaN|Infinity/);
      }
    }
    expect(profiles(lo([])).every((p) => p.contributors.length === 0)).toBe(true);
  });
});

describe('coverage', () => {
  function cw() {
    const w = world();
    // give abilities distinct effects and tags
    w.base[1]!.effects = [eff('stun', { duration: 2 })];
    w.base[1]!.mechanicTags = ['hard-cc'];
    w.mastery[0]!.effects = [eff('direct_heal', { amount: 5 })];
    w.wAbl.effects = [eff('charge', { distance: 10 })];
    const passive = w.passives.find((p) => p.name === 'P0-2')!;
    passive.rules = [newPassiveRule({ effects: [eff('self_heal', { amount: 1 })], modifiers: [newModifier({ property: 'add_effect', operation: 'text', addedEffect: eff('knockdown', {}) })] })];
    passive.mechanicTags = ['passive-tag'];
    return { ...w, passive };
  }
  const opts = { sources: ['base', 'mastery', 'weapon'] as ('base' | 'mastery' | 'weapon')[], includeTags: true, showUncovered: false };
  it('derives from abilities, passive effects, modifier addedEffect and tags; source filters work', () => {
    const w = cw();
    const col = { id: 'c', label: 'Class', loadout: classLoadout(w.cls, w.data) };
    const rows = coverageMatrix([col], opts);
    const keys = rows.map((r) => r.key);
    for (const k of ['effect:stun', 'effect:direct_heal', 'effect:charge', 'effect:self_heal', 'effect:knockdown', 'tag:hard-cc', 'tag:passive-tag']) expect(keys).toContain(k);
    const only = (sources: ('base' | 'mastery' | 'weapon')[]) => coverageMatrix([col], { ...opts, sources }).map((r) => r.key);
    expect(only(['base'])).toContain('effect:stun');
    expect(only(['base'])).not.toContain('effect:charge');
    expect(only(['base'])).not.toContain('effect:direct_heal');
    expect(only(['base'])).not.toContain('effect:self_heal'); // passives are mastery source
    expect(only(['mastery'])).toContain('effect:direct_heal');
    expect(only(['mastery'])).toContain('effect:knockdown');
    expect(only(['mastery'])).not.toContain('effect:stun');
    expect(only(['weapon'])).toContain('effect:charge');
    expect(only(['weapon'])).not.toContain('effect:stun');
    expect(coverageMatrix([col], { ...opts, includeTags: false }).some((r) => r.kind === 'tag')).toBe(false);
  });
  it('build column counts only enabled passives; covered counts across columns', () => {
    const w = cw();
    const build = newBuild(w.cls.id, { masteryPoints: [2, 0, 0], selectedBaseAbilityIds: [w.base[1]!.id] });
    const on = { id: 'b1', label: 'On', loadout: buildLoadout(build, w.data) };
    const off = { id: 'b2', label: 'Off', loadout: buildLoadout({ ...build, passiveToggles: { [w.passive.id]: false } }, w.data) };
    const rows = coverageMatrix([on, off], opts);
    const knock = rows.find((r) => r.key === 'effect:knockdown')!;
    expect(knock.cells.b1).toHaveLength(1);
    expect(knock.cells.b2).toBeUndefined();
    expect(knock.covered).toBe(1);
    const stun = rows.find((r) => r.key === 'effect:stun')!;
    expect(stun.covered).toBe(2);
  });
  it('showUncovered adds every catalog effect', () => {
    const w = cw();
    const col = { id: 'c', label: 'Class', loadout: classLoadout(w.cls, w.data) };
    const rows = coverageMatrix([col], { ...opts, showUncovered: true });
    for (const d of EFFECT_CATALOG) expect(rows.some((r) => r.key === `effect:${d.type}`)).toBe(true);
    expect(rows.find((r) => r.key === 'effect:invulnerability')!.covered).toBe(0);
  });
  it('csv escapes commas, quotes and newlines', () => {
    const w = cw();
    w.base[1]!.name = 'Bash, "heavy"';
    const col = { id: 'c', label: 'Col, one', loadout: classLoadout(w.cls, w.data) };
    const rows = coverageMatrix([col], opts);
    const csv = coverageCsv([col], rows);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('Mechanic,Kind,Group,"Col, one"');
    expect(csv).toContain('"Bash, ""heavy"" (base)"');
  });
});

describe('balanceOps', () => {
  it('saveRules bumps revision and is undoable; resetRules restores defaults', async () => {
    const db = await freshDb();
    const cur = (await db.rules.get('global'))!;
    const saved = await saveRules({ ...cur, critChance: 33 }, { db });
    expect(saved.revision).toBe(cur.revision + 1);
    expect((await db.rules.get('global'))!.critChance).toBe(33);
    expect(await undo(db)).not.toBeNull();
    expect((await db.rules.get('global'))!.critChance).toBe(cur.critChance);
    expect((await db.rules.get('global'))!.revision).toBe(cur.revision);
    await saveRules({ ...cur, critChance: 44 }, { db });
    const r = await resetRules({ db });
    expect(r.critChance).toBe(defaultRules().critChance);
    expect(r.revision).toBe(cur.revision + 2);
  });
  it('scenarios: new, save, delete, reset', async () => {
    const db = await freshDb();
    const s = newScenario();
    expect(s.builtin).toBe(false);
    expect(newScenario(s).name).toBe('Custom scenario (copy)');
    await saveScenario(s, { db });
    const s1 = await saveScenario({ ...s, name: 'Mine' }, { db });
    expect(s1.revision).toBe(2);
    expect((await db.scenarios.get(s.id))!.name).toBe('Mine');
    await deleteScenario(s1, { db });
    expect(await db.scenarios.get(s.id)).toBeUndefined();
    const builtin = defaultScenarios()[0]!;
    const stored = (await db.scenarios.get(builtin.id))!;
    await expect(deleteScenario(stored, { db })).rejects.toThrow(/Built-in/);
    expect(await db.scenarios.get(builtin.id)).toBeDefined();
    await saveScenario({ ...stored, hitProbability: 12, name: 'Hacked' }, { db });
    const reset = (await resetScenario((await db.scenarios.get(builtin.id))!, { db }))!;
    expect(reset.hitProbability).toBe(builtin.hitProbability);
    expect(reset.name).toBe(builtin.name);
    expect(await resetScenario(s, { db })).toBeNull();
  });
  it('targets: new, save, delete', async () => {
    const db = await freshDb();
    const t = newTarget({ label: 'X', max: 5 });
    expect(t.enabled).toBe(true);
    await saveTarget(t, { db });
    expect((await db.targets.get(t.id))!.max).toBe(5);
    await saveTarget({ ...t, max: 9 }, { db });
    expect((await db.targets.get(t.id))!.max).toBe(9);
    await deleteTarget(t, { db });
    expect(await db.targets.get(t.id)).toBeUndefined();
  });
  it('acknowledgements re-open when inputs change; reopenWarning removes the ack', async () => {
    const db = await freshDb();
    const a = dmgAbility(1000, 10);
    const target = newTarget({ metric: 'damage_per_use', max: 500 });
    const ctx = { rules, scenario };
    const warn = (ab: Ability) => checkTargets(ab, analyzeAbility(ab, ctx), [target], {});
    const [w1] = warn(a);
    expect(w1).toBeDefined();
    const ack = await acknowledgeWarning(w1!, 'acknowledged', '  intended  ', { db });
    expect(ack.justification).toBe('intended');
    expect(ack.id).toBe(warningKey(w1!));
    const acks = () => db.acks.toArray().then((l) => new Map(l.map((x) => [x.id, x])));
    let p = partitionWarnings(warn(a), await acks());
    expect(p.open).toHaveLength(0);
    expect(p.acknowledged).toHaveLength(1);
    // change the ability value -> hash changes -> re-opens
    const a2 = { ...a, effects: [eff('direct_damage', { amount: 2000 })] };
    a2.effects[0]!.id = a.effects[0]!.id;
    p = partitionWarnings(warn(a2), await acks());
    expect(p.open).toHaveLength(1);
    expect(p.acknowledged).toHaveLength(0);
    // back to same value -> acknowledged again, then reopen explicitly
    p = partitionWarnings(warn(a), await acks());
    expect(p.acknowledged).toHaveLength(1);
    await reopenWarning(ack.id, { db });
    p = partitionWarnings(warn(a), await acks());
    expect(p.open).toHaveLength(1);
    const d = await acknowledgeWarning(w1!, 'dismissed', 'no', { db });
    expect(d.state).toBe('dismissed');
  });
  it('rulesIssues / scenarioIssues accept defaults and flag out-of-range values', () => {
    expect(rulesIssues(defaultRules())).toEqual([]);
    for (const s of defaultScenarios()) expect(scenarioIssues(s)).toEqual([]);
    const r = defaultRules();
    expect(rulesIssues({ ...r, critChance: 120 }).join()).toMatch(/Critical chance/);
    expect(rulesIssues({ ...r, blockChance: -1 }).join()).toMatch(/Block chance/);
    expect(rulesIssues({ ...r, mitigationCap: 100 }).join()).toMatch(/unbounded/);
    expect(rulesIssues({ ...r, maxHealth: 0 }).join()).toMatch(/Maximum health/);
    expect(rulesIssues({ ...r, armorConstant: 0 }).join()).toMatch(/Armor constant/);
    expect(rulesIssues({ ...r, areaTargetCap: 0 }).join()).toMatch(/Area target cap/);
    expect(rulesIssues({ ...r, globalCooldown: NaN }).join()).toMatch(/globalCooldown/);
    expect(rulesIssues({ ...r, damageTypes: [] }).join()).toMatch(/damage type/);
    const s = defaultScenarios()[0]!;
    expect(scenarioIssues({ ...s, hitProbability: 101 }).join()).toMatch(/hitProbability/);
    expect(scenarioIssues({ ...s, nearbyEnemies: -1 }).join()).toMatch(/nearbyEnemies/);
    expect(scenarioIssues({ ...s, encounterDuration: 0 }).join()).toMatch(/Encounter duration/);
    expect(scenarioIssues({ ...s, name: ' ' }).join()).toMatch(/name/);
  });
});
