import type { ClassDesign, Id, Passive, PlayerBuild, WeaponSet } from './types';
import {
  EQUIPPED_MASTERY_ACTIVES,
  MASTERY_MAX_RANK,
  MASTERY_PATH_COUNT,
  MASTERY_POINTS,
  SELECTED_BASE_ABILITIES,
} from './types';

export interface UnlockedNode {
  pathIndex: number;
  rank: number;
  slotType: 'active' | 'passive';
  refId: Id | null;
}

export interface MasteryUnlocks {
  actives: UnlockedNode[];
  passives: UnlockedNode[];
  /** Unlocked nodes counted by structure even if the node is still empty in the design. */
  activeSlotsUnlocked: number;
  passiveSlotsUnlocked: number;
}

export function totalPoints(points: number[]): number {
  return points.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
}

/** Clamp a mastery allocation to the approved rules (0..10 per path, 12 total). */
export function normalizeAllocation(points: number[]): number[] {
  const out: number[] = [];
  let remaining = MASTERY_POINTS;
  for (let i = 0; i < MASTERY_PATH_COUNT; i++) {
    const raw = Math.floor(Number(points[i] ?? 0));
    const v = Math.max(0, Math.min(MASTERY_MAX_RANK, Number.isFinite(raw) ? raw : 0, remaining));
    out.push(v);
    remaining -= v;
  }
  return out;
}

export function allocationErrors(points: number[]): string[] {
  const errs: string[] = [];
  if (points.length !== MASTERY_PATH_COUNT) errs.push(`Expected ${MASTERY_PATH_COUNT} mastery paths.`);
  points.forEach((p, i) => {
    if (!Number.isInteger(p) || p < 0) errs.push(`Path ${i + 1}: rank must be a whole number ≥ 0.`);
    if (p > MASTERY_MAX_RANK) errs.push(`Path ${i + 1}: rank ${p} exceeds the ${MASTERY_MAX_RANK}-rank maximum.`);
  });
  if (totalPoints(points) > MASTERY_POINTS) errs.push(`${totalPoints(points)} points allocated; maximum is ${MASTERY_POINTS}.`);
  return errs;
}

/** Whether one more point can be added to a path. */
export function canIncrease(points: number[], pathIndex: number): boolean {
  return (points[pathIndex] ?? 0) < MASTERY_MAX_RANK && totalPoints(points) < MASTERY_POINTS;
}

/** Nodes unlock automatically when rank >= node rank (CA-04). */
export function computeUnlocks(cls: ClassDesign, points: number[]): MasteryUnlocks {
  const actives: UnlockedNode[] = [];
  const passives: UnlockedNode[] = [];
  cls.masteryPaths.forEach((path, pathIndex) => {
    const rank = points[pathIndex] ?? 0;
    for (const node of path.nodes) {
      if (rank >= node.rank) {
        const u: UnlockedNode = { pathIndex, rank: node.rank, slotType: node.slotType, refId: node.refId };
        (node.slotType === 'active' ? actives : passives).push(u);
      }
    }
  });
  return {
    actives,
    passives,
    activeSlotsUnlocked: actives.length,
    passiveSlotsUnlocked: passives.length,
  };
}

/** Structure-only unlock counts for an allocation (no class needed). */
export function unlockCounts(points: number[]): { actives: number; passives: number } {
  let actives = 0;
  let passives = 0;
  for (const rank of points) {
    if (rank >= 2) passives++;
    if (rank >= 4) actives++;
    if (rank >= 6) passives++;
    if (rank >= 8) passives++;
    if (rank >= 10) actives++;
  }
  return { actives, passives };
}

export function isPassiveEnabled(build: PlayerBuild, passiveId: Id, passive: Passive | undefined): boolean {
  const t = build.passiveToggles[passiveId];
  if (typeof t === 'boolean') return t;
  return passive ? passive.enabledByDefault : true;
}

export interface BuildIssue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
}

/**
 * Re-establish build legality after any change (allocation, class edits).
 * - Clamps allocation.
 * - Drops selected base abilities that are not in the class (or >4).
 * - Unequips mastery actives that are no longer unlocked (CA-04 / DS-06).
 * - Preserves passive toggles (a disabled passive stays disabled if re-unlocked; points never refunded).
 */
export function reconcileBuild(build: PlayerBuild, cls: ClassDesign): PlayerBuild {
  const masteryPoints = normalizeAllocation(build.masteryPoints);
  const baseIds = new Set(cls.baseAbilityIds.filter((x): x is string => !!x));
  const selected: Id[] = [];
  for (const id of build.selectedBaseAbilityIds) {
    if (baseIds.has(id) && !selected.includes(id) && selected.length < SELECTED_BASE_ABILITIES) selected.push(id);
  }
  const unlockedActiveIds = new Set(
    computeUnlocks(cls, masteryPoints)
      .actives.map((a) => a.refId)
      .filter((x): x is string => !!x),
  );
  const equipped: Id[] = [];
  for (const id of build.equippedMasteryActiveIds) {
    if (unlockedActiveIds.has(id) && !equipped.includes(id) && equipped.length < EQUIPPED_MASTERY_ACTIVES) equipped.push(id);
  }
  return { ...build, masteryPoints, selectedBaseAbilityIds: selected, equippedMasteryActiveIds: equipped };
}

