/**
 * Persistent UI preferences (theme, text size, sidebar, per-workspace view state).
 * Stored in the IndexedDB `prefs` table; mirrored in memory for synchronous reads.
 */
import { useSyncExternalStore, useCallback } from 'react';
import { getDb } from '@/db/db';

export interface AppPrefs {
  theme: 'dark' | 'light';
  textSize: number; // px
  sidebarCollapsed: boolean;
}

const DEFAULTS: AppPrefs = { theme: 'dark', textSize: 13, sidebarCollapsed: false };
let prefs: AppPrefs = { ...DEFAULTS };
const subs = new Set<() => void>();

function apply() {
  document.documentElement.dataset.theme = prefs.theme;
  document.documentElement.style.setProperty('--fs', `${prefs.textSize}px`);
}

export async function loadPrefs(): Promise<void> {
  try {
    const rows = await getDb().prefs.where('key').startsWith('app.').toArray();
    for (const r of rows) (prefs as unknown as Record<string, unknown>)[r.key.slice(4)] = r.value;
  } catch {
    /* defaults */
  }
  apply();
  subs.forEach((s) => s());
}

export function setPrefValue<K extends keyof AppPrefs>(k: K, v: AppPrefs[K]) {
  prefs = { ...prefs, [k]: v };
  apply();
  subs.forEach((s) => s());
  void getDb().prefs.put({ key: `app.${k}`, value: v });
}

export function usePrefs(): AppPrefs {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => prefs,
  );
}

// Generic per-workspace view state (filters, view modes, panel sizes) -------------------------

const viewCache = new Map<string, unknown>();
const viewSubs = new Map<string, Set<() => void>>();

export async function preloadViewState(): Promise<void> {
  try {
    const rows = await getDb().prefs.where('key').startsWith('view.').toArray();
    for (const r of rows) viewCache.set(r.key, r.value);
  } catch {
    /* ignore */
  }
}

/** Persistent state hook for display and filter preferences (DS-02 §9.2 "remember preferences"). */
export function useViewState<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const k = `view.${key}`;
  const subscribe = useCallback(
    (cb: () => void) => {
      const set = viewSubs.get(k) ?? new Set();
      set.add(cb);
      viewSubs.set(k, set);
      return () => set.delete(cb);
    },
    [k],
  );
  const value = useSyncExternalStore(subscribe, () => (viewCache.has(k) ? (viewCache.get(k) as T) : initial));
  const setValue = useCallback(
    (v: T | ((p: T) => T)) => {
      const prev = (viewCache.has(k) ? viewCache.get(k) : initial) as T;
      const next = typeof v === 'function' ? (v as (p: T) => T)(prev) : v;
      viewCache.set(k, next);
      viewSubs.get(k)?.forEach((s) => s());
      void getDb().prefs.put({ key: k, value: next });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [k],
  );
  return [value, setValue];
}
