/**
 * Runtime schemas (zod) for every persisted Mini RvR entity. Used to validate imports,
 * backups and exports, and to generate JSON Schema documents for handoff packages.
 */
import { z } from 'zod';
import {
  ABILITY_CATEGORIES,
  ACTIVATION_TYPES,
  APPLICABILITY,
  ARCHETYPES,
  CONDITION_TYPES,
  DESIGN_STATUSES,
  EFFECT_TARGETS,
  MODIFIER_OPERATIONS,
  MODIFIER_PROPERTIES,
  PASSIVE_CATEGORIES,
  RELEVANCE,
  REVIEW_STATUSES,
  STACKING_BEHAVIORS,
  TARGET_TYPES,
  TRIGGER_TYPES,
  UNITS,
  WEAPON_HANDS,
  BALANCE_METRICS,
  LIFETIME_MODES,
  RECIPIENT_TYPES,
  RECIPIENT_ORIGINS,
  RECIPIENT_PRIORITIES,
  REFRESH_POLICIES,
} from './types';

const id = z.string().min(1).max(200);
const archetype = z.enum(ARCHETYPES);
export const quantitySchema = z.object({
  value: z.number().finite().nullable(),
  unit: z.enum(UNITS),
  status: z.enum(['set', 'unknown', 'not_applicable']),
}).refine((q) => (q.status === 'set' ? q.value !== null : q.value === null), { message: 'Quantity value must be a number when set and null otherwise' });

// --- schema 2 structured mechanics -----------------------------------------------------------
export const weaponFilterSchema = z.object({
  weaponSetIds: z.array(id),
  categories: z.array(z.string()),
  tags: z.array(z.string()),
  hands: z.array(z.enum(WEAPON_HANDS)),
  mainHandTypes: z.array(z.string()),
  offHandTypes: z.array(z.string()),
  damageTypes: z.array(z.enum(['physical', 'magical', 'mixed'])),
  range: z.enum(['any', 'melee', 'ranged']),
  mode: z.enum(['include', 'exclude']),
});

export const conditionSchema = z.object({
  id,
  type: z.enum(CONDITION_TYPES),
  negate: z.boolean(),
  threshold: quantitySchema,
  comparison: z.enum(['below', 'above', 'at_least', 'at_most']),
  refId: id.nullable(),
  text: z.string(),
  weaponFilter: weaponFilterSchema.optional(),
});

export const recipientSchema = z.object({
  type: z.enum(RECIPIENT_TYPES),
  origin: z.enum(RECIPIENT_ORIGINS),
  radius: quantitySchema,
  minRadius: quantitySchema,
  coneAngle: quantitySchema,
  maxTargets: quantitySchema,
  includeSelf: z.enum(['include', 'exclude', 'unspecified']),
  lineOfSight: z.enum(['required', 'not_required', 'unspecified']),
  priority: z.enum(RECIPIENT_PRIORITIES),
});

export const effectSchema = z.object({
  id,
  type: z.string().min(1),
  target: z.enum(EFFECT_TARGETS),
  params: z.record(z.string(), z.union([quantitySchema, z.string(), z.boolean()])),
  condition: z.string(),
  notes: z.string(),
  lifetime: z.enum(LIFETIME_MODES).optional(),
  conditions: z.array(conditionSchema).optional(),
  conditionLogic: z.enum(['all', 'any']).optional(),
  recipients: recipientSchema.optional(),
});

const ABILITY_CATEGORY_ENUM = z.enum(ABILITY_CATEGORIES);
export const triggerFiltersSchema = z.object({
  delivery: z.enum(['any', 'direct', 'periodic']),
  damageType: z.enum(['any', 'physical', 'magical']),
  sourceAbilityIds: z.array(id),
  sourceCategory: ABILITY_CATEGORY_ENUM.nullable(),
  sourceWeapon: weaponFilterSchema.nullable(),
});

export const followUpSchema = z.object({
  abilityId: id.nullable(),
  unlockEvent: z.enum(TRIGGER_TYPES),
  requireInitialActive: z.boolean(),
  initialStateDuration: quantitySchema,
  window: quantitySchema,
  maxUses: quantitySchema,
  slot: z.literal('replace_same_slot'),
  cooldown: z.enum(['shared', 'separate', 'initial_starts_after_follow_up', 'unknown']),
  resourceCost: z.enum(['shared', 'separate', 'none', 'unknown']),
  endsInitialState: z.boolean(),
  onExpiry: z.literal('restore_original'),
  onWeaponSwap: z.enum(['cancel', 'keep', 'unknown']),
  onInterrupt: z.enum(['cancel', 'keep', 'unknown']),
  activation: z.literal('player'),
  notes: z.string(),
});

