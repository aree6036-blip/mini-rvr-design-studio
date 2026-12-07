/** Library list + persisted editor tabs, shared by the Ability and Passive designers (spec §10-11). */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, X } from 'lucide-react';
import type { Ability, ClassDesign, DesignStatus, Passive, WeaponSet } from '@/domain/types';
import { ARCHETYPES, DESIGN_STATUSES, DESIGN_STATUS_LABELS } from '@/domain/types';
import { useClasses, useWeapons } from '@/state/data';
import { useViewState } from '@/state/prefs';
import { Badge, Checkbox, Empty, SearchBox, Select, StatusBadge, rowKeys } from '@/ui/components';
import { EntityIcon } from '@/ui/icons';
import { SplitLayout, SplitPane } from '@/ui/split';
import { hasDraft, useDraftVersion } from './useEntityEditor';
import { pathFor } from './parts';

type Def = Ability | Passive;

/** Distinct classes + weapon sets referencing each definition id. */
export function usageCounts(classes: ClassDesign[], weapons: WeaponSet[]): Map<string, number> {
  const sets = new Map<string, Set<string>>();
  const add = (ref: string | null | undefined, owner: string) => {
    if (!ref) return;
    const s = sets.get(ref) ?? new Set();
    s.add(owner);
    sets.set(ref, s);
  };
  for (const c of classes) {
    if (c.archived) continue;
    c.baseAbilityIds.forEach((a) => add(a, c.id));
    c.masteryPaths.forEach((p) => p.nodes.forEach((n) => add(n.refId, c.id)));
  }
  for (const w of weapons) if (!w.archived) w.abilityIds.forEach((a) => add(a, w.id));
  return new Map([...sets].map(([k, v]) => [k, v.size]));
}

export interface LibFilters {
  q: string;
  status: DesignStatus | '';
  category: string;
  archetype: string;
  showArchived: boolean;
  sourced: '' | 'sourced' | 'original';
}
const EMPTY: LibFilters = { q: '', status: '', category: '', archetype: '', showArchived: false, sourced: '' };

