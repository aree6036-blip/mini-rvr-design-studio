/**
 * Structured combat mechanics registry and pure math (CME-01..13, schema 2).
 *
 * This is the single place that knows what each trigger, condition, attribute, modifier
 * property, lifetime, recipient type, barrier policy and follow-up rule MEANS. Editors,
 * descriptions, validation, the Player Preview and the Balance Lab read from here, so a new
 * mechanic is added once and is available to every class, weapon, ability and passive.
 *
 * Nothing in this module is a combat simulation. Every numeric function is an analytical
 * formula under stated assumptions; unknown inputs return null (never 0) and callers must
 * show "unknown"/"unsupported" rather than a number.
 */
import type {
  Ability,
  AbilityCategory,
  ConditionType,
  Effect,
  FollowUpSpec,
  Id,
  LifetimeMode,
  ModifierOperation,
  ModifierProperty,
  PassiveCondition,
  PassiveRule,
  PassiveTrigger,
  Quantity,
  RecipientSpec,
  RefreshPolicy,
  ScenarioProfile,
  StackingBehavior,
  TriggerAlternative,
  TriggerFilters,
  TriggerType,
  Unit,
  WeaponFilter,
  WeaponSet,
} from './types';
import { newId } from './ids';
import { naQ, qv, unknownQ } from './quantity';

// =============================================================================================
// Triggers (CME-04, CME-06)
// =============================================================================================

export type TriggerDirection = 'dealt' | 'received' | 'self' | 'none' | 'unspecified';

export interface TriggerDef {
  type: TriggerType;
  label: string;
  /** dealt = the owner causes the event; received = the event happens to the owner. */
  direction: TriggerDirection;
  actor: string;
  recipient: string;
  /**
   * Underlying event family. Alternatives in the same family describe DIFFERENT outcomes of
   * one incoming attack (block/parry/dodge/disrupt), so one attack can match at most one.
   */
  family: string;
  /** Scenario rate (events per second) when the scenario profile documents it. */
  scenarioRate?: (sc: ScenarioProfile) => number;
  /** Supports event qualifiers (delivery, damage type, source ability/weapon). */
  hitEvent: boolean;
  legacy?: string;
}

const T = (type: TriggerType, label: string, direction: TriggerDirection, actor: string, recipient: string, family: string, hitEvent = false, extra: Partial<TriggerDef> = {}): TriggerDef => ({
  type,
  label,
  direction,
  actor,
  recipient,
  family,
  hitEvent,
  ...extra,
});

export const TRIGGER_DEFS: readonly TriggerDef[] = [
  T('always', 'Always active (permanent)', 'none', '—', '—', 'always'),
  T('successful_attack', 'Successful attack', 'dealt', 'owner', 'enemy', 'outgoing_hit', true),
  T('critical_hit', 'Critical hit (legacy, direction unspecified)', 'unspecified', 'unspecified', 'unspecified', 'critical', true, {
    legacy: 'Legacy trigger: it does not say whether the owner deals or receives the critical hit. Choose "Deal a critical hit" or "Receive a critical hit".',
  }),
  T('critical_hit_dealt', 'Deal a critical hit', 'dealt', 'owner', 'enemy', 'outgoing_hit', true),
  T('critical_hit_received', 'Receive a critical hit', 'received', 'enemy', 'owner', 'incoming_hit', true),
  T('noncritical_hit_dealt', 'Deal a non-critical hit', 'dealt', 'owner', 'enemy', 'outgoing_hit', true),
  T('noncritical_hit_received', 'Receive a non-critical hit', 'received', 'enemy', 'owner', 'incoming_hit', true),
  T('critical_heal_dealt', 'Deal a critical heal', 'dealt', 'owner', 'ally or self', 'outgoing_heal', true),
  T('critical_heal_received', 'Receive a critical heal', 'received', 'ally or self', 'owner', 'incoming_heal', true),
  T('successful_block', 'Block an incoming attack', 'received', 'enemy', 'owner', 'incoming_attack_avoided', true, { scenarioRate: (sc) => sc.blockFrequency / 60 }),
  T('successful_parry', 'Parry an incoming attack', 'received', 'enemy', 'owner', 'incoming_attack_avoided', true),
  T('successful_dodge', 'Dodge an incoming attack', 'received', 'enemy', 'owner', 'incoming_attack_avoided', true, { scenarioRate: (sc) => sc.dodgeFrequency / 60 }),
  T('successful_disrupt', 'Disrupt an incoming spell', 'received', 'enemy', 'owner', 'incoming_attack_avoided', true),
  T('receive_damage', 'Receive damage', 'received', 'enemy', 'owner', 'incoming_hit', true),
  T('deal_damage', 'Deal damage', 'dealt', 'owner', 'enemy', 'outgoing_hit', true),
  T('heal_ally', 'Heal an ally', 'dealt', 'owner', 'ally', 'outgoing_heal'),
  T('receive_healing', 'Receive healing', 'received', 'ally or self', 'owner', 'incoming_heal'),
  T('interrupt_enemy', 'Interrupt an enemy', 'dealt', 'owner', 'enemy', 'interrupt', false, { scenarioRate: (sc) => sc.interruptFrequency / 60 }),
  T('apply_cc', 'Apply crowd control', 'dealt', 'owner', 'enemy', 'cc'),
  T('use_ability', 'Use a specific ability', 'self', 'owner', '—', 'ability_use'),
  T('use_ability_category', 'Use an ability category', 'self', 'owner', '—', 'ability_use'),
  T('enter_combat', 'Enter combat', 'self', 'owner', '—', 'combat_state'),
  T('leave_combat', 'Leave combat', 'self', 'owner', '—', 'combat_state'),
  T('defeat_enemy', 'Defeat an enemy', 'dealt', 'owner', 'enemy', 'defeat'),
  T('health_threshold', 'Health threshold', 'self', 'owner', '—', 'threshold'),
  T('resource_threshold', 'Resource threshold', 'self', 'owner', '—', 'threshold'),
  T('equip_weapon', 'Equip / swap to weapon', 'self', 'owner', '—', 'weapon'),
  T('custom', 'Custom trigger', 'unspecified', 'unspecified', 'unspecified', 'custom'),
];

export const TRIGGER_DEF: ReadonlyMap<TriggerType, TriggerDef> = new Map(TRIGGER_DEFS.map((d) => [d.type, d]));
export const TRIGGER_LABELS = Object.fromEntries(TRIGGER_DEFS.map((d) => [d.type, d.label])) as Record<TriggerType, string>;

export function triggerDef(t: TriggerType): TriggerDef {
  return TRIGGER_DEF.get(t) ?? TRIGGER_DEF.get('custom')!;
}

export function defaultTriggerFilters(): TriggerFilters {
  return { delivery: 'any', damageType: 'any', sourceAbilityIds: [], sourceCategory: null, sourceWeapon: null };
}

export function newTriggerAlternative(type: TriggerType = 'successful_parry'): TriggerAlternative {
  return { id: newId('alt'), type, abilityIds: [], abilityCategory: null, text: '', estimatedRate: unknownQ('per_s'), conditions: [] };
}

/** Primary trigger + alternatives as one list (the rule fires on ANY of them). */
export function allTriggers(t: PassiveTrigger): { id: string; type: TriggerType; estimatedRate: Quantity; filters?: TriggerFilters; conditions: PassiveCondition[]; abilityIds: Id[] }[] {
  return [
    { id: 'primary', type: t.type, estimatedRate: t.estimatedRate, filters: t.filters, conditions: [], abilityIds: t.abilityIds },
    ...(t.alternatives ?? []).map((a) => ({ id: a.id, type: a.type, estimatedRate: a.estimatedRate, filters: a.filters, conditions: a.conditions, abilityIds: a.abilityIds })),
  ];
}

