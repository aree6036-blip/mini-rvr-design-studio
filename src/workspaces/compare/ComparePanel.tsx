/** Compare tab (DS-10 §17): side-by-side loadouts under consistent assumptions, one section per dimension. */
import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Plus, X } from 'lucide-react';
import { normalizeAllocation, canIncrease } from '@/domain/mastery';
import { resolveSubject, type BuildOverrides, type Loadout } from '@/domain/loadout';
import { analyzeLoadout, type LabReport } from '@/domain/lab';
import { dimensionProfiles, type DimensionProfile } from '@/domain/dimensions';
import { partitionWarnings } from '@/domain/validation';
import type { Metric } from '@/domain/balance';
import type { ClassDesign, Id } from '@/domain/types';
import { fmtNum } from '@/domain/quantity';
import { ClassIcon, MasteryIcon } from '@/ui/EntityIconTile';
import { useAbilities, useAcks, useBuilds, useClasses, usePassives, useRules, useScenarios, useSnapshots, useTargets, useWeapons } from '@/state/data';
import { useViewState } from '@/state/prefs';
import { Badge, Checkbox, Empty, Select } from '@/ui/components';
import { fmtMetric, ScenarioSelect } from '../designer/balance';
import { AllClassesButton, ThisBuildSetup } from './QuickSetup';
import { KIND_LABELS, MAX_COLUMNS, MIN_COLUMNS, deltaOf, newColumnId, scopeFamily, subjectOf, hasOverrides, type ColumnKind, type CompareColumn } from './columns';

interface Result {
  col: CompareColumn;
  lo: Loadout | null;
  report: LabReport | null;
  profiles: DimensionProfile[];
  scenarioName: string;
}

const metricTitle = (m: Metric) => [...m.assumptions, m.note].filter(Boolean).join('\n');

