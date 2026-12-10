/** Versions and Experiments (DS-11, spec §18): named snapshots, restore, diff, approval locking, experiments. */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, Camera, Columns3, FlaskConical, GitBranch, Lock, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react';
import type { ClassDesign, DesignStatus, Experiment, Id, Snapshot, SnapshotContent } from '@/domain/types';
import { DESIGN_STATUSES, DESIGN_STATUS_LABELS } from '@/domain/types';
import { collectSnapshotContent, type EntityChange } from '@/domain/snapshot';
import {
  archiveExperiment,
  compareExperiment,
  createExperiment,
  createNamedSnapshot,
  defaultSnapshotName,
  deleteSnapshot,
  describeStatusResult,
  isLockedStatus,
  restoreSnapshotAsDraft,
  saveExperiment,
  setClassStatus,
  setSnapshotArchived,
  unarchiveExperiment,
  updateExperiment,
  updateSnapshotMeta,
  verify,
  versionDiff,
  type ExperimentComparison,
  type RestoreResult,
} from '@/db/versionOps';
import { useClasses, useExperiments, useSnapshots, useWorkspaceData } from '@/state/data';
import { useViewState } from '@/state/prefs';
import { useShortcut } from '@/state/shortcuts';
import { Badge, Checkbox, Dialog, Empty, Field, Select, StatusBadge, Tabs, TextArea, TextInput, SearchBox, confirmAction } from '@/ui/components';
import { ClassIcon } from '@/ui/EntityIconTile';
import { attempt, toast } from '@/ui/toast';
import { newColumnId, type CompareColumn } from '../compare/columns';
import { DiffView } from './DiffView';

type Tab = 'versions' | 'experiments';
const shortHash = (h: string) => h.slice(0, 10);
const when = (iso: string) => new Date(iso).toLocaleString();

// ---------------------------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------------------------

function NameNoteDialog({ title, nameLabel, noteLabel, initialName, confirmLabel, onClose, onConfirm, withHypothesis }: {
  title: string;
  nameLabel: string;
  noteLabel: string;
  initialName: string;
  confirmLabel: string;
  withHypothesis?: boolean;
  onClose: () => void;
  onConfirm: (name: string, note: string) => Promise<void>;
}) {
  const [name, setName] = useState(initialName);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await onConfirm(name, note);
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy || !name.trim()} onClick={() => void submit()}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="col">
        <Field label={nameLabel}>
          <input aria-label={nameLabel} value={name} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && !busy && void submit()} />
        </Field>
        <Field label={noteLabel}>
          <textarea aria-label={noteLabel} rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={withHypothesis ? 'What do you expect this change to show?' : 'What changed and why?'} />
        </Field>
      </div>
    </Dialog>
  );
}

function CreateSnapshotDialog({ classes, initialClassId, onClose, onCreated }: { classes: ClassDesign[]; initialClassId: Id | ''; onClose: () => void; onCreated: (s: Snapshot) => void }) {
  const [classId, setClassId] = useState<Id>(initialClassId || classes[0]?.id || '');
  const cls = classes.find((c) => c.id === classId);
  const [name, setName] = useState(cls ? defaultSnapshotName(cls) : '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    const s = await attempt(() => createNamedSnapshot(classId, { name, note }), 'Snapshot created');
    setBusy(false);
    if (s) {
      onCreated(s);
      onClose();
    }
  };
  return (
    <Dialog
      title="Create snapshot"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={busy || !cls || !name.trim()} onClick={() => void create()}>
            Create snapshot
          </button>
        </>
      }
    >
      <div className="col">
        <Field label="Class">
          <Select
            ariaLabel="Snapshot class"
            value={classId}
            onChange={(v) => {
              setClassId(v);
              const c = classes.find((x) => x.id === v);
              if (c) setName(defaultSnapshotName(c));
            }}
            options={classes.map((c) => ({ value: c.id, label: c.name }))}
          />
        </Field>
        <Field label="Snapshot name">
          <input aria-label="Snapshot name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Change note">
          <textarea aria-label="Change note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed and why?" />
        </Field>
        <div className="tiny faint">A snapshot stores exact copies of the class and every ability, passive, weapon set, saved build, scenario and the global combat rules it depends on. Later edits never change it.</div>
      </div>
    </Dialog>
  );
}