export interface TriggerRateEstimate {
  /** Combined eligible event rate (per second), or null when any part is unknown. */
  rate: number | null;
  /** Sum of the parts that are known (reported when `rate` is unknown). */
  knownPart: number;
  unknownParts: string[];
  approximate: boolean;
  notes: string[];
}

/**
 * CME-06: rate of eligible events for a rule with alternative triggers. One underlying event
 * activates the rule at most once (de-duplicated). Alternatives in the same "incoming attack
 * avoided" family are mutually exclusive outcomes, so their rates add exactly (disjoint).
 * Otherwise the designer's overlap setting decides: disjoint → sum; overlapping/unknown → the
 * sum is an UPPER BOUND and the estimate is marked approximate.
 */
export function combinedTriggerRate(t: PassiveTrigger, sc: ScenarioProfile, abilityRate?: (abilityId: Id) => number | null): TriggerRateEstimate {
  const parts = allTriggers(t);
  const notes: string[] = [];
  const unknownParts: string[] = [];
  let known = 0;
  let allKnown = true;
  for (const p of parts) {
    let r = qv(p.estimatedRate);
    const def = triggerDef(p.type);
    if (r === null && def.scenarioRate) {
      r = def.scenarioRate(sc);
      notes.push(`${def.label}: ${r.toFixed(3)}/s from scenario "${sc.name}".`);
    }
    if (r === null && p.type === 'use_ability' && abilityRate && p.abilityIds[0]) {
      r = abilityRate(p.abilityIds[0]);
      if (r !== null) notes.push(`${def.label}: ${r.toFixed(3)}/s from the ability cycle.`);
    }
    if (r === null) {
      allKnown = false;
      unknownParts.push(def.label);
    } else known += r;
  }
  const families = new Set(parts.map((p) => triggerDef(p.type).family));
  let approximate = false;
  if (parts.length > 1) {
    const exclusive = families.size === 1 && families.has('incoming_attack_avoided');
    const overlap = t.alternativesOverlap ?? 'unknown';
    if (exclusive) notes.push('Alternatives are mutually exclusive outcomes of one incoming attack (block / parry / dodge / disrupt): rates add, each attack counts once.');
    else if (overlap === 'disjoint') notes.push('Alternatives declared disjoint: rates add.');
    else {
      approximate = true;
      notes.push(`Alternative overlap is ${overlap}: the summed rate is an upper bound (an event matching several alternatives activates the rule once).`);
    }
  }
  if (!allKnown) notes.push(`Unknown rate for: ${unknownParts.join(', ')}. Known part: ${known.toFixed(3)}/s.`);
  return { rate: allKnown ? known : null, knownPart: known, unknownParts, approximate, notes };
}

// =============================================================================================
// Conditions and weapon filters (CME-02)
// =============================================================================================

export const CONDITION_LABELS: Record<ConditionType, string> = {
  health_threshold: 'Health threshold',
  resource_threshold: 'Resource threshold',
  weapon_equipped: 'Weapon equipped (legacy, ambiguous)',
  weapon_wielded: 'Weapon currently wielded (active set)',
  weapon_in_loadout: 'Weapon present in loadout (either set)',
  ability_equipped: 'Ability equipped',
  ability_used: 'Ability recently used',
  buff_present: 'Buff present',
  debuff_present: 'Debuff present',
  ally_nearby: 'Allies nearby',
  enemy_nearby: 'Enemies nearby',
  target_type: 'Target type',
  combat_state: 'Combat state',
  positional: 'Positional',
  mastery_requirement: 'Mastery requirement',
  custom: 'Custom',
};

export function emptyWeaponFilter(partial: Partial<WeaponFilter> = {}): WeaponFilter {
  return { weaponSetIds: [], categories: [], tags: [], hands: [], mainHandTypes: [], offHandTypes: [], damageTypes: [], range: 'any', mode: 'include', ...partial };
}

export function weaponFilterIsEmpty(f: WeaponFilter): boolean {
  return !f.weaponSetIds.length && !f.categories.length && !f.tags.length && !f.hands.length && !f.mainHandTypes.length && !f.offHandTypes.length && !f.damageTypes.length && f.range === 'any';
}

const lc = (s: string | undefined) => (s ?? '').trim().toLowerCase();
const MELEE_MAX_RANGE = 8; // studs; same convention as the Balance Lab's weapon analysis

/** Whether one weapon set matches a filter (before `mode`). Unknown attack range never matches melee/ranged. */
export function weaponMatchesCriteria(f: WeaponFilter, w: WeaponSet): boolean {
  if (f.weaponSetIds.length && !f.weaponSetIds.includes(w.id)) return false;
  if (f.categories.length && !f.categories.some((c) => lc(c) === lc(w.weaponCategory))) return false;
  const tags = new Set((w.weaponTags ?? []).map(lc));
  if (f.tags.length && !f.tags.every((t) => tags.has(lc(t)))) return false;
  if (f.hands.length && !f.hands.includes(w.hands)) return false;
  if (f.mainHandTypes.length && !f.mainHandTypes.some((t) => lc(t) === lc(w.mainHandType))) return false;
  if (f.offHandTypes.length && !f.offHandTypes.some((t) => lc(t) === lc(w.offHandType))) return false;
  if (f.damageTypes.length && !f.damageTypes.includes(w.damageType as 'physical')) return false;
  if (f.range !== 'any') {
    const r = qv(w.attackRange);
    if (r === null) return false;
    if (f.range === 'melee' ? r > MELEE_MAX_RANGE : r <= MELEE_MAX_RANGE) return false;
  }
  return true;
}

export function weaponMatches(f: WeaponFilter, w: WeaponSet | null): boolean {
  const m = w ? weaponMatchesCriteria(f, w) : false;
  return f.mode === 'exclude' ? !m : m;
}

export function describeWeaponFilter(f: WeaponFilter, weaponName: (id: Id) => string = (x) => x): string {
  const parts: string[] = [];
  if (f.weaponSetIds.length) parts.push(f.weaponSetIds.map(weaponName).join(' or '));
  if (f.categories.length) parts.push(`category ${f.categories.join(' or ')}`);
  if (f.tags.length) parts.push(f.tags.map((t) => t.replace(/_/g, ' ')).join(' + '));
  if (f.hands.length) parts.push(f.hands.map((h) => h.replace(/_/g, ' ')).join(' or '));
  if (f.mainHandTypes.length) parts.push(`main hand ${f.mainHandTypes.join(' or ')}`);
  if (f.offHandTypes.length) parts.push(`off hand ${f.offHandTypes.join(' or ')}`);
  if (f.damageTypes.length) parts.push(`${f.damageTypes.join(' or ')} weapon`);
  if (f.range !== 'any') parts.push(f.range);
  const body = parts.length ? parts.join(', ') : 'any weapon';
  return f.mode === 'exclude' ? `not (${body})` : body;
}

/** Current state the Player Preview / Balance Lab evaluates conditions against. */
export interface ConditionContext {
  /** Currently wielded (active) weapon set. `undefined` = not known in this context. */
  activeWeapon?: WeaponSet | null;
  /** Weapon sets present in the loadout (both equipped sets). */
  loadoutWeapons?: WeaponSet[];
  /** Ability ids equipped in the evaluated loadout. */
  equippedAbilityIds?: Set<Id>;
}

export type Tri = 'true' | 'false' | 'unknown';

export interface ConditionEval {
  value: Tri;
  reason: string;
}

/**
 * Evaluate one condition. Only structurally checkable conditions are evaluated (weapon,
 * ability equipped); everything else (health, buffs, positional, custom, legacy
 * weapon_equipped) is 'unknown' = conditional, exactly as before schema 2.
 */
