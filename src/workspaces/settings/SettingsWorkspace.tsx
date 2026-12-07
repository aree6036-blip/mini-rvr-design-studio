import { useEffect, useState } from 'react';
import { Field, Panel, Select } from '@/ui/components';
import { setPrefValue, usePrefs } from '@/state/prefs';
import { SHORTCUT_HELP } from '@/state/shortcuts';
import { useResearchInfo } from '@/state/data';
import { api, type ServiceStatus } from '@/services/api';
import { APP_SCHEMA_VERSION } from '@/domain/types';
import { SamplePanel } from './SamplePanel';
import { ResearchImportButton } from '../transfer/ResearchImport';

export default function SettingsWorkspace() {
  const prefs = usePrefs();
  const info = useResearchInfo();
  const [svc, setSvc] = useState<ServiceStatus | null>(null);
  useEffect(() => {
    api.status().then(setSvc, () => setSvc(null));
  }, []);
  return (
    <div className="workspace">
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      <div className="grid2" style={{ alignItems: 'start' }}>
        <div className="col">
          <Panel title="Appearance">
            <div className="grid2">
              <Field label="Theme">
                <Select ariaLabel="Theme" value={prefs.theme} options={[{ value: 'dark', label: 'Dark charcoal' }, { value: 'light', label: 'Light' }]} onChange={(v) => setPrefValue('theme', v)} />
              </Field>
              <Field label="Text size">
                <Select
                  ariaLabel="Text size"
                  value={String(prefs.textSize)}
                  options={['12', '13', '14', '15', '16'].map((v) => ({ value: v, label: `${v} px${v === '13' ? ' (default)' : ''}` }))}
                  onChange={(v) => setPrefValue('textSize', Number(v))}
                />
              </Field>
            </div>
          </Panel>
          <Panel title="Research dataset">
            {info ? (
              <div className="kv">
                <span className="k">Dataset</span>
                <span>{info.name}</span>
                <span className="k">Records</span>
                <span>{info.recordCount.toLocaleString()}</span>
                <span className="k">Schema</span>
                <span>{info.schemaVersion}</span>
                <span className="k">Generated</span>
                <span>{info.generatedAt}</span>
                <span className="k">GW2 build</span>
                <span>{info.gw2Build ?? 'n/a'}</span>
                <span className="k">Imported</span>
                <span>{new Date(info.importedAt).toLocaleString()}</span>
                <span className="k">Source file</span>
                <span>{info.sourceLabel}</span>
                <span className="k">SHA-256</span>
                <span className="mono tiny">{info.contentHash}</span>
              </div>
            ) : (
              <p className="muted">No research dataset imported.</p>
            )}
            <div className="row" style={{ marginTop: 8 }}>
              <ResearchImportButton label={info ? 'Import updated research…' : 'Import research archive…'} />
            </div>
          </Panel>
          <SamplePanel />
          <Panel title="About">
            <div className="kv">
              <span className="k">Application</span>
              <span>Mini RvR Design Studio 1.0.0</span>
              <span className="k">Data schema</span>
              <span>v{APP_SCHEMA_VERSION}</span>
              <span className="k">Local service</span>
              <span>{svc ? `online (${svc.version}, Node ${svc.node}, ${svc.platform})` : 'offline'}</span>
              <span className="k">Address</span>
              <span className="mono small">{window.location.origin}</span>
              <span className="k">Data folder</span>
              <span className="mono small">{svc?.dataDir ?? '—'}</span>
            </div>
            <p className="tiny faint" style={{ marginTop: 6 }}>
              Runs entirely on this PC. No accounts, cloud services or external network calls.
            </p>
          </Panel>
        </div>
        <Panel title="Keyboard shortcuts">
          <table className="dt">
            <tbody>
              {SHORTCUT_HELP.map(([k, d]) => (
                <tr key={k}>
                  <td className="nowrap">
                    <kbd>{k}</kbd>
                  </td>
                  <td>{d}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="tiny faint" style={{ marginTop: 6 }}>
            Shortcuts other than Ctrl+S, Ctrl+K and Escape are ignored while typing, so text fields keep normal browser editing.
          </p>
        </Panel>
      </div>
    </div>
  );
}
