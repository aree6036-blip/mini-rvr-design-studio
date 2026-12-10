/**
 * CME-01..13 acceptance math (generic fixtures; the Soldier-fixture versions live in
 * soldierFixture.test.ts and run only when the private fixture is present).
 */
import { describe, expect, it } from 'vitest';
import { newAbility, newBuild, newClass, newCondition, newModifier, newPassive, newPassiveRule, newWeapon, defaultRules, defaultScenarios } from '@/domain/factories';
import { newEffect, effectQuantity } from '@/domain/effects';
import { q } from '@/domain/quantity';
import {
  applyAttributeChanges,
  applyBarrier,
  combinedTriggerRate,
  emptyWeaponFilter,
  evaluateCondition,
  followUpProblems,
  incomingCritDamage,
  initialFollowUpState,
  modifiedCcDuration,
  newFollowUp,
  newRecipients,
  newTriggerAlternative,
  procTimeline,
  reactiveUptime,
  recipientCount,
  stepFollowUp,
  ATTRIBUTE_DEF,
} from '@/domain/mechanics';
import { armorMitigation } from '@/domain/balance';
import { applyModifiers } from '@/domain/modifiers';
import { derivedReport } from '@/domain/derived';
import { buildLoadout } from '@/domain/loadout';
import { analyzeLoadout } from '@/domain/lab';
import { validatePassive, validateAbility } from '@/domain/validation';
import { describeEffect, describeRule, generateAbilityDescription } from '@/domain/descriptions';
import type { Effect, Passive, WeaponSet } from '@/domain/types';
import { collectSnapshotContent } from '@/domain/snapshot';

const rules = { ...defaultRules(), damageModel: 'armor_rating' as const, armorConstant: 1000, baseArmor: 500, critChance: 10, critDamage: 50, mitigationCap: 75 };
const scenario = defaultScenarios()[1]!;

function attr(attribute: string, operation: string, value: number, extra: Partial<Effect> = {}): Effect {
  const e = newEffect('attribute_modifier');
  e.params.attribute = attribute;
  e.params.operation = operation;
  e.params.value = q(value, 'none');
  return { ...e, lifetime: 'while_enabled', ...extra };
}

const greatHammer: WeaponSet = newWeapon({ name: 'Great Hammer', weaponCategory: 'Great Hammer', hands: 'two_hand', weaponTags: ['great_weapon'] });
const swordBoard: WeaponSet = newWeapon({ name: 'Sword and Shield', weaponCategory: 'Sword and Shield', hands: 'main_and_off_hand', weaponTags: ['shield'] });
const wieldGreat = () => newCondition({ type: 'weapon_wielded', weaponFilter: emptyWeaponFilter({ tags: ['great_weapon'] }) });

describe('CME-01 armor and attributes', () => {
  it('armor +15% = 575 rating and 36.51% mitigation (not +15% mitigation)', () => {
    const r = applyAttributeChanges(500, [{ op: 'percent', value: 15, source: 'x' }], ATTRIBUTE_DEF.get('armor'));
    expect(r.value).toBeCloseTo(575, 6);
    expect(armorMitigation(575, 1000, 75)! * 100).toBeCloseTo(36.508, 2);
    expect(armorMitigation(500, 1000, 75)! * 100).toBeCloseTo(33.333, 2);
    const p = newPassive({ rules: [newPassiveRule({ effects: [attr('armor', 'percent', 15)] })] });
    const d = derivedReport([p], {}, rules, scenario);
    const armor = d.attributes.find((a) => a.key === 'armor')!;
    expect(armor.original).toBe(500);
    expect(armor.modified).toBeCloseTo(575);
    const m = d.survivability.find((s) => s.key === 'mitigation_armor')!;
    expect(m.modified).toBeCloseTo(36.508, 2);
    // direct damage-taken is a separate attribute
    expect(d.attributes.find((a) => a.key === 'damage_taken')).toBeUndefined();
  });
  it('flat, percentage points, multiply and replace; unsupported attributes are not quantified', () => {
    expect(applyAttributeChanges(10, [{ op: 'add', value: 5, source: '' }]).value).toBe(15);
    expect(applyAttributeChanges(10, [{ op: 'multiply', value: 2, source: '' }]).value).toBe(20);
    expect(applyAttributeChanges(10, [{ op: 'set', value: 3, source: '' }, { op: 'add', value: 1, source: '' }]).value).toBe(4);
    const p = newPassive({ rules: [newPassiveRule({ effects: [attr('toughness', 'percent', 10)] })] });
    const row = derivedReport([p], {}, rules, scenario).attributes.find((a) => a.key === 'toughness')!;
    expect(row.supported).toBe(false);
    expect(row.modified).toBeNull();
    expect(validatePassive(p, new Map()).some((w) => w.code === 'attribute_unquantifiable' && w.category === 'unsupported')).toBe(true);
  });
});

