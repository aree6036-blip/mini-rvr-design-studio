/**
 * Design validation and balance warnings (DS-04 §11.6, DS-09 §16.4-16.5).
 * Warnings inform; they never block saving experimental drafts.
 */
import type { Ability, BalanceTarget, ClassDesign, Id, Passive, PlayerBuild, WarningAcknowledgement, WeaponSet } from './types';
import { BASE_ABILITY_SLOTS, MASTERY_NODE_LAYOUT, WEAPON_ABILITY_SLOTS } from './types';
import { effectDef, effectQuantity, effectText } from './effects';
import { isSet, qv } from './quantity';
import type { AbilityAnalysis } from './balance';
import { buildIssues } from './mastery';
import { validateAbilityMechanics, validatePassiveMechanics } from './mechanicsValidation';

export type Severity = 'error' | 'warning' | 'info';
/** Schema 2: what kind of problem a warning is (see mechanicsValidation.ts). Absent = general. */
export type WarningCategory = 'invalid' | 'incomplete' | 'design' | 'unsupported' | 'discrepancy' | 'legacy';
export const WARNING_CATEGORY_LABELS: Record<WarningCategory, string> = {
  invalid: 'Invalid data',
  incomplete: 'Incomplete draft',
  design: 'Design warning',
  unsupported: 'Unsupported calculation',
  discrepancy: 'Description vs structure',
  legacy: 'Legacy ambiguity',
};

export interface DesignWarning {
  entityId: Id;
  entityKind: 'ability' | 'passive' | 'class' | 'weapon' | 'build';
  code: string;
  /** Distinguishes multiple warnings with the same code on one entity. */
  detailKey: string;
  severity: Severity;
  message: string;
  /** Hash of the relevant inputs; acknowledgement is invalidated when this changes. */
  inputsHash: string;
  category?: WarningCategory;
}

export const warningKey = (w: Pick<DesignWarning, 'entityId' | 'code' | 'detailKey'>) => `${w.entityId}|${w.code}|${w.detailKey}`;