export function evaluateCondition(c: PassiveCondition, ctx: ConditionContext, weaponName: (id: Id) => string = (x) => x): ConditionEval {
  const neg = (v: Tri): Tri => (!c.negate || v === 'unknown' ? v : v === 'true' ? 'false' : 'true');
  if (c.type === 'weapon_wielded' || c.type === 'weapon_in_loadout') {
    const f = c.weaponFilter ?? (c.refId ? emptyWeaponFilter({ weaponSetIds: [c.refId] }) : null);
    if (!f) return { value: 'unknown', reason: 'Weapon condition has no criteria.' };
    const desc = describeWeaponFilter(f, weaponName);
    if (c.type === 'weapon_wielded') {
      if (ctx.activeWeapon === undefined) return { value: 'unknown', reason: `Requires wielding ${desc}; no active weapon in this context.` };
      const v: Tri = weaponMatches(f, ctx.activeWeapon) ? 'true' : 'false';
      const r = neg(v);
      return { value: r, reason: `${r === 'true' ? 'Active' : 'Inactive'}: requires ${c.negate ? 'NOT ' : ''}wielding ${desc}; wielding ${ctx.activeWeapon ? ctx.activeWeapon.name : 'no weapon'}.` };
    }
    if (!ctx.loadoutWeapons) return { value: 'unknown', reason: `Requires ${desc} in the loadout; loadout weapons unknown.` };
    const any = f.mode === 'exclude' ? ctx.loadoutWeapons.every((w) => weaponMatches(f, w)) : ctx.loadoutWeapons.some((w) => weaponMatches(f, w));
    const r = neg(any ? 'true' : 'false');
    return { value: r, reason: `${r === 'true' ? 'Active' : 'Inactive'}: requires ${c.negate ? 'NOT ' : ''}${desc} in the loadout.` };
  }
  if (c.type === 'ability_equipped' && c.refId && ctx.equippedAbilityIds) {
    const r = neg(ctx.equippedAbilityIds.has(c.refId) ? 'true' : 'false');
    return { value: r, reason: r === 'true' ? 'Required ability is equipped.' : 'Required ability is not equipped.' };
  }
  if (c.type === 'weapon_equipped') return { value: 'unknown', reason: 'Legacy "weapon equipped" condition: wielded vs loadout not specified; treated as conditional.' };
  return { value: 'unknown', reason: `${CONDITION_LABELS[c.type]} depends on combat state; treated as conditional.` };
}

export function combineTri(values: Tri[], logic: 'all' | 'any'): Tri {
  if (!values.length) return 'true';
  if (logic === 'all') return values.includes('false') ? 'false' : values.includes('unknown') ? 'unknown' : 'true';
  return values.includes('true') ? 'true' : values.includes('unknown') ? 'unknown' : 'false';
}

export function evaluateConditions(conds: PassiveCondition[] | undefined, logic: 'all' | 'any' | undefined, ctx: ConditionContext, weaponName?: (id: Id) => string): { value: Tri; reasons: string[] } {
  const evals = (conds ?? []).map((c) => evaluateCondition(c, ctx, weaponName));
  return { value: combineTri(evals.map((e) => e.value), logic ?? 'all'), reasons: evals.map((e) => e.reason) };
}

/**
 * State of a passive rule in a context:
 *  - 'active'      always-trigger and all conditions true (structurally verified);
 *  - 'inactive'    a condition is false (e.g. the great weapon is not wielded);
 *  - 'conditional' depends on a combat event or an unverifiable condition.
 */
export function ruleState(rule: PassiveRule, ctx: ConditionContext, weaponName?: (id: Id) => string): { state: 'active' | 'inactive' | 'conditional'; reasons: string[] } {
  const c = evaluateConditions(rule.conditions, rule.conditionLogic, ctx, weaponName);
  if (c.value === 'false') return { state: 'inactive', reasons: c.reasons };
  if (rule.trigger.type !== 'always') return { state: 'conditional', reasons: [`Triggered by: ${triggerDef(rule.trigger.type).label}`, ...c.reasons] };
  return { state: c.value === 'true' ? 'active' : 'conditional', reasons: c.reasons };
}

// =============================================================================================
// Lifetimes (CME-12)
// =============================================================================================

export const PERMANENT_LIFETIMES = new Set<LifetimeMode>(['while_enabled', 'while_condition', 'while_weapon_wielded', 'until_cancelled']);

/** Durations at or above this are treated as a "magic permanent" sentinel and flagged. */
export const SENTINEL_DURATION_S = 3600;

export function lifetimeNeedsDuration(l: LifetimeMode | undefined): boolean {
  return l === 'fixed';
}

export function effectDurationQ(e: Effect): Quantity | null {
  const v = e.params.duration;
  return v && typeof v === 'object' ? (v as Quantity) : null;
}

/** Human label for the effective lifetime, including the legacy (no lifetime) case. */
export function lifetimeSummary(e: Effect): string {
  const l = e.lifetime;
  const d = effectDurationQ(e);
  if (!l) {
    if (!d) return 'instant / not timed';
    if (d.status === 'set') return `${d.value} s (legacy duration)`;
    return d.status === 'unknown' ? 'duration unknown (legacy; lifetime not specified)' : 'no duration (legacy)';
  }
  if (l === 'fixed') return d && d.status === 'set' ? `${d.value} s` : 'fixed duration (unknown)';
  return {
    instant: 'instant',
    while_enabled: 'permanent while enabled',
    while_condition: 'while conditions hold',
    while_weapon_wielded: 'while the eligible weapon is wielded',
    until_consumed: 'until consumed',
    until_cancelled: 'until cancelled',
    while_channeling: 'while channeling',
    unknown: 'lifetime unknown',
    fixed: '',
  }[l];
}

// =============================================================================================
// Attributes (CME-01, CME-05, CME-07)
// =============================================================================================

export type AttributeOp = 'add' | 'percent' | 'percentage_points' | 'multiply' | 'set';
export const ATTRIBUTE_OPS: readonly AttributeOp[] = ['add', 'percent', 'percentage_points', 'multiply', 'set'];
export const ATTRIBUTE_OP_LABELS: Record<AttributeOp, string> = {
  add: 'Add / subtract (flat)',
  percent: 'Relative % change',
  percentage_points: 'Percentage points',
  multiply: 'Multiply by',
  set: 'Replace with',
};

export interface AttributeDef {
  key: string;
  label: string;
  unit: Unit;
  /** True when the attribute itself is a percentage (chances, bonuses): flat ops are percentage points. */
  isPercent: boolean;
  /** Key in resolvedStats()/combat rules this attribute maps to, when the rules define it. */
  statKey?: 'maxHealth' | 'armor' | 'resistance' | 'critChance' | 'critDamage' | 'blockChance' | 'parryChance' | 'dodgeChance' | 'movementSpeed' | 'resourceCapacity' | 'resourceRegen';
  /** Analytical support in the Balance Lab. */
  analysis: 'numeric' | 'unsupported';
  unsupportedReason?: string;
  bounds: { min: number; max: number | null };
  /** Polarity: higher is better for the owner. */
  higherIsBetter: boolean;
  dimension: 'survivability' | 'offense' | 'healing' | 'mobility' | 'group_support';
}

const A = (key: string, label: string, unit: Unit, isPercent: boolean, extra: Partial<AttributeDef>): AttributeDef => ({
  key,
  label,
  unit,
  isPercent,
  analysis: 'numeric',
  bounds: { min: 0, max: isPercent ? 100 : null },
  higherIsBetter: true,
  dimension: 'survivability',
  ...extra,
});
const NO_RULE = 'The combat rules define no conversion for this attribute, so its effect cannot be quantified.';