describe('CME-02 weapon conditions', () => {
  const gwm = newPassive({ name: 'GWM', rules: [newPassiveRule({ conditions: [wieldGreat()], effects: [attr('parry_chance', 'percentage_points', 5, { lifetime: 'while_weapon_wielded' }), attr('damage_dealt', 'percent', 10, { lifetime: 'while_weapon_wielded' })] })] });
  it('wielded vs loadout', () => {
    const c = wieldGreat();
    expect(evaluateCondition(c, { activeWeapon: greatHammer }).value).toBe('true');
    expect(evaluateCondition(c, { activeWeapon: swordBoard }).value).toBe('false');
    expect(evaluateCondition({ ...c, type: 'weapon_in_loadout' }, { loadoutWeapons: [swordBoard, greatHammer] }).value).toBe('true');
    expect(evaluateCondition(c, {}).value).toBe('unknown');
    expect(evaluateCondition({ ...c, type: 'weapon_equipped' }, { activeWeapon: greatHammer }).value).toBe('unknown');
  });
  it('bonuses apply only while the great weapon is wielded; the passive stays enabled', () => {
    const on = derivedReport([gwm], { activeWeapon: greatHammer }, rules, scenario);
    const off = derivedReport([gwm], { activeWeapon: swordBoard }, rules, scenario);
    expect(on.attributes.find((a) => a.key === 'parry_chance')!.modified).toBe(5);
    expect(on.attributes.find((a) => a.key === 'damage_dealt')!.modified).toBeCloseTo(110);
    expect(off.attributes.find((a) => a.key === 'parry_chance')!.modified).toBe(0);
    expect(off.attributes.find((a) => a.key === 'parry_chance')!.inactive[0]).toMatch(/Inactive/);
    expect(gwm.rules[0]!.conditions).toHaveLength(1); // base data untouched
  });
  it('build preview swap toggles the bonus without touching the passive toggle', () => {
    const cls = newClass('Tank', { name: 'C' });
    cls.masteryPaths[0]!.nodes[0]!.refId = gwm.id;
    greatHammer.compatibleClassIds = [cls.id];
    swordBoard.compatibleClassIds = [cls.id];
    const build = newBuild(cls.id, { masteryPoints: [2, 0, 0], weaponSetIds: [greatHammer.id, swordBoard.id], activeWeaponIndex: 0 });
    const data = { classes: [cls], abilities: [], passives: [gwm], weapons: [greatHammer, swordBoard], builds: [build] };
    const a = analyzeLoadout(buildLoadout(build, data), rules, scenario, []);
    const b = analyzeLoadout(buildLoadout(build, data, { activeWeaponIndex: 1 }), rules, scenario, []);
    expect(a.derived.attributes.find((x) => x.key === 'parry_chance')!.modified).toBe(5);
    expect(b.derived.attributes.find((x) => x.key === 'parry_chance')!.modified).toBe(0);
    expect(buildLoadout(build, data, { activeWeaponIndex: 1 }).passives[0]!.enabled).toBe(true);
  });
});

