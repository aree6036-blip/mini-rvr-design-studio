/**
 * Validation for structured combat mechanics (CME-01..13) and discrepancy detection between
 * written descriptions and structured definitions.
 *
 * Warning classes (DesignWarning.category):
 *  - invalid      unsafe / contradictory data (severity error)
 *  - incomplete   a draft that still needs a value or reference
 *  - design       a legitimate design risk worth a look
 *  - unsupported  the Balance Lab cannot quantify this (never shown as zero)
 *  - discrepancy  the written description and the structured definition disagree; the
 *                 owner decides which is right (nothing is changed automatically)
 *  - legacy       schema-1 data whose meaning is ambiguous (never reinterpreted)
 * Text heuristics only RAISE questions; they never change data.
 */
import type { Ability, Effect, Id, Passive, PassiveCondition, PassiveRule, WeaponSet } from './types';
import { effectQuantity, effectText } from './effects';
import { isSet, qv } from './quantity';
import {
  ATTRIBUTE_DEF,
  AREA_RECIPIENTS,
  PERMANENT_LIFETIMES,
  SENTINEL_DURATION_S,
  TRIGGER_DEF,
  followUpProblems,
  readAttributeEffect,
  triggerDef,
  weaponFilterIsEmpty,
} from './mechanics';
import type { DesignWarning, Severity, WarningCategory } from './validation';
import { fnv1a, stableStringify } from './validation';

type Emit = (code: string, sev: Severity, category: WarningCategory, msg: string, inputs: unknown, key?: string) => void;

function emitter(out: DesignWarning[], entityId: Id, entityKind: DesignWarning['entityKind']): Emit {
  return (code, severity, category, message, inputs, key = '') => out.push({ entityId, entityKind, code, detailKey: key, severity, message, category, inputsHash: fnv1a(stableStringify(inputs)) });
}

const has = (text: string, re: RegExp) => re.test(text.toLowerCase());
const WEAPON_TEXT = /great ?weapon|two[- ]hand|wielding|shield|dual[- ]wield|sword and shield|great hammer|bow|staff/;

function conditionsHaveWeapon(conds: PassiveCondition[] | undefined): boolean {
  return (conds ?? []).some((c) => c.type === 'weapon_wielded' || c.type === 'weapon_in_loadout' || c.type === 'weapon_equipped');
}

