import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';
import { ChipSelect, Checkbox, Select } from '@/ui/components';
import type { ResearchStore } from '@/state/research';
import type { MechanicFamily, MechanicTag, Shortlist } from '@/domain/types';
import { APPLICABILITY, APPLICABILITY_LABELS, ARCHETYPES, REVIEW_STATUSES } from '@/domain/types';
import { activeFilterCount, EMPTY_FILTERS, facetCounts, MAINTENANCE_LABELS, type FilterContext, type ResearchFilters } from '@/domain/researchFilter';
import { useViewState } from '@/state/prefs';

const human = (s: string) => s.replace(/_/g, ' ');

function Section({ id, title, active, children }: { id: string; title: string; active: boolean; children: ReactNode }) {
  const [open, setOpen] = useViewState<boolean>(`research.filterOpen.${id}`, true);
  return (
    <div className="filter-section">
      <button className="ghost small filter-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span>{title}</span>
        {active && <span className="dot" aria-label="filter active" />}
      </button>
      {open && <div className="filter-body">{children}</div>}
    </div>
  );
}

function CheckList<T extends string>({ options, values, onChange, counts, label }: { options: readonly T[]; values: T[]; onChange: (v: T[]) => void; counts?: Map<string, number>; label?: (v: T) => string }) {
  return (
    <div className="col" style={{ gap: 2 }}>
      {options.map((o) => (
        <div key={o} className="row nowrap" style={{ justifyContent: 'space-between' }}>
          <Checkbox checked={values.includes(o)} onChange={(c) => onChange(c ? [...values, o] : values.filter((x) => x !== o))} label={label ? label(o) : human(o)} />
          {counts && <span className="tiny faint">{(counts.get(o) ?? 0).toLocaleString()}</span>}
        </div>
      ))}
    </div>
  );
}

