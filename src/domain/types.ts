/**
 * Core data model for Mini RvR Design Studio.
 *
 * Conventions:
 *  - All relationships use stable IDs, never names.
 *  - Numbers that may be unknown are `Quantity` objects. `value: null` + `status: 'unknown'` is
 *    never treated as zero anywhere in the application.
 *  - Research records (`ResearchEntry`) are immutable imported data. Designer edits go to
 *    `ResearchAnnotation`, keyed by the research id.
 *  - Mini RvR entities carry a monotonically increasing `revision`. Snapshots store complete
 *    copies, so later edits can never change a snapshot.
 */

/**
 * Schema history (see SCHEMA_MIGRATIONS.md):
 *  1 - initial release.
 *  2 - structured combat mechanics (CME-01..13) and class/mastery icons (ICON-01..06).
 *      All new fields are OPTIONAL; schema-1 records are valid schema-2 records and are never
 *      reinterpreted (legacy ambiguity is flagged by validation instead).
 */
export const APP_SCHEMA_VERSION = 2;

export type Id = string;

export const ARCHETYPES = ['Tank', 'Melee DPS', 'Ranged DPS', 'Mage DPS', 'Healer', 'Utility'] as const;
export type Archetype = (typeof ARCHETYPES)[number];

export const DESIGN_STATUSES = [
  'draft',
  'experimental',
  'ready_for_review',
  'approved',
  'implemented',
  'archived',
] as const;
export type DesignStatus = (typeof DESIGN_STATUSES)[number];

export const DESIGN_STATUS_LABELS: Record<DesignStatus, string> = {
  draft: 'Draft',
  experimental: 'Experimental',
  ready_for_review: 'Ready for review',
  approved: 'Approved',
  implemented: 'Implemented',
  archived: 'Archived',
};

// ---------------------------------------------------------------------------------------------
// Quantities and units
// ---------------------------------------------------------------------------------------------

export const UNITS = [
  's', // seconds
  'hp', // health points (damage, healing, barrier)
  '%', // percent (0-100 scale)
  'studs', // Roblox distance
  'deg', // degrees
  'targets',
  'stacks',
  'count',
  'resource', // class resource points
  'per_s', // events per second
  'per_min', // events per minute
  'x', // multiplier
  'armor', // armor rating points
  'pp', // percentage points (absolute change of a percentage)
  'studs_per_s', // movement speed
  'none',
] as const;
export type Unit = (typeof UNITS)[number];

export const UNIT_LABELS: Record<Unit, string> = {
  s: 's',
  hp: 'HP',
  '%': '%',
  studs: 'studs',
  deg: '°',
  targets: 'targets',
  stacks: 'stacks',
  count: '',
  resource: 'res',
  per_s: '/s',
  per_min: '/min',
  x: '×',
  armor: 'armor',
  pp: 'pp',
  studs_per_s: 'studs/s',
  none: '',
};

/**
 * set: value is a designer-entered number.
 * unknown: not yet decided / not known (never zero).
 * not_applicable: property does not apply to this definition.
 */
export type QuantityStatus = 'set' | 'unknown' | 'not_applicable';

export interface Quantity {
  value: number | null;
  unit: Unit;
  status: QuantityStatus;
}

// ---------------------------------------------------------------------------------------------
// Research (imported, immutable)
// ---------------------------------------------------------------------------------------------

export interface SourceQuantity {
  value: number | null;
  unit: string | null;
  status: string; // e.g. source_api, source_wiki, unknown, unverified
  mode?: string | null;
  note?: string | null;
}

/** Imported research record. Shape follows schemas/research-entry.schema.json of the archive. */
export interface ResearchEntry {
  id: string;
  legacy_ids?: string[];
  source_api_id?: number | string | number[] | null;
  original_name: string;
  source_game: 'GW2' | 'RoR';
  realm?: string | null;
  profession: string;
  available_to?: string[];
  specialization: string | null;
  content_type: string;
  kind: 'active' | 'passive';
  tier?: string | null;
  unlock?: Record<string, unknown> | null;
  description: string;
  source_description: string | null;
  primary_archetype: Archetype;
  secondary_archetypes: Archetype[];
  archetype_tags?: Archetype[];
  classification_rationale: string;
  mechanic_tags: string[];
  mechanic_families: string[];
  source_urls: string[];
  source_url?: string | null;
  retrieved_at: string;
  source_version: string;
  verification_status: string;
  verification_notes?: string | null;
  research_status: string;
  design_status: string;
  wvw_balance_status?: string | null;
  expansion_flag?: string | null;
  active?: Record<string, unknown> | null;
  passive?: Record<string, unknown> | null;
  mode_values?: Record<string, unknown> | null;
  raw_facts?: unknown[] | null;
  adaptation_notes?: unknown;
  [key: string]: unknown;
}

