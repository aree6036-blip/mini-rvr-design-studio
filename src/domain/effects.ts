import type { Effect, EffectParamValue, EffectTarget, Quantity, Unit } from './types';
import { newId } from './ids';
import { unknownQ } from './quantity';
import { ATTRIBUTE_KEYS, ATTRIBUTE_OPS, BARRIER_COMPARISON, BARRIER_POLICIES, CC_SELECTORS } from './mechanics';

export type EffectGroup =
  | 'damage'
  | 'healing'
  | 'defense'
  | 'crowd_control'
  | 'buff_debuff'
  | 'movement'
  | 'battlefield'
  | 'custom';

export const EFFECT_GROUP_LABELS: Record<EffectGroup, string> = {
  damage: 'Damage',
  healing: 'Healing',
  defense: 'Defense',
  crowd_control: 'Crowd control',
  buff_debuff: 'Buffs and debuffs',
  movement: 'Movement',
  battlefield: 'Battlefield',
  custom: 'Custom',
};

/** Comparison dimensions (DS-10). No universal power score is ever computed. */
export type Dimension =
  | 'offense'
  | 'survivability'
  | 'healing'
  | 'ally_protection'
  | 'crowd_control'
  | 'mobility'
  | 'group_support'
  | 'enemy_suppression'
  | 'siege_utility';

export const DIMENSION_LABELS: Record<Dimension, string> = {
  offense: 'Offensive potential',
  survivability: 'Personal survivability',
  healing: 'Healing',
  ally_protection: 'Ally protection',
  crowd_control: 'Crowd control',
  mobility: 'Mobility',
  group_support: 'Group support',
  enemy_suppression: 'Enemy suppression',
  siege_utility: 'Siege utility',
};

export type ParamDef =
  | { key: string; label: string; kind: 'quantity'; unit: Unit; help?: string }
  | { key: string; label: string; kind: 'enum'; options: readonly string[]; default: string; help?: string }
  | { key: string; label: string; kind: 'text'; help?: string }
  | { key: string; label: string; kind: 'bool'; default: boolean; help?: string };

export interface EffectDef {
  type: string;
  label: string;
  group: EffectGroup;
  /** Hard crowd control (counts toward CC immunity/DR). */
  hardCc?: boolean;
  /** Is a buff/debuff style timed effect whose uptime is meaningful. */
  timed?: boolean;
  defaultTarget: EffectTarget;
  params: readonly ParamDef[];
  /** Dimension(s) this effect contributes to, by target polarity. */
  dimensions: readonly Dimension[];
  /** Representative mechanic tag (from the research taxonomy) for coverage matrices. */
  tag: string;
  /** Mini RvR balance support. 'numeric' = included in calculators. */
  balance: 'numeric' | 'descriptive';
}

const Q = (key: string, label: string, unit: Unit, help?: string): ParamDef => ({ key, label, kind: 'quantity', unit, help });
const DMG_TYPE: ParamDef = { key: 'damageType', label: 'Damage type', kind: 'enum', options: ['physical', 'magical'], default: 'physical' };
const amount = Q('amount', 'Amount', 'hp');
const duration = Q('duration', 'Duration', 's');
const percent = Q('percent', 'Magnitude', '%');
const distance = Q('distance', 'Distance', 'studs');
const radius = Q('radius', 'Radius', 'studs');
const maxTargets = Q('maxTargets', 'Max targets', 'targets');
const maxStacks = Q('maxStacks', 'Max stacks', 'stacks');
const polarity: ParamDef = { key: 'polarity', label: 'Polarity', kind: 'enum', options: ['buff', 'debuff'], default: 'buff' };

const modifierDef = (type: string, label: string, tag: string, dims: Dimension[]): EffectDef => ({
  type,
  label,
  group: 'buff_debuff',
  timed: true,
  defaultTarget: 'self',
  params: [polarity, percent, duration, maxStacks],
  dimensions: dims,
  tag,
  balance: 'numeric',
});

