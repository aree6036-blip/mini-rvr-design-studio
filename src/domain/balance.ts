/**
 * Analytical balance calculators (DS-09). These are estimates under stated assumptions,
 * NOT a combat simulation. Every metric carries its unit, kind (theoretical vs expected)
 * and assumptions. No function returns NaN or Infinity: invalid results become `null` with
 * a status explaining why.
 */
import type { Ability, ClassStatOverrides, CombatRules, Effect, Passive, PassiveRule, ScenarioProfile, Unit, WeaponSet } from './types';
import { effectDef, effectQuantity, effectText, isHostileTarget } from './effects';
import { qv } from './quantity';
import { barrierPotential, combinedTriggerRate, reactiveUptime, recipientCount } from './mechanics';

export type MetricKind = 'theoretical' | 'expected';
export type MetricStatus = 'ok' | 'unknown' | 'invalid' | 'not_applicable';

export interface Metric {
  key: string;
  label: string;
  value: number | null;
  unit: Unit | 'hp/s' | 'hp/res' | 'per_encounter';
  kind: MetricKind;
  status: MetricStatus;
  assumptions: string[];
  note?: string;
}

export const finite = (v: number | null | undefined): number | null =>
  v === null || v === undefined || !Number.isFinite(v) ? null : v;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const pct = (v: number) => clamp01(v / 100);

function metric(
  key: string,
  label: string,
  value: number | null,
  unit: Metric['unit'],
  kind: MetricKind,
  assumptions: string[],
  status?: MetricStatus,
  note?: string,
): Metric {
  const v = finite(value);
  return { key, label, value: v, unit, kind, status: status ?? (v === null ? 'unknown' : 'ok'), assumptions, note };
}

// ---------------------------------------------------------------------------------------------
// Basic formulas (exported for tests)
// ---------------------------------------------------------------------------------------------

/** Effective health = maxHealth / (1 − mitigation). Invalid when mitigation ≥ 100%. */
export function effectiveHealth(maxHealth: number | null, mitigationFraction: number | null): { value: number | null; status: MetricStatus; note?: string } {
  if (maxHealth === null || mitigationFraction === null) return { value: null, status: 'unknown' };
  if (maxHealth < 0) return { value: null, status: 'invalid', note: 'Maximum health is negative.' };
  if (mitigationFraction < 0) return { value: null, status: 'invalid', note: 'Mitigation is negative.' };
  if (mitigationFraction >= 1) return { value: null, status: 'invalid', note: 'Mitigation ≥ 100% makes effective health unbounded.' };
  return { value: maxHealth / (1 - mitigationFraction), status: 'ok' };
}

/** Armor-rating model: mitigation = armor / (armor + K), capped. */
export function armorMitigation(armor: number, k: number, capPercent: number): number | null {
  if (!Number.isFinite(armor) || !Number.isFinite(k) || armor < 0 || k <= 0) return null;
  return Math.min(armor / (armor + k), pct(capPercent));
}

/** Theoretical uptime of an effect = duration / cycle, capped at 100%. */
export function theoreticalUptime(duration: number | null, cycle: number | null): number | null {
  if (duration === null || cycle === null) return null;
  if (duration <= 0) return 0;
  if (cycle <= 0) return 1;
  return Math.min(1, duration / cycle);
}

/**
 * Reactive passive activation rate under independent Poisson triggers and a non-extending
 * internal cooldown: rate = r / (1 + r × ICD), where r = trigger rate × activation probability.
 */
export function passiveActivationRate(triggerRate: number | null, probabilityPercent: number | null, icd: number | null): number | null {
  if (triggerRate === null || probabilityPercent === null) return null;
  if (triggerRate < 0 || probabilityPercent < 0 || probabilityPercent > 100) return null;
  const r = triggerRate * (probabilityPercent / 100);
  if (r === 0) return 0;
  const c = icd === null || icd < 0 ? 0 : icd;
  return r / (1 + r * c);
}

