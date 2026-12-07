/** Research dataset import with validation and change preview (DS-12 §19.1, DS-02). */
import { useEffect, useState } from 'react';
import { Upload } from 'lucide-react';
import { applyResearchImport, diffResearch, parseResearchArchive, validateResearch, type ParsedResearch, type ResearchDiff, type ResearchValidation } from '@/db/research';
import { Dialog, Badge } from '@/ui/components';
import { toast } from '@/ui/toast';
import { api } from '@/services/api';
import { safetyBackup } from '@/services/backup';
import { loadResearch } from '@/state/research';
import { getDb } from '@/db/db';

interface Stage {
  parsed: ParsedResearch;
  bytes: Uint8Array;
  validation: ResearchValidation;
  diff: ResearchDiff;
  ms: number;
}

export function ResearchImportButton({ label = 'Import research archive…', primary, incoming, onIncomingHandled }: { label?: string; primary?: boolean; incoming?: { bytes: Uint8Array; name: string } | null; onIncomingHandled?: () => void }) {
  const [stage, setStage] = useState<Stage | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async (bytes: Uint8Array, name: string) => {
    setBusy(true);
    try {
      const t0 = performance.now();
      const parsed = parseResearchArchive(bytes, name);
      const validation = validateResearch(parsed);
      const diff = await diffResearch(parsed);
      setStage({ parsed, bytes, validation, diff, ms: performance.now() - t0 });
    } catch (e) {
      toast(`Import rejected: ${(e as Error).message}`, 'danger');
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!incoming) return;
    void load(incoming.bytes, incoming.name).then(() => onIncomingHandled?.());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);
  const pick = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,.json';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      await load(new Uint8Array(await f.arrayBuffer()), f.name);
    };
    input.click();
  };
  const apply = async () => {
    if (!stage) return;
    setBusy(true);
    try {
      const hasData = await getDb().researchInfo.get('current');
      if (hasData) {
        const b = await safetyBackup('pre-import', `Before research import ${stage.parsed.sourceLabel}`);
        if (!b.ok) toast(`Pre-import backup failed (${b.error}). Research imports never modify your designs or annotations, so the import continues.`, 'warn');
      }
      const t0 = performance.now();
      const info = await applyResearchImport(stage.parsed);
      const ms = performance.now() - t0;
      if (stage.parsed.sourceLabel.toLowerCase().endsWith('.zip')) {
        try {
          await api.storeResearchArchive(stage.bytes, stage.parsed.sourceLabel);
        } catch (e) {
          toast(`Imported, but the archive copy for recovery could not be stored: ${(e as Error).message}`, 'warn');
        }
      }
      await loadResearch(true);
      await getDb().records.put({ id: `rec_${Date.now()}`, at: new Date().toISOString(), direction: 'import', kind: 'research', label: stage.parsed.sourceLabel, summary: `${info.recordCount} records (${stage.diff.added.length} new, ${stage.diff.changed.length} changed, ${stage.diff.removed.length} retired)`, counts: { records: info.recordCount, parseMs: Math.round(stage.ms), applyMs: Math.round(ms) } });
      toast(`Research imported: ${info.recordCount.toLocaleString()} records in ${Math.round(stage.ms + ms)} ms.`, 'ok');
      setStage(null);
    } catch (e) {
      toast(`Import failed and nothing was changed: ${(e as Error).message}`, 'danger');
    } finally {
      setBusy(false);
    }
  };
  const v = stage?.validation;
  return (
    <>
      <button className={primary ? 'primary' : ''} onClick={pick} disabled={busy}>
        <Upload size={14} /> {busy && !stage ? 'Reading…' : label}
      </button>
      {stage && v && (
        <Dialog
          title="Research import preview"
          onClose={() => setStage(null)}
          footer={
            <>
              <button onClick={() => setStage(null)}>Cancel</button>
              <button className="primary" disabled={!v.ok || busy} onClick={() => void apply()}>
                {busy ? 'Importing…' : 'Apply import'}
              </button>
            </>
          }
        >
          <div className="col">
            <div className="row">
              <strong>{stage.parsed.sourceLabel}</strong>
              {v.ok ? <Badge tone="ok">Valid</Badge> : <Badge tone="danger">Invalid</Badge>}
            </div>
            <div className="kv">
              <span className="k">Records</span>
              <span>
                {v.recordCount.toLocaleString()} ({Object.entries(v.bySource).map(([k, n]) => `${k} ${n}`).join(', ')}; {Object.entries(v.byKind).map(([k, n]) => `${k} ${n}`).join(', ')})
              </span>
              <span className="k">Mechanic families</span>
              <span>{v.familyCount}</span>
              <span className="k">Canonical tags</span>
              <span>{v.tagCount}</span>
              <span className="k">Verification conflicts</span>
              <span>{v.conflicts} (kept visible)</span>
              <span className="k">Unresolved references</span>
              <span>
                archetype/family {v.unresolvedArchetypeRefs}, tags {v.unknownTagRefs}, families {v.unknownFamilyRefs}
              </span>
              <span className="k">Unknown values stored as 0</span>
              <span>{v.unknownNumbersAsZero}</span>
              <span className="k">Ignored archive files</span>
              <span>
                {stage.parsed.ignoredFiles} (only data files are read; scripts are never executed){stage.parsed.unsafeFiles.length ? `; ${stage.parsed.unsafeFiles.length} unsafe paths skipped` : ''}
              </span>
            </div>
            <h4>Changes against the current library</h4>
            <div className="kv">
              <span className="k">New</span>
              <span>{stage.diff.added.length.toLocaleString()}</span>
              <span className="k">Changed</span>
              <span>{stage.diff.changed.length.toLocaleString()}</span>
              <span className="k">Removed / retired</span>
              <span>{stage.diff.removed.length.toLocaleString()} (kept as retired so references still resolve)</span>
              <span className="k">Unchanged</span>
              <span>{stage.diff.unchanged.toLocaleString()}</span>
              <span className="k">Annotations preserved</span>
              <span>
                {stage.diff.annotationsPreserved} ({stage.diff.annotationsOnRemoved} on retired records)
              </span>
              <span className="k">Design references to retired records</span>
              <span>{stage.diff.designRefsToRemoved}</span>
            </div>
            {v.duplicateIds.length > 0 && <div className="banner danger">Duplicate ids: {v.duplicateIds.slice(0, 5).join(', ')}</div>}
            {v.errors.length > 0 && (
              <div className="banner danger col" style={{ alignItems: 'flex-start' }}>
                <strong>{v.errors.length} invalid record(s)</strong>
                {v.errors.slice(0, 8).map((e, i) => (
                  <span key={i} className="small mono">
                    {e.id ?? '?'}: {e.message}
                  </span>
                ))}
              </div>
            )}
            <p className="small muted">The import is transactional: if anything fails, the current library stays as it is. Original research records are stored unchanged; your annotations are kept by research id.</p>
          </div>
        </Dialog>
      )}
    </>
  );
}
