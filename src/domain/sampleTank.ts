/**
 * "Experimental Tank (sample)" fixture (DS-M9). Validation content only: ORIGINAL Mini RvR names,
 * clearly PROVISIONAL numbers, every entity flagged `sample: true` so it can be removed again.
 * This is not an approved or proposed Mini RvR design.
 */
import type { Ability, Archetype, ClassDesign, MasteryPath, Passive, WeaponSet, AbilityModifier, Effect } from './types';
import { MASTERY_NODE_LAYOUT } from './types';
import { newAbility, newClass, newModifier, newPassive, newPassiveRule, newWeapon } from './factories';
import { newEffect } from './effects';
import { newId } from './ids';
import { q } from './quantity';

export const SAMPLE_CLASS_NAME = 'Experimental Tank (sample)';
export const SAMPLE_NOTE = 'SAMPLE: provisional numbers for workflow validation only. Not a Mini RvR design or balance proposal.';

type P = Record<string, number | string>;
interface ActiveSpec {
  name: string;
  glyph: string;
  short: string;
  cd: number;
  range: number;
  cost: number;
  effects: [string, P][];
  category: 'class' | 'mastery' | 'weapon';
  target?: Ability['targetType'];
}

function effect(type: string, params: P): Effect {
  const e = newEffect(type);
  for (const [k, v] of Object.entries(params)) {
    const cur = e.params[k];
    if (typeof v === 'number' && cur && typeof cur === 'object') e.params[k] = q(v, cur.unit);
    else if (typeof v === 'string') e.params[k] = v;
  }
  return e;
}

function active(s: ActiveSpec): Ability {
  return newAbility({
    name: s.name,
    sample: true,
    status: 'draft',
    category: s.category,
    primaryArchetype: 'Tank',
    icon: { glyph: s.glyph },
    shortDescription: s.short,
    descriptionMode: 'generated_plus_manual',
    cooldown: q(s.cd, 's'),
    range: q(s.range, 'studs'),
    resourceCost: q(s.cost, 'resource'),
    targetType: s.target ?? 'enemy',
    effects: s.effects.map(([t, p]) => effect(t, p)),
    designNotes: SAMPLE_NOTE,
  });
}

const BASE: ActiveSpec[] = [
  { name: 'Bulwark Strike', glyph: 'sword', short: 'A heavy blow that lands behind the Tank’s shield.', cd: 6, range: 4, cost: 10, effects: [['direct_damage', { amount: 90, hits: 1 }]], category: 'class' },
  { name: 'Rallying Roar', glyph: 'megaphone', short: 'Draws the attention of nearby enemies to the Tank.', cd: 24, range: 0, cost: 15, effects: [['custom', { text: 'Nearby enemies prefer the Tank as their target (provisional)' }]], category: 'class', target: 'area_around_self' },
  { name: 'Ironhide Brace', glyph: 'shield', short: 'Braces for impact and takes less damage for a short time.', cd: 25, range: 0, cost: 15, effects: [['damage_mitigation', { percent: 30, duration: 6 }]], category: 'class', target: 'self' },
  { name: 'Anchor Chain', glyph: 'link', short: 'Hooks a distant enemy and drags it toward the Tank.', cd: 18, range: 14, cost: 15, effects: [['pull', { distance: 8 }]], category: 'class' },
  { name: 'Shockwave Stomp', glyph: 'waves', short: 'Slams the ground and hurts everything close by.', cd: 14, range: 0, cost: 20, effects: [['area_damage', { amount: 60, radius: 6, maxTargets: 5 }]], category: 'class', target: 'area_around_self' },
  { name: 'Guardian Leap', glyph: 'arrow', short: 'Leaps to a chosen spot to cover an ally or close a gap.', cd: 20, range: 14, cost: 15, effects: [['leap', { distance: 12 }]], category: 'class', target: 'ground' },
  { name: 'Stalwart Barrier', glyph: 'shield-plus', short: 'Raises a temporary barrier that absorbs damage.', cd: 30, range: 0, cost: 20, effects: [['barrier', { amount: 800, duration: 8 }]], category: 'class', target: 'self' },
  { name: 'Lockdown Bash', glyph: 'hammer', short: 'A stunning bash that briefly locks one enemy down.', cd: 22, range: 4, cost: 20, effects: [['stun', { duration: 1.5 }]], category: 'class' },
  { name: 'Sentinel Pledge', glyph: 'hand', short: 'Takes a share of the damage aimed at a chosen ally.', cd: 28, range: 20, cost: 20, effects: [['damage_interception', { percent: 30, duration: 6, maxTargets: 1 }]], category: 'class', target: 'ally' },
  { name: 'Second Wind', glyph: 'heart-pulse', short: 'Catches the Tank’s breath and recovers some health.', cd: 45, range: 0, cost: 25, effects: [['self_heal', { amount: 600 }]], category: 'class', target: 'self' },
];

