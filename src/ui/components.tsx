/**
 * Shared UI kit. Workspaces must use these primitives so behaviour (unknown values, units,
 * keyboard handling) stays consistent across the application.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import type { DesignStatus, Quantity, Unit } from '@/domain/types';
import { DESIGN_STATUS_LABELS, UNIT_LABELS } from '@/domain/types';

// ---------------------------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------------------------

export function Field({ label, children, hint, className }: { label: ReactNode; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={`field ${className ?? ''}`}>
      <span className="lbl">{label}</span>
      {children}
      {hint ? <span className="tiny faint">{hint}</span> : null}
    </label>
  );
}

/** Text input that commits on blur / Enter (keeps typing smooth and undo entries coarse). */
export function TextInput({ value, onChange, placeholder, disabled, autoFocus, onCommitEnter, ariaLabel, className, live }: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  onCommitEnter?: () => void;
  ariaLabel?: string;
  className?: string;
  /** Commit on every keystroke (for search boxes). */
  live?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className={className}
      aria-label={ariaLabel}
      value={draft}
      placeholder={placeholder}
      disabled={disabled}
      autoFocus={autoFocus}
      onChange={(e) => {
        setDraft(e.target.value);
        if (live) onChange(e.target.value);
      }}
      onBlur={() => draft !== value && onChange(draft)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          if (draft !== value) onChange(draft);
          onCommitEnter?.();
        }
        if (e.key === 'Escape') setDraft(value);
      }}
    />
  );
}

export function TextArea({ value, onChange, rows = 3, placeholder, disabled, ariaLabel }: { value: string; onChange: (v: string) => void; rows?: number; placeholder?: string; disabled?: boolean; ariaLabel?: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return <textarea aria-label={ariaLabel} rows={rows} value={draft} placeholder={placeholder} disabled={disabled} onChange={(e) => setDraft(e.target.value)} onBlur={() => draft !== value && onChange(draft)} />;
}

export function Select<T extends string>({ value, onChange, options, disabled, ariaLabel, className }: {
  value: T;
  onChange: (v: T) => void;
  options: readonly (T | { value: T; label: string })[];
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <select className={className} aria-label={ariaLabel} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => {
        const v = typeof o === 'string' ? o : o.value;
        const l = typeof o === 'string' ? o : o.label;
        return (
          <option key={v} value={v}>
            {l}
          </option>
        );
      })}
    </select>
  );
}

/** Plain number input; empty string = null. Commits on blur/Enter. */
export function NumberInput({ value, onChange, min, max, step, disabled, ariaLabel, placeholder }: { value: number | null; onChange: (v: number | null) => void; min?: number; max?: number; step?: number; disabled?: boolean; ariaLabel?: string; placeholder?: string }) {
  const [draft, setDraft] = useState(value === null ? '' : String(value));
  useEffect(() => setDraft(value === null ? '' : String(value)), [value]);
  const commit = () => {
    const t = draft.trim();
    if (t === '') return value !== null && onChange(null);
    const n = Number(t);
    if (!Number.isFinite(n)) return setDraft(value === null ? '' : String(value));
    let v = n;
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    if (v !== value) onChange(v);
    setDraft(String(v));
  };
  return <input type="number" aria-label={ariaLabel} value={draft} min={min} max={max} step={step ?? 'any'} disabled={disabled} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />;
}

/**
 * Quantity input with explicit unknown / not-applicable states. Clearing the number makes the
 * value unknown — never zero.
 */
