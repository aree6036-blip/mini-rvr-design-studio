/** Export tab: class exports (live or snapshot), targeted balance updates and library exports. */
import { useEffect, useMemo, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { zipSync, strToU8 } from 'fflate';
import { useClasses, useSnapshots, useWorkspaceData, useAbilities, usePassives, useWeapons } from '@/state/data';
import { Badge, Checkbox, Empty, Field, Panel, Select, TextInput } from '@/ui/components';
import { attempt, toast } from '@/ui/toast';
import type { Snapshot } from '@/domain/types';
import {
  abilitiesCsv,
  balanceReportCsv,
  buildBalanceUpdate,
  buildBalanceUpdatePackage,
  buildEnvelope,
  buildModel,
  buildPackage,
  classBundleJson,
  classDesignMarkdown,
  defaultVersion,
  envelopeJson,
  historyFromSnapshots,
  jsonSchemaFiles,
  liveInput,
  passivesCsv,
  safeName,
  snapshotInput,
  weaponsCsv,
  type BalanceUpdate,
  type ExportInput,
} from '@/domain/export';
import { sha256Hex, type WorkspaceData } from '@/domain/snapshot';
import { stableStringify } from '@/domain/validation';
import { exportFileName, saveExport, type SavedExport } from './saveFile';

type Format = 'package' | 'json' | 'markdown' | 'pdf' | 'csv_abilities' | 'csv_passives' | 'csv_weapons' | 'csv_balance';
const FORMATS: { value: Format; label: string }[] = [
  { value: 'package', label: 'Implementation package (ZIP)' },
  { value: 'json', label: 'JSON (class and all dependencies)' },
  { value: 'markdown', label: 'Markdown (CLASS_DESIGN.md)' },
  { value: 'pdf', label: 'PDF design review' },
  { value: 'csv_abilities', label: 'CSV: abilities' },
  { value: 'csv_passives', label: 'CSV: passives' },
  { value: 'csv_weapons', label: 'CSV: weapons' },
  { value: 'csv_balance', label: 'CSV: balance report' },
];

const LIVE = 'live';

async function makeInput(classId: string, sourceId: string, ws: WorkspaceData, snaps: Snapshot[], version?: string): Promise<ExportInput> {
  const exportedAt = new Date().toISOString();
  const classSnaps = snaps.filter((s) => s.classId === classId);
  if (sourceId === LIVE) {
    const cls = ws.classes.find((c) => c.id === classId);
    if (!cls) throw new Error('Class not found.');
    return liveInput(cls, ws, { exportedAt, version: version || undefined, history: historyFromSnapshots(classSnaps) });
  }
  const s = snaps.find((x) => x.id === sourceId);
  if (!s) throw new Error('Snapshot not found.');
  return snapshotInput(s, { exportedAt, version: version || undefined, history: historyFromSnapshots(classSnaps.filter((x) => x.createdAt <= s.createdAt)) });
}

function ResultLine({ saved }: { saved: SavedExport | null }) {
  if (!saved) return null;
  return (
    <div className="banner ok small" role="status" data-testid="export-result" style={{ marginTop: 6 }}>
      {saved.where === 'service' ? (
        <span>
          Saved <strong>{saved.fileName}</strong> to <span className="mono">{saved.path}</span>
        </span>
      ) : (
        <span>
          Downloaded <strong>{saved.fileName}</strong> through the browser. {saved.note}
        </span>
      )}
    </div>
  );
}

export default function ExportTab() {
  const classes = useClasses().filter((c) => !c.archived);
  const snapshots = useSnapshots();
  const ws = useWorkspaceData();
  const [classId, setClassId] = useState('');
  const [sourceId, setSourceId] = useState(LIVE);
  const [format, setFormat] = useState<Format>('package');
  const [version, setVersion] = useState('');
  const [downloadOnly, setDownloadOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SavedExport | null>(null);

  useEffect(() => {
    if (!classId && classes[0]) setClassId(classes[0].id);
  }, [classes, classId]);
  const classSnaps = useMemo(() => snapshots.filter((s) => s.classId === classId), [snapshots, classId]);
  useEffect(() => {
    if (sourceId !== LIVE && !classSnaps.some((s) => s.id === sourceId)) setSourceId(LIVE);
  }, [classSnaps, sourceId]);
  const sourceOptions = [{ value: LIVE, label: 'Current working design' }, ...classSnaps.map((s) => ({ value: s.id, label: `Snapshot: ${s.name} (${s.createdAt.slice(0, 10)})${s.locked ? ' [approved]' : ''}` }))];
  const cls = classes.find((c) => c.id === classId);
  const defaultV = sourceId === LIVE ? (cls ? `${cls.revision}.0` : '1.0') : (() => { const s = classSnaps.find((x) => x.id === sourceId); return s ? defaultVersion(s.content) : '1.0'; })();

  const run = async () => {
    if (!ws || !cls) return;
    setBusy(true);
    setSaved(null);
    await attempt(async () => {
      const input = await makeInput(classId, sourceId, ws, snapshots, version.trim());
      const base = safeName(input.content.class.name);
      const tag = sourceId === LIVE ? `v${input.version}` : `v${input.version}-${safeName(input.source.label)}`;
      const common = { downloadOnly, label: `${input.content.class.name} (${input.source.label})`, counts: { abilities: input.content.abilities.length, passives: input.content.passives.length, weapons: input.content.weapons.length } };
      let out: SavedExport;
      switch (format) {
        case 'package': {
          const p = await buildPackage(input);
          out = await saveExport(p.fileName, p.zip, { ...common, kind: 'class package', summary: `Class implementation package, ${Object.keys(p.files).length} files, ${p.zip.length} bytes` });
          break;
        }
        case 'json':
          out = await saveExport(exportFileName(`${base}-${tag}`, 'json'), classBundleJson(input), { ...common, kind: 'class json', summary: 'Class JSON export (class and dependencies)' });
          break;
        case 'markdown':
          out = await saveExport(exportFileName(`${base}-${tag}-CLASS_DESIGN`, 'md'), classDesignMarkdown(buildModel(input)), { ...common, kind: 'class markdown', summary: 'CLASS_DESIGN.md' });
          break;
        case 'pdf': {
          const { classPdf } = await import('@/domain/export/pdf');
          out = await saveExport(exportFileName(`${base}-${tag}-design-review`, 'pdf'), classPdf(buildModel(input)), { ...common, kind: 'class pdf', summary: 'PDF design review' });
          break;
        }
        case 'csv_abilities': {
          const m = buildModel(input);
          out = await saveExport(exportFileName(`${base}-${tag}-abilities`, 'csv'), abilitiesCsv(input.content.abilities, (id) => m.abilities.get(id)?.approval ?? '', (id) => m.abilities.get(id)?.unknowns ?? []), { ...common, kind: 'class csv', summary: 'Abilities CSV' });
          break;
        }
        case 'csv_passives': {
          const m = buildModel(input);
          out = await saveExport(exportFileName(`${base}-${tag}-passives`, 'csv'), passivesCsv(input.content.passives, (id) => m.passives.get(id)?.approval ?? ''), { ...common, kind: 'class csv', summary: 'Passives CSV' });
          break;
        }
        case 'csv_weapons': {
          const m = buildModel(input);
          out = await saveExport(exportFileName(`${base}-${tag}-weapons`, 'csv'), weaponsCsv(input.content.weapons, m.nameOf, (id) => m.weapons.get(id)?.approval ?? ''), { ...common, kind: 'class csv', summary: 'Weapons CSV' });
          break;
        }
        case 'csv_balance':
          out = await saveExport(exportFileName(`${base}-${tag}-balance_report`, 'csv'), balanceReportCsv(input), { ...common, kind: 'class csv', summary: 'Balance report CSV' });
          break;
      }
      setSaved(out);
      toast(out.where === 'service' ? `Saved ${out.fileName}` : `Downloaded ${out.fileName}`, 'ok');
    });
    setBusy(false);
  };

  if (!ws) return <p className="muted">Loading…</p>;
  return (
    <div className="col" style={{ gap: 12 }}>
      <Panel title="Class export">
        {classes.length === 0 ? (
          <Empty title="No classes yet">Create a class in the Class Builder to export it. Library exports (below) work without a class.</Empty>
        ) : (
          <div className="col">
            <div className="row" style={{ alignItems: 'flex-end' }}>
              <Field label="Class">
                <Select ariaLabel="Class to export" value={classId} onChange={(v) => { setClassId(v); setSourceId(LIVE); setSaved(null); }} options={classes.map((c) => ({ value: c.id, label: c.name }))} />
              </Field>
              <Field label="Source" hint="Snapshots are immutable stored versions">
                <Select ariaLabel="Export source" value={sourceId} onChange={(v) => { setSourceId(v); setSaved(null); }} options={sourceOptions} />
              </Field>
              <Field label="Format">
                <Select<Format> ariaLabel="Export format" value={format} onChange={(v) => { setFormat(v); setSaved(null); }} options={FORMATS} />
              </Field>
              {format === 'package' && (
                <Field label="Package version" hint={`Folder name: <Class>-v<version>; default ${defaultV}`}>
                  <TextInput ariaLabel="Package version" value={version} onChange={setVersion} placeholder={defaultV} />
                </Field>
              )}
            </div>
            <div className="row">
              <Checkbox checked={downloadOnly} onChange={setDownloadOnly} label="Download through the browser instead of saving to the service exports folder" />
            </div>
            <div className="row">
              <button className="primary" onClick={() => void run()} disabled={busy}>
                <Download size={14} /> {busy ? 'Exporting…' : 'Export'}
              </button>
              <span className="small muted">
                {sourceId === LIVE ? 'Exports the current working design.' : 'Exports exactly the values stored in the snapshot.'} Unknown values are exported as unknown, never zero.
              </span>
            </div>
            <ResultLine saved={saved} />
          </div>
        )}
      </Panel>

      <BalanceUpdatePanel classId={classId} ws={ws} snapshots={snapshots} sourceOptions={sourceOptions} downloadOnly={downloadOnly} />
      <LibraryPanel downloadOnly={downloadOnly} />
    </div>
  );
}

function BalanceUpdatePanel({ classId, ws, snapshots, sourceOptions, downloadOnly }: { classId: string; ws: WorkspaceData; snapshots: Snapshot[]; sourceOptions: { value: string; label: string }[]; downloadOnly: boolean }) {
  const snaps = snapshots.filter((s) => s.classId === classId);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState(LIVE);
  const [update, setUpdate] = useState<BalanceUpdate | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedExport | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (snaps.length && (!from || !snaps.some((s) => s.id === from) && from !== LIVE)) setFrom(snaps[snaps.length - 1]!.id);
    if (!snaps.length) setFrom('');
    if (to !== LIVE && !snaps.some((s) => s.id === to)) setTo(LIVE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [classId, snaps.length]);

  useEffect(() => {
    let cancelled = false;
    setUpdate(null);
    setProblem(null);
    setSaved(null);
    if (!classId || !from) return;
    if (from === to) {
      setProblem('Choose two different versions.');
      return;
    }
    void (async () => {
      try {
        const a = await makeInput(classId, from, ws, snapshots);
        const b = await makeInput(classId, to, ws, snapshots);
        const u = await buildBalanceUpdate(a, b);
        if (!cancelled) setUpdate(u);
      } catch (e) {
        if (!cancelled) setProblem((e as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [classId, from, to, ws, snapshots]);

  const save = async (asZip: boolean) => {
    if (!update) return;
    setBusy(true);
    await attempt(async () => {
      const name = `${safeName(update.to.content.class.name)}-balance-update`;
      const counts = { changes: update.data.changes.length, abilities: update.data.affected.abilityIds.length };
      const label = `${update.to.content.class.name}: ${update.from.source.label} to ${update.to.source.label}`;
      const out = asZip
        ? await (async () => {
            const p = await buildBalanceUpdatePackage(update.from, update.to);
            return saveExport(p.fileName, p.zip, { downloadOnly, kind: 'balance update', label, summary: `Balance update ZIP, ${counts.changes} change(s)`, counts });
          })()
        : await saveExport(exportFileName(name, 'md'), update.markdown, { downloadOnly, kind: 'balance update', label, summary: `Balance update markdown, ${counts.changes} change(s)`, counts });
      setSaved(out);
      toast(`Saved ${out.fileName}`, 'ok');
    });
    setBusy(false);
  };
  const opts = (excl?: string) => sourceOptions.filter((o) => o.value !== excl);
  return (
    <Panel title="Balance update (difference between two versions)">
      {!classId ? (
        <Empty title="Choose a class first" />
      ) : snaps.length === 0 ? (
        <Empty icon={<FileText size={20} />} title="No snapshots for this class yet">A balance update compares two versions. Create a snapshot in Versions, then compare it with the current design or another snapshot here.</Empty>
      ) : (
        <div className="col">
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <Field label="Previous version">
              <Select ariaLabel="Balance update from" value={from} onChange={setFrom} options={opts()} />
            </Field>
            <Field label="New version">
              <Select ariaLabel="Balance update to" value={to} onChange={setTo} options={opts()} />
            </Field>
          </div>
          {problem && <div className="banner warn small">{problem}</div>}
          {update && (
            <>
              <div className="row small">
                <Badge tone={update.data.changes.length ? 'accent' : 'ok'}>{update.data.changes.length} changed propert{update.data.changes.length === 1 ? 'y' : 'ies'}</Badge>
                <span className="muted">Affected abilities: {update.data.affected.abilityIds.length}; passives: {update.data.affected.passiveIds.length}; regression tests: {update.data.regressionTests.length}</span>
              </div>
              {update.data.changes.length > 0 && (
                <div style={{ overflow: 'auto', maxHeight: 260 }}>
                  <table className="dt compact" aria-label="Balance update changes">
                    <thead>
                      <tr>
                        <th scope="col">Entity</th>
                        <th scope="col">Property</th>
                        <th scope="col">Previous</th>
                        <th scope="col">New</th>
                      </tr>
                    </thead>
                    <tbody>
                      {update.data.changes.slice(0, 80).map((c, i) => (
                        <tr key={i}>
                          <td>
                            {c.entityKind} {c.entityName}
                          </td>
                          <td className="mono">{c.label}</td>
                          <td>{c.beforeDisplay}</td>
                          <td>{c.afterDisplay}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="row">
                <button className="primary" disabled={busy} onClick={() => void save(true)}>
                  <Download size={14} /> Export balance update (ZIP)
                </button>
                <button disabled={busy} onClick={() => void save(false)}>
                  <FileText size={14} /> Export balance update (Markdown)
                </button>
              </div>
            </>
          )}
          <ResultLine saved={saved} />
        </div>
      )}
    </Panel>
  );
}

function LibraryPanel({ downloadOnly }: { downloadOnly: boolean }) {
  const abilities = useAbilities();
  const passives = usePassives();
  const weapons = useWeapons();
  const ws = useWorkspaceData();
  const [saved, setSaved] = useState<SavedExport | null>(null);
  const go = async (what: string, fn: () => Promise<[string, Uint8Array | string]>, count: number) => {
    await attempt(async () => {
      const [name, data] = await fn();
      const out = await saveExport(name, data, { downloadOnly, kind: `library ${what}`, label: what, summary: `Library export: ${what}`, counts: { records: count } });
      setSaved(out);
      toast(`Saved ${out.fileName}`, 'ok');
    });
  };
  const env = async (kind: 'abilities' | 'passives' | 'weapons', data: unknown) =>
    envelopeJson(buildEnvelope(kind, data, { classId: null, snapshotId: null, contentHash: await sha256Hex(stableStringify(data)) }, new Date().toISOString()));
  const nameOf = (id: string) => [...abilities, ...passives, ...weapons].find((x) => x.id === id)?.name ?? id;
  return (
    <Panel title="Library exports (all abilities, passives and weapon sets)">
      <div className="col">
        <div className="small muted">
          {abilities.length} abilities, {passives.length} passives, {weapons.length} weapon sets (including archived). Drafts are exported with their status.
        </div>
        <div className="row">
          <button onClick={() => void go('abilities JSON', async () => ['mini-rvr-abilities.json', await env('abilities', { abilities })], abilities.length)} disabled={!abilities.length}>
            Abilities JSON
          </button>
          <button onClick={() => void go('abilities CSV', async () => ['mini-rvr-abilities.csv', abilitiesCsv(abilities)], abilities.length)} disabled={!abilities.length}>
            Abilities CSV
          </button>
          <button onClick={() => void go('passives JSON', async () => ['mini-rvr-passives.json', await env('passives', { passives })], passives.length)} disabled={!passives.length}>
            Passives JSON
          </button>
          <button onClick={() => void go('passives CSV', async () => ['mini-rvr-passives.csv', passivesCsv(passives)], passives.length)} disabled={!passives.length}>
            Passives CSV
          </button>
          <button onClick={() => void go('weapons JSON', async () => ['mini-rvr-weapons.json', await env('weapons', { weapons })], weapons.length)} disabled={!weapons.length}>
            Weapons JSON
          </button>
          <button onClick={() => void go('weapons CSV', async () => ['mini-rvr-weapons.csv', weaponsCsv(weapons, nameOf)], weapons.length)} disabled={!weapons.length}>
            Weapons CSV
          </button>
          <button
            onClick={() =>
              void go('JSON Schemas', async () => {
                const files = jsonSchemaFiles();
                const tree: Record<string, Uint8Array> = {};
                for (const [n, t] of Object.entries(files)) tree[`mini-rvr-schemas/${n}`] = strToU8(t);
                return ['mini-rvr-json-schemas.zip', zipSync(tree)];
              }, 8)
            }
          >
            JSON Schemas (ZIP)
          </button>
          <button
            disabled={!ws}
            onClick={() =>
              void go('balance configuration', async () => {
                const data = { rules: ws!.rules, scenarios: ws!.scenarios, balanceTargets: ws!.targets };
                return ['mini-rvr-balance-config.json', envelopeJson(buildEnvelope('balance_config', data, { classId: null, snapshotId: null, contentHash: await sha256Hex(stableStringify(data)) }, new Date().toISOString()))];
              }, 3)
            }
          >
            Balance configuration JSON
          </button>
        </div>
        <ResultLine saved={saved} />
      </div>
    </Panel>
  );
}
