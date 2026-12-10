import type { ReactNode } from 'react';
import type { Metric } from '@/domain/balance';
import { Badge } from '@/ui/components';
import { fmtMetric } from '../designer/balance';

export const metricTitle = (m: Metric) => [`${m.label} (${m.kind})`, ...m.assumptions, m.note].filter(Boolean).join('\n');

/** Compact metric table: label, value, kind badge; assumptions in the tooltip and a details line. */
export function MetricList({ metrics, label }: { metrics: Metric[]; label: string }) {
  if (!metrics.length) return <div className="small faint">No metrics.</div>;
  return (
    <table className="dt compact" aria-label={label}>
      <thead>
        <tr>
          <th>Metric</th>
          <th className="num">Value</th>
          <th>Kind</th>
        </tr>
      </thead>
      <tbody>
        {metrics.map((m) => (
          <tr key={m.key} title={metricTitle(m)}>
            <td>
              {m.label}
              {m.assumptions.some((a) => a.startsWith('Approximate')) && <> <Badge tone="warn" title="Upper bound / approximation, see assumptions">approximate</Badge></>}
              {m.status !== 'ok' && m.note && <div className="tiny muted" data-metric-note={m.key}>{m.status === 'not_applicable' && !m.note.startsWith('Unsupported') ? 'Not applicable: ' : m.status === 'invalid' ? 'Invalid: ' : ''}{m.note}</div>}
              {m.status === 'ok' && m.note && <div className="tiny muted">{m.note}</div>}
              {(m.assumptions.length > 0 || m.note) && (
                <details className="tiny faint">
                  <summary>Assumptions</summary>
                  {m.assumptions.map((a) => (
                    <div key={a}>{a}</div>
                  ))}
                </details>
              )}
            </td>
            <td className={`num ${m.value === null ? 'faint' : ''}`} data-metric={m.key} data-status={m.status}>
              {m.status === 'not_applicable' && m.key.startsWith('barrier_absorbed') ? 'unsupported' : fmtMetric(m)}
            </td>
            <td>
              <Badge tone={m.kind === 'expected' ? 'info' : undefined} title={m.kind === 'expected' ? 'Expected value under the scenario assumptions' : 'Theoretical upper bound / raw value, no scenario effects'}>
                {m.kind}
              </Badge>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <div className="bal-note small">{children}</div>;
}
