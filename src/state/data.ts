/**
 * Reactive data hooks over IndexedDB (Dexie liveQuery). Workspaces read data only through
 * these hooks (or the repository) so every view stays consistent with the working store.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo } from 'react';
import { getDb } from '@/db/db';
import type {
  Ability,
  BalanceTarget,
  ClassDesign,
  CombatRules,
  Experiment,
  Id,
  MechanicFamily,
  MechanicTag,
  Passive,
  PlayerBuild,
  ResearchAnnotation,
  ResearchDatasetInfo,
  ScenarioProfile,
  Shortlist,
  Snapshot,
  WarningAcknowledgement,
  WeaponSet,
  WorkspaceMeta,
} from '@/domain/types';
import type { WorkspaceData } from '@/domain/snapshot';

const EMPTY: never[] = [];

export const useAbilities = (): Ability[] => useLiveQuery(() => getDb().abilities.toArray(), [], EMPTY as Ability[]);
export const usePassives = (): Passive[] => useLiveQuery(() => getDb().passives.toArray(), [], EMPTY as Passive[]);
export const useClasses = (): ClassDesign[] => useLiveQuery(() => getDb().classes.toArray(), [], EMPTY as ClassDesign[]);
export const useWeapons = (): WeaponSet[] => useLiveQuery(() => getDb().weapons.toArray(), [], EMPTY as WeaponSet[]);
export const useBuilds = (): PlayerBuild[] => useLiveQuery(() => getDb().builds.toArray(), [], EMPTY as PlayerBuild[]);
export const useScenarios = (): ScenarioProfile[] => useLiveQuery(() => getDb().scenarios.toArray(), [], EMPTY as ScenarioProfile[]);
export const useTargets = (): BalanceTarget[] => useLiveQuery(() => getDb().targets.toArray(), [], EMPTY as BalanceTarget[]);
export const useAcks = (): WarningAcknowledgement[] => useLiveQuery(() => getDb().acks.toArray(), [], EMPTY as WarningAcknowledgement[]);
export const useSnapshots = (): Snapshot[] => useLiveQuery(() => getDb().snapshots.orderBy('createdAt').reverse().toArray(), [], EMPTY as Snapshot[]);
export const useExperiments = (): Experiment[] => useLiveQuery(() => getDb().experiments.toArray(), [], EMPTY as Experiment[]);
export const useAnnotations = (): ResearchAnnotation[] => useLiveQuery(() => getDb().annotations.toArray(), [], EMPTY as ResearchAnnotation[]);
export const useShortlists = (): Shortlist[] => useLiveQuery(() => getDb().shortlists.toArray(), [], EMPTY as Shortlist[]);
export const useFamilies = (): MechanicFamily[] => useLiveQuery(() => getDb().families.toArray(), [], EMPTY as MechanicFamily[]);
export const useTags = (): MechanicTag[] => useLiveQuery(() => getDb().tags.toArray(), [], EMPTY as MechanicTag[]);
export const useRules = (): CombatRules | undefined => useLiveQuery(() => getDb().rules.get('global'), []);
export const useResearchInfo = (): ResearchDatasetInfo | undefined | null => useLiveQuery(async () => (await getDb().researchInfo.get('current')) ?? null, [], undefined);
export const useMeta = (): WorkspaceMeta | undefined => useLiveQuery(() => getDb().meta.get('workspace'), []);

export function useAbility(id: Id | undefined): Ability | undefined | null {
  return useLiveQuery(async () => (id ? ((await getDb().abilities.get(id)) ?? null) : null), [id], undefined);
}
export function usePassive(id: Id | undefined): Passive | undefined | null {
  return useLiveQuery(async () => (id ? ((await getDb().passives.get(id)) ?? null) : null), [id], undefined);
}
export function useClass(id: Id | undefined): ClassDesign | undefined | null {
  return useLiveQuery(async () => (id ? ((await getDb().classes.get(id)) ?? null) : null), [id], undefined);
}
export function useWeapon(id: Id | undefined): WeaponSet | undefined | null {
  return useLiveQuery(async () => (id ? ((await getDb().weapons.get(id)) ?? null) : null), [id], undefined);
}

export function useById<T extends { id: string }>(list: T[]): Map<string, T> {
  return useMemo(() => new Map(list.map((x) => [x.id, x])), [list]);
}

/** Everything needed for snapshots, comparisons and exports, in one live query. */
export function useWorkspaceData(): WorkspaceData | undefined {
  return useLiveQuery(async () => {
    const db = getDb();
    const [classes, abilities, passives, weapons, builds, rules, scenarios, targets] = await Promise.all([
      db.classes.toArray(),
      db.abilities.toArray(),
      db.passives.toArray(),
      db.weapons.toArray(),
      db.builds.toArray(),
      db.rules.get('global'),
      db.scenarios.toArray(),
      db.targets.toArray(),
    ]);
    if (!rules) return undefined;
    return { classes, abilities, passives, weapons, builds, rules, scenarios, targets };
  }, []);
}

export async function loadWorkspaceData(): Promise<WorkspaceData> {
  const db = getDb();
  const [classes, abilities, passives, weapons, builds, rules, scenarios, targets] = await Promise.all([
    db.classes.toArray(),
    db.abilities.toArray(),
    db.passives.toArray(),
    db.weapons.toArray(),
    db.builds.toArray(),
    db.rules.get('global'),
    db.scenarios.toArray(),
    db.targets.toArray(),
  ]);
  if (!rules) throw new Error('Global combat rules are missing.');
  return { classes, abilities, passives, weapons, builds, rules, scenarios, targets };
}