export interface MechanicTag {
  id: string;
  category: string;
  label: string;
  definition?: string;
  aliases?: string[];
}

export interface MechanicFamily {
  id: string;
  name: string;
  description: string;
  archetypes: string[];
  related_research_ids: string[];
  member_count: number;
  trigger_patterns: string[];
  effect_patterns: string[];
  implementation_complexity: string;
  design_notes: string;
  fact_basis?: string;
  /** Source family (from archive) or a designer-created custom family. */
  origin: 'research' | 'custom';
}

export interface ResearchDatasetInfo {
  key: 'current';
  name: string;
  schemaVersion: string;
  generatedAt: string;
  gw2Build: number | null;
  recordCount: number;
  contentHash: string; // sha-256 of master library JSON text
  importedAt: string;
  sourceLabel: string; // file name of the imported archive
  categories: Record<string, string>;
  totals?: Record<string, unknown>;
  archetypeIndex?: Record<string, { primary: string[]; secondary: string[] }>;
  sources?: unknown[];
}

export const APPLICABILITY = [
  'standalone_active',
  'dependent_active',
  'passive',
  'ability_modifier',
  'class_mechanic',
  'weapon_mechanic',
  'reference_only',
] as const;
export type Applicability = (typeof APPLICABILITY)[number];
export const APPLICABILITY_LABELS: Record<Applicability, string> = {
  standalone_active: 'Standalone active ability',
  dependent_active: 'Dependent active ability',
  passive: 'Passive',
  ability_modifier: 'Ability modifier',
  class_mechanic: 'Class mechanic',
  weapon_mechanic: 'Weapon mechanic',
  reference_only: 'Reference only',
};

