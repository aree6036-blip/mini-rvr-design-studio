/**
 * Research Library filtering (DS-02 §9.1). Pure functions so they can be unit-tested against the
 * real archive. Filters operate on EFFECTIVE classification (annotation overrides applied), but
 * never modify the research records.
 */
import type { Applicability, Archetype, ResearchAnnotation, ResearchEntry, ReviewStatus } from './types';

export interface ResearchFilters {
  text: string;
  games: ('GW2' | 'RoR')[];
  professions: string[];
  specializations: string[];
  primaryArchetypes: Archetype[];
  secondaryArchetypes: Archetype[];
  kinds: ('active' | 'passive')[];
  contentTypes: string[];
  tags: string[];
  families: string[];
  verification: string[];
  wvw: string[];
  /** 'any' | 'flagged' (has an expansion flag) | 'core' (no flag) */
  expansion: 'any' | 'flagged' | 'core';
  favoritesOnly: boolean;
  shortlistIds: string[];
  applicability: (Applicability | 'unset')[];
  review: ReviewStatus[];
  /** Maintenance indicators (§9 / import guide). */
  maintenance: ('no_family' | 'no_tags' | 'conflict' | 'unverified' | 'retired' | 'annotated' | 'adapted')[];
  /** Show retired records (only appear after a re-import that removed them). */
  includeRetired: boolean;
}

export const EMPTY_FILTERS: ResearchFilters = {
  text: '',
  games: [],
  professions: [],
  specializations: [],
  primaryArchetypes: [],
  secondaryArchetypes: [],
  kinds: [],
  contentTypes: [],
  tags: [],
  families: [],
  verification: [],
  wvw: [],
  expansion: 'any',
  favoritesOnly: false,
  shortlistIds: [],
  applicability: [],
  review: [],
  maintenance: [],
  includeRetired: false,
};

export const MAINTENANCE_LABELS: Record<ResearchFilters['maintenance'][number], string> = {
  no_family: 'No mechanic family',
  no_tags: 'No mechanic tags',
  conflict: 'Source conflict',
  unverified: 'Unverified',
  retired: 'Retired by re-import',
  annotated: 'Has annotations',
  adapted: 'Already adapted',
};

export function activeFilterCount(f: ResearchFilters): number {
  let n = 0;
  for (const [k, v] of Object.entries(f) as [keyof ResearchFilters, unknown][]) {
    if (k === 'text') n += (v as string).trim() ? 1 : 0;
    else if (Array.isArray(v)) n += v.length ? 1 : 0;
    else if (k === 'expansion') n += v !== 'any' ? 1 : 0;
    else if (typeof v === 'boolean') n += v ? 1 : 0;
  }
  return n;
}

export interface FilterContext {
  annotations: Map<string, ResearchAnnotation>;
  /** research ids referenced by any Mini RvR ability or passive */
  adaptedIds?: Set<string>;
  /** ids matching the full-text search (null = no text filter) */
  textMatches?: Set<string> | null;
}

export function effPrimary(e: ResearchEntry, a?: ResearchAnnotation): Archetype {
  return a?.primaryArchetype ?? e.primary_archetype;
}
export function effSecondary(e: ResearchEntry, a?: ResearchAnnotation): Archetype[] {
  return a?.secondaryArchetypes ?? e.secondary_archetypes;
}
export function effTags(e: ResearchEntry, a?: ResearchAnnotation): string[] {
  if (!a) return e.mechanic_tags;
  return [...new Set([...e.mechanic_tags.filter((t) => !a.removedTags.includes(t)), ...a.addedTags])];
}
export function effFamilies(e: ResearchEntry, a?: ResearchAnnotation): string[] {
  return a ? [...e.mechanic_families, ...a.customFamilyIds] : e.mechanic_families;
}

const any = <T,>(sel: readonly T[], has: (x: T) => boolean) => sel.length === 0 || sel.some(has);

