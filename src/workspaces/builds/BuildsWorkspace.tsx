/** Player Preview (DS-M4, spec §13-14): saved player builds for any class. */
import { useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Copy, Plus, Trash2 } from 'lucide-react';
import type { PlayerBuild } from '@/domain/types';
import { newBuild } from '@/domain/factories';
import { buildIssues } from '@/domain/mastery';
import { duplicateEntity, removeEntity } from '@/db/repo';
import { saveBuild } from '@/db/classOps';
import { useAbilities, useBuilds, useClasses, usePassives, useScenarios, useWeapons } from '@/state/data';
import { useViewState } from '@/state/prefs';
import { Badge, Empty, rowKeys, Field, Select, TextInput, confirmAction } from '@/ui/components';
import { SplitLayout, SplitPane } from '@/ui/split';
import { attempt, toast } from '@/ui/toast';
import { useAutosave } from '../designer/useAutosave';
import { PlayerPreviewPanel } from './PreviewPanel';

export default function BuildsWorkspace() {
  const { id } = useParams();
  const nav = useNavigate();
  const builds = useBuilds();
  const classes = useClasses();
  const weapons = useWeapons();
  const [newClassId, setNewClassId] = useViewState<string>('builds.newClass', '');
  const liveClasses = classes.filter((c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name));
  const classId = liveClasses.some((c) => c.id === newClassId) ? newClassId : (liveClasses[0]?.id ?? '');
  const cMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const wMap = useMemo(() => new Map(weapons.map((w) => [w.id, w])), [weapons]);
  const list = builds.filter((b) => !b.archived).sort((a, b) => (cMap.get(a.classId)?.name ?? '').localeCompare(cMap.get(b.classId)?.name ?? '') || a.name.localeCompare(b.name));
  const current = builds.find((b) => b.id === id);
  const create = async () => {
    const cls = cMap.get(classId);
    if (!cls) return toast('Create a class first.', 'warn');
    const b = await attempt(() => saveBuild(newBuild(cls.id, { name: `${cls.name} build ${builds.filter((x) => x.classId === cls.id).length + 1}` }), cls, { label: 'Create build', coalesce: false }));
    if (b) nav(`/builds/${b.id}`);
  };
  return (
    <div className="workspace flush">
      <SplitLayout id="builds">
        <SplitPane id="list" defaultSize={22} minSize={14}>
          <div className="col" style={{ padding: 8, gap: 6, borderBottom: '1px solid var(--border)' }}>
            <h1 style={{ fontSize: '1.15em' }}>Player Preview</h1>
            {liveClasses.length ? (
              <div className="row nowrap">
                <Select ariaLabel="Class for new build" value={classId} onChange={setNewClassId} options={liveClasses.map((c) => ({ value: c.id, label: c.name }))} />
                <button className="small primary" onClick={() => void create()}>
                  <Plus size={12} /> New build
                </button>
              </div>
            ) : (
              <div className="small faint">
                Create a class in the <Link to="/classes">Class Builder</Link> first.
              </div>
            )}
          </div>
          <div className="vlist lib-list" style={{ flex: 1, overflow: 'auto' }} aria-label="Saved builds">
            {list.length === 0 && <Empty title="No builds yet">Pick a class and create a build, or use Save as build in the Mastery builder.</Empty>}
            {list.map((b) => {
              const errors = buildIssues(b, cMap.get(b.classId), wMap).filter((i) => i.severity === 'error').length;
              return (
                <div key={b.id} className={`vrow ${b.id === id ? 'sel' : ''}`} onClick={() => nav(`/builds/${b.id}`)} {...rowKeys(() => nav(`/builds/${b.id}`))} aria-current={b.id === id ? 'true' : undefined} data-build-id={b.id}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="ellipsis">{b.name}</div>
                    <div className="tiny faint ellipsis">
                      {cMap.get(b.classId)?.name ?? 'Missing class'} · {b.masteryPoints.join('/')}
                    </div>
                  </div>
                  {b.sample && <Badge tone="info" title="Sample content: removable demonstration data">sample</Badge>}
                  {errors > 0 && <Badge tone="danger" title="Build errors">{errors}</Badge>}
                </div>
              );
            })}
          </div>
        </SplitPane>
        <SplitPane id="preview" defaultSize={78} minSize={40} className="scroll-pane">
          {current ? <BuildEditor key={current.id} build={current} /> : <Empty title={id ? 'Build not found' : 'Select or create a build'}>Builds combine 4 class abilities, a 12-point mastery allocation, mastery actives, passive toggles and two weapon sets.</Empty>}
        </SplitPane>
      </SplitLayout>
    </div>
  );
}