export const ATTRIBUTE_DEFS: readonly AttributeDef[] = [
  A('max_health', 'Maximum health', 'hp', false, { statKey: 'maxHealth' }),
  A('armor', 'Armor rating', 'armor', false, { statKey: 'armor' }),
  A('resistance', 'Resistance rating (magical)', 'armor', false, { statKey: 'resistance' }),
  A('strength', 'Strength', 'none', false, { analysis: 'unsupported', unsupportedReason: NO_RULE, dimension: 'offense' }),
  A('toughness', 'Toughness', 'none', false, { analysis: 'unsupported', unsupportedReason: NO_RULE }),
  A('willpower', 'Willpower', 'none', false, { analysis: 'unsupported', unsupportedReason: NO_RULE, dimension: 'healing' }),
  A('damage_dealt', 'Outgoing damage', '%', false, { bounds: { min: 0, max: null }, dimension: 'offense' }),
  A('healing_dealt', 'Outgoing healing', '%', false, { bounds: { min: 0, max: null }, dimension: 'healing' }),
  A('damage_taken', 'Incoming damage taken (direct mitigation)', '%', false, { bounds: { min: 0, max: null }, higherIsBetter: false }),
  A('healing_received', 'Incoming healing received', '%', false, { bounds: { min: 0, max: null } }),
  A('movement_speed', 'Movement speed', 'studs_per_s', false, { statKey: 'movementSpeed', dimension: 'mobility' }),
  A('crit_chance_dealt', 'Critical-hit chance (outgoing)', '%', true, { statKey: 'critChance', dimension: 'offense' }),
  A('crit_damage_dealt', 'Critical bonus damage (outgoing)', '%', true, { statKey: 'critDamage', bounds: { min: 0, max: null }, dimension: 'offense' }),
  A('crit_chance_received', 'Chance to be critically hit (incoming)', '%', true, { higherIsBetter: false }),
  A('crit_bonus_damage_received', 'Critical bonus damage received (bonus portion)', '%', true, { bounds: { min: 0, max: null }, higherIsBetter: false }),
  A('crit_damage_received_total', 'Total critical damage received', '%', false, { bounds: { min: 0, max: null }, higherIsBetter: false }),
  A('block_chance', 'Block chance', '%', true, { statKey: 'blockChance' }),
  A('parry_chance', 'Parry chance', '%', true, { statKey: 'parryChance' }),
  A('dodge_chance', 'Dodge chance', '%', true, { statKey: 'dodgeChance' }),
  A('disrupt_chance', 'Disrupt chance', '%', true, { analysis: 'unsupported', unsupportedReason: 'The combat rules have no base disrupt chance.' }),
  A('resource_capacity', 'Resource capacity', 'resource', false, { statKey: 'resourceCapacity', dimension: 'group_support' }),
  A('resource_regen', 'Resource regeneration', 'resource', false, { statKey: 'resourceRegen', dimension: 'group_support' }),
];

export const ATTRIBUTE_DEF: ReadonlyMap<string, AttributeDef> = new Map(ATTRIBUTE_DEFS.map((d) => [d.key, d]));
export const ATTRIBUTE_KEYS = ATTRIBUTE_DEFS.map((d) => d.key);

/** Operations that make sense for an attribute. Percent attributes use percentage points, not flat add. */
export function attributeOps(def: AttributeDef): AttributeOp[] {
  return def.isPercent ? ['percentage_points', 'percent', 'multiply', 'set'] : ['add', 'percent', 'multiply', 'set'];
}

/** Unit of the value field for (attribute, op). */
export function attributeValueUnit(def: AttributeDef | undefined, op: AttributeOp): Unit {
  if (op === 'percent') return '%';
  if (op === 'percentage_points') return 'pp';
  if (op === 'multiply') return 'x';
  return def?.unit ?? 'none';
}

export interface AttributeChange {
  op: AttributeOp;
  value: number;
  source: string;
}

/**
 * Apply attribute changes in a documented order:
 *   v = (last set, else base) + Σadd + Σpercentage_points ;  v ×= (1 + Σpercent/100) ; v ×= Πmultiply ;
 *   then clamp to the attribute bounds (clamping is reported).
 * Relative percent of a percentage: 10% − 5% relative = 9.5%. Percentage points: 10% − 5 pp = 5%.
 */
export function applyAttributeChanges(base: number | null, changes: AttributeChange[], def?: AttributeDef): { value: number | null; clamped: boolean; steps: string[] } {
  const steps: string[] = [];
  const sets = changes.filter((c) => c.op === 'set');
  let v = sets.length ? sets[sets.length - 1]!.value : base;
  if (v === null) return { value: null, clamped: false, steps: ['Base value unknown.'] };
  if (sets.length) steps.push(`set to ${v}`);
  const add = changes.filter((c) => c.op === 'add' || c.op === 'percentage_points').reduce((s, c) => s + c.value, 0);
  if (add) {
    v += add;
    steps.push(`${add >= 0 ? '+' : ''}${add}${def?.isPercent ? ' pp' : ''}`);
  }
  const pctSum = changes.filter((c) => c.op === 'percent').reduce((s, c) => s + c.value, 0);
  if (pctSum) {
    v *= 1 + pctSum / 100;
    steps.push(`× (1 ${pctSum >= 0 ? '+' : '−'} ${Math.abs(pctSum)}%)`);
  }
  for (const c of changes.filter((c) => c.op === 'multiply')) {
    v *= c.value;
    steps.push(`× ${c.value}`);
  }
  let clamped = false;
  const min = def?.bounds.min ?? -Infinity;
  const max = def?.bounds.max ?? Infinity;
  if (v < min) {
    v = min;
    clamped = true;
  }
  if (v > max) {
    v = max;
    clamped = true;
  }
  if (clamped) steps.push(`clamped to ${v}`);
  return { value: Number.isFinite(v) ? v : null, clamped, steps };
}

/** Read an attribute_modifier effect's structured fields. */
export function readAttributeEffect(e: Effect): { attribute: string; op: AttributeOp; value: number | null; def?: AttributeDef } | null {
  if (e.type !== 'attribute_modifier') return null;
  const attribute = typeof e.params.attribute === 'string' ? e.params.attribute : '';
  const op = (typeof e.params.operation === 'string' ? e.params.operation : 'percent') as AttributeOp;
  const val = e.params.value && typeof e.params.value === 'object' ? qv(e.params.value as Quantity) : null;
  return { attribute, op, value: val, def: ATTRIBUTE_DEF.get(attribute) };
}

// =============================================================================================
// Critical hits (CME-05, CME-07)
// =============================================================================================

/**
 * Damage of one incoming critical hit of normal damage N with crit bonus B% (rules.critDamage):
 *   crit = N × (1 + B'/100) × T, where B' = bonus after "bonus portion" modifiers and T = total
 *   crit damage modifier factor.  Example: N 100, B 50%: −15% bonus portion → 142.5;
 *   −15% total → 127.5. Ordinary (non-critical) hits are unaffected.
 */
export function incomingCritDamage(normal: number, critBonusPercent: number, bonusChanges: AttributeChange[], totalChanges: AttributeChange[]): number | null {
  const bonus = applyAttributeChanges(critBonusPercent, bonusChanges, ATTRIBUTE_DEF.get('crit_bonus_damage_received')).value;
  const total = applyAttributeChanges(100, totalChanges, ATTRIBUTE_DEF.get('crit_damage_received_total')).value;
  if (bonus === null || total === null) return null;
  return normal * (1 + bonus / 100) * (total / 100);
}

/** Expected incoming damage multiplier from crits: (1 − p) + p × critFactor. */
export function expectedIncomingCritMultiplier(critChancePercent: number | null, critFactor: number | null): number | null {
  if (critChancePercent === null || critFactor === null) return null;
  const p = Math.max(0, Math.min(1, critChancePercent / 100));
  return 1 - p + p * critFactor;
}

// =============================================================================================
// Crowd-control duration modifiers (CME-13)
// =============================================================================================

