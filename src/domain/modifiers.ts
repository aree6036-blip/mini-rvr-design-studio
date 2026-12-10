/**
 * Ability modifier application (DS-04 §11.5, extended by CME-03 in schema 2).
 *
 * Ordering and stacking assumptions (documented in ARCHITECTURE.md and COMBAT_MECHANICS_REFERENCE.md):
 *  1. `set` operations replace the base value. If several different `set` values target the
 *     same property, the result is flagged as a conflict and the last one (passive order) wins.
 *  2. `add` operations are summed and added.
 *  3. `percent` operations are summed (additively) and applied once as a multiplier.
 *  4. `multiply` operations (schema 2) are multiplied together and applied last:
 *        final = (base_or_set + Σadd) × (1 + Σpercent / 100) × Πmultiply
 *  5. Results are clamped at 0 for non-negative properties and flagged when clamping occurred.
 *  6. Unknown base values stay unknown for `add`/`percent`/`multiply`; only `set` can produce a value.
 *  7. Text operations (targeting, activation, behavior, weapon requirements) are listed, never
 *     interpreted. More than one replacement on the same text property is flagged as a conflict.
 *  8. Effect-level changes: when `effectId` is set, damage/healing/barrier/duration/tick/stack
 *     changes apply ONLY to that effect (stable id); a missing effect id is reported.
 *  9. Structural changes run after numeric ones, in modifier order: remove → replace → add.
 * Modifiers from rules whose trigger is not `always` or that carry conditions are "conditional".
 * With a ConditionContext (Player Preview / Balance Lab), structurally checkable conditions
 * (weapon wielded, weapon in loadout, ability equipped) are evaluated: false → the modifier is
 * listed as INACTIVE with the reason and not applied; true → applied as active. Disabled
 * modifiers (`enabled: false`) are never applied. The original ability is never mutated.
 */
import type { Ability, AbilityModifier, Effect, Id, ModifierProperty, Passive, PassiveRule, Quantity } from './types';
import { effectQuantity } from './effects';
import { isSet } from './quantity';
import { MODIFIER_PROP, evaluateConditions, type ConditionContext } from './mechanics';

export interface AppliedModifier {
  passiveId: Id;
  passiveName: string;
  ruleId: Id;
  modifier: AbilityModifier;
  conditional: boolean;
}

export interface InactiveModifier extends AppliedModifier {
  reason: string;
}

export interface ModificationResult {
  original: Ability;
  modified: Ability;
  applied: AppliedModifier[];
  /** Modifiers that target the ability but are not applied (disabled, or a condition is false). */
  inactive: InactiveModifier[];
  conflicts: string[];
  notes: string[];
}

export function modifierTargets(mod: AbilityModifier, ability: Ability): boolean {
  switch (mod.scope) {
    case 'specific':
      return mod.targetAbilityIds.includes(ability.id);
    case 'category':
      return !!mod.targetCategory && ability.category === mod.targetCategory;
    case 'weapon_abilities':
      return ability.category === 'weapon';
    case 'all_abilities':
      return true;
    default:
      return false;
  }
}

export function ruleIsConditional(rule: PassiveRule): boolean {
  return rule.trigger.type !== 'always' || rule.conditions.length > 0;
}

export function modifierIsConditional(rule: PassiveRule, m: AbilityModifier): boolean {
  return ruleIsConditional(rule) || (m.conditions?.length ?? 0) > 0;
}

export function collectModifiers(ability: Ability, passives: Passive[]): AppliedModifier[] {
  const out: AppliedModifier[] = [];
  for (const p of passives) {
    for (const rule of p.rules) {
      for (const m of rule.modifiers) {
        if (modifierTargets(m, ability)) out.push({ passiveId: p.id, passiveName: p.name, ruleId: rule.id, modifier: m, conditional: modifierIsConditional(rule, m) });
      }
    }
  }
  return out;
}

interface Accum {
  sets: number[];
  add: number;
  pct: number;
  mul: number;
  unknownMagnitude: boolean;
}

function emptyAccum(): Accum {
  return { sets: [], add: 0, pct: 0, mul: 1, unknownMagnitude: false };
}

function accumulate(acc: Accum, m: AbilityModifier) {
  if (!isSet(m.value)) {
    acc.unknownMagnitude = true;
    return;
  }
  if (m.operation === 'set') acc.sets.push(m.value.value);
  else if (m.operation === 'add') acc.add += m.value.value;
  else if (m.operation === 'percent') acc.pct += m.value.value;
  else if (m.operation === 'multiply') acc.mul *= m.value.value;
}