/** Checks on a single effect (ability effect, rule effect or added effect). */
export function validateEffectMechanics(e: Effect, emit: Emit, ctx: { reactive: boolean; passive: boolean; weapons?: Map<Id, WeaponSet>; ruleWeaponCondition?: boolean }) {
  const d = effectQuantity(e, 'duration');
  // CME-12 lifetimes
  if (e.lifetime === 'fixed' && d && !isSet(d)) emit('lifetime_missing_duration', 'warning', 'incomplete', 'Fixed-duration effect has no duration value.', [e.lifetime, d], e.id);
  if (e.lifetime && e.lifetime !== 'fixed' && d && isSet(d)) emit('lifetime_duration_ignored', 'warning', 'design', `Lifetime "${e.lifetime.replace(/_/g, ' ')}" ignores the duration value (${d.value} s). Clear it or choose a fixed duration.`, [e.lifetime, d], e.id);
  if (e.lifetime === 'unknown') emit('lifetime_unknown', 'info', 'incomplete', 'Effect lifetime is unknown.', e.lifetime, e.id);
  if (e.lifetime === 'while_weapon_wielded' && !ctx.ruleWeaponCondition && !conditionsHaveWeapon(e.conditions)) emit('lifetime_weapon_without_condition', 'info', 'incomplete', 'Lifetime "while the eligible weapon is wielded" needs a weapon condition on the effect or its rule.', e, `${e.id}-wl`);
  if (d && isSet(d) && (d.value >= SENTINEL_DURATION_S || d.value === 0) && (!e.lifetime || e.lifetime === 'fixed') && ctx.passive)
    emit('sentinel_duration', 'warning', 'design', `Duration ${d.value} s looks like a stand-in for "permanent"; use an explicit lifetime instead.`, d, `${e.id}-sentinel`);
  if (ctx.passive && !ctx.reactive && !e.lifetime && d && d.status === 'unknown')
    emit('legacy_lifetime', 'info', 'legacy', 'Always-active effect with an unknown duration: lifetime not specified (legacy). Choose "permanent while enabled" or a fixed duration.', [e.type, d], `${e.id}-lt`);
  // CME-02 conditions on the effect
  for (const c of e.conditions ?? []) validateConditionMechanics(c, emit, ctx.weapons);
  // CME-09 recipients
  const r = e.recipients;
  if (r) {
    if (AREA_RECIPIENTS.has(r.type) && !isSet(r.radius)) emit('recipients_radius', 'warning', 'incomplete', 'Area recipients without a radius.', r, `${e.id}-rad`);
    if (isSet(r.minRadius) && isSet(r.radius) && r.minRadius.value > r.radius.value) emit('recipients_min_radius', 'error', 'invalid', 'Minimum radius exceeds radius.', r, `${e.id}-minrad`);
    if (isSet(r.maxTargets) && r.maxTargets.value <= 0) emit('recipients_cap', 'error', 'invalid', 'Target cap must be at least 1.', r, `${e.id}-cap`);
    if (AREA_RECIPIENTS.has(r.type) && r.type !== 'nearby_enemies' && r.includeSelf === 'unspecified') emit('recipients_self', 'info', 'incomplete', 'Self inclusion is unspecified.', r, `${e.id}-self`);
    if (AREA_RECIPIENTS.has(r.type) && !isSet(r.maxTargets)) emit('recipients_cap_unknown', 'info', 'incomplete', 'Recipient target cap is unknown (the Balance Lab uses the global area cap and flags the estimate).', r, `${e.id}-capu`);
    if (isSet(r.coneAngle) && (r.coneAngle.value <= 0 || r.coneAngle.value > 360)) emit('recipients_cone', 'error', 'invalid', 'Cone angle must be between 0 and 360 degrees.', r, `${e.id}-cone`);
  } else if (ctx.passive && (e.target === 'allies_in_area' || e.target === 'enemies_in_area' || e.target === 'self_and_allies'))
    emit('legacy_area_target', 'info', 'legacy', 'Area target without structured recipients (radius, cap, self inclusion). Add recipients to make it analyzable.', e.target, `${e.id}-rcp`);
  // CME-01/05/07 attributes
  const a = readAttributeEffect(e);
  if (a) {
    if (!a.def) emit('attribute_unknown', 'error', 'invalid', `Unknown attribute "${a.attribute}".`, a.attribute, e.id);
    else {
      if (a.def.isPercent && a.op === 'add') emit('attribute_percent_add', 'warning', 'design', `${a.def.label} is a percentage: use "percentage points" or "relative %" instead of a flat add.`, a, `${e.id}-op`);
      if (!a.def.isPercent && a.op === 'percentage_points') emit('attribute_pp_non_percent', 'error', 'invalid', `${a.def.label} is not a percentage; percentage points do not apply.`, a, `${e.id}-op`);
      if (a.def.isPercent && a.op === 'percent' && a.value !== null && Math.abs(a.value) <= 25)
        emit('attribute_relative_percent', 'info', 'design', `Relative change of a chance: ${a.value}% of the current value (e.g. 10% → ${(10 * (1 + a.value / 100)).toFixed(2)}%), not ${a.value} percentage points (→ ${10 + a.value}%). Check which is intended.`, a, `${e.id}-rel`);
      if (a.def.analysis === 'unsupported') emit('attribute_unquantifiable', 'info', 'unsupported', `${a.def.label}: ${a.def.unsupportedReason}`, a.attribute, `${e.id}-uq`);
      if (a.value === null) emit('attribute_missing_value', 'warning', 'incomplete', `${a.def.label} modifier has no value.`, a, `${e.id}-v`);
      if (a.op === 'multiply' && a.value !== null && a.value < 0) emit('attribute_negative_factor', 'error', 'invalid', 'Multiplier cannot be negative.', a, `${e.id}-neg`);
    }
  }
  // CME-13
  if (e.type === 'cc_duration_modifier') {
    const v = qv(effectQuantity(e, 'value'));
    if (v === null) emit('cc_duration_missing_value', 'warning', 'incomplete', 'Crowd-control duration modifier has no value.', e, `${e.id}-v`);
    if (v !== null && effectText(e, 'operation') !== 'add' && v <= -100) emit('cc_duration_immunity', 'warning', 'design', 'A reduction of 100% or more is effectively immunity; use crowd-control immunity instead.', v, `${e.id}-imm`);
  }
  // CME-10 barriers
  if (e.type === 'barrier') {
    const pol = effectText(e, 'reapplication') || 'unspecified';
    if (pol === 'unspecified' && ctx.reactive) emit('barrier_policy_unspecified', 'info', 'incomplete', 'Reactive barrier without a reapplication policy (what happens when it procs while a barrier is active?).', e, `${e.id}-pol`);
    if (pol === 'replace_if_stronger' && (effectText(e, 'comparisonBasis') || 'unspecified') === 'unspecified') emit('barrier_comparison', 'warning', 'incomplete', '"Replace only if stronger" needs a comparison basis (remaining capacity or original strength).', e, `${e.id}-cmp`);
    if (pol === 'add_capacity_to_cap' && !isSet(effectQuantity(e, 'maxCapacity'))) emit('barrier_cap', 'warning', 'incomplete', '"Add capacity up to the maximum" needs a maximum capacity.', e, `${e.id}-cap`);
    if (pol === 'independent_stacks' && !isSet(effectQuantity(e, 'maxCount'))) emit('barrier_count', 'warning', 'design', 'Independent barrier stacks without a maximum count can accumulate without limit.', e, `${e.id}-cnt`);
    if (pol !== 'unspecified' && pol !== 'replace_if_stronger' && (effectText(e, 'comparisonBasis') || 'unspecified') !== 'unspecified') emit('barrier_policy_conflict', 'info', 'design', 'Comparison basis is only used by "replace only if stronger".', e, `${e.id}-pc`);
  }
  // Discrepancies inside one effect's own text
  const text = `${effectText(e, 'text')} ${e.condition} ${e.notes}`.trim();
  if (text) {
    if (e.type === 'damage_mitigation' && has(text, /critical|crit/)) emit('discrepancy_crit_mitigation', 'warning', 'discrepancy', 'Generic damage mitigation whose text says it only affects critical damage. Structured equivalent: attribute "critical bonus damage received" (or "total critical damage received").', text, `${e.id}-crit`);
    if (e.type === 'custom' && has(text, /snare|slow|root|stun/) && has(text, /duration|length|last|half|%/)) emit('discrepancy_unstructured_cc_duration', 'warning', 'discrepancy', 'Custom text describes a crowd-control duration change. Structured equivalent: "Crowd-control duration modifier".', text, `${e.id}-cc`);
    if (e.type === 'custom' && has(text, /cooldown/)) emit('discrepancy_unstructured_cooldown', 'warning', 'discrepancy', 'Custom text describes a cooldown change. Structured equivalent: an ability modifier (cooldown) on the referenced ability.', text, `${e.id}-cd`);
    if (e.type === 'custom' && has(text, /crit/) && has(text, /chance/)) emit('discrepancy_unstructured_crit_chance', 'warning', 'discrepancy', 'Custom text describes a critical-chance change. Structured equivalent: attribute "chance to be critically hit (incoming)" or "critical-hit chance (outgoing)".', text, `${e.id}-cc2`);
    if (!conditionsHaveWeapon(e.conditions) && has(text, WEAPON_TEXT)) emit('discrepancy_text_weapon_condition', 'warning', 'discrepancy', 'A weapon requirement is written as text only. Structured equivalent: a "weapon currently wielded" condition.', text, `${e.id}-wpn`);
  }
}

