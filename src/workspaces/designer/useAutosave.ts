/**
 * Optimistic autosave for classes, weapon sets and builds (entities without the shared-draft
 * rule). Every update is applied locally at once and saved in order; rapid edits coalesce into
 * one undo step. Approved/implemented entities are read-only.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClassDesign, PlayerBuild, WeaponSet } from '@/domain/types';
import { attempt } from '@/ui/toast';
import { LOCKED } from './useEntityEditor';

type E = ClassDesign | WeaponSet | PlayerBuild;

export interface Autosave<T extends E> {
  draft: T;
  locked: boolean;
  /** Apply a change; `save` persists it (default: repo saveEntity via the given saver). */
  update: (fn: (d: T) => T, opts?: { label?: string; coalesce?: boolean }) => void;
  /**
   * Run a multi-record write (e.g. adapt research into a slot) after all pending saves, against
   * the latest draft, so it can never be overwritten by an earlier in-flight autosave.
   */
  apply: (op: (latest: T) => Promise<T>, success?: string) => Promise<T | undefined>;
}

export function useAutosave<T extends E>(entity: T, saver: (next: T, opts: { label?: string; coalesce?: boolean }) => Promise<T>): Autosave<T> {
  const [optimistic, setOptimistic] = useState<{ value: T; savedAt: string | null; count: number } | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef<T>(entity);
  // Drop the optimistic copy once all saves landed and the stored entity caught up, or as soon
  // as the stored entity changes after that (undo/redo, another workspace), or another entity is shown.
  const settled = useRef<T | null>(null);
  useEffect(() => {
    const o = optimistic;
    if (!o) {
      settled.current = null;
      return;
    }
    if (o.value.id !== entity.id) return setOptimistic(null);
    if (o.count > 0) {
      settled.current = null;
      return;
    }
    if (!o.savedAt || entity.updatedAt >= o.savedAt || (settled.current && settled.current !== entity)) return setOptimistic(null);
    settled.current = entity;
  }, [entity, optimistic]);
  const draft = optimistic && optimistic.value.id === entity.id ? optimistic.value : entity;
  latest.current = draft;
  const locked = LOCKED.has(entity.status);
  const update = useCallback(
    (fn: (d: T) => T, opts: { label?: string; coalesce?: boolean } = {}) => {
      if (LOCKED.has(latest.current.status)) return;
      const next = fn(structuredClone(latest.current));
      latest.current = next;
      setOptimistic((o) => ({ value: next, savedAt: o?.savedAt ?? null, count: (o?.count ?? 0) + 1 }));
      queue.current = queue.current
        .then(() => attempt(() => saver(next, { label: opts.label, coalesce: opts.coalesce ?? true })))
        .then((saved) =>
          setOptimistic((o) => {
            if (!o) return o;
            const count = o.count - 1;
            if (!saved && count <= 0) return null;
            return { ...o, count, savedAt: saved ? saved.updatedAt : o.savedAt };
          }),
        );
    },
    [saver],
  );
  const apply = useCallback((op: (latest: T) => Promise<T>, success?: string) => {
    setOptimistic((o) => (o ? { ...o, count: o.count + 1 } : { value: latest.current, savedAt: null, count: 1 }));
    const run = queue.current.then(() => attempt(() => op(latest.current), success));
    queue.current = run.then((saved) => {
      if (saved) latest.current = saved;
      setOptimistic((o) => {
        if (!o) return o;
        const count = o.count - 1;
        if (!saved) return count <= 0 ? null : { ...o, count };
        return { value: saved, count, savedAt: saved.updatedAt };
      });
    });
    return run;
  }, []);
  return { draft, locked, update, apply };
}