export const CC_CATEGORIES = ['slow', 'root', 'stun', 'knockdown', 'knockback', 'silence', 'disarm', 'fear', 'stagger', 'interrupt'] as const;
export type CcCategory = (typeof CC_CATEGORIES)[number];
export const CC_GROUPS = ['all_movement_impairing', 'all_hard_cc', 'all'] as const;
export const CC_SELECTORS = [...CC_CATEGORIES, ...CC_GROUPS] as const;
export type CcSelector = (typeof CC_SELECTORS)[number];
export const CC_SELECTOR_LABELS: Record<CcSelector, string> = {
  slow: 'Slow / snare',
  root: 'Root',
  stun: 'Stun',
  knockdown: 'Knockdown',
  knockback: 'Knockback',
  silence: 'Silence',
  disarm: 'Disarm',
  fear: 'Fear',
  stagger: 'Stagger',
  interrupt: 'Interrupt lockout',
  all_movement_impairing: 'All movement-impairing (slow, root)',
  all_hard_cc: 'All hard CC (stun, knockdown, knockback, fear, stagger)',
  all: 'All crowd control',
};
const HARD: CcCategory[] = ['stun', 'knockdown', 'knockback', 'fear', 'stagger'];

export function ccSelectorCovers(sel: string, cat: CcCategory): boolean {
  if (sel === cat) return true;
  if (sel === 'all') return true;
  if (sel === 'all_movement_impairing') return cat === 'slow' || cat === 'root';
  if (sel === 'all_hard_cc') return HARD.includes(cat);
  return false;
}

export interface CcDurationChange {
  selector: string;
  op: 'percent' | 'add';
  value: number;
  minDuration: number | null;
  source: string;
}

/**
 * Modified duration of an incoming CC of category `cat` and base duration `base` (seconds):
 *   d = base × (1 + Σpercent/100) + Σadd, floored at the largest minimum duration and at 0.
 * Applied before diminishing returns / immunity (separate rules). Magnitude is unaffected.
 * Example: 5 s snare with −50% → 2.5 s.
 */
export function modifiedCcDuration(base: number | null, cat: CcCategory, changes: CcDurationChange[]): { value: number | null; applied: CcDurationChange[] } {
  const applied = changes.filter((c) => ccSelectorCovers(c.selector, cat));
  if (base === null) return { value: null, applied };
  const pctSum = applied.filter((c) => c.op === 'percent').reduce((s, c) => s + c.value, 0);
  const add = applied.filter((c) => c.op === 'add').reduce((s, c) => s + c.value, 0);
  let d = base * (1 + pctSum / 100) + add;
  const mins = applied.map((c) => c.minDuration).filter((m): m is number => m !== null);
  if (mins.length) d = Math.max(d, Math.max(...mins));
  return { value: Math.max(0, d), applied };
}

export function readCcDurationEffect(e: Effect): CcDurationChange | null {
  if (e.type !== 'cc_duration_modifier') return null;
  const value = e.params.value && typeof e.params.value === 'object' ? qv(e.params.value as Quantity) : null;
  if (value === null) return null;
  const min = e.params.minDuration && typeof e.params.minDuration === 'object' ? qv(e.params.minDuration as Quantity) : null;
  return {
    selector: typeof e.params.ccCategory === 'string' ? e.params.ccCategory : 'all',
    op: e.params.operation === 'add' ? 'add' : 'percent',
    value,
    minDuration: min,
    source: e.id,
  };
}

// =============================================================================================
// Proc lifetimes and stacking (CME-11)
// =============================================================================================

export interface ProcPolicy {
  duration: number;
  icd: number;
  refresh: RefreshPolicy;
  stacking: StackingBehavior;
  maxStacks: number | null;
}

export interface ProcEventResult {
  t: number;
  accepted: boolean;
  reason: string;
  /** Expiry of the effect (latest instance) after this event, or null if inactive. */
  expiresAt: number | null;
  stacks: number;
}

/**
 * Deterministic rule explainer (not a simulation): processes trigger times in order under a
 * stacking + refresh policy and reports, per event, whether it was accepted and the resulting
 * expiry. Used by the passive editor's timing check and by tests.
 */
export function procTimeline(times: number[], p: ProcPolicy): ProcEventResult[] {
  const out: ProcEventResult[] = [];
  let instances: { start: number; end: number }[] = [];
  let lastProc = -Infinity;
  let lastExpiry = -Infinity;
  for (const t of [...times].sort((a, b) => a - b)) {
    instances = instances.filter((i) => i.end > t);
    if (!instances.length && lastExpiry < t && lastExpiry > -Infinity) lastExpiry = Math.max(lastExpiry, -Infinity);
    const active = instances.length > 0;
    const curEnd = active ? Math.max(...instances.map((i) => i.end)) : null;
    const icdFrom = p.refresh === 'after_expiry' ? lastExpiry : lastProc;
    if (t < icdFrom + p.icd - 1e-9) {
      out.push({ t, accepted: false, reason: `Internal cooldown (${p.icd} s${p.refresh === 'after_expiry' ? ' from expiry' : ''}) not elapsed.`, expiresAt: curEnd, stacks: instances.length });
      continue;
    }
    if (active && (p.refresh === 'ignore_while_active' || p.refresh === 'after_expiry')) {
      out.push({ t, accepted: false, reason: 'Ignored while the effect is active.', expiresAt: curEnd, stacks: instances.length });
      continue;
    }
    lastProc = t;
    const stackable = p.stacking === 'intensity' || p.stacking === 'independent' || p.stacking === 'unbounded';
    const cap = p.stacking === 'unbounded' ? Infinity : p.maxStacks ?? Infinity;
    if (!active) {
      instances = [{ start: t, end: t + p.duration }];
    } else if (stackable && instances.length < cap) {
      if (p.stacking === 'independent' || p.stacking === 'unbounded') instances.push({ start: t, end: t + p.duration });
      else {
        // intensity: one shared timer; magnitude grows; the shared timer follows the refresh policy
        instances.push({ start: t, end: curEnd! });
        const end = p.refresh === 'refresh' || p.refresh === 'replace' ? t + p.duration : p.refresh === 'extend' ? curEnd! + p.duration : curEnd!;
        instances = instances.map((i) => ({ ...i, end }));
      }
    } else {
      // No (further) stacking: lifetime policy decides.
      if (p.refresh === 'refresh' || p.refresh === 'replace') instances = instances.map((i, k) => (k === instances.length - 1 ? { start: t, end: t + p.duration } : i));
      else if (p.refresh === 'extend') instances = instances.map((i, k) => (k === instances.length - 1 ? { ...i, end: i.end + p.duration } : i));
      // no_refresh: accepted (counts as a trigger, may add magnitude when stacking) but expiry unchanged
    }
    const end = Math.max(...instances.map((i) => i.end));
    lastExpiry = end;
    const reason = !active ? 'Activated.' : p.refresh === 'no_refresh' && !(stackable && instances.length <= cap) ? 'Accepted; no refresh: expiry unchanged.' : p.refresh === 'extend' ? 'Duration extended.' : stackable ? 'Stack added.' : 'Duration refreshed.';
    out.push({ t, accepted: true, reason, expiresAt: end, stacks: instances.length });
  }
  return out;
}

/**
 * Expected uptime of a reactive timed effect under Poisson eligible events of rate r (already
 * × activation probability), internal cooldown c and duration d.
 *  - no_refresh / ignore_while_active: lockout L = max(c, d); procs = r/(1+rL); uptime = procs·d (exact).
 *  - after_expiry: L = d + c (ICD starts at expiry); exact as above.
 *  - refresh / replace, c = 0: uptime = 1 − e^(−r·d) (exact).
 *  - refresh / replace, c ≥ d: same as no_refresh (exact).  0 < c < d: approximate (upper bound).
 *  - extend: approximate upper bound min(1, procs·d).
 */
