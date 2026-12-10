import type { Ability, Effect, Passive, PassiveCondition, PassiveRule, AbilityModifier, Id } from './types';
import { PASSIVE_CATEGORY_LABELS } from './types';
import { EFFECT_TARGET_LABELS, effectDef, effectQuantity, effectText } from './effects';
import { fmtNum, fmtQ, isSet, qv } from './quantity';
import {
  ATTRIBUTE_DEF,
  BARRIER_POLICY_LABELS,
  CC_SELECTOR_LABELS,
  MODIFIER_PROP,
  describeRecipients,
  describeWeaponFilter,
  lifetimeSummary,
  readAttributeEffect,
  triggerDef,
  type BarrierPolicy,
  type CcSelector,
} from './mechanics';
import { REFRESH_LABELS } from './types';

const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function describeEffect(e: Effect): string {
  const def = effectDef(e.type);
  if (!def) return `Unknown effect (${e.type})`;
  if (e.type === 'custom') {
    const t = effectText(e, 'text') || 'Custom effect';
    const mag = effectQuantity(e, 'magnitude');
    const d = effectQuantity(e, 'duration');
    return `${t}${mag && isSet(mag) ? ` (${fmtQ(mag)})` : ''}${d && isSet(d) ? ` for ${fmtQ(d)}` : ''}`;
  }
  const P = (k: string) => {
    const q = effectQuantity(e, k);
    return q ? fmtQ(q) : '';
  };
  const target = e.recipients ? describeRecipients(e.recipients) : EFFECT_TARGET_LABELS[e.target].toLowerCase();
  /** Duration phrase honouring the explicit lifetime (CME-12). */
  const D = (): string => {
    if (!e.lifetime || e.lifetime === 'fixed') return `for ${P('duration') || 'unknown'}`;
    if (e.lifetime === 'instant') return 'instantly';
    return lifetimeSummary(e).replace(/^permanent /, 'permanently ');
  };
  const dt = effectText(e, 'damageType');
  let s: string;
  switch (e.type) {
    case 'direct_damage': {
      const hits = effectQuantity(e, 'hits');
      s = `Deals ${P('amount')} ${dt} damage${hits && isSet(hits) && hits.value > 1 ? ` ×${hits.value} hits` : ''} to ${target}`;
      break;
    }
    case 'damage_over_time':
      s = `Deals ${P('amountPerTick')} ${dt} damage every ${P('tickInterval')} ${D()} to ${target}`;
      break;
    case 'area_damage':
      s = `Deals ${P('amount')} ${dt} damage to up to ${P('maxTargets')} enemies within ${P('radius')}`;
      break;
    case 'conditional_damage':
      s = `Deals ${P('amount')} additional ${dt} damage to ${target}`;
      break;
    case 'direct_heal':
      s = `Heals ${target} for ${P('amount')}`;
      break;
    case 'heal_over_time':
      s = `Heals ${target} for ${P('amountPerTick')} every ${P('tickInterval')} ${D()}`;
      break;
    case 'area_heal':
      s = `Heals up to ${P('maxTargets')} allies within ${P('radius')} for ${P('amount')}`;
      break;
    case 'self_heal':
      s = `Heals self for ${P('amount')}`;
      break;
    case 'life_steal':
      s = `Converts ${P('percent')} of damage dealt into healing ${D()}`;
      break;
    case 'barrier': {
      s = `Grants ${target} a ${P('amount')} barrier ${D()}`;
      const pol = (effectText(e, 'reapplication') || 'unspecified') as BarrierPolicy;
      if (pol !== 'unspecified') {
        s += `; reapplied while active: ${lc(BARRIER_POLICY_LABELS[pol])}`;
        if (pol === 'replace_if_stronger' && effectText(e, 'comparisonBasis') && effectText(e, 'comparisonBasis') !== 'unspecified') s += ` (compares ${effectText(e, 'comparisonBasis').replace(/_/g, ' ')})`;
        if (pol === 'add_capacity_to_cap') s += ` (max ${P('maxCapacity') || 'unknown'})`;
        if (pol === 'independent_stacks') s += ` (max ${P('maxCount') || 'unknown'} stacks)`;
      }
      break;
    }
    case 'attribute_modifier': {
      const a = readAttributeEffect(e)!;
      const label = a.def ? lc(a.def.label) : a.attribute || 'attribute';
      const v = a.value;
      const vs = v === null ? 'an unknown amount' : '';
      if (a.op === 'set') s = `Sets ${label} of ${target} to ${v === null ? 'an unknown value' : fmtNum(v)}`;
      else if (a.op === 'multiply') s = `Multiplies ${label} of ${target} by ${v === null ? 'an unknown factor' : fmtNum(v)}`;
      else {
        const unit = a.op === 'percent' ? '% (relative)' : a.op === 'percentage_points' ? ' percentage points' : a.def?.unit === 'hp' ? ' HP' : a.def?.unit === 'armor' ? ' armor' : '';
        s = `${v !== null && v < 0 ? 'Reduces' : 'Increases'} ${label} of ${target} by ${vs || `${fmtNum(Math.abs(v!))}${unit}`}`;
      }
      s += ` ${D()}`;
      if (a.def?.analysis === 'unsupported') s += ' (not quantifiable under the current combat rules)';
      break;
    }
    case 'cc_duration_modifier': {
      const sel = (effectText(e, 'ccCategory') || 'all') as CcSelector;
      const v = qv(effectQuantity(e, 'value'));
      const op = effectText(e, 'operation') || 'percent';
      const amt = v === null ? 'an unknown amount' : op === 'percent' ? `${fmtNum(Math.abs(v))}%` : `${fmtNum(Math.abs(v))} s`;
      s = `${(CC_SELECTOR_LABELS[sel] ?? sel)} effects on ${target} last ${v !== null && v > 0 ? 'longer' : 'shorter'} by ${amt}`;
      const min = qv(effectQuantity(e, 'minDuration'));
      if (min !== null) s += ` (minimum ${fmtNum(min)} s)`;
      s += ` ${D()}`;
      break;
    }
    case 'invulnerability':
    case 'stun':
    case 'knockdown':
    case 'root':
    case 'silence':
    case 'disarm':
    case 'fear':
    case 'stagger':
    case 'cc_immunity':
      s = `${def.label} (${target}) ${D()}`;
      break;
    case 'knockback':
    case 'pull':
    case 'charge':
    case 'leap':
    case 'teleport':
    case 'dash':
    case 'disengage':
    case 'forced_movement':
      s = `${def.label} (${target}) ${P('distance')}`;
      break;
    case 'slow':
      s = `Slows ${target} by ${P('percent')} ${D()}`;
      break;
    case 'interrupt':
      s = `Interrupts ${target}${isSet(effectQuantity(e, 'lockout')) ? ` and locks out casting for ${P('lockout')}` : ''}`;
      break;
    case 'structural_damage':
      s = `Deals ${P('amount')} structural damage`;
      break;
    case 'structural_repair':
      s = `Repairs ${P('amount')} of structure health`;
      break;
    default: {
      if (def.group === 'buff_debuff' && effectQuantity(e, 'percent')) {
        const pol = effectText(e, 'polarity') || 'buff';
        s = `${pol === 'debuff' ? 'Reduces' : 'Increases'} ${lc(def.label.replace(' modifier', ''))} of ${target} by ${P('percent')} ${D()}`;
      } else {
        const parts = def.params
          .filter((p) => p.kind === 'quantity' && isSet(effectQuantity(e, p.key)))
          .map((p) => `${lc(p.label)} ${P(p.key)}`);
        const texts = def.params.filter((p) => p.kind === 'text' && effectText(e, p.key)).map((p) => effectText(e, p.key));
        s = `${def.label} (${target})${parts.length ? `: ${parts.join(', ')}` : ''}${texts.length ? `. ${texts.join('. ')}` : ''}`;
      }
    }
  }
  if (e.condition.trim()) s += ` ${e.condition.trim().startsWith('if') ? '' : 'if '}${e.condition.trim()}`;
  if (e.conditions?.length) s += `, only while ${e.conditions.map((c) => describeCondition(c, (x) => x)).join(e.conditionLogic === 'any' ? ' or ' : ' and ')}`;
  return s.replace(/\s+/g, ' ').trim() + '.';
}