function RestoreReport({ result, onClose, onOpen }: { result: RestoreResult; onClose: () => void; onOpen: () => void }) {
  return (
    <Dialog
      title="Restored as new draft"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose}>Stay here</button>
          <button className="primary" onClick={onOpen}>
            Open "{result.class.name}"
          </button>
        </>
      }
    >
      <div className="col small">
        <div>
          A new draft class <strong>{result.class.name}</strong> was created. The original class and the snapshot were not changed.
        </div>
        <div>{result.reusedCount} unchanged definition(s) were reused.</div>
        {result.builds.length > 0 && <div>{result.builds.length} saved build(s) were restored for the new class.</div>}
        {result.variants.length ? (
          <>
            <div>{result.variants.length} definition(s) differ from the snapshot (or are approved and locked) and were recreated as independent variants:</div>
            <ul aria-label="Recreated variants">
              {result.variants.map((v) => (
                <li key={v.variantId}>
                  {v.kind} "{v.name}" ({v.reason})
                </li>
              ))}
            </ul>
          </>
        ) : (
          <div>No definitions had changed, so nothing was recreated.</div>
        )}
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------
// Versions tab
// ---------------------------------------------------------------------------------------------

function useCompareLink() {
  const [, setColumns] = useViewState<CompareColumn[]>('compare.columns', []);
  const nav = useNavigate();
  return (cols: Pick<CompareColumn, 'kind' | 'entityId'>[]) => {
    setColumns(cols.map((c) => ({ id: newColumnId(), ...c })));
    nav('/compare?tab=compare');
  };
}

function SnapshotRow({ s, selected, onSelect }: { s: Snapshot; selected: boolean; onSelect: () => void }) {
  return (
    <div className={`vrow ${selected ? 'sel' : ''}`} role="option" aria-selected={selected} tabIndex={0} aria-label={`Snapshot ${s.name}`} onClick={onSelect} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect())} style={{ cursor: 'pointer', padding: '4px 8px 4px 20px', display: 'block' }}>
      <div className="row nowrap" style={{ gap: 5 }}>
        {s.locked && <Lock size={11} aria-label="locked" />}
        <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: s.archived ? 'line-through' : undefined }}>
          {s.name}
        </span>
        {s.sample && <Badge tone="info" title="Sample content: removable demonstration data">sample</Badge>}
        <StatusBadge status={s.status} />
      </div>
      <div className="tiny faint">
        {when(s.createdAt)} · rev {s.classRevision} · <span style={{ fontFamily: 'var(--mono)' }}>{shortHash(s.contentHash)}</span>
        {s.archived ? ' · archived' : ''}
        {s.experimentId ? ' · experiment' : ''}
      </div>
      {s.note && <div className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.note}</div>}
    </div>
  );
}