export function reactiveUptime(r: number | null, d: number | null, c: number | null, policy: RefreshPolicy): { uptime: number | null; procRate: number | null; exact: boolean; note: string } {
  if (r === null || d === null) return { uptime: null, procRate: null, exact: false, note: 'Trigger rate or duration unknown.' };
  if (r <= 0 || d <= 0) return { uptime: 0, procRate: 0, exact: true, note: 'No activations.' };
  const icd = c ?? 0;
  if (policy === 'no_refresh' || policy === 'ignore_while_active' || policy === 'after_expiry' || ((policy === 'refresh' || policy === 'replace') && icd >= d)) {
    const L = policy === 'after_expiry' ? d + icd : Math.max(icd, d);
    const procs = r / (1 + r * L);
    return { uptime: Math.min(1, procs * d), procRate: procs, exact: true, note: `Non-extending lockout L = ${L} s: activations = r/(1 + r·L); uptime = activations × duration.` };
  }
  if ((policy === 'refresh' || policy === 'replace') && icd === 0) {
    return { uptime: 1 - Math.exp(-r * d), procRate: r, exact: true, note: 'Refreshing effect, no ICD: uptime = 1 − e^(−r·d).' };
  }
  const procs = r / (1 + r * icd);
  return { uptime: Math.min(1, procs * d), procRate: procs, exact: false, note: `${policy === 'extend' ? 'Extending' : 'Refreshing'} effect with ICD: approximate upper bound min(1, activations × duration).` };
}

// =============================================================================================
// Recipients (CME-09)
// =============================================================================================

export const RECIPIENT_LABELS: Record<RecipientSpec['type'], string> = {
  self: 'Self',
  target: 'Current target',
  attacker: 'The attacker',
  triggering_ally: 'The triggering ally',
  protected_ally: 'Protected (guarded) ally',
  nearby_allies: 'Nearby allies',
  nearby_enemies: 'Nearby enemies',
  group: 'Group members',
  squad: 'Squad members',
  realm_in_area: 'Realm members in area',
};
export const ORIGIN_LABELS: Record<RecipientSpec['origin'], string> = {
  owner: 'Owner',
  triggering_target: 'Triggering target',
  attacker: 'Attacker',
  triggering_ally: 'Triggering ally',
  location: 'Ground location',
  deployable: 'Deployable',
};
export const AREA_RECIPIENTS = new Set<RecipientSpec['type']>(['nearby_allies', 'nearby_enemies', 'group', 'squad', 'realm_in_area']);
export const ALLY_RECIPIENTS = new Set<RecipientSpec['type']>(['nearby_allies', 'group', 'squad', 'realm_in_area', 'triggering_ally', 'protected_ally']);

export function newRecipients(partial: Partial<RecipientSpec> = {}): RecipientSpec {
  return {
    type: 'nearby_allies',
    origin: 'owner',
    radius: unknownQ('studs'),
    minRadius: naQ('studs'),
    coneAngle: naQ('deg'),
    maxTargets: unknownQ('targets'),
    includeSelf: 'unspecified',
    lineOfSight: 'unspecified',
    priority: 'unspecified',
    ...partial,
  };
}

/**
 * Analytical recipient count. Single recipients count 1. Area recipients:
 *   min(scenario nearby (+1 self if included), effect cap, global area cap).
 * An unknown effect cap is NOT zero: the global cap is used and the result is flagged.
 * Unspecified self inclusion is flagged and self is excluded from the estimate.
 */
export function recipientCount(r: RecipientSpec, sc: ScenarioProfile, globalCap: number | null): { count: number; notes: string[]; uncertain: boolean } {
  const notes: string[] = [];
  if (!AREA_RECIPIENTS.has(r.type)) return { count: 1, notes, uncertain: false };
  const allies = r.type !== 'nearby_enemies';
  let n = allies ? sc.nearbyAllies : sc.nearbyEnemies;
  let uncertain = false;
  if (allies) {
    if (r.includeSelf === 'include') n += 1;
    else if (r.includeSelf === 'unspecified') {
      notes.push('Self inclusion unspecified: self excluded from the estimate.');
      uncertain = true;
    }
  }
  const cap = qv(r.maxTargets);
  if (cap !== null) n = Math.min(n, cap);
  else {
    notes.push('Effect target cap unknown: limited by the global area cap only.');
    uncertain = true;
  }
  if (globalCap !== null && globalCap > 0) n = Math.min(n, globalCap);
  if (qv(r.radius) === null) {
    notes.push('Radius unknown: the scenario assumes every nearby unit is in range.');
    uncertain = true;
  }
  return { count: Math.max(0, n), notes, uncertain };
}

export function describeRecipients(r: RecipientSpec): string {
  const parts: string[] = [RECIPIENT_LABELS[r.type].toLowerCase()];
  const rad = qv(r.radius);
  if (AREA_RECIPIENTS.has(r.type)) {
    parts.push(rad !== null ? `within ${rad} studs of the ${ORIGIN_LABELS[r.origin].toLowerCase()}` : `(radius unknown, around the ${ORIGIN_LABELS[r.origin].toLowerCase()})`);
    const min = qv(r.minRadius);
    if (min !== null && min > 0) parts.push(`beyond ${min} studs`);
    const cone = qv(r.coneAngle);
    if (cone !== null) parts.push(`in a ${cone}° cone`);
    const cap = qv(r.maxTargets);
    parts.push(cap !== null ? `up to ${cap} targets` : 'target cap unknown');
    if (ALLY_RECIPIENTS.has(r.type)) parts.push(r.includeSelf === 'include' ? 'including self' : r.includeSelf === 'exclude' ? 'excluding self' : 'self inclusion unspecified');
    if (r.priority !== 'unspecified') parts.push(`priority ${r.priority.replace(/_/g, ' ')}`);
    if (r.lineOfSight === 'required') parts.push('line of sight required');
  }
  return parts.join(', ');
}

// =============================================================================================
// Barriers (CME-10)
// =============================================================================================

export const BARRIER_POLICIES = ['unspecified', 'ignore_while_active', 'refresh_duration', 'restore_capacity', 'replace', 'replace_if_stronger', 'add_capacity_to_cap', 'independent_stacks'] as const;
export type BarrierPolicy = (typeof BARRIER_POLICIES)[number];
export const BARRIER_POLICY_LABELS: Record<BarrierPolicy, string> = {
  unspecified: 'Unspecified (legacy)',
  ignore_while_active: 'Ignore while a barrier is active',
  refresh_duration: 'Refresh duration only (capacity unchanged)',
  restore_capacity: 'Restore capacity to full (and refresh duration)',
  replace: 'Replace the current barrier',
  replace_if_stronger: 'Replace only if stronger',
  add_capacity_to_cap: 'Add capacity up to the maximum',
  independent_stacks: 'Independent stacks (each expires separately)',
};
export const BARRIER_COMPARISON = ['unspecified', 'remaining_capacity', 'original_strength'] as const;

export interface BarrierState {
  /** Original strength of the most recent application. */
  original: number;
  /** Remaining capacity (sum over stacks). */
  remaining: number;
  expiresAt: number;
  stacks: { remaining: number; original: number; expiresAt: number }[];
}

/**
 * Apply a barrier at time t to the current state under a reapplication policy. Pure rule
 * explainer used by tests and the editor (no damage model: remaining capacity is whatever the
 * caller passes in). Returns the new state and the overwritten ("wasted") capacity.
 */
