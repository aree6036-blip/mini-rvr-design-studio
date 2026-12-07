/**
 * Loadouts (DS-09 / DS-10): resolve "what is being evaluated" into one uniform shape so the
 * Balance Lab, Comparisons and the coverage matrix all use identical rules.
 *
 * A subject can be a whole class (its full potential: every base ability, every mastery node,
 * every compatible weapon set; no legal build has all of it), a saved player build (optionally
 * with temporary overrides for allocation, passive toggles and active weapon set), a snapshot
 * (an immutable version of a class), a single weapon set, or an ad-hoc ability/passive set.
 *
 * Temporary overrides are never written back: they are "temporary experimental values"
 * (spec §15.2) that exist only inside the evaluation.
 */
import type { Ability, ClassDesign, ClassStatOverrides, Id, Passive, PlayerBuild, Snapshot, WeaponSet } from './types';
import { MASTERY_NODE_LAYOUT } from './types';
import { activePassiveIds, computeUnlocks, isPassiveEnabled, reconcileBuild } from './mastery';

export type AbilitySource = 'base' | 'mastery' | 'weapon' | 'selected';

export const SOURCE_LABELS: Record<AbilitySource, string> = {
  base: 'Base class',
  mastery: 'Mastery',
  weapon: 'Weapon set',
  selected: 'Selected',
};

export interface LoadoutAbility {
  ability: Ability;
  sources: AbilitySource[];
  /** Rank-10 mastery node (capstone). */
  capstone: boolean;
  /** Weapon sets that provide the ability, if any. */
  weaponIds: Id[];
}

export interface LoadoutPassive {
  passive: Passive;
  /** Enabled in this evaluation (build toggle, or default for class potential). */
  enabled: boolean;
  /** Unlocked by the allocation (always true for class potential). */
  unlocked: boolean;
  pathIndex: number | null;
  rank: number | null;
}

export type SubjectKind = 'class' | 'build' | 'snapshot' | 'weapon' | 'abilities';

export interface BuildOverrides {
  masteryPoints?: number[];
  passiveToggles?: Record<Id, boolean>;
  activeWeaponIndex?: 0 | 1;
}

export type Subject =
  | { kind: 'class'; classId: Id }
  | { kind: 'build'; buildId: Id; overrides?: BuildOverrides }
  | { kind: 'snapshot'; snapshotId: Id }
  | { kind: 'weapon'; weaponId: Id }
  | { kind: 'abilities'; abilityIds: Id[]; passiveIds: Id[] };

export interface Loadout {
  subject: Subject;
  label: string;
  /** Short explanation of what the loadout contains. */
  scope: string;
  cls: ClassDesign | null;
  build: PlayerBuild | null;
  abilities: LoadoutAbility[];
  passives: LoadoutPassive[];
  weapons: WeaponSet[];
  activeWeapon: WeaponSet | null;
  classStats: ClassStatOverrides;
  /** Lookups for everything this loadout can reference (workspace or snapshot copies). */
  abilityById: Map<Id, Ability>;
  passiveById: Map<Id, Passive>;
  problems: string[];
}

/** The data a loadout is resolved against (the live workspace, or a snapshot's own copies). */
export interface LoadoutData {
  classes: ClassDesign[];
  abilities: Ability[];
  passives: Passive[];
  weapons: WeaponSet[];
  builds: PlayerBuild[];
  snapshots?: Snapshot[];
}

const CAPSTONE_RANK = MASTERY_NODE_LAYOUT[MASTERY_NODE_LAYOUT.length - 1]!.rank;

class Collector {
  readonly list: LoadoutAbility[] = [];
  private byId = new Map<Id, LoadoutAbility>();
  constructor(private abilities: Map<Id, Ability>, private problems: string[]) {}
  add(id: Id | null | undefined, source: AbilitySource, extra: { capstone?: boolean; weaponId?: Id } = {}) {
    if (!id) return;
    const a = this.abilities.get(id);
    if (!a) {
      this.problems.push(`Missing ability ${id} (${SOURCE_LABELS[source]}).`);
      return;
    }
    let e = this.byId.get(id);
    if (!e) {
      e = { ability: a, sources: [], capstone: false, weaponIds: [] };
      this.byId.set(id, e);
      this.list.push(e);
    }
    if (!e.sources.includes(source)) e.sources.push(source);
    if (extra.capstone) e.capstone = true;
    if (extra.weaponId && !e.weaponIds.includes(extra.weaponId)) e.weaponIds.push(extra.weaponId);
  }
}

