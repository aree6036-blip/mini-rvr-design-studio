/**
 * Sample ("Experimental Tank") content operations (DS-M9). All writes go through repo.write.
 *
 * Removal policy (documented in docs/DEMO_WORKFLOW.md):
 *  - Only entities flagged `sample: true` are removed, plus what cannot exist without a removed
 *    sample class: its builds, its snapshots and the experiments that start from / work on it.
 *  - If an owner (non-sample) design references a sample ability, passive or weapon, removal is
 *    BLOCKED as a whole and nothing is changed; the blockers are listed so the owner can replace
 *    the reference or unmark the sample (`setClassSample(..., false)`).
 *  - Owner weapon sets merely lose the removed sample class from their compatibility list.
 *  - A surviving (owner) class never loses snapshots, even if they carry the sample flag.
 */
import { getDb, withLockedDeleteAllowed, type StudioDB } from './db';
import { LockedDesignError, write } from './repo';
import type { Ability, ClassDesign, Id, Passive, PlayerBuild, WeaponSet } from '@/domain/types';
import { nowIso } from '@/domain/ids';
import { assignToSlot, rejectReason } from '@/domain/classEdit';
import { MASTERY_NODE_LAYOUT } from '@/domain/types';
import { buildSampleTank, sampleContent, SAMPLE_CLASS_NAME, SAMPLE_PATH_NAMES } from '@/domain/sampleTank';
import { newBuild } from '@/domain/factories';
import { reconcileBuild } from '@/domain/mastery';

const LOCKED = new Set(['approved', 'implemented']);
const bump = <T extends { revision: number; updatedAt: string }>(x: T): T => ({ ...x, revision: x.revision + 1, updatedAt: nowIso() });

export class SampleError extends Error {
  constructor(message: string, readonly blockers: SampleBlocker[] = []) {
    super(message);
    this.name = 'SampleError';
  }
}

export interface SampleBlocker {
  ownerKind: 'class' | 'weapon' | 'passive' | 'build';
  ownerName: string;
  uses: string;
}

export interface SampleCounts {
  classes: number;
  abilities: number;
  passives: number;
  weapons: number;
  builds: number;
  snapshots: number;
  experiments: number;
}

export interface SamplePlan extends SampleCounts {
  ids: { classes: Set<Id>; abilities: Set<Id>; passives: Set<Id>; weapons: Set<Id>; builds: Set<Id>; snapshots: Set<Id>; experiments: Set<Id> };
  blockers: SampleBlocker[];
}

export const sampleTotal = (c: SampleCounts) => c.classes + c.abilities + c.passives + c.weapons + c.builds + c.snapshots + c.experiments;

