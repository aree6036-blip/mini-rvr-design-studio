/**
 * Class / mastery entity icon (ICON-01/04). Inline SVG built from trusted registry glyphs as React elements
 * (never from imported markup), stroked with currentColor inside a rounded outer+inner tile drawn in CSS.
 * Deliberately a different shape language from the ability icons (square / circle / diamond, see icons.tsx).
 */
import { createElement } from 'react';
import type { CSSProperties } from 'react';
import { ENTITY_ICONS, FALLBACK_GLYPH, ICON_SOURCE_LABEL, entityIconDef, entityIconLabel, resolveClassIcon, resolveMasteryIcon, type EntityIconKind, type IconSource } from '@/domain/entityIcons';
import type { ClassDesign } from '@/domain/types';

export type EntityIconSize = 16 | 20 | 24 | 32 | 40;

/** Tile metrics per size: outer padding and glyph size. Stroke is thickened at small sizes to stay crisp. */
function metrics(size: number) {
  const pad = size <= 16 ? 1 : size <= 20 ? 1.5 : size <= 24 ? 2 : size <= 32 ? 3 : 4;
  const glyph = Math.round(size * (size <= 16 ? 0.64 : 0.62));
  const stroke = Math.max(1.65, Math.round((24 / glyph) * 1.1 * 100) / 100);
  return { pad, glyph, stroke };
}

export function EntityIconTile({ iconId, kind, name, size = 24, decorative = false, source, showSuggested = false }: {
  /** Registry key; unknown or empty keys render the generic fallback glyph. */
  iconId: string;
  kind: EntityIconKind;
  /** The entity's own name, used for the accessible label and tooltip. */
  name: string;
  size?: EntityIconSize | number;
  /** True when the name is shown next to the icon: hidden from assistive technology. */
  decorative?: boolean;
  source?: IconSource;
  /** Editors only: mark a suggested (not saved) icon with a dashed border. */
  showSuggested?: boolean;
}) {
  const def = entityIconDef(iconId);
  const glyph = def?.glyph ?? FALLBACK_GLYPH;
  const m = metrics(size);
  const suggested = showSuggested && source === 'suggested';
  const label = entityIconLabel(kind, name);
  const title = `${label}${def ? ` (${def.label}${def.designStatus === 'provisional' ? ', provisional concept' : ''})` : ''}${source && source !== 'assigned' ? ` - ${source === 'suggested' ? 'suggested default, not saved' : ICON_SOURCE_LABEL[source]}` : ''}`;
  const style = { width: size, height: size, '--ei-pad': `${m.pad}px` } as CSSProperties;
  const a11y = decorative ? { 'aria-hidden': true as const } : { role: 'img', 'aria-label': label, title };
  return (
    <span className={`eicon k-entity ${kind} ${suggested ? 'suggested' : ''} ${def ? '' : 'fallback'}`} style={style} data-icon={iconId || 'fallback'} data-source={source} {...a11y}>
      <span className="eicon-in">
        <svg width={m.glyph} height={m.glyph} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={m.stroke} strokeLinecap="round" strokeLinejoin="round" focusable="false" aria-hidden="true">
          {glyph.map((g, i) => createElement(g.tag, { key: i, ...g.attrs }))}
        </svg>
      </span>
    </span>
  );
}

/** The class's own icon (assigned, or the archetype suggestion). */
export function ClassIcon({ cls, size, decorative, editor }: { cls: Pick<ClassDesign, 'archetype' | 'icon' | 'name'>; size?: number; decorative?: boolean; editor?: boolean }) {
  const r = resolveClassIcon(cls);
  return <EntityIconTile iconId={r.iconId} kind="class" name={cls.name} size={size} decorative={decorative} source={r.source} showSuggested={editor} />;
}

/** A mastery path's icon (assigned, or the suggestion for its name/position). */
export function MasteryIcon({ cls, pathIndex, size, decorative, editor }: { cls: Pick<ClassDesign, 'archetype' | 'masteryPaths'>; pathIndex: number; size?: number; decorative?: boolean; editor?: boolean }) {
  const r = resolveMasteryIcon(cls, pathIndex);
  return <EntityIconTile iconId={r.iconId} kind="mastery" name={cls.masteryPaths[pathIndex]?.name ?? ''} size={size} decorative={decorative} source={r.source} showSuggested={editor} />;
}

export const ALL_ENTITY_ICON_KEYS = ENTITY_ICONS.map((i) => i.key);
