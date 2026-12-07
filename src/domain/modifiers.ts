/**
 * Ability modifier application (DS-04 §11.5).
 *
 * Ordering and stacking assumptions (documented in ARCHITECTURE.md):
 *  1. `set` operations replace the base value. If several different `set` values target the
 *     same property, the result is flagged as a conflict and the last one (passive order) wins.
 *  2. `add` operations are summed and added.
 *  3. `percent` operations are summed (additively) and applied once as a multiplier:
 *        final = (base_or_set + Σadd) × (1 + Σpercent / 100)
 *  4. Results are clamped at 0 for non-negative properties and flagged when clamping occurred.
 *  5. Unknown base values stay unknown for `add`/`percent`; only `set` can produce a value.
 *  6. Text operations (targeting, behavior, weapon requirements) are listed, never interpreted.
 *     More than one replacement on the same text property is flagged as a conflict.
 * Modifiers from rules whose trigger is not `always` or that carry conditions are applied
 * as "conditional": the Balance Lab shows them as values while the condition holds.
 */
import type { Ability, AbilityModifier, Effect, Id, ModifierProperty, Passive, PassiveRule, Quantity } from './types';
import { effectQuantity } from './effects';
import { isSet } from './quantity';

export interface AppliedModifier {
  passiveId: Id;
  passiveName: string;
  ruleId: Id;
  modifier: AbilityModifier;
  conditional: boolean;
}

export interface ModificationResult {
  original: Ability;
  modified: Ability;
  applied: AppliedModifier[];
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

export function collectModifiers(ability: Ability, passives: Passive[]): AppliedModifier[] {
  const out: AppliedModifier[] = [];
  for (const p of passives) {
    for (const rule of p.rules) {
      for (const m of rule.modifiers) {
        if (modifierTargets(m, ability))
          out.push({ passiveId: p.id, passiveName: p.name, ruleId: rule.id, modifier: m, conditional: ruleIsConditional(rule) });
      }
    }
  }
  return out;
}

const NUMERIC_FIELD: Partial<Record<ModifierProperty, keyof Ability>> = {
  cooldown: 'cooldown',
  cast_time: 'castTime',
  range: 'range',
  radius: 'areaRadius',
  max_targets: 'maxTargets',
  resource_cost: 'resourceCost',
};

interface Accum {
  sets: number[];
  add: number;
  pct: number;
  unknownMagnitude: boolean;
}

function emptyAccum(): Accum {
  return { sets: [], add: 0, pct: 0, unknownMagnitude: false };
}

function accumulate(acc: Accum, m: AbilityModifier) {
  if (!isSet(m.value)) {
    acc.unknownMagnitude = true;
    return;
  }
  if (m.operation === 'set') acc.sets.push(m.value.value);
  else if (m.operation === 'add') acc.add += m.value.value;
  else if (m.operation === 'percent') acc.pct += m.value.value;
}

export function applyAccum(base: Quantity, acc: Accum, label: string, conflicts: string[], notes: string[]): Quantity {
  if (acc.sets.length > 1 && new Set(acc.sets).size > 1) conflicts.push(`${label}: ${acc.sets.length} conflicting "set" modifiers (${acc.sets.join(', ')}); last one used.`);
  if (acc.unknownMagnitude) notes.push(`${label}: a modifier has an unknown magnitude and was not applied.`);
  const hasChange = acc.sets.length > 0 || acc.add !== 0 || acc.pct !== 0;
  if (!hasChange) return base;
  let v: number | null = acc.sets.length ? acc.sets[acc.sets.length - 1]! : isSet(base) ? base.value : null;
  if (v === null) {
    notes.push(`${label}: base value unknown, modified value is unknown.`);
    return { ...base, value: null, status: 'unknown' };
  }
  v = (v + acc.add) * (1 + acc.pct / 100);
  if (v < 0) {
    conflicts.push(`${label}: modifiers reduce the value below zero; clamped to 0.`);
    v = 0;
  }
  return { ...base, value: v, status: 'set' };
}

const DAMAGE_TYPES = new Set(['direct_damage', 'damage_over_time', 'area_damage', 'conditional_damage', 'structural_damage']);
const HEAL_TYPES = new Set(['direct_heal', 'heal_over_time', 'area_heal', 'self_heal']);

function magnitudeKey(e: Effect): string | null {
  for (const k of ['amount', 'amountPerTick', 'percent', 'duration', 'distance', 'magnitude']) if (effectQuantity(e, k)) return k;
  return null;
}

/**
 * Apply modifiers from the given (enabled) passives to an ability. Pure; never mutates inputs.
 * `includeConditional` controls whether conditional modifiers are applied.
 */
export function applyModifiers(ability: Ability, passives: Passive[], includeConditional = true): ModificationResult {
  const applied = collectModifiers(ability, passives).filter((a) => includeConditional || !a.conditional);
  const conflicts: string[] = [];
  const notes: string[] = [];
  const modified: Ability = structuredClone(ability);

  const byProp = new Map<ModifierProperty, AppliedModifier[]>();
  for (const a of applied) {
    const list = byProp.get(a.modifier.property) ?? [];
    list.push(a);
    byProp.set(a.modifier.property, list);
  }

  for (const [prop, list] of byProp) {
    const field = NUMERIC_FIELD[prop];
    if (field) {
      const acc = emptyAccum();
      list.forEach((a) => accumulate(acc, a.modifier));
      (modified as unknown as Record<string, Quantity>)[field] = applyAccum(ability[field] as Quantity, acc, prop, conflicts, notes);
      continue;
    }
    if (prop === 'damage' || prop === 'healing' || prop === 'duration') {
      const acc = emptyAccum();
      list.forEach((a) => accumulate(acc, a.modifier));
      const types = prop === 'damage' ? DAMAGE_TYPES : prop === 'healing' ? HEAL_TYPES : null;
      modified.effects = modified.effects.map((e) => {
        if (types && !types.has(e.type)) return e;
        const keys = prop === 'duration' ? ['duration'] : ['amount', 'amountPerTick'];
        const params = { ...e.params };
        for (const k of keys) {
          const qv = effectQuantity(e, k);
          if (qv) params[k] = applyAccum(qv, acc, `${prop} (${e.type})`, conflicts, notes);
        }
        return { ...e, params };
      });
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
    if (prop === 'add_effect') {
      for (const a of list) if (a.modifier.addedEffect) modified.effects = [...modified.effects, structuredClone(a.modifier.addedEffect)];
      continue;
    }
    if (prop === 'remove_effect') {
      for (const a of list) {
        if (!modified.effects.some((e) => e.id === a.modifier.effectId)) conflicts.push(`${a.passiveName}: removes an effect that does not exist on ${ability.name}.`);
        modified.effects = modified.effects.filter((e) => e.id !== a.modifier.effectId);
      }
      continue;
    }
    // Text properties: targeting, behavior, weapon_requirements
    const replacements = list.filter((a) => a.modifier.operation === 'set' || a.modifier.operation === 'text');
    if (replacements.length > 1) conflicts.push(`${prop}: ${replacements.length} passives change ${prop.replace('_', ' ')}; behavior is ambiguous.`);
    for (const a of list) notes.push(`${a.passiveName} changes ${prop.replace('_', ' ')}: ${a.modifier.text || '(no description)'}`);
    if (prop === 'weapon_requirements' && replacements.length) modified.weaponRequirements = replacements[replacements.length - 1]!.modifier.text;
  }

  return { original: ability, modified, applied, conflicts, notes };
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