/** Expected value multiplier for crits: 1 + critChance × critDamageBonus. */
export function critMultiplier(critChancePercent: number, critDamagePercent: number): number {
  return 1 + pct(critChancePercent) * Math.max(0, critDamagePercent) / 100;
}

/** Affected targets: min(nearby, effect cap, global cap). Unknown effect cap falls back to global cap. */
export function affectedTargets(nearby: number, effectCap: number | null, globalCap: number | null): number {
  let n = Math.max(0, nearby);
  if (effectCap !== null) n = Math.min(n, Math.max(0, effectCap));
  if (globalCap !== null && globalCap > 0) n = Math.min(n, globalCap);
  return n;
}

/** Ticks of a periodic effect: floor(duration / interval) (first tick at t = interval). */
export function tickCount(duration: number | null, interval: number | null): number | null {
  if (duration === null || interval === null) return null;
  if (interval <= 0 || duration < 0) return null;
  return Math.floor(duration / interval + 1e-9);
}

// ---------------------------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------------------------

export interface BalanceContext {
  rules: CombatRules;
  scenario: ScenarioProfile;
  classStats?: ClassStatOverrides;
}

export function resolvedStats(rules: CombatRules, o: ClassStatOverrides = {}) {
  return {
    maxHealth: o.maxHealth ?? rules.maxHealth,
    armor: o.armor ?? rules.baseArmor,
    resistance: o.resistance ?? rules.baseResistance,
    critChance: o.critChance ?? rules.critChance,
    critDamage: o.critDamage ?? rules.critDamage,
    blockChance: o.blockChance ?? rules.blockChance,
    parryChance: o.parryChance ?? rules.parryChance,
    dodgeChance: o.dodgeChance ?? rules.dodgeChance,
    movementSpeed: o.movementSpeed ?? rules.movementSpeed,
    resourceCapacity: o.resourceCapacity ?? rules.resourceCapacity,
    resourceRegen: o.resourceRegen ?? rules.resourceRegen,
  };
}

export function selfMitigation(ctx: BalanceContext, damageType: 'physical' | 'magical' = 'physical'): number | null {
  const s = resolvedStats(ctx.rules, ctx.classStats);
  const rating = damageType === 'magical' ? s.resistance : s.armor;
  if (ctx.rules.damageModel === 'armor_rating') return armorMitigation(rating, ctx.rules.armorConstant, ctx.rules.mitigationCap);
  // flat model: rating interpreted directly as a mitigation percentage
  return Math.min(pct(rating), pct(ctx.rules.mitigationCap));
}

/** Effective cycle time for "per cooldown second" metrics: max(cooldown, cast + channel, GCD). */
export function abilityCycle(a: Ability, rules: CombatRules): number | null {
  const cd = qv(a.cooldown);
  if (cd === null) return null;
  const cast = qv(a.castTime) ?? 0;
  const ch = qv(a.channelDuration) ?? 0;
  return Math.max(cd, cast + ch, rules.globalCooldown > 0 ? rules.globalCooldown : 0);
}

// ---------------------------------------------------------------------------------------------
// Ability analysis
// ---------------------------------------------------------------------------------------------

const DAMAGE = new Set(['direct_damage', 'damage_over_time', 'area_damage', 'conditional_damage']);
const HEAL = new Set(['direct_heal', 'heal_over_time', 'area_heal', 'self_heal']);
const HARD_CC = new Set(['stun', 'knockdown', 'knockback', 'fear', 'stagger']);
const SOFT_CC_DURATION = new Set(['root', 'silence', 'disarm', 'slow']);

export interface EffectEstimate {
  effectId: string;
  type: string;
  label: string;
  raw: number | null; // theoretical per use, per target
  expectedPerTarget: number | null;
  targets: number | null;
  expectedTotal: number | null;
  unit: Unit;
  supported: boolean;
  missing: string[];
  note?: string;
}

function q(e: Effect, k: string): number | null {
  return qv(effectQuantity(e, k));
}