export function applyBarrier(
  state: BarrierState | null,
  t: number,
  amount: number,
  duration: number,
  policy: BarrierPolicy,
  opts: { maxCapacity?: number | null; maxCount?: number | null; comparison?: (typeof BARRIER_COMPARISON)[number] } = {},
): { state: BarrierState; wasted: number; accepted: boolean } {
  const live = state && state.expiresAt > t && state.remaining > 0 ? state : null;
  const fresh: BarrierState = { original: amount, remaining: amount, expiresAt: t + duration, stacks: [{ remaining: amount, original: amount, expiresAt: t + duration }] };
  if (!live) return { state: fresh, wasted: 0, accepted: true };
  switch (policy) {
    case 'ignore_while_active':
      return { state: live, wasted: 0, accepted: false };
    case 'refresh_duration':
      return { state: { ...live, expiresAt: t + duration, stacks: live.stacks.map((s) => ({ ...s, expiresAt: t + duration })) }, wasted: 0, accepted: true };
    case 'restore_capacity':
      return { state: { ...fresh, original: Math.max(amount, live.original), remaining: Math.max(amount, live.remaining) }, wasted: Math.min(amount, live.remaining), accepted: true };
    case 'replace':
    case 'unspecified':
      return { state: fresh, wasted: live.remaining, accepted: true };
    case 'replace_if_stronger': {
      const basis = opts.comparison === 'original_strength' ? live.original : live.remaining;
      return amount > basis ? { state: fresh, wasted: live.remaining, accepted: true } : { state: live, wasted: 0, accepted: false };
    }
    case 'add_capacity_to_cap': {
      const cap = opts.maxCapacity ?? Infinity;
      const total = Math.min(cap, live.remaining + amount);
      return { state: { original: amount, remaining: total, expiresAt: t + duration, stacks: [{ remaining: total, original: amount, expiresAt: t + duration }] }, wasted: live.remaining + amount - total, accepted: true };
    }
    case 'independent_stacks': {
      const maxN = opts.maxCount ?? Infinity;
      let stacks = [...live.stacks.filter((s) => s.expiresAt > t), { remaining: amount, original: amount, expiresAt: t + duration }];
      let wasted = 0;
      while (stacks.length > maxN) {
        wasted += stacks[0]!.remaining;
        stacks = stacks.slice(1);
      }
      return { state: { original: amount, remaining: stacks.reduce((s, x) => s + x.remaining, 0), expiresAt: Math.max(...stacks.map((s) => s.expiresAt)), stacks }, wasted, accepted: true };
    }
  }
}

/**
 * Generated barrier potential (NOT absorbed damage): activations × amount. Actual absorption
 * depends on incoming damage timing and overwrites, which the analytical model does not know,
 * so it is always reported as unsupported.
 */
export function barrierPotential(activationsPerSecond: number | null, amount: number | null): number | null {
  if (activationsPerSecond === null || amount === null) return null;
  return activationsPerSecond * amount;
}

// =============================================================================================
// Ability modifier properties (CME-03)
// =============================================================================================

export type ModPropKind = 'numeric_field' | 'effect_param' | 'effect_struct' | 'text';

export interface ModPropDef {
  key: ModifierProperty;
  label: string;
  unit: Unit;
  kind: ModPropKind;
  /** For numeric_field: Ability field. */
  field?: keyof Ability;
  /** For effect_param: effect parameter keys and (optional) effect types it applies to. */
  paramKeys?: string[];
  effectTypes?: Set<string>;
}

const DAMAGE_EFFECTS = new Set(['direct_damage', 'damage_over_time', 'area_damage', 'conditional_damage', 'structural_damage']);
const HEAL_EFFECTS = new Set(['direct_heal', 'heal_over_time', 'area_heal', 'self_heal']);

export const MODIFIER_PROP_DEFS: readonly ModPropDef[] = [
  { key: 'damage', label: 'Damage', unit: 'hp', kind: 'effect_param', paramKeys: ['amount', 'amountPerTick'], effectTypes: DAMAGE_EFFECTS },
  { key: 'healing', label: 'Healing', unit: 'hp', kind: 'effect_param', paramKeys: ['amount', 'amountPerTick'], effectTypes: HEAL_EFFECTS },
  { key: 'barrier', label: 'Barrier amount', unit: 'hp', kind: 'effect_param', paramKeys: ['amount'], effectTypes: new Set(['barrier']) },
  { key: 'cooldown', label: 'Cooldown', unit: 's', kind: 'numeric_field', field: 'cooldown' },
  { key: 'cast_time', label: 'Cast time', unit: 's', kind: 'numeric_field', field: 'castTime' },
  { key: 'channel_duration', label: 'Channel duration', unit: 's', kind: 'numeric_field', field: 'channelDuration' },
  { key: 'charges', label: 'Charges', unit: 'count', kind: 'numeric_field', field: 'charges' },
  { key: 'charge_recovery', label: 'Charge recovery', unit: 's', kind: 'numeric_field', field: 'chargeRecovery' },
  { key: 'range', label: 'Range', unit: 'studs', kind: 'numeric_field', field: 'range' },
  { key: 'min_range', label: 'Minimum range', unit: 'studs', kind: 'numeric_field', field: 'minRange' },
  { key: 'radius', label: 'Area radius', unit: 'studs', kind: 'numeric_field', field: 'areaRadius' },
  { key: 'cone_angle', label: 'Cone angle', unit: 'deg', kind: 'numeric_field', field: 'coneAngle' },
  { key: 'max_targets', label: 'Target cap', unit: 'targets', kind: 'numeric_field', field: 'maxTargets' },
  { key: 'resource_cost', label: 'Resource cost', unit: 'resource', kind: 'numeric_field', field: 'resourceCost' },
  { key: 'resource_generation', label: 'Resource generation', unit: 'resource', kind: 'numeric_field', field: 'resourceGeneration' },
  { key: 'duration', label: 'Effect duration', unit: 's', kind: 'effect_param', paramKeys: ['duration'] },
  { key: 'tick_interval', label: 'Tick interval', unit: 's', kind: 'effect_param', paramKeys: ['tickInterval'] },
  { key: 'max_stacks', label: 'Maximum stacks', unit: 'stacks', kind: 'effect_param', paramKeys: ['maxStacks'] },
  { key: 'effect_magnitude', label: 'Magnitude of one effect', unit: 'none', kind: 'effect_param' },
  { key: 'add_effect', label: 'Add effect', unit: 'none', kind: 'effect_struct' },
  { key: 'remove_effect', label: 'Remove effect', unit: 'none', kind: 'effect_struct' },
  { key: 'replace_effect', label: 'Replace effect', unit: 'none', kind: 'effect_struct' },
  { key: 'targeting', label: 'Targeting', unit: 'none', kind: 'text' },
  { key: 'activation', label: 'Activation', unit: 'none', kind: 'text' },
  { key: 'behavior', label: 'Behavior', unit: 'none', kind: 'text' },
  { key: 'weapon_requirements', label: 'Weapon requirements', unit: 'none', kind: 'text' },
];
export const MODIFIER_PROP: ReadonlyMap<ModifierProperty, ModPropDef> = new Map(MODIFIER_PROP_DEFS.map((d) => [d.key, d]));

export function modifierOperationsFor(p: ModifierProperty): ModifierOperation[] {
  const d = MODIFIER_PROP.get(p);
  if (!d || d.kind === 'text') return ['text'];
  if (d.kind === 'effect_struct') return ['text'];
  return ['percent', 'add', 'multiply', 'set'];
}

export const MODIFIER_OP_LABELS: Record<ModifierOperation, string> = {
  percent: 'Relative % change',
  add: 'Add / subtract (flat)',
  multiply: 'Multiply by',
  set: 'Replace with',
  text: 'Describe change',
};

export function modifierValueUnit(p: ModifierProperty, op: ModifierOperation): Unit {
  if (op === 'percent') return '%';
  if (op === 'multiply') return 'x';
  return MODIFIER_PROP.get(p)?.unit ?? 'none';
}

// =============================================================================================
// Follow-up actions (CME-08)
// =============================================================================================

