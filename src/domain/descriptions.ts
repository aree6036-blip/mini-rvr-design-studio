import type { Ability, Effect, Passive, PassiveCondition, PassiveRule, AbilityModifier, Id } from './types';
import { PASSIVE_CATEGORY_LABELS } from './types';
import { EFFECT_TARGET_LABELS, effectDef, effectQuantity, effectText } from './effects';
import { fmtQ, isSet } from './quantity';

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
  const target = EFFECT_TARGET_LABELS[e.target].toLowerCase();
  const dt = effectText(e, 'damageType');
  let s: string;
  switch (e.type) {
    case 'direct_damage': {
      const hits = effectQuantity(e, 'hits');
      s = `Deals ${P('amount')} ${dt} damage${hits && isSet(hits) && hits.value > 1 ? ` ×${hits.value} hits` : ''} to ${target}`;
      break;
    }
    case 'damage_over_time':
      s = `Deals ${P('amountPerTick')} ${dt} damage every ${P('tickInterval')} for ${P('duration')} to ${target}`;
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
      s = `Heals ${target} for ${P('amountPerTick')} every ${P('tickInterval')} for ${P('duration')}`;
      break;
    case 'area_heal':
      s = `Heals up to ${P('maxTargets')} allies within ${P('radius')} for ${P('amount')}`;
      break;
    case 'self_heal':
      s = `Heals self for ${P('amount')}`;
      break;
    case 'life_steal':
      s = `Converts ${P('percent')} of damage dealt into healing for ${P('duration')}`;
      break;
    case 'barrier':
      s = `Grants ${target} a ${P('amount')} barrier for ${P('duration')}`;
      break;
    case 'invulnerability':
    case 'stun':
    case 'knockdown':
    case 'root':
    case 'silence':
    case 'disarm':
    case 'fear':
    case 'stagger':
    case 'cc_immunity':
      s = `${def.label} (${target}) for ${P('duration')}`;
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
      s = `Slows ${target} by ${P('percent')} for ${P('duration')}`;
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
        s = `${pol === 'debuff' ? 'Reduces' : 'Increases'} ${lc(def.label.replace(' modifier', ''))} of ${target} by ${P('percent')} for ${P('duration')}`;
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
  return s.replace(/\s+/g, ' ').trim() + '.';
}

export function generateAbilityDescription(a: Ability): string {
  const head: string[] = [];
  const act = a.activation === 'cast' && isSet(a.castTime) ? `${fmtQ(a.castTime)} cast` : a.activation === 'channel' && isSet(a.channelDuration) ? `${fmtQ(a.channelDuration)} channel` : a.activation.replace('_', ' ');
  head.push(act);
  if (isSet(a.range)) head.push(`${fmtQ(a.range)} range`);
  if (isSet(a.cooldown)) head.push(`${fmtQ(a.cooldown)} cooldown`);
  if (isSet(a.resourceCost) && a.resourceCost.value > 0) head.push(`${a.resourceCost.value} ${a.resourceType}`);
  const effects = a.effects.map(describeEffect);
  return `${head.join(', ')}. ${effects.join(' ')}`.trim();
}

const TRIGGER_TEXT: Record<string, string> = {
  always: 'Always active',
  successful_attack: 'On a successful attack',
  critical_hit: 'On a critical hit',
  successful_block: 'On a successful block',
  successful_parry: 'On a successful parry',
  successful_dodge: 'On a successful dodge',
  receive_damage: 'When receiving damage',
  deal_damage: 'When dealing damage',
  heal_ally: 'When healing an ally',
  receive_healing: 'When receiving healing',
  interrupt_enemy: 'When interrupting an enemy',
  apply_cc: 'When applying crowd control',
  use_ability: 'When using',
  use_ability_category: 'When using a',
  enter_combat: 'On entering combat',
  leave_combat: 'On leaving combat',
  defeat_enemy: 'On defeating an enemy',
  health_threshold: 'When health crosses',
  resource_threshold: 'When resource crosses',
  equip_weapon: 'While a weapon is equipped',
  custom: 'Custom trigger',
};

export function describeCondition(c: PassiveCondition, names: (id: Id) => string): string {
  const not = c.negate ? 'not ' : '';
  switch (c.type) {
    case 'health_threshold':
      return `health is ${not}${c.comparison} ${fmtQ(c.threshold)}`;
    case 'resource_threshold':
      return `resource is ${not}${c.comparison} ${fmtQ(c.threshold)}`;
    case 'weapon_equipped':
      return `${c.refId ? names(c.refId) : 'a weapon'} is ${not}equipped`;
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
  const prop = m.property.replace(/_/g, ' ');
  if (m.property === 'add_effect') return `${tgt}: also ${m.addedEffect ? lc(describeEffect(m.addedEffect)) : '(effect not defined).'}`;
  if (m.property === 'remove_effect') return `${tgt}: removes an effect${m.text ? ` (${m.text})` : ''}.`;
  if (m.operation === 'text' || ['targeting', 'behavior', 'weapon_requirements'].includes(m.property)) return `${tgt}: ${prop} — ${m.text || '(not described)'}.`;
  const v = m.value.status === 'set' && m.value.value !== null ? m.value.value : null;
  if (v === null) return `${tgt}: ${prop} modified by an unknown amount.`;
  if (m.operation === 'percent') return `${tgt}: ${prop} ${v >= 0 ? '+' : ''}${v}%.`;
  if (m.operation === 'add') return `${tgt}: ${prop} ${v >= 0 ? '+' : ''}${v}${m.value.unit === 's' ? 's' : ''}.`;
  return `${tgt}: ${prop} set to ${v}${m.value.unit === 's' ? 's' : ''}.`;
}

export function describeRule(r: PassiveRule, names: (id: Id) => string): string {
  let trig = TRIGGER_TEXT[r.trigger.type] ?? r.trigger.type;
  if (r.trigger.type === 'use_ability') trig += ` ${r.trigger.abilityIds.map(names).join(' or ') || '(ability)'}`;
  if (r.trigger.type === 'use_ability_category') trig += ` ${r.trigger.abilityCategory ?? ''} ability`;
  if (r.trigger.type === 'health_threshold' || r.trigger.type === 'resource_threshold') trig += ` ${r.trigger.thresholdDirection} ${fmtQ(r.trigger.threshold)}`;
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
