/** Import tab: safe parse, preview (new / changed / conflicts / missing / invalid), per-record choices, apply. */
import { useRef, useState } from 'react';
import { FileUp, GitCompare } from 'lucide-react';
import { getDb } from '@/db/db';
import { applyImport, buildImportPreview, choiceProblems, parseImportFile, type ImportChoice, type ImportPlan, type ImportPreview } from '@/db/transferImport';
import { restoreWorkspace, validateBackup, type BackupPayload, type BackupValidation } from '@/db/workspace';
import { display } from '@/domain/export';
import { newId, nowIso } from '@/domain/ids';
import { Badge, Dialog, Panel, Select, confirmAction } from '@/ui/components';
import { toast } from '@/ui/toast';
import { ResearchImportButton } from './ResearchImport';
import { ensurePreImportBackup } from './preImportBackup';

const CHOICE_LABEL: Record<ImportChoice, string> = { skip: 'Skip', update: 'Update existing', variant: 'Create independent variant', create: 'Import as new' };
const STATE_TONE = { new: 'ok', unchanged: undefined, changed: 'accent', conflict: 'warn' } as const;
const STATE_LABEL = { new: 'New', unchanged: 'Unchanged', changed: 'Changed', conflict: 'Conflict' } as const;

export default function ImportTab() {
  const [file, setFile] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [backup, setBackup] = useState<{ raw: unknown; v: BackupValidation; name: string } | null>(null);
  const [research, setResearch] = useState<{ bytes: Uint8Array; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [compare, setCompare] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const reset = () => {
    setPreview(null);
    setBackup(null);
    setError(null);
    setResult(null);
  };

  const load = async (f: File) => {
    reset();
    setFile(f.name);
    setBusy(true);
    try {
      const parsed = await parseImportFile(new Uint8Array(await f.arrayBuffer()), f.name);
      if (parsed.kind === 'research') setResearch({ bytes: parsed.bytes!, name: f.name });
      else if (parsed.kind === 'backup') setBackup({ raw: parsed.backup, v: await validateBackup(parsed.backup), name: f.name });
      else setPreview(await buildImportPreview(parsed));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const setChoice = (key: string, choice: ImportChoice) => setPreview((p) => (p ? { ...p, plans: p.plans.map((x) => (x.key === key ? { ...x, choice } : x)) } : p));
  const problems = preview ? choiceProblems(preview) : [];
  const active = preview?.plans.filter((p) => p.choice !== 'skip').length ?? 0;

  const apply = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      if (!(await ensurePreImportBackup(`Before importing ${preview.parsed.fileName}`))) return;
      const r = await applyImport(preview);
      const msg = `Imported ${r.created} new, ${r.updated} updated, ${r.variants} variant(s); ${r.skipped} skipped. Ctrl+Z undoes the whole import.`;
      setResult(msg);
      toast(msg, 'ok');
      setPreview(null);
    } catch (e) {
      toast(`Import failed and nothing was changed: ${(e as Error).message}`, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    if (!backup) return;
    if (!(await confirmAction('Restore this backup?', 'Your current workspace is backed up first, then replaced by this backup. Research data is not changed.', 'Restore', true))) return;
    setBusy(true);
    try {
      if (!(await ensurePreImportBackup(`Before restoring ${backup.name}`))) return;
      await restoreWorkspace(backup.raw as BackupPayload);
      await getDb().records.put({ id: newId('rec'), at: nowIso(), direction: 'import', kind: 'backup', label: backup.name, summary: `Complete project backup restored (${Object.values(backup.v.counts).reduce((a, b) => a + b, 0)} records)`, counts: backup.v.counts });
      setResult('Backup restored.');
      toast('Backup restored.', 'ok');
      setBackup(null);
    } catch (e) {
      toast(`Restore failed and the workspace was not changed: ${(e as Error).message}`, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const counts = preview
    ? {
        new: preview.plans.filter((p) => p.state === 'new').length,
        changed: preview.plans.filter((p) => p.state === 'changed').length,
        conflict: preview.plans.filter((p) => p.state === 'conflict').length,
        unchanged: preview.plans.filter((p) => p.state === 'unchanged').length,
        missing: preview.plans.filter((p) => p.missingDeps.length).length,
        invalid: preview.invalid.length,
      }
    : null;
  const cmp = preview?.plans.find((p) => p.key === compare) ?? null;

  return (
    <div className="col" style={{ gap: 12 }}>
      <Panel title="Import a file">
        <div className="col">
          <div
            className={`xfer-drop ${over ? 'over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              const f = e.dataTransfer.files[0];
              if (f) void load(f);
            }}
          >
            <FileUp size={22} />
            <div>
              Drop a file here, or{' '}
              <button onClick={() => input.current?.click()} disabled={busy}>
                Choose file…
              </button>
              <input
                ref={input}
                type="file"
                aria-label="Import file"
                accept=".json,.zip"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void load(f);
                }}
              />
            </div>
            <div className="small muted">Accepted: class implementation package (ZIP), JSON exports of classes, abilities, passives, weapons and balance configurations, complete project backups, research archives. Nothing is changed until you apply.</div>
          </div>
          {file && <div className="small">File: <span className="mono">{file}</span></div>}
          {error && (
            <div className="banner danger" role="alert">
              Import rejected: {error}
            </div>
          )}
          {result && (
            <div className="banner ok" role="status" data-testid="import-result">
              {result}
            </div>
          )}
          {research && (
            <div className="banner info small">
              This is a research archive. The research import preview opens next (research records are never mixed with Mini RvR designs).
            </div>
          )}
        </div>
      </Panel>

      {backup && (
        <Panel title="Complete project backup">
          <div className="col">
            <div className="row">
              {backup.v.ok ? <Badge tone="ok">Valid</Badge> : <Badge tone="danger">Invalid</Badge>}
              <span className="small muted">
                Made {backup.v.createdAt ?? 'unknown'} ({backup.v.kind ?? 'unknown kind'}); {Object.entries(backup.v.counts).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join(', ') || 'no records'}
              </span>
            </div>
            {backup.v.errors.map((e, i) => (
              <div key={i} className="banner danger small">{e}</div>
            ))}
            {backup.v.warnings.map((e, i) => (
              <div key={i} className="banner warn small">{e}</div>
            ))}
            <div className="small muted">Restoring replaces all designs in this workspace with the backup in one transaction. The current workspace is backed up first.</div>
            <div className="row">
              <button className="primary" disabled={!backup.v.ok || busy} onClick={() => void restore()}>
                Restore this backup…
              </button>
              <button onClick={reset}>Cancel</button>
            </div>
          </div>
        </Panel>
      )}

      {preview && counts && (
        <Panel title={`Preview: ${preview.parsed.origin}`}>
          <div className="col">
            <div className="row small" aria-label="Import summary">
              <Badge tone="ok">{counts.new} new</Badge>
              <Badge tone="accent">{counts.changed} changed</Badge>
              <Badge tone="warn">{counts.conflict} conflict(s)</Badge>
              <Badge>{counts.unchanged} unchanged</Badge>
              <Badge tone={counts.missing ? 'danger' : undefined}>{counts.missing} missing dependencies</Badge>
              <Badge tone={counts.invalid ? 'danger' : undefined}>{counts.invalid} invalid</Badge>
            </div>
            {preview.warnings.map((w, i) => (
              <div key={i} className="banner warn small">{w}</div>
            ))}
            {preview.invalid.length > 0 && (
              <div className="banner danger small col" style={{ alignItems: 'flex-start' }} aria-label="Invalid records">
                <strong>{preview.invalid.length} invalid record(s) will not be imported</strong>
                {preview.invalid.slice(0, 8).map((e, i) => (
                  <span key={i} className="mono">
                    {e.table} {e.id ?? '?'}: {e.message}
                  </span>
                ))}
              </div>
            )}
            {preview.plans.length === 0 ? (
              <p className="muted">The file contains no valid records.</p>
            ) : (
              <div style={{ overflow: 'auto', maxHeight: 420 }}>
                <table className="dt compact" aria-label="Import preview">
                  <thead>
                    <tr>
                      <th scope="col">Type</th>
                      <th scope="col">Name</th>
                      <th scope="col">State</th>
                      <th scope="col">Details</th>
                      <th scope="col">Action</th>
                      <th scope="col"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.plans.map((p) => (
                      <tr key={p.key}>
                        <td>{p.entityKind}</td>
                        <td>
                          {p.name}
                          <div className="mono small faint">{p.id}</div>
                        </td>
                        <td>
                          <Badge tone={STATE_TONE[p.state]}>{STATE_LABEL[p.state]}</Badge>
                        </td>
                        <td className="small">
                          {p.reasons.map((r, i) => (
                            <div key={i}>{r}</div>
                          ))}
                          {p.softMissing.length > 0 && <div className="muted">Inactive references: {p.softMissing.join(', ')}</div>}
                          {p.state === 'changed' && <div className="muted">{p.diff.length} property difference(s)</div>}
                        </td>
                        <td>
                          <Select<ImportChoice> ariaLabel={`Action for ${p.entityKind} ${p.name}`} value={p.choice} onChange={(v) => setChoice(p.key, v)} options={p.allowed.map((c) => ({ value: c, label: CHOICE_LABEL[c] }))} />
                        </td>
                        <td>
                          {p.local && (
                            <button className="small" onClick={() => setCompare(p.key)}>
                              <GitCompare size={12} /> Compare
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {problems.map((x, i) => (
              <div key={i} className="banner danger small" role="alert">{x}</div>
            ))}
            <div className="small muted">Applying runs in one transaction after a pre-import backup: if anything fails nothing changes. Approved (locked) records are never overwritten; create a variant instead.</div>
            <div className="row">
              <button className="primary" disabled={busy || active === 0 || problems.length > 0} onClick={() => void apply()}>
                {busy ? 'Importing…' : `Apply import (${active} record${active === 1 ? '' : 's'})`}
              </button>
              <button onClick={reset} disabled={busy}>
                Cancel
              </button>
            </div>
          </div>
        </Panel>
      )}

      {cmp && <CompareDialog plan={cmp} onClose={() => setCompare(null)} onChoose={(c) => { setChoice(cmp.key, c); setCompare(null); }} />}

      <Panel title="Research archive">
        <div className="row">
          <ResearchImportButton label="Import research archive…" incoming={research} onIncomingHandled={() => setResearch(null)} />
          <span className="small muted">Original research archive or an updated version: validated, previewed (new / changed / retired), annotations and design references are preserved.</span>
        </div>
      </Panel>
    </div>
  );
}

function CompareDialog({ plan, onClose, onChoose }: { plan: ImportPlan; onClose: () => void; onChoose: (c: ImportChoice) => void }) {
  return (
    <Dialog
      wide
      title={`Compare: ${plan.entityKind} ${plan.name}`}
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose}>Close</button>
          <button onClick={() => onChoose('skip')}>Keep local (skip)</button>
          <button onClick={() => onChoose('variant')} disabled={!plan.allowed.includes('variant')}>
            Create independent variant
          </button>
          <button className="primary" onClick={() => onChoose('update')} disabled={!plan.allowed.includes('update')} title={plan.lockedLocal ? 'The local record is approved and locked' : undefined}>
            Use imported (update)
          </button>
        </>
      }
    >
      <div className="col">
        <div className="small muted">
          Local revision {String(plan.local?.revision ?? '?')} ({String(plan.local?.status ?? '')}) against imported revision {String(plan.incoming.revision ?? '?')} ({String(plan.incoming.status ?? '')}).
          {plan.lockedLocal && ' The local record is approved and cannot be overwritten.'}
        </div>
        {plan.diff.length === 0 ? (
          <p>The records have identical content (only revision or timestamps may differ).</p>
        ) : (
          <div style={{ overflow: 'auto', maxHeight: '55vh' }}>
            <table className="dt compact" aria-label="Property differences">
              <thead>
                <tr>
                  <th scope="col">Property</th>
                  <th scope="col">Local (this workspace)</th>
                  <th scope="col">Imported</th>
                </tr>
              </thead>
              <tbody>
                {plan.diff.map((d, i) => (
                  <tr key={i}>
                    <td className="mono">{d.path}</td>
                    <td>{display(d.before)}</td>
                    <td>{display(d.after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Dialog>
  );
}