/** Small, stable, non-cryptographic hash (FNV-1a) for change detection. */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .filter((k) => o[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`;
}

const hashOf = (v: unknown) => fnv1a(stableStringify(v));

function w(entityId: Id, entityKind: DesignWarning['entityKind'], code: string, severity: Severity, message: string, inputs: unknown, detailKey = ''): DesignWarning {
  return { entityId, entityKind, code, detailKey, severity, message, inputsHash: hashOf(inputs) };
}

const PERCENT_KEYS = new Set(['percent', 'critChance', 'critDamage', 'conditionChance']);
/** Schema-2 parameters that are only needed for specific policies (validated by mechanicsValidation). */
const OPTIONAL_PARAM = new Set(['maxCapacity', 'maxCount', 'minDuration']);

export function validateAbility(a: Ability, allAbilityIds?: Set<Id>, ctx?: { abilities?: Map<Id, Ability>; weapons?: Map<Id, WeaponSet> }): DesignWarning[] {
  const out: DesignWarning[] = [];
  const W = (code: string, sev: Severity, msg: string, inputs: unknown, key = '') => out.push(w(a.id, 'ability', code, sev, msg, inputs, key));
  if (!a.name.trim()) W('missing_name', 'error', 'Ability has no name.', a.name);
  if (a.cooldown.status === 'unknown') W('missing_cooldown', 'warning', 'Cooldown is unknown.', a.cooldown);
  if (a.activation === 'cast' && a.castTime.status !== 'set') W('missing_cast_time', 'warning', 'Cast ability without a cast time.', a.castTime);
  if (a.activation === 'channel' && a.channelDuration.status !== 'set') W('missing_channel', 'warning', 'Channel ability without a channel duration.', a.channelDuration);
  if (a.targetType !== 'self' && a.targetType !== 'none' && a.range.status === 'unknown') W('missing_range', 'warning', 'Range is unknown.', a.range);
  if (a.resourceCost.status === 'unknown') W('missing_resource_cost', 'info', 'Resource cost is unknown.', a.resourceCost);
  for (const [k, qv0] of [['cooldown', a.cooldown], ['castTime', a.castTime], ['channelDuration', a.channelDuration], ['range', a.range], ['areaRadius', a.areaRadius], ['maxTargets', a.maxTargets], ['charges', a.charges]] as const) {
    if (isSet(qv0) && qv0.value < 0) W('negative_value', 'error', `${k} is negative.`, qv0, k);
  }
  if (isSet(a.resourceCost) && a.resourceCost.value < 0) W('invalid_resource_cost', 'error', 'Resource cost is negative. Use resource generation instead.', a.resourceCost);
  if (isSet(a.minRange) && isSet(a.range) && a.minRange.value > a.range.value) W('min_range', 'error', 'Minimum range exceeds range.', [a.minRange, a.range]);
  if (isSet(a.coneAngle) && (a.coneAngle.value <= 0 || a.coneAngle.value > 360)) W('cone_angle', 'error', 'Cone angle must be between 0 and 360 degrees.', a.coneAngle);
  if (a.effects.length === 0) W('no_effects', 'info', 'Ability has no effect components.', a.effects.length);
  for (const e of a.effects) {
    const def = effectDef(e.type);
    if (!def) {
      W('unknown_effect', 'error', `Unknown effect type "${e.type}".`, e, e.id);
      continue;
    }
    if (def.balance === 'descriptive') {
      W('unsupported_custom', 'info', `Custom effect not included in numerical estimates: ${effectText(e, 'text') || '(no description)'}`, e, e.id);
      if (!effectText(e, 'text').trim()) W('empty_custom', 'warning', 'Custom effect has no description.', e, `${e.id}-text`);
    }
    for (const p of def.params) {
      if (p.kind !== 'quantity') continue;
      const v = effectQuantity(e, p.key);
      if (!v) continue;
      if (v.status === 'unknown' && def.balance === 'numeric' && !p.label.includes('optional') && p.key !== 'maxStacks' && p.key !== 'hits' && !OPTIONAL_PARAM.has(p.key) && !(p.key === 'duration' && e.lifetime && e.lifetime !== 'fixed'))
        W('missing_effect_value', 'warning', `${def.label}: ${p.label} is unknown.`, v, `${e.id}.${p.key}`);
      if (isSet(v) && v.value < 0) W('negative_effect_value', 'error', `${def.label}: ${p.label} is negative.`, v, `${e.id}.${p.key}`);
      if (isSet(v) && PERCENT_KEYS.has(p.key) && v.value > 100 && ['damage_mitigation', 'slow', 'evasion', 'block_enhancement', 'parry_enhancement', 'damage_interception', 'conditional_damage'].includes(e.type))
        W('percent_over_100', 'error', `${def.label}: ${p.label} exceeds 100%.`, v, `${e.id}.${p.key}`);
    }
    if (e.type === 'damage_mitigation' && isSet(effectQuantity(e, 'percent')) && (effectQuantity(e, 'percent')!.value ?? 0) >= 100)
      W('full_mitigation', 'warning', 'Mitigation of 100% or more is effectively invulnerability.', e, e.id);
    if ((e.type === 'damage_over_time' || e.type === 'heal_over_time' || e.type === 'persistent_area') && isSet(effectQuantity(e, 'tickInterval')) && (effectQuantity(e, 'tickInterval')!.value ?? 0) <= 0)
      W('tick_interval', 'error', `${def.label}: tick interval must be greater than 0.`, e, e.id);
  }
  const cdv = qv(a.cooldown);
  for (const e of a.effects) {
    if (e.type === 'invulnerability' || e.type === 'cc_immunity') {
      const d = qv(effectQuantity(e, 'duration'));
      if (d !== null && cdv !== null && d >= cdv) W('permanent_immunity', 'warning', `${effectDef(e.type)?.label}: duration ≥ cooldown allows permanent uptime.`, [d, cdv], e.id);
    }
  }
  if (allAbilityIds) void allAbilityIds;
  out.push(...validateAbilityMechanics(a, ctx?.abilities, ctx?.weapons));
  return out;
}

export function validatePassive(p: Passive, abilities: Map<Id, Ability>, weapons?: Map<Id, WeaponSet>): DesignWarning[] {
  const out: DesignWarning[] = [];
  const W = (code: string, sev: Severity, msg: string, inputs: unknown, key = '') => out.push(w(p.id, 'passive', code, sev, msg, inputs, key));
  if (!p.name.trim()) W('missing_name', 'error', 'Passive has no name.', p.name);
  if (p.rules.length === 0) W('no_rules', 'warning', 'Passive has no rules.', 0);
  for (const r of p.rules) {
    const t = r.trigger;
    const rest = r.restrictions;
    if (t.type === 'use_ability' && t.abilityIds.length === 0) W('trigger_missing_ability', 'warning', 'Trigger "use a selected ability" has no ability selected.', t, r.id);
    for (const id of t.abilityIds) if (!abilities.has(id)) W('missing_ability_ref', 'error', 'Trigger references an ability that does not exist.', id, `${r.id}.${id}`);
    if (t.type === 'use_ability_category' && !t.abilityCategory) W('trigger_missing_category', 'warning', 'Trigger has no ability category.', t, r.id);
    if ((t.type === 'health_threshold' || t.type === 'resource_threshold') && !isSet(t.threshold)) W('missing_threshold', 'warning', 'Threshold trigger without a threshold value.', t.threshold, r.id);
    if (t.type === 'custom' && !t.text.trim()) W('empty_custom_trigger', 'warning', 'Custom trigger has no description.', t, r.id);
    const prob = rest.probability;
    if (isSet(prob) && (prob.value < 0 || prob.value > 100)) W('invalid_probability', 'error', `Activation probability ${prob.value}% is outside 0-100%.`, prob, r.id);
    if (isSet(prob) && prob.value === 0) W('zero_probability', 'warning', 'Activation probability is 0%: the rule never activates.', prob, r.id);
    if (isSet(rest.internalCooldown) && rest.internalCooldown.value < 0) W('invalid_icd', 'error', 'Internal cooldown is negative.', rest.internalCooldown, r.id);
    if (isSet(rest.duration) && rest.duration.value < 0) W('invalid_duration', 'error', 'Duration is negative.', rest.duration, r.id);
    if (rest.stacking === 'unbounded' || ((rest.stacking === 'intensity' || rest.stacking === 'independent') && !isSet(rest.maxStacks)))
      W('unbounded_stacking', 'warning', 'Stacking has no maximum: potentially unbounded.', rest, r.id);
    const reactive = t.type !== 'always' && t.type !== 'enter_combat' && t.type !== 'leave_combat' && t.type !== 'equip_weapon';
    const noIcd = !isSet(rest.internalCooldown) || rest.internalCooldown.value === 0;
    // Trigger loop heuristics: an effect of the rule can produce its own trigger.
    const producesTrigger = (
      { deal_damage: ['direct_damage', 'damage_over_time', 'area_damage', 'conditional_damage'], successful_attack: ['direct_damage', 'area_damage'], heal_ally: ['direct_heal', 'heal_over_time', 'area_heal'], receive_healing: ['direct_heal', 'heal_over_time', 'area_heal', 'self_heal'], apply_cc: ['stun', 'knockdown', 'knockback', 'root', 'silence', 'fear', 'stagger', 'disarm', 'slow'], interrupt_enemy: ['interrupt'] } as Record<string, string[]>
    )[t.type];
    if (producesTrigger && r.effects.some((e) => producesTrigger.includes(e.type)) && !rest.preventRecursion && noIcd)
      W('trigger_loop', 'warning', 'An effect of this rule can re-trigger the rule without an internal cooldown or recursion guard.', r, r.id);
    if (reactive && noIcd && isSet(prob) && prob.value >= 100 && r.effects.length > 0) W('no_icd', 'info', 'Reactive rule with 100% chance and no internal cooldown.', rest, r.id);
    if (r.effects.length === 0 && r.modifiers.length === 0) W('empty_rule', 'warning', 'Rule has no effects or modifiers.', r, r.id);
    if (r.conditions.length > 1 && !r.conditionLogic) W('condition_logic', 'warning', 'Multiple conditions without AND/OR logic.', r.conditions, r.id);
    for (const c of r.conditions) if (c.type === 'custom' && !c.text.trim()) W('empty_custom_condition', 'warning', 'Custom condition has no description.', c, c.id);
    for (const e of r.effects) {
      const def = effectDef(e.type);
      if (def?.balance === 'descriptive') W('unsupported_custom', 'info', `Custom effect not included in numerical estimates: ${effectText(e, 'text') || '(no description)'}`, e, e.id);
      if (def) for (const prm of def.params) {
        const v = effectQuantity(e, prm.key);
        if (prm.kind === 'quantity' && v && v.status === 'unknown' && def.balance === 'numeric' && prm.key !== 'maxStacks' && prm.key !== 'hits' && !OPTIONAL_PARAM.has(prm.key) && !(prm.key === 'duration' && (isSet(rest.duration) || (e.lifetime && e.lifetime !== 'fixed'))))
          W('missing_effect_value', 'warning', `${def.label}: ${prm.label} is unknown.`, v, `${e.id}.${prm.key}`);
      }
      if ((e.type === 'invulnerability' || e.type === 'cc_immunity') && t.type === 'always') W('permanent_immunity', 'warning', `${def?.label} on an always-active passive is permanent immunity.`, e, e.id);
      if ((e.type === 'invulnerability' || e.type === 'cc_immunity') && reactive && isSet(rest.duration) && isSet(rest.internalCooldown) && rest.duration.value >= rest.internalCooldown.value)
        W('permanent_immunity', 'warning', `${def?.label}: duration ≥ internal cooldown can produce permanent immunity.`, [rest.duration, rest.internalCooldown], e.id);
      if ((e.type === 'invulnerability' || e.type === 'cc_immunity') && reactive && noIcd) W('permanent_immunity', 'warning', `${def?.label} on a reactive rule without an internal cooldown may approach permanent immunity.`, rest, `${e.id}-noicd`);
    }
    const textProps = new Map<string, number>();
    for (const m of r.modifiers) {
      if (m.scope === 'specific') {
        if (m.targetAbilityIds.length === 0) W('modifier_no_target', 'warning', 'Ability modifier has no target ability.', m, m.id);
        for (const id of m.targetAbilityIds) if (!abilities.has(id)) W('missing_ability_ref', 'error', 'Modifier references an ability that does not exist.', id, `${m.id}.${id}`);
      }
      if (m.scope === 'category' && !m.targetCategory) W('modifier_no_category', 'warning', 'Category modifier without a category.', m, m.id);
      if (['add', 'percent', 'set', 'multiply'].includes(m.operation) && !['add_effect', 'remove_effect', 'replace_effect', 'targeting', 'behavior', 'weapon_requirements', 'activation'].includes(m.property) && !isSet(m.value))
        W('modifier_missing_value', 'warning', `Modifier on ${m.property} has no numeric value.`, m, m.id);
      if ((m.property === 'effect_magnitude' || m.property === 'remove_effect') && m.scope === 'specific') {
        const tgt = abilities.get(m.targetAbilityIds[0] ?? '');
        if (tgt && !tgt.effects.some((e) => e.id === m.effectId)) W('modifier_missing_effect', 'error', `Modifier references an effect that does not exist on ${tgt.name}.`, m, m.id);
      }
      if (m.property === 'add_effect' && !m.addedEffect) W('modifier_missing_effect', 'warning', 'Add-effect modifier has no effect defined.', m, m.id);
      if (['targeting', 'behavior', 'weapon_requirements'].includes(m.property)) {
        const k = `${m.property}|${m.targetAbilityIds.join(',')}`;
        textProps.set(k, (textProps.get(k) ?? 0) + 1);
      }
      if (m.property === 'cooldown' && m.operation === 'percent' && isSet(m.value) && m.value.value <= -100) W('modifier_extreme', 'error', 'Cooldown reduction of 100% or more removes the cooldown entirely.', m, m.id);
    }
    for (const [k, n] of textProps) if (n > 1) W('conflicting_replacement', 'warning', `Multiple modifiers replace ${k.split('|')[0]} behavior on the same abilities.`, k, k);
  }
  out.push(...validatePassiveMechanics(p, abilities, weapons));
  return out;
}

/** Cross-passive conflicts for a class or build: several "set" modifiers on the same ability property. */
export function modifierConflicts(passives: Passive[]): DesignWarning[] {
  const seen = new Map<string, { passiveIds: Set<string>; values: Set<number | string> }>();
  for (const p of passives)
    for (const r of p.rules)
      for (const m of r.modifiers) {
        if (m.operation !== 'set' && m.operation !== 'text') continue;
        for (const id of m.scope === 'specific' ? m.targetAbilityIds : [`*${m.scope}:${m.targetCategory ?? ''}`]) {
          const key = `${id}|${m.property}`;
          const s = seen.get(key) ?? { passiveIds: new Set(), values: new Set() };
          s.passiveIds.add(p.id);
          s.values.add(m.operation === 'text' ? m.text : m.value.value ?? 'unknown');
          seen.set(key, s);
        }
      }
  const out: DesignWarning[] = [];
  for (const [key, s] of seen)
    if (s.passiveIds.size > 1 && s.values.size > 1)
      for (const pid of s.passiveIds)
        out.push(w(pid, 'passive', 'conflicting_modifiers', 'warning', `Several passives set ${key.split('|')[1]} on the same ability with different values.`, [...s.values], key));
  return out;
}

export function validateClass(c: ClassDesign, abilities: Map<Id, Ability>, passives: Map<Id, Passive>, weapons: WeaponSet[]): DesignWarning[] {
  const out: DesignWarning[] = [];
  const W = (code: string, sev: Severity, msg: string, inputs: unknown, key = '') => out.push(w(c.id, 'class', code, sev, msg, inputs, key));
  if (!c.name.trim()) W('missing_name', 'error', 'Class has no name.', c.name);
  if (c.baseAbilityIds.length !== BASE_ABILITY_SLOTS) W('slot_count', 'error', `Class must have ${BASE_ABILITY_SLOTS} base ability slots.`, c.baseAbilityIds.length);
  const filled = c.baseAbilityIds.filter(Boolean);
  if (filled.length < BASE_ABILITY_SLOTS) W('incomplete_base', 'info', `${BASE_ABILITY_SLOTS - filled.length} of ${BASE_ABILITY_SLOTS} base ability slots are empty.`, c.baseAbilityIds);
  const dup = filled.filter((id, i) => filled.indexOf(id) !== i);
  if (dup.length) W('duplicate_base', 'warning', 'The same ability appears in more than one base slot.', dup);
  c.baseAbilityIds.forEach((id, i) => {
    if (!id) return;
    const a = abilities.get(id);
    if (!a) W('missing_ref', 'error', `Base slot ${i + 1} references a missing ability.`, id, `base${i}`);
    else if (a.archived) W('archived_ref', 'warning', `Base slot ${i + 1} uses archived ability "${a.name}".`, id, `base${i}`);
  });
  if (c.masteryPaths.length !== 3) W('path_count', 'error', 'Class must have three mastery paths.', c.masteryPaths.length);
  const usedInMastery: string[] = [];
  c.masteryPaths.forEach((p, pi) => {
    if (p.nodes.length !== MASTERY_NODE_LAYOUT.length) W('node_count', 'error', `${p.name}: must have ${MASTERY_NODE_LAYOUT.length} nodes.`, p.nodes.length, p.id);
    p.nodes.forEach((n, ni) => {
      const layout = MASTERY_NODE_LAYOUT[ni];
      if (layout && (n.rank !== layout.rank || n.slotType !== layout.slotType)) W('node_layout', 'error', `${p.name}: node ${ni + 1} does not match the approved rank structure.`, n, `${p.id}.${ni}`);
      if (!n.refId) {
        W('empty_node', 'info', `${p.name || `Path ${pi + 1}`}: rank ${n.rank} ${n.slotType} node is empty.`, n, `${p.id}.${n.rank}`);
        return;
      }
      usedInMastery.push(n.refId);
      if (n.slotType === 'active') {
        const a = abilities.get(n.refId);
        if (!a) W(passives.has(n.refId) ? 'wrong_node_type' : 'missing_ref', 'error', passives.has(n.refId) ? `${p.name}: a passive occupies active node rank ${n.rank}.` : `${p.name}: rank ${n.rank} references a missing ability.`, n, `${p.id}.${n.rank}`);
      } else {
        const ps = passives.get(n.refId);
        if (!ps) W(abilities.has(n.refId) ? 'wrong_node_type' : 'missing_ref', 'error', abilities.has(n.refId) ? `${p.name}: an active ability occupies passive node rank ${n.rank}.` : `${p.name}: rank ${n.rank} references a missing passive.`, n, `${p.id}.${n.rank}`);
      }
    });
  });
  const dupM = usedInMastery.filter((id, i) => usedInMastery.indexOf(id) !== i);
  if (dupM.length) W('duplicate_mastery', 'warning', 'The same definition appears in more than one mastery node.', dupM);
  const overlap = usedInMastery.filter((id) => filled.includes(id));
  if (overlap.length) W('base_and_mastery', 'warning', 'An ability is both a base ability and a mastery ability.', overlap);
  const compatible = weapons.filter((wp) => wp.compatibleClassIds.includes(c.id) && !wp.archived);
  if (compatible.length === 0) W('no_weapons', 'info', 'No compatible weapon sets.', compatible.length);
  // Modifiers in class passives pointing to abilities not in this class or its weapons
  const reachable = new Set<string>([...filled.filter((x): x is string => !!x), ...usedInMastery, ...compatible.flatMap((x) => x.abilityIds.filter((y): y is string => !!y))]);
  for (const pid of usedInMastery) {
    const ps = passives.get(pid);
    if (!ps) continue;
    for (const r of ps.rules)
      for (const m of r.modifiers)
        if (m.scope === 'specific')
          for (const aid of m.targetAbilityIds)
            if (abilities.has(aid) && !reachable.has(aid))
              W('inactive_modifier', 'warning', `"${ps.name}" modifies "${abilities.get(aid)!.name}", which this class cannot use (inactive modifier).`, [pid, aid], `${pid}.${aid}`);
  }
  const masteryPassives = usedInMastery.map((id) => passives.get(id)).filter((x): x is Passive => !!x);
  out.push(...modifierConflicts(masteryPassives).map((x) => ({ ...x, entityId: c.id, entityKind: 'class' as const })));
  return out;
}

export function validateWeapon(wp: WeaponSet, abilities: Map<Id, Ability>, classIds: Set<Id>): DesignWarning[] {
  const out: DesignWarning[] = [];
  const W = (code: string, sev: Severity, msg: string, inputs: unknown, key = '') => out.push(w(wp.id, 'weapon', code, sev, msg, inputs, key));
  if (!wp.name.trim()) W('missing_name', 'error', 'Weapon set has no name.', wp.name);
  if (wp.abilityIds.length !== WEAPON_ABILITY_SLOTS) W('slot_count', 'error', `Weapon sets have ${WEAPON_ABILITY_SLOTS} ability slots.`, wp.abilityIds.length);
  const empty = wp.abilityIds.filter((x) => !x).length;
  if (empty) W('empty_slots', 'info', `${empty} weapon ability slot(s) empty.`, wp.abilityIds);
  wp.abilityIds.forEach((id, i) => {
    if (id && !abilities.has(id)) W('missing_ref', 'error', `Slot ${i + 1} references a missing ability.`, id, `s${i}`);
  });
  for (const cid of wp.compatibleClassIds) if (!classIds.has(cid)) W('missing_class', 'warning', 'Compatible class no longer exists.', cid, cid);
  if (wp.baseDamage.status === 'unknown') W('missing_base_damage', 'info', 'Base damage unknown.', wp.baseDamage);
  if (isSet(wp.attackInterval) && wp.attackInterval.value <= 0) W('invalid_interval', 'error', 'Attack interval must be greater than 0.', wp.attackInterval);
  if (wp.attackInterval.status === 'unknown') W('missing_interval', 'info', 'Auto-attack interval unknown.', wp.attackInterval);
  return out;
}

export function validateBuild(b: PlayerBuild, cls: ClassDesign | undefined, weapons: Map<Id, WeaponSet>): DesignWarning[] {
  return buildIssues(b, cls, weapons).map((i) => w(b.id, 'build', i.code, i.severity, i.message, b, i.message));
}

/** Balance-target checks for one ability analysis. */
export function checkTargets(a: Ability, analysis: AbilityAnalysis, targets: BalanceTarget[], ctx: { archetype?: string | null; capstone?: boolean }): DesignWarning[] {
  const out: DesignWarning[] = [];
  const map: Record<string, string> = {
    damage_per_use: 'damage_per_use',
    damage_per_cooldown_second: 'damage_per_cooldown_second',
    healing_per_use: 'healing_per_use',
    healing_per_cooldown_second: 'healing_per_cooldown_second',
    mitigation_percent: 'mitigation_percent',
    barrier_amount: 'barrier_amount',
    control_duration: 'control_duration',
    control_uptime: 'control_uptime',
    effect_uptime: 'effect_uptime',
    resource_cost: 'resource_cost',
    max_targets: 'max_targets',
    cooldown: 'cooldown',
  };
  for (const t of targets) {
    if (!t.enabled) continue;
    if (t.scope.kind === 'category' && a.category !== t.scope.category) continue;
    if (t.scope.kind === 'archetype' && (ctx.archetype ?? a.primaryArchetype) !== t.scope.archetype) continue;
    if (t.scope.kind === 'capstone' && !ctx.capstone) continue;
    const m = analysis.metrics.find((x) => x.key === map[t.metric]);
    if (!m || m.value === null) continue;
    const excessive = (lbl: string) => (t.metric.startsWith('damage') ? `Excessive damage: ${lbl}` : t.metric.startsWith('healing') ? `Excessive healing: ${lbl}` : t.metric.includes('control') ? `Excessive crowd control: ${lbl}` : t.metric.includes('uptime') ? `Excessive uptime: ${lbl}` : t.metric === 'mitigation_percent' ? `Excessive mitigation: ${lbl}` : lbl);
    if (t.max !== null && m.value > t.max)
      out.push(w(a.id, 'ability', 'target_above_max', 'warning', excessive(`${m.label} ${m.value.toFixed(1)} is above the target maximum ${t.max} (${t.label}).`), [m.value, t], t.id));
    if (t.min !== null && m.value < t.min)
      out.push(w(a.id, 'ability', 'target_below_min', 'warning', `${m.label} ${m.value.toFixed(1)} is below the target minimum ${t.min} (${t.label}).`, [m.value, t], t.id));
  }
  return out;
}

/** Apply acknowledgements: a warning is hidden only if acknowledged with the same inputs hash. */
export function partitionWarnings(warnings: DesignWarning[], acks: Map<string, WarningAcknowledgement>) {
  const open: DesignWarning[] = [];
  const acknowledged: { warning: DesignWarning; ack: WarningAcknowledgement }[] = [];
  for (const x of warnings) {
    const ack = acks.get(warningKey(x));
    if (ack && ack.inputsHash === x.inputsHash) acknowledged.push({ warning: x, ack });
    else open.push(x);
  }
  return { open, acknowledged };
}