export function generateAbilityDescription(a: Ability, names: (id: Id) => string = (x) => x): string {
  const head: string[] = [];
  const act = a.activation === 'cast' && isSet(a.castTime) ? `${fmtQ(a.castTime)} cast` : a.activation === 'channel' && isSet(a.channelDuration) ? `${fmtQ(a.channelDuration)} channel` : a.activation.replace('_', ' ');
  head.push(act);
  if (isSet(a.range)) head.push(`${fmtQ(a.range)} range`);
  if (isSet(a.cooldown)) head.push(`${fmtQ(a.cooldown)} cooldown`);
  if (isSet(a.resourceCost) && a.resourceCost.value > 0) head.push(`${a.resourceCost.value} ${a.resourceType}`);
  const effects = a.effects.map(describeEffect);
  let out = `${head.join(', ')}. ${effects.join(' ')}`.trim();
  if (a.followUp) out += ` ${describeFollowUp(a, names)}`;
  return out;
}

/** CME-08 follow-up description. `names` resolves the follow-up ability id. */
export function describeFollowUp(a: Ability, names: (id: Id) => string): string {
  const f = a.followUp;
  if (!f) return '';
  const fu = f.abilityId ? names(f.abilityId) : '(follow-up not chosen)';
  const parts = [`On ${lc(triggerDef(f.unlockEvent).label)}${f.requireInitialActive ? ` while ${a.name} is active${isSet(f.initialStateDuration) ? ` (up to ${fmtQ(f.initialStateDuration)})` : ''}` : ''}, ${a.name} is replaced in the same slot by ${fu}`];
  parts.push(isSet(f.window) ? `available for ${fmtQ(f.window)}` : 'availability window unknown');
  if (isSet(f.maxUses)) parts.push(`${f.maxUses.value} use${f.maxUses.value === 1 ? '' : 's'}`);
  parts.push('player-activated');
  if (f.endsInitialState) parts.push(`using it ends ${a.name}`);
  parts.push(`cooldown ${f.cooldown.replace(/_/g, ' ')}`);
  parts.push('the slot reverts when the window expires');
  return `Follow-up: ${parts.join('; ')}.`;
}

