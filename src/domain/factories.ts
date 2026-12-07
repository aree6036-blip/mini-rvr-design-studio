import type {
  Ability,
  AbilityModifier,
  BalanceTarget,
  ClassDesign,
  CombatRules,
  EntityBase,
  MasteryPath,
  Passive,
  PassiveCondition,
  PassiveRule,
  PlayerBuild,
  ScenarioProfile,
  WeaponSet,
  Archetype,
} from './types';
import { BASE_ABILITY_SLOTS, MASTERY_NODE_LAYOUT, WEAPON_ABILITY_SLOTS } from './types';
import { newId, nowIso } from './ids';
import { q, unknownQ } from './quantity';

function base(prefix: string, name: string): EntityBase {
  const t = nowIso();
  return {
    id: newId(prefix),
    name,
    createdAt: t,
    updatedAt: t,
    revision: 1,
    status: 'draft',
    archived: false,
    sample: false,
    variantOf: null,
    designNotes: '',
    changeNote: '',
  };
}

export function newAbility(partial: Partial<Ability> = {}): Ability {
  return {
    ...base('abl', 'New ability'),
    kind: 'ability',
    icon: { glyph: 'sword' },
    shortDescription: '',
    detailedDescription: '',
    descriptionMode: 'generated_plus_manual',
    category: 'class',
    primaryArchetype: null,
    secondaryArchetypes: [],
    mechanicTags: [],
    sourceResearchIds: [],
    activation: 'instant',
    cooldown: unknownQ('s'),
    castTime: unknownQ('s'),
    channelDuration: { value: null, unit: 's', status: 'not_applicable' },
    charges: { value: null, unit: 'count', status: 'not_applicable' },
    chargeRecovery: { value: null, unit: 's', status: 'not_applicable' },
    targetType: 'enemy',
    range: unknownQ('studs'),
    minRange: { value: null, unit: 'studs', status: 'not_applicable' },
    areaRadius: { value: null, unit: 'studs', status: 'not_applicable' },
    coneAngle: { value: null, unit: 'deg', status: 'not_applicable' },
    maxTargets: unknownQ('targets'),
    resourceType: 'Resource',
    resourceCost: unknownQ('resource'),
    resourceGeneration: { value: null, unit: 'resource', status: 'not_applicable' },
    weaponRequirements: '',
    positionalRequirements: '',
    activationConditions: '',
    movementRestrictions: '',
    counterplay: '',
    animationRequirements: '',
    vfxRequirements: '',
    sfxRequirements: '',
    effects: [],
    ...partial,
  };
}

export function newModifier(partial: Partial<AbilityModifier> = {}): AbilityModifier {
  return {
    id: newId('mod'),
    scope: 'specific',
    targetAbilityIds: [],
    targetCategory: null,
    property: 'damage',
    operation: 'percent',
    value: unknownQ('%'),
    effectId: null,
    addedEffect: null,
    text: '',
    ...partial,
  };
}

export function newCondition(partial: Partial<PassiveCondition> = {}): PassiveCondition {
  return {
    id: newId('cnd'),
    type: 'health_threshold',
    negate: false,
    threshold: unknownQ('%'),
    comparison: 'below',
    refId: null,
    text: '',
    ...partial,
  };
}

export function newPassiveRule(partial: Partial<PassiveRule> = {}): PassiveRule {
  return {
    id: newId('rul'),
    trigger: {
      type: 'always',
      abilityIds: [],
      abilityCategory: null,
      threshold: unknownQ('%'),
      thresholdDirection: 'below',
      weaponId: null,
      text: '',
      estimatedRate: unknownQ('per_s'),
    },
    conditionLogic: 'all',
    conditions: [],
    effects: [],
    modifiers: [],
    restrictions: {
      probability: q(100, '%'),
      internalCooldown: { value: null, unit: 's', status: 'not_applicable' },
      duration: { value: null, unit: 's', status: 'not_applicable' },
      maxStacks: { value: null, unit: 'stacks', status: 'not_applicable' },
      stacking: 'none',
      refresh: 'refresh',
      targetLimit: { value: null, unit: 'targets', status: 'not_applicable' },
      oncePerEvent: true,
      preventRecursion: true,
      custom: '',
    },
    ...partial,
  };
}

export function newPassive(partial: Partial<Passive> = {}): Passive {
  return {
    ...base('psv', 'New passive'),
    kind: 'passive',
    icon: { glyph: 'shield-plus' },
    shortDescription: '',
    detailedDescription: '',
    descriptionMode: 'generated_plus_manual',
    category: 'permanent_attribute',
    primaryArchetype: null,
    secondaryArchetypes: [],
    mechanicTags: [],
    sourceResearchIds: [],
    enabledByDefault: true,
    rules: [newPassiveRule()],
    ...partial,
  };
}

export function newMasteryPath(name: string): MasteryPath {
  return {
    id: newId('mpt'),
    name,
    description: '',
    nodes: MASTERY_NODE_LAYOUT.map((n) => ({ rank: n.rank, slotType: n.slotType, refId: null })),
  };
}

export function newClass(archetype: Archetype = 'Tank', partial: Partial<ClassDesign> = {}): ClassDesign {
  return {
    ...base('cls', `New ${archetype} class`),
    kind: 'class',
    archetype,
    secondaryArchetypes: [],
    description: '',
    identityNotes: '',
    resourceType: 'Resource',
    baseAbilityIds: Array.from({ length: BASE_ABILITY_SLOTS }, () => null),
    masteryPaths: [newMasteryPath('Mastery path 1'), newMasteryPath('Mastery path 2'), newMasteryPath('Mastery path 3')],
    statOverrides: {},
    derivedFromClassId: null,
    derivedFromSnapshotId: null,
    ...partial,
  };
}