const entityBase = {
  id,
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  revision: z.number().int().min(1),
  status: z.enum(DESIGN_STATUSES),
  archived: z.boolean(),
  sample: z.boolean(),
  variantOf: id.nullable(),
  designNotes: z.string(),
  changeNote: z.string(),
};

export const abilitySchema = z.object({
  ...entityBase,
  kind: z.literal('ability'),
  icon: z.object({ glyph: z.string() }),
  shortDescription: z.string(),
  detailedDescription: z.string(),
  descriptionMode: z.enum(['generated', 'manual', 'generated_plus_manual']),
  category: z.enum(ABILITY_CATEGORIES),
  primaryArchetype: archetype.nullable(),
  secondaryArchetypes: z.array(archetype),
  mechanicTags: z.array(z.string()),
  sourceResearchIds: z.array(z.string()),
  activation: z.enum(ACTIVATION_TYPES),
  cooldown: quantitySchema,
  castTime: quantitySchema,
  channelDuration: quantitySchema,
  charges: quantitySchema,
  chargeRecovery: quantitySchema,
  targetType: z.enum(TARGET_TYPES),
  range: quantitySchema,
  minRange: quantitySchema,
  areaRadius: quantitySchema,
  coneAngle: quantitySchema,
  maxTargets: quantitySchema,
  resourceType: z.string(),
  resourceCost: quantitySchema,
  resourceGeneration: quantitySchema,
  weaponRequirements: z.string(),
  positionalRequirements: z.string(),
  activationConditions: z.string(),
  movementRestrictions: z.string(),
  counterplay: z.string(),
  animationRequirements: z.string(),
  vfxRequirements: z.string(),
  sfxRequirements: z.string(),
  effects: z.array(effectSchema),
  followUp: followUpSchema.nullable().optional(),
});

export const modifierSchema = z.object({
  id,
  scope: z.enum(['specific', 'category', 'weapon_abilities', 'all_abilities']),
  targetAbilityIds: z.array(id),
  targetCategory: z.enum(ABILITY_CATEGORIES).nullable(),
  property: z.enum(MODIFIER_PROPERTIES),
  operation: z.enum(MODIFIER_OPERATIONS),
  value: quantitySchema,
  effectId: id.nullable(),
  addedEffect: effectSchema.nullable(),
  text: z.string(),
  enabled: z.boolean().optional(),
  conditions: z.array(conditionSchema).optional(),
  conditionLogic: z.enum(['all', 'any']).optional(),
  replacementEffect: effectSchema.nullable().optional(),
});


export const passiveRuleSchema = z.object({
  id,
  trigger: z.object({
    type: z.enum(TRIGGER_TYPES),
    abilityIds: z.array(id),
    abilityCategory: z.enum(ABILITY_CATEGORIES).nullable(),
    threshold: quantitySchema,
    thresholdDirection: z.enum(['below', 'above']),
    weaponId: id.nullable(),
    text: z.string(),
    estimatedRate: quantitySchema,
    filters: triggerFiltersSchema.optional(),
    alternatives: z
      .array(
        z.object({
          id,
          type: z.enum(TRIGGER_TYPES),
          abilityIds: z.array(id),
          abilityCategory: ABILITY_CATEGORY_ENUM.nullable(),
          text: z.string(),
          estimatedRate: quantitySchema,
          filters: triggerFiltersSchema.optional(),
          conditions: z.array(conditionSchema),
        }),
      )
      .optional(),
    alternativesOverlap: z.enum(['disjoint', 'overlapping', 'unknown']).optional(),
  }),
  conditionLogic: z.enum(['all', 'any']),
  conditions: z.array(conditionSchema),
  effects: z.array(effectSchema),
  modifiers: z.array(modifierSchema),
  restrictions: z.object({
    probability: quantitySchema,
    internalCooldown: quantitySchema,
    duration: quantitySchema,
    maxStacks: quantitySchema,
    stacking: z.enum(STACKING_BEHAVIORS),
    refresh: z.enum(REFRESH_POLICIES),
    targetLimit: quantitySchema,
    oncePerEvent: z.boolean(),
    preventRecursion: z.boolean(),
    custom: z.string(),
  }),
});