function SnapshotDetail({ snap, classes, snapshots, onOpenExperiment }: { snap: Snapshot; classes: ClassDesign[]; snapshots: Snapshot[]; onOpenExperiment: (id: Id) => void }) {
  const nav = useNavigate();
  const data = useWorkspaceData();
  const openCompare = useCompareLink();
  const cls = classes.find((c) => c.id === snap.classId);
  const [target, setTarget] = useState<string>('live');
  const [verified, setVerified] = useState<boolean | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [expOpen, setExpOpen] = useState(false);
  const [report, setReport] = useState<RestoreResult | null>(null);
  useEffect(() => {
    setVerified(null);
    setTarget('live');
  }, [snap.id]);

  const others = snapshots.filter((s) => s.id !== snap.id);
  const targetContent: SnapshotContent | null = useMemo(() => {
    if (target === 'live') return cls && data ? collectSnapshotContent(cls, data) : null;
    return snapshots.find((s) => s.id === target)?.content ?? null;
  }, [target, cls, data, snapshots]);
  const changes: EntityChange[] | null = useMemo(() => (targetContent ? versionDiff(snap.content, targetContent) : null), [snap, targetContent]);
  const targetLabel = target === 'live' ? 'the current class' : (snapshots.find((s) => s.id === target)?.name ?? 'the other snapshot');

  const c = snap.content;
  const parts = `${c.abilities.length} abilities · ${c.passives.length} passives · ${c.weapons.length} weapon sets · ${c.builds.length} builds · ${c.scenarios.length} scenarios · rules rev ${c.rules.revision}`;

  return (
    <div className="col" style={{ gap: 10, padding: 12 }}>
      <div className="row nowrap" style={{ gap: 8 }}>
        {snap.locked && <Lock size={15} aria-label="Locked snapshot" />}
        <TextInput className="grow" ariaLabel="Snapshot name" value={snap.name} onChange={(v) => void attempt(() => updateSnapshotMeta(snap.id, { name: v }))} />
        <StatusBadge status={snap.status} />
        {snap.locked && <Badge tone="ok" title="Approved snapshots can be archived but never deleted or changed.">locked</Badge>}
        {snap.archived && <Badge tone="warn">archived</Badge>}
      </div>
      <div className="tiny faint">
        Class{' '}
        {cls ? (
          <Link to={`/classes/${cls.id}`}>{cls.name}</Link>
        ) : (
          snap.content.class.name
        )}{' '}
        · revision {snap.classRevision} · created {when(snap.createdAt)} · hash <span style={{ fontFamily: 'var(--mono)' }} title={snap.contentHash}>{shortHash(snap.contentHash)}</span> · schema {snap.schemaVersion}
      </div>
      <div className="tiny muted">{parts}</div>
      <Field label="Change note">
        <TextArea ariaLabel="Snapshot note" rows={2} value={snap.note} onChange={(v) => void attempt(() => updateSnapshotMeta(snap.id, { note: v }))} />
      </Field>

      <div className="row" style={{ gap: 6 }}>
        <button onClick={() => setRestoreOpen(true)} title="Create a NEW draft class from this snapshot; the original is never overwritten">
          <RotateCcw size={13} /> Restore as draft
        </button>
        <button onClick={() => setExpOpen(true)}>
          <FlaskConical size={13} /> Create experiment
        </button>
        <button onClick={() => openCompare([{ kind: 'snapshot', entityId: snap.id }, target === 'live' || !target ? { kind: 'class', entityId: snap.classId } : { kind: 'snapshot', entityId: target }])}>
          <Columns3 size={13} /> Open in Compare
        </button>
        <button
          onClick={async () => {
            const ok = await verify(snap);
            setVerified(ok);
          }}
          title="Recompute the SHA-256 hash of the stored content"
        >
          <ShieldCheck size={13} /> Verify integrity
        </button>
        <button onClick={() => void attempt(() => setSnapshotArchived(snap.id, !snap.archived), snap.archived ? 'Snapshot unarchived' : 'Snapshot archived')}>
          {snap.archived ? <ArchiveRestore size={13} /> : <Archive size={13} />} {snap.archived ? 'Unarchive' : 'Archive'}
        </button>
        <button
          className="danger"
          disabled={snap.locked}
          title={snap.locked ? 'Approved snapshots are locked and cannot be deleted. Archive instead.' : 'Delete this snapshot'}
          onClick={async () => {
            if (!(await confirmAction(`Delete snapshot "${snap.name}"?`, 'This permanently removes the snapshot (undo with Ctrl+Z).', 'Delete', true))) return;
            await attempt(() => deleteSnapshot(snap.id), 'Snapshot deleted');
          }}
        >
          <Trash2 size={13} /> Delete
        </button>
      </div>
      {verified !== null && (
        <div className={`banner small ${verified ? 'ok' : 'danger'}`} role="status">
          {verified ? 'Integrity verified: the stored content matches its hash.' : 'INTEGRITY FAILURE: the stored content does not match its hash.'}
        </div>
      )}

      <div className="panel">
        <div className="panel-head">
          <strong className="small">Compare this snapshot with</strong>
          <Select
            ariaLabel="Compare with"
            value={target}
            onChange={setTarget}
            options={[{ value: 'live', label: `Current class${cls ? `: ${cls.name}` : ' (unavailable)'}` }, ...others.map((s) => ({ value: s.id, label: `${s.content.class.name} · ${s.name}` }))]}
          />
        </div>
        <div className="panel-body">
          {changes ? (
            <>
              <div className="tiny faint" style={{ marginBottom: 4 }}>
                Before: "{snap.name}" · After: {targetLabel}
              </div>
              <DiffView changes={changes} emptyText={`No differences between this snapshot and ${targetLabel}.`} />
            </>
          ) : (
            <div className="muted small">The current class is not available to compare.</div>
          )}
        </div>
      </div>

      {restoreOpen && (
        <NameNoteDialog
          title="Restore snapshot as new draft"
          nameLabel="New class name"
          noteLabel="Note (optional)"
          initialName={`${snap.content.class.name} (restored from ${snap.name})`}
          confirmLabel="Restore as new draft"
          onClose={() => setRestoreOpen(false)}
          onConfirm={async (name) => {
            const r = await attempt(() => restoreSnapshotAsDraft(snap.id, { name }));
            if (r) setReport(r);
          }}
        />
      )}
      {report && <RestoreReport result={report} onClose={() => setReport(null)} onOpen={() => nav(`/classes/${report.class.id}`)} />}
      {expOpen && (
        <NameNoteDialog
          title="Create experiment from snapshot"
          nameLabel="Experiment name"
          noteLabel="Hypothesis"
          initialName={`Experiment on ${snap.content.class.name}`}
          confirmLabel="Create experiment"
          withHypothesis
          onClose={() => setExpOpen(false)}
          onConfirm={async (name, hypothesis) => {
            const r = await attempt(() => createExperiment({ kind: 'snapshot', snapshotId: snap.id }, { name, hypothesis }), 'Experiment created');
            if (r) onOpenExperiment(r.experiment.id);
          }}
        />
      )}
    </div>
  );
}

