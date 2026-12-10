/** Class/mastery icon facts for exports (ICON-05): ids, assigned vs suggested, bundled asset paths. */
import type { ClassDesign } from '../types';
import { ENTITY_ICON_SVG } from '../entityIconSources.generated';
import { ICON_SOURCE_LABEL, entityIconDef, resolveClassIcon, resolveMasteryIcon, type EntityIconDef, type IconSource } from '../entityIcons';

export interface ExportIconRow {
  scope: 'class' | 'mastery';
  /** Class or path name (display only). */
  owner: string;
  iconId: string;
  source: IconSource;
  def: EntityIconDef | undefined;
}

export function exportIconRows(cls: ClassDesign): ExportIconRow[] {
  const c = resolveClassIcon(cls);
  const rows: ExportIconRow[] = [{ scope: 'class', owner: cls.name, iconId: c.iconId, source: c.source, def: entityIconDef(c.iconId) }];
  cls.masteryPaths.forEach((p, i) => {
    const r = resolveMasteryIcon(cls, i);
    rows.push({ scope: 'mastery', owner: p.name, iconId: r.iconId, source: r.source, def: entityIconDef(r.iconId) });
  });
  return rows;
}

/** Path of an icon inside the package, e.g. "icons/classes/soldier.svg". */
export const iconPackagePath = (def: EntityIconDef): string => `icons/${def.assetPath.replace('src/assets/entity-icons/', '')}`;

/** The SVG files of the class's icons (known icons only, de-duplicated, sorted by path). */
export function iconPackageFiles(cls: ClassDesign): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of exportIconRows(cls)) {
    if (!r.def) continue;
    const svg = ENTITY_ICON_SVG[r.def.assetPath.replace('src/assets/entity-icons/', '')];
    if (svg !== undefined) out[iconPackagePath(r.def)] = svg;
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** One markdown phrase for an icon row, e.g. "`class:soldier` (suggested default)". */
export function iconPhrase(r: ExportIconRow): string {
  if (!r.iconId) return `none (${ICON_SOURCE_LABEL[r.source]})`;
  return `\`${r.iconId}\` (${ICON_SOURCE_LABEL[r.source]}${r.def ? `; ${r.def.designStatus}` : ''})`;
}