export function DesignerFrame<T extends Def>({ kind, items, currentId, categories, onCreate, renderEditor }: {
  kind: 'ability' | 'passive';
  items: T[];
  currentId: string | undefined;
  categories: readonly { value: string; label: string }[];
  onCreate: () => void;
  renderEditor: (e: T) => ReactNode;
}) {
  const nav = useNavigate();
  useDraftVersion();
  const classes = useClasses();
  const weapons = useWeapons();
  const counts = useMemo(() => usageCounts(classes, weapons), [classes, weapons]);
  const [rawF, setF] = useViewState<LibFilters>(`${kind}.libFilters`, EMPTY);
  const f = { ...EMPTY, ...rawF };
  const [tabs, setTabs] = useViewState<string[]>(`${kind}.tabs`, []);
  const byId = useMemo(() => new Map(items.map((x) => [x.id, x])), [items]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (items.length || loaded) setLoaded(true);
  }, [items, loaded]);
  useEffect(() => {
    if (currentId && !tabs.includes(currentId)) setTabs((t) => [...t.filter((x) => byId.has(x) || !loaded), currentId].slice(-12));
  }, [currentId, tabs, setTabs, byId, loaded]);
  useEffect(() => {
    // Open the most recent tab when arriving without an id.
    if (!currentId && loaded && tabs.length) {
      const last = [...tabs].reverse().find((t) => byId.has(t));
      if (last) nav(`/${kind === 'ability' ? 'abilities' : 'passives'}/${last}`, { replace: true });
    }
  }, [currentId, loaded, tabs, byId, kind, nav]);
  const list = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    return items
      .filter((x) => (f.showArchived ? true : !x.archived))
      .filter((x) => !q || x.name.toLowerCase().includes(q) || x.shortDescription.toLowerCase().includes(q) || x.mechanicTags.some((t) => t.includes(q)))
      .filter((x) => !f.status || x.status === f.status)
      .filter((x) => !f.category || x.category === f.category)
      .filter((x) => !f.archetype || x.primaryArchetype === f.archetype || x.secondaryArchetypes.includes(f.archetype as never))
      .filter((x) => !f.sourced || (f.sourced === 'sourced' ? x.sourceResearchIds.length > 0 : x.sourceResearchIds.length === 0))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [items, f.q, f.status, f.category, f.archetype, f.showArchived, f.sourced]);
  const current = currentId ? byId.get(currentId) : undefined;
  const base = kind === 'ability' ? '/abilities' : '/passives';
  const closeTab = (id: string) => {
    const idx = tabs.indexOf(id);
    const next = tabs.filter((t) => t !== id);
    setTabs(next);
    if (id === currentId) {
      const n = next[Math.min(idx, next.length - 1)];
      nav(n ? `${base}/${n}` : base);
    }
  };
  const noun = kind === 'ability' ? 'abilities' : 'passives';
  return (
    <div className="workspace flush">
      <SplitLayout id={`${kind}-designer`}>
        <SplitPane id="library" defaultSize={24} minSize={14}>
          <div className="col" style={{ padding: 8, gap: 6, borderBottom: '1px solid var(--border)' }}>
            <div className="row nowrap">
              <h1 style={{ fontSize: '1.15em' }}>{kind === 'ability' ? 'Abilities' : 'Passives'}</h1>
              <span className="tiny muted">
                {list.length} of {items.filter((x) => !x.archived).length}
              </span>
              <div className="spacer" />
              <button className="small primary" onClick={onCreate}>
                <Plus size={12} /> New {kind}
              </button>
            </div>
            <SearchBox value={f.q} onChange={(v) => setF({ ...f, q: v })} placeholder={`Search ${noun}…`} ariaLabel={`Search ${noun}`} />
            <div className="grid2" style={{ gap: 4 }}>
              <Select ariaLabel="Filter by status" value={f.status} onChange={(v) => setF({ ...f, status: v as DesignStatus | '' })} options={[{ value: '', label: 'Any status' }, ...DESIGN_STATUSES.map((s) => ({ value: s, label: DESIGN_STATUS_LABELS[s] }))]} />
              <Select ariaLabel="Filter by category" value={f.category} onChange={(v) => setF({ ...f, category: v })} options={[{ value: '', label: 'Any category' }, ...categories]} />
              <Select ariaLabel="Filter by archetype" value={f.archetype} onChange={(v) => setF({ ...f, archetype: v })} options={[{ value: '', label: 'Any archetype' }, ...ARCHETYPES.map((a) => ({ value: a, label: a }))]} />
              <Select ariaLabel="Filter by origin" value={f.sourced} onChange={(v) => setF({ ...f, sourced: v as LibFilters['sourced'] })} options={[{ value: '', label: 'Any origin' }, { value: 'sourced', label: 'Adapted from research' }, { value: 'original', label: 'Original designs' }]} />
            </div>
            <Checkbox checked={f.showArchived} onChange={(v) => setF({ ...f, showArchived: v })} label="Show archived" />
          </div>
          <div className="vlist lib-list" style={{ flex: 1 }} aria-label={`${noun} library`}>
            {list.length === 0 && (
              <Empty title={items.length ? 'No matches' : `No ${noun} yet`}>
                {items.length ? 'Change the filters.' : `Create one, or use Adapt in the Research Library.`}
              </Empty>
            )}
            {list.map((x) => (
              <div key={x.id} className={`vrow ${x.id === currentId ? 'sel' : ''}`} onClick={() => nav(pathFor(x))} {...rowKeys(() => nav(pathFor(x)))} aria-current={x.id === currentId ? 'true' : undefined} data-entity-id={x.id}>
                <EntityIcon entity={x} size={22} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="ellipsis">
                    {x.name}
                    {hasDraft(x.id) && <span className="changed" title="Unsaved draft"> •</span>}
                  </div>
                  <div className="tiny faint ellipsis">
                    {categories.find((c) => c.value === x.category)?.label ?? x.category}
                    {x.primaryArchetype ? ` · ${x.primaryArchetype}` : ''}
                    {x.sourceResearchIds.length ? ` · ${x.sourceResearchIds.length} source${x.sourceResearchIds.length > 1 ? 's' : ''}` : ''}
                  </div>
                </div>
                {(counts.get(x.id) ?? 0) > 0 && <Badge tone={(counts.get(x.id) ?? 0) > 1 ? 'warn' : undefined} title="Used by classes / weapon sets">{counts.get(x.id)}</Badge>}
                {x.sample && <Badge tone="info" title="Sample content: removable demonstration data">sample</Badge>}
                <StatusBadge status={x.status} />
              </div>
            ))}
          </div>
        </SplitPane>
        <SplitPane id="editor" defaultSize={76} minSize={40}>
          <div className="editor-tabs" role="group" aria-label="Open editors">
            {tabs
              .map((t) => byId.get(t))
              .filter((x): x is T => !!x)
              .map((x) => (
                <div key={x.id} className={`editor-tab ${x.id === currentId ? 'active' : ''}`} onAuxClick={(e) => e.button === 1 && closeTab(x.id)}>
                  <button type="button" className="etab-main" aria-current={x.id === currentId ? 'page' : undefined} onClick={() => nav(pathFor(x))}>
                    <EntityIcon entity={x} size={16} />
                    <span className="ellipsis">{x.name}</span>
                    {hasDraft(x.id) && <span className="changed" aria-label="unsaved changes">•</span>}
                  </button>
                  <button aria-label={`Close ${x.name}`} onClick={(e) => { e.stopPropagation(); closeTab(x.id); }}>
                    <X size={12} />
                  </button>
                </div>
              ))}
          </div>
          {current ? (
            renderEditor(current)
          ) : currentId && loaded ? (
            <Empty title="Not found">This {kind} does not exist (it may have been deleted).</Empty>
          ) : (
            <Empty title={`Select or create ${kind === 'ability' ? 'an ability' : 'a passive'}`} action={<button className="primary" onClick={onCreate}><Plus size={14} /> New {kind}</button>}>
              Pick one from the library, or use Adapt in the Research Library to start from a source mechanic.
            </Empty>
          )}
        </SplitPane>
      </SplitLayout>
    </div>
  );
}
