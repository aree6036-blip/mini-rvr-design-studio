/**
 * Class Builder library panel (spec §12): Mini RvR abilities and passives plus the research
 * library, searchable and filterable, as drag sources. Click selects (inspector); double-click
 * or Enter assigns to the selected slot.
 */
import { useMemo, useRef } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Plus, Star } from 'lucide-react';
import type { Ability, Passive, ResearchAnnotation, ResearchEntry } from '@/domain/types';
import { ARCHETYPES } from '@/domain/types';
import { EMPTY_FILTERS, effPrimary, type ResearchFilters } from '@/domain/researchFilter';
import { useAnnotations, useFamilies, useShortlists } from '@/state/data';
import { useResearch } from '@/state/research';
import { useViewState } from '@/state/prefs';
import { Badge, Checkbox, Empty, SearchBox, Select, StatusBadge, Tabs } from '@/ui/components';
import { AbilityIcon, EntityIcon } from '@/ui/icons';
import { useAdaptations, useResearchResults } from '../research/useResearchResults';
import type { DragData } from './dnd';

import type { LibItem } from './dnd';
export const libKey = (i: LibItem) => `lib:${i.kind}:${i.id}`;

type LibTab = 'ability' | 'passive' | 'research';
interface LibState {
  tab: LibTab;
  q: string;
  archetype: string;
  category: string;
  rq: string;
  rKind: '' | 'active' | 'passive';
  rGame: '' | 'GW2' | 'RoR';
  rFav: boolean;
  rShortlist: string;
  rFamily: string;
  hideArchived: boolean;
}
const INIT: LibState = { tab: 'ability', q: '', archetype: '', category: '', rq: '', rKind: '', rGame: '', rFav: false, rShortlist: '', rFamily: '', hideArchived: true };

const ROW = 40;

function DragRow({ item, label, defKind, selected, onSelect, onActivate, children }: { item: LibItem; label: string; defKind: 'ability' | 'passive'; selected: boolean; onSelect: () => void; onActivate: () => void; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: libKey(item), data: { item, label, defKind } satisfies DragData });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      role="option"
      aria-selected={selected}
      aria-label={label}
      data-lib-id={item.id}
      className={`vrow ${selected ? 'sel' : ''} ${isDragging ? 'dragging' : ''}`}
      style={{ height: ROW }}
      onClick={onSelect}
      onDoubleClick={onActivate}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onActivate();
        listeners?.onKeyDown?.(e);
      }}
    >
      {children}
    </div>
  );
}

function VList<T>({ items, render, label }: { items: T[]; render: (x: T) => React.ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: items.length, getScrollElement: () => ref.current, estimateSize: () => ROW, overscan: 12 });
  return (
    <div ref={ref} className="vlist lib-list" style={{ flex: 1, overflow: 'auto' }} role="listbox" aria-label={label}>
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((r) => (
          <div key={r.key} style={{ position: 'absolute', top: r.start, left: 0, right: 0 }}>
            {render(items[r.index]!)}
          </div>
        ))}
      </div>
    </div>
  );
}