/** Does one record pass every active filter? Within a filter: OR. Across filters: AND. */
export function matches(e: ResearchEntry, f: ResearchFilters, ctx: FilterContext): boolean {
  const a = ctx.annotations.get(e.id);
  const retired = !!e._retired;
  if (retired && !f.includeRetired && !f.maintenance.includes('retired')) return false;
  if (ctx.textMatches && !ctx.textMatches.has(e.id)) return false;
  if (!any(f.games, (g) => e.source_game === g)) return false;
  if (!any(f.professions, (p) => e.profession === p || (e.available_to ?? []).includes(p))) return false;
  if (!any(f.specializations, (s) => e.specialization === s)) return false;
  if (!any(f.primaryArchetypes, (x) => effPrimary(e, a) === x)) return false;
  if (f.secondaryArchetypes.length && !f.secondaryArchetypes.some((x) => effSecondary(e, a).includes(x))) return false;
  if (!any(f.kinds, (k) => e.kind === k)) return false;
  if (!any(f.contentTypes, (c) => e.content_type === c)) return false;
  if (f.tags.length) {
    const t = effTags(e, a);
    if (!f.tags.some((x) => t.includes(x))) return false;
  }
  if (f.families.length) {
    const fam = effFamilies(e, a);
    if (!f.families.some((x) => fam.includes(x))) return false;
  }
  if (!any(f.verification, (v) => e.verification_status === v)) return false;
  if (!any(f.wvw, (v) => (e.wvw_balance_status ?? 'unknown') === v)) return false;
  if (f.expansion === 'flagged' && !e.expansion_flag) return false;
  if (f.expansion === 'core' && e.expansion_flag) return false;
  if (f.favoritesOnly && !a?.favorite) return false;
  if (f.shortlistIds.length && !f.shortlistIds.some((s) => a?.shortlistIds.includes(s))) return false;
  if (!any(f.applicability, (x) => (x === 'unset' ? !a?.applicability : a?.applicability === x))) return false;
  if (!any(f.review, (r) => (a?.reviewStatus ?? 'unreviewed') === r)) return false;
  for (const m of f.maintenance) {
    if (m === 'no_family' && effFamilies(e, a).length > 0) return false;
    if (m === 'no_tags' && effTags(e, a).length > 0) return false;
    if (m === 'conflict' && e.verification_status !== 'conflict') return false;
    if (m === 'unverified' && e.verification_status !== 'unverified') return false;
    if (m === 'retired' && !retired) return false;
    if (m === 'annotated' && !a) return false;
    if (m === 'adapted' && !ctx.adaptedIds?.has(e.id)) return false;
  }
  return true;
}

export function filterResearch(entries: readonly ResearchEntry[], f: ResearchFilters, ctx: FilterContext): ResearchEntry[] {
  return entries.filter((e) => matches(e, f, ctx));
}

/**
 * Facet counts for one filter dimension: how many results each value would give if that
 * dimension's own selection were ignored (standard faceted-search behaviour).
 */
export function facetCounts(entries: readonly ResearchEntry[], f: ResearchFilters, ctx: FilterContext, key: 'games' | 'kinds' | 'contentTypes' | 'primaryArchetypes' | 'verification' | 'wvw'): Map<string, number> {
  const relaxed = { ...f, [key]: [] } as ResearchFilters;
  const out = new Map<string, number>();
  for (const e of entries) {
    if (!matches(e, relaxed, ctx)) continue;
    const a = ctx.annotations.get(e.id);
    const v =
      key === 'games' ? e.source_game : key === 'kinds' ? e.kind : key === 'contentTypes' ? e.content_type : key === 'primaryArchetypes' ? effPrimary(e, a) : key === 'verification' ? e.verification_status : (e.wvw_balance_status ?? 'unknown');
    out.set(v, (out.get(v) ?? 0) + 1);
  }
  return out;
}

