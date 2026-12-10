/**
 * Pure class-structure editing operations used by the Class Builder and Mastery Builder
 * (DS-M3, spec §12-13). All functions return new objects; persistence goes through the repo.
 *
 * Type rules (CA-04): base slots and active mastery nodes hold active abilities; passive mastery
 * nodes hold passives. Violations are rejected with a human-readable reason, never coerced.
 */
import type { Archetype, ClassDesign, Id, MasteryPath, WeaponSet } from './types';
import { ARCHETYPES, BASE_ABILITY_SLOTS, MASTERY_NODE_LAYOUT } from './types';
import { newClass } from './factories';
import { newId } from './ids';

export type SlotRef = { area: 'base'; index: number } | { area: 'node'; pathIndex: number; nodeIndex: number };
export type DefKind = 'ability' | 'passive';

export type EditResult = { ok: true; cls: ClassDesign } | { ok: false; reason: string };

export const slotKey = (r: SlotRef): string => (r.area === 'base' ? `base:${r.index}` : `node:${r.pathIndex}:${r.nodeIndex}`);

export function parseSlotKey(key: string): SlotRef | null {
  const p = key.split(':');
  if (p[0] === 'base' && p.length === 2) {
    const index = Number(p[1]);
    return Number.isInteger(index) && index >= 0 && index < BASE_ABILITY_SLOTS ? { area: 'base', index } : null;
  }
  if (p[0] === 'node' && p.length === 3) {
    const pathIndex = Number(p[1]);
    const nodeIndex = Number(p[2]);
    return Number.isInteger(pathIndex) && Number.isInteger(nodeIndex) && pathIndex >= 0 && pathIndex < 3 && nodeIndex >= 0 && nodeIndex < MASTERY_NODE_LAYOUT.length ? { area: 'node', pathIndex, nodeIndex } : null;
  }
  return null;
}

/** What a slot accepts. */
export function slotAccepts(cls: ClassDesign, r: SlotRef): DefKind {
  if (r.area === 'base') return 'ability';
  const node = cls.masteryPaths[r.pathIndex]?.nodes[r.nodeIndex];
  return (node?.slotType ?? MASTERY_NODE_LAYOUT[r.nodeIndex]?.slotType) === 'passive' ? 'passive' : 'ability';
}

export function slotLabel(cls: ClassDesign, r: SlotRef): string {
  if (r.area === 'base') return `Base slot ${r.index + 1}`;
  const p = cls.masteryPaths[r.pathIndex];
  const n = p?.nodes[r.nodeIndex];
  return `${p?.name || `Path ${r.pathIndex + 1}`} rank ${n?.rank ?? MASTERY_NODE_LAYOUT[r.nodeIndex]?.rank} ${slotAccepts(cls, r) === 'passive' ? 'passive' : 'active'}`;
}

export function slotRefId(cls: ClassDesign, r: SlotRef): Id | null {
  if (r.area === 'base') return cls.baseAbilityIds[r.index] ?? null;
  return cls.masteryPaths[r.pathIndex]?.nodes[r.nodeIndex]?.refId ?? null;
}

export function rejectReason(cls: ClassDesign, r: SlotRef, kind: DefKind): string | null {
  const want = slotAccepts(cls, r);
  if (want === kind) return null;
  if (r.area === 'base') return 'Base class slots hold active abilities only. Passives go in passive mastery nodes.';
  return want === 'passive' ? `${slotLabel(cls, r)} holds a passive. Active abilities go in base slots or active nodes (ranks 4 and 10).` : `${slotLabel(cls, r)} holds an active ability. Passives go in passive nodes (ranks 2, 6 and 8).`;
}

function setRef(cls: ClassDesign, r: SlotRef, id: Id | null): ClassDesign {
  if (r.area === 'base') {
    const baseAbilityIds = [...cls.baseAbilityIds];
    while (baseAbilityIds.length < BASE_ABILITY_SLOTS) baseAbilityIds.push(null);
    baseAbilityIds[r.index] = id;
    return { ...cls, baseAbilityIds };
  }
  return {
    ...cls,
    masteryPaths: cls.masteryPaths.map((p, pi) => (pi !== r.pathIndex ? p : { ...p, nodes: p.nodes.map((n, ni) => (ni === r.nodeIndex ? { ...n, refId: id } : n)) })),
  };
}

/** Assign a definition to a slot, enforcing the active/passive type rule. */
export function assignToSlot(cls: ClassDesign, r: SlotRef, def: { id: Id; kind: DefKind }): EditResult {
  const reason = rejectReason(cls, r, def.kind);
  if (reason) return { ok: false, reason };
  return { ok: true, cls: setRef(cls, r, def.id) };
}

export function clearSlot(cls: ClassDesign, r: SlotRef): ClassDesign {
  return setRef(cls, r, null);
}

/**
 * Move a slot's content onto another slot. Within the base row this reorders (insert at the
 * target index); elsewhere the two slots swap. Rejected when either content does not fit.
 */