export function LibraryPanel({ abilities, passives, counts, selected, onSelect, onActivate, onCreate, onlyKinds }: {
  abilities: Ability[];
  passives: Passive[];
  counts: Map<string, number>;
  selected: LibItem | null;
  onSelect: (i: LibItem) => void;
  onActivate: (i: LibItem) => void;
  onCreate?: (kind: 'ability' | 'passive') => void;
  /** Restrict tabs (weapon designer uses abilities + research only). */
  onlyKinds?: LibTab[];
}) {
  const [raw, setS] = useViewState<LibState>('classes.library', INIT);
  const s = { ...INIT, ...raw };
  const set = (p: Partial<LibState>) => setS({ ...s, ...p });
  const tabs = (['ability', 'passive', 'research'] as const).filter((t) => !onlyKinds || onlyKinds.includes(t));
  const tab = tabs.includes(s.tab) ? s.tab : tabs[0]!;
  const store = useResearch();
  const annList = useAnnotations();
  const annotations = useMemo(() => new Map<string, ResearchAnnotation>(annList.map((a) => [a.id, a])), [annList]);
  const shortlists = useShortlists();
  const families = useFamilies();
  const adaptations = useAdaptations(abilities, passives);
  const rFilters: ResearchFilters = useMemo(
    () => ({
      ...EMPTY_FILTERS,
      text: tab === 'research' ? s.rq : '',
      kinds: s.rKind ? [s.rKind] : [],
      games: s.rGame ? [s.rGame] : [],
      primaryArchetypes: s.archetype ? [s.archetype as (typeof ARCHETYPES)[number]] : [],
      favoritesOnly: s.rFav,
      shortlistIds: s.rShortlist ? [s.rShortlist] : [],
      families: s.rFamily ? [s.rFamily] : [],
    }),
    [tab, s.rq, s.rKind, s.rGame, s.archetype, s.rFav, s.rShortlist, s.rFamily],
  );
  const research = useResearchResults(tab === 'research' ? store : null, rFilters, annotations, adaptations, { key: 'relevance', dir: 'asc' });
  const defs = useMemo(() => {
    const q = s.q.trim().toLowerCase();
    const list: (Ability | Passive)[] = tab === 'ability' ? abilities : tab === 'passive' ? passives : [];
    return list
      .filter((x) => !s.hideArchived || !x.archived)
      .filter((x) => !q || x.name.toLowerCase().includes(q) || x.shortDescription.toLowerCase().includes(q) || x.mechanicTags.some((t) => t.includes(q)))
      .filter((x) => !s.archetype || x.primaryArchetype === s.archetype || x.secondaryArchetypes.includes(s.archetype as never))
      .filter((x) => !s.category || x.category === s.category)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [tab, abilities, passives, s.q, s.archetype, s.category, s.hideArchived]);
  const isSel = (i: LibItem) => !!selected && selected.kind === i.kind && selected.id === i.id;
  const categoryOptions =
    tab === 'ability'
      ? ['class', 'mastery', 'weapon', 'universal', 'other'].map((c) => ({ value: c, label: `${c[0]!.toUpperCase()}${c.slice(1)} abilities` }))
      : ['permanent_attribute', 'conditional_attribute', 'reactive', 'ability_modifier', 'class_mechanic', 'trade_off'].map((c) => ({ value: c, label: c.replace(/_/g, ' ') }));
  return (
    <div className="col" style={{ height: '100%', gap: 0 }} aria-label="Library">
      <div className="col" style={{ padding: 8, gap: 6, borderBottom: '1px solid var(--border)' }}>
        <Tabs
          tabs={tabs.map((t) => ({ id: t, label: t === 'ability' ? `Abilities (${abilities.filter((a) => !a.archived).length})` : t === 'passive' ? `Passives (${passives.filter((p) => !p.archived).length})` : 'Research' }))}
          value={tab}
          onChange={(t) => set({ tab: t, category: '' })}
        />
        {tab !== 'research' ? (
          <>
            <div className="row nowrap">
              <div className="grow">
                <SearchBox value={s.q} onChange={(v) => set({ q: v })} placeholder={`Search ${tab === 'ability' ? 'abilities' : 'passives'}…`} ariaLabel="Search library" />
              </div>
              {onCreate && (
                <button className="small" title={`Create a new ${tab}`} aria-label={`New ${tab}`} onClick={() => onCreate(tab)}>
                  <Plus size={12} />
                </button>
              )}
            </div>
            <div className="grid2" style={{ gap: 4 }}>
              <Select ariaLabel="Library archetype" value={s.archetype} onChange={(v) => set({ archetype: v })} options={[{ value: '', label: 'Any archetype' }, ...ARCHETYPES.map((a) => ({ value: a, label: a }))]} />
              <Select ariaLabel="Library category" value={s.category} onChange={(v) => set({ category: v })} options={[{ value: '', label: 'Any category' }, ...categoryOptions]} />
            </div>
          </>
        ) : (
          <>
            <SearchBox value={s.rq} onChange={(v) => set({ rq: v })} placeholder="Search research (name, description)…" ariaLabel="Search research" />
            <div className="grid2" style={{ gap: 4 }}>
              <Select ariaLabel="Research kind" value={s.rKind} onChange={(v) => set({ rKind: v })} options={[{ value: '', label: 'Active + passive' }, { value: 'active', label: 'Active' }, { value: 'passive', label: 'Passive' }]} />
              <Select ariaLabel="Research game" value={s.rGame} onChange={(v) => set({ rGame: v })} options={[{ value: '', label: 'Both games' }, { value: 'RoR', label: 'RoR' }, { value: 'GW2', label: 'GW2' }]} />
              <Select ariaLabel="Library archetype" value={s.archetype} onChange={(v) => set({ archetype: v })} options={[{ value: '', label: 'Any archetype' }, ...ARCHETYPES.map((a) => ({ value: a, label: a }))]} />
              <Select ariaLabel="Research family" value={s.rFamily} onChange={(v) => set({ rFamily: v })} options={[{ value: '', label: 'Any family' }, ...families.map((f) => ({ value: f.id, label: f.name }))]} />
              <Select ariaLabel="Research shortlist" value={s.rShortlist} onChange={(v) => set({ rShortlist: v })} options={[{ value: '', label: 'Any shortlist' }, ...shortlists.map((x) => ({ value: x.id, label: x.name }))]} />
              <Checkbox checked={s.rFav} onChange={(v) => set({ rFav: v })} label="Favorites" />
            </div>
          </>
        )}
        <div className="tiny faint">
          {tab === 'research' ? (store ? `${research.list.length.toLocaleString()} of ${research.total.toLocaleString()} records` : store === null ? 'No research dataset loaded' : 'Loading research…') : `${defs.length} shown`} · drag onto a slot, or select a slot and double-click
        </div>
      </div>
      {tab === 'research' ? (
        store && research.list.length ? (
          <VList
            items={research.list}
            label="Research records"
            render={(e: ResearchEntry) => {
              const item: LibItem = { kind: 'research', id: e.id };
              const ann = annotations.get(e.id);
              return (
                <DragRow item={item} label={e.original_name} defKind={e.kind === 'passive' ? 'passive' : 'ability'} selected={isSel(item)} onSelect={() => onSelect(item)} onActivate={() => onActivate(item)}>
                  <AbilityIcon kind="research" size={22} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="ellipsis">
                      {ann?.favorite && <Star size={11} className="fav" />} {e.original_name}
                    </div>
                    <div className="tiny faint ellipsis">
                      {e.source_game} {e.profession} · {e.kind} · {effPrimary(e, ann)}
                    </div>
                  </div>
                  {(adaptations.get(e.id)?.length ?? 0) > 0 && <Badge tone="ok" title="Already adapted">adapted</Badge>}
                </DragRow>
              );
            }}
          />
        ) : (
          <Empty title={store ? 'No matching records' : 'Research not available'}>{store ? 'Change the search or filters.' : 'Import the research archive in the Research Library.'}</Empty>
        )
      ) : defs.length ? (
        <VList
          items={defs}
          label={tab === 'ability' ? 'Ability library' : 'Passive library'}
          render={(x: Ability | Passive) => {
            const item = { kind: x.kind, id: x.id } as LibItem;
            return (
              <DragRow item={item} label={x.name} defKind={x.kind} selected={isSel(item)} onSelect={() => onSelect(item)} onActivate={() => onActivate(item)}>
                <EntityIcon entity={x} size={22} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="ellipsis">{x.name}</div>
                  <div className="tiny faint ellipsis">
                    {x.category.replace(/_/g, ' ')}
                    {x.primaryArchetype ? ` · ${x.primaryArchetype}` : ''}
                    {x.archived ? ' · archived' : ''}
                  </div>
                </div>
                {(counts.get(x.id) ?? 0) > 0 && <Badge tone={(counts.get(x.id) ?? 0) > 1 ? 'warn' : undefined} title="Used by classes / weapon sets">{counts.get(x.id)}</Badge>}
                {x.sample && <Badge tone="info" title="Sample content: removable demonstration data">sample</Badge>}
                <StatusBadge status={x.status} />
              </DragRow>
            );
          }}
        />
      ) : (
        <Empty title={`No ${tab === 'ability' ? 'abilities' : 'passives'}`}>Create one with +, or adapt from the Research tab.</Empty>
      )}
    </div>
  );
}
