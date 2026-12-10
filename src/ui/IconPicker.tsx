/** Class / mastery icon picker (ICON-03): searchable radio grid over the trusted registry. */
import { useMemo, useRef, useState } from 'react';
import { ENTITY_ICONS, ICON_SOURCE_LABEL, entityIconDef, type EntityIconDef, type EntityIconKind, type ResolvedIcon } from '@/domain/entityIcons';
import { Dialog, SearchBox } from './components';
import { EntityIconTile } from './EntityIconTile';

export function IconPicker({ kind, entityName, current, suggestedKey, disabled, onSelect, onReset, onClose }: {
  kind: EntityIconKind;
  entityName: string;
  current: ResolvedIcon;
  suggestedKey: string | null;
  disabled?: boolean;
  /** Store this icon id. */
  onSelect: (iconId: string) => void;
  /** Remove the explicit icon (back to the suggested default). */
  onReset: () => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const grid = useRef<HTMLDivElement>(null);
  const s = q.trim().toLowerCase();
  const match = (i: EntityIconDef) => !s || [i.label, i.className, i.theme, i.concept, i.designStatus].some((t) => t.toLowerCase().includes(s));
  const groups = useMemo(
    () => [
      { title: 'Class icons', kind: 'class' as const, icons: ENTITY_ICONS.filter((i) => i.kind === 'class' && match(i)) },
      { title: 'Mastery icons', kind: 'mastery' as const, icons: ENTITY_ICONS.filter((i) => i.kind === 'mastery' && match(i)) },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s],
  );
  const visible = groups.flatMap((g) => g.icons);
  const selected = current.source === 'assigned' ? current.iconId : null;
  const assigned = current.source === 'assigned' || current.source === 'unknown_assigned';
  const focusable = visible.find((i) => i.key === selected)?.key ?? visible[0]?.key;
  const move = (e: React.KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = visible[(i + step + visible.length) % visible.length];
    grid.current?.querySelector<HTMLElement>(`[data-key="${next?.key}"]`)?.focus();
  };
  const cur = entityIconDef(current.iconId);
  return (
    <Dialog
      wide
      title={`Choose ${kind} icon for ${entityName || kind}`}
      onClose={onClose}
      footer={
        <>
          {!assigned && suggestedKey && (
            <button disabled={disabled} onClick={() => { onSelect(suggestedKey); onClose(); }} title="Save the suggested icon as this entity's explicit icon">
              Use suggested
            </button>
          )}
          <button disabled={disabled || !assigned} onClick={() => { onReset(); onClose(); }} title="Remove the explicit icon so the suggested default is shown again">
            Reset to default
          </button>
          <button onClick={onClose}>Close</button>
        </>
      }
    >
      <div className="small" role="status">
        Current: <strong>{cur?.label ?? 'generic fallback'}</strong> <span className="faint">({ICON_SOURCE_LABEL[current.source]})</span>
        {current.source === 'unknown_assigned' && <span className="faint"> Stored id "{current.iconId}" is kept until you choose another icon or reset.</span>}
        {current.source === 'suggested' && <span className="faint"> Not saved: the suggestion follows the archetype{kind === 'mastery' ? ' and path name' : ''}.</span>}
      </div>
      <div className="row" role="group" aria-label="Current icon at small sizes" style={{ gap: 8, margin: '6px 0', alignItems: 'flex-end' }}>
        <span className="tiny faint">Sizes</span>
        {[16, 20, 24, 32, 40].map((px) => (
          <span key={px} className="col" style={{ alignItems: 'center', gap: 2 }}>
            <EntityIconTile iconId={current.iconId} kind={kind} name={entityName} size={px} decorative source={current.source} />
            <span className="tiny faint">{px}</span>
          </span>
        ))}
      </div>
      {disabled && <div className="banner warn" style={{ margin: '6px 0' }}>This design is approved and read-only; icons cannot be changed.</div>}
      <div style={{ margin: '6px 0' }}>
        <SearchBox value={q} onChange={setQ} ariaLabel="Search icons" placeholder="Search by name, theme or concept…" />
      </div>
      <div ref={grid} style={{ maxHeight: 380, overflow: 'auto' }}>
        {visible.length === 0 && <div className="small faint" style={{ padding: 8 }}>No icons match.</div>}
        {groups.map((g) =>
          g.icons.length === 0 ? null : (
            <section key={g.kind} style={{ marginBottom: 10 }}>
              <h4 id={`icon-group-${g.kind}`} style={{ marginBottom: 4 }}>{g.title}</h4>
              <div className="eicon-picker-grid" role="radiogroup" aria-labelledby={`icon-group-${g.kind}`}>
                {g.icons.map((i) => {
                  const idx = visible.indexOf(i);
                  const checked = i.key === selected;
                  return (
                    <button
                      key={i.key}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      aria-label={`${i.label}, ${i.className} ${i.kind} icon, ${i.theme}${i.designStatus === 'provisional' ? ', provisional concept' : ''}`}
                      data-key={i.key}
                      className="eicon-pick"
                      tabIndex={i.key === focusable ? 0 : -1}
                      disabled={disabled}
                      title={`${i.label} (${i.concept}${i.designStatus === 'provisional' ? ', provisional concept' : ''})`}
                      onClick={() => { onSelect(i.key); onClose(); }}
                      onKeyDown={(e) => move(e, idx)}
                    >
                      <EntityIconTile iconId={i.key} kind={i.kind} name={i.label} size={32} decorative />
                      <span>{i.label}</span>
                      <span className="tiny faint">{i.className} · {i.theme}</span>
                      {i.designStatus === 'provisional' && <span className="eicon-prov">provisional concept</span>}
                    </button>
                  );
                })}
              </div>
            </section>
          ),
        )}
      </div>
    </Dialog>
  );
}

/** Icon tile that doubles as the button opening the picker (editors). */
export function IconPickerButton({ kind, entityName, current, suggestedKey, locked, size = 24, onSelect, onReset, label }: {
  kind: EntityIconKind;
  entityName: string;
  current: ResolvedIcon;
  suggestedKey: string | null;
  locked?: boolean;
  size?: number;
  onSelect: (iconId: string) => void;
  onReset: () => void;
  /** Accessible name of the button. */
  label: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="ghost icon eicon-btn" aria-label={label} title={`${label}${locked ? ' (read-only: approved)' : ''}`} aria-haspopup="dialog" onClick={() => setOpen(true)} style={{ padding: 1 }}>
        <EntityIconTile iconId={current.iconId} kind={kind} name={entityName} size={size} decorative source={current.source} showSuggested />
      </button>
      {open && <IconPicker kind={kind} entityName={entityName} current={current} suggestedKey={suggestedKey} disabled={locked} onSelect={onSelect} onReset={onReset} onClose={() => setOpen(false)} />}
    </>
  );
}
