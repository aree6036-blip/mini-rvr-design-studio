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
import { derivedReport, loadoutConditionContext, type DerivedReport } from './derived';
import type { Ability } from './types';

/** CME-08: a conditional follow-up, analysed separately from its initial ability. */
export interface LabFollowUp {
  initialId: Id;
  initialName: string;
  ability: Ability;
  analysis: AbilityAnalysis;
  note: string;
}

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
  /** Schema 2: derived attributes in the evaluated state (active weapon, enabled passives). */
  derived: DerivedReport;
  followUps: LabFollowUp[];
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
  const condCtx = loadoutConditionContext(lo);
  const weaponMap = new Map(lo.weapons.map((w) => [w.id, w]));
  const weaponName = (id: Id) => weaponMap.get(id)?.name ?? lo.abilityById.get(id)?.name ?? id;

  const abilities: LabAbility[] = lo.abilities.map((entry) => {
    const mod = applyModifiers(entry.ability, passives, includeConditional, condCtx, weaponName);
    const original = analyzeAbility(entry.ability, ctx);
    const modified = mod.applied.length ? analyzeAbility(mod.modified, ctx) : original;
    const warnings = [
      ...validateAbility(entry.ability, allAbilityIds, { abilities: lo.abilityById, weapons: weaponMap }),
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
    warnings: validatePassive(entry.passive, lo.abilityById, weaponMap),
  }));

  const weapons: LabWeapon[] = lo.weapons.map((w) => ({ weaponId: w.id, name: w.name, metrics: analyzeWeapon(w, ctx) }));

  const warnings = dedupe([
    ...abilities.flatMap((a) => a.warnings),
    ...labPassives.filter((p) => p.entry.enabled).flatMap((p) => p.warnings),
    ...modifierConflicts(passives),
    ...(lo.build && lo.cls ? validateBuild(lo.build, lo.cls, new Map(lo.weapons.map((w) => [w.id, w]))) : []),
  ]);

  const followUps: LabFollowUp[] = [];
  for (const entry of lo.abilities) {
    const f = entry.ability.followUp;
    const fa = f?.abilityId ? lo.abilityById.get(f.abilityId) : undefined;
    if (!f || !fa) continue;
    const mod = applyModifiers(fa, passives, includeConditional, condCtx, weaponName);
    followUps.push({
      initialId: entry.ability.id,
      initialName: entry.ability.name,
      ability: mod.modified,
      analysis: analyzeAbility(mod.modified, ctx),
      note: `Conditional follow-up of ${entry.ability.name}: only available after ${f.unlockEvent.replace(/_/g, ' ')}${f.requireInitialActive ? ` while ${entry.ability.name} is active` : ''}. How often that happens is not estimated, so it is not added to ${entry.ability.name}'s per-use values or to combined sums.`,
    });
  }

  return {
    ctx,
    abilities,
    passives: labPassives,
    weapons,
    activeWeaponId: lo.activeWeapon?.id ?? null,
    survivability: survivability(ctx),
    derived: derivedReport(passives, condCtx, rules, scenario, lo.classStats, weaponName),
    followUps,
    warnings,
    problems: lo.problems,
  };
}
