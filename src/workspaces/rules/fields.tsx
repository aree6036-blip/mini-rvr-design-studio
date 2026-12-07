import type { ReactNode } from 'react';
import { NumberInput } from '@/ui/components';

/** Number input with its unit shown next to it (spec: units next to every input). */
export function NumField({ label, unit, value, onChange, min, max, step, disabled, hint }: {
  label: string;
  unit: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  hint?: ReactNode;
}) {
  return (
    <div className="nf">
      <span className="lbl small">{label}</span>
      <div className="in">
        <NumberInput ariaLabel={label} value={value} min={min} max={max} step={step} disabled={disabled} onChange={(v) => v !== null && onChange(v)} />
        <span className="unit">{unit}</span>
      </div>
      {hint ? <span className="tiny faint">{hint}</span> : null}
    </div>
  );
}

export function IssueList({ issues }: { issues: string[] }) {
  if (!issues.length) return null;
  return (
    <div className="col" style={{ gap: 3 }} aria-label="Validation warnings">
      {issues.map((i) => (
        <div key={i} className="warn-item warning small">
          {i}
        </div>
      ))}
    </div>
  );
}