export const EFFECT_CATALOG: readonly EffectDef[] = [
  // Damage
  { type: 'direct_damage', label: 'Direct damage', group: 'damage', defaultTarget: 'target', params: [amount, DMG_TYPE, Q('hits', 'Hits', 'count')], dimensions: ['offense'], tag: 'single-target-damage', balance: 'numeric' },
  { type: 'damage_over_time', label: 'Damage over time', group: 'damage', timed: true, defaultTarget: 'target', params: [Q('amountPerTick', 'Damage per tick', 'hp'), Q('tickInterval', 'Tick interval', 's'), duration, DMG_TYPE, maxStacks], dimensions: ['offense'], tag: 'damage-over-time', balance: 'numeric' },
  { type: 'area_damage', label: 'Area damage', group: 'damage', defaultTarget: 'enemies_in_area', params: [amount, DMG_TYPE, radius, maxTargets], dimensions: ['offense'], tag: 'area-damage', balance: 'numeric' },
  { type: 'conditional_damage', label: 'Conditional damage', group: 'damage', defaultTarget: 'target', params: [amount, DMG_TYPE, Q('conditionChance', 'Expected condition met', '%', 'Designer estimate of how often the condition is true')], dimensions: ['offense'], tag: 'conditional-bonus', balance: 'numeric' },
  { type: 'critical_modifier', label: 'Critical modifier', group: 'damage', timed: true, defaultTarget: 'self', params: [Q('critChance', 'Crit chance bonus', '%'), Q('critDamage', 'Crit damage bonus', '%'), duration], dimensions: ['offense'], tag: 'critical-modifier', balance: 'numeric' },
  { type: 'armor_penetration', label: 'Armor penetration', group: 'damage', timed: true, defaultTarget: 'self', params: [percent, duration], dimensions: ['offense'], tag: 'armor-penetration', balance: 'numeric' },
  // Healing
  { type: 'direct_heal', label: 'Direct healing', group: 'healing', defaultTarget: 'target', params: [amount], dimensions: ['healing'], tag: 'direct-heal', balance: 'numeric' },
  { type: 'heal_over_time', label: 'Healing over time', group: 'healing', timed: true, defaultTarget: 'target', params: [Q('amountPerTick', 'Healing per tick', 'hp'), Q('tickInterval', 'Tick interval', 's'), duration], dimensions: ['healing'], tag: 'heal-over-time', balance: 'numeric' },
  { type: 'area_heal', label: 'Area healing', group: 'healing', defaultTarget: 'allies_in_area', params: [amount, radius, maxTargets], dimensions: ['healing', 'group_support'], tag: 'area-heal', balance: 'numeric' },
  { type: 'self_heal', label: 'Self-healing', group: 'healing', defaultTarget: 'self', params: [amount], dimensions: ['survivability'], tag: 'self-heal', balance: 'numeric' },
  { type: 'life_steal', label: 'Life steal', group: 'healing', defaultTarget: 'self', params: [Q('percent', 'Damage converted', '%'), duration], dimensions: ['survivability'], tag: 'life-steal', balance: 'numeric' },
  // Defense
  {
    type: 'barrier',
    label: 'Barrier',
    group: 'defense',
    timed: true,
    defaultTarget: 'self',
    params: [
      amount,
      duration,
      { key: 'reapplication', label: 'Reapplication while active', kind: 'enum', options: BARRIER_POLICIES, default: 'unspecified', help: 'CME-10: what happens when the barrier is applied again while one is active' },
      { key: 'comparisonBasis', label: '"Stronger" compares', kind: 'enum', options: BARRIER_COMPARISON, default: 'unspecified', help: 'Only for "replace only if stronger"' },
      Q('maxCapacity', 'Maximum capacity', 'hp', 'Cap for "add capacity up to the maximum"'),
      Q('maxCount', 'Maximum barrier stacks', 'count', 'For independent stacks'),
    ],
    dimensions: ['survivability', 'ally_protection'],
    tag: 'barrier-generation',
    balance: 'numeric',
  },
  { type: 'damage_mitigation', label: 'Damage mitigation', group: 'defense', timed: true, defaultTarget: 'self', params: [percent, duration], dimensions: ['survivability', 'ally_protection'], tag: 'damage-reduction', balance: 'numeric' },
  { type: 'damage_interception', label: 'Damage interception', group: 'defense', timed: true, defaultTarget: 'target', params: [Q('percent', 'Damage redirected', '%'), duration, maxTargets], dimensions: ['ally_protection'], tag: 'damage-redirection', balance: 'numeric' },
  { type: 'block_enhancement', label: 'Block enhancement', group: 'defense', timed: true, defaultTarget: 'self', params: [Q('percent', 'Block chance bonus', '%'), duration], dimensions: ['survivability'], tag: 'block', balance: 'numeric' },
  { type: 'parry_enhancement', label: 'Parry enhancement', group: 'defense', timed: true, defaultTarget: 'self', params: [Q('percent', 'Parry chance bonus', '%'), duration], dimensions: ['survivability'], tag: 'parry', balance: 'numeric' },
  { type: 'evasion', label: 'Evasion', group: 'defense', timed: true, defaultTarget: 'self', params: [Q('percent', 'Evade chance bonus', '%', '100 = full evade'), duration], dimensions: ['survivability'], tag: 'evade', balance: 'numeric' },
  { type: 'invulnerability', label: 'Invulnerability', group: 'defense', timed: true, defaultTarget: 'self', params: [duration], dimensions: ['survivability'], tag: 'invulnerability', balance: 'numeric' },
  { type: 'projectile_defense', label: 'Projectile defense', group: 'defense', timed: true, defaultTarget: 'self_and_allies', params: [duration, radius, { key: 'mode', label: 'Mode', kind: 'enum', options: ['block', 'reflect', 'destroy'], default: 'block' }], dimensions: ['ally_protection'], tag: 'projectile-defense', balance: 'numeric' },
  // Crowd control
  { type: 'stun', label: 'Stun', group: 'crowd_control', hardCc: true, defaultTarget: 'target', params: [duration], dimensions: ['crowd_control'], tag: 'stun', balance: 'numeric' },
  { type: 'knockdown', label: 'Knockdown', group: 'crowd_control', hardCc: true, defaultTarget: 'target', params: [duration], dimensions: ['crowd_control'], tag: 'knockdown', balance: 'numeric' },
  { type: 'knockback', label: 'Knockback', group: 'crowd_control', hardCc: true, defaultTarget: 'target', params: [distance, duration], dimensions: ['crowd_control'], tag: 'knockback', balance: 'numeric' },
  { type: 'pull', label: 'Pull', group: 'crowd_control', defaultTarget: 'target', params: [distance], dimensions: ['crowd_control'], tag: 'pull', balance: 'numeric' },
  { type: 'root', label: 'Root', group: 'crowd_control', defaultTarget: 'target', params: [duration], dimensions: ['crowd_control'], tag: 'root', balance: 'numeric' },
  { type: 'slow', label: 'Slow', group: 'crowd_control', timed: true, defaultTarget: 'target', params: [Q('percent', 'Movement reduction', '%'), duration], dimensions: ['crowd_control'], tag: 'snare', balance: 'numeric' },
  { type: 'silence', label: 'Silence', group: 'crowd_control', defaultTarget: 'target', params: [duration], dimensions: ['crowd_control', 'enemy_suppression'], tag: 'silence', balance: 'numeric' },
  { type: 'disarm', label: 'Disarm', group: 'crowd_control', defaultTarget: 'target', params: [duration], dimensions: ['crowd_control', 'enemy_suppression'], tag: 'disarm', balance: 'numeric' },
  { type: 'fear', label: 'Fear', group: 'crowd_control', hardCc: true, defaultTarget: 'target', params: [duration], dimensions: ['crowd_control'], tag: 'fear', balance: 'numeric' },
  { type: 'stagger', label: 'Stagger', group: 'crowd_control', hardCc: true, defaultTarget: 'target', params: [duration], dimensions: ['crowd_control'], tag: 'stagger', balance: 'numeric' },
  { type: 'interrupt', label: 'Interrupt', group: 'crowd_control', defaultTarget: 'target', params: [Q('lockout', 'Lockout duration', 's')], dimensions: ['crowd_control', 'enemy_suppression'], tag: 'interrupt', balance: 'numeric' },
  { type: 'cc_immunity', label: 'Crowd-control immunity', group: 'crowd_control', timed: true, defaultTarget: 'self', params: [duration], dimensions: ['survivability'], tag: 'cc-immunity', balance: 'numeric' },
  { type: 'cc_removal', label: 'Crowd-control removal', group: 'crowd_control', defaultTarget: 'self', params: [Q('count', 'Effects removed', 'count')], dimensions: ['survivability', 'group_support'], tag: 'cc-break', balance: 'numeric' },
  // Buffs and debuffs
  modifierDef('damage_modifier', 'Damage modifier', 'damage-buff', ['offense', 'group_support']),
  modifierDef('armor_modifier', 'Armor modifier', 'armor-enhancement', ['survivability', 'enemy_suppression']),
  modifierDef('healing_modifier', 'Healing modifier', 'healing-modifier', ['healing', 'enemy_suppression']),
  modifierDef('movement_modifier', 'Movement modifier', 'speed-boost', ['mobility', 'crowd_control']),
  modifierDef('resource_modifier', 'Resource modifier', 'resource-generation', ['group_support']),
  modifierDef('casting_modifier', 'Casting modifier', 'cast-time-modification', ['offense', 'enemy_suppression']),
  modifierDef('cooldown_modifier', 'Cooldown modifier', 'cooldown-modification', ['group_support']),
  modifierDef('attack_speed_modifier', 'Attack-speed modifier', 'attack-speed', ['offense', 'enemy_suppression']),
  {
    type: 'attribute_modifier',
    label: 'Attribute modifier',
    group: 'buff_debuff',
    timed: true,
    defaultTarget: 'self',
    params: [
      { key: 'attribute', label: 'Attribute', kind: 'enum', options: ATTRIBUTE_KEYS, default: 'armor', help: 'CME-01: armor/resistance/attributes are distinct from direct damage mitigation' },
      { key: 'operation', label: 'Operation', kind: 'enum', options: ATTRIBUTE_OPS, default: 'percent', help: 'percent = relative (10% − 5% → 9.5%); percentage points = absolute (10% − 5 pp → 5%)' },
      Q('value', 'Value', 'none'),
      duration,
    ],
    dimensions: ['survivability', 'offense'],
    tag: 'attribute-modifier',
    balance: 'numeric',
  },
  {
    type: 'cc_duration_modifier',
    label: 'Crowd-control duration modifier',
    group: 'crowd_control',
    timed: true,
    defaultTarget: 'self',
    params: [
      { key: 'ccCategory', label: 'Crowd-control category', kind: 'enum', options: CC_SELECTORS, default: 'slow' },
      { key: 'direction', label: 'Direction', kind: 'enum', options: ['incoming'], default: 'incoming', help: 'Duration of crowd control applied TO the recipient' },
      { key: 'operation', label: 'Operation', kind: 'enum', options: ['percent', 'add'], default: 'percent', help: 'percent: −50 halves the duration; add: seconds' },
      Q('value', 'Value', '%'),
      Q('minDuration', 'Minimum duration', 's'),
      duration,
    ],
    dimensions: ['survivability'],
    tag: 'cc-duration-reduction',
    balance: 'numeric',
  },
  { type: 'buff_removal', label: 'Buff removal', group: 'buff_debuff', defaultTarget: 'target', params: [Q('count', 'Buffs removed', 'count')], dimensions: ['enemy_suppression'], tag: 'buff-removal', balance: 'numeric' },
  { type: 'debuff_removal', label: 'Debuff removal', group: 'buff_debuff', defaultTarget: 'self_and_allies', params: [Q('count', 'Debuffs removed', 'count')], dimensions: ['group_support', 'survivability'], tag: 'cleanse', balance: 'numeric' },
  // Movement
  { type: 'charge', label: 'Charge', group: 'movement', defaultTarget: 'target', params: [distance], dimensions: ['mobility'], tag: 'charge', balance: 'numeric' },
  { type: 'leap', label: 'Leap', group: 'movement', defaultTarget: 'ground', params: [distance], dimensions: ['mobility'], tag: 'leap', balance: 'numeric' },
  { type: 'teleport', label: 'Teleport', group: 'movement', defaultTarget: 'ground', params: [distance], dimensions: ['mobility'], tag: 'teleport', balance: 'numeric' },
  { type: 'dash', label: 'Dash', group: 'movement', defaultTarget: 'self', params: [distance], dimensions: ['mobility'], tag: 'dash', balance: 'numeric' },
  { type: 'disengage', label: 'Disengage', group: 'movement', defaultTarget: 'self', params: [distance], dimensions: ['mobility', 'survivability'], tag: 'disengage', balance: 'numeric' },
  { type: 'forced_movement', label: 'Forced movement', group: 'movement', defaultTarget: 'target', params: [distance, { key: 'direction', label: 'Direction', kind: 'enum', options: ['away', 'toward', 'sideways', 'custom'], default: 'away' }], dimensions: ['crowd_control'], tag: 'forced-movement', balance: 'numeric' },
  // Battlefield
  { type: 'persistent_area', label: 'Persistent area', group: 'battlefield', timed: true, defaultTarget: 'ground', params: [radius, duration, Q('tickInterval', 'Pulse interval', 's'), { key: 'pulseEffect', label: 'Pulse effect', kind: 'text' }], dimensions: ['enemy_suppression'], tag: 'area-denial', balance: 'numeric' },
  { type: 'aura', label: 'Aura', group: 'battlefield', timed: true, defaultTarget: 'self_and_allies', params: [radius, duration, maxTargets, { key: 'auraEffect', label: 'Aura effect', kind: 'text' }], dimensions: ['group_support'], tag: 'aura', balance: 'numeric' },
  { type: 'banner', label: 'Banner', group: 'battlefield', timed: true, defaultTarget: 'ground', params: [radius, duration, Q('health', 'Banner health', 'hp'), { key: 'bannerEffect', label: 'Banner effect', kind: 'text' }], dimensions: ['group_support'], tag: 'banner', balance: 'numeric' },
  { type: 'wall', label: 'Wall', group: 'battlefield', timed: true, defaultTarget: 'ground', params: [Q('length', 'Length', 'studs'), duration, Q('health', 'Wall health', 'hp')], dimensions: ['ally_protection'], tag: 'barrier-wall', balance: 'numeric' },
  { type: 'trap', label: 'Trap', group: 'battlefield', timed: true, defaultTarget: 'ground', params: [radius, duration, Q('armTime', 'Arm time', 's'), { key: 'trapEffect', label: 'Trap effect', kind: 'text' }], dimensions: ['crowd_control'], tag: 'trap', balance: 'numeric' },
  { type: 'deployable', label: 'Deployable', group: 'battlefield', timed: true, defaultTarget: 'ground', params: [duration, Q('health', 'Health', 'hp'), { key: 'deployableEffect', label: 'Deployable effect', kind: 'text' }], dimensions: ['group_support'], tag: 'deployable', balance: 'numeric' },
  { type: 'structural_damage', label: 'Structural damage', group: 'battlefield', defaultTarget: 'target', params: [amount], dimensions: ['siege_utility'], tag: 'siege-damage', balance: 'numeric' },
  { type: 'structural_repair', label: 'Structural repair', group: 'battlefield', defaultTarget: 'target', params: [amount], dimensions: ['siege_utility'], tag: 'siege-repair', balance: 'numeric' },
  { type: 'siege_protection', label: 'Siege protection', group: 'battlefield', timed: true, defaultTarget: 'self_and_allies', params: [percent, duration, radius], dimensions: ['siege_utility', 'ally_protection'], tag: 'siege-protection', balance: 'numeric' },
  // Custom
  { type: 'custom', label: 'Custom effect', group: 'custom', defaultTarget: 'target', params: [{ key: 'text', label: 'Effect description', kind: 'text' }, Q('magnitude', 'Magnitude (optional)', 'none'), Q('duration', 'Duration (optional)', 's')], dimensions: [], tag: 'custom', balance: 'descriptive' },
];