export function moveSlot(cls: ClassDesign, from: SlotRef, to: SlotRef): EditResult {
  if (slotKey(from) === slotKey(to)) return { ok: true, cls };
  const a = slotRefId(cls, from);
  const b = slotRefId(cls, to);
  if (!a) return { ok: false, reason: 'The dragged slot is empty.' };
  if (from.area === 'base' && to.area === 'base') {
    const ids = [...cls.baseAbilityIds];
    const [moved] = ids.splice(from.index, 1);
    ids.splice(to.index, 0, moved ?? null);
    return { ok: true, cls: { ...cls, baseAbilityIds: ids } };
  }
  const kindA = slotAccepts(cls, from);
  const reasonTo = rejectReason(cls, to, kindA);
  if (reasonTo) return { ok: false, reason: reasonTo };
  // b moves to `from`: same accepted kind because both slots accept kindA.
  return { ok: true, cls: setRef(setRef(cls, to, a), from, b) };
}

export function renamePath(cls: ClassDesign, pathIndex: number, name: string): ClassDesign {
  return { ...cls, masteryPaths: cls.masteryPaths.map((p, i) => (i === pathIndex ? { ...p, name } : p)) };
}

export function updatePath(cls: ClassDesign, pathIndex: number, patch: Partial<Pick<MasteryPath, 'name' | 'description'>>): ClassDesign {
  return { ...cls, masteryPaths: cls.masteryPaths.map((p, i) => (i === pathIndex ? { ...p, ...patch } : p)) };
}

/** Set (iconId) or remove (null) the explicit class icon. Visual metadata only. */
export function setClassIcon(cls: ClassDesign, iconId: string | null): ClassDesign {
  const { icon: _old, ...rest } = cls;
  return iconId ? { ...rest, icon: { iconId } } : rest;
}

/** Set or remove the explicit icon of one mastery path (independent of the path name). */
export function setPathIcon(cls: ClassDesign, pathIndex: number, iconId: string | null): ClassDesign {
  return {
    ...cls,
    masteryPaths: cls.masteryPaths.map((p, i) => {
      if (i !== pathIndex) return p;
      const { icon: _old, ...rest } = p;
      return iconId ? { ...rest, icon: { iconId } } : rest;
    }),
  };
}

/** Copy one path's name, description and nodes over another path (keeps the target path id). */
export function duplicatePathInto(cls: ClassDesign, fromIndex: number, toIndex: number): ClassDesign {
  const src = cls.masteryPaths[fromIndex];
  if (!src || fromIndex === toIndex || !cls.masteryPaths[toIndex]) return cls;
  return {
    ...cls,
    masteryPaths: cls.masteryPaths.map((p, i) => (i === toIndex ? { ...p, name: `${src.name} (copy)`, description: src.description, nodes: src.nodes.map((n) => ({ ...n })) } : p)),
  };
}

export function clearPath(cls: ClassDesign, pathIndex: number): ClassDesign {
  return { ...cls, masteryPaths: cls.masteryPaths.map((p, i) => (i === pathIndex ? { ...p, nodes: p.nodes.map((n) => ({ ...n, refId: null })) } : p)) };
}

/** Swap the order of two mastery paths (builds keep their points per position). */
export function swapPaths(cls: ClassDesign, a: number, b: number): ClassDesign {
  const paths = [...cls.masteryPaths];
  if (!paths[a] || !paths[b]) return cls;
  [paths[a], paths[b]] = [paths[b]!, paths[a]!];
  return { ...cls, masteryPaths: paths };
}

/** Repair a class whose structure drifted (wrong slot count / node layout); content is kept. */
export function normalizeStructure(cls: ClassDesign): ClassDesign {
  const base = cls.baseAbilityIds.slice(0, BASE_ABILITY_SLOTS);
  while (base.length < BASE_ABILITY_SLOTS) base.push(null);
  return {
    ...cls,
    baseAbilityIds: base,
    masteryPaths: cls.masteryPaths.map((p) => ({
      ...p,
      nodes: MASTERY_NODE_LAYOUT.map((l) => {
        const existing = p.nodes.find((n) => n.rank === l.rank && n.slotType === l.slotType);
        return { rank: l.rank, slotType: l.slotType, refId: existing?.refId ?? null };
      }),
    })),
  };
}

/** Six archetype templates: empty, correctly structured classes. No abilities are invented. */
export const CLASS_TEMPLATES: { archetype: Archetype; hint: string }[] = ARCHETYPES.map((archetype) => ({
  archetype,
  hint: {
    Tank: 'Front-line protection, threat and ally defence.',
    'Melee DPS': 'Close-range pressure and burst.',
    'Ranged DPS': 'Physical damage at range, positioning.',
    'Mage DPS': 'Magical damage, area denial.',
    Healer: 'Sustain, cleansing and recovery.',
    Utility: 'Control, support and siege utility.',
  }[archetype],
}));

export function classFromTemplate(archetype: Archetype, existingNames: string[] = []): ClassDesign {
  let name = `New ${archetype}`;
  for (let i = 2; existingNames.includes(name); i++) name = `New ${archetype} ${i}`;
  return newClass(archetype, { name, status: 'experimental' });
}

/** Weapon compatibility toggle. */
export function setWeaponCompat(w: WeaponSet, classId: Id, on: boolean): WeaponSet {
  const has = w.compatibleClassIds.includes(classId);
  if (on === has) return w;
  return { ...w, compatibleClassIds: on ? [...w.compatibleClassIds, classId] : w.compatibleClassIds.filter((x) => x !== classId) };
}

export function newPathId(): Id {
  return newId('mpt');
}