/** What a removal would delete, and which owner designs would block it. */
export async function planSampleRemoval(db: StudioDB = getDb()): Promise<SamplePlan> {
  const [classes, abilities, passives, weapons, builds, snapshots, experiments] = await Promise.all([
    db.classes.toArray(),
    db.abilities.toArray(),
    db.passives.toArray(),
    db.weapons.toArray(),
    db.builds.toArray(),
    db.snapshots.toArray(),
    db.experiments.toArray(),
  ]);
  const sc = new Set(classes.filter((c) => c.sample).map((c) => c.id));
  const live = new Set(classes.map((c) => c.id));
  const sa = new Set(abilities.filter((a) => a.sample).map((a) => a.id));
  const sp = new Set(passives.filter((p) => p.sample).map((p) => p.id));
  const sw = new Set(weapons.filter((w) => w.sample).map((w) => w.id));
  const sb = new Set(builds.filter((b) => b.sample || sc.has(b.classId)).map((b) => b.id));
  const ss = new Set(snapshots.filter((s) => sc.has(s.classId) || (s.sample && !live.has(s.classId))).map((s) => s.id));
  const se = new Set(experiments.filter((e) => sc.has(e.baseClassId) || sc.has(e.workingClassId)).map((e) => e.id));

  const blockers: SampleBlocker[] = [];
  const nameOf = (m: Map<Id, { name: string }>, id: Id) => m.get(id)?.name ?? id;
  const aMap = new Map(abilities.map((a) => [a.id, a]));
  const pMap = new Map(passives.map((p) => [p.id, p]));
  const wMap = new Map(weapons.map((w) => [w.id, w]));
  for (const c of classes) {
    if (sc.has(c.id)) continue;
    for (const id of c.baseAbilityIds) if (id && sa.has(id)) blockers.push({ ownerKind: 'class', ownerName: c.name, uses: `ability ${nameOf(aMap, id)}` });
    for (const p of c.masteryPaths)
      for (const n of p.nodes) {
        if (!n.refId) continue;
        if (sa.has(n.refId)) blockers.push({ ownerKind: 'class', ownerName: c.name, uses: `ability ${nameOf(aMap, n.refId)}` });
        else if (sp.has(n.refId)) blockers.push({ ownerKind: 'class', ownerName: c.name, uses: `passive ${nameOf(pMap, n.refId)}` });
      }
  }
  for (const w of weapons) {
    if (sw.has(w.id)) continue;
    for (const id of w.abilityIds) if (id && sa.has(id)) blockers.push({ ownerKind: 'weapon', ownerName: w.name, uses: `ability ${nameOf(aMap, id)}` });
  }
  for (const p of passives) {
    if (sp.has(p.id)) continue;
    for (const r of p.rules) {
      const ids = [...r.trigger.abilityIds, ...r.modifiers.flatMap((m) => m.targetAbilityIds)];
      for (const id of ids) if (sa.has(id)) blockers.push({ ownerKind: 'passive', ownerName: p.name, uses: `ability ${nameOf(aMap, id)}` });
    }
  }
  for (const b of builds) {
    if (sb.has(b.id)) continue;
    for (const id of b.weaponSetIds) if (id && sw.has(id)) blockers.push({ ownerKind: 'build', ownerName: b.name, uses: `weapon set ${nameOf(wMap, id)}` });
    for (const id of [...b.selectedBaseAbilityIds, ...b.equippedMasteryActiveIds]) if (sa.has(id)) blockers.push({ ownerKind: 'build', ownerName: b.name, uses: `ability ${nameOf(aMap, id)}` });
  }
  const seen = new Set<string>();
  const unique = blockers.filter((b) => {
    const k = `${b.ownerKind}|${b.ownerName}|${b.uses}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return {
    classes: sc.size, abilities: sa.size, passives: sp.size, weapons: sw.size, builds: sb.size, snapshots: ss.size, experiments: se.size,
    ids: { classes: sc, abilities: sa, passives: sp, weapons: sw, builds: sb, snapshots: ss, experiments: se },
    blockers: unique,
  };
}

/** Delete all sample content in one undoable step. Throws SampleError (and changes nothing) if an owner design uses it. */
export async function removeSampleContent(db: StudioDB = getDb()): Promise<SampleCounts> {
  const plan = await planSampleRemoval(db);
  if (plan.blockers.length) {
    const first = plan.blockers.slice(0, 3).map((b) => `${b.ownerName} uses ${b.uses}`).join('; ');
    throw new SampleError(`Sample content cannot be removed: ${plan.blockers.length} of your own designs use it (${first}${plan.blockers.length > 3 ? '; …' : ''}). Replace those references first, or unmark the sample class.`, plan.blockers);
  }
  const { ids } = plan;
  const weapons = await db.weapons.toArray();
  const acks = await db.acks.toArray();
  const all = new Set<Id>([...ids.classes, ...ids.abilities, ...ids.passives, ...ids.weapons, ...ids.builds]);
  const run = () =>
    write('Remove sample content', async (w) => {
      for (const id of ids.experiments) await w.del('experiments', id);
      for (const id of ids.snapshots) await w.del('snapshots', id);
      for (const id of ids.builds) await w.del('builds', id);
      for (const id of ids.classes) await w.del('classes', id);
      for (const id of ids.weapons) await w.del('weapons', id);
      for (const id of ids.abilities) await w.del('abilities', id);
      for (const id of ids.passives) await w.del('passives', id);
      for (const wp of weapons) {
        if (ids.weapons.has(wp.id)) continue;
        const keep = wp.compatibleClassIds.filter((c) => !ids.classes.has(c));
        if (keep.length !== wp.compatibleClassIds.length) await w.put('weapons', bump({ ...wp, compatibleClassIds: keep }));
      }
      for (const a of acks) if (all.has(a.entityId)) await w.del('acks', a.id);
    }, { db });
  const hasLocked = (await db.snapshots.bulkGet([...ids.snapshots])).some((s) => s?.locked);
  if (hasLocked) await withLockedDeleteAllowed(run);
  else await run();
  const { ids: _i, blockers: _b, ...counts } = plan;
  return counts;
}

export async function sampleCounts(db: StudioDB = getDb()): Promise<SampleCounts> {
  const { ids: _i, blockers: _b, ...counts } = await planSampleRemoval(db);
  return counts;
}

/** Load the complete fixture (class with all slots, two weapon sets, one build). Never approves anything. */
export async function loadSampleTank(db: StudioDB = getDb()): Promise<{ cls: ClassDesign; counts: { abilities: number; passives: number; weapons: number } }> {
  if (await db.classes.filter((c) => c.sample && c.name === SAMPLE_CLASS_NAME && !c.archived).count())
    throw new SampleError(`"${SAMPLE_CLASS_NAME}" is already loaded. Remove the sample content first to load it again.`);
  const t = buildSampleTank();
  const build: PlayerBuild = newBuild(t.cls.id, {
    name: 'Sample Tank build',
    sample: true,
    selectedBaseAbilityIds: t.cls.baseAbilityIds.slice(0, 4) as Id[],
    masteryPoints: [8, 4, 0],
    equippedMasteryActiveIds: [t.cls.masteryPaths[0]!.nodes[1]!.refId!, t.cls.masteryPaths[1]!.nodes[1]!.refId!],
    weaponSetIds: [t.weapons[0]!.id, t.weapons[1]!.id],
    designNotes: 'SAMPLE build.',
  });
  const b = reconcileBuild(build, t.cls);
  await write('Load sample Tank fixture', async (w) => {
    for (const a of t.abilities) await w.put('abilities', a);
    for (const p of t.passives) await w.put('passives', p);
    await w.put('classes', t.cls);
    for (const wp of t.weapons) await w.put('weapons', wp);
    await w.put('builds', b);
  }, { db });
  return { cls: t.cls, counts: { abilities: t.abilities.length, passives: t.passives.length, weapons: t.weapons.length } };
}

/**
 * Fill the EMPTY slots of a sample class with sample content (bulk helper for the demonstration;
 * hand-made content is never replaced). Also fills empty ability slots of sample weapon sets that
 * are compatible with the class. Everything created is flagged sample.
 */
export async function fillSampleSlots(classId: Id, db: StudioDB = getDb()): Promise<{ abilities: number; passives: number; weaponAbilities: number }> {
  const cls0 = await db.classes.get(classId);
  if (!cls0) throw new SampleError('That class no longer exists.');
  if (!cls0.sample) throw new SampleError('Only sample classes can be filled with sample content. Mark the class as sample first.');
  if (LOCKED.has(cls0.status)) throw new LockedDesignError(cls0.name);
  const c = sampleContent();
  let cls = cls0;
  const newAbilities: Ability[] = [];
  const newPassives: Passive[] = [];
  cls0.baseAbilityIds.forEach((id, i) => {
    if (id) return;
    const r = assignToSlot(cls, { area: 'base', index: i }, c.base[i]!);
    if (r.ok) {
      cls = r.cls;
      newAbilities.push(c.base[i]!);
    }
  });
  cls0.masteryPaths.forEach((p, pi) =>
    p.nodes.forEach((n, ni) => {
      if (n.refId) return;
      const l = MASTERY_NODE_LAYOUT[ni]!;
      const def = l.slotType === 'active' ? c.masteryActives[pi]![l.rank === 4 ? 0 : 1]! : c.masteryPassives[pi]![ni === 0 ? 0 : ni === 2 ? 1 : 2]!;
      if (rejectReason(cls, { area: 'node', pathIndex: pi, nodeIndex: ni }, def.kind)) return;
      const r = assignToSlot(cls, { area: 'node', pathIndex: pi, nodeIndex: ni }, def);
      if (r.ok) {
        cls = r.cls;
        (def.kind === 'ability' ? newAbilities : newPassives).push(def as never);
      }
    }),
  );
  cls = { ...cls, masteryPaths: cls.masteryPaths.map((p, i) => (p.name === `Mastery path ${i + 1}` ? { ...p, name: SAMPLE_PATH_NAMES[i]! } : p)) }; // only default names are replaced
  const weapons = (await db.weapons.toArray()).filter((w) => w.sample && w.compatibleClassIds.includes(classId) && !LOCKED.has(w.status));
  const weaponWrites: WeaponSet[] = [];
  let wa = 0;
  weapons.forEach((wp, wi) => {
    const src = c.weaponAbilities[wi % c.weaponAbilities.length]!;
    const ids = [...wp.abilityIds];
    while (ids.length < 4) ids.push(null);
    let changed = false;
    ids.forEach((id, si) => {
      if (id) return;
      const a = src[si]!;
      ids[si] = a.id;
      newAbilities.push(a);
      wa++;
      changed = true;
    });
    if (changed) weaponWrites.push(bump({ ...wp, abilityIds: ids }));
  });
  if (!newAbilities.length && !newPassives.length) return { abilities: 0, passives: 0, weaponAbilities: 0 };
  const baseAbilities = newAbilities.length - wa;
  await write(`Fill ${cls0.name} with sample content`, async (w) => {
    for (const a of newAbilities) await w.put('abilities', a);
    for (const p of newPassives) await w.put('passives', p);
    if (cls !== cls0) await w.put('classes', bump(cls));
    for (const wp of weaponWrites) await w.put('weapons', wp);
  }, { db });
  return { abilities: baseAbilities, passives: newPassives.length, weaponAbilities: wa };
}

export interface SampleMarkResult {
  marked: { classes: number; abilities: number; passives: number; weapons: number; builds: number };
  skipped: string[];
}

/**
 * Mark (or unmark) a class and the content that belongs only to it as sample: its abilities and
 * passives, weapon sets compatible only with sample classes, and its builds. Definitions that
 * are also used by designs on the other side (e.g. owner classes when marking) are skipped and
 * reported, so owner data is never silently changed. Approved/locked designs are skipped too.
 */
export async function setClassSample(classId: Id, on: boolean, db: StudioDB = getDb()): Promise<SampleMarkResult> {
  const cls = await db.classes.get(classId);
  if (!cls) throw new SampleError('That class no longer exists.');
  if (LOCKED.has(cls.status)) throw new LockedDesignError(cls.name);
  const [classes, abilities, passives, weapons, builds] = await Promise.all([db.classes.toArray(), db.abilities.toArray(), db.passives.toArray(), db.weapons.toArray(), db.builds.toArray()]);
  const otherSide = (c: ClassDesign) => c.id !== classId && c.sample !== on;
  const skipped: string[] = [];
  const result: SampleMarkResult = { marked: { classes: 0, abilities: 0, passives: 0, weapons: 0, builds: 0 }, skipped };
  const writes: { table: 'classes' | 'abilities' | 'passives' | 'weapons' | 'builds'; v: ClassDesign | Ability | Passive | WeaponSet | PlayerBuild }[] = [];
  const set = <T extends { sample: boolean; revision: number; updatedAt: string; status: string }>(table: (typeof writes)[number]['table'], x: T, count: keyof SampleMarkResult['marked'] & string, name: string): boolean => {
    if (x.sample === on) return true;
    if (LOCKED.has(x.status)) {
      skipped.push(`${name} (approved/locked)`);
      return false;
    }
    writes.push({ table, v: bump({ ...x, sample: on }) as never });
    result.marked[count as keyof SampleMarkResult['marked']]++;
    return true;
  };
  set('classes', cls, 'classes', cls.name);
  const refs = (c: ClassDesign) => [...c.baseAbilityIds, ...c.masteryPaths.flatMap((p) => p.nodes.map((n) => n.refId))].filter((x): x is Id => !!x);
  const ownWeapons = weapons.filter((w) => w.compatibleClassIds.includes(classId));
  const markWeapons: WeaponSet[] = [];
  for (const w of ownWeapons) {
    const others = w.compatibleClassIds.map((id) => classes.find((c) => c.id === id)).filter((c): c is ClassDesign => !!c && otherSide(c));
    if (others.length) skipped.push(`${w.name} (also compatible with ${others[0]!.name})`);
    else markWeapons.push(w);
  }
  const markWeaponIds = new Set(markWeapons.map((w) => w.id));
  const ids = new Set([...refs(cls), ...markWeapons.flatMap((w) => w.abilityIds.filter((x): x is Id => !!x))]);
  const rest = classes.filter(otherSide);
  const restWeapons = weapons.filter((w) => !markWeaponIds.has(w.id) && w.sample !== on);
  const restPassives = passives.filter((p) => p.sample !== on && !ids.has(p.id)); // passives of this class are marked together with it
  const restBuilds = builds.filter((b) => b.classId !== classId && b.sample !== on);
  const sharedBy = (id: Id): string | null => {
    for (const c of rest) if (refs(c).includes(id)) return c.name;
    for (const w of restWeapons) if (w.abilityIds.includes(id)) return w.name;
    for (const p of restPassives) if (p.rules.some((r) => r.trigger.abilityIds.includes(id) || r.modifiers.some((m) => m.targetAbilityIds.includes(id)))) return p.name;
    for (const b of restBuilds) if (b.selectedBaseAbilityIds.includes(id) || b.equippedMasteryActiveIds.includes(id)) return b.name;
    return null;
  };
  const sharedPassive = (id: Id): string | null => rest.find((c) => refs(c).includes(id))?.name ?? null;
  for (const a of abilities) {
    if (!ids.has(a.id)) continue;
    const by = sharedBy(a.id);
    if (by) skipped.push(`${a.name} (also used by ${by})`);
    else set('abilities', a, 'abilities', a.name);
  }
  for (const p of passives) {
    if (!ids.has(p.id)) continue;
    const by = sharedPassive(p.id);
    if (by) skipped.push(`${p.name} (also used by ${by})`);
    else set('passives', p, 'passives', p.name);
  }
  for (const w of markWeapons) set('weapons', w, 'weapons', w.name);
  for (const b of builds) if (b.classId === classId) set('builds', b, 'builds', b.name);
  if (writes.length)
    await write(`${on ? 'Mark' : 'Unmark'} ${cls.name} as sample`, async (w) => {
      for (const x of writes) await w.put(x.table, x.v);
    }, { db });
  return result;
}
