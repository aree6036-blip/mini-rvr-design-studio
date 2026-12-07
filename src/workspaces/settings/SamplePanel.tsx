/** Settings: load / remove the "Experimental Tank (sample)" fixture (DS-M9). */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Dialog, Panel, confirmAction } from '@/ui/components';
import { attempt, toast } from '@/ui/toast';
import { onWorkspaceChange } from '@/db/repo';
import { loadSampleTank, removeSampleContent, planSampleRemoval, sampleTotal, SampleError, type SampleBlocker, type SampleCounts } from '@/db/sampleOps';

export function SamplePanel() {
  const [counts, setCounts] = useState<SampleCounts | null>(null);
  const [blockers, setBlockers] = useState<SampleBlocker[] | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => {
    void planSampleRemoval().then(({ ids: _i, blockers: _b, ...c }) => setCounts(c));
  }, []);
  useEffect(() => {
    refresh();
    return onWorkspaceChange(refresh);
  }, [refresh]);
  const total = counts ? sampleTotal(counts) : 0;

  const load = async () => {
    setBusy(true);
    const r = await attempt(() => loadSampleTank());
    setBusy(false);
    if (r) toast(`Loaded "${r.cls.name}": ${r.counts.abilities} abilities, ${r.counts.passives} passives, ${r.counts.weapons} weapon sets, 1 build. Nothing is approved.`, 'ok');
  };
  const remove = async () => {
    const plan = await planSampleRemoval();
    if (plan.blockers.length) return setBlockers(plan.blockers);
    const ok = await confirmAction(
      'Remove all sample content?',
      `This deletes ${plan.classes} class(es), ${plan.abilities} abilities, ${plan.passives} passives, ${plan.weapons} weapon sets, ${plan.builds} builds, ${plan.snapshots} snapshots and ${plan.experiments} experiments that are flagged as sample. Your own designs are not touched. Undo with Ctrl+Z.`,
      'Remove sample content',
      true,
    );
    if (!ok) return;
    setBusy(true);
    try {
      const r = await removeSampleContent();
      toast(`Removed sample content (${sampleTotal(r)} items).`, 'ok');
    } catch (e) {
      if (e instanceof SampleError && e.blockers.length) setBlockers(e.blockers);
      else toast((e as Error).message, 'danger');
    }
    setBusy(false);
  };

  return (
    <Panel title="Sample content">
      <p className="small muted" style={{ marginTop: 0 }}>
        The <b>Experimental Tank (sample)</b> fixture demonstrates the whole workflow with original names and clearly provisional numbers. It is flagged <code>sample</code>, is never approved, and can be removed without touching your own designs.
      </p>
      <div className="kv" aria-label="Sample content counts">
        <span className="k">Sample items</span>
        <span>{counts ? (total === 0 ? 'none' : `${counts.classes} class, ${counts.abilities} abilities, ${counts.passives} passives, ${counts.weapons} weapon sets, ${counts.builds} builds, ${counts.snapshots} snapshots, ${counts.experiments} experiments`) : '…'}</span>
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <button disabled={busy} onClick={() => void load()}>
          Load sample Tank fixture
        </button>
        <button className="danger" disabled={busy || total === 0} onClick={() => void remove()}>
          Remove sample content
        </button>
      </div>
      {blockers && (
        <Dialog title="Sample content is in use" onClose={() => setBlockers(null)} footer={<button className="primary" onClick={() => setBlockers(null)}>Close</button>}>
          <p>Nothing was removed. These designs of yours still use sample content. Replace those references (or unmark the sample class in the Class Builder), then try again.</p>
          <ul aria-label="Sample blockers">
            {blockers.map((b, i) => (
              <li key={i}>
                {b.ownerKind} <b>{b.ownerName}</b> uses {b.uses}
              </li>
            ))}
          </ul>
          <p className="tiny faint">
            Open <Link to="/classes">Class Builder</Link> or <Link to="/weapons">Weapon Sets</Link> to change them.
          </p>
        </Dialog>
      )}
    </Panel>
  );
}