// Mastery actives: [path][0] = rank 4, [path][1] = rank 10 (capstone).
const MASTERY_ACTIVES: ActiveSpec[][] = [
  [
    { name: 'Rampart Slam', glyph: 'shield-half', short: 'Plants the shield and hammers the ground for damage and a barrier.', cd: 35, range: 4, cost: 25, effects: [['area_damage', { amount: 80, radius: 5, maxTargets: 4 }], ['barrier', { amount: 400, duration: 6 }]], category: 'mastery', target: 'area_around_self' },
    { name: 'Immovable Stand', glyph: 'mountain', short: 'Capstone: holds the line and cannot be harmed for a moment.', cd: 120, range: 0, cost: 40, effects: [['invulnerability', { duration: 3 }]], category: 'mastery', target: 'self' },
  ],
  [
    { name: 'Breaker Charge', glyph: 'move', short: 'Charges at an enemy and rams into it.', cd: 28, range: 16, cost: 20, effects: [['charge', { distance: 14 }], ['direct_damage', { amount: 70, hits: 1 }]], category: 'mastery' },
    { name: 'Titan Quake', glyph: 'zap', short: 'Capstone: a massive quake that hurts and knocks down nearby enemies.', cd: 90, range: 0, cost: 40, effects: [['area_damage', { amount: 150, radius: 8, maxTargets: 8 }], ['knockdown', { duration: 1.5 }]], category: 'mastery', target: 'area_around_self' },
  ],
  [
    { name: 'Warding Banner', glyph: 'flag', short: 'Plants a banner that protects allies standing near it.', cd: 40, range: 10, cost: 25, effects: [['banner', { radius: 8, duration: 15, health: 500 }]], category: 'mastery', target: 'ground' },
    { name: 'Bastion Aura', glyph: 'sun', short: 'Capstone: radiates a protective aura around the Tank and allies.', cd: 100, range: 0, cost: 40, effects: [['aura', { radius: 10, duration: 10, maxTargets: 5 }]], category: 'mastery', target: 'area_around_self' },
  ],
];

interface PassiveSpec {
  name: string;
  glyph: string;
  short: string;
  category: Passive['category'];
  effects?: [string, P][];
  mod?: Partial<AbilityModifier> & { property: AbilityModifier['property'] };
}

