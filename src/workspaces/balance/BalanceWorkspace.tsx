/** Balance Lab (DS-09): analytical estimates for a class, build, weapon set or hand-picked abilities. */
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Minus, Plus } from 'lucide-react';
import type { Id } from '@/domain/types';
import { analyzeLoadout } from '@/domain/lab';
import { dimensionProfiles } from '@/domain/dimensions';
import { resolveSubject, type BuildOverrides, type Subject } from '@/domain/loadout';
import { canIncrease, normalizeAllocation } from '@/domain/mastery';
import { MASTERY_MAX_RANK, MASTERY_POINTS } from '@/domain/types';
import { partitionWarnings, warningKey, type DesignWarning } from '@/domain/validation';
import { useAbilities, useAcks, useBuilds, useClasses, usePassives, useRules, useScenarios, useTargets, useWeapons } from '@/state/data';
import { useViewState } from '@/state/prefs';
import { Badge, ChipSelect, Checkbox, Empty, Field, Select, Tabs } from '@/ui/components';
import { SplitLayout, SplitPane } from '@/ui/split';
import { ScenarioSelect } from '../designer/balance';
import { AbilitiesTab } from './AbilitiesTab';
import { CompareTab } from './CompareTab';
import { DerivedTab } from './DerivedTab';
import { DimensionsTab } from './DimensionsTab';
import { PassivesTab } from './PassivesTab';
import { ScenarioSummary } from './ScenarioSummary';
import { SurvivabilityTab } from './SurvivabilityTab';
import { WarningsTab } from './WarningsTab';
import './balance.css';

type Kind = 'class' | 'build' | 'weapon' | 'abilities';
interface Stored {
  kind: Kind;
  classId: Id;
  buildId: Id;
  weaponId: Id;
  abilityIds: Id[];
  passiveIds: Id[];
}
const INITIAL: Stored = { kind: 'class', classId: '', buildId: '', weaponId: '', abilityIds: [], passiveIds: [] };
type TabId = 'abilities' | 'compare' | 'passives' | 'derived' | 'survivability' | 'dimensions' | 'warnings';
const TAB_IDS: TabId[] = ['abilities', 'compare', 'passives', 'derived', 'survivability', 'dimensions', 'warnings'];

const KIND_OPTIONS: { value: Kind; label: string }[] = [
  { value: 'class', label: 'Class (potential)' },
  { value: 'build', label: 'Saved build' },
  { value: 'weapon', label: 'Weapon set' },
  { value: 'abilities', label: 'Hand-picked abilities' },
];

