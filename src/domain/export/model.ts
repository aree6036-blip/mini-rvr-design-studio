/**
 * Export model (DS-12): resolves a SnapshotContent (live class or stored snapshot) into the
 * structure every exporter renders. Pure: no database access. The same content always yields
 * the same output, so a live export and an export of an identical snapshot match exactly.
 */
import type { Ability, ClassDesign, DesignStatus, EntityIconRef, Id, Passive, Quantity, Snapshot, SnapshotContent, WeaponSet } from '../types';
import { APP_SCHEMA_VERSION } from '../types';
import { collectSnapshotContent, contentHash, type WorkspaceData } from '../snapshot';
import { classLoadout, type Loadout } from '../loadout';
import { modifierConflicts, validateAbility, validateClass, validatePassive, validateWeapon, warningKey, type DesignWarning } from '../validation';
import { isQuantity } from '../quantity';

export type ItemApproval = 'approved' | 'provisional' | 'unresolved';

export interface ChangeLogEntry {
  at: string;
  label: string;
  note: string;
  status: DesignStatus | null;
  contentHash: string | null;
}

export interface ExportSourceInfo {
  classId: Id;
  snapshotId: Id | null;
  contentHash: string;
  /** Human label: snapshot name or "Current working design". */
  label: string;
  note: string;
  createdAt: string | null;
  /**
   * True when the source is a locked approved/implemented snapshot: its frozen copies of every
   * dependency are the approved scope, whatever the live status of each definition was.
   */
  approvedScope?: boolean;
}

export interface ExportInput {
  content: SnapshotContent;
  source: ExportSourceInfo;
  exportedAt: string;
  /** Free-text version used for the package folder name (<Class>-v<version>). */
  version: string;
  history: ChangeLogEntry[];
}

export function defaultVersion(content: SnapshotContent): string {
  return `${content.class.revision}.0`;
}

export function historyFromSnapshots(snaps: Snapshot[]): ChangeLogEntry[] {
  return [...snaps]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    .map((s) => ({ at: s.createdAt, label: s.name, note: s.note, status: s.status, contentHash: s.contentHash }));
}

export function snapshotInput(s: Snapshot, opts: { exportedAt: string; version?: string; history?: ChangeLogEntry[] }): ExportInput {
  return {
    content: s.content,
    source: { classId: s.classId, snapshotId: s.id, contentHash: s.contentHash, label: s.name, note: s.note, createdAt: s.createdAt, approvedScope: s.locked && isApprovedStatus(s.status) },
    exportedAt: opts.exportedAt,
    version: opts.version ?? defaultVersion(s.content),
    history: opts.history ?? historyFromSnapshots([s]),
  };
}

export async function liveInput(cls: ClassDesign, data: WorkspaceData, opts: { exportedAt: string; version?: string; history?: ChangeLogEntry[] }): Promise<ExportInput> {
  const content = collectSnapshotContent(cls, data);
  return {
    content,
    source: { classId: cls.id, snapshotId: null, contentHash: await contentHash(content), label: 'Current working design', note: '', createdAt: null },
    exportedAt: opts.exportedAt,
    version: opts.version ?? defaultVersion(content),
    history: opts.history ?? [],
  };
}

// ---------------------------------------------------------------------------------------------
// Status classification
// ---------------------------------------------------------------------------------------------

export const isApprovedStatus = (s: DesignStatus): boolean => s === 'approved' || s === 'implemented';

/** Paths of Quantity values whose status is "unknown" and that matter for the definition. */
export function unknownPaths(value: unknown, skip: (path: string) => boolean = () => false, path = '', out: string[] = []): string[] {
  if (Array.isArray(value)) {
    value.forEach((v, i) => unknownPaths(v, skip, `${path}[${i}]`, out));
  } else if (value && typeof value === 'object') {
    if (isQuantity(value)) {
      if ((value as Quantity).status === 'unknown' && !skip(path)) out.push(path);
      return out;
    }
    for (const [k, v] of Object.entries(value)) unknownPaths(v, skip, path ? `${path}.${k}` : k, out);
  }
  return out;
}

const RANGED_TARGETS = new Set(['enemy', 'ally', 'ally_or_self', 'ground', 'cone', 'line']);

export function abilityUnknowns(a: Ability): string[] {
  const skip = (p: string) => {
    if (p === 'castTime') return a.activation !== 'cast';
    if (p === 'range') return !RANGED_TARGETS.has(a.targetType);
    if (p === 'maxTargets') return !['ground', 'area_around_self', 'cone', 'line'].includes(a.targetType);
    return false;
  };
  return unknownPaths({ ...a, effects: undefined }, skip).concat(unknownPaths(a.effects, undefined, 'effects').map((p) => p));
}