function effectRawAmount(e: Effect): { raw: number | null; missing: string[] } {
  const missing: string[] = [];
  const need = (k: string) => {
    const v = q(e, k);
    if (v === null) missing.push(k);
    return v;
  };
  switch (e.type) {
    case 'direct_damage': {
      const a = need('amount');
      const hits = q(e, 'hits') ?? 1;
      return { raw: a === null ? null : a * Math.max(0, hits), missing };
    }
    case 'area_damage':
    case 'direct_heal':
    case 'area_heal':
    case 'self_heal':
    case 'conditional_damage':
    case 'structural_damage':
    case 'structural_repair':
      return { raw: need('amount'), missing };
    case 'damage_over_time':
    case 'heal_over_time': {
      const per = need('amountPerTick');
      const iv = need('tickInterval');
      const d = need('duration');
      const n = tickCount(d, iv);
      return { raw: per === null || n === null ? null : per * n, missing };
    }
    case 'barrier':
      return { raw: need('amount'), missing };
    default:
      return { raw: null, missing };
  }
}

export function estimateEffect(e: Effect, a: Ability, ctx: BalanceContext): EffectEstimate {
  const def = effectDef(e.type);
  const s = resolvedStats(ctx.rules, ctx.classStats);
  const sc = ctx.scenario;
  const { raw, missing } = effectRawAmount(e);
  const base: EffectEstimate = {
    effectId: e.id,
    type: e.type,
    label: def?.label ?? e.type,
    raw,
    expectedPerTarget: null,
    targets: null,
    expectedTotal: null,
    unit: 'hp',
    supported: !!def && def.balance === 'numeric',
    missing,
  };
  if (!def || def.balance !== 'numeric') return { ...base, supported: false, note: 'Custom or unsupported effect: not included in numerical estimates.' };

  let targets: number;
  let recipientNote: string | undefined;
  if (e.recipients) {
    // CME-09: explicit recipients and geometry take precedence over the legacy target.
    const rc = recipientCount(e.recipients, sc, ctx.rules.areaTargetCap);
    targets = rc.count;
    if (rc.notes.length) recipientNote = rc.notes.join(' ');
  } else {
    const areaTarget = e.target === 'enemies_in_area' || e.target === 'allies_in_area' || e.target === 'self_and_allies' || e.type === 'area_damage' || e.type === 'area_heal';
    const allyArea = e.target === 'allies_in_area' || e.target === 'self_and_allies' || e.type === 'area_heal';
    const nearby = allyArea ? sc.nearbyAllies + (e.target === 'self_and_allies' ? 1 : 0) : sc.nearbyEnemies;
    const effectCap = q(e, 'maxTargets') ?? qv(a.maxTargets);
    targets = areaTarget ? affectedTargets(nearby, effectCap, ctx.rules.areaTargetCap) : 1;
  }
  if (recipientNote) base.note = recipientNote;

  if (DAMAGE.has(e.type)) {
    let per = raw;
    if (per !== null) {
      if (e.type === 'conditional_damage') per *= pct(q(e, 'conditionChance') ?? 100);
      per = per * (1 - pct(sc.targetMitigation)) * pct(sc.hitProbability) * critMultiplier(sc.critProbability, s.critDamage);
    }
    return { ...base, expectedPerTarget: finite(per), targets, expectedTotal: per === null ? null : finite(per * targets) };
  }
  if (HEAL.has(e.type)) {
    let per = raw;
    if (per !== null) per = per * pct(sc.healingAvailability) * (1 + ctx.rules.healingModifier / 100) * critMultiplier(sc.critProbability, s.critDamage);
    return { ...base, expectedPerTarget: finite(per), targets, expectedTotal: per === null ? null : finite(per * targets) };
  }
  if (e.type === 'structural_damage' || e.type === 'structural_repair') {
    return { ...base, expectedPerTarget: raw, targets: 1, expectedTotal: raw };
  }
  if (e.type === 'barrier') {
    return { ...base, expectedPerTarget: raw, targets, expectedTotal: raw === null ? null : finite(raw * targets) };
  }
  if (e.type === 'attribute_modifier' || e.type === 'cc_duration_modifier') {
    return { ...base, raw: null, unit: 'none', note: 'Attribute and crowd-control duration modifiers are evaluated in the derived attributes panel, not per use.' };
  }
  if (HARD_CC.has(e.type) || SOFT_CC_DURATION.has(e.type) || def.timed || e.type === 'invulnerability' || e.type === 'cc_immunity') {
    if (e.lifetime && e.lifetime !== 'fixed' && e.lifetime !== 'instant')
      return { ...base, raw: null, unit: 's', targets, missing: [], note: `Lifetime "${e.lifetime.replace(/_/g, ' ')}": no fixed duration, so per-use duration and uptime are not applicable.` };
    const d = q(e, 'duration');
    const hostile = isHostileTarget(e.target);
    const exp = d === null ? null : hostile && (HARD_CC.has(e.type) || SOFT_CC_DURATION.has(e.type)) ? d * (1 - pct(sc.ccResistance)) * pct(sc.hitProbability) : d;
    return { ...base, raw: d, unit: 's', expectedPerTarget: finite(exp), targets, expectedTotal: finite(exp), missing: d === null ? ['duration'] : [] };
  }
  return { ...base, raw: null, unit: 'none' };
}

