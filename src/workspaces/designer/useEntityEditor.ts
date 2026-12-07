/**
 * Editing model shared by the Ability and Passive designers.
 *
 *  - Unshared definitions autosave on every committed field change (one coalesced undo step per
 *    burst of typing).
 *  - Definitions used by more than one class or weapon set (spec §12 shared edit rule) are
 *    edited as a local draft. Saving asks: update the shared definition everywhere, or create an
 *    independent variant (optionally replacing the original only in one chosen class/weapon).
 *  - Approved/implemented definitions are read-only; "Create new draft" makes an editable copy.
 * Drafts survive switching editor tabs (kept in memory for the session).
 */
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { Ability, Passive } from '@/domain/types';
import { createVariant, saveEntity, sharedCount, usageFrom, type Usage } from '@/db/repo';
import { useBuilds, useClasses, usePassives, useWeapons } from '@/state/data';
import { attempt } from '@/ui/toast';

type Def = Ability | Passive;

const drafts = new Map<string, Def>();
/** Optimistic copies of unshared entities while their autosave is in flight (avoids lost edits on rapid changes). */
const pending = new Map<string, { value: Def; count: number; savedAt?: string }>();
const queues = new Map<string, Promise<unknown>>();
const subs = new Set<() => void>();
let version = 0;
const notify = () => {
  version++;
  subs.forEach((s) => s());
};
export const hasDraft = (id: string) => drafts.has(id);
export function useDraftVersion(): number {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => version,
  );
}
export function discardDraft(id: string) {
  drafts.delete(id);
  notify();
}

export const LOCKED = new Set(['approved', 'implemented']);

export function useUsage(id: string | undefined): Usage {
  const classes = useClasses();
  const weapons = useWeapons();
  const passives = usePassives();
  const builds = useBuilds();
  return useMemo(() => (id ? usageFrom(id, { classes, weapons, passives, builds }) : { classes: [], weapons: [], passives: [], builds: [], snapshots: [] }), [id, classes, weapons, passives, builds]);
}

export interface EntityEditor<T extends Def> {
  draft: T;
  update: (fn: (d: T) => T, opts?: { label?: string }) => void;
  locked: boolean;
  shared: boolean;
  dirty: boolean;
  usage: Usage;
  sharedBy: number;
  /** Save a shared draft: 'shared' updates everywhere, otherwise creates a variant. */
  saveShared: (mode: 'shared' | 'variant', replaceIn?: { kind: 'class' | 'weapon'; id: string }) => Promise<T | undefined>;
  discard: () => void;
}

export function useEntityEditor<T extends Def>(entity: T): EntityEditor<T> {
  useDraftVersion();
  const usage = useUsage(entity.id);
  const sharedBy = sharedCount(usage);
  const locked = LOCKED.has(entity.status);
  const shared = sharedBy > 1;
  const local = drafts.get(entity.id) as T | undefined;
  // A stored draft older than the saved entity (e.g. after undo/restore) is still kept; the
  // designer decides via Save / Discard.
  const p0 = pending.get(entity.id);
  // Drop the optimistic copy once all saves landed and the live entity has caught up.
  if (p0 && p0.count <= 0 && (!p0.savedAt || entity.updatedAt >= p0.savedAt)) pending.delete(entity.id);
  const optimistic = pending.get(entity.id)?.value as T | undefined;
  const draft = shared && local ? local : (optimistic ?? entity);

  const update = useCallback(
    (fn: (d: T) => T, opts: { label?: string } = {}) => {
      if (locked) return;
      if (shared) {
        const base = (drafts.get(entity.id) as T | undefined) ?? entity;
        drafts.set(entity.id, fn(structuredClone(base)));
        notify();
        return;
      }
      const cur = pending.get(entity.id);
      const next = fn(structuredClone((cur?.value as T | undefined) ?? entity));
      pending.set(entity.id, { value: next, count: (cur?.count ?? 0) + 1 });
      notify();
      // Saves for one entity are serialized so they land in edit order.
      const prev = queues.get(entity.id) ?? Promise.resolve();
      const run = prev
        .then(() => attempt(() => saveEntity(next, { coalesce: true, label: opts.label ?? `Edit ${next.name}` })))
        .then((saved) => {
          const p = pending.get(entity.id);
          if (!p) return;
          p.count--;
          if (saved) p.savedAt = saved.updatedAt;
          else if (p.count <= 0) pending.delete(entity.id); // failed save: show the stored state
          notify();
        });
      queues.set(entity.id, run);
    },
    [entity, locked, shared],
  );

  const saveShared = useCallback(
    async (mode: 'shared' | 'variant', replaceIn?: { kind: 'class' | 'weapon'; id: string }) => {
      const d = (drafts.get(entity.id) as T | undefined) ?? entity;
      let result: T | undefined;
      if (mode === 'shared') result = await attempt(() => saveEntity(d, { label: `Update shared ${d.name}` }), `Updated ${d.name} in all ${sharedBy} designs`);
      else
        result = await attempt(
          () => createVariant(d, { name: `${d.name} (variant)`, replaceIn: replaceIn as { kind: 'class'; id: string } | undefined }),
          replaceIn ? 'Created an independent variant and replaced the original in the chosen design' : 'Created an independent variant',
        );
      if (result) discardDraft(entity.id);
      return result;
    },
    [entity, sharedBy],
  );

  return {
    draft,
    update,
    locked,
    shared,
    dirty: shared && !!local,
    usage,
    sharedBy,
    saveShared,
    discard: () => discardDraft(entity.id),
  };
}