export function validateConditionMechanics(c: PassiveCondition, emit: Emit, weapons?: Map<Id, WeaponSet>) {
  if (c.type === 'weapon_equipped') emit('legacy_weapon_condition', 'info', 'legacy', 'Legacy "weapon equipped" condition does not say whether the weapon must be wielded (active set) or only present in the loadout.', c, c.id);
  if (c.type === 'weapon_wielded' || c.type === 'weapon_in_loadout') {
    if (!c.weaponFilter && !c.refId) emit('weapon_condition_empty', 'warning', 'incomplete', 'Weapon condition has no criteria.', c, c.id);
    else if (c.weaponFilter && weaponFilterIsEmpty(c.weaponFilter)) emit('weapon_condition_empty', 'warning', 'incomplete', 'Weapon condition has no criteria (matches any weapon).', c, c.id);
    if (weapons) for (const id of [...(c.weaponFilter?.weaponSetIds ?? []), ...(c.refId ? [c.refId] : [])]) if (!weapons.has(id)) emit('missing_weapon_ref', 'error', 'invalid', 'Weapon condition references a weapon set that does not exist.', id, `${c.id}.${id}`);
  }
}

function ruleText(p: Passive, r: PassiveRule): string {
  return `${p.shortDescription} ${p.detailedDescription} ${r.trigger.text}`.toLowerCase();
}