export interface AbilityAnalysis {
  abilityId: string;
  metrics: Metric[];
  effects: EffectEstimate[];
  unsupported: string[];
  missing: string[];
}

export function analyzeAbility(a: Ability, ctx: BalanceContext): AbilityAnalysis {
  const sc = ctx.scenario;
  const effects = a.effects.map((e) => estimateEffect(e, a, ctx));
  const cycle = abilityCycle(a, ctx.rules);
  const metrics: Metric[] = [];
  const unsupported = effects.filter((x) => !x.supported).map((x) => `${x.label}${effectText(a.effects.find((e) => e.id === x.effectId)!, 'text') ? `: ${effectText(a.effects.find((e) => e.id === x.effectId)!, 'text')}` : ''}`);
  const missing: string[] = [];
  if (qv(a.cooldown) === null) missing.push('cooldown');
  for (const x of effects) for (const m of x.missing) missing.push(`${x.label}: ${m}`);

  const sum = (list: EffectEstimate[], f: (x: EffectEstimate) => number | null): number | null => {
    if (!list.length) return null;
    let t = 0;
    for (const x of list) {
      const v = f(x);
      if (v === null) return null;
      t += v;
    }
    return t;
  };

  const dmg = effects.filter((x) => DAMAGE.has(x.type));
  const heal = effects.filter((x) => HEAL.has(x.type));
  const scAssume = `Scenario "${sc.name}"`;
  const cycleNote = cycle === null ? 'Cooldown unknown.' : `Cycle = max(cooldown, cast + channel, GCD) = ${cycle}s.`;

  if (dmg.length) {
    const raw = sum(dmg, (x) => x.raw);
    const expT = sum(dmg, (x) => x.expectedPerTarget);
    const expAll = sum(dmg, (x) => x.expectedTotal);
    metrics.push(metric('damage_per_use', 'Damage per use (raw, single target)', raw, 'hp', 'theoretical', ['Before mitigation, hit chance and crits.', 'Damage over time counts all ticks.']));
    metrics.push(metric('expected_damage_per_target', 'Expected damage per target', expT, 'hp', 'expected', [scAssume, `Target mitigation ${sc.targetMitigation}%`, `Hit probability ${sc.hitProbability}%`, `Crit probability ${sc.critProbability}%`]));
    if (dmg.some((x) => (x.targets ?? 1) > 1 || x.type === 'area_damage'))
      metrics.push(metric('area_damage_total', 'Expected area damage (all targets)', expAll, 'hp', 'expected', [scAssume, `${sc.nearbyEnemies} nearby enemies, capped by effect max targets and global cap ${ctx.rules.areaTargetCap}`]));
    metrics.push(metric('damage_per_cooldown_second', 'Damage per cooldown second (not combat DPS)', raw !== null && cycle ? raw / cycle : null, 'hp/s', 'theoretical', [cycleNote, 'Ignores competing abilities, resources and positioning. This is not sustainable DPS.']));
  }
  if (heal.length) {
    const raw = sum(heal, (x) => x.raw);
    const eff = sum(heal, (x) => x.expectedTotal);
    metrics.push(metric('healing_per_use', 'Healing per use (raw, per target)', raw, 'hp', 'theoretical', ['Before healing modifiers, availability and crits.']));
    metrics.push(metric('effective_healing', 'Estimated effective healing (all targets)', eff, 'hp', 'expected', [scAssume, `Healing availability ${sc.healingAvailability}%`, `Global healing modifier ${ctx.rules.healingModifier}%`]));
    metrics.push(metric('healing_per_cooldown_second', 'Healing per cooldown second', raw !== null && cycle ? raw / cycle : null, 'hp/s', 'theoretical', [cycleNote]));
  }
  const barrier = effects.filter((x) => x.type === 'barrier');
  if (barrier.length) metrics.push(metric('barrier_amount', 'Barrier contribution per use', sum(barrier, (x) => x.expectedTotal), 'hp', 'theoretical', ['Assumes the full barrier is consumed before it expires.']));

  const mit = a.effects.filter((e) => e.type === 'damage_mitigation');
  if (mit.length) {
    for (const e of mit) {
      const p = q(e, 'percent');
      const d = q(e, 'duration');
      metrics.push(metric('mitigation_percent', 'Mitigation granted', p, '%', 'theoretical', []));
      const prevented = p === null || d === null ? null : (p / 100) * sc.incomingDamagePerSecond * Math.min(d, sc.encounterDuration);
      metrics.push(metric('damage_prevented', 'Damage prevented per use', prevented, 'hp', 'expected', [scAssume, `Incoming damage ${sc.incomingDamagePerSecond} hp/s for the full duration`], p !== null && p > 100 ? 'invalid' : undefined, p !== null && p > 100 ? 'Mitigation above 100%.' : undefined));
    }
  }

  const cc = effects.filter((x) => HARD_CC.has(x.type) || SOFT_CC_DURATION.has(x.type));
  if (cc.length) {
    const hard = effects.filter((x) => HARD_CC.has(x.type));
    const ccDur = sum(cc, (x) => x.raw);
    metrics.push(metric('control_duration', 'Crowd-control duration per use', ccDur, 's', 'theoretical', ['Sum of control effect durations.']));
    metrics.push(metric('expected_control_duration', 'Expected crowd-control duration', sum(cc, (x) => x.expectedPerTarget), 's', 'expected', [scAssume, `CC resistance ${sc.ccResistance}%`, `Hit probability ${sc.hitProbability}%`]));
    const hardDur = sum(hard, (x) => x.raw);
    let up = theoreticalUptime(ccDur, cycle);
    const notes: string[] = [cycleNote];
    if (hard.length && hardDur !== null && cycle !== null && ctx.rules.ccImmunityDuration > 0) {
      // After hard CC ends, the target is immune for ccImmunityDuration seconds.
      up = theoreticalUptime(hardDur, Math.max(cycle, hardDur + ctx.rules.ccImmunityDuration));
      notes.push(`Hard CC limited by ${ctx.rules.ccImmunityDuration}s CC immunity.`);
    }
    metrics.push(metric('control_uptime', 'Theoretical crowd-control uptime (single target)', up === null ? null : up * 100, '%', 'theoretical', notes));
  }

  const timed = a.effects.filter((e) => effectDef(e.type)?.timed && !DAMAGE.has(e.type) && !HEAL.has(e.type));
  for (const e of timed) {
    const d = q(e, 'duration');
    const up = theoreticalUptime(d, cycle);
    const hostile = isHostileTarget(e.target);
    metrics.push(metric(`uptime_${e.id}`, `${hostile ? 'Debuff' : 'Buff'} uptime: ${effectDef(e.type)?.label ?? e.type}`, up === null ? null : up * 100, '%', 'theoretical', [cycleNote, 'Assumes use on cooldown and no early removal.']));
  }
  const uptimes = metrics.filter((m) => m.key.startsWith('uptime_') && m.value !== null).map((m) => m.value!);
  if (uptimes.length) metrics.push(metric('effect_uptime', 'Highest effect uptime', Math.max(...uptimes), '%', 'theoretical', [cycleNote]));

  const cost = qv(a.resourceCost);
  if (cost !== null) {
    metrics.push(metric('resource_cost', 'Resource cost', cost, 'resource', 'theoretical', []));
    const dmgRaw = dmg.length ? sum(dmg, (x) => x.raw) : null;
    const healRaw = heal.length ? sum(heal, (x) => x.raw) : null;
    if (dmgRaw !== null) metrics.push(metric('damage_per_resource', 'Damage per resource point', cost > 0 ? dmgRaw / cost : null, 'hp/res', 'theoretical', [], cost > 0 ? undefined : 'not_applicable', cost > 0 ? undefined : 'No resource cost.'));
    if (healRaw !== null) metrics.push(metric('healing_per_resource', 'Healing per resource point', cost > 0 ? healRaw / cost : null, 'hp/res', 'theoretical', [], cost > 0 ? undefined : 'not_applicable', cost > 0 ? undefined : 'No resource cost.'));
    const s = resolvedStats(ctx.rules, ctx.classStats);
    if (cost > 0 && s.resourceRegen > 0)
      metrics.push(metric('resource_sustain_interval', 'Seconds of regeneration to afford one use', cost / s.resourceRegen, 's', 'theoretical', [`Regeneration ${s.resourceRegen}/s`]));
  }
  const gen = qv(a.resourceGeneration);
  if (gen !== null) metrics.push(metric('resource_generation', 'Resource generated per use', gen, 'resource', 'theoretical', []));
  const maxT = qv(a.maxTargets);
  if (maxT !== null) metrics.push(metric('max_targets', 'Maximum targets', maxT, 'targets', 'theoretical', []));
  const cd = qv(a.cooldown);
  if (cd !== null) metrics.push(metric('cooldown', 'Cooldown', cd, 's', 'theoretical', []));
  const sd = effects.filter((x) => x.type === 'structural_damage');
  if (sd.length) metrics.push(metric('structural_damage', 'Structural damage per use', sum(sd, (x) => x.raw), 'hp', 'theoretical', []));
  const sr = effects.filter((x) => x.type === 'structural_repair');
  if (sr.length) metrics.push(metric('structural_repair', 'Structural repair per use', sum(sr, (x) => x.raw), 'hp', 'theoretical', []));

  return { abilityId: a.id, metrics, effects, unsupported, missing };
}

