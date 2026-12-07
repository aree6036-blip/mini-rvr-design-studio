/** Version diff grouped by entity kind: property path, before, after (Quantities via fmtQ). */
import type { EntityChange } from '@/domain/snapshot';
import { Badge } from '@/ui/components';
import { fmtDiffValue, groupChanges } from '@/db/versionOps';

export function DiffView({ changes, emptyText = 'No differences.' }: { changes: EntityChange[]; emptyText?: string }) {
  if (!changes.length) return <div className="banner ok small" role="status">{emptyText}</div>;
  const groups = groupChanges(changes);
  return (
    <div className="col" style={{ gap: 8 }} aria-label="Differences">
      <div className="tiny faint">{changes.length} changed {changes.length === 1 ? 'entity' : 'entities'}. Unknown values are shown as "unknown", never as 0.</div>
      {groups.map((g) => (
        <div key={g.kind} aria-label={`${g.label} changes`}>
          <strong className="small">{g.label} ({g.items.length})</strong>
          {g.items.map((c, i) => (
            <div key={`${c.beforeId}-${c.afterId}-${i}`} style={{ marginTop: 4 }}>
              <div className="row nowrap" style={{ gap: 6 }}>
                <span>{c.name}</span>
                <Badge tone={c.change === 'added' ? 'ok' : c.change === 'removed' ? 'danger' : 'info'}>{c.change}</Badge>
                {c.change === 'changed' && c.beforeId !== c.afterId && c.changes.length === 0 && <span className="tiny faint">replaced by an independent variant (same content)</span>}
              </div>
              {c.changes.length > 0 && (
                <table className="dt" style={{ marginTop: 2 }}>
                  <thead>
                    <tr>
                      <th>Property</th>
                      <th>Before</th>
                      <th>After</th>
                    </tr>
                  </thead>
                  <tbody>
                    {c.changes.map((p) => (
                      <tr key={p.path}>
                        <td className="tiny" style={{ fontFamily: 'var(--mono)' }}>{p.path}</td>
                        <td className="small">{fmtDiffValue(p.before)}</td>
                        <td className="small">{fmtDiffValue(p.after)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