export function describeCondition(c: PassiveCondition, names: (id: Id) => string): string {
  const not = c.negate ? 'not ' : '';
  switch (c.type) {
    case 'health_threshold':
      return `health is ${not}${c.comparison} ${fmtQ(c.threshold)}`;
    case 'resource_threshold':
      return `resource is ${not}${c.comparison} ${fmtQ(c.threshold)}`;
    case 'weapon_equipped':
      return `${c.refId ? names(c.refId) : 'a weapon'} is ${not}equipped`;
    case 'weapon_wielded':
      return `${not}wielding ${c.weaponFilter ? describeWeaponFilter(c.weaponFilter, names) : c.refId ? names(c.refId) : 'a weapon (criteria not set)'}`;
    case 'weapon_in_loadout':
      return `${c.weaponFilter ? describeWeaponFilter(c.weaponFilter, names) : c.refId ? names(c.refId) : 'a weapon'} is ${not}in the loadout`;
    case 'ability_equipped':
      return `${c.refId ? names(c.refId) : 'an ability'} is ${not}equipped`;
    case 'ability_used':
      return `${c.refId ? names(c.refId) : 'an ability'} was ${not}recently used`;
    case 'buff_present':
      return `${c.text || 'a buff'} is ${not}present`;
    case 'debuff_present':
      return `${c.text || 'a debuff'} is ${not}present`;
    case 'ally_nearby':
      return `${not}${isSet(c.threshold) ? `${c.comparison.replace('_', ' ')} ${c.threshold.value} ` : ''}allies nearby${c.text ? ` (${c.text})` : ''}`;
    case 'enemy_nearby':
      return `${not}${isSet(c.threshold) ? `${c.comparison.replace('_', ' ')} ${c.threshold.value} ` : ''}enemies nearby${c.text ? ` (${c.text})` : ''}`;
    case 'target_type':
      return `target is ${not}${c.text || 'of a specific type'}`;
    case 'combat_state':
      return `${not}${c.text || 'in combat'}`;
    case 'positional':
      return `${not}${c.text || 'positional requirement'}`;
    case 'mastery_requirement':
      return `${not}mastery requirement: ${c.text}`;
    default:
      return `${not}${c.text || 'custom condition'}`;
  }
}

export function describeModifier(m: AbilityModifier, names: (id: Id) => string): string {
  const tgt =
    m.scope === 'specific'
      ? m.targetAbilityIds.map(names).join(', ') || '(no ability selected)'
      : m.scope === 'category'
        ? `${m.targetCategory ?? '?'} abilities`
        : m.scope === 'weapon_abilities'
          ? 'weapon abilities'
          : 'all abilities';
  const def = MODIFIER_PROP.get(m.property);
  const prop = (def?.label ?? m.property.replace(/_/g, ' ')).toLowerCase();
  const cond = m.conditions?.length ? ` Only while ${m.conditions.map((c) => describeCondition(c, names)).join(m.conditionLogic === 'any' ? ' or ' : ' and ')}.` : '';
  const off = m.enabled === false ? ' (disabled)' : '';
  const onEffect = m.effectId && def?.kind === 'effect_param' && m.property !== 'effect_magnitude' ? ' (one effect)' : '';
  let s: string;
  if (m.property === 'add_effect') s = `${tgt}: also ${m.addedEffect ? lc(describeEffect(m.addedEffect)) : '(effect not defined).'}`;
  else if (m.property === 'remove_effect') s = `${tgt}: removes an effect${m.text ? ` (${m.text})` : ''}.`;
  else if (m.property === 'replace_effect') s = `${tgt}: replaces an effect with: ${m.replacementEffect ? lc(describeEffect(m.replacementEffect)) : '(replacement not defined).'}`;
  else if (m.operation === 'text' || def?.kind === 'text') s = `${tgt}: ${prop} — ${m.text || '(not described)'}.`;
  else {
    const v = m.value.status === 'set' && m.value.value !== null ? m.value.value : null;
    const u = m.value.unit === 's' ? ' s' : '';
    if (v === null) s = `${tgt}: ${prop}${onEffect} modified by an unknown amount.`;
    else if (m.operation === 'percent') s = `${tgt}: ${prop}${onEffect} ${v >= 0 ? '+' : ''}${v}%.`;
    else if (m.operation === 'add') s = `${tgt}: ${prop}${onEffect} ${v >= 0 ? '+' : ''}${v}${u}.`;
    else if (m.operation === 'multiply') s = `${tgt}: ${prop}${onEffect} ×${v}.`;
    else s = `${tgt}: ${prop}${onEffect} set to ${v}${u}.`;
  }
  return `${s}${cond}${off}`;
}

