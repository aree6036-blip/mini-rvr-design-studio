/**
 * Class coverage matrix (DS-10 §17.1). Coverage is DERIVED from what is actually assigned:
 * ability effects and mechanic tags, passive rule effects, effects added by passive modifiers,
 * and passive mechanic tags. Nothing is hardcoded per class.
 *
 * Columns are loadouts: class potential (filterable by base / mastery / weapon source) or the
 * currently equipped content of a saved build (only enabled passives count).
 */
import type { Effect, Id } from './types';
import { EFFECT_CATALOG, EFFECT_GROUP_LABELS, effectDef, type EffectGroup } from './effects';
import type { AbilitySource, Loadout } from './loadout';

export type CoverageSource = 'base' | 'mastery' | 'weapon';

export interface CoverageHit {
  entityId: Id;
  entityName: string;
  entityKind: 'ability' | 'passive';
  source: CoverageSource | 'selected';
}

export interface CoverageRow {
  key: string; // 'effect:<type>' or 'tag:<tag>'
  label: string;
  kind: 'effect' | 'tag';
  group: string;
  cells: Record<string, CoverageHit[]>; // column id -> hits
  covered: number; // number of columns with at least one hit
}

export interface CoverageColumn {
  id: string;
  label: string;
  loadout: Loadout;
}

export interface CoverageOptions {
  sources: CoverageSource[];
  includeTags: boolean;
  /** Include catalog effect types that no column covers (to reveal gaps). */
  showUncovered: boolean;
}

const GROUP_ORDER = Object.keys(EFFECT_GROUP_LABELS) as EffectGroup[];

export function coverageMatrix(columns: CoverageColumn[], opts: CoverageOptions): CoverageRow[] {
  const rows = new Map<string, CoverageRow>();
  const row = (key: string, label: string, kind: CoverageRow['kind'], group: string) => {
    let r = rows.get(key);
    if (!r) {
      r = { key, label, kind, group, cells: {}, covered: 0 };
      rows.set(key, r);
    }
    return r;
  };
  const hit = (r: CoverageRow, col: string, h: CoverageHit) => {
    const list = (r.cells[col] ??= []);
    if (!list.some((x) => x.entityId === h.entityId && x.source === h.source)) list.push(h);
  };
  const effectRow = (e: Effect) => {
    const def = effectDef(e.type);
    return row(`effect:${e.type}`, def?.label ?? e.type, 'effect', EFFECT_GROUP_LABELS[def?.group ?? 'custom']);
  };
  const allowed = new Set<string>([...opts.sources, 'selected']);

  for (const col of columns) {
    const lo = col.loadout;
    for (const la of lo.abilities) {
      const srcs = la.sources.filter((s: AbilitySource) => allowed.has(s));
      for (const source of srcs) {
        const h: CoverageHit = { entityId: la.ability.id, entityName: la.ability.name, entityKind: 'ability', source: source as CoverageHit['source'] };
        for (const e of la.ability.effects) hit(effectRow(e), col.id, h);
        if (opts.includeTags) for (const t of la.ability.mechanicTags) hit(row(`tag:${t}`, t, 'tag', 'Mechanic tags'), col.id, h);
      }
    }
    if (allowed.has('mastery')) {
      for (const lp of lo.passives) {
        if (!lp.enabled) continue;
        const p = lp.passive;
        const h: CoverageHit = { entityId: p.id, entityName: p.name, entityKind: 'passive', source: lp.pathIndex === null ? 'selected' : 'mastery' };
        for (const r of p.rules) {
          for (const e of r.effects) hit(effectRow(e), col.id, h);
          for (const m of r.modifiers) if (m.addedEffect) hit(effectRow(m.addedEffect), col.id, h);
        }
        if (opts.includeTags) for (const t of p.mechanicTags) hit(row(`tag:${t}`, t, 'tag', 'Mechanic tags'), col.id, h);
      }
    }
  }
  if (opts.showUncovered) for (const d of EFFECT_CATALOG) row(`effect:${d.type}`, d.label, 'effect', EFFECT_GROUP_LABELS[d.group]);

  const groupRank = (g: string) => {
    const i = GROUP_ORDER.findIndex((k) => EFFECT_GROUP_LABELS[k] === g);
    return i === -1 ? GROUP_ORDER.length : i;
  };
  const catalogRank = new Map(EFFECT_CATALOG.map((d, i) => [`effect:${d.type}`, i]));
  const out = [...rows.values()];
  for (const r of out) r.covered = columns.filter((c) => (r.cells[c.id]?.length ?? 0) > 0).length;
  return out.sort((a, b) => groupRank(a.group) - groupRank(b.group) || (catalogRank.get(a.key) ?? 1e6) - (catalogRank.get(b.key) ?? 1e6) || a.label.localeCompare(b.label));
}

/** Plain-text export of the matrix (CSV) for quick sharing. */
export function coverageCsv(columns: CoverageColumn[], rows: CoverageRow[]): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const head = ['Mechanic', 'Kind', 'Group', ...columns.map((c) => c.label)];
  const lines = [head.map(esc).join(',')];
  for (const r of rows) lines.push([r.label, r.kind, r.group, ...columns.map((c) => (r.cells[c.id] ?? []).map((h) => `${h.entityName} (${h.source})`).join('; '))].map(esc).join(','));
  return lines.join('\n');
}
