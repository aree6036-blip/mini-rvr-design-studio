import { describe, expect, it } from 'vitest';
import { affectedTargets, analyzeAbility, analyzePassiveRule, analyzeWeapon, armorMitigation, critMultiplier, effectiveHealth, passiveActivationRate, survivability, theoreticalUptime, tickCount } from '@/domain/balance';
import { defaultRules, defaultScenarios, newAbility, newPassiveRule, newWeapon } from '@/domain/factories';
import { newEffect } from '@/domain/effects';
import { q } from '@/domain/quantity';
import type { Effect } from '@/domain/types';

const rules = { ...defaultRules(), globalCooldown: 1, areaTargetCap: 9, ccImmunityDuration: 0 };
const scenario = { ...defaultScenarios()[0]!, targetMitigation: 20, hitProbability: 90, critProbability: 0, nearbyEnemies: 5, healingAvailability: 100 };
const ctx = { rules, scenario };

function eff(type: string, params: Record<string, number | string>): Effect {
  const e = newEffect(type);
  for (const [k, v] of Object.entries(params)) {
    const cur = e.params[k];
    e.params[k] = typeof v === 'number' && cur && typeof cur === 'object' ? q(v, cur.unit) : String(v);
  }
  return e;
}
const all = (o: unknown) => JSON.stringify(o);

describe('basic formulas (independently computed examples)', () => {
  it('effective health = H / (1 - m)', () => {
    expect(effectiveHealth(10000, 0.5).value).toBe(20000);
    expect(effectiveHealth(10000, 0).value).toBe(10000);
    expect(effectiveHealth(10000, 1).status).toBe('invalid');
    expect(effectiveHealth(10000, 1).value).toBeNull();
    expect(effectiveHealth(10000, 0.9999).value).toBeCloseTo(1e8, -2);
    expect(effectiveHealth(null, 0.3).status).toBe('unknown');
  });
  it('armor model and cap', () => {
    expect(armorMitigation(1000, 1000, 75)).toBe(0.5);
    expect(armorMitigation(100000, 1000, 75)).toBe(0.75);
    expect(armorMitigation(-1, 1000, 75)).toBeNull();
    expect(armorMitigation(10, 0, 75)).toBeNull();
  });
  it('uptime = duration / cooldown capped at 100%', () => {
    expect(theoreticalUptime(5, 20)).toBe(0.25);
    expect(theoreticalUptime(30, 20)).toBe(1);
    expect(theoreticalUptime(5, null)).toBeNull();
    expect(theoreticalUptime(5, 0)).toBe(1);
    expect(theoreticalUptime(0, 10)).toBe(0);
  });
  it('Poisson + ICD activation rate r/(1+r*icd)', () => {
    // r = 2/s * 50% = 1/s; ICD 3s -> 1/(1+3) = 0.25/s
    expect(passiveActivationRate(2, 50, 3)).toBeCloseTo(0.25, 10);
    expect(passiveActivationRate(2, 0, 3)).toBe(0);
    expect(passiveActivationRate(2, 100, 0)).toBe(2);
    expect(passiveActivationRate(2, 100, null)).toBe(2);
    expect(passiveActivationRate(null, 100, 3)).toBeNull();
    expect(passiveActivationRate(2, 150, 3)).toBeNull();
  });
  it('crit multiplier and target caps', () => {
    expect(critMultiplier(20, 50)).toBeCloseTo(1.1);
    expect(affectedTargets(12, 5, 9)).toBe(5);
    expect(affectedTargets(12, null, 9)).toBe(9);
    expect(affectedTargets(3, 5, 9)).toBe(3);
  });
  it('tick counts', () => {
    expect(tickCount(10, 2)).toBe(5);
    expect(tickCount(9, 2)).toBe(4);
    expect(tickCount(10, 0)).toBeNull();
    expect(tickCount(null, 2)).toBeNull();
  });
});