describe('CME-03 ability-specific modifiers', () => {
  const dmg = newEffect('direct_damage');
  dmg.params.amount = q(125, 'hp');
  const repel = newAbility({ name: 'Repel', cooldown: q(20, 's'), effects: [dmg] });
  const jugg = newAbility({ name: 'Juggernaut', cooldown: q(30, 's') });
  const other = newAbility({ name: 'Other', cooldown: q(30, 's') });
  const slow = newEffect('slow');
  slow.params.percent = q(40, '%');
  slow.params.duration = q(5, 's');
  const hd = newPassive({
    name: 'Hastened Dismissal',
    rules: [newPassiveRule({ modifiers: [newModifier({ targetAbilityIds: [repel.id], property: 'cooldown', operation: 'percent', value: q(-50, '%') }), newModifier({ targetAbilityIds: [repel.id], property: 'add_effect', operation: 'set', addedEffect: slow, conditions: [wieldGreat()] })] })],
  });
  const uj = newPassive({ name: 'Unstoppable Juggernaut', rules: [newPassiveRule({ modifiers: [newModifier({ targetAbilityIds: [jugg.id], property: 'cooldown', operation: 'percent', value: q(-50, '%') })] })] });
  it('Repel 20→10 s, Juggernaut 30→15 s, others unchanged; base definitions unchanged', () => {
    expect(applyModifiers(repel, [hd, uj], true, { activeWeapon: greatHammer }).modified.cooldown.value).toBe(10);
    expect(applyModifiers(jugg, [hd, uj], true, { activeWeapon: greatHammer }).modified.cooldown.value).toBe(15);
    expect(applyModifiers(other, [hd, uj]).modified.cooldown.value).toBe(30);
    expect(repel.cooldown.value).toBe(20);
    expect(jugg.cooldown.value).toBe(30);
  });
  it('great-weapon-only slow is separate and conditional', () => {
    const on = applyModifiers(repel, [hd], true, { activeWeapon: greatHammer });
    const off = applyModifiers(repel, [hd], true, { activeWeapon: swordBoard });
    expect(on.modified.effects.some((e) => e.type === 'slow')).toBe(true);
    expect(off.modified.effects.some((e) => e.type === 'slow')).toBe(false);
    expect(off.modified.cooldown.value).toBe(10);
    expect(off.inactive).toHaveLength(1);
  });
  it('disabling a modifier restores the original preview; multiply and effect-specific targeting', () => {
    const disabled = structuredClone(uj);
    disabled.rules[0]!.modifiers[0]!.enabled = false;
    expect(applyModifiers(jugg, [disabled]).modified.cooldown.value).toBe(30);
    const mul = newPassive({ rules: [newPassiveRule({ modifiers: [newModifier({ targetAbilityIds: [repel.id], property: 'damage', operation: 'multiply', value: q(2, 'x'), effectId: dmg.id })] })] });
    expect(effectQuantity(applyModifiers(repel, [mul]).modified.effects[0]!, 'amount')!.value).toBe(250);
    const bad = newPassive({ rules: [newPassiveRule({ modifiers: [newModifier({ targetAbilityIds: [repel.id], property: 'damage', operation: 'percent', value: q(10, '%'), effectId: 'eff_missing' })] })] });
    expect(applyModifiers(repel, [bad]).conflicts.join(' ')).toMatch(/does not exist/);
  });
});