function triggerPhrase(type: PassiveRule['trigger']['type'], t: { abilityIds: Id[]; abilityCategory: string | null; text: string }, names: (id: Id) => string): string {
  let trig = type === 'always' ? 'Always active' : `On: ${lc(triggerDef(type).label)}`;
  if (type === 'use_ability') trig = `When using ${t.abilityIds.map(names).join(' or ') || '(ability)'}`;
  if (type === 'use_ability_category') trig = `When using a ${t.abilityCategory ?? ''} ability`;
  return trig;
}

export function describeRule(r: PassiveRule, names: (id: Id) => string): string {
  let trig = triggerPhrase(r.trigger.type, r.trigger, names);
  if (r.trigger.type === 'health_threshold' || r.trigger.type === 'resource_threshold') trig += ` ${r.trigger.thresholdDirection} ${fmtQ(r.trigger.threshold)}`;
  const f = r.trigger.filters;
  if (f) {
    const q: string[] = [];
    if (f.delivery !== 'any') q.push(f.delivery);
    if (f.damageType !== 'any') q.push(f.damageType);
    if (f.sourceAbilityIds.length) q.push(`from ${f.sourceAbilityIds.map(names).join(' or ')}`);
    if (f.sourceCategory) q.push(`from ${f.sourceCategory} abilities`);
    if (f.sourceWeapon) q.push(`with ${describeWeaponFilter(f.sourceWeapon, names)}`);
    if (q.length) trig += ` (${q.join(', ')})`;
  }
  const alts = r.trigger.alternatives ?? [];
  if (alts.length) trig += ` or ${alts.map((a) => lc(triggerPhrase(a.type, a, names).replace(/^On: /, ''))).join(' or ')} (one activation per event)`;
  if (r.trigger.type === 'custom' || r.trigger.text) trig += r.trigger.text ? ` (${r.trigger.text})` : '';
  const conds = r.conditions.map((c) => describeCondition(c, names));
  const condText = conds.length ? `, if ${conds.join(r.conditionLogic === 'all' ? ' and ' : ' or ')}` : '';
  const parts = [...r.effects.map((e) => lc(describeEffect(e))), ...r.modifiers.map((m) => describeModifier(m, names))];
  const rs = r.restrictions;
  const restr: string[] = [];
  if (isSet(rs.probability) && rs.probability.value < 100) restr.push(`${rs.probability.value}% chance`);
  if (isSet(rs.internalCooldown) && rs.internalCooldown.value > 0) restr.push(`${rs.internalCooldown.value}s internal cooldown`);
  if (isSet(rs.duration)) restr.push(`lasts ${rs.duration.value}s`);
  if (isSet(rs.maxStacks)) restr.push(`up to ${rs.maxStacks.value} stacks`);
  if (r.trigger.type !== 'always' && rs.refresh !== 'refresh') restr.push(lc(REFRESH_LABELS[rs.refresh]));
  if (rs.custom) restr.push(rs.custom);
  return `${trig}${condText}: ${parts.join(' ') || '(no effects)'}${restr.length ? ` (${restr.join(', ')})` : ''}`.replace(/\s+/g, ' ').trim();
}

export function generatePassiveDescription(p: Passive, names: (id: Id) => string): string {
  return `${PASSIVE_CATEGORY_LABELS[p.category]}. ${p.rules.map((r) => describeRule(r, names)).join(' ')}`;
}

export function displayDescription(gen: string, manual: string, mode: 'generated' | 'manual' | 'generated_plus_manual'): string {
  if (mode === 'manual') return manual;
  if (mode === 'generated') return gen;
  return [gen, manual].filter((x) => x.trim()).join('\n\n');
}