function maps(d: Pick<LoadoutData, 'abilities' | 'passives'>) {
  return { abilityById: new Map(d.abilities.map((a) => [a.id, a])), passiveById: new Map(d.passives.map((p) => [p.id, p])) };
}

function isCapstone(cls: ClassDesign, id: Id): boolean {
  return cls.masteryPaths.some((p) => p.nodes.some((n) => n.rank === CAPSTONE_RANK && n.refId === id));
}

/** Full class potential: every slot filled in the class, all compatible weapon sets. */
export function classLoadout(cls: ClassDesign, data: LoadoutData, subject: Subject = { kind: 'class', classId: cls.id }, label?: string): Loadout {
  const problems: string[] = [];
  const { abilityById, passiveById } = maps(data);
  const c = new Collector(abilityById, problems);
  for (const id of cls.baseAbilityIds) c.add(id, 'base');
  const passives: LoadoutPassive[] = [];
  cls.masteryPaths.forEach((path, pathIndex) =>
    path.nodes.forEach((n) => {
      if (!n.refId) return;
      if (n.slotType === 'active') c.add(n.refId, 'mastery', { capstone: n.rank === CAPSTONE_RANK });
      else {
        const p = passiveById.get(n.refId);
        if (!p) problems.push(`Missing passive ${n.refId} (mastery path ${pathIndex + 1}, rank ${n.rank}).`);
        else passives.push({ passive: p, enabled: p.enabledByDefault, unlocked: true, pathIndex, rank: n.rank });
      }
    }),
  );
  const weapons = data.weapons.filter((w) => !w.archived && w.compatibleClassIds.includes(cls.id));
  for (const w of weapons) for (const id of w.abilityIds) c.add(id, 'weapon', { weaponId: w.id });
  return {
    subject,
    label: label ?? cls.name,
    scope: 'Class potential: all 10 base abilities, every mastery node and every compatible weapon set. No legal build contains all of this.',
    cls,
    build: null,
    abilities: c.list,
    passives,
    weapons,
    activeWeapon: weapons[0] ?? null,
    classStats: cls.statOverrides ?? {},
    abilityById,
    passiveById,
    problems,
  };
}

/** Apply temporary overrides to a build and re-establish legality (never persisted). */
export function applyBuildOverrides(build: PlayerBuild, cls: ClassDesign, o: BuildOverrides | undefined): PlayerBuild {
  if (!o) return build;
  const next: PlayerBuild = {
    ...build,
    masteryPoints: o.masteryPoints ? [...o.masteryPoints] : build.masteryPoints,
    passiveToggles: o.passiveToggles ? { ...build.passiveToggles, ...o.passiveToggles } : build.passiveToggles,
    activeWeaponIndex: o.activeWeaponIndex ?? build.activeWeaponIndex,
  };
  return reconcileBuild(next, cls);
}

/** A saved build: its accessible abilities (both weapon sets) and unlocked passives. */
export function buildLoadout(build0: PlayerBuild, data: LoadoutData, overrides?: BuildOverrides, label?: string): Loadout {
  const problems: string[] = [];
  const { abilityById, passiveById } = maps(data);
  const cls = data.classes.find((c) => c.id === build0.classId) ?? null;
  const subject: Subject = { kind: 'build', buildId: build0.id, overrides };
  if (!cls) {
    return { subject, label: label ?? build0.name, scope: 'Build (class missing)', cls: null, build: build0, abilities: [], passives: [], weapons: [], activeWeapon: null, classStats: {}, abilityById, passiveById, problems: ['The build references a class that no longer exists.'] };
  }
  const build = applyBuildOverrides(build0, cls, overrides);
  const c = new Collector(abilityById, problems);
  const weaponMap = new Map(data.weapons.map((w) => [w.id, w]));
  const weapons: WeaponSet[] = [];
  build.weaponSetIds.forEach((wid) => {
    if (!wid) return;
    const w = weaponMap.get(wid);
    if (!w) problems.push(`Missing weapon set ${wid}.`);
    else if (!weapons.includes(w)) weapons.push(w);
  });
  for (const w of weapons) for (const id of w.abilityIds) c.add(id, 'weapon', { weaponId: w.id });
  for (const id of build.selectedBaseAbilityIds) c.add(id, 'base');
  for (const id of build.equippedMasteryActiveIds) c.add(id, 'mastery', { capstone: isCapstone(cls, id) });
  const enabled = new Set(activePassiveIds(build, cls, passiveById));
  const passives: LoadoutPassive[] = [];
  for (const u of computeUnlocks(cls, build.masteryPoints).passives) {
    if (!u.refId) continue;
    const p = passiveById.get(u.refId);
    if (!p) {
      problems.push(`Missing passive ${u.refId}.`);
      continue;
    }
    passives.push({ passive: p, enabled: enabled.has(p.id) && isPassiveEnabled(build, p.id, p), unlocked: true, pathIndex: u.pathIndex, rank: u.rank });
  }
  const activeWid = build.weaponSetIds[build.activeWeaponIndex];
  const overridden = overrides && (overrides.masteryPoints || overrides.passiveToggles || overrides.activeWeaponIndex !== undefined);
  return {
    subject,
    label: label ?? `${build0.name}${overridden ? ' (modified)' : ''}`,
    scope: `Build of ${cls.name}: abilities on both weapon hotbars, selected class abilities, equipped mastery actives; passives unlocked by ${build.masteryPoints.join('/')}.${overridden ? ' Includes temporary overrides that are not saved.' : ''}`,
    cls,
    build,
    abilities: c.list,
    passives,
    weapons,
    activeWeapon: (activeWid && weaponMap.get(activeWid)) || weapons[0] || null,
    classStats: cls.statOverrides ?? {},
    abilityById,
    passiveById,
    problems,
  };
}

