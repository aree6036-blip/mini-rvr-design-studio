import { useLiveQuery } from 'dexie-react-hooks';
import { getDb } from '@/db/db';
import { Badge, Empty, Panel } from '@/ui/components';
import type { ImportExportRecord } from '@/domain/types';

const EMPTY: ImportExportRecord[] = [];

export default function HistoryTab() {
  const rows = useLiveQuery(() => getDb().records.orderBy('at').reverse().toArray(), [], EMPTY);
  return (
    <Panel title="Import and export history">
      {rows.length === 0 ? (
        <Empty title="Nothing imported or exported yet">Every import and export is listed here with what was affected.</Empty>
      ) : (
        <div style={{ overflow: 'auto' }}>
          <table className="dt compact" aria-label="Import and export history">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Direction</th>
                <th scope="col">Kind</th>
                <th scope="col">Item</th>
                <th scope="col">Summary</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="mono small">{r.at.replace('T', ' ').slice(0, 19)}</td>
                  <td>
                    <Badge tone={r.direction === 'import' ? 'accent' : 'info'}>{r.direction === 'import' ? 'Import' : 'Export'}</Badge>
                  </td>
                  <td>{r.kind}</td>
                  <td>{r.label}</td>
                  <td className="small">{r.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
