import { Link } from 'react-router-dom';
import type { DimensionProfile } from '@/domain/dimensions';
import { Badge } from '@/ui/components';
import { fmtMetric } from '../designer/balance';
import { Note, metricTitle } from './shared';

const route = (k: 'ability' | 'passive' | 'weapon') => (k === 'ability' ? '/abilities/' : k === 'passive' ? '/passives/' : '/weapons/');

export function DimensionsTab({ profiles }: { profiles: DimensionProfile[] }) {
  return (
    <div className="col" style={{ gap: 8 }}>
      <Note>
        <strong>No overall score: dimensions are not comparable to each other.</strong> Each dimension lists its own metrics in their own units. Sums are upper bounds (every ability on its own cooldown), never DPS; unknown contributors make a sum unknown.
      </Note>
      <div className="bal-dims">
        {profiles.map((p) => (
          <section key={p.dimension} className="bal-box" aria-label={`Dimension ${p.label}`}>
            <div className="row" style={{ marginBottom: 4 }}>
              <h4>{p.label}</h4>
              <Badge>{p.contributors.length} contributing effect{p.contributors.length === 1 ? '' : 's'}</Badge>
            </div>
            {p.metrics.length === 0 ? (
              <div className="small faint">No metrics for this dimension in this subject.</div>
            ) : (
              <table className="dt compact" aria-label={`${p.label} metrics`}>
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th className="num">Value</th>
                    <th>Kind</th>
                  </tr>
                </thead>
                <tbody>
                  {p.metrics.map((m) => (
                    <tr key={m.key} title={metricTitle(m)}>
                      <td>
                        {m.label}
                        {m.note && <div className="tiny faint">{m.note}</div>}
                      </td>
                      <td className={`num ${m.value === null ? 'faint' : ''}`}>{fmtMetric(m)}</td>
                      <td>
                        <Badge tone={m.kind === 'expected' ? 'info' : undefined}>{m.kind}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {p.contributors.length > 0 && (
              <details style={{ marginTop: 4 }}>
                <summary className="small">Contributors ({p.contributors.length})</summary>
                <ul className="small" style={{ margin: '2px 0 0', paddingLeft: 16 }}>
                  {p.contributors.map((c, i) => (
                    <li key={`${c.sourceId}-${i}`}>
                      <Link to={`${route(c.sourceKind)}${c.sourceId}`}>{c.sourceName}</Link> <span className="faint">({c.sourceKind}): {c.effectLabel}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