function ClassDetail({ cls, snapshots, onNewSnapshot, onOpenExperiment }: { cls: ClassDesign; snapshots: Snapshot[]; onNewSnapshot: () => void; onOpenExperiment: (id: Id) => void }) {
  const [expOpen, setExpOpen] = useState(false);
  const change = async (status: DesignStatus) => {
    if (isLockedStatus(status) && !(await confirmAction(`Mark ${cls.name} as ${DESIGN_STATUS_LABELS[status].toLowerCase()}?`, 'The class becomes read-only, a locked snapshot is created and an approval backup is requested.', 'Lock and snapshot'))) return;
    const r = await attempt(() => setClassStatus(cls, status));
    if (r) {
      const d = describeStatusResult(r);
      toast(d.text, d.tone);
    }
  };
  return (
    <div className="col" style={{ gap: 10, padding: 12 }}>
      <div className="row" style={{ gap: 8 }}>
        <Link to={`/classes/${cls.id}`}>
          <strong>{cls.name}</strong>
        </Link>
        <Select<DesignStatus> ariaLabel="Class status" value={cls.status} onChange={(v) => void change(v)} options={DESIGN_STATUSES.map((s) => ({ value: s, label: DESIGN_STATUS_LABELS[s] }))} />
        <span className="tiny faint">rev {cls.revision}</span>
        <div className="spacer" />
        <button className="primary" onClick={onNewSnapshot}>
          <Camera size={13} /> Create snapshot <kbd>Ctrl Shift S</kbd>
        </button>
        <button onClick={() => setExpOpen(true)}>
          <FlaskConical size={13} /> Create experiment
        </button>
      </div>
      <div className="small muted">
        {snapshots.length} snapshot(s). Approving or marking the class implemented locks it and creates a locked snapshot automatically. Select a snapshot on the left to see details, restore it or compare it.
      </div>
      {expOpen && (
        <NameNoteDialog
          title="Create experiment from class"
          nameLabel="Experiment name"
          noteLabel="Hypothesis"
          initialName={`Experiment on ${cls.name}`}
          confirmLabel="Create experiment"
          withHypothesis
          onClose={() => setExpOpen(false)}
          onConfirm={async (name, hypothesis) => {
            const r = await attempt(() => createExperiment({ kind: 'class', classId: cls.id }, { name, hypothesis }), 'Experiment created');
            if (r?.variants.length) toast(`${r.variants.length} approved weapon set(s) are locked; the experiment uses independent variants of them.`, 'info');
            if (r) onOpenExperiment(r.experiment.id);
          }}
        />
      )}
    </div>
  );
}

