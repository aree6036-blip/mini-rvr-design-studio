/** Backup and Recovery workspace (DS-14 §21.3). */
import { useCallback, useEffect, useState } from 'react';
import { Download, FolderOpen, RefreshCw, ShieldCheck, Upload, Trash2, Eye, CheckCircle2, RotateCcw } from 'lucide-react';
import { api, downloadBlob, type BackupListItem, type ServiceStatus } from '@/services/api';
import { ageText, refreshServiceStatus, useBackupStatus, writeBackup } from '@/services/backup';
import { exportWorkspace, validateBackup, type BackupValidation } from '@/db/workspace';
import { Badge, confirmAction, Dialog, Empty, Field, NumberInput, Panel } from '@/ui/components';
import { attempt, toast } from '@/ui/toast';
import { restoreFromPayload } from './restore';

const KIND_LABEL: Record<string, string> = {
  auto: 'Automatic',
  manual: 'Manual',
  'pre-import': 'Before import',
  'pre-migration': 'Before migration',
  'pre-restore': 'Before restore',
  'approved-snapshot': 'Approved snapshot',
  export: 'Export',
};

const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function BackupWorkspace() {
  const bs = useBackupStatus();
  const [status, setStatus] = useState<ServiceStatus | null>(null);
  const [list, setList] = useState<BackupListItem[]>([]);
  const [offline, setOffline] = useState(false);
  const [preview, setPreview] = useState<{ name: string; v: BackupValidation; payload: unknown } | null>(null);
  const [dirDraft, setDirDraft] = useState('');
  const [retention, setRetention] = useState<Record<string, number> | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      const [s, l, st] = await Promise.all([api.status(), api.listBackups(), api.settings()]);
      setStatus(s);
      setList(l.backups);
      setDirDraft(st.backupDir ?? '');
      setRetention(st.retention);
      setOffline(false);
    } catch {
      setOffline(true);
    }
    await refreshServiceStatus();
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  const create = async () => {
    setBusy(true);
    await attempt(async () => {
      const r = await writeBackup('manual', 'Manual backup');
      toast(r.skipped ? 'No changes since the latest backup.' : `Backup written: ${r.name}`, 'ok');
    });
    setBusy(false);
    void reload();
  };

  const validate = async (b: BackupListItem) => {
    await attempt(async () => {
      const r = await api.validateBackup(b.name);
      toast(r.ok ? `${b.name}: valid (checksum verified)` : `${b.name}: INVALID — ${r.errors.join(' ')}`, r.ok ? 'ok' : 'danger');
    });
  };

  const open = async (b: BackupListItem) => {
    await attempt(async () => {
      const payload = await api.readBackup(b.name);
      setPreview({ name: b.name, v: await validateBackup(payload), payload });
    });
  };

  const restore = async (name: string, payload: unknown) => {
    const ok = await confirmAction('Restore this backup?', 'Your current workspace is backed up first, then replaced by this backup. Research data is not changed.', 'Restore', true);
    if (!ok) return;
    setBusy(true);
    await attempt(async () => {
      if (await restoreFromPayload(payload, name)) {
        toast('Workspace restored.', 'ok');
        setPreview(null);
      }
    });
    setBusy(false);
    void reload();
  };

  const restoreFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      await attempt(async () => {
        let payload: unknown;
        try {
          payload = JSON.parse(await f.text());
        } catch {
          throw new Error('The file is not valid JSON.');
        }
        setPreview({ name: f.name, v: await validateBackup(payload), payload });
      });
    };
    input.click();
  };

  const exportAll = async () => {
    await attempt(async () => {
      const p = await exportWorkspace('export', 'Complete project export');
      const name = `mini-rvr-project-${new Date().toISOString().slice(0, 10)}.json`;
      downloadBlob(JSON.stringify(p, null, 1), name, 'application/json');
      toast(`Downloaded ${name}`, 'ok');
    });
  };

  const del = async (b: BackupListItem) => {
    if (!(await confirmAction('Delete backup?', `${b.name} will be permanently removed from disk.`, 'Delete', true))) return;
    await attempt(() => api.deleteBackup(b.name), 'Backup deleted.');
    void reload();
  };

  const saveDir = async () => {
    await attempt(async () => {
      const s = await api.saveSettings({ backupDir: dirDraft.trim() || null });
      toast(`Backups now go to ${s.effectiveBackupDir}`, 'ok');
    });
    void reload();
  };
  const saveRetention = async () => {
    if (!retention) return;
    await attempt(() => api.saveSettings({ retention }), 'Retention policy saved.');
    void reload();
  };

  const healthy = !offline && !bs.lastError;
  return (
    <div className="workspace">
      <div className="page-head">
        <h1>Backup and Recovery</h1>
        <div className="spacer" />
        <button onClick={() => void reload()}>
          <RefreshCw size={14} /> Refresh
        </button>
        <button onClick={restoreFile}>
          <Upload size={14} /> Restore from file…
        </button>
        <button onClick={() => void exportAll()}>
          <Download size={14} /> Export entire project
        </button>
        <button className="primary" disabled={busy || offline} onClick={() => void create()}>
          <ShieldCheck size={14} /> Create backup now
        </button>
      </div>

      <div className={`banner ${healthy ? (bs.pendingChanges ? 'warn' : 'ok') : 'danger'}`} style={{ marginBottom: 12 }}>
        {offline ? (
          <span>
            <strong>The local service is not running.</strong> Your work is saved in the browser, but it is <strong>not</strong> protected by file backups. Start the studio with the Windows launcher, or use "Export entire project".
          </span>
        ) : bs.lastError ? (
          <span>
            <strong>The last backup attempt failed:</strong> {bs.lastError}. Last successful backup: {ageText(bs.lastSuccessAt)}.
          </span>
        ) : (
          <span>
            Last successful durable backup: <strong>{ageText(bs.lastSuccessAt)}</strong>
            {bs.lastSuccessAt ? ` (${new Date(bs.lastSuccessAt).toLocaleString()})` : ''}. {bs.pendingChanges ? 'Changes since then will be backed up automatically.' : 'No unsaved changes.'} Automatic backups run every {bs.intervalMinutes} minutes while you make changes.
          </span>
        )}
      </div>

      <div className="grid2" style={{ alignItems: 'start' }}>
        <Panel title={`Backup history (${list.length})`} bodyClassName="tight">
          {list.length === 0 ? (
            <Empty title="No backups yet">Create a backup now, or make a change and wait for the automatic backup.</Empty>
          ) : (
            <div className="scroll" style={{ maxHeight: 520 }}>
              <table className="dt">
                <thead>
                  <tr>
                    <th>Created</th>
                    <th>Type</th>
                    <th className="num">Size</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {list.map((b) => (
                    <tr key={b.name}>
                      <td title={b.name}>
                        {new Date(b.createdAt).toLocaleString()} <span className="faint tiny">{ageText(b.createdAt)}</span>
                      </td>
                      <td>
                        <Badge tone={b.kind === 'approved-snapshot' ? 'ok' : b.kind === 'manual' ? 'accent' : undefined}>{KIND_LABEL[b.kind] ?? b.kind}</Badge>
                      </td>
                      <td className="num">{fmtSize(b.size)}</td>
                      <td className="right nowrap">
                        <button className="ghost icon small" title="Validate checksum" aria-label={`Validate ${b.name}`} onClick={() => void validate(b)}>
                          <CheckCircle2 size={14} />
                        </button>
                        <button className="ghost icon small" title="Preview contents and restore" aria-label={`Preview ${b.name}`} onClick={() => void open(b)}>
                          <Eye size={14} />
                        </button>
                        {b.kind === 'manual' || b.kind === 'export' ? (
                          <button className="ghost icon small" title="Delete manual backup" aria-label={`Delete ${b.name}`} onClick={() => void del(b)}>
                            <Trash2 size={14} />
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <div className="col">
          <Panel title="Storage locations">
            {status ? (
              <div className="kv">
                <span className="k">Data folder</span>
                <span className="mono small">{status.dataDir}</span>
                <span className="k">Backups</span>
                <span className="mono small">{status.backupDir}</span>
                <span className="k">Exports</span>
                <span className="mono small">{status.exportsDir}</span>
                <span className="k">Research archive</span>
                <span className="small">{status.research ? `${status.research.originalName} (${fmtSize(status.research.size)}, sha256 ${status.research.sha256.slice(0, 12)}…)` : 'not stored'}</span>
              </div>
            ) : (
              <span className="muted">Service offline.</span>
            )}
            <div className="row" style={{ marginTop: 10, alignItems: 'flex-end' }}>
              <Field label="Backup location (absolute folder path; empty = default)" className="fill">
                <input aria-label="Backup location" value={dirDraft} placeholder={status?.dataDir ? `${status.dataDir}\\backups` : ''} onChange={(e) => setDirDraft(e.target.value)} disabled={offline} />
              </Field>
              <button onClick={() => void saveDir()} disabled={offline}>
                <FolderOpen size={14} /> Use this location
              </button>
            </div>
            <p className="tiny faint" style={{ marginTop: 4 }}>
              The folder is created if needed. System folders and the application folder are refused. New backups go to the new location; existing ones stay where they are.
            </p>
          </Panel>

          <Panel title="Retention policy">
            {retention ? (
              <>
                <div className="grid3">
                  {(
                    [
                      ['intervalMinutes', 'Automatic backup every (min)'],
                      ['recoveryHours', 'Keep all recovery backups (hours)'],
                      ['dailyDays', 'Daily backups (days)'],
                      ['weeklyWeeks', 'Weekly backups (weeks)'],
                      ['monthlyMonths', 'Monthly backups (months)'],
                      ['safetyDays', 'Pre-import/restore backups (days, 0 = forever)'],
                    ] as const
                  ).map(([k, l]) => (
                    <Field key={k} label={l}>
                      <NumberInput ariaLabel={l} value={retention[k] ?? null} min={0} onChange={(v) => setRetention({ ...retention, [k]: v ?? 0 })} />
                    </Field>
                  ))}
                </div>
                <div className="row" style={{ marginTop: 8 }}>
                  <span className="tiny faint">Manual backups are kept until you delete them. Approved snapshot backups are kept indefinitely. Unchanged data is not backed up twice.</span>
                  <div className="spacer" />
                  <button onClick={() => void saveRetention()}>Save policy</button>
                </div>
              </>
            ) : (
              <span className="muted">Service offline.</span>
            )}
          </Panel>

          <Panel title="Recovery instructions">
            <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
              <li>Your working data lives in the browser (IndexedDB) at this address. Use the same browser and address (the launcher always opens http://127.0.0.1:47820).</li>
              <li>If browser data was cleared, the studio offers to restore the latest backup when it opens. You can also pick any backup here.</li>
              <li>Every restore first backs up the current workspace ("Before restore"), so a restore can be undone by restoring that backup.</li>
              <li>To move to another PC, copy the backups folder (or use "Export entire project") and restore from file.</li>
              <li>Backup files are plain JSON with a SHA-256 checksum. Corrupt or edited files are rejected before anything changes.</li>
            </ol>
          </Panel>
        </div>
      </div>

      {preview && (
        <Dialog
          wide
          title={`Backup preview: ${preview.name}`}
          onClose={() => setPreview(null)}
          footer={
            <>
              <button onClick={() => setPreview(null)}>Close</button>
              <button className="primary" disabled={!preview.v.ok || busy} onClick={() => void restore(preview.name, preview.payload)}>
                <RotateCcw size={14} /> Restore this backup
              </button>
            </>
          }
        >
          <div className="col">
            <div className="row">
              {preview.v.ok ? <Badge tone="ok">Valid</Badge> : <Badge tone="danger">Invalid</Badge>}
              {preview.v.createdAt && <span>Created {new Date(preview.v.createdAt).toLocaleString()}</span>}
              {preview.v.kind && <Badge>{KIND_LABEL[preview.v.kind] ?? preview.v.kind}</Badge>}
              {preview.v.researchMatches === false && <Badge tone="warn">Different research version</Badge>}
            </div>
            <div className="grid4">
              {Object.entries(preview.v.counts)
                .filter(([k]) => !['prefs', 'acks', 'records'].includes(k))
                .map(([k, n]) => (
                  <div className="stat" key={k}>
                    <span className="v">{n}</span>
                    <span className="tiny muted">{k}</span>
                  </div>
                ))}
            </div>
            {preview.v.errors.map((e, i) => (
              <div key={i} className="warn-item error">
                {e}
              </div>
            ))}
            {preview.v.warnings.map((e, i) => (
              <div key={i} className="warn-item warning">
                {e}
              </div>
            ))}
            <BackupContentList payload={preview.payload} />
          </div>
        </Dialog>
      )}
    </div>
  );
}

function BackupContentList({ payload }: { payload: unknown }) {
  const data = (payload as { data?: Record<string, { name?: string; id: string; status?: string }[]> })?.data;
  if (!data) return null;
  const sections: [string, string][] = [
    ['classes', 'Classes'],
    ['abilities', 'Abilities'],
    ['passives', 'Passives'],
    ['weapons', 'Weapon sets'],
    ['builds', 'Player builds'],
    ['snapshots', 'Snapshots'],
  ];
  return (
    <div className="grid3">
      {sections.map(([k, l]) => (
        <div key={k} className="card">
          <h4>{l}</h4>
          <div className="small scroll" style={{ maxHeight: 140 }}>
            {(data[k] ?? []).slice(0, 200).map((x) => (
              <div key={x.id} className="ellipsis">
                {x.name ?? x.id}
              </div>
            ))}
            {(data[k] ?? []).length === 0 && <span className="faint">none</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