export const EFFECT_BY_TYPE: ReadonlyMap<string, EffectDef> = new Map(EFFECT_CATALOG.map((d) => [d.type, d]));

export function effectDef(type: string): EffectDef | undefined {
  return EFFECT_BY_TYPE.get(type);
}

export function newEffect(type: string, target?: EffectTarget): Effect {
  const def = EFFECT_BY_TYPE.get(type) ?? EFFECT_BY_TYPE.get('custom')!;
  const params: Record<string, EffectParamValue> = {};
  for (const p of def.params) {
    if (p.kind === 'quantity') params[p.key] = unknownQ(p.unit);
    else if (p.kind === 'enum') params[p.key] = p.default;
    else if (p.kind === 'bool') params[p.key] = p.default;
    else params[p.key] = '';
  }
  return { id: newId('eff'), type: def.type, target: target ?? def.defaultTarget, params, condition: '', notes: '' };
}

export function effectQuantity(e: Effect, key: string): Quantity | null {
  const v = e.params[key];
  return v && typeof v === 'object' ? (v as Quantity) : null;
}

export function effectText(e: Effect, key: string): string {
  const v = e.params[key];
  return typeof v === 'string' ? v : '';
}

/** Whether an effect applies to hostile targets (used for buff/debuff polarity). */
export function isHostileTarget(t: EffectTarget): boolean {
  return t === 'target' || t === 'enemies_in_area' || t === 'ground';
}

export const EFFECT_TARGET_LABELS: Record<EffectTarget, string> = {
  target: 'Target',
  self: 'Self',
  enemies_in_area: 'Enemies in area',
  allies_in_area: 'Allies in area',
  self_and_allies: 'Self and allies',
  ground: 'Ground location',
};