export function passiveUnknowns(p: Passive): string[] {
  const out: string[] = [];
  p.rules.forEach((r, i) => {
    const base = `rules[${i}]`;
    const skip = (path: string) => {
      if (path === 'trigger.estimatedRate') return true;
      if (path === 'trigger.threshold') return r.trigger.type !== 'health_threshold' && r.trigger.type !== 'resource_threshold';
      return false;
    };
    unknownPaths({ trigger: r.trigger, restrictions: r.restrictions }, skip).forEach((x) => out.push(`${base}.${x}`));
    r.conditions.forEach((c, ci) => {
      if (['health_threshold', 'resource_threshold', 'ally_nearby', 'enemy_nearby'].includes(c.type) && c.threshold.status === 'unknown') out.push(`${base}.conditions[${ci}].threshold`);
    });
    unknownPaths(r.effects, undefined, `${base}.effects`, out);
    r.modifiers.forEach((m, mi) => {
      if (m.operation !== 'text' && m.value.status === 'unknown') out.push(`${base}.modifiers[${mi}].value`);
      if (m.addedEffect) unknownPaths(m.addedEffect, undefined, `${base}.modifiers[${mi}].addedEffect`, out);
    });
  });
  return out;
}

export function weaponUnknowns(w: WeaponSet): string[] {
  return unknownPaths({ baseDamage: w.baseDamage, attackInterval: w.attackInterval, attackRange: w.attackRange });
}

export function classifyItem(status: DesignStatus, unknowns: string[], approvedScope = false): ItemApproval {
  if (unknowns.length > 0) return 'unresolved';
  return approvedScope || isApprovedStatus(status) ? 'approved' : 'provisional';
}

// ---------------------------------------------------------------------------------------------
// Resolved model
// ---------------------------------------------------------------------------------------------

export interface ItemInfo<T> {
  entity: T;
  approval: ItemApproval;
  unknowns: string[];
}

export interface BaseSlot {
  slot: number;
  id: Id | null;
  item: ItemInfo<Ability> | null;
  missing: boolean;
}

export interface MasteryNodeView {
  rank: number;
  slotType: 'active' | 'passive';
  id: Id | null;
  ability: ItemInfo<Ability> | null;
  passive: ItemInfo<Passive> | null;
  missing: boolean;
}

export interface DesignModel {
  input: ExportInput;
  cls: ClassDesign;
  classApproval: ItemApproval;
  abilities: Map<Id, ItemInfo<Ability>>;
  passives: Map<Id, ItemInfo<Passive>>;
  weapons: Map<Id, ItemInfo<WeaponSet>>;
  baseSlots: BaseSlot[];
  paths: { id: Id; name: string; description: string; icon?: EntityIconRef; nodes: MasteryNodeView[] }[];
  compatibleWeapons: ItemInfo<WeaponSet>[];
  warnings: DesignWarning[];
  /** Plain-language open questions (unresolved items). */
  unresolved: string[];
  loadout: Loadout;
  rulesProvisional: boolean;
  nameOf: (id: Id) => string;
}