export function validatePassiveMechanics(p: Passive, abilities: Map<Id, Ability>, weapons?: Map<Id, WeaponSet>): DesignWarning[] {
  const out: DesignWarning[] = [];
  const emit = emitter(out, p.id, 'passive');
  const desc = `${p.shortDescription} ${p.detailedDescription}`.toLowerCase();
  for (const r of p.rules) {
    const t = r.trigger;
    const reactive = t.type !== 'always';
    const txt = ruleText(p, r);
    // CME-04 direction
    if (t.type === 'critical_hit') {
      const recv = /receiv|are critically hit|when you are crit|critically hit by|struck/.test(txt);
      const deal = /deliver|deal|land|your critical|critical hits? (temporarily|you)/.test(txt);
      const hint = recv && !deal ? ' The text suggests RECEIVING a critical hit.' : deal && !recv ? ' The text suggests DEALING a critical hit.' : '';
      emit('legacy_trigger_direction', 'warning', 'legacy', `Legacy "critical hit" trigger does not say whether the owner deals or receives the hit.${hint}`, t, `${r.id}-dir`);
    }
    // CME-06 alternatives
    const types = [t.type, ...(t.alternatives ?? []).map((a) => a.type)];
    const dups = types.filter((x, i) => types.indexOf(x) !== i);
    if (dups.length) emit('duplicate_alternative', 'warning', 'design', `Trigger alternatives repeat: ${[...new Set(dups)].map((d) => TRIGGER_DEF.get(d)?.label ?? d).join(', ')}.`, types, `${r.id}-dup`);
    if ((t.alternatives?.length ?? 0) > 0 && t.type === 'always') emit('always_with_alternatives', 'error', 'invalid', 'An always-active rule cannot have alternative triggers.', t, `${r.id}-alw`);
    for (const a of t.alternatives ?? []) {
      for (const id of a.abilityIds) if (!abilities.has(id)) emit('missing_ability_ref', 'error', 'invalid', 'Alternative trigger references an ability that does not exist.', id, `${a.id}.${id}`);
      for (const c of a.conditions) validateConditionMechanics(c, emit, weapons);
    }
    const defensive = ['block', 'parry', 'dodge', 'disrupt'].filter((k) => txt.includes(k));
    if (defensive.length >= 2 && !(t.alternatives?.length)) emit('discrepancy_unstructured_alternatives', 'warning', 'discrepancy', `The text names several triggers (${defensive.join(', ')}) but the rule has only "${triggerDef(t.type).label}". Structured equivalent: alternative triggers (OR) with one activation per event.`, [t.type, defensive], `${r.id}-alts`);
    // trigger rate sanity
    const rate = qv(t.estimatedRate);
    if (rate !== null && rate > 10) emit('implausible_trigger_rate', 'warning', 'discrepancy', `Estimated trigger rate ${rate}/s is implausibly high (was a percentage entered as a rate?).`, t.estimatedRate, `${r.id}-rate`);
    if (rate !== null && isSet(r.restrictions.probability) && r.restrictions.probability.value < 100 && rate === r.restrictions.probability.value)
      emit('rate_equals_probability', 'warning', 'discrepancy', `Trigger rate (${rate}/s) equals the activation probability (${rate}%): the chance may be counted twice or entered in the wrong field.`, [rate, r.restrictions.probability], `${r.id}-rp`);
    if (t.filters?.sourceWeapon && weaponFilterIsEmpty(t.filters.sourceWeapon)) emit('weapon_condition_empty', 'info', 'incomplete', 'Trigger source-weapon filter has no criteria.', t.filters, `${r.id}-sw`);
    for (const id of t.filters?.sourceAbilityIds ?? []) if (!abilities.has(id)) emit('missing_ability_ref', 'error', 'invalid', 'Trigger source filter references an ability that does not exist.', id, `${r.id}.src.${id}`);
    // CME-02 conditions
    for (const c of r.conditions) validateConditionMechanics(c, emit, weapons);
    const structuredWeapon = conditionsHaveWeapon(r.conditions) || r.effects.some((e) => conditionsHaveWeapon(e.conditions)) || r.modifiers.some((m) => conditionsHaveWeapon(m.conditions));
    if (!structuredWeapon && /when you are wielding|while wielding|if wielding|using a great weapon|with a great weapon|wielding a/.test(desc))
      emit('discrepancy_missing_weapon_condition', 'warning', 'discrepancy', 'The description requires a weapon, but no rule, effect or modifier has a structured weapon condition: the bonus applies with every weapon.', desc, `${r.id}-wcond`);
    // CME-11 refresh / stacking
    const rs = r.restrictions;
    if (/(not|never|won't|doesn't|does not|will not) refresh/.test(desc) && (rs.refresh === 'refresh' || rs.refresh === 'extend' || rs.refresh === 'replace'))
      emit('discrepancy_refresh', 'warning', 'discrepancy', `The description says the effect does not refresh, but the structured refresh policy is "${rs.refresh}". Structured equivalent: "no refresh" or "ignore new triggers while active".`, [rs.refresh, rs.stacking], `${r.id}-refresh`);
    if (rs.stacking === 'none' && rs.refresh === 'extend') emit('stacking_refresh_conflict', 'info', 'design', 'No stacking with "extend duration": repeated triggers lengthen one effect without limit unless an ICD applies.', rs, `${r.id}-ext`);
    if (!reactive && rs.refresh !== 'refresh') emit('refresh_on_always', 'info', 'design', 'Refresh policy has no effect on an always-active rule.', rs.refresh, `${r.id}-alwref`);
    // effects
    for (const e of r.effects) validateEffectMechanics(e, emit, { reactive, passive: true, weapons, ruleWeaponCondition: conditionsHaveWeapon(r.conditions) });
    // discrepancies: armor, crit, HoT totals, area recipients
    for (const e of r.effects) {
      if (e.type === 'damage_mitigation' && /\barmou?r\b/.test(desc) && !r.effects.some((x) => readAttributeEffect(x)?.attribute === 'armor'))
        emit('discrepancy_armor_mitigation', 'warning', 'discrepancy', 'The description changes ARMOR, but the structure applies generic direct damage mitigation. Armor and mitigation differ: under A/(A+K) with A 500, K 1000, +15% armor gives 36.51% mitigation (vs 33.33%), not +15% mitigation. Structured equivalent: attribute modifier "Armor rating", relative %.', [e.type, desc], `${e.id}-armor`);
      if ((e.type === 'damage_mitigation' || e.type === 'damage_modifier') && /strength|toughness/.test(desc) && !r.effects.some((x) => ['strength', 'toughness'].includes(readAttributeEffect(x)?.attribute ?? '')))
        emit('discrepancy_attribute_vs_effect', 'warning', 'discrepancy', `The description changes Strength/Toughness, but the structure uses "${e.type.replace(/_/g, ' ')}". Structured equivalent: attribute modifiers "Strength" and "Toughness" (not quantifiable until the combat rules define them).`, [e.type, desc], `${e.id}-attr`);
      if (e.type === 'heal_over_time' || e.type === 'damage_over_time') {
        const per = qv(effectQuantity(e, 'amountPerTick'));
        const iv = qv(effectQuantity(e, 'tickInterval'));
        const dur = qv(effectQuantity(e, 'duration'));
        const m = desc.match(/up to (\d+(?:\.\d+)?)/);
        if (per !== null && iv && dur !== null && m) {
          const delayed = per * Math.floor(dur / iv + 1e-9);
          const immediate = per * (Math.floor(dur / iv + 1e-9) + 1);
          const said = Number(m[1]);
          if (Math.abs(delayed - said) > 0.5 && Math.abs(immediate - said) > 0.5)
            emit('discrepancy_periodic_total', 'warning', 'discrepancy', `Described total ${said} does not match the structure: ${per} every ${iv} s for ${dur} s = ${delayed} (first tick after ${iv} s) or ${immediate} (tick at application). Decide the tick timing and per-tick amount.`, [per, iv, dur, said], `${e.id}-total`);
        }
      }
    }
    // ability modifiers
    for (const m of r.modifiers) {
      for (const c of m.conditions ?? []) validateConditionMechanics(c, emit, weapons);
      if (m.property === 'replace_effect') {
        if (!m.effectId) emit('modifier_missing_effect', 'warning', 'incomplete', 'Replace-effect modifier has no effect to replace.', m, m.id);
        if (!m.replacementEffect) emit('modifier_missing_effect', 'warning', 'incomplete', 'Replace-effect modifier has no replacement effect.', m, `${m.id}-rep`);
      }
      if (m.effectId && m.scope === 'specific' && !['remove_effect', 'replace_effect', 'effect_magnitude'].includes(m.property)) {
        const tgt = abilities.get(m.targetAbilityIds[0] ?? '');
        if (tgt && !tgt.effects.some((e) => e.id === m.effectId)) emit('modifier_missing_effect', 'error', 'invalid', `Modifier references an effect that does not exist on ${tgt.name}.`, m, `${m.id}-eff`);
      }
      if (m.operation === 'multiply' && isSet(m.value) && m.value.value < 0) emit('modifier_negative_factor', 'error', 'invalid', 'Multiplier cannot be negative.', m, `${m.id}-neg`);
      if (m.addedEffect) validateEffectMechanics(m.addedEffect, emit, { reactive, passive: true, weapons, ruleWeaponCondition: conditionsHaveWeapon(r.conditions) || conditionsHaveWeapon(m.conditions) });
    }
    if (!r.modifiers.length && /(cooldown).*(halved|reduced|reduces|by \d+%)|reduces the cooldown|cooldown is halved/.test(desc) && r.effects.every((e) => e.type !== 'cooldown_modifier' || !e.params))
      emit('discrepancy_missing_ability_modifier', 'warning', 'discrepancy', 'The description changes a specific ability\'s cooldown, but the rule has no ability modifier (a generic effect or custom text changes nothing structurally). Structured equivalent: an ability modifier on that ability (cooldown, relative %).', desc, `${r.id}-amod`);
    if (r.effects.some((e) => e.type === 'cooldown_modifier') && /cooldown of [a-z]|reduces the cooldown of|'s cooldown/.test(desc))
      emit('discrepancy_generic_cooldown', 'warning', 'discrepancy', 'A generic "cooldown modifier" effect is used for a change to one named ability. Structured equivalent: an ability-specific modifier (targets that ability only).', desc, `${r.id}-gcd`);
    if (/(nearby|in range|groupmates|allies)/.test(desc) && r.effects.some((e) => (e.target === 'allies_in_area' || e.target === 'self_and_allies') && !e.recipients) && /not self|excluding self|other/.test(`${desc} ${r.effects.map((e) => effectText(e, 'text')).join(' ')}`.toLowerCase()))
      emit('discrepancy_self_exclusion', 'info', 'discrepancy', 'The text excludes self from the recipients, but the structure has no explicit self-exclusion. Structured equivalent: recipients "nearby allies", exclude self.', desc, `${r.id}-self`);
  }
  return out;
}

export function validateAbilityMechanics(a: Ability, abilities?: Map<Id, Ability>, weapons?: Map<Id, WeaponSet>): DesignWarning[] {
  const out: DesignWarning[] = [];
  const emit = emitter(out, a.id, 'ability');
  for (const e of a.effects) validateEffectMechanics(e, emit, { reactive: false, passive: false, weapons });
  // CME-08
  const f = a.followUp;
  if (f) {
    if (!isSet(f.window)) emit('followup_window', 'info', 'incomplete', 'Follow-up availability window is unknown.', f.window, 'fw');
    if (f.requireInitialActive && !isSet(f.initialStateDuration)) emit('followup_initial_duration', 'info', 'incomplete', 'Duration of the initial state is unknown.', f.initialStateDuration, 'fi');
    if (f.cooldown === 'unknown') emit('followup_cooldown', 'info', 'incomplete', 'Follow-up cooldown relationship (shared / separate) is undecided.', f.cooldown, 'fc');
    if (f.onWeaponSwap === 'unknown') emit('followup_swap', 'info', 'incomplete', 'Behavior on weapon swap is undecided.', f.onWeaponSwap, 'fs');
    if (isSet(f.maxUses) && f.maxUses.value < 1) emit('followup_uses', 'error', 'invalid', 'Follow-up must allow at least one use.', f.maxUses, 'fu');
    if (abilities) for (const p of followUpProblems(new Map([...abilities, [a.id, a]]))) if (p.abilityId === a.id) emit(p.code, p.code === 'followup_unset' ? 'warning' : 'error', p.code === 'followup_unset' ? 'incomplete' : 'invalid', p.message, f, p.code);
  }
  // Discrepancies between text and structure
  const desc = `${a.shortDescription} ${a.detailedDescription}`.toLowerCase();
  const dmg = desc.match(/deals? (\d+(?:\.\d+)?) (?:\w+ )?damage/);
  if (dmg) {
    const said = Number(dmg[1]);
    const amounts = a.effects.filter((e) => ['direct_damage', 'area_damage', 'conditional_damage'].includes(e.type)).map((e) => qv(effectQuantity(e, 'amount'))).filter((x): x is number => x !== null);
    if (amounts.length && !amounts.includes(said)) emit('discrepancy_damage_value', 'warning', 'discrepancy', `The description says ${said} damage, but the structured damage is ${amounts.join(' + ')}. Decide which value is intended (no change is made automatically).`, [said, amounts], 'dmg');
  }
  if (!f && (/within \d+ (?:s|sec|seconds) of a block|if an attack is blocked|can be used|after (?:a )?successful/.test(`${desc} ${a.activationConditions} ${a.effects.map((e) => e.condition).join(' ')}`.toLowerCase())))
    emit('discrepancy_unstructured_followup', 'warning', 'discrepancy', 'The text describes a conditional follow-up action, but the ability has no structured follow-up. Structured equivalent: follow-up action (unlock event, same slot, window, max uses).', desc, 'fu-text');
  if (a.weaponRequirements.trim() && a.category !== 'weapon') emit('weapon_requirement_text', 'info', 'legacy', 'Weapon requirement is text only; use a weapon condition where the requirement changes behavior.', a.weaponRequirements, 'wr');
  return out;
}

/** Attribute modifiers whose attribute has no numeric support (for the Balance Lab list). */
export function unsupportedAttributes(effects: Effect[]): string[] {
  return effects.map(readAttributeEffect).filter((x) => x?.def?.analysis === 'unsupported').map((x) => x!.def!.label);
}

export { PERMANENT_LIFETIMES, ATTRIBUTE_DEF };