// Mastery passives: [path][0] = rank 2, [1] = rank 6, [2] = rank 8.
const MASTERY_PASSIVES: PassiveSpec[][] = [
  [
    { name: 'Layered Plating', glyph: 'hexagon', short: 'Extra plating blunts every incoming blow a little.', category: 'permanent_attribute', effects: [['damage_mitigation', { percent: 5 }]] },
    { name: 'Braced Stance', glyph: 'anchor', short: 'Shield-based abilities of the class recover faster.', category: 'ability_modifier', mod: { scope: 'category', targetCategory: 'class', property: 'cooldown', operation: 'percent', value: q(-10, '%') } },
    { name: 'Unyielding Will', glyph: 'flame', short: 'Barriers and mitigation last longer.', category: 'ability_modifier', mod: { scope: 'all_abilities', property: 'duration', operation: 'percent', value: q(15, '%') } },
  ],
  [
    { name: 'Momentum Drive', glyph: 'wind', short: 'Charging and leaping abilities reach farther.', category: 'ability_modifier', mod: { scope: 'all_abilities', property: 'range', operation: 'percent', value: q(10, '%') } },
    { name: 'Crushing Weight', glyph: 'gem', short: 'Damage dealing abilities hit harder.', category: 'ability_modifier', mod: { scope: 'all_abilities', property: 'damage', operation: 'percent', value: q(10, '%') } },
    { name: 'Relentless Advance', glyph: 'footprints', short: 'Mastery abilities recover faster.', category: 'ability_modifier', mod: { scope: 'category', targetCategory: 'mastery', property: 'cooldown', operation: 'percent', value: q(-10, '%') } },
  ],
  [
    { name: 'Watchful Eye', glyph: 'eye', short: 'Spots danger early and blocks a little more often.', category: 'permanent_attribute', effects: [['block_enhancement', { percent: 5 }]] },
    { name: 'Shared Burden', glyph: 'flag', short: 'Abilities that protect others affect more targets.', category: 'ability_modifier', mod: { scope: 'all_abilities', property: 'max_targets', operation: 'add', value: q(1, 'targets') } },
    { name: 'Steadfast Aura', glyph: 'sparkles', short: 'Reduces the resource cost of all abilities slightly.', category: 'ability_modifier', mod: { scope: 'all_abilities', property: 'resource_cost', operation: 'percent', value: q(-5, '%') } },
  ],
];

function passive(s: PassiveSpec): Passive {
  const rule = newPassiveRule({
    effects: (s.effects ?? []).map(([t, p]) => effect(t, p)),
    modifiers: s.mod ? [newModifier({ ...s.mod })] : [],
  });
  return newPassive({
    name: s.name,
    sample: true,
    category: s.category,
    primaryArchetype: 'Tank',
    icon: { glyph: s.glyph },
    shortDescription: s.short,
    rules: [rule],
    designNotes: SAMPLE_NOTE,
  });
}

const WEAPON_SETS: { name: string; category: string; hands: WeaponSet['hands']; dmg: number; interval: number; range: number; abilities: ActiveSpec[] }[] = [
  {
    name: 'Greatshield and Hammer (sample)',
    category: 'Shield and hammer',
    hands: 'main_and_off_hand',
    dmg: 70,
    interval: 2.2,
    range: 4,
    abilities: [
      { name: 'Hammer Crack', glyph: 'hammer', short: 'A quick overhead hammer blow.', cd: 5, range: 4, cost: 10, effects: [['direct_damage', { amount: 85, hits: 1 }]], category: 'weapon' },
      { name: 'Shield Rush', glyph: 'move', short: 'Rushes forward behind the shield.', cd: 15, range: 8, cost: 15, effects: [['dash', { distance: 6 }]], category: 'weapon', target: 'self' },
      { name: 'Rampart Block', glyph: 'shield', short: 'Raises the shield to improve blocking for a moment.', cd: 20, range: 0, cost: 15, effects: [['block_enhancement', { percent: 25, duration: 5 }]], category: 'weapon', target: 'self' },
      { name: 'Counterweight Swing', glyph: 'repeat', short: 'A wide swing that hits several enemies.', cd: 12, range: 0, cost: 20, effects: [['area_damage', { amount: 55, radius: 4, maxTargets: 4 }]], category: 'weapon', target: 'area_around_self' },
    ],
  },
  {
    name: 'Bastion Maul (sample)',
    category: 'Two-handed maul',
    hands: 'two_hand',
    dmg: 110,
    interval: 3,
    range: 4,
    abilities: [
      { name: 'Maul Sweep', glyph: 'repeat', short: 'A sweeping maul blow in front of the Tank.', cd: 10, range: 4, cost: 15, effects: [['area_damage', { amount: 75, radius: 5, maxTargets: 4 }]], category: 'weapon', target: 'cone' },
      { name: 'Crater Smash', glyph: 'hammer', short: 'A crushing blow with a long recovery.', cd: 18, range: 4, cost: 20, effects: [['direct_damage', { amount: 160, hits: 1 }]], category: 'weapon' },
      { name: 'Ground Brace', glyph: 'anchor', short: 'Plants the maul to resist being moved.', cd: 22, range: 0, cost: 15, effects: [['cc_immunity', { duration: 3 }]], category: 'weapon', target: 'self' },
      { name: 'Heavy Haul', glyph: 'link', short: 'Hauls one enemy closer with a hooked swing.', cd: 20, range: 10, cost: 20, effects: [['pull', { distance: 6 }]], category: 'weapon' },
    ],
  },
];