export type SortKey = 'relevance' | 'name' | 'game' | 'profession' | 'archetype' | 'type';
export function sortResearch(list: ResearchEntry[], key: SortKey, dir: 'asc' | 'desc', ctx: FilterContext, rank?: Map<string, number>): ResearchEntry[] {
  const val = (e: ResearchEntry): string | number => {
    switch (key) {
      case 'relevance':
        return rank?.get(e.id) ?? 0;
      case 'name':
        return e.original_name.toLowerCase();
      case 'game':
        return e.source_game;
      case 'profession':
        return `${e.profession} ${e.specialization ?? ''}`.toLowerCase();
      case 'archetype':
        return effPrimary(e, ctx.annotations.get(e.id));
      case 'type':
        return `${e.kind} ${e.content_type}`;
    }
  };
  const mul = dir === 'asc' ? 1 : -1;
  const out = [...list];
  out.sort((x, y) => {
    const a = val(x);
    const b = val(y);
    if (key === 'relevance') return ((b as number) - (a as number)) * mul || x.original_name.localeCompare(y.original_name);
    return (a < b ? -1 : a > b ? 1 : 0) * mul || x.original_name.localeCompare(y.original_name);
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Source inspection helpers (§9.3)
// ---------------------------------------------------------------------------------------------

export interface SourceValueRow {
  path: string;
  label: string;
  value: number | null;
  unit: string | null;
  status: string;
  mode: string | null;
  note: string | null;
  /** Display string; unknown values read "unknown", never 0. */
  display: string;
}

const isQtyLike = (v: unknown): v is { value: unknown; status: unknown } =>
  !!v && typeof v === 'object' && !Array.isArray(v) && 'value' in (v as object) && 'status' in (v as object);

const humanize = (k: string) => k.replace(/_/g, ' ').replace(/\b\w/, (c) => c.toUpperCase());

/** Walk a source `active`/`passive` block and collect every quantity-shaped value. */
export function sourceQuantities(e: ResearchEntry): SourceValueRow[] {
  const rows: SourceValueRow[] = [];
  const walk = (v: unknown, path: string[]) => {
    if (isQtyLike(v)) {
      const q = v as { value: unknown; unit?: unknown; status: unknown; mode?: unknown; note?: unknown };
      const num = typeof q.value === 'number' && Number.isFinite(q.value) ? q.value : null;
      const unit = typeof q.unit === 'string' ? q.unit : null;
      const status = String(q.status ?? 'unknown');
      rows.push({
        path: path.join('.'),
        label: humanize(path[path.length - 1] ?? ''),
        value: num,
        unit,
        status,
        mode: typeof q.mode === 'string' ? q.mode : null,
        note: typeof q.note === 'string' && q.note ? q.note : null,
        display: num === null ? (status === 'not_applicable' ? 'not applicable' : 'unknown') : `${num}${unit ? ` ${unit}` : ''}`,
      });
      return;
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) if (k !== 'api') walk(x, [...path, k]);
  };
  if (e.active) walk(e.active, ['active']);
  if (e.passive) walk(e.passive, ['passive']);
  return rows;
}

export interface ModeValueBlock {
  mode: string;
  status: string;
  sourceUrl: string | null;
  note: string | null;
  facts: { name: string; args: string[]; kw: Record<string, string>; modes: string[] }[];
  history: { date: string; change: string }[];
}

/** Structured mode-specific values (WvW, sPvP, RoR). History entries are always historical. */
export function modeValues(e: ResearchEntry): ModeValueBlock[] {
  const mv = e.mode_values;
  if (!mv || typeof mv !== 'object') return [];
  return Object.entries(mv).map(([mode, raw]) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
      mode,
      status: String(r.status ?? 'unknown'),
      sourceUrl: typeof r.source_url === 'string' ? r.source_url : null,
      note: typeof r.note === 'string' ? r.note : null,
      facts: Array.isArray(r.facts) ? (r.facts as ModeValueBlock['facts']).map((f) => ({ name: String(f.name ?? ''), args: (f.args ?? []).map(String), kw: f.kw ?? {}, modes: f.modes ?? [] })) : [],
      history: Array.isArray(r.history) ? (r.history as { date?: unknown; change?: unknown }[]).map((h) => ({ date: String(h.date ?? ''), change: String(h.change ?? '') })) : [],
    };
  });
}

export interface AppliedStatus {
  kind: 'buff' | 'debuff';
  status: string;
  durationS: number | null;
  stacks: number | null;
  desc: string;
}

export function appliedStatuses(e: ResearchEntry): AppliedStatus[] {
  const out: AppliedStatus[] = [];
  for (const block of [e.active, e.passive]) {
    if (!block || typeof block !== 'object') continue;
    for (const [key, kind] of [['applied_buffs', 'buff'], ['applied_debuffs', 'debuff']] as const) {
      const list = (block as Record<string, unknown>)[key];
      if (!Array.isArray(list)) continue;
      for (const x of list as Record<string, unknown>[]) {
        out.push({
          kind,
          status: String(x.status ?? ''),
          durationS: typeof x.duration_s === 'number' ? x.duration_s : null,
          stacks: typeof x.stacks === 'number' ? x.stacks : null,
          desc: String(x.desc ?? ''),
        });
      }
    }
  }
  return out;
}

/** Default applicability suggestion from the source kind (the designer can override). */
export function suggestedApplicability(e: ResearchEntry): Applicability {
  if (e.content_type.includes('mechanic')) return 'class_mechanic';
  return e.kind === 'passive' ? 'passive' : 'standalone_active';
}