export function QuantityInput({ value, onChange, disabled, ariaLabel, min, allowNA = true }: { value: Quantity; onChange: (q: Quantity) => void; disabled?: boolean; ariaLabel?: string; min?: number; allowNA?: boolean }) {
  const [draft, setDraft] = useState(value.status === 'set' && value.value !== null ? String(value.value) : '');
  // Depend on content, not identity: background re-renders must not wipe a value being typed.
  useEffect(() => setDraft(value.status === 'set' && value.value !== null ? String(value.value) : ''), [value.value, value.status]);
  const commit = () => {
    const t = draft.trim();
    if (t === '') {
      if (value.status === 'set') onChange({ ...value, value: null, status: 'unknown' });
      return;
    }
    const n = Number(t);
    if (!Number.isFinite(n)) return setDraft(value.status === 'set' && value.value !== null ? String(value.value) : '');
    const v = min !== undefined ? Math.max(min, n) : n;
    if (v !== value.value || value.status !== 'set') onChange({ ...value, value: v, status: 'set' });
  };
  const cycle = () => {
    if (value.status === 'set') onChange({ ...value, value: null, status: 'unknown' });
    else if (value.status === 'unknown' && allowNA) onChange({ ...value, value: null, status: 'not_applicable' });
    else onChange({ ...value, value: null, status: 'unknown' });
  };
  const label = UNIT_LABELS[value.unit as Unit] || value.unit;
  return (
    <div className={`qty ${value.status !== 'set' ? 'unknown' : ''}`}>
      <input
        type="number"
        aria-label={ariaLabel}
        value={draft}
        step="any"
        disabled={disabled}
        placeholder={value.status === 'not_applicable' ? 'n/a' : 'unknown'}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
      {label ? <span className="unit">{label}</span> : null}
      <button type="button" className="qstate" disabled={disabled} title="Toggle unknown / not applicable" onClick={cycle} aria-label={`${ariaLabel ?? 'value'} state: ${value.status}`}>
        {value.status === 'set' ? '✓' : value.status === 'unknown' ? '?' : 'n/a'}
      </button>
    </div>
  );
}