export function applyAccum(base: Quantity, acc: Accum, label: string, conflicts: string[], notes: string[]): Quantity {
  if (acc.sets.length > 1 && new Set(acc.sets).size > 1) conflicts.push(`${label}: ${acc.sets.length} conflicting "set" modifiers (${acc.sets.join(', ')}); last one used.`);
  if (acc.unknownMagnitude) notes.push(`${label}: a modifier has an unknown magnitude and was not applied.`);
  const hasChange = acc.sets.length > 0 || acc.add !== 0 || acc.pct !== 0 || acc.mul !== 1;
  if (!hasChange) return base;
  let v: number | null = acc.sets.length ? acc.sets[acc.sets.length - 1]! : isSet(base) ? base.value : null;
  if (v === null) {
    notes.push(`${label}: base value unknown, modified value is unknown.`);
    return { ...base, value: null, status: 'unknown' };
  }
  v = (v + acc.add) * (1 + acc.pct / 100) * acc.mul;
  if (v < 0) {
    conflicts.push(`${label}: modifiers reduce the value below zero; clamped to 0.`);
    v = 0;
  }
  return { ...base, value: v, status: 'set' };
}

function magnitudeKey(e: Effect): string | null {
  for (const k of ['amount', 'amountPerTick', 'percent', 'value', 'duration', 'distance', 'magnitude']) if (effectQuantity(e, k)) return k;
  return null;
}

/** Split targeting modifiers into applied and inactive (disabled / condition false). */
export function partitionModifiers(ability: Ability, passives: Passive[], includeConditional: boolean, ctx?: ConditionContext, weaponName?: (id: Id) => string): { applied: AppliedModifier[]; inactive: InactiveModifier[] } {
  const applied: AppliedModifier[] = [];
  const inactive: InactiveModifier[] = [];
  const ruleById = new Map(passives.flatMap((p) => p.rules.map((r) => [r.id, r] as const)));
  for (const a of collectModifiers(ability, passives)) {
    if (a.modifier.enabled === false) {
      inactive.push({ ...a, reason: 'Modifier disabled.' });
      continue;
    }
    const rule = ruleById.get(a.ruleId)!;
    let conditional = a.conditional;
    if (ctx) {
      const rc = evaluateConditions(rule.conditions, rule.conditionLogic, ctx, weaponName);
      const mc = evaluateConditions(a.modifier.conditions, a.modifier.conditionLogic, ctx, weaponName);
      if (rc.value === 'false' || mc.value === 'false') {
        inactive.push({ ...a, reason: [...rc.reasons, ...mc.reasons].filter((r) => r.startsWith('Inactive')).join(' ') || 'A condition is false.' });
        continue;
      }
      conditional = rule.trigger.type !== 'always' || rc.value === 'unknown' || mc.value === 'unknown';
    }
    if (!includeConditional && conditional) continue;
    applied.push({ ...a, conditional });
  }
  return { applied, inactive };
}

/**
 * Apply modifiers from the given (enabled) passives to an ability. Pure; never mutates inputs.
 * `includeConditional` controls whether conditional modifiers are applied. `ctx` evaluates
 * weapon/ability conditions (see header).
 */
