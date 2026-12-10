/**
 * Derived attribute preview (CME-01, 02, 05, 07, 12, 13) for a loadout in its current state:
 * which passive effects are ACTIVE (always-active rule, conditions true, e.g. the eligible
 * weapon is wielded), which are CONDITIONAL (depend on a combat event or an unverifiable
 * condition) and which are INACTIVE (a condition is false), and what the attributes are
 * before and after the active ones. Conditional effects are listed, never silently applied.
 *
 * Analytical only: no combat simulation. Unsupported attributes are listed as unsupported.
 */
import type { CombatRules, Effect, Id, Passive, PassiveRule, ScenarioProfile, WeaponSet } from './types';
import { resolvedStats, armorMitigation, effectiveHealth } from './balance';
import {
  ATTRIBUTE_DEF,
  ATTRIBUTE_DEFS,
  CC_CATEGORIES,
  CC_SELECTOR_LABELS,
  applyAttributeChanges,
  evaluateConditions,
  expectedIncomingCritMultiplier,
  incomingCritDamage,
  modifiedCcDuration,
  readAttributeEffect,
  readCcDurationEffect,
  ruleState,
  type AttributeChange,
  type CcCategory,
  type CcDurationChange,
  type ConditionContext,
} from './mechanics';
import type { ClassStatOverrides } from './types';

export type EffectState = 'active' | 'conditional' | 'inactive';

export interface PassiveEffectState {
  passiveId: Id;
  passiveName: string;
  ruleId: Id;
  effect: Effect;
  state: EffectState;
  reasons: string[];
}

/** Evaluate every effect of every given (enabled) passive in a condition context. */
export function passiveEffectStates(passives: Passive[], ctx: ConditionContext, weaponName?: (id: Id) => string): PassiveEffectState[] {
  const out: PassiveEffectState[] = [];
  for (const p of passives)
    for (const r of p.rules) {
      const rs = ruleState(r, ctx, weaponName);
      for (const e of r.effects) {
        const ec = evaluateConditions(e.conditions, e.conditionLogic, ctx, weaponName);
        let state: EffectState = rs.state;
        if (ec.value === 'false') state = 'inactive';
        else if (state === 'active' && ec.value === 'unknown') state = 'conditional';
        out.push({ passiveId: p.id, passiveName: p.name, ruleId: r.id, effect: e, state, reasons: [...rs.reasons, ...ec.reasons] });
      }
    }
  return out;
}

export interface DerivedAttributeRow {
  key: string;
  label: string;
  unit: string;
  original: number | null;
  modified: number | null;
  /** Active sources (applied). */
  sources: string[];
  /** Conditional sources (listed, NOT applied). */
  conditional: string[];
  /** Inactive sources (condition false; not applied). */
  inactive: string[];
  supported: boolean;
  note?: string;
}

export interface DerivedReport {
  attributes: DerivedAttributeRow[];
  survivability: { key: string; label: string; unit: string; original: number | null; modified: number | null; note?: string; assumptions: string[] }[];
  cc: { category: CcCategory; label: string; base: number; original: number; modified: number | null; sources: string[]; conditional: string[] }[];
  effects: PassiveEffectState[];
  assumptions: string[];
}

/** Base values of attributes not defined as stats (100% multipliers, incoming crit from the rules). */
function baseAttribute(key: string, rules: CombatRules, stats: ReturnType<typeof resolvedStats>): number | null {
  const def = ATTRIBUTE_DEF.get(key);
  if (def?.statKey) return stats[def.statKey];
  switch (key) {
    case 'damage_dealt':
    case 'healing_dealt':
    case 'damage_taken':
    case 'healing_received':
    case 'crit_damage_received_total':
      return 100;
    case 'crit_chance_received':
      return rules.critChance;
    case 'crit_bonus_damage_received':
      return rules.critDamage;
    default:
      return null;
  }
}

export const CC_REFERENCE_DURATION_S = 5;