function VersionsTab({ onOpenExperiment, newDialog, setNewDialog }: { onOpenExperiment: (id: Id) => void; newDialog: boolean; setNewDialog: (b: boolean) => void }) {
  const [params, setParams] = useSearchParams();
  const classes = useClasses();
  const snapshots = useSnapshots();
  const [showArchived, setShowArchived] = useViewState<boolean>('versions.showArchived', false);
  const [q, setQ] = useState('');
  const classId = params.get('class') ?? '';
  const snapId = params.get('snapshot') ?? '';
  const pick = (cls: string, snap: string) => {
    const p = new URLSearchParams(params);
    if (cls) p.set('class', cls);
    else p.delete('class');
    if (snap) p.set('snapshot', snap);
    else p.delete('snapshot');
    p.set('tab', 'versions');
    setParams(p, { replace: true });
  };
  const snapsByClass = useMemo(() => {
    const m = new Map<Id, Snapshot[]>();
    for (const s of snapshots) if (showArchived || !s.archived) (m.get(s.classId) ?? m.set(s.classId, []).get(s.classId)!).push(s);
    return m;
  }, [snapshots, showArchived]);
  const visibleClasses = useMemo(
    () => classes.filter((c) => (showArchived || !c.archived || snapsByClass.has(c.id)) && c.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name)),
    [classes, showArchived, q, snapsByClass],
  );
  const snap = snapshots.find((s) => s.id === snapId);
  const cls = classes.find((c) => c.id === (snap?.classId ?? classId));

  return (
    <div className="col" style={{ height: '100%', minHeight: 0 }}>
      <div className="toolbar" style={{ borderTop: 0 }}>
        <SearchBox value={q} onChange={setQ} placeholder="Filter classes…" ariaLabel="Filter classes" />
        <Checkbox checked={showArchived} onChange={setShowArchived} label="Show archived" />
        <div className="spacer" />
        <button className="primary" onClick={() => setNewDialog(true)} disabled={!classes.length} title="Create a named snapshot (Ctrl+Shift+S)">
          <Camera size={13} /> New snapshot
        </button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 340px) 1fr', flex: 1, minHeight: 0 }}>
        <div className="vlist" role={visibleClasses.length ? 'listbox' : undefined} aria-label={visibleClasses.length ? 'Classes and snapshots' : undefined} style={{ overflow: 'auto', borderRight: '1px solid var(--border)' }}>
          {!visibleClasses.length && <div className="muted small" style={{ padding: 10 }}>No classes match.</div>}
          {visibleClasses.map((c) => {
            const list = snapsByClass.get(c.id) ?? [];
            const sel = cls?.id === c.id;
            return (
              <div key={c.id}>
                <div className={`vrow ${sel && !snap ? 'sel' : ''}`} role="option" aria-selected={sel && !snap} tabIndex={0} aria-label={`Class ${c.name}`} style={{ cursor: 'pointer', padding: '6px 8px', fontWeight: 600 }} onClick={() => pick(c.id, '')} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick(c.id, ''))}>
                  <div className="row nowrap" style={{ gap: 6 }}>
                    <ClassIcon cls={c} size={20} decorative />
                    <span className="grow">{c.name}</span>
                    <StatusBadge status={c.status} />
                    <span className="tiny faint">{list.length}</span>
                  </div>
                </div>
                {(sel || q) && list.map((s) => <SnapshotRow key={s.id} s={s} selected={s.id === snapId} onSelect={() => pick(c.id, s.id)} />)}
                {(sel || q) && !list.length && <div className="tiny faint" style={{ padding: '2px 20px 6px' }}>No snapshots yet.</div>}
              </div>
            );
          })}
        </div>
        <div style={{ overflow: 'auto' }}>
          {snap ? (
            <SnapshotDetail snap={snap} classes={classes} snapshots={snapshots} onOpenExperiment={onOpenExperiment} />
          ) : cls ? (
            <ClassDetail cls={cls} snapshots={snapsByClass.get(cls.id) ?? []} onNewSnapshot={() => setNewDialog(true)} onOpenExperiment={onOpenExperiment} />
          ) : (
            <Empty icon={<GitBranch size={22} />} title={classes.length ? 'Select a class or snapshot' : 'No classes yet'}>
              {classes.length ? 'Snapshots are exact, immutable copies of a class and everything it depends on.' : <>Create a class in the <Link to="/classes">Class Builder</Link> first.</>}
            </Empty>
          )}
        </div>
      </div>
      {newDialog && (
        <CreateSnapshotDialog
          classes={classes.filter((c) => !c.archived)}
          initialClassId={cls?.id ?? ''}
          onClose={() => setNewDialog(false)}
          onCreated={(s) => pick(s.classId, s.id)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Experiments tab
// ---------------------------------------------------------------------------------------------

const EXP_LABEL: Record<Experiment['status'], string> = { active: 'Active', saved: 'Saved', archived: 'Archived' };

function ExperimentDetail({ exp, classes }: { exp: Experiment; classes: ClassDesign[] }) {
  const openCompare = useCompareLink();
  const nav = useNavigate();
  const snapshots = useSnapshots();
  const data = useWorkspaceData();
  const [cmp, setCmp] = useState<ExperimentComparison | null>(null);
  const [showCmp, setShowCmp] = useState(false);
  const working = classes.find((c) => c.id === exp.workingClassId);
  const base = classes.find((c) => c.id === exp.baseClassId);
  const baseSnap = snapshots.find((s) => s.id === exp.baseSnapshotId);
  useEffect(() => {
    setShowCmp(false);
    setCmp(null);
  }, [exp.id]);
  // Recompute the comparison whenever data changes while it is shown.
  useEffect(() => {
    if (!showCmp) return;
    let alive = true;
    compareExperiment(exp).then(
      (r) => alive && setCmp(r),
      (e: Error) => {
        toast(e.message, 'danger');
        if (alive) setShowCmp(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [showCmp, exp, data, snapshots]);
  const archived = exp.status === 'archived';
  return (
    <div className="col" style={{ gap: 10, padding: 12 }}>
      <div className="row nowrap" style={{ gap: 8 }}>
        <FlaskConical size={15} />
        <TextInput className="grow" ariaLabel="Experiment name" value={exp.name} onChange={(v) => void attempt(() => updateExperiment(exp.id, { name: v }))} />
        <Badge tone={exp.status === 'active' ? 'info' : exp.status === 'saved' ? 'ok' : 'warn'}>{EXP_LABEL[exp.status]}</Badge>
      </div>
      <div className="tiny faint">
        Created {when(exp.createdAt)} · working class{' '}
        {working ? (
          <Link to={`/classes/${working.id}`}>{working.name}</Link>
        ) : (
          'missing'
        )}{' '}
        · original {base ? <Link to={`/classes/${base.id}`}>{base.name}</Link> : 'missing'}
        {baseSnap && (
          <>
            {' '}
            · baseline <Link to={`/versions?tab=versions&class=${baseSnap.classId}&snapshot=${baseSnap.id}`}>{baseSnap.name}</Link>
          </>
        )}
      </div>
      <Field label="Hypothesis">
        <TextArea ariaLabel="Hypothesis" rows={2} value={exp.hypothesis} onChange={(v) => void attempt(() => updateExperiment(exp.id, { hypothesis: v }))} />
      </Field>
      <Field label="Notes">
        <TextArea ariaLabel="Experiment notes" rows={4} value={exp.notes} onChange={(v) => void attempt(() => updateExperiment(exp.id, { notes: v }))} />
      </Field>
      <div className="row" style={{ gap: 6 }}>
        {working && !archived && (
          <button onClick={() => nav(`/classes/${working.id}`)}>Open working class</button>
        )}
        <button onClick={() => setShowCmp((v) => !v)}>
          <GitBranch size={13} /> {showCmp ? 'Hide comparison' : 'Compare with original'}
        </button>
        <button
          onClick={() =>
            openCompare([baseSnap ? { kind: 'snapshot', entityId: baseSnap.id } : { kind: 'class', entityId: exp.baseClassId }, { kind: 'class', entityId: exp.workingClassId }])
          }
          disabled={!working}
        >
          <Columns3 size={13} /> Open in Compare
        </button>
        <button className="primary" disabled={archived || !working} onClick={() => void attempt(() => saveExperiment(exp.id), 'Experiment saved with a snapshot of the working class')}>
          <Camera size={13} /> Save experiment
        </button>
        {archived ? (
          <button onClick={() => void attempt(() => unarchiveExperiment(exp.id), 'Experiment restored')}>
            <ArchiveRestore size={13} /> Unarchive
          </button>
        ) : (
          <button
            className="danger"
            onClick={async () => {
              if (!(await confirmAction(`Archive experiment "${exp.name}"?`, 'The experiment and its working class are archived (nothing is deleted). Undo with Ctrl+Z.', 'Archive', true))) return;
              await attempt(() => archiveExperiment(exp.id), 'Experiment archived');
            }}
          >
            <Archive size={13} /> Archive
          </button>
        )}
      </div>
      <div className="tiny faint">Experiments are independent copies; there is no merging. Change abilities, mastery paths and assumptions in the working class (editing a shared ability offers "Create independent variant").</div>
      {showCmp && cmp && (
        <div className="panel">
          <div className="panel-head">
            <strong className="small">Original vs working class</strong>
            <span className="tiny faint">Before: {cmp.baseLabel}; After: the working class now</span>
          </div>
          <div className="panel-body">
            <DiffView changes={cmp.changes} emptyText="The working class is identical to the original." />
          </div>
        </div>
      )}
    </div>
  );
}

function ExperimentsTab() {
  const [params, setParams] = useSearchParams();
  const experiments = useExperiments();
  const classes = useClasses();
  const [showArchived, setShowArchived] = useViewState<boolean>('versions.showArchivedExperiments', false);
  const list = useMemo(() => experiments.filter((e) => showArchived || e.status !== 'archived').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), [experiments, showArchived]);
  const id = params.get('experiment') ?? '';
  const sel = experiments.find((e) => e.id === id);
  const pick = (v: string) => {
    const p = new URLSearchParams(params);
    p.set('tab', 'experiments');
    if (v) p.set('experiment', v);
    else p.delete('experiment');
    setParams(p, { replace: true });
  };
  return (
    <div className="col" style={{ height: '100%', minHeight: 0 }}>
      <div className="toolbar" style={{ borderTop: 0 }}>
        <Checkbox checked={showArchived} onChange={setShowArchived} label="Show archived experiments" />
        <span className="tiny faint">Create experiments from the Versions tab (a class or a snapshot).</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 340px) 1fr', flex: 1, minHeight: 0 }}>
        <div className="vlist" role={list.length ? 'listbox' : undefined} aria-label={list.length ? 'Experiments' : undefined} style={{ overflow: 'auto', borderRight: '1px solid var(--border)' }}>
          {!list.length && <div className="muted small" style={{ padding: 10 }}>No experiments yet.</div>}
          {list.map((e) => (
            <div key={e.id} className={`vrow ${e.id === id ? 'sel' : ''}`} role="option" aria-selected={e.id === id} tabIndex={0} aria-label={`Experiment ${e.name}`} style={{ cursor: 'pointer', padding: '6px 8px', display: 'block' }} onClick={() => pick(e.id)} onKeyDown={(k) => (k.key === 'Enter' || k.key === ' ') && (k.preventDefault(), pick(e.id))}>
              <div className="row nowrap" style={{ gap: 6 }}>
                <span className="grow">{e.name}</span>
                {e.sample && <Badge tone="info" title="Sample content: removable demonstration data">sample</Badge>}
                <Badge tone={e.status === 'active' ? 'info' : e.status === 'saved' ? 'ok' : 'warn'}>{EXP_LABEL[e.status]}</Badge>
              </div>
              <div className="tiny faint">{when(e.updatedAt)}</div>
              {e.hypothesis && <div className="tiny muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.hypothesis}</div>}
            </div>
          ))}
        </div>
        <div style={{ overflow: 'auto' }}>{sel ? <ExperimentDetail exp={sel} classes={classes} /> : <Empty icon={<FlaskConical size={22} />} title="Select an experiment">An experiment is an independent working copy of a class or snapshot with a hypothesis.</Empty>}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

export default function VersionsWorkspace() {
  const [params, setParams] = useSearchParams();
  const [saved, setSaved] = useViewState<Tab>('versions.tab', 'versions');
  const q = params.get('tab');
  const tab: Tab = q === 'versions' || q === 'experiments' ? q : saved;
  const [newDialog, setNewDialog] = useState(params.get('new') === '1');
  const classes = useClasses();
  useEffect(() => {
    if (params.get('new') === '1') {
      const p = new URLSearchParams(params);
      p.delete('new');
      setParams(p, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useShortcut('mod+shift+s', () => {
    if (classes.length) setNewDialog(true);
    setParamsTab('versions');
  });
  function setParamsTab(t: Tab) {
    setSaved(t);
    const p = new URLSearchParams(params);
    p.set('tab', t);
    setParams(p, { replace: true });
  }
  const openExperiment = (id: Id) => {
    setSaved('experiments');
    setParams({ tab: 'experiments', experiment: id }, { replace: true });
  };
  return (
    <div className="workspace flush" style={{ display: 'flex', flexDirection: 'column' }}>
      <div className="toolbar">
        <h1 style={{ fontSize: '1.15em' }}>Versions &amp; Experiments</h1>
        <Tabs<Tab> tabs={[{ id: 'versions', label: 'Versions' }, { id: 'experiments', label: 'Experiments' }]} value={tab} onChange={setParamsTab} />
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>{tab === 'versions' ? <VersionsTab onOpenExperiment={openExperiment} newDialog={newDialog} setNewDialog={setNewDialog} /> : <ExperimentsTab />}</div>
    </div>
  );
}