function BuildEditor({ build }: { build: PlayerBuild }) {
  const nav = useNavigate();
  const classes = useClasses();
  const cls = classes.find((c) => c.id === build.classId);
  const abilities = useAbilities();
  const passives = usePassives();
  const weapons = useWeapons();
  const scenarios = useScenarios();
  const aMap = useMemo(() => new Map(abilities.map((a) => [a.id, a])), [abilities]);
  const pMap = useMemo(() => new Map(passives.map((p) => [p.id, p])), [passives]);
  const saver = useMemo(() => (next: PlayerBuild, opts: { label?: string; coalesce?: boolean }) => saveBuild(next, cls, opts), [cls]);
  const ed = useAutosave(build, saver);
  const b = ed.draft;
  const remove = async () => {
    if (!(await confirmAction(`Delete ${b.name}?`, 'Builds referenced by snapshots are archived instead. Undo with Ctrl+Z.', 'Delete', true))) return;
    const r = await attempt(() => removeEntity(build));
    if (r) {
      toast(r === 'archived' ? `${b.name} archived` : `${b.name} deleted`, 'ok');
      nav('/builds');
    }
  };
  return (
    <div style={{ padding: '10px 14px' }} aria-label="Build editor">
      <div className="row" style={{ marginBottom: 8 }}>
        <TextInput className="name-input" ariaLabel="Build name" value={b.name} disabled={ed.locked} onChange={(v) => ed.update((x) => ({ ...x, name: v }), { label: 'Rename build' })} />
        <Field label="Class">
          <Select
            ariaLabel="Build class"
            value={b.classId}
            disabled={ed.locked}
            onChange={(v) => ed.update((x) => ({ ...x, classId: v, selectedBaseAbilityIds: [], equippedMasteryActiveIds: [], weaponSetIds: [null, null] }), { label: 'Change build class', coalesce: false })}
            options={[...(cls ? [] : [{ value: b.classId, label: 'Missing class' }]), ...classes.filter((c) => !c.archived || c.id === b.classId).map((c) => ({ value: c.id, label: c.name }))]}
          />
        </Field>
        <Field label="Scenario (for the Balance Lab)">
          <Select ariaLabel="Build scenario" value={b.scenarioId ?? ''} disabled={ed.locked} onChange={(v) => ed.update((x) => ({ ...x, scenarioId: v || null }), { coalesce: false })} options={[{ value: '', label: 'Not set' }, ...scenarios.map((s) => ({ value: s.id, label: s.name }))]} />
        </Field>
        <div className="spacer" />
        {cls && <Link className="small" to={`/classes/${cls.id}`}>Open class</Link>}
        <Link className="small" to={`/balance?build=${build.id}`}>Open in Balance Lab</Link>
        <button
          className="small"
          onClick={() =>
            void attempt(() => duplicateEntity(build)).then((x) => x && nav(`/builds/${x.id}`))
          }
        >
          <Copy size={12} /> Duplicate
        </button>
        <button className="small danger" onClick={() => void remove()}>
          <Trash2 size={12} /> Delete
        </button>
      </div>
      {cls ? (
        <PlayerPreviewPanel build={b} cls={cls} abilities={aMap} passives={pMap} weapons={weapons} disabled={ed.locked} onChange={(next, label) => ed.update(() => next, { label, coalesce: false })} />
      ) : (
        <Empty title="Class missing">This build references a class that no longer exists. Choose another class above.</Empty>
      )}
    </div>
  );
}