export default function ComparePanel() {
  const classes = useClasses();
  const abilities = useAbilities();
  const passives = usePassives();
  const weapons = useWeapons();
  const builds = useBuilds();
  const snapshots = useSnapshots();
  const rules = useRules();
  const scenarios = useScenarios();
  const targets = useTargets();
  const acks = useAcks();
  const [columns, setColumns] = useViewState<CompareColumn[]>('compare.columns', []);
  const [same, setSame] = useViewState<boolean>('compare.sameScenario', true);
  const [globalScenario, setGlobalScenario] = useViewState<string>('compare.scenario', 'scn_small_group');

  const liveClasses = useMemo(() => classes.filter((c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name)), [classes]);
  const clsName = useMemo(() => new Map(classes.map((c) => [c.id, c.name])), [classes]);
  const liveBuilds = useMemo(() => builds.filter((b) => !b.archived).sort((a, b) => (clsName.get(a.classId) ?? '').localeCompare(clsName.get(b.classId) ?? '') || a.name.localeCompare(b.name)), [builds, clsName]);
  const liveWeapons = useMemo(() => weapons.filter((w) => !w.archived).sort((a, b) => a.name.localeCompare(b.name)), [weapons]);
  const globalSc = scenarios.find((s) => s.id === globalScenario) ?? scenarios[0];

  // Start with two columns so the workspace is immediately useful.
  useEffect(() => {
    if (columns.length >= MIN_COLUMNS || !liveClasses.length) return;
    const pad: CompareColumn[] = [];
    for (let i = columns.length; i < MIN_COLUMNS; i++) pad.push({ id: newColumnId(), kind: 'class', entityId: liveClasses[i % liveClasses.length]!.id });
    setColumns([...columns, ...pad]);
  }, [columns, liveClasses, setColumns]);

  const ackMap = useMemo(() => new Map(acks.map((a) => [a.id, a])), [acks]);
  const data = useMemo(() => ({ classes, abilities, passives, weapons, builds, snapshots }), [classes, abilities, passives, weapons, builds, snapshots]);

  const results: Result[] = useMemo(() => {
    return columns.map((col) => {
      const sc = (same ? undefined : scenarios.find((s) => s.id === col.scenarioId)) ?? globalSc;
      const lo = resolveSubject(subjectOf(col), data);
      if (!lo || !rules || !sc) return { col, lo, report: null, profiles: [], scenarioName: sc?.name ?? '(none)' };
      const report = analyzeLoadout(lo, rules, sc, targets);
      return { col, lo, report, profiles: dimensionProfiles(report), scenarioName: sc.name };
    });
  }, [columns, same, scenarios, globalSc, data, rules, targets]);

  const update = (id: string, patch: Partial<CompareColumn>) => setColumns((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const setOverrides = (id: string, o: BuildOverrides | undefined) => update(id, { overrides: o && hasOverrides(o) ? o : undefined });
  const duplicate = (c: CompareColumn) =>
    setColumns((cs) => (cs.length >= MAX_COLUMNS ? cs : cs.flatMap((x) => (x.id === c.id ? [x, { ...c, id: newColumnId(), overrides: c.overrides ? JSON.parse(JSON.stringify(c.overrides)) : undefined }] : [x]))));
  const entityOptions = (kind: ColumnKind) => {
    switch (kind) {
      case 'class':
        return liveClasses.map((c) => ({ value: c.id, label: c.name }));
      case 'build':
        return liveBuilds.map((b) => ({ value: b.id, label: `${clsName.get(b.classId) ?? '?'}: ${b.name}` }));
      case 'snapshot':
        return snapshots.filter((s) => !s.archived).map((s) => ({ value: s.id, label: `${clsName.get(s.classId) ?? s.content?.class?.name ?? '?'} · ${s.name}` }));
      case 'weapon':
        return liveWeapons.map((w) => ({ value: w.id, label: w.name }));
    }
  };
  const changeKind = (c: CompareColumn, kind: ColumnKind) => update(c.id, { kind, entityId: entityOptions(kind)[0]?.value ?? '', overrides: undefined });
  const addColumn = () => {
    const last = columns[columns.length - 1];
    setColumns([...columns, { id: newColumnId(), kind: last?.kind ?? 'class', entityId: entityOptions(last?.kind ?? 'class')[0]?.value ?? '' }]);
  };

  /** Class behind a column (live class, the build's class, or the snapshot's frozen class) for the header icons. */
  const classOfColumn = (c: CompareColumn): ClassDesign | undefined =>
    c.kind === 'class' ? classes.find((x) => x.id === c.entityId)
    : c.kind === 'build' ? classes.find((x) => x.id === builds.find((b) => b.id === c.entityId)?.classId)
    : c.kind === 'snapshot' ? snapshots.find((x) => x.id === c.entityId)?.content?.class
    : undefined;

  if (!liveClasses.length && !liveWeapons.length) return <Empty title="Nothing to compare yet">Create a class in the <Link to="/classes">Class Builder</Link> first.</Empty>;

  const dims = results.find((r) => r.profiles.length)?.profiles.map((p) => p.dimension) ?? [];
  const scenarioDiffers = new Set(results.map((r) => r.scenarioName)).size > 1;
  const families = new Set(columns.map((c) => scopeFamily(c.kind)));
  const first = results[0];

  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="row" style={{ gap: 10 }}>
        <Checkbox checked={same} onChange={setSame} label="Same scenario for all columns" />
        {same && <ScenarioSelect scenarios={scenarios} value={globalSc?.id ?? ''} onChange={setGlobalScenario} />}
        <div className="spacer" />
        <button className="small" onClick={addColumn} disabled={columns.length >= MAX_COLUMNS}>
          <Plus size={12} /> Add column
        </button>
        <AllClassesButton classes={liveClasses} onSet={(cols) => setColumns(cols)} />
        <ThisBuildSetup builds={liveBuilds} clsName={clsName} scenarios={scenarios} onSet={(cols) => { setColumns(cols); setSame(false); }} />
      </div>

      <div className="cmp-banner small col" style={{ gap: 2 }} aria-label="Assumptions" role="note">
        <strong>Assumptions</strong>
        <div>
          {results.map((r, i) => (
            <span key={r.col.id} style={{ marginRight: 12 }}>
              Column {i + 1} ({r.lo?.label ?? 'not found'}): scenario "{r.scenarioName}"
            </span>
          ))}
        </div>
        {scenarioDiffers && <div className="warn-item warning">Columns use different scenarios: differences may come from the scenario rather than the design.</div>}
        {families.size > 1 && <div className="warn-item warning">Columns mix class potential, builds and/or weapon sets: they have different scopes (a class column contains every ability and passive of the class; a build only what is equipped and unlocked).</div>}
        <div className="faint">Values are design estimates under the stated scenario, not combat simulation. There is no overall score: each dimension is shown on its own.</div>
      </div>

      <div style={{ overflow: 'auto' }}>
        <table className="dt cmp-table" aria-label="Comparison">
          <thead>
            <tr>
              <th scope="col">Column</th>
              {results.map((r, i) => {
                const c = r.col;
                const opts = entityOptions(c.kind);
                const build = c.kind === 'build' ? builds.find((b) => b.id === c.entityId) : undefined;
                const hc = classOfColumn(c);
                return (
                  <th key={c.id} scope="col" aria-label={`Column ${i + 1}`}>
                    <div className="cmp-head">
                      {hc && (
                        <div className="row nowrap" style={{ gap: 4 }} data-testid={`cmp-icons-${i}`}>
                          <ClassIcon cls={hc} size={24} />
                          {hc.masteryPaths.map((p, pi) => (
                            <MasteryIcon key={p.id} cls={hc} pathIndex={pi} size={20} />
                          ))}
                        </div>
                      )}
                      <div className="row nowrap">
                        <Select ariaLabel={`Column ${i + 1} kind`} value={c.kind} onChange={(k) => changeKind(c, k)} options={(Object.keys(KIND_LABELS) as ColumnKind[]).map((k) => ({ value: k, label: KIND_LABELS[k] }))} />
                        <button className="small" aria-label={`Duplicate column ${i + 1}`} title="Duplicate column (copies temporary overrides)" disabled={columns.length >= MAX_COLUMNS} onClick={() => duplicate(c)}>
                          <Copy size={12} />
                        </button>
                        <button className="small" aria-label={`Remove column ${i + 1}`} title="Remove column" disabled={columns.length <= MIN_COLUMNS} onClick={() => setColumns((cs) => cs.filter((x) => x.id !== c.id))}>
                          <X size={12} />
                        </button>
                      </div>
                      {opts.length ? (
                        <Select ariaLabel={`Column ${i + 1} ${KIND_LABELS[c.kind]}`} value={opts.some((o) => o.value === c.entityId) ? c.entityId : ''} onChange={(v) => update(c.id, { entityId: v, overrides: undefined })} options={[...(opts.some((o) => o.value === c.entityId) ? [] : [{ value: '', label: 'Select…' }]), ...opts]} />
                      ) : (
                        <Select ariaLabel={`Column ${i + 1} ${KIND_LABELS[c.kind]}`} value="" onChange={() => undefined} options={[{ value: '', label: c.kind === 'snapshot' ? 'No snapshots yet' : `No ${KIND_LABELS[c.kind].toLowerCase()}s yet` }]} />
                      )}
                      {!same && <ScenarioSelect scenarios={scenarios} value={scenarios.some((s) => s.id === c.scenarioId) ? c.scenarioId! : (globalSc?.id ?? '')} onChange={(v) => update(c.id, { scenarioId: v })} />}
                      {c.kind === 'build' && build && r.lo?.build && <OverridesEditor idx={i} lo={r.lo} overrides={c.overrides} onChange={(o) => setOverrides(c.id, o)} />}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Loadout</td>
              {results.map((r) => (
                <td key={r.col.id}>
                  <strong>{r.lo?.label ?? 'Not found'}</strong>
                  <div className="tiny muted">{r.lo?.scope ?? 'Choose an entity for this column.'}</div>
                </td>
              ))}
            </tr>
            <tr>
              <td>Contents</td>
              {results.map((r) => {
                const lo = r.lo;
                if (!lo) return <td key={r.col.id} className="faint">-</td>;
                const n = (s: string) => lo.abilities.filter((a) => a.sources.includes(s as never)).length;
                return (
                  <td key={r.col.id} className="small">
                    <div>Abilities: {lo.abilities.length} (base {n('base')}, mastery {n('mastery')}, weapon {n('weapon')}{n('selected') ? `, selected ${n('selected')}` : ''})</div>
                    <div>Passives: {lo.passives.filter((p) => p.enabled).length} enabled of {lo.passives.length} unlocked</div>
                    <div>Weapon sets: {lo.weapons.length}</div>
                    {lo.problems.map((p) => (
                      <div key={p} className="warn-item warning tiny">{p}</div>
                    ))}
                  </td>
                );
              })}
            </tr>
            <tr>
              <td>Warnings</td>
              {results.map((r) => {
                if (!r.report) return <td key={r.col.id} className="faint">-</td>;
                const open = partitionWarnings(r.report.warnings, ackMap).open.length;
                const lo = r.lo!;
                const to = lo.subject.kind === 'build' ? `/balance?build=${lo.subject.buildId}` : lo.subject.kind === 'class' ? `/balance?class=${lo.subject.classId}` : null;
                return (
                  <td key={r.col.id} className="small">
                    {to ? <Link to={to}>{open} open warning{open === 1 ? '' : 's'}</Link> : <span>{open} open warning{open === 1 ? '' : 's'}</span>}
                  </td>
                );
              })}
            </tr>
          </tbody>
          {!rules && (
            <tbody><tr><td colSpan={columns.length + 1} className="faint">Loading rules…</td></tr></tbody>
          )}
          {results.some((r) => r.report) && (
            <tbody data-dimension="derived">
              <tr className="cmp-dim"><th colSpan={columns.length + 1}>Derived attributes (enabled passives, active weapon applied; conditional effects not applied)</th></tr>
              {[
                { key: 'armor', label: 'Armor rating', get: (d: LabReport['derived']) => d.attributes.find((a) => a.key === 'armor')?.modified ?? null, unit: '' },
                { key: 'mitigation_armor', label: 'Physical mitigation from armor', get: (d: LabReport['derived']) => d.survivability.find((x) => x.key === 'mitigation_armor')?.modified ?? null, unit: '%' },
                { key: 'incoming_crit_multiplier', label: 'Expected incoming crit damage multiplier', get: (d: LabReport['derived']) => d.survivability.find((x) => x.key === 'incoming_crit_multiplier')?.modified ?? null, unit: 'x' },
              ].map((row) => (
                <tr key={row.key} data-derived-row={row.key}>
                  <td>{row.label}</td>
                  {results.map((r) => {
                    const v = r.report ? row.get(r.report.derived) : null;
                    return <td key={r.col.id} className={`num ${v === null ? 'faint' : ''}`}>{r.report ? (v === null ? 'unknown' : `${row.unit === 'x' ? '×' : ''}${fmtNum(v, 2)}${row.unit === '%' ? '%' : ''}`) : '-'}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          )}
          {dims.map((d) => {
            const profs = results.map((r) => r.profiles.find((p) => p.dimension === d));
            const label = profs.find(Boolean)?.label ?? d;
            const empty = profs.every((p) => !p || (p.contributors.length === 0 && p.metrics.every((m) => m.key.endsWith('_contributors') || m.value === null)));
            if (empty)
              return (
                <tbody key={d} data-dimension={d}>
                  <tr className="cmp-dim"><th colSpan={columns.length + 1}>{label}: <span className="faint">No contributions in any column</span></th></tr>
                </tbody>
              );
            const keys: { key: string; label: string }[] = [];
            for (const p of profs) for (const m of p?.metrics ?? []) if (!keys.some((k) => k.key === m.key)) keys.push({ key: m.key, label: m.label });
            return (
              <tbody key={d} data-dimension={d}>
                <tr className="cmp-dim"><th colSpan={columns.length + 1}>{label}</th></tr>
                {keys.map((k) => {
                  const baseVal = profs[0]?.metrics.find((m) => m.key === k.key)?.value ?? null;
                  return (
                    <tr key={k.key}>
                      <td>{k.label}</td>
                      {profs.map((p, i) => {
                        const m = p?.metrics.find((x) => x.key === k.key);
                        if (!m) return <td key={i} className="faint">-</td>;
                        const diff = i === 0 ? null : deltaOf(m.value, baseVal);
                        return (
                          <td key={i} title={metricTitle(m)} className="num">
                            <span className={m.value === null ? 'faint' : ''}>{fmtMetric(m)}</span>
                            <span className="kind"><Badge tone={m.kind === 'expected' ? 'info' : undefined}>{m.kind}</Badge></span>
                            {diff !== null && <span className="delta" aria-label="difference to column 1">{diff > 0 ? '+' : '-'}{fmtMetric({ ...m, value: Math.abs(diff) })}</span>}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
                <tr>
                  <td className="small">Contributors</td>
                  {profs.map((p, i) => (
                    <td key={i} className="small">
                      {p && p.contributors.length ? (
                        <details>
                          <summary>Contributors ({p.contributors.length})</summary>
                          <ul style={{ margin: '2px 0', paddingLeft: 16 }}>
                            {uniqueContributors(p).map((c) => (
                              <li key={c.key}>
                                <Link to={c.kind === 'passive' ? `/passives/${c.id}` : `/abilities/${c.id}`}>{c.name}</Link> <span className="faint">{c.effects}</span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : (
                        <span className="faint">None</span>
                      )}
                    </td>
                  ))}
                </tr>
              </tbody>
            );
          })}
        </table>
      </div>
      {first && !first.report && columns.length > 0 && <div className="small faint">Choose an entity in each column to see values.</div>}
    </div>
  );
}

function uniqueContributors(p: DimensionProfile) {
  const m = new Map<string, { key: string; id: Id; name: string; kind: string; effects: string }>();
  for (const c of p.contributors) {
    const key = `${c.sourceKind}:${c.sourceId}`;
    const e = m.get(key);
    if (!e) m.set(key, { key, id: c.sourceId, name: c.sourceName, kind: c.sourceKind, effects: c.effectLabel });
    else if (!e.effects.split(', ').includes(c.effectLabel)) e.effects += `, ${c.effectLabel}`;
  }
  return [...m.values()];
}

function OverridesEditor({ idx, lo, overrides, onChange }: { idx: number; lo: Loadout; overrides: BuildOverrides | undefined; onChange: (o: BuildOverrides | undefined) => void }) {
  const build = lo.build!;
  const pts = build.masteryPoints;
  const setPts = (p: number[]) => onChange({ ...overrides, masteryPoints: normalizeAllocation(p) });
  const total = pts.reduce((a, b) => a + b, 0);
  return (
    <details className="cmp-overrides">
      <summary>Temporary overrides (not saved){hasOverrides(overrides) ? ' *' : ''}</summary>
      <div className="small">Mastery points ({total}/12)</div>
      {pts.map((v, i) => (
        <div className="cmp-alloc small" key={i}>
          <span>Path {i + 1}</span>
          <button className="small" aria-label={`Column ${idx + 1} remove point from path ${i + 1}`} disabled={v <= 0} onClick={() => setPts(pts.map((x, j) => (j === i ? x - 1 : x)))}>−</button>
          <span aria-label={`Column ${idx + 1} path ${i + 1} rank`}>{v}/10</span>
          <button className="small" aria-label={`Column ${idx + 1} add point to path ${i + 1}`} disabled={!canIncrease(pts, i)} onClick={() => setPts(pts.map((x, j) => (j === i ? x + 1 : x)))}>+</button>
        </div>
      ))}
      <div className="small">Passives</div>
      {lo.passives.length === 0 && <div className="tiny faint">No passives unlocked.</div>}
      {lo.passives.map((p) => (
        <label key={p.passive.id} className="row nowrap small" style={{ gap: 4 }}>
          <input type="checkbox" aria-label={`Column ${idx + 1} passive ${p.passive.name}`} checked={p.enabled} onChange={(e) => onChange({ ...overrides, passiveToggles: { ...overrides?.passiveToggles, [p.passive.id]: e.target.checked } })} />
          <span className="ellipsis">{p.passive.name}</span>
        </label>
      ))}
      <div className="row nowrap small" style={{ marginTop: 3 }}>
        <span>Active weapon</span>
        <Select ariaLabel={`Column ${idx + 1} active weapon`} value={String(build.activeWeaponIndex)} onChange={(v) => onChange({ ...overrides, activeWeaponIndex: v === '1' ? 1 : 0 })} options={[{ value: '0', label: 'Weapon 1' }, { value: '1', label: 'Weapon 2' }]} />
      </div>
      <button className="small" style={{ marginTop: 3 }} aria-label={`Column ${idx + 1} reset overrides`} disabled={!hasOverrides(overrides)} onClick={() => onChange(undefined)}>Reset overrides</button>
    </details>
  );
}