export function derivedReport(passives: Passive[], ctx: ConditionContext, rules: CombatRules, scenario: ScenarioProfile, classStats: ClassStatOverrides = {}, weaponName?: (id: Id) => string): DerivedReport {
  const states = passiveEffectStates(passives, ctx, weaponName);
  const stats = resolvedStats(rules, classStats);
  const byAttr = new Map<string, { active: AttributeChange[]; conditional: string[]; inactive: string[] }>();
  const cc: { active: CcDurationChange[]; conditional: CcDurationChange[] } = { active: [], conditional: [] };
  for (const st of states) {
    const a = readAttributeEffect(st.effect);
    if (a && a.def) {
      const slot = byAttr.get(a.attribute) ?? { active: [], conditional: [], inactive: [] };
      const label = `${st.passiveName}`;
      if (a.value === null) slot.conditional.push(`${label} (value unknown)`);
      else if (st.state === 'active') slot.active.push({ op: a.op, value: a.value, source: label });
      else if (st.state === 'conditional') slot.conditional.push(label);
      else slot.inactive.push(`${label}: ${st.reasons.find((r) => r.startsWith('Inactive')) ?? 'condition false'}`);
      byAttr.set(a.attribute, slot);
    }
    const c = readCcDurationEffect(st.effect);
    if (c) {
      c.source = st.passiveName;
      if (st.state === 'active') cc.active.push(c);
      else if (st.state === 'conditional') cc.conditional.push(c);
    }
  }
  const attributes: DerivedAttributeRow[] = [];
  for (const def of ATTRIBUTE_DEFS) {
    const slot = byAttr.get(def.key);
    const base = baseAttribute(def.key, rules, stats);
    if (!slot && !def.statKey) continue;
    if (!slot) {
      attributes.push({ key: def.key, label: def.label, unit: def.unit, original: base, modified: base, sources: [], conditional: [], inactive: [], supported: true });
      continue;
    }
    const supported = def.analysis === 'numeric' && base !== null;
    const res = supported ? applyAttributeChanges(base, slot.active, def) : { value: null, clamped: false, steps: [] };
    attributes.push({
      key: def.key,
      label: def.label,
      unit: def.unit,
      original: base,
      modified: supported ? res.value : null,
      sources: slot.active.map((c) => `${c.source} (${c.op === 'percent' ? `${c.value >= 0 ? '+' : ''}${c.value}%` : c.op === 'percentage_points' ? `${c.value >= 0 ? '+' : ''}${c.value} pp` : c.op === 'multiply' ? `×${c.value}` : c.op === 'set' ? `= ${c.value}` : `${c.value >= 0 ? '+' : ''}${c.value}`})`),
      conditional: slot.conditional,
      inactive: slot.inactive,
      supported,
      note: !supported ? (def.unsupportedReason ?? 'No base value in the combat rules.') : res.clamped ? 'Clamped to the attribute bounds.' : undefined,
    });
  }
  const val = (k: string, which: 'original' | 'modified') => attributes.find((a) => a.key === k)?.[which] ?? baseAttribute(k, rules, stats);

  const surv: DerivedReport['survivability'] = [];
  const mitig = (rating: number | null) => (rating === null ? null : rules.damageModel === 'armor_rating' ? armorMitigation(rating, rules.armorConstant, rules.mitigationCap) : Math.min(rating / 100, rules.mitigationCap / 100));
  const modelNote = rules.damageModel === 'armor_rating' ? `mitigation = armor / (armor + ${rules.armorConstant}), cap ${rules.mitigationCap}%` : 'flat mitigation model';
  for (const [k, label] of [['armor', 'Physical'], ['resistance', 'Magical']] as const) {
    const o = mitig(val(k, 'original'));
    const m = mitig(val(k, 'modified'));
    surv.push({ key: `mitigation_${k}`, label: `${label} mitigation from ${k === 'armor' ? 'armor' : 'resistance'} rating`, unit: '%', original: o === null ? null : o * 100, modified: m === null ? null : m * 100, assumptions: [modelNote, 'Armor changes the rating; mitigation is derived through the configured formula.'] });
    const dt = (val('damage_taken', 'modified') ?? 100) / 100;
    const ehpO = effectiveHealth(val('max_health', 'original'), o);
    const mm = m === null ? null : 1 - (1 - m) * dt;
    const ehpM = effectiveHealth(val('max_health', 'modified'), mm);
    surv.push({ key: `ehp_${k}`, label: `Effective health vs ${label.toLowerCase()}`, unit: 'hp', original: ehpO.value, modified: ehpM.value, assumptions: ['EHP = max health / (1 − mitigation)', 'Direct damage-taken modifiers multiply after rating mitigation.'] });
  }
  // Incoming crits (CME-05, CME-07)
  const bonusChanges = (key: string): AttributeChange[] => {
    const s = byAttr.get(key);
    return s ? s.active : [];
  };
  const critFactor = (modified: boolean) => {
    const v = incomingCritDamage(100, rules.critDamage, modified ? bonusChanges('crit_bonus_damage_received') : [], modified ? bonusChanges('crit_damage_received_total') : []);
    return v === null ? null : v / 100;
  };
  surv.push({ key: 'incoming_crit_hit', label: 'Damage of an incoming critical hit (normal hit = 100)', unit: 'hp', original: critFactor(false) === null ? null : critFactor(false)! * 100, modified: critFactor(true) === null ? null : critFactor(true)! * 100, assumptions: [`Crit bonus ${rules.critDamage}% (combat rules). Bonus-portion modifiers scale only the bonus; total modifiers scale the whole critical hit.`] });
  surv.push({ key: 'incoming_crit_chance', label: 'Chance to be critically hit', unit: '%', original: val('crit_chance_received', 'original'), modified: val('crit_chance_received', 'modified'), assumptions: [`Enemies use the global base crit chance ${rules.critChance}%.`] });
  const mulO = expectedIncomingCritMultiplier(val('crit_chance_received', 'original'), critFactor(false));
  const mulM = expectedIncomingCritMultiplier(val('crit_chance_received', 'modified'), critFactor(true));
  surv.push({ key: 'incoming_crit_multiplier', label: 'Expected incoming damage multiplier from crits', unit: 'x', original: mulO, modified: mulM, assumptions: ['(1 − p) + p × crit factor; ordinary hits unaffected.'] });
  const avoid = (which: 'original' | 'modified') => 1 - (1 - (val('block_chance', which) ?? 0) / 100) * (1 - (val('parry_chance', which) ?? 0) / 100) * (1 - (val('dodge_chance', which) ?? 0) / 100);
  surv.push({ key: 'avoidance', label: 'Combined avoidance chance', unit: '%', original: avoid('original') * 100, modified: avoid('modified') * 100, assumptions: ['Block, parry and dodge treated as independent rolls.'] });

  const ccRows: DerivedReport['cc'] = CC_CATEGORIES.filter((c) => c !== 'interrupt').map((cat) => {
    const res = modifiedCcDuration(CC_REFERENCE_DURATION_S, cat, cc.active);
    const cond = cc.conditional.filter((c) => modifiedCcDuration(1, cat, [c]).applied.length);
    return { category: cat, label: CC_SELECTOR_LABELS[cat], base: CC_REFERENCE_DURATION_S, original: CC_REFERENCE_DURATION_S, modified: res.value, sources: res.applied.map((a) => `${a.source} (${a.op === 'percent' ? `${a.value}%` : `${a.value} s`})`), conditional: cond.map((c) => c.source) };
  });

  return {
    attributes,
    survivability: surv,
    cc: ccRows.filter((r) => r.sources.length || r.conditional.length),
    effects: states,
    assumptions: [
      `Scenario "${scenario.name}".`,
      'Only ACTIVE effects (always-active rules whose structural conditions hold, e.g. the eligible weapon is wielded) change the derived values. Conditional effects are listed but not applied.',
      'Attribute order: set → + flat / percentage points → × (1 + Σ relative %) → × multipliers → clamp to bounds.',
      `Crowd-control durations are shown for a ${CC_REFERENCE_DURATION_S} s reference effect before diminishing returns and immunity.`,
    ],
  };
}

/** Condition context of a loadout: an evaluated build/weapon knows the active weapon; class potential does not. */
export function loadoutConditionContext(lo: { subject: { kind: string }; activeWeapon: WeaponSet | null; weapons: WeaponSet[]; abilities: { ability: { id: Id } }[] }): ConditionContext {
  const knowsWeapon = lo.subject.kind === 'build' || lo.subject.kind === 'weapon';
  return {
    activeWeapon: knowsWeapon ? lo.activeWeapon : undefined,
    loadoutWeapons: knowsWeapon ? lo.weapons : undefined,
    equippedAbilityIds: new Set(lo.abilities.map((a) => a.ability.id)),
  };
}

export type { PassiveRule };
