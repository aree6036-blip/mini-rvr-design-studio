/**
 * In-memory research cache + full-text index. Research is immutable between imports, so it is
 * loaded once from IndexedDB per dataset hash (not re-read for routine edits).
 * Search covers original_name, description and source_description (import guide §5).
 */
import MiniSearch from 'minisearch';
import { useEffect, useState } from 'react';
import { getDb } from '@/db/db';
import type { ResearchAnnotation, ResearchEntry, Archetype } from '@/domain/types';

export interface ResearchStore {
  hash: string;
  entries: ResearchEntry[];
  byId: Map<string, ResearchEntry>;
  index: MiniSearch<ResearchEntry>;
  professions: string[];
  specializations: string[];
  contentTypes: string[];
  verificationStatuses: string[];
  wvwStatuses: string[];
}

let cache: ResearchStore | null = null;
let loading: Promise<ResearchStore | null> | null = null;
const listeners = new Set<(s: ResearchStore | null) => void>();

function uniq(xs: (string | null | undefined)[]): string[] {
  return [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b));
}

export async function loadResearch(force = false): Promise<ResearchStore | null> {
  const db = getDb();
  const info = await db.researchInfo.get('current');
  if (!info) {
    cache = null;
    listeners.forEach((l) => l(null));
    return null;
  }
  if (!force && cache && cache.hash === info.contentHash) return cache;
  if (loading && !force) return loading;
  loading = (async () => {
    const t0 = performance.now();
    const entries = await db.research.toArray();
    const index = new MiniSearch<ResearchEntry>({
      fields: ['original_name', 'description', 'source_description', 'profession', 'specialization'],
      storeFields: [],
      searchOptions: { boost: { original_name: 3, description: 1, source_description: 1 }, prefix: true, fuzzy: 0.15, combineWith: 'AND' },
      extractField: (doc, field) => String((doc as Record<string, unknown>)[field] ?? ''),
    });
    index.addAll(entries.filter((e) => !e._retired));
    const store: ResearchStore = {
      hash: info.contentHash,
      entries,
      byId: new Map(entries.map((e) => [e.id, e])),
      index,
      professions: uniq(entries.flatMap((e) => [e.profession, ...(e.available_to ?? [])])),
      specializations: uniq(entries.map((e) => e.specialization)),
      contentTypes: uniq(entries.map((e) => e.content_type)),
      verificationStatuses: uniq(entries.map((e) => e.verification_status)),
      wvwStatuses: uniq(entries.map((e) => e.wvw_balance_status ?? null)),
    };
    researchLoadMs = performance.now() - t0;
    cache = store;
    loading = null;
    listeners.forEach((l) => l(store));
    return store;
  })();
  return loading;
}

export let researchLoadMs = 0;

/** Hook: research store (null when no dataset is imported, undefined while loading). */
export function useResearch(): ResearchStore | null | undefined {
  const [s, setS] = useState<ResearchStore | null | undefined>(cache ?? undefined);
  useEffect(() => {
    const l = (x: ResearchStore | null) => setS(x);
    listeners.add(l);
    void loadResearch().then(setS);
    return () => {
      listeners.delete(l);
    };
  }, []);
  return s;
}

/** Effective classification after applying the annotation layer (original stays untouched). */
export function effectiveArchetypes(e: ResearchEntry, a?: ResearchAnnotation): { primary: Archetype; secondary: Archetype[]; corrected: boolean } {
  const primary = a?.primaryArchetype ?? e.primary_archetype;
  const secondary = a?.secondaryArchetypes ?? e.secondary_archetypes;
  return { primary, secondary, corrected: !!a && (a.primaryArchetype !== null || a.secondaryArchetypes !== null) };
}

export function effectiveTags(e: ResearchEntry, a?: ResearchAnnotation): string[] {
  if (!a) return e.mechanic_tags;
  return [...new Set([...e.mechanic_tags.filter((t) => !a.removedTags.includes(t)), ...a.addedTags])];
}

export function effectiveFamilies(e: ResearchEntry, a?: ResearchAnnotation): string[] {
  return a ? [...e.mechanic_families, ...a.customFamilyIds] : e.mechanic_families;
}
