/**
 * Snapshots (DS-11): complete, immutable copies of a class and every definition it depends on.
 * Later edits to shared abilities can never alter a snapshot because the snapshot holds its
 * own deep copies; the content hash detects any tampering.
 */
import type {
  Ability,
  BalanceTarget,
  ClassDesign,
  CombatRules,
  Id,
  Passive,
  PlayerBuild,
  ScenarioProfile,
  Snapshot,
  SnapshotContent,
  WeaponSet,
} from './types';
import { APP_SCHEMA_VERSION } from './types';
import { stableStringify } from './validation';
import { followUpClosure } from './mechanics';
import { newId, nowIso } from './ids';

export interface WorkspaceData {
  classes: ClassDesign[];
  abilities: Ability[];
  passives: Passive[];
  weapons: WeaponSet[];
  builds: PlayerBuild[];
  rules: CombatRules;
  scenarios: ScenarioProfile[];
  targets: BalanceTarget[];
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Ids of every ability, passive and weapon a class depends on (transitively through passives). */
export function classDependencies(cls: ClassDesign, data: Pick<WorkspaceData, 'abilities' | 'passives' | 'weapons' | 'builds'>) {
  const abilityIds = new Set<Id>();
  const passiveIds = new Set<Id>();
  const weaponIds = new Set<Id>();
  const abilityById = new Map(data.abilities.map((a) => [a.id, a]));
  const passiveById = new Map(data.passives.map((p) => [p.id, p]));
  for (const id of cls.baseAbilityIds) if (id) abilityIds.add(id);
  for (const p of cls.masteryPaths)
    for (const n of p.nodes) {
      if (!n.refId) continue;
      if (passiveById.has(n.refId)) passiveIds.add(n.refId);
      else abilityIds.add(n.refId);
    }
  for (const w of data.weapons) {
    if (w.compatibleClassIds.includes(cls.id)) {
      weaponIds.add(w.id);
      for (const a of w.abilityIds) if (a) abilityIds.add(a);
    }
  }
  const builds = data.builds.filter((b) => b.classId === cls.id);
  for (const b of builds) for (const wid of b.weaponSetIds) if (wid) weaponIds.add(wid);
  for (const wid of weaponIds) {
    const w = data.weapons.find((x) => x.id === wid);
    if (w) for (const a of w.abilityIds) if (a) abilityIds.add(a);
  }
  // Abilities referenced from passives (modifier targets and triggers) are part of the context.
  for (const pid of passiveIds) {
    const p = passiveById.get(pid);
    if (!p) continue;
    for (const r of p.rules) {
      for (const a of r.trigger.abilityIds) if (abilityById.has(a)) abilityIds.add(a);
      for (const m of r.modifiers) for (const a of m.targetAbilityIds) if (abilityById.has(a)) abilityIds.add(a);
      // schema 2: alternative-trigger / source-filter abilities
      for (const alt of r.trigger.alternatives ?? []) for (const a of alt.abilityIds) if (abilityById.has(a)) abilityIds.add(a);
      for (const a of r.trigger.filters?.sourceAbilityIds ?? []) if (abilityById.has(a)) abilityIds.add(a);
    }
  }
  // CME-08: follow-up abilities (transitively) are dependencies of their initial abilities.
  for (const f of followUpClosure(abilityIds, abilityById)) abilityIds.add(f);
  return { abilityIds, passiveIds, weaponIds, buildIds: new Set(builds.map((b) => b.id)) };
}

export function collectSnapshotContent(cls: ClassDesign, data: WorkspaceData): SnapshotContent {
  const deps = classDependencies(cls, data);
  const builds = data.builds.filter((b) => deps.buildIds.has(b.id));
  return structuredClone({
    class: cls,
    abilities: data.abilities.filter((a) => deps.abilityIds.has(a.id)),
    passives: data.passives.filter((p) => deps.passiveIds.has(p.id)),
    weapons: data.weapons.filter((w) => deps.weaponIds.has(w.id)),
    rules: data.rules,
    scenarios: data.scenarios,
    builds,
    balanceTargets: data.targets,
  });
}

export async function contentHash(content: SnapshotContent): Promise<string> {
  return sha256Hex(stableStringify(content));
}

export async function createSnapshot(
  cls: ClassDesign,
  data: WorkspaceData,
  opts: { name: string; note?: string; status?: Snapshot['status']; experimentId?: Id | null },
): Promise<Snapshot> {
  const content = collectSnapshotContent(cls, data);
  const status = opts.status ?? cls.status;
  return {
    id: newId('snp'),
    name: opts.name,
    classId: cls.id,
    classRevision: cls.revision,
    createdAt: nowIso(),
    note: opts.note ?? '',
    status,
    locked: status === 'approved' || status === 'implemented',
    archived: false,
    contentHash: await contentHash(content),
    schemaVersion: APP_SCHEMA_VERSION,
    experimentId: opts.experimentId ?? null,
    sample: cls.sample,
    content,
  };
}

export async function verifySnapshot(s: Snapshot): Promise<boolean> {
  return (await contentHash(s.content)) === s.contentHash;
}

// ---------------------------------------------------------------------------------------------
// Diff
// ---------------------------------------------------------------------------------------------

export interface PropertyChange {
  path: string;
  before: unknown;
  after: unknown;
}

export interface EntityChange {
  kind: 'class' | 'ability' | 'passive' | 'weapon' | 'build' | 'rules' | 'scenario' | 'target';
  change: 'added' | 'removed' | 'changed';
  beforeId: Id | null;
  afterId: Id | null;
  name: string;
  changes: PropertyChange[];
}

const IGNORED = new Set(['updatedAt', 'createdAt', 'revision', 'changeNote']);

const isQty = (x: unknown): boolean => !!x && typeof x === 'object' && !Array.isArray(x) && 'status' in x && 'unit' in x && 'value' in x;

/**
 * Property-level diff. With `quantityLeaf`, Quantity objects ({value, unit, status}) are compared
 * and reported as one change (so unknown stays "unknown" instead of splitting into value/status).
 */
export function deepDiff(a: unknown, b: unknown, path = '', out: PropertyChange[] = [], quantityLeaf = false): PropertyChange[] {
  if (a === b) return out;
  const isObj = (x: unknown) => x !== null && typeof x === 'object';
  if (quantityLeaf && isQty(a) && isQty(b)) {
    if (stableStringify(a) !== stableStringify(b)) out.push({ path: path || '(root)', before: a, after: b });
    return out;
  }
  if (!isObj(a) || !isObj(b) || Array.isArray(a) !== Array.isArray(b)) {
    if (stableStringify(a) !== stableStringify(b)) out.push({ path: path || '(root)', before: a, after: b });
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    // Arrays of objects with ids are matched by id; others by index.
    const hasIds = [...a, ...b].every((x) => isObj(x) && typeof (x as { id?: unknown }).id === 'string');
    if (hasIds && (a.length || b.length)) {
      const am = new Map(a.map((x) => [(x as { id: string }).id, x]));
      const bm = new Map(b.map((x) => [(x as { id: string }).id, x]));
      for (const [id, x] of am) if (!bm.has(id)) out.push({ path: `${path}[${id}]`, before: x, after: undefined });
      for (const [id, y] of bm) {
        if (!am.has(id)) out.push({ path: `${path}[${id}]`, before: undefined, after: y });
        else deepDiff(am.get(id), y, `${path}[${id}]`, out, quantityLeaf);
      }
      const ao = a.map((x) => (x as { id: string }).id).filter((id) => bm.has(id));
      const bo = b.map((x) => (x as { id: string }).id).filter((id) => am.has(id));
      if (ao.join() !== bo.join()) out.push({ path: `${path}(order)`, before: ao, after: bo });
      return out;
    }
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) deepDiff(a[i], b[i], `${path}[${i}]`, out, quantityLeaf);
    return out;
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  for (const k of new Set([...Object.keys(ao), ...Object.keys(bo)])) {
    if (IGNORED.has(k)) continue;
    deepDiff(ao[k], bo[k], path ? `${path}.${k}` : k, out, quantityLeaf);
  }
  return out;
}

interface Named {
  id: Id;
  name?: string;
  variantOf?: Id | null;
}

function matchEntities<T extends Named>(before: T[], after: T[]): [T | null, T | null][] {
  const pairs: [T | null, T | null][] = [];
  const usedBefore = new Set<Id>();
  const bById = new Map(before.map((x) => [x.id, x]));
  for (const y of after) {
    let x = bById.get(y.id);
    if (!x && y.variantOf) x = bById.get(y.variantOf);
    if (!x) x = before.find((b) => b.variantOf === y.id && !usedBefore.has(b.id));
    if (x && !usedBefore.has(x.id)) {
      usedBefore.add(x.id);
      pairs.push([x, y]);
    } else pairs.push([null, y]);
  }
  for (const x of before) if (!usedBefore.has(x.id)) pairs.push([x, null]);
  return pairs;
}

export function diffContent(before: SnapshotContent, after: SnapshotContent, opts: { quantityLeaf?: boolean } = {}): EntityChange[] {
  const ql = !!opts.quantityLeaf;
  const out: EntityChange[] = [];
  const cmp = <T extends Named>(kind: EntityChange['kind'], a: T[], b: T[]) => {
    for (const [x, y] of matchEntities(a, b)) {
      if (x && y) {
        const changes = deepDiff({ ...x, id: undefined, variantOf: undefined }, { ...y, id: undefined, variantOf: undefined }, '', [], ql);
        if (changes.length || x.id !== y.id) out.push({ kind, change: 'changed', beforeId: x.id, afterId: y.id, name: y.name ?? y.id, changes });
      } else if (y) out.push({ kind, change: 'added', beforeId: null, afterId: y.id, name: y.name ?? y.id, changes: [] });
      else if (x) out.push({ kind, change: 'removed', beforeId: x.id, afterId: null, name: x.name ?? x.id, changes: [] });
    }
  };
  // Class: compare regardless of id (experiments are copies with new ids)
  const cc = deepDiff({ ...before.class, id: undefined, derivedFromClassId: undefined, derivedFromSnapshotId: undefined }, { ...after.class, id: undefined, derivedFromClassId: undefined, derivedFromSnapshotId: undefined }, '', [], ql);
  if (cc.length) out.push({ kind: 'class', change: 'changed', beforeId: before.class.id, afterId: after.class.id, name: after.class.name, changes: cc });
  cmp('ability', before.abilities, after.abilities);
  cmp('passive', before.passives, after.passives);
  cmp('weapon', before.weapons, after.weapons);
  cmp('build', before.builds, after.builds);
  const rc = deepDiff(before.rules, after.rules, '', [], ql);
  if (rc.length) out.push({ kind: 'rules', change: 'changed', beforeId: 'global', afterId: 'global', name: 'Global combat rules', changes: rc });
  cmp('scenario', before.scenarios, after.scenarios);
  cmp('target', before.balanceTargets.map((t) => ({ ...t, name: t.label })), after.balanceTargets.map((t) => ({ ...t, name: t.label })));
  return out.filter((c) => c.change !== 'changed' || c.changes.length > 0 || c.beforeId !== c.afterId);
}