export function newFollowUp(partial: Partial<FollowUpSpec> = {}): FollowUpSpec {
  return {
    abilityId: null,
    unlockEvent: 'successful_block',
    requireInitialActive: true,
    initialStateDuration: unknownQ('s'),
    window: unknownQ('s'),
    maxUses: { value: 1, unit: 'count', status: 'set' },
    slot: 'replace_same_slot',
    cooldown: 'unknown',
    resourceCost: 'unknown',
    endsInitialState: true,
    onExpiry: 'restore_original',
    onWeaponSwap: 'unknown',
    onInterrupt: 'unknown',
    activation: 'player',
    notes: '',
    ...partial,
  };
}

export type FollowUpPhase = 'ready' | 'initial_active' | 'unlocked' | 'consumed' | 'expired' | 'cancelled';
export type FollowUpAction = 'use_initial' | 'unlock_event' | 'use_follow_up' | 'expire' | 'weapon_swap' | 'interrupt' | 'reset';

export interface FollowUpState {
  phase: FollowUpPhase;
  usesLeft: number | null;
  /** Ability currently shown in the slot. */
  slotAbilityId: Id;
  initialActive: boolean;
  log: string[];
}

export function initialFollowUpState(initial: Ability): FollowUpState {
  return { phase: 'ready', usesLeft: null, slotAbilityId: initial.id, initialActive: false, log: [] };
}

/**
 * Manual Player Preview state machine for a follow-up (no automatic activation, no timers):
 *   ready --use_initial--> initial_active --unlock_event--> unlocked (slot shows follow-up)
 *   unlocked --use_follow_up--> consumed (slot restored; initial state ends if configured)
 *   initial_active/unlocked --expire--> expired (slot restored)
 *   weapon_swap / interrupt follow the configured behavior (unknown = kept, flagged).
 * An unlock event without the initial state active does nothing when requireInitialActive.
 */
export function stepFollowUp(initial: Ability, s: FollowUpState, action: FollowUpAction): FollowUpState {
  const f = initial.followUp;
  const restore = (phase: FollowUpPhase, msg: string): FollowUpState => ({ phase, usesLeft: null, slotAbilityId: initial.id, initialActive: false, log: [...s.log, msg] });
  if (action === 'reset') return initialFollowUpState(initial);
  if (!f || !f.abilityId) return { ...s, log: [...s.log, 'No follow-up configured.'] };
  const ev = triggerDef(f.unlockEvent).label.toLowerCase();
  switch (action) {
    case 'use_initial':
      if (s.phase === 'initial_active' || s.phase === 'unlocked') return { ...s, log: [...s.log, 'Initial ability already active.'] };
      return { phase: 'initial_active', usesLeft: null, slotAbilityId: initial.id, initialActive: true, log: [...s.log, `${initial.name} used: state active${qv(f.initialStateDuration) !== null ? ` for up to ${qv(f.initialStateDuration)} s` : ''}.`] };
    case 'unlock_event':
      if (f.requireInitialActive && !s.initialActive) return { ...s, log: [...s.log, `Event (${ev}) without ${initial.name} active: no follow-up.`] };
      if (s.phase === 'unlocked') return { ...s, log: [...s.log, 'Follow-up already available.'] };
      return { phase: 'unlocked', usesLeft: qv(f.maxUses) ?? 1, slotAbilityId: f.abilityId, initialActive: s.initialActive, log: [...s.log, `Event: ${ev} → follow-up available in the same slot${qv(f.window) !== null ? ` for ${qv(f.window)} s` : ''}.`] };
    case 'use_follow_up': {
      if (s.phase !== 'unlocked') return { ...s, log: [...s.log, 'Follow-up not available.'] };
      const left = (s.usesLeft ?? 1) - 1;
      if (left > 0) return { ...s, usesLeft: left, initialActive: f.endsInitialState ? false : s.initialActive, log: [...s.log, `Follow-up used (${left} use(s) left).`] };
      return { phase: 'consumed', usesLeft: 0, slotAbilityId: initial.id, initialActive: f.endsInitialState ? false : s.initialActive, log: [...s.log, `Follow-up used${f.endsInitialState ? '; initial state ends' : ''}; slot restored to ${initial.name}.`] };
    }
    case 'expire':
      if (s.phase !== 'initial_active' && s.phase !== 'unlocked') return { ...s, log: [...s.log, 'Nothing to expire.'] };
      return restore('expired', `${s.phase === 'unlocked' ? 'Follow-up window' : 'Initial state'} expired; slot restored to ${initial.name}.`);
    case 'weapon_swap':
    case 'interrupt': {
      const beh = action === 'weapon_swap' ? f.onWeaponSwap : f.onInterrupt;
      if (s.phase !== 'initial_active' && s.phase !== 'unlocked') return { ...s, log: [...s.log, `${action === 'weapon_swap' ? 'Weapon swap' : 'Interrupt'}: nothing active.`] };
      if (beh === 'cancel') return restore('cancelled', `${action === 'weapon_swap' ? 'Weapon swap' : 'Interrupt'} cancels the chain; slot restored.`);
      return { ...s, log: [...s.log, `${action === 'weapon_swap' ? 'Weapon swap' : 'Interrupt'}: behavior ${beh === 'keep' ? 'keeps the state' : 'UNKNOWN (state kept in preview; decide in the editor)'}.`] };
    }
  }
}

/** Follow-up chain problems: missing references, self-reference, cycles. */
export function followUpProblems(abilities: Map<Id, Ability>): { abilityId: Id; code: 'followup_missing' | 'followup_self' | 'followup_cycle' | 'followup_unset'; message: string }[] {
  const out: { abilityId: Id; code: 'followup_missing' | 'followup_self' | 'followup_cycle' | 'followup_unset'; message: string }[] = [];
  for (const a of abilities.values()) {
    const f = a.followUp;
    if (!f) continue;
    if (!f.abilityId) {
      out.push({ abilityId: a.id, code: 'followup_unset', message: `${a.name}: follow-up action configured but no follow-up ability chosen.` });
      continue;
    }
    if (f.abilityId === a.id) {
      out.push({ abilityId: a.id, code: 'followup_self', message: `${a.name}: follow-up references itself.` });
      continue;
    }
    if (!abilities.has(f.abilityId)) {
      out.push({ abilityId: a.id, code: 'followup_missing', message: `${a.name}: follow-up ability ${f.abilityId} does not exist.` });
      continue;
    }
    const seen = new Set<Id>([a.id]);
    let cur = abilities.get(f.abilityId);
    while (cur?.followUp?.abilityId) {
      if (seen.has(cur.id)) break;
      seen.add(cur.id);
      if (cur.followUp.abilityId === a.id) {
        out.push({ abilityId: a.id, code: 'followup_cycle', message: `${a.name}: follow-up chain returns to itself (cycle).` });
        break;
      }
      cur = abilities.get(cur.followUp.abilityId);
    }
  }
  return out;
}

/** All follow-up abilities reachable from the given ability ids (transitively). */
export function followUpClosure(ids: Iterable<Id>, abilities: Map<Id, Ability>): Set<Id> {
  const out = new Set<Id>();
  const stack = [...ids];
  while (stack.length) {
    const a = abilities.get(stack.pop()!);
    const f = a?.followUp?.abilityId;
    if (f && !out.has(f) && abilities.has(f)) {
      out.add(f);
      stack.push(f);
    }
  }
  return out;
}

/** Map: follow-up ability id → initial ability ids that unlock it. */
export function followUpParents(abilities: Iterable<Ability>): Map<Id, Id[]> {
  const m = new Map<Id, Id[]>();
  for (const a of abilities) if (a.followUp?.abilityId) m.set(a.followUp.abilityId, [...(m.get(a.followUp.abilityId) ?? []), a.id]);
  return m;
}

export function abilityCategoryLabel(c: AbilityCategory | null): string {
  return c ? c.replace(/_/g, ' ') : 'any';
}