describe('CME-04 / CME-06 triggers', () => {
  it('incoming vs outgoing crit triggers are distinct; legacy trigger is flagged', () => {
    const legacy = newPassive({ shortDescription: 'when you are critically hit', rules: [newPassiveRule({ trigger: { ...newPassiveRule().trigger, type: 'critical_hit' }, effects: [attr('crit_bonus_damage_received', 'percent', -15)] })] });
    const w = validatePassive(legacy, new Map()).find((x) => x.code === 'legacy_trigger_direction')!;
    expect(w.category).toBe('legacy');
    expect(w.message).toMatch(/RECEIVING/);
    const dealt = newPassiveRule({ trigger: { ...newPassiveRule().trigger, type: 'critical_hit_dealt' } });
    const recv = newPassiveRule({ trigger: { ...newPassiveRule().trigger, type: 'critical_hit_received' } });
    expect(describeRule(dealt, (x) => x)).toMatch(/deal a critical hit/);
    expect(describeRule(recv, (x) => x)).toMatch(/receive a critical hit/);
  });
  it('alternative defensive triggers add as disjoint outcomes; unknown parts keep the total unknown', () => {
    const r = newPassiveRule({ trigger: { ...newPassiveRule().trigger, type: 'successful_block', estimatedRate: q(0.1, 'per_s'), alternatives: [{ ...newTriggerAlternative('successful_parry'), estimatedRate: q(0.05, 'per_s') }, { ...newTriggerAlternative('successful_dodge'), estimatedRate: q(0.05, 'per_s') }, { ...newTriggerAlternative('successful_disrupt'), estimatedRate: q(0.02, 'per_s') }] } });
    const est = combinedTriggerRate(r.trigger, scenario);
    expect(est.rate).toBeCloseTo(0.22);
    expect(est.approximate).toBe(false);
    const unk = structuredClone(r);
    unk.trigger.alternatives![2]!.estimatedRate = q(null, 'per_s');
    const e2 = combinedTriggerRate(unk.trigger, scenario);
    expect(e2.rate).toBeNull();
    expect(e2.knownPart).toBeCloseTo(0.2);
    const mixed = structuredClone(r);
    mixed.trigger.alternatives![0]!.type = 'critical_hit_received';
    expect(combinedTriggerRate(mixed.trigger, scenario).approximate).toBe(true);
  });
  it('shared ICD across alternatives: one activation per lockout', () => {
    const t = procTimeline([0, 0.5, 1, 11], { duration: 10, icd: 10, refresh: 'refresh', stacking: 'none', maxStacks: null });
    expect(t.map((x) => x.accepted)).toEqual([true, false, false, true]);
  });
});

describe('CME-05 / CME-07 criticals', () => {
  it('bonus-portion reduction gives 142.5, total reduction 127.5, ordinary hit unaffected', () => {
    expect(incomingCritDamage(100, 50, [{ op: 'percent', value: -15, source: '' }], [])).toBeCloseTo(142.5);
    expect(incomingCritDamage(100, 50, [], [{ op: 'percent', value: -15, source: '' }])).toBeCloseTo(127.5);
    expect(incomingCritDamage(100, 50, [], [])).toBeCloseTo(150);
  });
  it('incoming crit chance: 10% − 5% relative = 9.5%; 10% − 5 pp = 5%', () => {
    const def = ATTRIBUTE_DEF.get('crit_chance_received');
    expect(applyAttributeChanges(10, [{ op: 'percent', value: -5, source: '' }], def).value).toBeCloseTo(9.5);
    expect(applyAttributeChanges(10, [{ op: 'percentage_points', value: -5, source: '' }], def).value).toBeCloseTo(5);
    expect(applyAttributeChanges(10, [{ op: 'percentage_points', value: -50, source: '' }], def).value).toBe(0); // bounded
    const p = newPassive({ rules: [newPassiveRule({ effects: [attr('crit_chance_received', 'percentage_points', -5)] })] });
    expect(derivedReport([p], {}, rules, scenario).survivability.find((s) => s.key === 'incoming_crit_chance')!.modified).toBe(5);
    // outgoing crit chance untouched
    expect(derivedReport([p], {}, rules, scenario).attributes.find((a) => a.key === 'crit_chance_dealt')!.modified).toBe(10);
  });
});