export function Checkbox({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return (
    <label className="row nowrap" style={{ gap: 6, cursor: disabled ? 'default' : 'pointer' }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search…', autoFocus, inputRef, ariaLabel }: { value: string; onChange: (v: string) => void; placeholder?: string; autoFocus?: boolean; inputRef?: React.Ref<HTMLInputElement>; ariaLabel?: string }) {
  return (
    <div className="search">
      <Search size={14} />
      <input ref={inputRef} aria-label={ariaLabel ?? placeholder} value={value} autoFocus={autoFocus} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} data-search-input="true" />
    </div>
  );
}

/** Multi-select as chips with a dropdown to add. */
export function ChipSelect({ values, options, onChange, placeholder = 'Add…', disabled }: { values: string[]; options: readonly (string | { value: string; label: string })[]; onChange: (v: string[]) => void; placeholder?: string; disabled?: boolean }) {
  const opts = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o));
  const label = (v: string) => opts.find((o) => o.value === v)?.label ?? v;
  return (
    <div className="row" style={{ gap: 4 }}>
      {values.map((v) => (
        <span className="chip" key={v}>
          {label(v)}
          {!disabled && (
            <button type="button" aria-label={`Remove ${label(v)}`} onClick={() => onChange(values.filter((x) => x !== v))}>
              <X size={11} />
            </button>
          )}
        </span>
      ))}
      {!disabled && (
        <select aria-label={placeholder} value="" onChange={(e) => e.target.value && onChange([...values, e.target.value])} style={{ maxWidth: 170 }}>
          <option value="">{placeholder}</option>
          {opts
            .filter((o) => !values.includes(o.value))
            .map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
        </select>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Display
// ---------------------------------------------------------------------------------------------

export function StatusBadge({ status }: { status: DesignStatus }) {
  return <span className={`badge status-${status}`}>{DESIGN_STATUS_LABELS[status]}</span>;
}

export function Badge({ children, tone, title }: { children: ReactNode; tone?: 'ok' | 'warn' | 'danger' | 'info' | 'accent'; title?: string }) {
  return (
    <span className={`badge ${tone ?? ''}`} title={title}>
      {children}
    </span>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      {icon}
      <strong>{title}</strong>
      {children ? <div className="small">{children}</div> : null}
      {action}
    </div>
  );
}

export function Panel({ title, actions, children, className, bodyClassName, style }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string; style?: React.CSSProperties }) {
  return (
    <section className={`panel ${className ?? ''}`} style={style}>
      {title !== undefined && (
        <div className="panel-head">
          <h3>{title}</h3>
          <div className="spacer" />
          {actions}
        </div>
      )}
      <div className={`panel-body ${bodyClassName ?? ''}`}>{children}</div>
    </section>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: readonly { id: T; label: ReactNode }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={`tab ${value === t.id ? 'active' : ''}`} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------------------------

export function Dialog({ title, children, footer, onClose, wide }: { title: ReactNode; children: ReactNode; footer?: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current?.querySelector<HTMLElement>('input, select, textarea, button.primary, button');
    el?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      prev?.focus?.();
    };
  }, [onClose]);
  return createPortal(
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`dialog ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref}>
        <div className="dialog-head">
          <h2 id={titleId}>{title}</h2>
          <div className="spacer" />
          <button className="ghost icon" aria-label="Close dialog" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer ? <div className="dialog-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

type ConfirmState = { title: string; body: ReactNode; confirmLabel: string; danger?: boolean; resolve: (v: boolean) => void } | null;
let setConfirmState: ((s: ConfirmState) => void) | null = null;

/** Promise-based confirmation, used only for destructive or irreversible actions. */
export function confirmAction(title: string, body: ReactNode, confirmLabel = 'Confirm', danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    if (!setConfirmState) return resolve(window.confirm(title));
    setConfirmState({ title, body, confirmLabel, danger, resolve });
  });
}

export function ConfirmHost() {
  const [s, setS] = useState<ConfirmState>(null);
  useEffect(() => {
    setConfirmState = setS;
    return () => {
      setConfirmState = null;
    };
  }, []);
  if (!s) return null;
  const done = (v: boolean) => {
    s.resolve(v);
    setS(null);
  };
  return (
    <Dialog
      title={s.title}
      onClose={() => done(false)}
      footer={
        <>
          <button onClick={() => done(false)}>Cancel</button>
          <button className={s.danger ? 'danger' : 'primary'} onClick={() => done(true)}>
            {s.confirmLabel}
          </button>
        </>
      }
    >
      {s.body}
    </Dialog>
  );
}

/** Choice dialog returning the chosen option id or null. */
type ChoiceState = { title: string; body: ReactNode; options: { id: string; label: string; primary?: boolean }[]; resolve: (v: string | null) => void } | null;
let setChoiceState: ((s: ChoiceState) => void) | null = null;
export function chooseAction(title: string, body: ReactNode, options: { id: string; label: string; primary?: boolean }[]): Promise<string | null> {
  return new Promise((resolve) => {
    if (!setChoiceState) return resolve(options[0]?.id ?? null);
    setChoiceState({ title, body, options, resolve });
  });
}
export function ChoiceHost() {
  const [s, setS] = useState<ChoiceState>(null);
  useEffect(() => {
    setChoiceState = setS;
    return () => {
      setChoiceState = null;
    };
  }, []);
  if (!s) return null;
  const done = (v: string | null) => {
    s.resolve(v);
    setS(null);
  };
  return (
    <Dialog
      title={s.title}
      onClose={() => done(null)}
      footer={
        <>
          <button onClick={() => done(null)}>Cancel</button>
          {s.options.map((o) => (
            <button key={o.id} className={o.primary ? 'primary' : ''} onClick={() => done(o.id)}>
              {o.label}
            </button>
          ))}
        </>
      }
    >
      {s.body}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------------
// Context menu
// ---------------------------------------------------------------------------------------------

export interface MenuItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
}

export function useContextMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', close);
    };
  }, [menu]);
  const open = (e: React.MouseEvent, items: MenuItem[]) => {
    e.preventDefault();
    e.stopPropagation(); // the opening click must not reach the window listener that closes the menu
    setMenu({ x: Math.min(e.clientX, window.innerWidth - 200), y: Math.min(e.clientY, window.innerHeight - items.length * 32 - 10), items });
  };
  const element = menu
    ? createPortal(
        <div className="context-menu" style={{ left: menu.x, top: menu.y }} role="menu">
          {menu.items.map((it) => (
            <button key={it.label} role="menuitem" disabled={it.disabled} className={it.danger ? 'danger' : ''} onClick={() => it.onSelect()}>
              {it.label}
            </button>
          ))}
        </div>,
        document.body,
      )
    : null;
  return { open, element };
}

/** Keyboard access for a clickable list row: focusable, Enter or Space activates (only when the row itself has focus). */
export function rowKeys(activate: () => void) {
  return {
    tabIndex: 0,
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    },
  };
}