export function buildModel(input: ExportInput): DesignModel {
  const c = input.content;
  const cls = c.class;
  const scope = input.source.approvedScope === true;
  const abilities = new Map<Id, ItemInfo<Ability>>();
  for (const a of c.abilities) {
    const u = abilityUnknowns(a);
    abilities.set(a.id, { entity: a, unknowns: u, approval: classifyItem(a.status, u, scope) });
  }
  const passives = new Map<Id, ItemInfo<Passive>>();
  for (const p of c.passives) {
    const u = passiveUnknowns(p);
    passives.set(p.id, { entity: p, unknowns: u, approval: classifyItem(p.status, u, scope) });
  }
  const weapons = new Map<Id, ItemInfo<WeaponSet>>();
  for (const w of c.weapons) {
    const u = weaponUnknowns(w);
    weapons.set(w.id, { entity: w, unknowns: u, approval: classifyItem(w.status, u, scope) });
  }
  const nameOf = (id: Id) => abilities.get(id)?.entity.name ?? passives.get(id)?.entity.name ?? weapons.get(id)?.entity.name ?? (id === cls.id ? cls.name : id);

  const baseSlots: BaseSlot[] = cls.baseAbilityIds.map((id, i) => ({ slot: i + 1, id, item: id ? (abilities.get(id) ?? null) : null, missing: !!id && !abilities.has(id) }));
  const paths = cls.masteryPaths.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    icon: p.icon,
    nodes: p.nodes.map<MasteryNodeView>((n) => ({
      rank: n.rank,
      slotType: n.slotType,
      id: n.refId,
      ability: n.refId && n.slotType === 'active' ? (abilities.get(n.refId) ?? null) : null,
      passive: n.refId && n.slotType === 'passive' ? (passives.get(n.refId) ?? null) : null,
      missing: !!n.refId && !(n.slotType === 'active' ? abilities.has(n.refId) : passives.has(n.refId)),
    })),
  }));
  const compatibleWeapons = [...weapons.values()].filter((w) => w.entity.compatibleClassIds.includes(cls.id));

  // Validation warnings (same validators as the workspaces).
  const abilityMap = new Map(c.abilities.map((a) => [a.id, a]));
  const passiveMap = new Map(c.passives.map((p) => [p.id, p]));
  const all: DesignWarning[] = [
    ...validateClass(cls, abilityMap, passiveMap, c.weapons),
    ...c.abilities.flatMap((a) => validateAbility(a, new Set(abilityMap.keys()))),
    ...c.passives.flatMap((p) => validatePassive(p, abilityMap)),
    ...c.weapons.flatMap((w) => validateWeapon(w, abilityMap, new Set([cls.id]))),
    ...modifierConflicts(c.passives),
  ];
  const seen = new Set<string>();
  const warnings = all.filter((w) => {
    const k = warningKey(w);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  const unresolved: string[] = [];
  for (const s of baseSlots) {
    if (!s.id) unresolved.push(`Base ability slot ${s.slot} is empty.`);
    else if (s.missing) unresolved.push(`Base ability slot ${s.slot} references ${s.id}, which is not part of this export.`);
  }
  for (const p of paths)
    for (const n of p.nodes) {
      if (!n.id) unresolved.push(`${p.name}: rank ${n.rank} ${n.slotType} node is empty.`);
      else if (n.missing) unresolved.push(`${p.name}: rank ${n.rank} references ${n.id}, which is not part of this export.`);
    }
  const addUnknowns = (label: string, name: string, u: string[]) => {
    if (u.length) unresolved.push(`${label} "${name}": unknown value(s) ${u.join(', ')}.`);
  };
  for (const a of abilities.values()) addUnknowns('Ability', a.entity.name, a.unknowns);
  for (const p of passives.values()) addUnknowns('Passive', p.entity.name, p.unknowns);
  for (const w of weapons.values()) addUnknowns('Weapon', w.entity.name, w.unknowns);
  if (input.source.snapshotId === null && isApprovedStatus(cls.status))
    unresolved.push('This export is the live working design of an approved class. Shared definitions may have changed since approval; export the approved snapshot for the authoritative approved values.');
  if (c.rules.provisional) unresolved.push('Global combat rules are provisional placeholders, not approved balance values.');
  const unspec = (field: keyof Ability, label: string) => {
    const names = c.abilities.filter((a) => !String(a[field]).trim()).map((a) => a.name);
    if (names.length) unresolved.push(`${label} unspecified for: ${names.join(', ')}.`);
  };
  unspec('animationRequirements', 'Animation requirements');
  unspec('vfxRequirements', 'Visual FX requirements');
  unspec('sfxRequirements', 'Audio FX requirements');
  unspec('counterplay', 'Counterplay');
  for (const w of warnings) if (w.severity === 'error') unresolved.push(`Validation error: ${w.message}`);
  if (compatibleWeapons.length === 0) unresolved.push('No weapon sets are marked compatible with this class.');

  const data = { classes: [cls], abilities: c.abilities, passives: c.passives, weapons: c.weapons, builds: c.builds };
  const loadout = classLoadout(cls, data);
  const incomplete = baseSlots.some((x) => !x.item) || paths.some((p) => p.nodes.some((n) => !n.ability && !n.passive));
  const classApproval: ItemApproval = incomplete ? 'unresolved' : scope || isApprovedStatus(cls.status) ? 'approved' : 'provisional';
  return { input, cls, classApproval, abilities, passives, weapons, baseSlots, paths, compatibleWeapons, warnings, unresolved, loadout, rulesProvisional: c.rules.provisional, nameOf };
}

export function approvalCounts(m: DesignModel): Record<ItemApproval, { abilities: string[]; passives: string[]; weapons: string[] }> {
  const out = { approved: { abilities: [], passives: [], weapons: [] }, provisional: { abilities: [], passives: [], weapons: [] }, unresolved: { abilities: [], passives: [], weapons: [] } } as Record<ItemApproval, { abilities: string[]; passives: string[]; weapons: string[] }>;
  for (const a of m.abilities.values()) out[a.approval].abilities.push(a.entity.id);
  for (const p of m.passives.values()) out[p.approval].passives.push(p.entity.id);
  for (const w of m.weapons.values()) out[w.approval].weapons.push(w.entity.id);
  return out;
}

export const APP_VERSIONS = { appSchemaVersion: APP_SCHEMA_VERSION };

/** File-name-safe form of a class name. */
export function safeName(s: string): string {
  const t = s.normalize('NFKD').replace(/[^\w. ()-]+/g, '').trim().replace(/\s+/g, '_');
  return t || 'Class';
}
