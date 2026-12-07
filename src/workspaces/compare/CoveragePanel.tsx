/** Coverage tab (DS-10 §17.1): which mechanics are available across classes, derived from assignments. */
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Download } from 'lucide-react';
import { resolveSubject } from '@/domain/loadout';
import { coverageCsv, coverageMatrix, type CoverageColumn, type CoverageHit, type CoverageSource } from '@/domain/coverage';
import { useAbilities, useBuilds, useClasses, usePassives, useWeapons } from '@/state/data';
import { useViewState } from '@/state/prefs';
import { Checkbox, ChipSelect, Empty, Panel, SearchBox, Select } from '@/ui/components';

const SRC: { id: CoverageSource; label: string; initial: string }[] = [
  { id: 'base', label: 'Base', initial: 'B' },
  { id: 'mastery', label: 'Mastery', initial: 'M' },
  { id: 'weapon', label: 'Weapon', initial: 'W' },
];
const initialOf = (s: string) => (s === 'base' ? 'B' : s === 'mastery' ? 'M' : s === 'weapon' ? 'W' : 'S');
const sourceInitials = (hits: CoverageHit[]) => [...new Set(hits.map((h) => initialOf(h.source)))].sort().join('');

export default function CoveragePanel() {
  const classes = useClasses();
  const abilities = useAbilities();
  const passives = usePassives();
  const weapons = useWeapons();
  const builds = useBuilds();
  const [classIds, setClassIds] = useViewState<string[] | null>('coverage.classes', null);
  const [mode, setMode] = useViewState<'class' | 'build'>('coverage.mode', 'class');
  const [sources, setSources] = useViewState<CoverageSource[]>('coverage.sources', ['base', 'mastery', 'weapon']);
  const [includeTags, setIncludeTags] = useViewState<boolean>('coverage.tags', true);
  const [showUncovered, setShowUncovered] = useViewState<boolean>('coverage.uncovered', true);
  const [group, setGroup] = useViewState<string>('coverage.group', '');
  const [text, setText] = useViewState<string>('coverage.text', '');
  const [buildPick, setBuildPick] = useViewState<Record<string, string>>('coverage.builds', {});
  const [selected, setSelected] = useViewState<{ row: string; col: string } | null>('coverage.cell', null);

  const live = useMemo(() => classes.filter((c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name)), [classes]);
  const chosen = useMemo(() => {
    const ids = classIds ?? live.map((c) => c.id);
    return live.filter((c) => ids.includes(c.id));
  }, [classIds, live]);
  const data = useMemo(() => ({ classes, abilities, passives, weapons, builds }), [classes, abilities, passives, weapons, builds]);

  const buildsOf = (classId: string) => builds.filter((b) => b.classId === classId && !b.archived).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const entries = useMemo(
    () =>
      chosen.map((c) => {
        if (mode === 'class') return { cls: c, build: null, lo: resolveSubject({ kind: 'class', classId: c.id }, data) };
        const opts = builds.filter((b) => b.classId === c.id && !b.archived).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        const pick = buildPick[c.id];
        const build = opts.find((b) => b.id === pick) ?? opts[0] ?? null;
        return { cls: c, build, lo: build ? resolveSubject({ kind: 'build', buildId: build.id }, data) : null };
      }),
    [chosen, mode, data, builds, buildPick],
  );
  const cols: CoverageColumn[] = entries.filter((e) => e.lo).map((e) => ({ id: e.cls.id, label: e.build ? `${e.cls.name} (${e.build.name})` : e.cls.name, loadout: e.lo! }));
  const effSources: CoverageSource[] = mode === 'build' ? ['base', 'mastery', 'weapon'] : sources;
  const allRows = useMemo(() => coverageMatrix(cols, { sources: effSources, includeTags, showUncovered }), [cols, effSources, includeTags, showUncovered]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = [...new Set(allRows.map((r) => r.group))];
  const q = text.trim().toLowerCase();
  const rows = allRows.filter((r) => (!group || r.group === group) && (!q || r.label.toLowerCase().includes(q)));

  const exportCsv = () => {
    const blob = new Blob([coverageCsv(cols, rows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'coverage-matrix.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (!live.length) return <Empty title="No classes yet">Create a class in the <Link to="/classes">Class Builder</Link> to see coverage.</Empty>;

  const selRow = selected ? allRows.find((r) => r.key === selected.row) : undefined;
  const selHits = selRow && selected ? (selRow.cells[selected.col] ?? []) : [];
  const selCol = selected ? cols.find((c) => c.id === selected.col) : undefined;
  const ncols = entries.length;

  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="small cmp-banner" role="note">Derived from current assignments; not a statement of final class design. Counts are the abilities and passives that carry each effect type or mechanic tag.</div>
      <div className="row" style={{ gap: 10, alignItems: 'center' }}>
        <span className="small">Classes</span>
        <ChipSelect values={chosen.map((c) => c.id)} options={live.map((c) => ({ value: c.id, label: c.name }))} onChange={setClassIds} placeholder="Add class…" />
        <button className="small" onClick={() => setClassIds(null)}>All classes</button>
      </div>
      <div className="row" style={{ gap: 10, alignItems: 'center' }}>
        <Select ariaLabel="Coverage mode" value={mode} onChange={setMode} options={[{ value: 'class', label: 'Class content' }, { value: 'build', label: 'Equipped build' }]} />
        {SRC.map((s) => (
          <Checkbox key={s.id} label={s.label} disabled={mode === 'build'} checked={effSources.includes(s.id)} onChange={(v) => setSources(v ? [...sources, s.id] : sources.filter((x) => x !== s.id))} />
        ))}
        <Checkbox label="Include mechanic tags" checked={includeTags} onChange={setIncludeTags} />
        <Checkbox label="Show uncovered mechanics" checked={showUncovered} onChange={setShowUncovered} />
        <Select ariaLabel="Group filter" value={groups.includes(group) ? group : ''} onChange={setGroup} options={[{ value: '', label: 'All groups' }, ...groups.map((g) => ({ value: g, label: g }))]} />
        <SearchBox ariaLabel="Filter mechanics" placeholder="Filter mechanics…" value={text} onChange={setText} />
        <div className="spacer" />
        <button className="small" onClick={exportCsv} disabled={!cols.length}><Download size={12} /> Export CSV</button>
      </div>
      {mode === 'build' && (
        <div className="row small" style={{ gap: 10 }}>
          {entries.map((e) => {
            const opts = buildsOf(e.cls.id);
            return opts.length ? (
              <span key={e.cls.id} className="row nowrap" style={{ gap: 4 }}>
                {e.cls.name}
                <Select ariaLabel={`Build for ${e.cls.name}`} value={e.build?.id ?? ''} onChange={(v) => setBuildPick({ ...buildPick, [e.cls.id]: v })} options={opts.map((b) => ({ value: b.id, label: b.name }))} />
              </span>
            ) : (
              <span key={e.cls.id} className="faint">{e.cls.name}: no build</span>
            );
          })}
        </div>
      )}
      {!cols.length ? (
        <Empty title="Nothing to show">{chosen.length ? 'None of the selected classes has a saved build.' : 'Select at least one class.'}</Empty>
      ) : (
        <div className="cov-wrap">
          <table className="dt compact cov-table" aria-label="Coverage matrix">
            <thead>
              <tr>
                <th scope="col">Mechanic</th>
                {entries.map((e) => (
                  <th key={e.cls.id} scope="col" className="num">{e.cls.name}{mode === 'build' ? (e.build ? ` (${e.build.name})` : ' (no build)') : ''}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={ncols + 1} className="faint">No mechanics match the filters.</td></tr>}
              {rows.map((r, i) => (
                <FragmentRows key={r.key} showGroup={i === 0 || rows[i - 1]!.group !== r.group} group={r.group} span={ncols + 1}>
                  <tr data-row={r.key}>
                    <td>
                      {r.label} <span className="tiny faint">covered by {r.covered} of {cols.length}</span>
                    </td>
                    {entries.map((e) => {
                      const hits = r.cells[e.cls.id] ?? [];
                      if (!e.lo) return <td key={e.cls.id} className="cov-none num">no build</td>;
                      if (!hits.length) return <td key={e.cls.id} className="cov-none num">-</td>;
                      const names = hits.map((h) => `${h.entityName} (${h.entityKind}, ${h.source})`).join('\n');
                      const on = selected?.row === r.key && selected.col === e.cls.id;
                      return (
                        <td key={e.cls.id} className="num">
                          <button className={`small cov-cell ${on ? 'sel' : ''}`} title={names} aria-label={`${r.label} in ${e.cls.name}: ${hits.length}`} onClick={() => setSelected({ row: r.key, col: e.cls.id })}>
                            {hits.length} <span className="tiny">{sourceInitials(hits)}</span>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                </FragmentRows>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {selRow && selCol && (
        <Panel title={`${selRow.label} in ${selCol.label}`} actions={<button className="small" onClick={() => setSelected(null)}>Close</button>}>
          <ul aria-label="Coverage contributors" style={{ margin: 0, paddingLeft: 16 }}>
            {selHits.map((h) => (
              <li key={`${h.entityId}${h.source}`}>
                <Link to={h.entityKind === 'passive' ? `/passives/${h.entityId}` : `/abilities/${h.entityId}`}>{h.entityName}</Link> <span className="faint small">{h.entityKind}, {h.source}</span>
              </li>
            ))}
            {!selHits.length && <li className="faint">No contributors (filters changed).</li>}
          </ul>
        </Panel>
      )}
    </div>
  );
}

function FragmentRows({ showGroup, group, span, children }: { showGroup: boolean; group: string; span: number; children: React.ReactNode }) {
  return (
    <>
      {showGroup && <tr className="cov-group"><th colSpan={span} scope="colgroup">{group}</th></tr>}
      {children}
    </>
  );
}