export function FiltersPanel({ store, filters, setFilters, ctx, tags, families, shortlists }: {
  store: ResearchStore;
  filters: ResearchFilters;
  setFilters: (f: ResearchFilters | ((p: ResearchFilters) => ResearchFilters)) => void;
  ctx: FilterContext;
  tags: MechanicTag[];
  families: MechanicFamily[];
  shortlists: Shortlist[];
}) {
  const set = <K extends keyof ResearchFilters>(k: K, v: ResearchFilters[K]) => setFilters((p) => ({ ...p, [k]: v }));
  const [profQuery, setProfQuery] = useState('');
  const counts = useMemo(
    () => ({
      games: facetCounts(store.entries, filters, ctx, 'games'),
      kinds: facetCounts(store.entries, filters, ctx, 'kinds'),
      contentTypes: facetCounts(store.entries, filters, ctx, 'contentTypes'),
      primaryArchetypes: facetCounts(store.entries, filters, ctx, 'primaryArchetypes'),
      verification: facetCounts(store.entries, filters, ctx, 'verification'),
      wvw: facetCounts(store.entries, filters, ctx, 'wvw'),
    }),
    [store, filters, ctx],
  );
  const n = activeFilterCount({ ...filters, text: '' });
  const tagOpts = useMemo(() => tags.map((t) => ({ value: t.id, label: `${t.label} (${t.category})` })).sort((a, b) => a.label.localeCompare(b.label)), [tags]);
  const famOpts = useMemo(() => families.map((f) => ({ value: f.id, label: f.origin === 'custom' ? `${f.name} (custom)` : f.name })).sort((a, b) => a.label.localeCompare(b.label)), [families]);
  const profOpts = store.professions.filter((p) => !profQuery || p.toLowerCase().includes(profQuery.toLowerCase()));
  return (
    <div className="filters" aria-label="Research filters">
      <div className="row nowrap" style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)' }}>
        <strong>Filters</strong>
        {n > 0 && <span className="badge accent">{n} active</span>}
        <div className="spacer" />
        <button className="small" disabled={n === 0} onClick={() => setFilters({ ...EMPTY_FILTERS, text: filters.text })} title="Clear all filters (keeps the search text)">
          <RotateCcw size={12} /> Reset
        </button>
      </div>
      <div className="filters-scroll">
        <Section id="game" title="Source game" active={filters.games.length > 0}>
          <CheckList options={['GW2', 'RoR'] as const} values={filters.games} onChange={(v) => set('games', v)} counts={counts.games} />
        </Section>
        <Section id="kind" title="Active or passive" active={filters.kinds.length > 0}>
          <CheckList options={['active', 'passive'] as const} values={filters.kinds} onChange={(v) => set('kinds', v)} counts={counts.kinds} />
        </Section>
        <Section id="arch" title="Primary archetype" active={filters.primaryArchetypes.length > 0}>
          <CheckList options={ARCHETYPES} values={filters.primaryArchetypes} onChange={(v) => set('primaryArchetypes', v)} counts={counts.primaryArchetypes} />
        </Section>
        <Section id="arch2" title="Secondary archetype" active={filters.secondaryArchetypes.length > 0}>
          <CheckList options={ARCHETYPES} values={filters.secondaryArchetypes} onChange={(v) => set('secondaryArchetypes', v)} />
        </Section>
        <Section id="prof" title="Career / profession" active={filters.professions.length > 0}>
          <ChipSelect values={filters.professions} options={profOpts} onChange={(v) => set('professions', v)} placeholder="Add career…" />
          {store.professions.length > 30 && <input aria-label="Filter career list" placeholder="Narrow list…" value={profQuery} onChange={(e) => setProfQuery(e.target.value)} />}
        </Section>
        <Section id="spec" title="Specialization / mastery path" active={filters.specializations.length > 0}>
          <ChipSelect values={filters.specializations} options={store.specializations} onChange={(v) => set('specializations', v)} placeholder="Add specialization…" />
        </Section>
        <Section id="ctype" title="Content type" active={filters.contentTypes.length > 0}>
          <CheckList options={store.contentTypes} values={filters.contentTypes} onChange={(v) => set('contentTypes', v)} counts={counts.contentTypes} />
        </Section>
        <Section id="tag" title="Mechanic tag" active={filters.tags.length > 0}>
          <ChipSelect values={filters.tags} options={tagOpts} onChange={(v) => set('tags', v)} placeholder="Add tag…" />
        </Section>
        <Section id="fam" title="Mechanic family" active={filters.families.length > 0}>
          <ChipSelect values={filters.families} options={famOpts} onChange={(v) => set('families', v)} placeholder="Add family…" />
        </Section>
        <Section id="ver" title="Verification status" active={filters.verification.length > 0}>
          <CheckList options={store.verificationStatuses} values={filters.verification} onChange={(v) => set('verification', v)} counts={counts.verification} />
        </Section>
        <Section id="wvw" title="WvW balance status" active={filters.wvw.length > 0}>
          <CheckList options={store.wvwStatuses} values={filters.wvw} onChange={(v) => set('wvw', v)} counts={counts.wvw} />
        </Section>
        <Section id="exp" title="Expansion dependency" active={filters.expansion !== 'any'}>
          <Select
            ariaLabel="Expansion dependency"
            value={filters.expansion}
            onChange={(v) => set('expansion', v)}
            options={[
              { value: 'any', label: 'Any' },
              { value: 'core', label: 'Core only (no expansion flag)' },
              { value: 'flagged', label: 'Expansion-dependent only' },
            ]}
          />
        </Section>
        <Section id="mine" title="Favorites and shortlists" active={filters.favoritesOnly || filters.shortlistIds.length > 0}>
          <Checkbox checked={filters.favoritesOnly} onChange={(v) => set('favoritesOnly', v)} label="Favorites only" />
          <ChipSelect values={filters.shortlistIds} options={shortlists.map((s) => ({ value: s.id, label: s.name }))} onChange={(v) => set('shortlistIds', v)} placeholder="In shortlist…" />
        </Section>
        <Section id="appl" title="Applicability" active={filters.applicability.length > 0}>
          <CheckList options={[...APPLICABILITY, 'unset'] as const} values={filters.applicability} onChange={(v) => set('applicability', v)} label={(v) => (v === 'unset' ? 'Not classified' : APPLICABILITY_LABELS[v])} />
        </Section>
        <Section id="rev" title="Review status" active={filters.review.length > 0}>
          <CheckList options={REVIEW_STATUSES} values={filters.review} onChange={(v) => set('review', v)} />
        </Section>
        <Section id="maint" title="Maintenance" active={filters.maintenance.length > 0}>
          <CheckList options={Object.keys(MAINTENANCE_LABELS) as ResearchFilters['maintenance']} values={filters.maintenance} onChange={(v) => set('maintenance', v)} label={(v) => MAINTENANCE_LABELS[v]} />
        </Section>
      </div>
    </div>
  );
}