export function buildIssues(build: PlayerBuild, cls: ClassDesign | undefined, weapons: Map<Id, WeaponSet>): BuildIssue[] {
  const issues: BuildIssue[] = [];
  if (!cls) {
    issues.push({ severity: 'error', code: 'missing_class', message: 'The build references a class that no longer exists.' });
    return issues;
  }
  for (const e of allocationErrors(build.masteryPoints)) issues.push({ severity: 'error', code: 'allocation', message: e });
  if (build.selectedBaseAbilityIds.length > SELECTED_BASE_ABILITIES)
    issues.push({ severity: 'error', code: 'too_many_base', message: `More than ${SELECTED_BASE_ABILITIES} class abilities selected.` });
  if (build.equippedMasteryActiveIds.length > EQUIPPED_MASTERY_ACTIVES)
    issues.push({ severity: 'error', code: 'too_many_mastery', message: `More than ${EQUIPPED_MASTERY_ACTIVES} mastery actives equipped.` });
  const baseIds = new Set(cls.baseAbilityIds.filter(Boolean));
  for (const id of build.selectedBaseAbilityIds)
    if (!baseIds.has(id)) issues.push({ severity: 'error', code: 'not_class_ability', message: 'A selected class ability is not part of this class.' });
  const unlocked = new Set(computeUnlocks(cls, build.masteryPoints).actives.map((a) => a.refId));
  for (const id of build.equippedMasteryActiveIds)
    if (!unlocked.has(id)) issues.push({ severity: 'error', code: 'locked_mastery_active', message: 'An equipped mastery active is not unlocked by the current allocation.' });
  build.weaponSetIds.forEach((wid, i) => {
    if (!wid) {
      issues.push({ severity: 'warning', code: 'empty_weapon_slot', message: `Weapon set ${i + 1} is empty.` });
      return;
    }
    const w = weapons.get(wid);
    if (!w) issues.push({ severity: 'error', code: 'missing_weapon', message: `Weapon set ${i + 1} no longer exists.` });
    else if (!w.compatibleClassIds.includes(cls.id))
      issues.push({ severity: 'error', code: 'incompatible_weapon', message: `${w.name} is not compatible with ${cls.name}.` });
  });
  if (build.weaponSetIds[0] && build.weaponSetIds[0] === build.weaponSetIds[1])
    issues.push({ severity: 'warning', code: 'duplicate_weapon', message: 'Both weapon slots hold the same weapon set.' });
  if (build.selectedBaseAbilityIds.length < SELECTED_BASE_ABILITIES)
    issues.push({ severity: 'warning', code: 'open_base_slots', message: `${SELECTED_BASE_ABILITIES - build.selectedBaseAbilityIds.length} class ability slot(s) empty.` });
  if (totalPoints(build.masteryPoints) < MASTERY_POINTS)
    issues.push({ severity: 'warning', code: 'unspent_points', message: `${MASTERY_POINTS - totalPoints(build.masteryPoints)} mastery point(s) unspent.` });
  return issues;
}

/** Hotbar (5.1): slots 1-4 active weapon set, 5-8 selected class abilities, 9-0 mastery actives. */
export interface HotbarSlot {
  key: string; // '1'..'9','0'
  source: 'weapon' | 'class' | 'mastery';
  abilityId: Id | null;
}

export function hotbar(build: PlayerBuild, weapons: Map<Id, WeaponSet>, weaponIndex: 0 | 1 = build.activeWeaponIndex): HotbarSlot[] {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
  const wid = build.weaponSetIds[weaponIndex];
  const w = wid ? weapons.get(wid) : undefined;
  const slots: HotbarSlot[] = [];
  for (let i = 0; i < 4; i++) slots.push({ key: keys[i]!, source: 'weapon', abilityId: w?.abilityIds[i] ?? null });
  for (let i = 0; i < 4; i++) slots.push({ key: keys[4 + i]!, source: 'class', abilityId: build.selectedBaseAbilityIds[i] ?? null });
  for (let i = 0; i < 2; i++) slots.push({ key: keys[8 + i]!, source: 'mastery', abilityId: build.equippedMasteryActiveIds[i] ?? null });
  return slots;
}

/** Distinct active abilities accessible in combat across both weapon sets (max 14). */
export function accessibleAbilityIds(build: PlayerBuild, weapons: Map<Id, WeaponSet>): Id[] {
  const ids = new Set<Id>();
  for (const idx of [0, 1] as const) for (const s of hotbar(build, weapons, idx)) if (s.abilityId) ids.add(s.abilityId);
  return [...ids];
}

/** Ids of unlocked passives that are enabled in this build. */
export function activePassiveIds(build: PlayerBuild, cls: ClassDesign, passives: Map<Id, Passive>): Id[] {
  return computeUnlocks(cls, build.masteryPoints)
    .passives.map((p) => p.refId)
    .filter((id): id is string => !!id && isPassiveEnabled(build, id, passives.get(id)));
}