export const passiveSchema = z.object({
  ...entityBase,
  kind: z.literal('passive'),
  icon: z.object({ glyph: z.string() }),
  shortDescription: z.string(),
  detailedDescription: z.string(),
  descriptionMode: z.enum(['generated', 'manual', 'generated_plus_manual']),
  category: z.enum(PASSIVE_CATEGORIES),
  primaryArchetype: archetype.nullable(),
  secondaryArchetypes: z.array(archetype),
  mechanicTags: z.array(z.string()),
  sourceResearchIds: z.array(z.string()),
  enabledByDefault: z.boolean(),
  rules: z.array(passiveRuleSchema),
});

export const masteryPathSchema = z.object({
  id,
  name: z.string(),
  description: z.string(),
  nodes: z
    .array(z.object({ rank: z.union([z.literal(2), z.literal(4), z.literal(6), z.literal(8), z.literal(10)]), slotType: z.enum(['active', 'passive']), refId: id.nullable() }))
    .length(5),
  icon: z.object({ iconId: z.string().min(1).max(200) }).optional(),
});

const statOverrides = z.object({
  maxHealth: z.number().finite().optional(),
  armor: z.number().finite().optional(),
  resistance: z.number().finite().optional(),
  critChance: z.number().finite().optional(),
  critDamage: z.number().finite().optional(),
  blockChance: z.number().finite().optional(),
  parryChance: z.number().finite().optional(),
  dodgeChance: z.number().finite().optional(),
  movementSpeed: z.number().finite().optional(),
  resourceCapacity: z.number().finite().optional(),
  resourceRegen: z.number().finite().optional(),
});

export const classSchema = z.object({
  ...entityBase,
  kind: z.literal('class'),
  archetype,
  secondaryArchetypes: z.array(archetype),
  description: z.string(),
  identityNotes: z.string(),
  resourceType: z.string(),
  baseAbilityIds: z.array(id.nullable()).length(10),
  masteryPaths: z.array(masteryPathSchema).length(3),
  statOverrides,
  derivedFromClassId: id.nullable(),
  derivedFromSnapshotId: id.nullable(),
  icon: z.object({ iconId: z.string().min(1).max(200) }).optional(),
});

export const weaponSchema = z.object({
  ...entityBase,
  kind: z.literal('weapon'),
  description: z.string(),
  weaponCategory: z.string(),
  hands: z.enum(WEAPON_HANDS),
  baseDamage: quantitySchema,
  attackInterval: quantitySchema,
  attackRange: quantitySchema,
  autoAttackBehavior: z.string(),
  damageType: z.enum(['physical', 'magical', 'mixed', 'unknown']),
  abilityIds: z.array(id.nullable()).length(4),
  compatibleClassIds: z.array(id),
  weaponTags: z.array(z.string().max(60)).optional(),
  mainHandType: z.string().optional(),
  offHandType: z.string().optional(),
});

export const buildSchema = z.object({
  ...entityBase,
  kind: z.literal('build'),
  classId: id,
  selectedBaseAbilityIds: z.array(id).max(4),
  masteryPoints: z.array(z.number().int().min(0).max(10)).length(3).refine((p) => p.reduce((a, b) => a + b, 0) <= 12, 'More than 12 mastery points'),
  equippedMasteryActiveIds: z.array(id).max(2),
  passiveToggles: z.record(z.string(), z.boolean()),
  weaponSetIds: z.array(id.nullable()).length(2),
  activeWeaponIndex: z.union([z.literal(0), z.literal(1)]),
  scenarioId: id.nullable(),
});

const num = z.number().finite();
export const rulesSchema = z.object({
  id: z.literal('global'),
  revision: z.number().int().min(1),
  updatedAt: z.string(),
  provisional: z.boolean(),
  maxHealth: num.min(0),
  damageTypes: z.array(z.string()),
  damageModel: z.enum(['flat_mitigation', 'armor_rating']),
  armorConstant: num.positive(),
  baseArmor: num.min(0),
  baseResistance: num.min(0),
  mitigationCap: num.min(0).max(100),
  critChance: num.min(0).max(100),
  critDamage: num.min(0),
  blockChance: num.min(0).max(100),
  parryChance: num.min(0).max(100),
  dodgeChance: num.min(0).max(100),
  movementSpeed: num.min(0),
  resourceCapacity: num.min(0),
  resourceRegen: num.min(0),
  ccImmunityDuration: num.min(0),
  diminishingReturns: z.object({ enabled: z.boolean(), steps: z.array(num.min(0).max(100)) }),
  healingSuppression: num.min(0).max(100),
  healingModifier: num,
  areaTargetCap: num.min(0),
  globalCooldown: num.min(0),
  weaponSwapCooldown: num.min(0),
  buffStacking: z.enum(['highest_only', 'additive', 'multiplicative']),
  debuffStacking: z.enum(['highest_only', 'additive', 'multiplicative']),
  notes: z.string(),
});