describe('ability analysis', () => {
  it('expected damage per target = base × (1-mit) × hit × crit', () => {
    const a = newAbility({ cooldown: q(10, 's'), effects: [eff('direct_damage', { amount: 1000 })] });
    const r = analyzeAbility(a, ctx);
    const m = (k: string) => r.metrics.find((x) => x.key === k)?.value;
    expect(m('damage_per_use')).toBe(1000);
    expect(m('expected_damage_per_target')).toBeCloseTo(1000 * 0.8 * 0.9);
    expect(m('damage_per_cooldown_second')).toBe(100);
    expect(r.metrics.find((x) => x.key === 'damage_per_cooldown_second')!.label).toContain('not combat DPS');
  });
  it('area damage respects the target cap', () => {
    const a = newAbility({ cooldown: q(10, 's'), effects: [eff('area_damage', { amount: 500, maxTargets: 3 })] });
    const r = analyzeAbility(a, ctx);
    expect(r.metrics.find((x) => x.key === 'area_damage_total')!.value).toBeCloseTo(500 * 0.8 * 0.9 * 3);
  });
  it('damage over time counts ticks', () => {
    const a = newAbility({ cooldown: q(12, 's'), effects: [eff('damage_over_time', { amountPerTick: 100, tickInterval: 2, duration: 10 })] });
    expect(analyzeAbility(a, ctx).metrics.find((x) => x.key === 'damage_per_use')!.value).toBe(500);
  });
  it('missing cooldown and missing values stay unknown (never 0, never NaN)', () => {
    const a = newAbility({ effects: [eff('direct_damage', {})] });
    const r = analyzeAbility(a, ctx);
    expect(r.metrics.find((x) => x.key === 'damage_per_use')!.value).toBeNull();
    expect(r.metrics.find((x) => x.key === 'damage_per_cooldown_second')!.value).toBeNull();
    expect(r.missing).toContain('cooldown');
    expect(all(r)).not.toMatch(/NaN|Infinity/);
  });
  it('zero damage and zero healing are valid zeros', () => {
    const a = newAbility({ cooldown: q(5, 's'), effects: [eff('direct_damage', { amount: 0 }), eff('direct_heal', { amount: 0 })] });
    const r = analyzeAbility(a, ctx);
    expect(r.metrics.find((x) => x.key === 'damage_per_use')!.value).toBe(0);
    expect(r.metrics.find((x) => x.key === 'healing_per_use')!.value).toBe(0);
  });
  it('zero cooldown uses GCD as cycle; no division by zero', () => {
    const a = newAbility({ cooldown: q(0, 's'), effects: [eff('direct_damage', { amount: 100 })] });
    expect(analyzeAbility(a, ctx).metrics.find((x) => x.key === 'damage_per_cooldown_second')!.value).toBe(100);
    const b = newAbility({ cooldown: q(0, 's'), effects: [eff('direct_damage', { amount: 100 })] });
    const r = analyzeAbility(b, { rules: { ...rules, globalCooldown: 0 }, scenario });
    expect(all(r)).not.toMatch(/NaN|Infinity/);
  });
  it('custom effects are reported as unsupported, not estimated', () => {
    const a = newAbility({ cooldown: q(5, 's'), effects: [eff('custom', { text: 'Swaps places with target' })] });
    const r = analyzeAbility(a, ctx);
    expect(r.unsupported[0]).toContain('Swaps places');
    expect(r.effects[0]!.supported).toBe(false);
  });
  it('crowd-control uptime and CC immunity', () => {
    const a = newAbility({ cooldown: q(20, 's'), effects: [eff('stun', { duration: 4 })] });
    expect(analyzeAbility(a, ctx).metrics.find((x) => x.key === 'control_uptime')!.value).toBeCloseTo(20);
    const r2 = analyzeAbility({ ...a, cooldown: q(4, 's') }, { rules: { ...rules, ccImmunityDuration: 8 }, scenario });
    // stun 4s, cycle max(4, 4 + 8) = 12 -> 33.3%
    expect(r2.metrics.find((x) => x.key === 'control_uptime')!.value).toBeCloseTo(33.333, 2);
  });
  it('excessive mitigation is flagged invalid rather than producing Infinity', () => {
    const a = newAbility({ cooldown: q(10, 's'), effects: [eff('damage_mitigation', { percent: 150, duration: 5 })] });
    const r = analyzeAbility(a, ctx);
    expect(r.metrics.find((x) => x.key === 'damage_prevented')!.status).toBe('invalid');
    expect(all(r)).not.toMatch(/NaN|Infinity/);
  });
  it('resource efficiency handles zero cost', () => {
    const a = newAbility({ cooldown: q(10, 's'), resourceCost: q(0, 'resource'), effects: [eff('direct_damage', { amount: 100 })] });
    const r = analyzeAbility(a, ctx);
    expect(r.metrics.find((x) => x.key === 'damage_per_resource')!.status).toBe('not_applicable');
  });
});

describe('passives, survivability, weapons', () => {
  it('reactive passive activation per encounter', () => {
    const rule = newPassiveRule();
    rule.trigger.type = 'successful_block';
    rule.trigger.estimatedRate = q(0.5, 'per_s');
    rule.restrictions.probability = q(50, '%');
    rule.restrictions.internalCooldown = q(4, 's');
    const r = analyzePassiveRule(rule, ctx);
    // r = 0.25; rate = 0.25 / (1 + 1) = 0.125/s
    expect(r.activationRate).toBeCloseTo(0.125);
    expect(r.activationsPerEncounter).toBeCloseTo(0.125 * scenario.encounterDuration);
  });
  it('zero internal cooldown and zero probability', () => {
    const rule = newPassiveRule();
    rule.trigger.type = 'critical_hit';
    rule.trigger.estimatedRate = q(1, 'per_s');
    rule.restrictions.internalCooldown = q(0, 's');
    expect(analyzePassiveRule(rule, ctx).activationRate).toBe(1);
    rule.restrictions.probability = q(0, '%');
    expect(analyzePassiveRule(rule, ctx).activationRate).toBe(0);
  });
  it('survivability uses rules with class overrides', () => {
    const s = survivability({ rules: { ...rules, armorConstant: 1000, baseArmor: 1000, mitigationCap: 75 }, scenario, classStats: { maxHealth: 20000 } });
    expect(s.find((m) => m.key === 'ehp_physical')!.value).toBe(40000);
  });
  it('auto-attack DPS', () => {
    const w = newWeapon({ baseDamage: q(300, 'hp'), attackInterval: q(2, 's'), attackRange: q(30, 'studs') });
    const m = analyzeWeapon(w, ctx);
    expect(m[0]!.value).toBe(150);
    expect(m[1]!.value).toBeCloseTo(150 * 0.8 * 0.9);
    const bad = analyzeWeapon({ ...w, attackInterval: q(0, 's') }, ctx);
    expect(bad[0]!.value).toBeNull();
    expect(bad[0]!.status).toBe('invalid');
  });
});