// ---------------------------------------------------------------------------------------------
// Passive analysis
// ---------------------------------------------------------------------------------------------

export interface RuleAnalysis {
  ruleId: string;
  activationRate: number | null; // per second
  activationsPerEncounter: number | null;
  metrics: Metric[];
  notes: string[];
}

export function analyzePassiveRule(rule: PassiveRule, ctx: BalanceContext, cycleOfTriggerAbility?: number | null): RuleAnalysis {
  const notes: string[] = [];
  const r = rule.restrictions;
  const sc = ctx.scenario;
  const always = rule.trigger.type === 'always';
  // CME-06: primary + alternative triggers, one activation per underlying event.
  const est = combinedTriggerRate(rule.trigger, sc, () => (cycleOfTriggerAbility ? 1 / cycleOfTriggerAbility : null));
  const triggerRate = est.rate;
  if (!always) notes.push(...est.notes);
  const prob = qv(r.probability) ?? (r.probability.status === 'not_applicable' ? 100 : null);
  const icd = qv(r.internalCooldown);
  const rate = always ? null : passiveActivationRate(triggerRate, prob, icd);
  if (!always) notes.push('Activation estimate assumes independent Poisson triggers and a non-extending internal cooldown: rate = r / (1 + r × ICD).');
  const metrics: Metric[] = [];
  const approx = est.approximate ? ['Approximate: alternative triggers may overlap (upper bound).'] : [];
  if (!always) {
    metrics.push(metric('activation_rate', 'Estimated activations per minute', rate === null ? null : rate * 60, 'per_min', 'expected', [...notes, ...approx], undefined, rate === null && est.unknownParts.length ? `Unknown trigger rate: ${est.unknownParts.join(', ')} (known part ${(est.knownPart * 60).toFixed(2)}/min).` : undefined));
    metrics.push(metric('activations_per_encounter', 'Estimated activations per encounter', rate === null ? null : rate * sc.encounterDuration, 'count', 'expected', [`Encounter ${sc.encounterDuration}s`]));
  }
  // CME-11: uptime honours the refresh policy (lockout) - uses the rule duration, else the first timed effect duration.
  const effDur = rule.effects.map((e) => (e.lifetime && e.lifetime !== 'fixed' ? null : q(e, 'duration'))).find((x) => x !== null) ?? null;
  const dur = qv(r.duration) ?? effDur;
  if (!always && dur !== null) {
    const pr = prob === null ? null : prob / 100;
    const up = reactiveUptime(triggerRate === null || pr === null ? null : triggerRate * pr, dur, icd, r.refresh);
    metrics.push(metric('passive_uptime', 'Estimated effect uptime', up.uptime === null ? null : up.uptime * 100, '%', 'expected', [up.note, `Refresh policy: ${r.refresh.replace(/_/g, ' ')}; stacking: ${r.stacking}.`, ...(up.exact ? [] : ['Approximate (upper bound).']), ...approx]));
  }
  for (const e of rule.effects) {
    if (always) continue;
    const def = effectDef(e.type);
    const { raw } = effectRawAmount(e);
    const rc = e.recipients ? recipientCount(e.recipients, sc, ctx.rules.areaTargetCap) : null;
    const n = rc ? rc.count : 1;
    const rcNotes = rc ? [`Recipients per activation: ${n}${rc.uncertain ? ' (uncertain)' : ''}.`, ...rc.notes] : [];
    if (e.type === 'barrier') {
      const pot = barrierPotential(rate, raw === null ? null : raw * n);
      metrics.push(metric(`barrier_potential_${e.id}`, 'Barrier generated per second (potential, not absorbed)', pot, 'hp/s', 'expected', ['Generated = activations × barrier amount × recipients. Absorbed damage, overwrites and waste depend on incoming-damage timing and are NOT estimated.', ...rcNotes]));
      metrics.push(metric(`barrier_absorbed_${e.id}`, 'Barrier actually absorbed', null, 'hp/s', 'expected', [], 'not_applicable', 'Unsupported: requires a damage-timing model (no combat simulation).'));
      continue;
    }
    if (raw === null) continue;
    if (rate === null) {
      metrics.push(metric(`contrib_${e.id}`, `${def?.label ?? e.type} per second (contribution)`, null, 'hp/s', 'expected', rcNotes));
      continue;
    }
    metrics.push(metric(`contrib_${e.id}`, `${def?.label ?? e.type} per second (contribution)`, raw * rate * n, 'hp/s', 'expected', ['Raw amount × activation rate × recipients; before mitigation.', ...rcNotes, ...approx]));
  }
  return { ruleId: rule.id, activationRate: rate, activationsPerEncounter: rate === null ? null : finite(rate * sc.encounterDuration), metrics, notes };
}