export function applyModifiers(ability: Ability, passives: Passive[], includeConditional = true, ctx?: ConditionContext, weaponName?: (id: Id) => string): ModificationResult {
  const { applied, inactive } = partitionModifiers(ability, passives, includeConditional, ctx, weaponName);
  const conflicts: string[] = [];
  const notes: string[] = [];
  const modified: Ability = structuredClone(ability);

  const byProp = new Map<ModifierProperty, AppliedModifier[]>();
  for (const a of applied) {
    const list = byProp.get(a.modifier.property) ?? [];
    list.push(a);
    byProp.set(a.modifier.property, list);
  }

  const structural: AppliedModifier[] = [];
  for (const [prop, list] of byProp) {
    const def = MODIFIER_PROP.get(prop);
    if (!def) continue;
    if (def.kind === 'numeric_field' && def.field) {
      const acc = emptyAccum();
      list.forEach((a) => accumulate(acc, a.modifier));
      (modified as unknown as Record<string, Quantity>)[def.field] = applyAccum(ability[def.field] as Quantity, acc, prop, conflicts, notes);
      continue;
    }
    if (prop === 'effect_magnitude') {
      for (const a of list) {
        const idx = modified.effects.findIndex((e) => e.id === a.modifier.effectId);
        if (idx < 0) {
          conflicts.push(`${a.passiveName}: modifies an effect that does not exist on ${ability.name}.`);
          continue;
        }
        const e = modified.effects[idx]!;
        const k = magnitudeKey(e);
        if (!k) continue;
        const acc = emptyAccum();
        accumulate(acc, a.modifier);
        modified.effects[idx] = { ...e, params: { ...e.params, [k]: applyAccum(effectQuantity(e, k)!, acc, `effect ${e.type}`, conflicts, notes) } };
      }
      continue;
    }
    if (def.kind === 'effect_param' && def.paramKeys) {
      // Group by targeted effect: modifiers without effectId apply to every eligible effect.
      const general = list.filter((a) => !a.modifier.effectId);
      const specific = list.filter((a) => a.modifier.effectId);
      for (const a of specific) if (!modified.effects.some((e) => e.id === a.modifier.effectId)) conflicts.push(`${a.passiveName}: ${def.label.toLowerCase()} change references an effect that does not exist on ${ability.name}.`);
      modified.effects = modified.effects.map((e) => {
        if (def.effectTypes && !def.effectTypes.has(e.type)) return e;
        const mine = [...general, ...specific.filter((a) => a.modifier.effectId === e.id)];
        if (!mine.length) return e;
        const acc = emptyAccum();
        mine.forEach((a) => accumulate(acc, a.modifier));
        const params = { ...e.params };
        for (const k of def.paramKeys!) {
          const qv0 = effectQuantity(e, k);
          if (qv0) params[k] = applyAccum(qv0, acc, `${prop} (${e.type})`, conflicts, notes);
        }
        return { ...e, params };
      });
      continue;
    }
    if (def.kind === 'effect_struct') {
      structural.push(...list);
      continue;
    }
    // Text properties: targeting, activation, behavior, weapon_requirements
    const replacements = list.filter((a) => a.modifier.operation === 'set' || a.modifier.operation === 'text');
    if (replacements.length > 1) conflicts.push(`${prop}: ${replacements.length} passives change ${def.label.toLowerCase()}; behavior is ambiguous.`);
    for (const a of list) notes.push(`${a.passiveName} changes ${def.label.toLowerCase()}: ${a.modifier.text || '(no description)'}`);
    if (prop === 'weapon_requirements' && replacements.length) modified.weaponRequirements = replacements[replacements.length - 1]!.modifier.text;
  }

  const order: Record<string, number> = { remove_effect: 0, replace_effect: 1, add_effect: 2 };
  structural.sort((a, b) => (order[a.modifier.property] ?? 9) - (order[b.modifier.property] ?? 9));
  for (const a of structural) {
    const m = a.modifier;
    if (m.property === 'remove_effect') {
      if (!modified.effects.some((e) => e.id === m.effectId)) conflicts.push(`${a.passiveName}: removes an effect that does not exist on ${ability.name}.`);
      modified.effects = modified.effects.filter((e) => e.id !== m.effectId);
    } else if (m.property === 'replace_effect') {
      const idx = modified.effects.findIndex((e) => e.id === m.effectId);
      if (idx < 0) conflicts.push(`${a.passiveName}: replaces an effect that does not exist on ${ability.name}.`);
      else if (!m.replacementEffect) notes.push(`${a.passiveName}: replacement effect not configured.`);
      else modified.effects[idx] = { ...structuredClone(m.replacementEffect), id: m.effectId! };
    } else if (m.property === 'add_effect' && m.addedEffect) {
      const added = structuredClone(m.addedEffect);
      if (a.conditional && !added.condition) added.condition = `while ${a.passiveName} applies`;
      modified.effects = [...modified.effects, added];
    }
  }

  return { original: ability, modified, applied, inactive, conflicts, notes };
}

/** Modifiers that reference abilities missing from the library, or no ability at all. */
export function danglingModifierRefs(passive: Passive, abilityIds: Set<Id>): { modifierId: Id; missing: Id[] }[] {
  const out: { modifierId: Id; missing: Id[] }[] = [];
  for (const r of passive.rules)
    for (const m of r.modifiers) {
      if (m.scope !== 'specific') continue;
      const missing = m.targetAbilityIds.filter((id) => !abilityIds.has(id));
      if (missing.length || m.targetAbilityIds.length === 0) out.push({ modifierId: m.id, missing });
    }
  return out;
}
