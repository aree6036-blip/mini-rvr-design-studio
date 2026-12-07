import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { DesignWarning } from '@/domain/validation';
import { warningKey } from '@/domain/validation';
import type { WarningAcknowledgement } from '@/domain/types';
import { acknowledgeWarning, reopenWarning } from '@/db/balanceOps';
import { Badge, Dialog, Empty, Select } from '@/ui/components';
import { attempt, toast } from '@/ui/toast';
import { Note } from './shared';

const ROUTES: Record<DesignWarning['entityKind'], string> = { ability: '/abilities/', passive: '/passives/', class: '/classes/', weapon: '/weapons/', build: '/builds/' };
const TONE = { error: 'danger', warning: 'warn', info: 'info' } as const;

type Sev = 'all' | 'error' | 'warning' | 'info';

export function WarningsTab({ open, acknowledged, nameOf }: { open: DesignWarning[]; acknowledged: { warning: DesignWarning; ack: WarningAcknowledgement }[]; nameOf: (w: DesignWarning) => string }) {
  const [sev, setSev] = useState<Sev>('all');
  const [dlg, setDlg] = useState<{ w: DesignWarning; state: 'acknowledged' | 'dismissed' } | null>(null);
  const [text, setText] = useState('');
  const shown = open.filter((w) => sev === 'all' || w.severity === sev);
  const close = () => {
    setDlg(null);
    setText('');
  };
  const submit = async () => {
    if (!dlg) return;
    if (dlg.state === 'acknowledged' && !text.trim()) return toast('A justification is required to acknowledge a warning.', 'warn');
    const ok = await attempt(() => acknowledgeWarning(dlg.w, dlg.state, text));
    if (ok) {
      toast(dlg.state === 'dismissed' ? 'Warning dismissed' : 'Warning acknowledged', 'ok');
      close();
    }
  };
  const Item = ({ w, extra }: { w: DesignWarning; extra: React.ReactNode }) => (
    <div className={`warn-item ${w.severity}`} data-warning-key={warningKey(w)}>
      <div className="row nowrap" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="small">{w.message}</div>
          <div className="tiny faint">
            <Badge tone={TONE[w.severity]}>{w.severity}</Badge> {w.entityKind}{' '}
            <Link to={`${ROUTES[w.entityKind]}${w.entityId}`}>{nameOf(w)}</Link> · {w.code}
          </div>
        </div>
        {extra}
      </div>
    </div>
  );
  return (
    <div className="col" style={{ gap: 8 }}>
      <Note>
        Acknowledge or dismiss a warning with a justification. It re-opens automatically when its inputs change (the stored input hash no longer matches); you can also re-open it manually. Balance targets are checked automatically on modified values.
      </Note>
      <div className="row">
        <h4>Open warnings ({open.length})</h4>
        <div className="spacer" />
        <Select
          ariaLabel="Severity filter"
          value={sev}
          onChange={(v) => setSev(v as Sev)}
          options={[
            { value: 'all', label: 'All severities' },
            { value: 'error', label: 'Errors' },
            { value: 'warning', label: 'Warnings' },
            { value: 'info', label: 'Info' },
          ]}
        />
      </div>
      <div className="col" style={{ gap: 4 }} aria-label="Open warnings">
        {shown.length === 0 && <Empty title="No open warnings">{open.length ? 'Nothing matches the filter.' : 'Nothing to review for this subject under the current inputs.'}</Empty>}
        {shown.map((w) => (
          <Item
            key={warningKey(w)}
            w={w}
            extra={
              <span className="row nowrap" style={{ gap: 4 }}>
                <button className="small" onClick={() => setDlg({ w, state: 'acknowledged' })}>Acknowledge…</button>
                <button className="small" onClick={() => setDlg({ w, state: 'dismissed' })}>Dismiss…</button>
              </span>
            }
          />
        ))}
      </div>
      <h4>Acknowledged and dismissed ({acknowledged.length})</h4>
      <div className="col" style={{ gap: 4 }} aria-label="Acknowledged warnings">
        {acknowledged.length === 0 && <div className="small faint">None.</div>}
        {acknowledged.map(({ warning: w, ack }) => (
          <Item
            key={warningKey(w)}
            w={w}
            extra={
              <div className="col" style={{ gap: 2, alignItems: 'flex-end', maxWidth: 320 }}>
                <div className="tiny" style={{ textAlign: 'right' }}>
                  <Badge>{ack.state}</Badge> {ack.at.slice(0, 10)}
                  <div>{ack.justification || <span className="faint">(no justification)</span>}</div>
                </div>
                <button className="small" onClick={() => void attempt(() => reopenWarning(warningKey(w)))}>Re-open</button>
              </div>
            }
          />
        ))}
      </div>
      {dlg && (
        <Dialog
          title={dlg.state === 'dismissed' ? 'Dismiss warning' : 'Acknowledge warning'}
          onClose={close}
          footer={
            <>
              <button onClick={close}>Cancel</button>
              <button className="primary" disabled={dlg.state === 'acknowledged' && !text.trim()} onClick={() => void submit()}>
                {dlg.state === 'dismissed' ? 'Dismiss' : 'Acknowledge'}
              </button>
            </>
          }
        >
          <div className="col" style={{ gap: 6 }}>
            <div className="small">{dlg.w.message}</div>
            <label className="small">
              Justification {dlg.state === 'dismissed' ? '(optional)' : '(required)'}
            </label>
            <textarea aria-label="Justification" value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="Why is this acceptable?" />
            <div className="tiny faint">The warning re-opens if the inputs it depends on change.</div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