describe('CME-08 follow-ups', () => {
  const kick = newAbility({ name: 'Counterattack Kick', cooldown: q(null, 's') });
  const ko = newEffect('knockdown');
  ko.params.duration = q(3, 's');
  kick.effects = [ko];
  const block = newAbility({ name: 'Counterattack', followUp: newFollowUp({ abilityId: kick.id, unlockEvent: 'successful_block', initialStateDuration: q(3, 's'), window: q(3, 's') }) });
  it('unlock only after the event, same slot, consume restores, expiry restores, no block no kick', () => {
    let s = initialFollowUpState(block);
    s = stepFollowUp(block, s, 'unlock_event');
    expect(s.slotAbilityId).toBe(block.id); // no block state → no kick
    s = stepFollowUp(block, s, 'use_initial');
    expect(s.phase).toBe('initial_active');
    s = stepFollowUp(block, s, 'unlock_event');
    expect(s.slotAbilityId).toBe(kick.id);
    s = stepFollowUp(block, s, 'use_follow_up');
    expect(s.phase).toBe('consumed');
    expect(s.slotAbilityId).toBe(block.id);
    expect(s.initialActive).toBe(false); // kick ends block
    let e = stepFollowUp(block, stepFollowUp(block, initialFollowUpState(block), 'use_initial'), 'expire');
    expect(e.slotAbilityId).toBe(block.id);
    e = stepFollowUp(block, e, 'use_follow_up');
    expect(e.log.at(-1)).toMatch(/not available/);
  });
  it('dependencies are exported with the class; cycles and missing references are invalid', () => {
    const cls = newClass('Tank');
    const wpn = newWeapon({ compatibleClassIds: [cls.id], abilityIds: [block.id, null, null, null] });
    const content = collectSnapshotContent(cls, { abilities: [block, kick], passives: [], weapons: [wpn], builds: [], rules: defaultRules(), scenarios: [], targets: [], classes: [cls] } as never);
    expect(content.abilities.map((a) => a.id).sort()).toEqual([block.id, kick.id].sort());
    const cyc = { ...kick, followUp: newFollowUp({ abilityId: block.id }) };
    const probs = followUpProblems(new Map([[block.id, block], [kick.id, cyc]]));
    expect(probs.some((p) => p.code === 'followup_cycle')).toBe(true);
    const missing = { ...block, followUp: newFollowUp({ abilityId: 'abl_nope' }) };
    expect(validateAbility(missing, undefined, { abilities: new Map([[missing.id, missing]]) }).some((w) => w.code === 'followup_missing')).toBe(true);
    expect(generateAbilityDescription(block)).toMatch(/same slot/);
  });
});

describe('CME-09 recipients', () => {
  it('caps, self inclusion and unknown caps', () => {
    const sc = { ...scenario, nearbyAllies: 8 };
    expect(recipientCount(newRecipients({ maxTargets: q(5, 'targets'), includeSelf: 'exclude', radius: q(20, 'studs') }), sc, 9).count).toBe(5);
    expect(recipientCount(newRecipients({ maxTargets: q(20, 'targets'), includeSelf: 'include', radius: q(20, 'studs') }), sc, 6).count).toBe(6);
    const unk = recipientCount(newRecipients({ radius: q(20, 'studs') }), sc, 9);
    expect(unk.count).toBe(8);
    expect(unk.uncertain).toBe(true);
    expect(recipientCount(newRecipients({ type: 'self' }), sc, 9).count).toBe(1);
  });
});

