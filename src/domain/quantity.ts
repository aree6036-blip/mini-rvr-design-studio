import type { Quantity, Unit } from './types';
import { UNIT_LABELS } from './types';

export const q = (value: number | null, unit: Unit): Quantity =>
  value === null || !Number.isFinite(value)
    ? { value: null, unit, status: 'unknown' }
    : { value, unit, status: 'set' };

export const unknownQ = (unit: Unit): Quantity => ({ value: null, unit, status: 'unknown' });
export const naQ = (unit: Unit): Quantity => ({ value: null, unit, status: 'not_applicable' });

export const isSet = (x: Quantity | undefined | null): x is Quantity & { value: number } =>
  !!x && x.status === 'set' && typeof x.value === 'number' && Number.isFinite(x.value);

/** Returns the numeric value or null. Never returns 0 for unknown. */
export const qv = (x: Quantity | undefined | null): number | null => (isSet(x) ? x.value : null);

export const isQuantity = (x: unknown): x is Quantity =>
  !!x && typeof x === 'object' && 'status' in (x as object) && 'unit' in (x as object) && 'value' in (x as object);

/** Format a number without false precision. */
export function fmtNum(v: number | null | undefined, maxDecimals = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  let d = maxDecimals;
  if (abs >= 1000) d = 0;
  else if (abs >= 100) d = Math.min(maxDecimals, 1);
  const s = v.toFixed(d);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

export function fmtQ(x: Quantity | undefined | null): string {
  if (!x) return 'unknown';
  if (x.status === 'not_applicable') return 'n/a';
  if (!isSet(x)) return 'unknown';
  const u = UNIT_LABELS[x.unit];
  if (x.unit === '%') return `${fmtNum(x.value)}%`;
  if (x.unit === 'deg') return `${fmtNum(x.value)}°`;
  if (x.unit === 'x') return `×${fmtNum(x.value)}`;
  return u ? `${fmtNum(x.value)} ${u}` : fmtNum(x.value);
}