export const REVIEW_STATUSES = ['unreviewed', 'in_review', 'reviewed', 'needs_followup'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export const RELEVANCE = ['unrated', 'high', 'medium', 'low', 'not_relevant'] as const;
export type Relevance = (typeof RELEVANCE)[number];

/** Editable annotation layer over a research record. Keyed by research id. */
export interface ResearchAnnotation {
  id: string; // research id
  primaryArchetype: Archetype | null; // correction; null = keep source classification
  secondaryArchetypes: Archetype[] | null; // null = keep source
  addedTags: string[];
  removedTags: string[];
  customFamilyIds: Id[];
  favorite: boolean;
  shortlistIds: Id[];
  notes: string;
  reviewStatus: ReviewStatus;
  relevance: Relevance;
  applicability: Applicability | null;
  updatedAt: string;
}

export interface Shortlist {
  id: Id;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------------------------
// Mini RvR designs
// ---------------------------------------------------------------------------------------------

export interface IconSpec {
  /** lucide icon name (see src/ui/icons.ts ICON_CHOICES) */
  glyph: string;
}

export interface EntityBase {
  id: Id;
  name: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  status: DesignStatus;
  archived: boolean;
  /** Demonstration content created by the sample fixture; removable. */
  sample: boolean;
  /** When this definition was created as an independent variant of another. */
  variantOf: Id | null;
  designNotes: string;
  changeNote: string;
}

export const ABILITY_CATEGORIES = ['class', 'mastery', 'weapon', 'universal', 'other'] as const;
export type AbilityCategory = (typeof ABILITY_CATEGORIES)[number];

export const ACTIVATION_TYPES = ['instant', 'cast', 'channel', 'toggle', 'ground_target', 'reactive', 'other'] as const;
export type ActivationType = (typeof ACTIVATION_TYPES)[number];

export const TARGET_TYPES = ['self', 'enemy', 'ally', 'ally_or_self', 'ground', 'area_around_self', 'cone', 'line', 'none'] as const;
export type TargetType = (typeof TARGET_TYPES)[number];

export type DescriptionMode = 'generated' | 'manual' | 'generated_plus_manual';

/** Where an effect component applies. */
export const EFFECT_TARGETS = ['target', 'self', 'enemies_in_area', 'allies_in_area', 'self_and_allies', 'ground'] as const;
export type EffectTarget = (typeof EFFECT_TARGETS)[number];

export type EffectParamValue = Quantity | string | boolean;

/** Configurable effect component. Parameters are defined by EFFECT_CATALOG in effects.ts. */
export interface Effect {
  id: Id;
  type: string; // key into EFFECT_CATALOG
  target: EffectTarget;
  params: Record<string, EffectParamValue>;
  /** Optional condition text (e.g. "if target is below 50% health"). */
  condition: string;
  notes: string;
  // --- schema 2 (all optional; absent = legacy behaviour) -----------------------------------
  /** CME-12 explicit lifetime. Absent = legacy: lifetime implied by the duration field. */
  lifetime?: LifetimeMode;
  /** CME-02 structured conditions on this single effect (in addition to the rule's). */
  conditions?: PassiveCondition[];
  conditionLogic?: 'all' | 'any';
  /** CME-09 explicit recipients and geometry. Absent = legacy `target`. */
  recipients?: RecipientSpec;
}

// --- Structured combat mechanics (schema 2) ---------------------------------------------------

/** CME-12: how long an effect lasts. Never encode "permanent" as a huge/zero/Infinity duration. */
export const LIFETIME_MODES = [
  'instant',
  'fixed',
  'while_enabled',
  'while_condition',
  'while_weapon_wielded',
  'until_consumed',
  'until_cancelled',
  'while_channeling',
  'unknown',
] as const;
export type LifetimeMode = (typeof LIFETIME_MODES)[number];
export const LIFETIME_LABELS: Record<LifetimeMode, string> = {
  instant: 'Instant',
  fixed: 'Fixed duration',
  while_enabled: 'Permanent while passive is enabled',
  while_condition: 'While conditions are true',
  while_weapon_wielded: 'While the eligible weapon is wielded',
  until_consumed: 'Until consumed',
  until_cancelled: 'Until cancelled',
  while_channeling: 'While channeling',
  unknown: 'Unknown (to be decided)',
};

/** CME-02: reusable weapon filter. All non-empty criteria must match (AND); `mode` inverts. */
export interface WeaponFilter {
  weaponSetIds: Id[];
  /** Matches WeaponSet.weaponCategory, case-insensitive. */
  categories: string[];
  /** Matches WeaponSet.weaponTags; every listed tag must be present. */
  tags: string[];
  hands: WeaponHands[];
  mainHandTypes: string[];
  offHandTypes: string[];
  damageTypes: ('physical' | 'magical' | 'mixed')[];
  range: 'any' | 'melee' | 'ranged';
  mode: 'include' | 'exclude';
}

/** CME-09 recipients. */
export const RECIPIENT_TYPES = [
  'self',
  'target',
  'attacker',
  'triggering_ally',
  'protected_ally',
  'nearby_allies',
  'nearby_enemies',
  'group',
  'squad',
  'realm_in_area',
] as const;
export type RecipientType = (typeof RECIPIENT_TYPES)[number];
export const RECIPIENT_ORIGINS = ['owner', 'triggering_target', 'attacker', 'triggering_ally', 'location', 'deployable'] as const;
export type RecipientOrigin = (typeof RECIPIENT_ORIGINS)[number];
export const RECIPIENT_PRIORITIES = ['unspecified', 'nearest', 'lowest_health', 'lowest_health_percent', 'random', 'highest_threat'] as const;
export type RecipientPriority = (typeof RECIPIENT_PRIORITIES)[number];

export interface RecipientSpec {
  type: RecipientType;
  origin: RecipientOrigin;
  radius: Quantity; // studs
  minRadius: Quantity; // studs
  coneAngle: Quantity; // deg
  maxTargets: Quantity; // targets
  includeSelf: 'include' | 'exclude' | 'unspecified';
  lineOfSight: 'required' | 'not_required' | 'unspecified';
  priority: RecipientPriority;
}

/** CME-04: event qualifiers for a trigger. */
export interface TriggerFilters {
  delivery: 'any' | 'direct' | 'periodic';
  damageType: 'any' | 'physical' | 'magical';
  /** Source ability (the ability that caused the event), by stable id. */
  sourceAbilityIds: Id[];
  sourceCategory: AbilityCategory | null;
  /** Source weapon of the event (e.g. "critical hits with a great weapon"). */
  sourceWeapon: WeaponFilter | null;
}

/** CME-06: an alternative trigger of the same rule (OR). */
export interface TriggerAlternative {
  id: Id;
  type: TriggerType;
  abilityIds: Id[];
  abilityCategory: AbilityCategory | null;
  text: string;
  estimatedRate: Quantity; // per_s
  filters?: TriggerFilters;
  /** Conditions that apply to this alternative only. */
  conditions: PassiveCondition[];
}

/** CME-08: conditional follow-up action of an initial ability. */
export interface FollowUpSpec {
  /** The follow-up ability (stable id). It is NOT a hotbar slot of its own. */
  abilityId: Id | null;
  /** Event that unlocks the follow-up (e.g. successful_block). */
  unlockEvent: TriggerType;
  /** The unlock event must happen while the initial ability's state is active. */
  requireInitialActive: boolean;
  /** Duration of the initial ability state (e.g. block up to 3 s). */
  initialStateDuration: Quantity; // s
  /** How long the follow-up stays available after unlocking. */
  window: Quantity; // s
  maxUses: Quantity; // count
  /** Follow-ups always replace the initial ability in the same slot (no extra hotbar slot). */
  slot: 'replace_same_slot';
  cooldown: 'shared' | 'separate' | 'initial_starts_after_follow_up' | 'unknown';
  resourceCost: 'shared' | 'separate' | 'none' | 'unknown';
  /** Using the follow-up ends the initial state (e.g. the kick ends the block). */
  endsInitialState: boolean;
  onExpiry: 'restore_original';
  onWeaponSwap: 'cancel' | 'keep' | 'unknown';
  onInterrupt: 'cancel' | 'keep' | 'unknown';
  activation: 'player';
  notes: string;
}

/** CME-11 refresh policies (lifetime), distinct from stacking policy. */
export const REFRESH_POLICIES = ['refresh', 'extend', 'no_refresh', 'ignore_while_active', 'replace', 'after_expiry'] as const;
export type RefreshPolicy = (typeof REFRESH_POLICIES)[number];
export const REFRESH_LABELS: Record<RefreshPolicy, string> = {
  refresh: 'Refresh duration',
  extend: 'Extend duration',
  no_refresh: 'No refresh (expiry unchanged)',
  ignore_while_active: 'Ignore new triggers while active',
  replace: 'Replace (new instance)',
  after_expiry: 'Re-trigger only after expiry (ICD from expiry)',
};

export interface Ability extends EntityBase {
  kind: 'ability';
  icon: IconSpec;
  shortDescription: string;
  detailedDescription: string;
  descriptionMode: DescriptionMode;
  category: AbilityCategory;
  primaryArchetype: Archetype | null;
  secondaryArchetypes: Archetype[];
  mechanicTags: string[];
  sourceResearchIds: string[];
  activation: ActivationType;
  cooldown: Quantity;
  castTime: Quantity;
  channelDuration: Quantity;
  charges: Quantity;
  chargeRecovery: Quantity;
  targetType: TargetType;
  range: Quantity;
  minRange: Quantity;
  areaRadius: Quantity;
  coneAngle: Quantity;
  maxTargets: Quantity;
  resourceType: string;
  resourceCost: Quantity;
  resourceGeneration: Quantity;
  weaponRequirements: string;
  positionalRequirements: string;
  activationConditions: string;
  movementRestrictions: string;
  counterplay: string;
  animationRequirements: string;
  vfxRequirements: string;
  sfxRequirements: string;
  effects: Effect[];
  /** CME-08 (schema 2): conditional follow-up action. */
  followUp?: FollowUpSpec | null;
}

export const PASSIVE_CATEGORIES = [
  'permanent_attribute',
  'conditional_attribute',
  'reactive',
  'ability_modifier',
  'class_mechanic',
  'trade_off',
] as const;
export type PassiveCategory = (typeof PASSIVE_CATEGORIES)[number];
export const PASSIVE_CATEGORY_LABELS: Record<PassiveCategory, string> = {
  permanent_attribute: 'Permanent attribute bonus',
  conditional_attribute: 'Conditional attribute bonus',
  reactive: 'Reactive effect',
  ability_modifier: 'Ability modifier',
  class_mechanic: 'Class mechanic',
  trade_off: 'Trade-off',
};

export const TRIGGER_TYPES = [
  'always',
  'successful_attack',
  'critical_hit',
  'successful_block',
  'successful_parry',
  'successful_dodge',
  'receive_damage',
  'deal_damage',
  'heal_ally',
  'receive_healing',
  'interrupt_enemy',
  'apply_cc',
  'use_ability',
  'use_ability_category',
  'enter_combat',
  'leave_combat',
  'defeat_enemy',
  'health_threshold',
  'resource_threshold',
  'equip_weapon',
  'custom',
  // schema 2 - directional triggers (CME-04). 'critical_hit' above is LEGACY (direction unspecified).
  'critical_hit_dealt',
  'critical_hit_received',
  'noncritical_hit_dealt',
  'noncritical_hit_received',
  'critical_heal_dealt',
  'critical_heal_received',
  'successful_disrupt',
] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];

export interface PassiveTrigger {
  type: TriggerType;
  abilityIds: Id[]; // for use_ability
  abilityCategory: AbilityCategory | null; // for use_ability_category
  threshold: Quantity; // % for health/resource thresholds
  thresholdDirection: 'below' | 'above';
  weaponId: Id | null; // equip_weapon
  text: string; // custom trigger text / extra detail
  /** Designer estimate of eligible trigger events per second, used by the Balance Lab. */
  estimatedRate: Quantity; // per_s
  // --- schema 2 ---
  filters?: TriggerFilters;
  /** CME-06: alternative triggers (OR). The same underlying event activates the rule once. */
  alternatives?: TriggerAlternative[];
  /** How alternative events overlap for rate estimates. */
  alternativesOverlap?: 'disjoint' | 'overlapping' | 'unknown';
}

export const CONDITION_TYPES = [
  'health_threshold',
  'resource_threshold',
  'weapon_equipped',
  'ability_equipped',
  'ability_used',
  'buff_present',
  'debuff_present',
  'ally_nearby',
  'enemy_nearby',
  'target_type',
  'combat_state',
  'positional',
  'mastery_requirement',
  'custom',
  // schema 2 (CME-02). 'weapon_equipped' above is LEGACY (wielded vs loadout unspecified).
  'weapon_wielded',
  'weapon_in_loadout',
] as const;
export type ConditionType = (typeof CONDITION_TYPES)[number];

export interface PassiveCondition {
  id: Id;
  type: ConditionType;
  negate: boolean;
  threshold: Quantity; // %, count or studs depending on type
  comparison: 'below' | 'above' | 'at_least' | 'at_most';
  refId: Id | null; // weapon/ability/mastery path reference
  text: string; // buff name, positional relation, custom text, etc.
  /** CME-02 (schema 2): structured weapon criteria for weapon_wielded / weapon_in_loadout. */
  weaponFilter?: WeaponFilter;
}

export const STACKING_BEHAVIORS = ['none', 'refresh', 'intensity', 'duration', 'independent', 'unbounded'] as const;
export type StackingBehavior = (typeof STACKING_BEHAVIORS)[number];

export interface PassiveRestrictions {
  probability: Quantity; // %
  internalCooldown: Quantity; // s
  duration: Quantity; // s
  maxStacks: Quantity; // stacks
  stacking: StackingBehavior;
  /** Lifetime refresh policy (CME-11). Values after 'no_refresh' are schema 2. */
  refresh: RefreshPolicy;
  targetLimit: Quantity; // targets
  oncePerEvent: boolean;
  preventRecursion: boolean;
  custom: string;
}

export const MODIFIER_PROPERTIES = [
  'damage',
  'healing',
  'cooldown',
  'cast_time',
  'duration',
  'range',
  'radius',
  'max_targets',
  'resource_cost',
  'effect_magnitude',
  'add_effect',
  'remove_effect',
  'targeting',
  'behavior',
  'weapon_requirements',
  // schema 2 (CME-03)
  'channel_duration',
  'charges',
  'charge_recovery',
  'min_range',
  'cone_angle',
  'barrier',
  'resource_generation',
  'tick_interval',
  'max_stacks',
  'replace_effect',
  'activation',
] as const;
export type ModifierProperty = (typeof MODIFIER_PROPERTIES)[number];

/** add = flat; percent = relative (summed); multiply = factor (multiplied); set = replace; text = described. */
export const MODIFIER_OPERATIONS = ['add', 'percent', 'set', 'text', 'multiply'] as const;
export type ModifierOperation = (typeof MODIFIER_OPERATIONS)[number];

export interface AbilityModifier {
  id: Id;
  scope: 'specific' | 'category' | 'weapon_abilities' | 'all_abilities';
  targetAbilityIds: Id[];
  targetCategory: AbilityCategory | null;
  property: ModifierProperty;
  operation: ModifierOperation;
  /** Numeric magnitude. For 'percent', +20 means +20%. For 'add', unit of the property. */
  value: Quantity;
  /** For effect_magnitude / remove_effect: which effect (by id) of the target ability. */
  effectId: Id | null;
  /** For add_effect. */
  addedEffect: Effect | null;
  /** Description for text-based changes (targeting, behavior, weapon requirements). */
  text: string;
  // --- schema 2 (CME-03) ---
  /** Disabled modifiers are kept but not applied. Absent = enabled. */
  enabled?: boolean;
  /** Conditions for this modifier only (e.g. great weapon wielded). */
  conditions?: PassiveCondition[];
  conditionLogic?: 'all' | 'any';
  /** For replace_effect: the replacement effect (replaces effectId). */
  replacementEffect?: Effect | null;
}

export interface PassiveRule {
  id: Id;
  trigger: PassiveTrigger;
  conditionLogic: 'all' | 'any';
  conditions: PassiveCondition[];
  effects: Effect[];
  modifiers: AbilityModifier[];
  restrictions: PassiveRestrictions;
}

export interface Passive extends EntityBase {
  kind: 'passive';
  icon: IconSpec;
  shortDescription: string;
  detailedDescription: string;
  descriptionMode: DescriptionMode;
  category: PassiveCategory;
  primaryArchetype: Archetype | null;
  secondaryArchetypes: Archetype[];
  mechanicTags: string[];
  sourceResearchIds: string[];
  enabledByDefault: boolean;
  rules: PassiveRule[];
}

// --- Class and mastery -------------------------------------------------------------------------

export const BASE_ABILITY_SLOTS = 10;
export const MASTERY_PATH_COUNT = 3;
export const MASTERY_POINTS = 12;
export const MASTERY_MAX_RANK = 10;
export const SELECTED_BASE_ABILITIES = 4;
export const EQUIPPED_MASTERY_ACTIVES = 2;
export const WEAPON_ABILITY_SLOTS = 4;
export const EQUIPPED_WEAPON_SETS = 2;

/** Approved standard unlock structure (CA-04). */
export const MASTERY_NODE_LAYOUT = [
  { rank: 2, slotType: 'passive', label: 'Passive or ability modifier' },
  { rank: 4, slotType: 'active', label: 'Active ability' },
  { rank: 6, slotType: 'passive', label: 'Passive' },
  { rank: 8, slotType: 'passive', label: 'Passive' },
  { rank: 10, slotType: 'active', label: 'Capstone active ability' },
] as const;
export type MasteryNodeRank = (typeof MASTERY_NODE_LAYOUT)[number]['rank'];

export interface MasteryNode {
  rank: MasteryNodeRank;
  slotType: 'active' | 'passive';
  refId: Id | null;
}

export interface MasteryPath {
  id: Id;
  name: string;
  description: string;
  nodes: MasteryNode[]; // always 5, ordered by rank
  /** ICON (schema 2): explicit icon assignment (registry key); absent = suggested default. */
  icon?: EntityIconRef;
}

/** ICON-02: class/mastery icon assignment, stored by registry key, independent of names. */
export interface EntityIconRef {
  /** Key in the class/mastery icon registry (e.g. "class:soldier", "mastery:soldier.guardian"). Unknown keys render a fallback and are preserved. */
  iconId: string;
}

export interface ClassStatOverrides {
  maxHealth?: number;
  armor?: number;
  resistance?: number;
  critChance?: number;
  critDamage?: number;
  blockChance?: number;
  parryChance?: number;
  dodgeChance?: number;
  movementSpeed?: number;
  resourceCapacity?: number;
  resourceRegen?: number;
}

export interface ClassDesign extends EntityBase {
  kind: 'class';
  archetype: Archetype;
  secondaryArchetypes: Archetype[];
  description: string;
  identityNotes: string;
  resourceType: string;
  baseAbilityIds: (Id | null)[]; // length 10
  masteryPaths: MasteryPath[]; // length 3
  statOverrides: ClassStatOverrides;
  /** If this class is a working copy for an experiment, the class it was derived from. */
  derivedFromClassId: Id | null;
  derivedFromSnapshotId: Id | null;
  /** ICON (schema 2): explicit class icon. */
  icon?: EntityIconRef;
}

// --- Weapons ------------------------------------------------------------------------------------

export const WEAPON_HANDS = ['one_hand', 'two_hand', 'main_and_off_hand', 'dual_wield', 'off_hand', 'other'] as const;
export type WeaponHands = (typeof WEAPON_HANDS)[number];

export interface WeaponSet extends EntityBase {
  kind: 'weapon';
  description: string;
  weaponCategory: string;
  hands: WeaponHands;
  baseDamage: Quantity; // hp per auto-attack hit
  attackInterval: Quantity; // s
  attackRange: Quantity; // studs
  autoAttackBehavior: string;
  damageType: 'physical' | 'magical' | 'mixed' | 'unknown';
  abilityIds: (Id | null)[]; // length 4
  compatibleClassIds: Id[];
  // --- schema 2 (CME-02) ---
  /** Reusable tags for weapon conditions, e.g. great_weapon, shield, ranged, magical. */
  weaponTags?: string[];
  mainHandType?: string;
  offHandType?: string;
}

/** Suggested weapon tags (free text is allowed too). */
export const SUGGESTED_WEAPON_TAGS = ['great_weapon', 'shield', 'dual_wield', 'ranged', 'magical', 'melee', 'one_handed', 'two_handed', 'off_hand'] as const;

// --- Player builds ------------------------------------------------------------------------------

export interface PlayerBuild extends EntityBase {
  kind: 'build';
  classId: Id;
  selectedBaseAbilityIds: Id[]; // <= 4
  masteryPoints: number[]; // length 3
  equippedMasteryActiveIds: Id[]; // <= 2
  /** Explicit passive toggles. Missing = passive.enabledByDefault. */
  passiveToggles: Record<Id, boolean>;
  weaponSetIds: (Id | null)[]; // length 2
  activeWeaponIndex: 0 | 1;
  scenarioId: Id | null;
}

// --- Combat rules and scenarios -----------------------------------------------------------------

export interface CombatRules {
  id: 'global';
  revision: number;
  updatedAt: string;
  /** Marks that values are placeholders rather than approved balance values. */
  provisional: boolean;
  maxHealth: number;
  damageTypes: string[];
  damageModel: 'flat_mitigation' | 'armor_rating';
  /** armor_rating model: mitigation = armor / (armor + armorConstant), capped by mitigationCap */
  armorConstant: number;
  baseArmor: number;
  baseResistance: number; // magical mitigation rating (same model as armor)
  mitigationCap: number; // %
  critChance: number; // %
  critDamage: number; // % bonus on crit (50 = 1.5x)
  blockChance: number; // %
  parryChance: number; // %
  dodgeChance: number; // %
  movementSpeed: number; // studs/s
  resourceCapacity: number;
  resourceRegen: number; // per s
  ccImmunityDuration: number; // s after a hard CC ends
  diminishingReturns: { enabled: boolean; steps: number[] }; // % duration multipliers for 1st, 2nd... application
  healingSuppression: number; // % reduction from suppression effects
  healingModifier: number; // % global healing modifier
  areaTargetCap: number;
  globalCooldown: number; // s
  weaponSwapCooldown: number; // s
  buffStacking: 'highest_only' | 'additive' | 'multiplicative';
  debuffStacking: 'highest_only' | 'additive' | 'multiplicative';
  notes: string;
}

export interface ScenarioProfile {
  id: Id;
  name: string;
  builtin: boolean;
  description: string;
  encounterDuration: number; // s
  incomingDamagePerSecond: number; // hp/s
  nearbyEnemies: number;
  nearbyAllies: number;
  hitProbability: number; // %
  critProbability: number; // %
  meleeUptime: number; // %
  blockFrequency: number; // per minute (blocks performed by the evaluated character)
  dodgeFrequency: number; // per minute
  interruptFrequency: number; // per minute
  ccResistance: number; // % duration reduction
  targetMitigation: number; // %
  healingAvailability: number; // % of healing that lands on a target that needs it
  resourceAvailability: number; // %
  updatedAt: string;
  revision: number;
}

export const BALANCE_METRICS = [
  'damage_per_use',
  'damage_per_cooldown_second',
  'healing_per_use',
  'healing_per_cooldown_second',
  'mitigation_percent',
  'barrier_amount',
  'control_duration',
  'control_uptime',
  'effect_uptime',
  'resource_cost',
  'max_targets',
  'cooldown',
] as const;
export type BalanceMetric = (typeof BALANCE_METRICS)[number];

export interface BalanceTarget {
  id: Id;
  metric: BalanceMetric;
  label: string;
  /** Applies to: all, an ability category, an archetype, or capstones. */
  scope: { kind: 'all' } | { kind: 'category'; category: AbilityCategory } | { kind: 'archetype'; archetype: Archetype } | { kind: 'capstone' };
  min: number | null;
  max: number | null;
  enabled: boolean;
  notes: string;
}

export interface WarningAcknowledgement {
  /** `${entityId}|${code}|${detailKey}` */
  id: string;
  entityId: Id;
  code: string;
  state: 'acknowledged' | 'dismissed';
  justification: string;
  /** Hash of the inputs when acknowledged. A changed hash re-opens the warning. */
  inputsHash: string;
  at: string;
}

// --- Versioning -----------------------------------------------------------------------------------

export interface SnapshotContent {
  class: ClassDesign;
  abilities: Ability[];
  passives: Passive[];
  weapons: WeaponSet[];
  rules: CombatRules;
  scenarios: ScenarioProfile[];
  builds: PlayerBuild[];
  balanceTargets: BalanceTarget[];
}

export interface Snapshot {
  id: Id;
  name: string;
  classId: Id;
  classRevision: number;
  createdAt: string;
  note: string;
  status: DesignStatus;
  locked: boolean; // approved snapshots are locked
  archived: boolean;
  contentHash: string;
  schemaVersion: number;
  experimentId: Id | null;
  sample: boolean;
  content: SnapshotContent;
}

export interface Experiment {
  id: Id;
  name: string;
  hypothesis: string;
  notes: string;
  baseClassId: Id;
  baseSnapshotId: Id | null;
  workingClassId: Id;
  status: 'active' | 'saved' | 'archived';
  createdAt: string;
  updatedAt: string;
  sample: boolean;
}

// --- Workspace / storage ----------------------------------------------------------------------------

export interface WorkspaceMeta {
  key: 'workspace';
  workspaceId: string;
  schemaVersion: number;
  createdAt: string;
  lastChangeAt: string;
  changeCounter: number;
  lastBackupAt: string | null;
  lastBackupChangeCounter: number;
  lastBackupError: string | null;
}

export interface Preference {
  key: string;
  value: unknown;
}

export interface ImportExportRecord {
  id: Id;
  at: string;
  direction: 'import' | 'export';
  kind: string;
  label: string;
  summary: string;
  counts: Record<string, number>;
}

export type DesignEntity = Ability | Passive | ClassDesign | WeaponSet | PlayerBuild;
export type DesignEntityKind = DesignEntity['kind'];