describe('CME-10 barriers', () => {
  const st = applyBarrier(null, 0, 150, 5, 'replace').state;
  const damaged = { ...st, remaining: 50, stacks: [{ ...st.stacks[0]!, remaining: 50 }] };
  it('policies have distinct capacity/duration semantics', () => {
    expect(applyBarrier(damaged, 2, 150, 5, 'ignore_while_active').state.remaining).toBe(50);
    const rd = applyBarrier(damaged, 2, 150, 5, 'refresh_duration').state;
    expect([rd.remaining, rd.expiresAt]).toEqual([50, 7]);
    expect(applyBarrier(damaged, 2, 150, 5, 'restore_capacity').state.remaining).toBe(150);
    const rep = applyBarrier(damaged, 2, 150, 5, 'replace');
    expect([rep.state.remaining, rep.wasted]).toEqual([150, 50]);
    expect(applyBarrier(damaged, 2, 40, 5, 'replace_if_stronger', { comparison: 'remaining_capacity' }).accepted).toBe(false);
    expect(applyBarrier(damaged, 2, 100, 5, 'replace_if_stronger', { comparison: 'remaining_capacity' }).accepted).toBe(true);
    expect(applyBarrier(damaged, 2, 100, 5, 'replace_if_stronger', { comparison: 'original_strength' }).accepted).toBe(false);
    expect(applyBarrier(damaged, 2, 150, 5, 'add_capacity_to_cap', { maxCapacity: 175 }).state.remaining).toBe(175);
    expect(applyBarrier(damaged, 2, 150, 5, 'independent_stacks', { maxCount: 2 }).state.stacks).toHaveLength(2);
  });
  it('absorbed amount is unsupported, generated potential is estimated', () => {
    const b = newEffect('barrier');
    b.params.amount = q(150, 'hp');
    b.params.duration = q(5, 's');
    const rule = newPassiveRule({ trigger: { ...newPassiveRule().trigger, type: 'receive_damage', estimatedRate: q(1, 'per_s') }, effects: [b] });
    rule.restrictions.probability = q(25, '%');
    const p = newPassive({ rules: [rule] });
    const cls = newClass('Tank');
    const rep = analyzeLoadout({ subject: { kind: 'abilities', abilityIds: [], passiveIds: [p.id] }, label: '', scope: '', cls, build: null, abilities: [], passives: [{ passive: p, enabled: true, unlocked: true, pathIndex: 0, rank: 6 }], weapons: [], activeWeapon: null, classStats: {}, abilityById: new Map(), passiveById: new Map([[p.id, p]]), problems: [] }, rules, scenario, []);
    const ms = rep.passives[0]!.rules[0]!.metrics;
    expect(ms.find((m) => m.key.startsWith('barrier_potential'))!.value).toBeCloseTo(0.25 * 150);
    const abs = ms.find((m) => m.key.startsWith('barrier_absorbed'))!;
    expect(abs.value).toBeNull();
    expect(abs.status).toBe('not_applicable');
    expect(describeEffect({ ...b, params: { ...b.params, reapplication: 'replace_if_stronger', comparisonBasis: 'remaining_capacity' } })).toMatch(/replace only if stronger \(compares remaining capacity\)/);
  });
});

describe('CME-11 non-refreshing procs', () => {
  const pol = { duration: 3, icd: 0, stacking: 'none' as const, maxStacks: null };
  it('a trigger during the active period leaves expiry unchanged under no-refresh', () => {
    const t = procTimeline([0, 1.5], { ...pol, refresh: 'no_refresh' });
    expect(t[1]!.expiresAt).toBe(3);
    const r = procTimeline([0, 1.5], { ...pol, refresh: 'refresh' });
    expect(r[1]!.expiresAt).toBe(4.5);
    const ig = procTimeline([0, 1.5, 3.5], { ...pol, refresh: 'ignore_while_active' });
    expect(ig.map((x) => x.accepted)).toEqual([true, false, true]);
    const ae = procTimeline([0, 3.5, 6.5], { ...pol, icd: 3, refresh: 'after_expiry' });
    expect(ae.map((x) => x.accepted)).toEqual([true, false, true]);
  });
  it('non-refreshing is distinct from non-stacking; uptime respects the lockout', () => {
    const stack = procTimeline([0, 1], { duration: 3, icd: 0, refresh: 'no_refresh', stacking: 'independent', maxStacks: 3 });
    expect(stack[1]!.stacks).toBe(2);
    const r = 0.5;
    expect(reactiveUptime(r, 3, 0, 'no_refresh').uptime).toBeCloseTo((r / (1 + r * 3)) * 3);
    expect(reactiveUptime(r, 3, 0, 'refresh').uptime).toBeCloseTo(1 - Math.exp(-r * 3));
    expect(reactiveUptime(r, 3, 5, 'refresh').exact).toBe(true);
  });
});