export function analyzePassive(p: Passive, ctx: BalanceContext, abilityCycleById?: (id: string) => number | null): RuleAnalysis[] {
  return p.rules.map((rule) => {
    const trigAbility = rule.trigger.abilityIds[0];
    return analyzePassiveRule(rule, ctx, trigAbility && abilityCycleById ? abilityCycleById(trigAbility) : null);
  });
}

// ---------------------------------------------------------------------------------------------
// Survivability and weapons
// ---------------------------------------------------------------------------------------------

export function survivability(ctx: BalanceContext): Metric[] {
  const s = resolvedStats(ctx.rules, ctx.classStats);
  const out: Metric[] = [];
  for (const dt of ['physical', 'magical'] as const) {
    const m = selfMitigation(ctx, dt);
    const ehp = effectiveHealth(s.maxHealth, m);
    out.push(metric(`mitigation_${dt}`, `${dt === 'physical' ? 'Physical' : 'Magical'} mitigation`, m === null ? null : m * 100, '%', 'theoretical', [ctx.rules.damageModel === 'armor_rating' ? `armor / (armor + ${ctx.rules.armorConstant}), cap ${ctx.rules.mitigationCap}%` : 'flat mitigation percent']));
    out.push(metric(`ehp_${dt}`, `Effective health vs ${dt}`, ehp.value, 'hp', 'theoretical', ['EHP = max health / (1 − mitigation)'], ehp.status, ehp.note));
  }
  const avoid = 1 - (1 - pct(s.blockChance)) * (1 - pct(s.parryChance)) * (1 - pct(s.dodgeChance));
  out.push(metric('avoidance', 'Combined avoidance chance', avoid * 100, '%', 'theoretical', ['Block, parry and dodge treated as independent rolls.']));
  const m = selfMitigation(ctx, 'physical');
  const inc = ctx.scenario.incomingDamagePerSecond;
  const fullyAvoided = avoid >= 1 || (m !== null && m >= 1);
  const ttk = m === null || inc <= 0 || fullyAvoided ? null : s.maxHealth / (inc * (1 - m) * (1 - avoid));
  out.push(metric('time_to_defeat', 'Time to defeat under scenario pressure (no healing)', ttk, 's', 'expected', [`Incoming ${inc} hp/s (physical) in "${ctx.scenario.name}"`, 'Avoidance applied as (1 − avoidance) to all incoming damage'], inc <= 0 ? 'not_applicable' : fullyAvoided ? 'invalid' : undefined, inc <= 0 ? 'No incoming damage in this scenario.' : fullyAvoided ? '100% avoidance or mitigation: time to defeat is unbounded.' : undefined));
  return out;
}