export function newWeapon(partial: Partial<WeaponSet> = {}): WeaponSet {
  return {
    ...base('wpn', 'New weapon set'),
    kind: 'weapon',
    description: '',
    weaponCategory: '',
    hands: 'one_hand',
    baseDamage: unknownQ('hp'),
    attackInterval: unknownQ('s'),
    attackRange: unknownQ('studs'),
    autoAttackBehavior: '',
    damageType: 'physical',
    abilityIds: Array.from({ length: WEAPON_ABILITY_SLOTS }, () => null),
    compatibleClassIds: [],
    ...partial,
  };
}

export function newBuild(classId: string, partial: Partial<PlayerBuild> = {}): PlayerBuild {
  return {
    ...base('bld', 'New player build'),
    kind: 'build',
    classId,
    selectedBaseAbilityIds: [],
    masteryPoints: [0, 0, 0],
    equippedMasteryActiveIds: [],
    passiveToggles: {},
    weaponSetIds: [null, null],
    activeWeaponIndex: 0,
    scenarioId: null,
    ...partial,
  };
}

/**
 * Default global combat rules. These are PROVISIONAL PLACEHOLDERS so the Balance Lab can
 * produce numbers. They are not approved Mini RvR balance values (DS-08).
 */
export function defaultRules(): CombatRules {
  return {
    id: 'global',
    revision: 1,
    updatedAt: nowIso(),
    provisional: true,
    maxHealth: 10000,
    damageTypes: ['physical', 'magical'],
    damageModel: 'armor_rating',
    armorConstant: 1000,
    baseArmor: 500,
    baseResistance: 500,
    mitigationCap: 75,
    critChance: 10,
    critDamage: 50,
    blockChance: 0,
    parryChance: 0,
    dodgeChance: 0,
    movementSpeed: 16,
    resourceCapacity: 100,
    resourceRegen: 10,
    ccImmunityDuration: 10,
    diminishingReturns: { enabled: false, steps: [100, 50, 25] },
    healingSuppression: 50,
    healingModifier: 0,
    areaTargetCap: 9,
    globalCooldown: 1,
    weaponSwapCooldown: 10,
    buffStacking: 'highest_only',
    debuffStacking: 'highest_only',
    notes: 'Provisional placeholder values for analysis. Not approved Mini RvR balance values.',
  };
}

const scenario = (id: string, name: string, description: string, v: Partial<ScenarioProfile>): ScenarioProfile => ({
  id,
  name,
  builtin: true,
  description,
  encounterDuration: 60,
  incomingDamagePerSecond: 300,
  nearbyEnemies: 1,
  nearbyAllies: 0,
  hitProbability: 90,
  critProbability: 10,
  meleeUptime: 70,
  blockFrequency: 6,
  dodgeFrequency: 2,
  interruptFrequency: 1,
  ccResistance: 0,
  targetMitigation: 30,
  healingAvailability: 80,
  resourceAvailability: 100,
  updatedAt: nowIso(),
  revision: 1,
  ...v,
});

/** Built-in scenario profiles. Placeholder assumptions; editable by the designer. */
export function defaultScenarios(): ScenarioProfile[] {
  return [
    scenario('scn_duel', 'Duel', '1v1 skirmish. Placeholder assumptions.', { nearbyEnemies: 1, nearbyAllies: 0, encounterDuration: 45, incomingDamagePerSecond: 250 }),
    scenario('scn_small_group', 'Small-group combat', '2v2 to 3v3. Placeholder assumptions.', { nearbyEnemies: 3, nearbyAllies: 2, encounterDuration: 60, incomingDamagePerSecond: 350 }),
    scenario('scn_squad', 'Squad combat', 'Around 5v5. Placeholder assumptions.', { nearbyEnemies: 5, nearbyAllies: 4, encounterDuration: 90, incomingDamagePerSecond: 450, meleeUptime: 60 }),
    scenario('scn_warband', 'Warband combat', 'Large fights, 15+ per side. Placeholder assumptions.', { nearbyEnemies: 12, nearbyAllies: 14, encounterDuration: 120, incomingDamagePerSecond: 600, meleeUptime: 50, hitProbability: 85, ccResistance: 30 }),
    scenario('scn_siege', 'Siege warfare', 'Keep assault or defense. Placeholder assumptions.', { nearbyEnemies: 10, nearbyAllies: 12, encounterDuration: 300, incomingDamagePerSecond: 400, meleeUptime: 35, hitProbability: 80 }),
  ];
}

export function defaultBalanceTargets(): BalanceTarget[] {
  // Designers set their own ranges. Defaults are disabled, empty examples.
  const t = (id: string, metric: BalanceTarget['metric'], label: string): BalanceTarget => ({
    id,
    metric,
    label,
    scope: { kind: 'all' },
    min: null,
    max: null,
    enabled: false,
    notes: '',
  });
  return [
    t('tgt_dmg_use', 'damage_per_use', 'Damage per use'),
    t('tgt_heal_use', 'healing_per_use', 'Healing per use'),
    t('tgt_mitig', 'mitigation_percent', 'Mitigation'),
    t('tgt_cc_dur', 'control_duration', 'Control duration'),
    t('tgt_cc_up', 'control_uptime', 'Control uptime'),
    t('tgt_eff_up', 'effect_uptime', 'Effect uptime'),
    t('tgt_res', 'resource_cost', 'Resource cost'),
    t('tgt_targets', 'max_targets', 'Area target cap'),
  ];
}