describe('CME-12 lifetimes', () => {
  it('permanent effects need no duration; fixed effects with unknown duration warn; sentinels flagged', () => {
    const perm = attr('armor', 'percent', 15);
    const p = newPassive({ rules: [newPassiveRule({ effects: [perm] })] });
    expect(validatePassive(p, new Map()).filter((w) => w.code.startsWith('lifetime') || w.code === 'missing_effect_value')).toHaveLength(0);
    const fixed = { ...attr('armor', 'percent', 15), lifetime: 'fixed' as const };
    expect(validatePassive(newPassive({ rules: [newPassiveRule({ effects: [fixed] })] }), new Map()).some((w) => w.code === 'lifetime_missing_duration')).toBe(true);
    const sentinel = attr('armor', 'percent', 15, { lifetime: undefined });
    sentinel.params.duration = q(99999, 's');
    expect(validatePassive(newPassive({ rules: [newPassiveRule({ effects: [sentinel] })] }), new Map()).some((w) => w.code === 'sentinel_duration')).toBe(true);
    expect(describeEffect(perm)).toMatch(/permanently while enabled/);
  });
});

describe('CME-13 crowd-control duration', () => {
  it('5 s snare → 2.5 s with −50%, independent of crits; other categories unchanged', () => {
    expect(modifiedCcDuration(5, 'slow', [{ selector: 'slow', op: 'percent', value: -50, minDuration: null, source: '' }]).value).toBe(2.5);
    expect(modifiedCcDuration(5, 'stun', [{ selector: 'slow', op: 'percent', value: -50, minDuration: null, source: '' }]).value).toBe(5);
    expect(modifiedCcDuration(5, 'root', [{ selector: 'all_movement_impairing', op: 'percent', value: -80, minDuration: 2, source: '' }]).value).toBe(2);
    const cc = newEffect('cc_duration_modifier');
    cc.params.value = q(-50, '%');
    cc.lifetime = 'while_enabled';
    const crit = newPassiveRule({ trigger: { ...newPassiveRule().trigger, type: 'critical_hit_received' }, effects: [attr('crit_bonus_damage_received', 'percent', -15, { lifetime: 'instant' })] });
    const p: Passive = newPassive({ rules: [newPassiveRule({ effects: [cc] }), crit] });
    const d = derivedReport([p], {}, rules, scenario);
    expect(d.cc.find((c) => c.category === 'slow')!.modified).toBe(2.5);
    expect(d.survivability.find((s) => s.key === 'incoming_crit_hit')!.modified).toBeCloseTo(150); // crit rule is conditional, not applied
    expect(describeEffect(cc)).toMatch(/Slow \/ snare effects on self last shorter by 50%/);
  });
});

describe('validator regressions', () => {
  it('weapon lifetime is satisfied by a rule-level weapon condition', () => {
    const p = newPassive({ rules: [newPassiveRule({ conditions: [wieldGreat()], effects: [attr('parry_chance', 'percentage_points', 5, { lifetime: 'while_weapon_wielded' })] })] });
    expect(validatePassive(p, new Map()).some((w) => w.code === 'lifetime_weapon_without_condition')).toBe(false);
    const q2 = newPassive({ rules: [newPassiveRule({ effects: [attr('parry_chance', 'percentage_points', 5, { lifetime: 'while_weapon_wielded' })] })] });
    expect(validatePassive(q2, new Map()).some((w) => w.code === 'lifetime_weapon_without_condition')).toBe(true);
  });
});