export const scenarioSchema = z.object({
  id,
  name: z.string().min(1),
  builtin: z.boolean(),
  description: z.string(),
  encounterDuration: num.positive(),
  incomingDamagePerSecond: num.min(0),
  nearbyEnemies: num.min(0),
  nearbyAllies: num.min(0),
  hitProbability: num.min(0).max(100),
  critProbability: num.min(0).max(100),
  meleeUptime: num.min(0).max(100),
  blockFrequency: num.min(0),
  dodgeFrequency: num.min(0),
  interruptFrequency: num.min(0),
  ccResistance: num.min(0).max(100),
  targetMitigation: num.min(0).max(100),
  healingAvailability: num.min(0).max(100),
  resourceAvailability: num.min(0).max(100),
  updatedAt: z.string(),
  revision: z.number().int().min(1),
});

export const balanceTargetSchema = z.object({
  id,
  metric: z.enum(BALANCE_METRICS),
  label: z.string(),
  scope: z.union([
    z.object({ kind: z.literal('all') }),
    z.object({ kind: z.literal('category'), category: z.enum(ABILITY_CATEGORIES) }),
    z.object({ kind: z.literal('archetype'), archetype }),
    z.object({ kind: z.literal('capstone') }),
  ]),
  min: num.nullable(),
  max: num.nullable(),
  enabled: z.boolean(),
  notes: z.string(),
});

export const annotationSchema = z.object({
  id: z.string().min(1),
  primaryArchetype: archetype.nullable(),
  secondaryArchetypes: z.array(archetype).nullable(),
  addedTags: z.array(z.string()),
  removedTags: z.array(z.string()),
  customFamilyIds: z.array(z.string()),
  favorite: z.boolean(),
  shortlistIds: z.array(z.string()),
  notes: z.string(),
  reviewStatus: z.enum(REVIEW_STATUSES),
  relevance: z.enum(RELEVANCE),
  applicability: z.enum(APPLICABILITY).nullable(),
  updatedAt: z.string(),
});

export const snapshotContentSchema = z.object({
  class: classSchema,
  abilities: z.array(abilitySchema),
  passives: z.array(passiveSchema),
  weapons: z.array(weaponSchema),
  rules: rulesSchema,
  scenarios: z.array(scenarioSchema),
  builds: z.array(buildSchema),
  balanceTargets: z.array(balanceTargetSchema),
});

export const snapshotSchema = z.object({
  id,
  name: z.string(),
  classId: id,
  classRevision: z.number().int(),
  createdAt: z.string(),
  note: z.string(),
  status: z.enum(DESIGN_STATUSES),
  locked: z.boolean(),
  archived: z.boolean(),
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  schemaVersion: z.number().int(),
  experimentId: id.nullable(),
  sample: z.boolean(),
  content: snapshotContentSchema,
});

export const ENTITY_SCHEMAS = {
  abilities: abilitySchema,
  passives: passiveSchema,
  classes: classSchema,
  weapons: weaponSchema,
  builds: buildSchema,
  scenarios: scenarioSchema,
  targets: balanceTargetSchema,
  annotations: annotationSchema,
  snapshots: snapshotSchema,
} as const;

/** Validate an array of records; returns valid records and per-record errors. */
export function validateRecords<T>(schema: z.ZodType<T>, records: unknown[]): { valid: T[]; errors: { index: number; id: string | null; message: string }[] } {
  const valid: T[] = [];
  const errors: { index: number; id: string | null; message: string }[] = [];
  records.forEach((r, index) => {
    const res = schema.safeParse(r);
    if (res.success) valid.push(res.data);
    else {
      const rid = r && typeof r === 'object' && typeof (r as { id?: unknown }).id === 'string' ? (r as { id: string }).id : null;
      errors.push({ index, id: rid, message: res.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
    }
  });
  return { valid, errors };
}

export function jsonSchemaFor(name: keyof typeof ENTITY_SCHEMAS | 'rules'): unknown {
  const s = name === 'rules' ? rulesSchema : ENTITY_SCHEMAS[name];
  return z.toJSONSchema(s as z.ZodType, { unrepresentable: 'any' });
}
