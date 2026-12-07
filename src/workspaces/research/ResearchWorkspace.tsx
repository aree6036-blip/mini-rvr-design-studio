/**
 * Research Library (DS-02, spec §9): browse, filter, inspect, annotate, compare and adapt the
 * 3,280 imported research records. The records are read-only; all edits go to annotations.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, Star, Wand2, X } from 'lucide-react';
import { useAbilities, useAnnotations, useFamilies, usePassives, useShortlists, useTags } from '@/state/data';
import { useResearch } from '@/state/research';
import { useViewState } from '@/state/prefs';
import { useShortcut } from '@/state/shortcuts';
import { EMPTY_FILTERS, type ResearchFilters, type SortKey } from '@/domain/researchFilter';
import { REVIEW_STATUSES, type ResearchAnnotation } from '@/domain/types';
import { adaptResearch, annotate } from '@/db/annotations';
import { Empty, SearchBox, Tabs } from '@/ui/components';
import { SplitLayout, SplitPane } from '@/ui/split';
import { attempt, toast } from '@/ui/toast';
import { ResearchImportButton } from '../transfer/ResearchImport';
import { FiltersPanel } from './FiltersPanel';
import { Inspector } from './Inspector';
import { CardsView, CompareView, FamilyView, ResultsTable, ShortlistView } from './Views';
import { useAdaptations, useResearchResults } from './useResearchResults';

type View = 'table' | 'cards' | 'families' | 'shortlists' | 'compare';

export default function ResearchWorkspace() {
  const store = useResearch();
  const annList = useAnnotations();
  const annotations = useMemo(() => new Map<string, ResearchAnnotation>(annList.map((a) => [a.id, a])), [annList]);
  const shortlists = useShortlists();
  const families = useFamilies();
  const tags = useTags();
  const abilities = useAbilities();
  const passives = usePassives();
  const adaptations = useAdaptations(abilities, passives);
  const [rawFilters, setFilters] = useViewState<ResearchFilters>('research.filters', EMPTY_FILTERS);
  const filters = useMemo(() => ({ ...EMPTY_FILTERS, ...rawFilters }), [rawFilters]);
  const [view, setView] = useViewState<View>('research.view', 'table');
  const [sort, setSort] = useViewState<{ key: SortKey; dir: 'asc' | 'desc' }>('research.sort', { key: 'relevance', dir: 'asc' });
  const [compare, setCompare] = useViewState<string[]>('research.compare', []);
  const [params, setParams] = useSearchParams();
  const selectedId = params.get('id');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [bulkTarget, setBulkTarget] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const nav = useNavigate();
  useShortcut('mod+f', () => {
    searchRef.current?.focus();
    searchRef.current?.select();
  });

  const results = useResearchResults(store, filters, annotations, adaptations, sort);
  const adaptedIds = useMemo(() => new Set(adaptations.keys()), [adaptations]);
  const select = useCallback((id: string) => setParams((p) => { const n = new URLSearchParams(p); n.set('id', id); return n; }, { replace: true }), [setParams]);
  const check = useCallback((id: string, on: boolean) => setChecked((s) => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n; }), []);
  const toggleCompare = (id: string) => setCompare((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length >= 4 ? c : [...c, id]));

  if (store === undefined)
    return (
      <div className="workspace">
        <h1>Research Library</h1>
        <div className="muted">Loading research records…</div>
      </div>
    );
  if (store === null)
    return (
      <div className="workspace">
        <h1>Research Library</h1>
        <Empty icon={<BookOpen size={28} />} title="No research dataset loaded" action={<ResearchImportButton primary />}>
          Import <code>mini-rvr-research.zip</code> to browse the research records.
        </Empty>
      </div>
    );

  const selected = selectedId ? store.byId.get(selectedId) : undefined;
  const checkedIds = [...checked].filter((id) => store.byId.has(id));
  const bulk = (patch: (a: ResearchAnnotation) => Partial<ResearchAnnotation>, label: string) => void attempt(() => annotate(checkedIds, patch, label), `${label}: ${checkedIds.length} records`);
  const adaptChecked = async (as: 'ability' | 'passive') => {
    const entries = checkedIds.map((id) => store.byId.get(id)!).slice(0, 12);
    const created = await attempt(() => adaptResearch(entries, annotations, as), `Created ${as} from ${entries.length} source records`);
    if (created) nav(created.kind === 'ability' ? `/abilities/${created.id}` : `/passives/${created.id}`);
  };

  return (
    <div className="workspace flush research-ws">
      <div className="toolbar">
        <h1>Research Library</h1>
        <div style={{ width: 360 }}>
          <SearchBox inputRef={searchRef} value={filters.text} onChange={(v) => setFilters((p) => ({ ...p, text: v }))} placeholder="Search name, description, source text… (Ctrl+F)" ariaLabel="Search research" />
        </div>
        <span className="small muted" aria-live="polite" data-testid="result-count">
          <strong>{results.list.length.toLocaleString()}</strong> of {results.total.toLocaleString()} records
        </span>
        <div className="spacer" />
        <Tabs<View>
          value={view}
          onChange={setView}
          tabs={[
            { id: 'table', label: 'Table' },
            { id: 'cards', label: 'Cards' },
            { id: 'families', label: 'Mechanic families' },
            { id: 'shortlists', label: 'Shortlists' },
            { id: 'compare', label: `Compare (${compare.length})` },
          ]}
        />
      </div>
      {checkedIds.length > 0 && (
        <div className="toolbar bulk" role="toolbar" aria-label="Bulk actions">
          <strong>{checkedIds.length} selected</strong>
          <button className="small" onClick={() => bulk(() => ({ favorite: true }), 'Favorite')}>
            <Star size={12} /> Favorite
          </button>
          <button className="small" onClick={() => bulk(() => ({ favorite: false }), 'Unfavorite')}>
            Unfavorite
          </button>
          <select aria-label="Bulk add to shortlist or family" value={bulkTarget} onChange={(e) => setBulkTarget(e.target.value)}>
            <option value="">Add to…</option>
            <optgroup label="Shortlists">
              {shortlists.map((s) => (
                <option key={s.id} value={`s:${s.id}`}>{s.name}</option>
              ))}
            </optgroup>
            <optgroup label="Custom families">
              {families.filter((f) => f.origin === 'custom').map((f) => (
                <option key={f.id} value={`f:${f.id}`}>{f.name}</option>
              ))}
            </optgroup>
            <optgroup label="Review status">
              {REVIEW_STATUSES.map((r) => (
                <option key={r} value={`r:${r}`}>Mark {r.replace(/_/g, ' ')}</option>
              ))}
            </optgroup>
          </select>
          <button
            className="small"
            disabled={!bulkTarget}
            onClick={() => {
              const [k, id] = [bulkTarget.slice(0, 1), bulkTarget.slice(2)];
              if (k === 's') bulk((a) => ({ shortlistIds: [...new Set([...a.shortlistIds, id])] }), 'Add to shortlist');
              if (k === 'f') bulk((a) => ({ customFamilyIds: [...new Set([...a.customFamilyIds, id])] }), 'Add to family');
              if (k === 'r') bulk(() => ({ reviewStatus: id as ResearchAnnotation['reviewStatus'] }), 'Set review status');
              setBulkTarget('');
            }}
          >
            Apply
          </button>
          <button
            className="small"
            disabled={checkedIds.length < 2}
            onClick={() => {
              if (checkedIds.length > 4) toast('Comparison holds up to 4 records; using the first 4.', 'warn');
              setCompare(checkedIds.slice(0, 4));
              setView('compare');
            }}
          >
            Compare selected
          </button>
          <button className="small" onClick={() => void adaptChecked('ability')} title="One ability referencing all selected records (max 12)">
            <Wand2 size={12} /> Adapt as one ability
          </button>
          <button className="small" onClick={() => void adaptChecked('passive')} title="One passive referencing all selected records (max 12)">
            <Wand2 size={12} /> Adapt as one passive
          </button>
          <div className="spacer" />
          <button className="ghost small" onClick={() => setChecked(new Set())}>
            <X size={12} /> Clear selection
          </button>
        </div>
      )}
      <SplitLayout id="research">
        <SplitPane id="filters" defaultSize={18} minSize={12}>
          <FiltersPanel store={store} filters={filters} setFilters={setFilters} ctx={results.ctx} tags={tags} families={families} shortlists={shortlists} />
        </SplitPane>
        <SplitPane id="results" defaultSize={52} minSize={25} className="col-pane">
          {view === 'table' && <ResultsTable list={results.list} annotations={annotations} adapted={adaptedIds} selectedId={selectedId} checked={checked} onSelect={select} onCheck={check} sort={sort} setSort={setSort} />}
          {view === 'cards' && <CardsView list={results.list} annotations={annotations} adapted={adaptedIds} selectedId={selectedId} checked={checked} onSelect={select} onCheck={check} />}
          {view === 'families' && <FamilyView list={results.list} families={families} annotations={annotations} selectedId={selectedId} onSelect={select} />}
          {view === 'shortlists' && <ShortlistView list={results.list} shortlists={shortlists} annotations={annotations} selectedId={selectedId} onSelect={select} onCompare={(ids) => { setCompare(ids); setView('compare'); }} />}
          {view === 'compare' && <CompareView ids={compare} byId={store.byId} annotations={annotations} onRemove={(id) => setCompare((c) => c.filter((x) => x !== id))} onSelect={select} />}
        </SplitPane>
        <SplitPane id="inspector" defaultSize={30} minSize={18} className="scroll-pane">
          <Inspector entry={selected} annotation={selected ? annotations.get(selected.id) : undefined} tags={tags} families={families} shortlists={shortlists} adaptations={selected ? (adaptations.get(selected.id) ?? []) : []} compare={compare} onToggleCompare={toggleCompare} />
        </SplitPane>
      </SplitLayout>
    </div>
  );
}