export function analyzeWeapon(w: WeaponSet, ctx: BalanceContext): Metric[] {
  const sc = ctx.scenario;
  const dmg = qv(w.baseDamage);
  const iv = qv(w.attackInterval);
  const s = resolvedStats(ctx.rules, ctx.classStats);
  const theo = dmg !== null && iv !== null && iv > 0 ? dmg / iv : null;
  const range = qv(w.attackRange);
  const melee = range !== null && range <= 8;
  const exp = theo === null ? null : theo * (1 - pct(sc.targetMitigation)) * pct(sc.hitProbability) * critMultiplier(sc.critProbability, s.critDamage) * (melee ? pct(sc.meleeUptime) : 1);
  return [
    metric('auto_attack_dps', 'Auto-attack damage per second (theoretical)', theo, 'hp/s', 'theoretical', ['Base damage / attack interval'], iv !== null && iv <= 0 ? 'invalid' : undefined, iv !== null && iv <= 0 ? 'Attack interval must be > 0.' : undefined),
    metric('auto_attack_dps_expected', 'Auto-attack damage per second (expected)', exp, 'hp/s', 'expected', [`Scenario "${sc.name}"`, `Mitigation ${sc.targetMitigation}%`, `Hit ${sc.hitProbability}%`, melee ? `Melee uptime ${sc.meleeUptime}% (range ≤ 8 studs treated as melee)` : 'Ranged: full uptime assumed']),
  ];
}

/** Map an analysis to balance-target metric values. */
export function metricValue(analysis: AbilityAnalysis, key: string): number | null {
  return analysis.metrics.find((m) => m.key === key)?.value ?? null;
}