export default function BalanceWorkspace() {
  const rules = useRules();
  const scenarios = useScenarios();
  const targets = useTargets();
  const classes = useClasses();
  const builds = useBuilds();
  const weapons = useWeapons();
  const abilities = useAbilities();
  const passives = usePassives();
  const acks = useAcks();
  const [params, setParams] = useSearchParams();
  const [stored, setStored] = useViewState<Stored>('balance.subject', INITIAL);
  const [scenarioId, setScenarioId] = useViewState<string>('balance.scenario', 'scn_small_group');
  const [conditional, setConditional] = useViewState<boolean>('balance.conditional', true);
  const [tab, setTab] = useViewState<TabId>('balance.tab', 'abilities');
  const [selected, setSelected] = useViewState<string[]>('balance.compare', []);
  const [overrides, setOverrides] = useState<BuildOverrides>({});

  // Deep links win on load: ?class=, ?build=, ?weapon=
  useEffect(() => {
    const c = params.get('class');
    const b = params.get('build');
    const w = params.get('weapon');
    const t = params.get('tab');
    if (t && (TAB_IDS as string[]).includes(t)) setTab(t as TabId);
    if (c) setStored((s) => ({ ...s, kind: 'class', classId: c }));
    else if (b) setStored((s) => ({ ...s, kind: 'build', buildId: b }));
    else if (w) setStored((s) => ({ ...s, kind: 'weapon', weaponId: w }));
    if (c || b || w || t) setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const s = { ...INITIAL, ...stored };
  const patch = (p: Partial<Stored>) => setStored({ ...s, ...p });
  const liveClasses = useMemo(() => classes.filter((c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name)), [classes]);
  const liveBuilds = useMemo(() => builds.filter((b) => !b.archived).sort((a, b) => a.name.localeCompare(b.name)), [builds]);
  const liveWeapons = useMemo(() => weapons.filter((w) => !w.archived).sort((a, b) => a.name.localeCompare(b.name)), [weapons]);
  const liveAbilities = useMemo(() => abilities.filter((a) => !a.archived).sort((a, b) => a.name.localeCompare(b.name)), [abilities]);
  const livePassives = useMemo(() => passives.filter((p) => !p.archived).sort((a, b) => a.name.localeCompare(b.name)), [passives]);

  // Temporary overrides belong to one build only.
  useEffect(() => setOverrides({}), [s.buildId, s.kind]);

  const subject: Subject | null =
    s.kind === 'class' ? (s.classId ? { kind: 'class', classId: s.classId } : null)
    : s.kind === 'build' ? (s.buildId ? { kind: 'build', buildId: s.buildId, overrides: Object.keys(overrides).length ? overrides : undefined } : null)
    : s.kind === 'weapon' ? (s.weaponId ? { kind: 'weapon', weaponId: s.weaponId } : null)
    : { kind: 'abilities', abilityIds: s.abilityIds, passiveIds: s.passiveIds };

  const loadout = useMemo(() => (subject ? resolveSubject(subject, { classes, abilities, passives, weapons, builds }) : null), [JSON.stringify(subject), classes, abilities, passives, weapons, builds]); // eslint-disable-line react-hooks/exhaustive-deps
  const scenario = scenarios.find((x) => x.id === scenarioId) ?? scenarios[0];
  const report = useMemo(() => (loadout && rules && scenario ? analyzeLoadout(loadout, rules, scenario, targets, { includeConditional: conditional }) : null), [loadout, rules, scenario, targets, conditional]);
  const profiles = useMemo(() => (report ? dimensionProfiles(report) : []), [report]);
  const ackMap = useMemo(() => new Map(acks.map((a) => [a.id, a])), [acks]);
  const parts = useMemo(() => (report ? partitionWarnings(report.warnings, ackMap) : { open: [] as DesignWarning[], acknowledged: [] }), [report, ackMap]);
  const openKeys = useMemo(() => new Set(parts.open.map(warningKey)), [parts]);

  const names = useMemo(() => {
    const m = new Map<string, string>([...abilities, ...passives, ...classes, ...weapons, ...builds].map((x) => [x.id, x.name]));
    return (id: Id) => m.get(id) ?? '(missing)';
  }, [abilities, passives, classes, weapons, builds]);

  const compareEntries = report ? selected.map((id) => report.abilities.find((a) => a.entry.ability.id === id)).filter((x): x is NonNullable<typeof x> => !!x) : [];
  const abilityOptions = liveAbilities.map((a) => ({ value: a.id, label: a.name }));
  const passiveOptions = livePassives.map((p) => ({ value: p.id, label: p.name }));

  if (!rules || !scenario) return <div className="workspace"><div className="small faint">Loading rules and scenarios…</div></div>;

  const build = s.kind === 'build' ? builds.find((b) => b.id === s.buildId) : undefined;
  const basePoints = loadout?.build?.masteryPoints ?? build?.masteryPoints ?? [0, 0, 0];
  const setPoints = (i: number, d: 1 | -1) => {
    const next = [...basePoints];
    if (d === 1 && !canIncrease(next, i)) return;
    next[i] = Math.max(0, (next[i] ?? 0) + d);
    setOverrides((o) => ({ ...o, masteryPoints: normalizeAllocation(next) }));
  };

  const entityControl =
    s.kind === 'class' ? (
      <Select ariaLabel="Subject class" value={s.classId} onChange={(v) => patch({ classId: v })} options={[{ value: '', label: 'Select a class…' }, ...liveClasses.map((c) => ({ value: c.id, label: c.name }))]} />
    ) : s.kind === 'build' ? (
      <Select ariaLabel="Subject build" value={s.buildId} onChange={(v) => patch({ buildId: v })} options={[{ value: '', label: 'Select a build…' }, ...liveBuilds.map((b) => ({ value: b.id, label: `${b.name} (${names(b.classId)})` }))]} />
    ) : s.kind === 'weapon' ? (
      <Select ariaLabel="Subject weapon set" value={s.weaponId} onChange={(v) => patch({ weaponId: v })} options={[{ value: '', label: 'Select a weapon set…' }, ...liveWeapons.map((w) => ({ value: w.id, label: w.name }))]} />
    ) : (
      <div className="col" style={{ gap: 6 }}>
        <Field label="Abilities">
          <ChipSelect values={s.abilityIds} options={abilityOptions} onChange={(v) => patch({ abilityIds: v })} placeholder="Add ability…" />
        </Field>
        <Field label="Passives to enable">
          <ChipSelect values={s.passiveIds} options={passiveOptions} onChange={(v) => patch({ passiveIds: v })} placeholder="Add passive…" />
        </Field>
      </div>
    );

  const hasOverrides = Object.keys(overrides).length > 0;
  const emptyHint =
    s.kind === 'class' && !liveClasses.length ? (
      <Empty title="No classes yet">Create a class in the <Link to="/classes">Class Builder</Link> to analyse its potential.</Empty>
    ) : s.kind === 'build' && !liveBuilds.length ? (
      <Empty title="No saved builds yet">Create one in <Link to="/builds">Player Preview</Link> or save a build from the Mastery builder.</Empty>
    ) : s.kind === 'weapon' && !liveWeapons.length ? (
      <Empty title="No weapon sets yet">Create one in <Link to="/weapons">Weapon Sets</Link>.</Empty>
    ) : (
      <Empty title="Choose what to analyse">Pick a {s.kind === 'abilities' ? 'set of abilities' : 'subject'} in the Subject pane. {s.kind === 'abilities' && !liveAbilities.length && <>Design abilities in <Link to="/abilities">Abilities</Link> first.</>}</Empty>
    );

  return (
    <div className="workspace flush">
      <SplitLayout id="balance">
        <SplitPane id="subject" defaultSize={24} minSize={16}>
          <div className="bal-left" aria-label="Subject">
            <h1>Balance Lab</h1>
            <div className="tiny faint">Analytical estimates under stated assumptions: not a combat simulation.</div>
            <Field label="Subject kind">
              <Select ariaLabel="Subject kind" value={s.kind} onChange={(v) => patch({ kind: v })} options={KIND_OPTIONS} />
            </Field>
            {entityControl}
            {loadout && (
              <div className="bal-box small" aria-label="Loadout scope">
                <div><strong>{loadout.label}</strong></div>
                <div className="muted">{loadout.scope}</div>
                {loadout.problems.map((p) => (
                  <div key={p} className="warn-item error small" style={{ marginTop: 3 }}>{p}</div>
                ))}
              </div>
            )}
            <Field label="Scenario">
              <ScenarioSelect scenarios={scenarios} value={scenario.id} onChange={setScenarioId} />
            </Field>
            <ScenarioSummary scenario={scenario} />
            <div className="row small">
              <Link to="/rules?tab=scenarios">Edit scenarios</Link>
              {rules.provisional && (
                <Link to="/rules" title="Combat rule values are provisional placeholders, not approved balance values.">
                  <Badge tone="warn">provisional rules</Badge>
                </Link>
              )}
            </div>
            <Checkbox checked={conditional} onChange={setConditional} label="Apply conditional modifiers" />
            {s.kind === 'build' && build && loadout?.cls && (
              <div className="bal-box col" style={{ gap: 6 }} aria-label="Temporary overrides">
                <div className="small" style={{ fontWeight: 600 }}>Temporary overrides (not saved)</div>
                <div className="tiny faint">Experiments only. The saved build is never changed.</div>
                {loadout.cls.masteryPaths.map((p, i) => (
                  <div key={i} className="bal-pts small">
                    <span style={{ flex: 1 }} className="ellipsis">{p.name || `Path ${i + 1}`}</span>
                    <button className="small icon" aria-label={`Remove point from path ${i + 1}`} disabled={(basePoints[i] ?? 0) <= 0} onClick={() => setPoints(i, -1)}><Minus size={12} /></button>
                    <span className="rank" aria-label={`Path ${i + 1} points`}>{basePoints[i] ?? 0}/{MASTERY_MAX_RANK}</span>
                    <button className="small icon" aria-label={`Add point to path ${i + 1}`} disabled={!canIncrease(basePoints, i)} onClick={() => setPoints(i, 1)}><Plus size={12} /></button>
                  </div>
                ))}
                <div className="tiny faint">{basePoints.reduce((a, b) => a + b, 0)}/{MASTERY_POINTS} points allocated</div>
                <Field label="Active weapon set">
                  <Select
                    ariaLabel="Active weapon set override"
                    value={String(overrides.activeWeaponIndex ?? build.activeWeaponIndex) as '0' | '1'}
                    onChange={(v) => setOverrides((o) => ({ ...o, activeWeaponIndex: v === '1' ? 1 : 0 }))}
                    options={[{ value: '0', label: 'Weapon set 1' }, { value: '1', label: 'Weapon set 2' }]}
                  />
                </Field>
                <div className="col" style={{ gap: 2 }} aria-label="Passive toggles">
                  {loadout.passives.length === 0 && <div className="tiny faint">No passives unlocked at this allocation.</div>}
                  {loadout.passives.map((lp) => (
                    <Checkbox
                      key={lp.passive.id}
                      checked={lp.enabled}
                      label={<span className="small">{lp.passive.name} <span className="faint">(path {(lp.pathIndex ?? 0) + 1}, rank {lp.rank})</span></span>}
                      onChange={(v) => setOverrides((o) => ({ ...o, passiveToggles: { ...o.passiveToggles, [lp.passive.id]: v } }))}
                    />
                  ))}
                </div>
                <button className="small" disabled={!hasOverrides} onClick={() => setOverrides({})}>Reset overrides</button>
              </div>
            )}
          </div>
        </SplitPane>
        <SplitPane id="main" defaultSize={76} minSize={40}>
          <div className="bal-main">
            <Tabs<TabId>
              value={tab}
              onChange={setTab}
              tabs={[
                { id: 'abilities', label: 'Abilities' },
                { id: 'compare', label: `Side-by-side${compareEntries.length ? ` (${compareEntries.length})` : ''}` },
                { id: 'passives', label: 'Passives' },
                { id: 'derived', label: 'Derived attributes' },
                { id: 'survivability', label: 'Survivability & weapons' },
                { id: 'dimensions', label: 'Dimensions' },
                { id: 'warnings', label: `Warnings (${parts.open.length})` },
              ]}
            />
            <div className="bal-body" aria-label="Balance results">
              {!report || !loadout ? (
                emptyHint
              ) : tab === 'abilities' ? (
                <AbilitiesTab abilities={report.abilities} followUps={report.followUps} names={names} openKeys={openKeys} selected={selected} setSelected={setSelected} onCompare={() => setTab('compare')} />
              ) : tab === 'compare' ? (
                <CompareTab abilities={compareEntries} scenario={scenario} openKeys={openKeys} />
              ) : tab === 'passives' ? (
                <PassivesTab passives={report.passives} names={names} openKeys={openKeys} />
              ) : tab === 'derived' ? (
                <DerivedTab report={report} loadoutLabel={loadout.label} activeWeaponName={loadout.activeWeapon?.name ?? null} subjectKind={loadout.subject.kind} />
              ) : tab === 'survivability' ? (
                <SurvivabilityTab report={report} onOpenDerived={() => setTab('derived')} classStats={loadout.classStats} className={loadout.cls?.name ?? null} />
              ) : tab === 'dimensions' ? (
                <DimensionsTab profiles={profiles} />
              ) : (
                <WarningsTab open={parts.open} acknowledged={parts.acknowledged} nameOf={(w) => names(w.entityId)} />
              )}
            </div>
          </div>
        </SplitPane>
      </SplitLayout>
    </div>
  );
}
