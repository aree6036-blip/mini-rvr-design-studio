/** Searchable picker for filling a slot by click (alternative to drag and drop). */
import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import type { Ability, Passive } from '@/domain/types';
import { Dialog, SearchBox } from '@/ui/components';
import { EntityIcon } from '@/ui/icons';

export function DefPicker<T extends Ability | Passive>({ title, items, onPick, onCreate, onClose }: { title: string; items: T[]; onPick: (x: T) => void; onCreate?: (name: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return items.filter((x) => !x.archived && (!s || x.name.toLowerCase().includes(s) || x.mechanicTags.some((t) => t.includes(s)))).sort((a, b) => a.name.localeCompare(b.name));
  }, [items, q]);
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={
        <>
          {onCreate && (
            <button onClick={() => onCreate(q.trim())}>
              <Plus size={12} /> Create {q.trim() ? `"${q.trim()}"` : 'new'}
            </button>
          )}
          <button onClick={onClose}>Cancel</button>
        </>
      }
    >
      <SearchBox value={q} onChange={setQ} autoFocus ariaLabel="Search picker" placeholder="Search by name or tag…" />
      <div className="vlist" style={{ maxHeight: 360, overflow: 'auto', marginTop: 6 }} role="listbox" aria-label="Picker results">
        {list.length === 0 && <div className="small faint" style={{ padding: 8 }}>No matches.</div>}
        {list.map((x) => (
          <div
            key={x.id}
            role="option"
            aria-selected={false}
            tabIndex={0}
            className="vrow"
            onClick={() => onPick(x)}
            onKeyDown={(e) => e.key === 'Enter' && onPick(x)}
          >
            <EntityIcon entity={x} size={22} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="ellipsis">{x.name}</div>
              <div className="tiny faint ellipsis">
                {x.category.replace(/_/g, ' ')}
                {x.primaryArchetype ? ` · ${x.primaryArchetype}` : ''}
              </div>
            </div>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
