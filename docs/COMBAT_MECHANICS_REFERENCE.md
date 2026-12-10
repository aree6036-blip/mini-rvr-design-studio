# Combat mechanics reference (schema 2, CME-01..13)

All structured mechanics are defined once in `src/domain/mechanics.ts` (registry + pure math) and
stored through the zod schemas in `src/domain/schemas.ts`. Editors, generated descriptions,
validation (`src/domain/mechanicsValidation.ts`), Player Preview, Balance Lab (`balance.ts`,
`derived.ts`, `lab.ts`), Compare, exports and snapshots read from the registry, so every mechanic
works for any class, weapon, ability or passive. Nothing here is a combat simulation: each number
is a closed-form estimate under stated assumptions; unknown inputs stay unknown (never 0) and
unsupported analysis is labelled "unsupported", never estimated.

## Where to edit what

| Mechanic | Editor | Stored as |
|---|---|---|
| Attribute changes (armor, crit, parry, ...) | Ability/Passive effects: "Attribute modifier" | `Effect{type:'attribute_modifier', params:{attribute, operation, value, duration}}` |
| Effect lifetime | every effect: "Lifetime" | `Effect.lifetime` |
| Weapon conditions | Passive rule conditions; ability modifiers; effect conditions | `PassiveCondition{type:'weapon_wielded'|'weapon_in_loadout', weaponFilter}` |
| Ability-specific modifiers | Passive rule "Ability modifiers" | `AbilityModifier{targetAbilityIds, property, operation, value, conditions, enabled}` |
| Directional crit triggers, disrupt | Passive trigger | `PassiveTrigger.type` |
| Trigger filters | Passive trigger "Filters" | `PassiveTrigger.filters` |
| Alternative triggers (OR) | Passive trigger "Alternatives" | `PassiveTrigger.alternatives`, `alternativesOverlap` |
| Incoming crit modifiers | Attribute modifier (crit attributes) | see attributes |
| Follow-up abilities | Ability "Follow-up" section | `Ability.followUp` |
| Recipients / area allies | every effect: "Recipients" | `Effect.recipients` |
| Barrier reapplication | Barrier effect params | `params.reapplication`, `maxCapacity`, `maxCount`, `comparisonBasis` |
| Refresh / proc timing | Passive rule restrictions | `restrictions.refresh`, ICD, stacking |
| Weapon tags | Weapon Set designer | `WeaponSet.weaponTags`, `mainHandType`, `offHandType` |
| CC duration modifiers | Effect "CC duration modifier" | `Effect{type:'cc_duration_modifier', params:{ccCategory, operation, value, minDuration}}` |

## CME-01 Attributes

Operations: `add` (flat), `percent` (relative to base), `percentage_points` (for chance attributes),
`multiply`, `set`. Order: set → + flat and pp → × (1 + Σ%/100) → × multipliers → clamp to bounds.

| Attribute | Unit | Analysis |
|---|---|---|
| max_health, armor, resistance | hp / rating | numeric (armor/resistance feed mitigation = R / (R + K), capped) |
| strength, toughness, willpower | none | **unsupported**: the combat rules define no conversion |
| damage_dealt, healing_dealt, damage_taken, healing_received | % (base 100) | numeric |
| movement_speed | studs/s | numeric |
| crit_chance_dealt, crit_damage_dealt | % | numeric |
| crit_chance_received | % (base = rules crit chance) | numeric |
| crit_bonus_damage_received | % of bonus portion | numeric (100 + 50 × 0.85 = 142.5) |
| crit_damage_received_total | % of whole crit | numeric (150 × 0.85 = 127.5) |
| block/parry/dodge_chance | % | numeric (avoidance treats rolls as independent) |
| disrupt_chance | % | **unsupported**: no base disrupt chance |
| resource_capacity, resource_regen | resource | numeric |

Example: armor 500, K 1000, +15% relative → 575 → 36.51% mitigation (not +15% mitigation; direct
mitigation is the separate `damage_taken` attribute).

## CME-02 Weapon conditions

`weapon_wielded` = the active weapon set matches the filter; `weapon_in_loadout` = any equipped set
matches. Filter: specific sets, categories, tags, hands, main/off-hand types. Class potential
(no build) has no active weapon, so these rules show as **conditional**. Player Preview evaluates
them for the active set and updates on weapon swap; the passive stays enabled.

