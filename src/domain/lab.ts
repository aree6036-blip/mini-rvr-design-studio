/**
 * Balance Lab report (DS-09): one pass over a loadout under one scenario.
 * Pure function of (loadout, rules, scenario, targets); the UI only renders it.
 *
 * For every ability it computes the analysis of the ORIGINAL definition and of the MODIFIED
 * definition (enabled passives applied via `applyModifiers`), so designers always see both.
 * Balance-target checks run on the modified values (what the player would actually have).
 */
import type { BalanceTarget, CombatRules, Id, ScenarioProfile } from './types';
import type { Loadout, LoadoutAbility, LoadoutPassive } from './loadout';
import { enabledPassives } from './loadout';
import { abilityCycle, analyzeAbility, analyzePassive, analyzeWeapon, survivability, type AbilityAnalysis, type BalanceContext, type Metric, type RuleAnalysis } from './balance';
import { applyModifiers, type ModificationResult } from './modifiers';
import { checkTargets, modifierConflicts, validateAbility, validateBuild, validatePassive, type DesignWarning } from './validation';

export interface LabAbility {
  entry: LoadoutAbility;
  mod: ModificationResult;
  original: AbilityAnalysis;
  modified: AbilityAnalysis;
  /** True when enabled passives change at least one value of this ability. */
  changed: boolean;
  warnings: DesignWarning[];
}

export interface LabPassive {
  entry: LoadoutPassive;
  rules: RuleAnalysis[];
  warnings: DesignWarning[];
}

export interface LabWeapon {
  weaponId: Id;
  name: string;
  metrics: Metric[];
}

export interface LabReport {
  ctx: BalanceContext;
  abilities: LabAbility[];
  passives: LabPassive[];
  weapons: LabWeapon[];
  activeWeaponId: Id | null;
  survivability: Metric[];
  /** Every warning of the loadout, de-duplicated by key. */
  warnings: DesignWarning[];
  problems: string[];
}

export interface LabOptions {
  /** Apply conditional modifiers (non-"always" triggers or rules with conditions). Default true. */
  includeConditional?: boolean;
}

function dedupe(ws: DesignWarning[]): DesignWarning[] {
  const seen = new Set<string>();
  const out: DesignWarning[] = [];
  for (const w of ws) {
    const k = `${w.entityId}|${w.code}|${w.detailKey}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(w);
  }
  return out;
}

export function analyzeLoadout(lo: Loadout, rules: CombatRules, scenario: ScenarioProfile, targets: BalanceTarget[], opts: LabOptions = {}): LabReport {
  const ctx: BalanceContext = { rules, scenario, classStats: lo.classStats };
  const includeConditional = opts.includeConditional ?? true;
  const passives = enabledPassives(lo);
  const archetype = lo.cls?.archetype ?? null;
  const allAbilityIds = new Set(lo.abilityById.keys());

  const abilities: LabAbility[] = lo.abilities.map((entry) => {
    const mod = applyModifiers(entry.ability, passives, includeConditional);
    const original = analyzeAbility(entry.ability, ctx);
    const modified = mod.applied.length ? analyzeAbility(mod.modified, ctx) : original;
    const warnings = [
      ...validateAbility(entry.ability, allAbilityIds),
      ...checkTargets(mod.modified, modified, targets, { archetype, capstone: entry.capstone }),
    ];
    for (const c of mod.conflicts)
      warnings.push({ entityId: entry.ability.id, entityKind: 'ability', code: 'modifier_conflict', detailKey: c, severity: 'warning', message: `Conflicting modifiers: ${c}`, inputsHash: c });
    return { entry, mod, original, modified, changed: mod.applied.length > 0, warnings };
  });

  const cycleById = (id: Id): number | null => {
    const a = lo.abilityById.get(id);
    return a ? abilityCycle(a, rules) : null;
  };
  const labPassives: LabPassive[] = lo.passives.map((entry) => ({
    entry,
    rules: analyzePassive(entry.passive, ctx, cycleById),
    warnings: validatePassive(entry.passive, lo.abilityById),
  }));

  const weapons: LabWeapon[] = lo.weapons.map((w) => ({ weaponId: w.id, name: w.name, metrics: analyzeWeapon(w, ctx) }));

  const warnings = dedupe([
    ...abilities.flatMap((a) => a.warnings),
    ...labPassives.filter((p) => p.entry.enabled).flatMap((p) => p.warnings),
    ...modifierConflicts(passives),
    ...(lo.build && lo.cls ? validateBuild(lo.build, lo.cls, new Map(lo.weapons.map((w) => [w.id, w]))) : []),
  ]);

  return { ctx, abilities, passives: labPassives, weapons, activeWeaponId: lo.activeWeapon?.id ?? null, survivability: survivability(ctx), warnings, problems: lo.problems };
}
