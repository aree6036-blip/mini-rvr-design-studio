/**
 * Class and mastery icon registry (ICON-01/02). Pure data and logic, no React.
 *
 * - Keys are "class:<id>" and "mastery:<id>" (e.g. "class:soldier", "mastery:soldier.guardian").
 * - Glyph geometry comes from the generated module (scripts/build-entity-icons.mjs); SVG from imported
 *   user data is never rendered: a stored iconId is only ever looked up in this trusted registry.
 * - Suggestions are display-time only. Nothing here writes to a class.
 */
import { ENTITY_ICON_GLYPHS, ENTITY_ICON_MANIFEST, type GlyphElement } from './entityIconGlyphs.generated';
import type { Archetype, ClassDesign, EntityIconRef } from './types';

export type { GlyphElement };
export type EntityIconKind = 'class' | 'mastery';
export type IconDesignStatus = 'established' | 'provisional';

export interface EntityIconDef {
  /** Registry key, stored as `EntityIconRef.iconId`. */
  key: string;
  /** Manifest id, e.g. "soldier.guardian". */
  id: string;
  kind: EntityIconKind;
  label: string;
  /** Class the icon belongs to (e.g. "Soldier"). */
  className: string;
  theme: string;
  concept: string;
  designStatus: IconDesignStatus;
  /** Repository path of the bundled SVG (also the package asset source). */
  assetPath: string;
  glyph: readonly GlyphElement[];
}

export const ENTITY_ICONS: readonly EntityIconDef[] = ENTITY_ICON_MANIFEST.map((m) => {
  const key = m.key;
  return {
    key,
    id: m.id,
    kind: m.kind,
    label: m.name,
    className: m.className,
    theme: m.theme,
    concept: m.concept,
    designStatus: m.designStatus,
    assetPath: `src/assets/entity-icons/${m.path.replace(/^icons\//, '')}`,
    glyph: ENTITY_ICON_GLYPHS[key] ?? [],
  };
});

const BY_KEY = new Map(ENTITY_ICONS.map((i) => [i.key, i]));
export const classIcons = (): EntityIconDef[] => ENTITY_ICONS.filter((i) => i.kind === 'class');
export const masteryIcons = (): EntityIconDef[] => ENTITY_ICONS.filter((i) => i.kind === 'mastery');

export function entityIconDef(iconId: string | null | undefined): EntityIconDef | undefined {
  return iconId ? BY_KEY.get(iconId) : undefined;
}

/** Generic glyph for unassigned or unknown icon ids (a rounded badge with a question mark). */
export const FALLBACK_GLYPH: readonly GlyphElement[] = [
  { tag: 'rect', attrs: { x: '4', y: '4', width: '16', height: '16', rx: '4' } },
  { tag: 'path', attrs: { d: 'M9.6 9.4a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1 .8-1 1.5' } },
  { tag: 'path', attrs: { d: 'M12 16.5h.01' } },
];

// --- Suggestions ----------------------------------------------------------------------------------

export const ARCHETYPE_CLASS_ICON: Readonly<Record<Archetype, string>> = {
  Tank: 'class:soldier',
  'Melee DPS': 'class:warrior',
  'Ranged DPS': 'class:ranger',
  'Mage DPS': 'class:mage',
  Healer: 'class:cleric',
  Utility: 'class:bard',
};

type ClassLike = Pick<ClassDesign, 'archetype'> & { icon?: EntityIconRef; masteryPaths: { name: string; icon?: EntityIconRef }[] };

/** Suggested class icon key for a class (by archetype), or null for an unknown archetype. */
export function suggestedClassIcon(cls: Pick<ClassDesign, 'archetype'>): string | null {
  return ARCHETYPE_CLASS_ICON[cls.archetype] ?? null;
}

/** The three mastery icon keys of one class icon key (manifest order). */
function masteriesOfClass(classKey: string | null): EntityIconDef[] {
  const id = classKey?.replace(/^class:/, '');
  return id ? ENTITY_ICONS.filter((i) => i.kind === 'mastery' && i.id.startsWith(`${id}.`)) : [];
}

/**
 * Suggested mastery icon keys for every path of a class: a path whose name matches (case-insensitive)
 * a mastery of the suggested class gets that mastery; the others take the mastery at their own
 * position, or the first unused one when that is already taken by a name match.
 */
export function suggestedMasteryIcons(cls: ClassLike): (string | null)[] {
  const pool = masteriesOfClass(suggestedClassIcon(cls));
  if (!pool.length) return cls.masteryPaths.map(() => null);
  const byName = cls.masteryPaths.map((p) => pool.find((m) => m.label.toLowerCase() === p.name.trim().toLowerCase())?.key ?? null);
  const used = new Set(byName.filter((k): k is string => !!k));
  return cls.masteryPaths.map((_, i) => {
    if (byName[i]) return byName[i]!;
    const pos = pool[i];
    const pick = pos && !used.has(pos.key) ? pos : pool.find((m) => !used.has(m.key));
    if (!pick) return null;
    used.add(pick.key);
    return pick.key;
  });
}

export function suggestedMasteryIcon(cls: ClassLike, pathIndex: number): string | null {
  return suggestedMasteryIcons(cls)[pathIndex] ?? null;
}

// --- Resolution ------------------------------------------------------------------------------------

export type IconSource = 'assigned' | 'suggested' | 'fallback' | 'unknown_assigned';
export interface ResolvedIcon {
  /** Registry key, preserved assigned id (even if unknown), or '' when there is nothing to show. */
  iconId: string;
  source: IconSource;
}

function resolve(assigned: EntityIconRef | undefined, suggested: string | null): ResolvedIcon {
  const id = assigned?.iconId;
  if (typeof id === 'string' && id !== '') return { iconId: id, source: BY_KEY.has(id) ? 'assigned' : 'unknown_assigned' };
  if (suggested) return { iconId: suggested, source: 'suggested' };
  return { iconId: '', source: 'fallback' };
}

export function resolveClassIcon(cls: Pick<ClassDesign, 'archetype' | 'icon'>): ResolvedIcon {
  return resolve(cls.icon, suggestedClassIcon(cls));
}

export function resolveMasteryIcon(cls: ClassLike, pathIndex: number): ResolvedIcon {
  return resolve(cls.masteryPaths[pathIndex]?.icon, suggestedMasteryIcon(cls, pathIndex));
}

// --- Labels ----------------------------------------------------------------------------------------

export const ICON_SOURCE_LABEL: Record<IconSource, string> = {
  assigned: 'assigned',
  suggested: 'suggested default',
  fallback: 'generic fallback',
  unknown_assigned: 'assigned (unknown icon id, generic fallback shown)',
};

/** Accessible name, e.g. "Soldier class icon" / "Guardian mastery icon" (name = the entity's own name). */
export const entityIconLabel = (kind: EntityIconKind, name: string): string => `${name.trim() || (kind === 'class' ? 'Class' : 'Mastery')} ${kind} icon`;
