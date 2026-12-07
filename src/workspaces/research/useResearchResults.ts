import { useMemo } from 'react';
import type { ResearchStore } from '@/state/research';
import type { Ability, Passive, ResearchAnnotation } from '@/domain/types';
import { filterResearch, sortResearch, type FilterContext, type ResearchFilters, type SortKey } from '@/domain/researchFilter';

export interface ResearchResults {
  list: ReturnType<typeof filterResearch>;
  ctx: FilterContext;
  total: number;
  /** research id -> Mini RvR definitions adapted from it */
  adaptations: Map<string, (Ability | Passive)[]>;
}

export function useAdaptations(abilities: Ability[], passives: Passive[]): Map<string, (Ability | Passive)[]> {
  return useMemo(() => {
    const m = new Map<string, (Ability | Passive)[]>();
    for (const x of [...abilities, ...passives]) {
      if (x.archived) continue;
      for (const r of x.sourceResearchIds) {
        const l = m.get(r) ?? [];
        l.push(x);
        m.set(r, l);
      }
    }
    return m;
  }, [abilities, passives]);
}

export function useResearchResults(
  store: ResearchStore | null | undefined,
  filters: ResearchFilters,
  annotations: Map<string, ResearchAnnotation>,
  adaptations: Map<string, (Ability | Passive)[]>,
  sort: { key: SortKey; dir: 'asc' | 'desc' },
): ResearchResults {
  const text = filters.text.trim();
  const search = useMemo(() => {
    if (!store || !text) return null;
    let hits = store.index.search(text);
    // Fall back to OR matching when every word is required and nothing matches.
    if (!hits.length) hits = store.index.search(text, { combineWith: 'OR' });
    const rank = new Map<string, number>();
    const lower = text.toLowerCase();
    for (const h of hits) {
      const name = store.byId.get(String(h.id))?.original_name.toLowerCase() ?? '';
      // Exact and prefix name matches first, then MiniSearch relevance.
      const bonus = name === lower ? 1e6 : name.startsWith(lower) ? 1e5 : 0;
      rank.set(String(h.id), h.score + bonus);
    }
    return rank;
  }, [store, text]);
  return useMemo(() => {
    const adaptedIds = new Set(adaptations.keys());
    const ctx: FilterContext = { annotations, adaptedIds, textMatches: search ? new Set(search.keys()) : null };
    if (!store) return { list: [], ctx, total: 0, adaptations };
    const filtered = filterResearch(store.entries, filters, ctx);
    const key: SortKey = sort.key === 'relevance' && !search ? 'name' : sort.key;
    const list = sortResearch(filtered, key, key === 'relevance' ? 'asc' : sort.dir, ctx, search ?? undefined);
    return { list, ctx, total: store.entries.filter((e) => !e._retired).length, adaptations };
  }, [store, filters, annotations, adaptations, search, sort.key, sort.dir]);
}