Weapon tags (free tags plus suggestions great_weapon, shield, dual_wield, ranged, magical, melee,
one_handed, two_handed, off_hand) and main/off-hand types on weapon sets feed these filters.

## CME-03 Ability-specific modifiers

Target abilities by id (or category). Properties: damage, healing, barrier, cooldown, cast time,
channel duration, charges, charge recovery, range, minimum range, radius, cone angle, target cap,
resource cost/generation, effect duration, tick interval, max stacks, magnitude of one effect,
add/remove/replace effect, targeting, activation, behavior, weapon requirements. Ops: add, percent,
multiply, set, text. Final = (base or set + Σadd) × (1 + Σ%/100) × Πmultiply; structural changes
apply remove → replace → add. Modifiers can be disabled and can carry conditions; an inactive modifier
is listed with its reason, never applied. Base definitions are never changed.

## CME-04 Directional triggers

`critical_hit_dealt`, `critical_hit_received`, `noncritical_hit_dealt/received`,
`critical_heal_dealt/received`, `successful_disrupt`. Legacy `critical_hit` (no direction) is kept,
flagged "legacy", and never reinterpreted.

## CME-05 Incoming critical modifiers
See attributes. Derived panel shows incoming crit hit (normal = 100), chance and expected multiplier.

## CME-06 Alternative triggers
OR list sharing the rule's ICD/refresh. Rate estimate: sum of parts when `disjoint`; flagged
approximate when `overlapping` or `unknown`. Any unknown part makes the combined rate unknown
(known part still reported).

## CME-07 Incoming crit chance
`crit_chance_received` with `percentage_points` (10% → 5%) or `percent` (10% → 9.5%), bounded 0..100.

## CME-08 Follow-ups
`Ability.followUp{abilityId, unlockEvent, requireInitialActive, initialStateDuration, window, maxUses,
slot, cooldown, resourceCost, endsInitialState, onExpiry, onWeaponSwap, onInterrupt, activation}`. Deterministic state machine (`stepFollowUp`): ready →
initial_active → follow_up_available → consumed / expired; weapon swap and interrupt reset.
Cycles and missing references are invalid. Snapshots and exports include the follow-up closure.

## CME-09 Recipients
Type (self, target, attacker, triggering ally, protected ally, nearby allies/enemies, group, squad,
realm in area), origin, radius, cap, include self, priority. Balance multiplies by the recipient
count only when it is known; otherwise the group total is unknown.

## CME-10 Barrier reapplication
Policies: unspecified (legacy), ignore while active, refresh duration, restore capacity, replace,
replace if stronger, add capacity to cap, independent stacks. Balance reports **barrier potential**
(capacity × activations); **absorbed** amount is unsupported (needs a damage timeline).

## CME-11 Refresh and proc timing
Policies: refresh, extend, no refresh, ignore while active, replace, after expiry (ICD from expiry).
Uptime with rate r, duration d, ICD c: no_refresh/ignore (and refresh with c ≥ d): lockout L = max(c, d),
activations = r / (1 + r·L), uptime = activations × d; after_expiry: L = d + c; refresh with c = 0:
1 − e^(−r·d); extend or refresh with 0 < c < d: approximate upper bound (flagged). `procTimeline` explains event by event.

## CME-12 Lifetime modes
instant, fixed duration, while enabled, while condition true, while eligible weapon wielded, until
consumed, until cancelled, while channeling, unknown. No huge/zero/Infinity durations for permanent
effects; duration is only required for fixed. A permanent effect stops when the passive is disabled
or its condition is false. Missing lifetime on old data = fixed (legacy).

## CME-13 CC duration modifiers
Category or group (all movement-impairing, all hard CC, all). Percent ops sum, then add, then floor at
`minDuration`. Derived panel uses a 5 s reference (slow −50% → 2.5 s).

## Validation categories
invalid · incomplete · design · unsupported · discrepancy (description vs structure, e.g. "armor" text
on a mitigation effect, "will not refresh" with refresh policy, 209 vs 125 damage, periodic totals) ·
legacy (schema-1 constructs kept as they were).