export function weaponLoadout(w: WeaponSet, data: LoadoutData): Loadout {
  const problems: string[] = [];
  const { abilityById, passiveById } = maps(data);
  const c = new Collector(abilityById, problems);
  for (const id of w.abilityIds) c.add(id, 'weapon', { weaponId: w.id });
  return {
    subject: { kind: 'weapon', weaponId: w.id },
    label: w.name,
    scope: 'Weapon set: its four weapon abilities and auto-attack. Global default stats; no class passives.',
    cls: null,
    build: null,
    abilities: c.list,
    passives: [],
    weapons: [w],
    activeWeapon: w,
    classStats: {},
    abilityById,
    passiveById,
    problems,
  };
}

export function abilitySetLoadout(abilityIds: Id[], passiveIds: Id[], data: LoadoutData, label = 'Selected abilities'): Loadout {
  const problems: string[] = [];
  const { abilityById, passiveById } = maps(data);
  const c = new Collector(abilityById, problems);
  for (const id of abilityIds) c.add(id, 'selected');
  const passives: LoadoutPassive[] = [];
  for (const id of passiveIds) {
    const p = passiveById.get(id);
    if (p) passives.push({ passive: p, enabled: true, unlocked: true, pathIndex: null, rank: null });
    else problems.push(`Missing passive ${id}.`);
  }
  return {
    subject: { kind: 'abilities', abilityIds, passiveIds },
    label,
    scope: 'Hand-picked abilities with the chosen passives enabled. Global default stats.',
    cls: null,
    build: null,
    abilities: c.list,
    passives,
    weapons: [],
    activeWeapon: null,
    classStats: {},
    abilityById,
    passiveById,
    problems,
  };
}

/** A snapshot is evaluated against its own immutable copies, never the live workspace. */
export function snapshotLoadout(s: Snapshot): Loadout {
  const c = s.content;
  const data: LoadoutData = { classes: [c.class], abilities: c.abilities, passives: c.passives, weapons: c.weapons, builds: c.builds };
  const lo = classLoadout(c.class, data, { kind: 'snapshot', snapshotId: s.id }, `${c.class.name} · ${s.name}`);
  return { ...lo, scope: `Snapshot "${s.name}" (${s.createdAt.slice(0, 10)}): class potential as recorded in the snapshot.` };
}

export function resolveSubject(subject: Subject, data: LoadoutData): Loadout | null {
  switch (subject.kind) {
    case 'class': {
      const c = data.classes.find((x) => x.id === subject.classId);
      return c ? classLoadout(c, data) : null;
    }
    case 'build': {
      const b = data.builds.find((x) => x.id === subject.buildId);
      return b ? buildLoadout(b, data, subject.overrides) : null;
    }
    case 'snapshot': {
      const s = data.snapshots?.find((x) => x.id === subject.snapshotId);
      return s ? snapshotLoadout(s) : null;
    }
    case 'weapon': {
      const w = data.weapons.find((x) => x.id === subject.weaponId);
      return w ? weaponLoadout(w, data) : null;
    }
    case 'abilities':
      return abilitySetLoadout(subject.abilityIds, subject.passiveIds, data);
  }
}

export function enabledPassives(lo: Loadout): Passive[] {
  return lo.passives.filter((p) => p.enabled).map((p) => p.passive);
}