export interface SampleTank {
  cls: ClassDesign;
  abilities: Ability[];
  passives: Passive[];
  weapons: WeaponSet[];
}

/** Content for the empty slots of a class. Fresh ids on every call. */
export interface SampleContent {
  base: Ability[]; // 10
  masteryActives: Ability[][]; // [path][0=rank4, 1=rank10]
  masteryPassives: Passive[][]; // [path][0=rank2, 1=rank6, 2=rank8]
  weaponAbilities: Ability[][]; // [weapon set][4]
}

export function sampleContent(): SampleContent {
  return {
    base: BASE.map(active),
    masteryActives: MASTERY_ACTIVES.map((p) => p.map(active)),
    masteryPassives: MASTERY_PASSIVES.map((p) => p.map(passive)),
    weaponAbilities: WEAPON_SETS.map((w) => w.abilities.map(active)),
  };
}

export const SAMPLE_WEAPON_COUNT = WEAPON_SETS.length;
export const SAMPLE_PATH_NAMES = ['Bulwark', 'Vanguard', 'Warden'] as const;

export function sampleWeapon(index: number, abilityIds: (string | null)[], classId: string): WeaponSet {
  const w = WEAPON_SETS[index]!;
  return newWeapon({
    name: w.name,
    sample: true,
    description: 'Sample weapon set for workflow validation.',
    weaponCategory: w.category,
    hands: w.hands,
    baseDamage: q(w.dmg, 'hp'),
    attackInterval: q(w.interval, 's'),
    attackRange: q(w.range, 'studs'),
    damageType: 'physical',
    abilityIds,
    compatibleClassIds: [classId],
    designNotes: SAMPLE_NOTE,
  });
}

export function sampleClassShell(archetype: Archetype = 'Tank'): ClassDesign {
  return newClass(archetype, {
    name: SAMPLE_CLASS_NAME,
    sample: true,
    status: 'experimental',
    description: 'Experimental Tank used to validate the whole Mini RvR Design Studio workflow. Provisional numbers; not approved.',
    identityNotes: SAMPLE_NOTE,
    designNotes: SAMPLE_NOTE,
  });
}

/** The complete fixture: class with all 10 base abilities, 15 mastery nodes and two compatible weapon sets. */
export function buildSampleTank(): SampleTank {
  const c = sampleContent();
  const cls = sampleClassShell();
  cls.baseAbilityIds = c.base.map((a) => a.id);
  cls.masteryPaths = SAMPLE_PATH_NAMES.map((n, pi): MasteryPath => ({
    id: newId('mpt'),
    name: n,
    description: '',
    nodes: MASTERY_NODE_LAYOUT.map((l) => {
      const active = c.masteryActives[pi]!;
      const pas = c.masteryPassives[pi]!;
      const ref = l.rank === 4 ? active[0]! : l.rank === 10 ? active[1]! : pas[l.rank === 2 ? 0 : l.rank === 6 ? 1 : 2]!;
      return { rank: l.rank, slotType: l.slotType, refId: ref.id };
    }),
  }));
  const weapons = c.weaponAbilities.map((abs, i) => sampleWeapon(i, abs.map((a) => a.id), cls.id));
  return { cls, abilities: [...c.base, ...c.masteryActives.flat(), ...c.weaponAbilities.flat()], passives: c.masteryPassives.flat(), weapons };
}
