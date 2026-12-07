import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, Plus, Star, Trash2, X } from 'lucide-react';
import type { MechanicFamily, ResearchAnnotation, ResearchEntry, Shortlist } from '@/domain/types';
import { effFamilies, effPrimary, effTags, sourceQuantities, type SortKey } from '@/domain/researchFilter';
import { annotate, createCustomFamily, createShortlist, deleteCustomFamily, deleteShortlist, updateCustomFamily, updateShortlist } from '@/db/annotations';
import { Badge, Empty, Field, TextArea, TextInput, confirmAction, rowKeys } from '@/ui/components';
import { AbilityIcon } from '@/ui/icons';
import { attempt } from '@/ui/toast';
import { verificationTone } from './Inspector';

const human = (s: string) => s.replace(/_/g, ' ');

export interface RowProps {
  list: ResearchEntry[];
  annotations: Map<string, ResearchAnnotation>;
  adapted: Set<string>;
  selectedId: string | null;
  checked: Set<string>;
  onSelect: (id: string) => void;
  onCheck: (id: string, on: boolean, shift?: boolean) => void;
}

const COLS = '26px 24px minmax(180px, 2.2fr) 48px minmax(120px, 1.3fr) minmax(90px, 0.9fr) 92px minmax(120px, 1.6fr) 92px';

export function ResultsTable({ list, annotations, adapted, selectedId, checked, onSelect, onCheck, sort, setSort }: RowProps & { sort: { key: SortKey; dir: 'asc' | 'desc' }; setSort: (s: { key: SortKey; dir: 'asc' | 'desc' }) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({ count: list.length, getScrollElement: () => ref.current, estimateSize: () => 30, overscan: 20 });
  const selIndex = list.findIndex((e) => e.id === selectedId);
  useEffect(() => {
    if (selIndex >= 0) v.scrollToIndex(selIndex, { align: 'auto' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selIndex]);
  const head = (key: SortKey, label: string) => (
    <button className="ghost small th" onClick={() => setSort({ key, dir: sort.key === key && sort.dir === 'asc' ? 'desc' : 'asc' })} aria-label={`Sort by ${label}`}>
      {label} {sort.key === key ? sort.dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} /> : null}
    </button>
  );
  const allChecked = list.length > 0 && list.every((e) => checked.has(e.id));
  return (
    <div className="rtable" role="group" aria-label="Research results">
      <div className="rrow rhead" style={{ gridTemplateColumns: COLS }}>
        <input type="checkbox" aria-label="Select all results" checked={allChecked} onChange={(e) => list.forEach((x) => onCheck(x.id, e.target.checked))} />
        <span />
        {head('name', 'Name')}
        {head('game', 'Game')}
        {head('profession', 'Career / spec')}
        {head('type', 'Type')}
        {head('archetype', 'Archetype')}
        <span className="th">Tags</span>
        <span className="th">Status</span>
      </div>
      <div
        ref={ref}
        className="vlist"
        style={{ flex: 1 }}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const i = Math.max(0, Math.min(list.length - 1, selIndex + (e.key === 'ArrowDown' ? 1 : -1)));
            if (list[i]) onSelect(list[i]!.id);
          }
          if (e.key === ' ' && selectedId) {
            e.preventDefault();
            onCheck(selectedId, !checked.has(selectedId));
          }
        }}
      >
        <div style={{ height: v.getTotalSize(), position: 'relative' }}>
          {v.getVirtualItems().map((it) => {
            const e = list[it.index]!;
            const a = annotations.get(e.id);
            const tags = effTags(e, a);
            return (
              <div
                key={e.id}
                aria-current={e.id === selectedId ? 'true' : undefined}
                className={`rrow ${e.id === selectedId ? 'sel' : ''} ${e._retired ? 'retired' : ''}`}
                style={{ gridTemplateColumns: COLS, position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${it.start}px)`, height: it.size }}
                onClick={() => onSelect(e.id)}
                data-rid={e.id}
              >
                <input type="checkbox" aria-label={`Select ${e.original_name}`} checked={checked.has(e.id)} onClick={(ev) => ev.stopPropagation()} onChange={(ev) => onCheck(e.id, ev.target.checked, (ev.nativeEvent as MouseEvent).shiftKey)} />
                <span>{a?.favorite ? <Star size={12} className="fav" fill="currentColor" aria-label="favorite" /> : null}</span>
                <span className="ellipsis" title={e.original_name}>
                  {e.original_name}
                </span>
                <span className="tiny muted">{e.source_game}</span>
                <span className="ellipsis small muted" title={`${e.profession}${e.specialization ? ` / ${e.specialization}` : ''}`}>
                  {e.profession}
                  {e.specialization ? ` / ${e.specialization}` : ''}
                </span>
                <span className="ellipsis small" title={`${e.kind} · ${e.content_type}`}>
                  <span className={e.kind === 'active' ? 'k-class' : 'k-passive'}>{e.kind === 'active' ? '■' : '●'}</span> {human(e.content_type)}
                </span>
                <span className="small nowrap">
                  {effPrimary(e, a)}
                  {a?.primaryArchetype ? <span title="Corrected by annotation"> ✎</span> : null}
                </span>
                <span className="ellipsis tiny muted" title={tags.join(', ')}>
                  {tags.length ? tags.join(', ') : <span className="warn-text">no tags</span>}
                </span>
                <span className="row nowrap" style={{ gap: 3 }}>
                  {verificationTone(e.verification_status) !== 'ok' && <Badge tone={verificationTone(e.verification_status)}>{human(e.verification_status)}</Badge>}
                  {adapted.has(e.id) && <Badge tone="accent" title="Adapted into a Mini RvR definition">adapted</Badge>}
                  {a?.reviewStatus === 'reviewed' && <Badge tone="ok">reviewed</Badge>}
                </span>
              </div>
            );
          })}
        </div>
        {list.length === 0 && <Empty title="No records match">Change or reset the filters.</Empty>}
      </div>
    </div>
  );
}

export function CardsView({ list, annotations, adapted, selectedId, checked, onSelect, onCheck }: RowProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const cols = Math.max(1, Math.floor(width / 300));
  const rows = Math.ceil(list.length / cols);
  const v = useVirtualizer({ count: rows, getScrollElement: () => ref.current, estimateSize: () => 168, overscan: 4 });
  return (
    <div ref={ref} className="vlist" style={{ flex: 1, padding: 6 }} aria-label="Research cards">
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((r) => (
          <div key={r.index} style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${r.start}px)`, display: 'grid', gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: 6, height: r.size - 6 }}>
            {list.slice(r.index * cols, r.index * cols + cols).map((e) => {
              const a = annotations.get(e.id);
              const nums = sourceQuantities(e).filter((x) => x.value !== null).slice(0, 4);
              return (
                <div key={e.id} className={`card rcard ${e.id === selectedId ? 'sel' : ''}`} onClick={() => onSelect(e.id)} data-rid={e.id} aria-current={e.id === selectedId ? 'true' : undefined} tabIndex={0} onKeyDown={(k) => k.key === 'Enter' && onSelect(e.id)}>
                  <div className="row nowrap" style={{ gap: 6 }}>
                    <input type="checkbox" aria-label={`Select ${e.original_name}`} checked={checked.has(e.id)} onClick={(ev) => ev.stopPropagation()} onChange={(ev) => onCheck(e.id, ev.target.checked)} />
                    <AbilityIcon kind="research" size={20} />
                    <strong className="ellipsis" title={e.original_name}>{e.original_name}</strong>
                    <div className="spacer" />
                    {a?.favorite && <Star size={12} className="fav" fill="currentColor" aria-label="favorite" />}
                  </div>
                  <div className="tiny muted ellipsis">
                    {e.source_game} · {e.profession}
                    {e.specialization ? ` / ${e.specialization}` : ''} · {human(e.content_type)}
                  </div>
                  <div className="small clamp3">{e.description}</div>
                  <div className="row tiny" style={{ gap: 4, marginTop: 'auto' }}>
                    <Badge>{effPrimary(e, a)}</Badge>
                    {nums.map((n) => (
                      <span key={n.path} className="faint">
                        {n.label}: {n.display}
                      </span>
                    ))}
                    {adapted.has(e.id) && <Badge tone="accent">adapted</Badge>}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {list.length === 0 && <Empty title="No records match">Change or reset the filters.</Empty>}
    </div>
  );
}

/** Compact member list used by the family and shortlist views. */
function MemberList({ list, selectedId, onSelect, onRemove, removeLabel }: { list: ResearchEntry[]; selectedId: string | null; onSelect: (id: string) => void; onRemove?: (id: string) => void; removeLabel?: string }) {
  if (!list.length) return <Empty title="No matching records" />;
  return (
    <div className="col" style={{ gap: 0 }}>
      {list.map((e) => (
        <div key={e.id} className={`vrow ${e.id === selectedId ? 'sel' : ''}`} onClick={() => onSelect(e.id)} {...rowKeys(() => onSelect(e.id))} aria-current={e.id === selectedId ? 'true' : undefined} data-rid={e.id}>
          <span className={e.kind === 'active' ? 'k-class' : 'k-passive'}>{e.kind === 'active' ? '■' : '●'}</span>
          <span className="ellipsis" style={{ flex: 1 }}>{e.original_name}</span>
          <span className="tiny muted ellipsis" style={{ maxWidth: 220 }}>
            {e.source_game} {e.profession}
          </span>
          {onRemove && (
            <button className="ghost icon small" aria-label={`${removeLabel ?? 'Remove'} ${e.original_name}`} title={removeLabel} onClick={(ev) => { ev.stopPropagation(); onRemove(e.id); }}>
              <X size={12} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function FamilyView({ list, families, annotations, selectedId, onSelect }: { list: ResearchEntry[]; families: MechanicFamily[]; annotations: Map<string, ResearchAnnotation>; selectedId: string | null; onSelect: (id: string) => void }) {
  const [famId, setFamId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const members = useMemo(() => {
    const m = new Map<string, ResearchEntry[]>();
    for (const e of list) for (const f of effFamilies(e, annotations.get(e.id))) m.set(f, [...(m.get(f) ?? []), e]);
    return m;
  }, [list, annotations]);
  const unassigned = useMemo(() => list.filter((e) => effFamilies(e, annotations.get(e.id)).length === 0), [list, annotations]);
  const sorted = [...families].sort((a, b) => (a.origin === b.origin ? a.name.localeCompare(b.name) : a.origin === 'custom' ? -1 : 1));
  const cur = families.find((f) => f.id === famId);
  const shown = famId === '__none' ? unassigned : famId ? (members.get(famId) ?? []) : [];
  return (
    <div className="family-view">
      <div className="family-list" aria-label="Mechanic families">
        <div className="row nowrap" style={{ padding: 6, gap: 4 }}>
          <input aria-label="New custom family name" placeholder="New custom family…" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && newName.trim() && void attempt(() => createCustomFamily(newName, '').then((f) => { setNewName(''); setFamId(f.id); }))} />
          <button className="small" disabled={!newName.trim()} onClick={() => void attempt(() => createCustomFamily(newName, '').then((f) => { setNewName(''); setFamId(f.id); }))}>
            <Plus size={12} /> Create
          </button>
        </div>
        <div className={`vrow ${famId === '__none' ? 'sel' : ''}`} onClick={() => setFamId('__none')} {...rowKeys(() => setFamId('__none'))} aria-current={famId === '__none' ? 'true' : undefined}>
          <span style={{ flex: 1 }}>No family assigned</span>
          <Badge tone="warn">{unassigned.length}</Badge>
        </div>
        {sorted.map((f) => (
          <div key={f.id} className={`vrow ${famId === f.id ? 'sel' : ''}`} onClick={() => setFamId(f.id)} {...rowKeys(() => setFamId(f.id))} aria-current={famId === f.id ? 'true' : undefined} title={f.description}>
            <span className="ellipsis" style={{ flex: 1 }}>{f.name}</span>
            {f.origin === 'custom' && <Badge tone="accent">custom</Badge>}
            <span className="tiny muted">{members.get(f.id)?.length ?? 0}</span>
          </div>
        ))}
      </div>
      <div className="family-detail">
        {!famId ? (
          <Empty title="Pick a mechanic family">Counts reflect the current filters. Custom families are yours; research families are read-only.</Empty>
        ) : (
          <>
            {cur && (
              <div className="section">
                {cur.origin === 'custom' ? (
                  <div className="col">
                    <div className="row nowrap">
                      <Field label="Name" className="grow">
                        <TextInput ariaLabel="Family name" value={cur.name} onChange={(v) => void attempt(() => updateCustomFamily({ ...cur, name: v }))} />
                      </Field>
                      <button className="danger small" style={{ alignSelf: 'end' }} onClick={() => void (async () => {
                        if (await confirmAction('Delete custom family?', `"${cur.name}" will be removed from all annotated records. Research records are not affected.`, 'Delete', true)) {
                          await attempt(() => deleteCustomFamily(cur.id));
                          setFamId(null);
                        }
                      })()}>
                        <Trash2 size={12} /> Delete family
                      </button>
                    </div>
                    <Field label="Description">
                      <TextArea ariaLabel="Family description" value={cur.description} onChange={(v) => void attempt(() => updateCustomFamily({ ...cur, description: v }))} rows={2} />
                    </Field>
                    <div className="tiny faint">Add records to this family from the inspector's "Custom mechanic families" field, or with the bulk action.</div>
                  </div>
                ) : (
                  <>
                    <h3>{cur.name}</h3>
                    <p className="small muted">{cur.description}</p>
                    <div className="small">
                      Archetypes: {cur.archetypes.join(', ') || '—'} · Complexity: {cur.implementation_complexity}
                    </div>
                    {cur.trigger_patterns.length > 0 && <div className="small">Triggers: {cur.trigger_patterns.join('; ')}</div>}
                    {cur.effect_patterns.length > 0 && <div className="small">Effects: {cur.effect_patterns.join('; ')}</div>}
                    {cur.design_notes && <div className="small faint">{cur.design_notes}</div>}
                  </>
                )}
              </div>
            )}
            <MemberList
              list={shown}
              selectedId={selectedId}
              onSelect={onSelect}
              onRemove={cur?.origin === 'custom' ? (id) => void attempt(() => annotate([id], (a) => ({ customFamilyIds: a.customFamilyIds.filter((x) => x !== cur.id) }), 'Remove from family')) : undefined}
              removeLabel="Remove from family"
            />
          </>
        )}
      </div>
    </div>
  );
}

export function ShortlistView({ list, shortlists, annotations, selectedId, onSelect, onCompare }: { list: ResearchEntry[]; shortlists: Shortlist[]; annotations: Map<string, ResearchAnnotation>; selectedId: string | null; onSelect: (id: string) => void; onCompare: (ids: string[]) => void }) {
  const [sid, setSid] = useState<string | null>(shortlists[0]?.id ?? null);
  const [newName, setNewName] = useState('');
  const cur = shortlists.find((s) => s.id === sid);
  const members = useMemo(() => (cur ? list.filter((e) => annotations.get(e.id)?.shortlistIds.includes(cur.id)) : []), [cur, list, annotations]);
  const create = () => void attempt(() => createShortlist(newName).then((s) => { setNewName(''); setSid(s.id); }));
  return (
    <div className="family-view">
      <div className="family-list" aria-label="Shortlists">
        <div className="row nowrap" style={{ padding: 6, gap: 4 }}>
          <input aria-label="New shortlist name" placeholder="New shortlist…" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && newName.trim() && create()} />
          <button className="small" disabled={!newName.trim()} onClick={create}>
            <Plus size={12} /> Create
          </button>
        </div>
        {shortlists.length === 0 && <div className="small faint" style={{ padding: 8 }}>No shortlists yet.</div>}
        {shortlists.map((s) => (
          <div key={s.id} className={`vrow ${sid === s.id ? 'sel' : ''}`} onClick={() => setSid(s.id)} {...rowKeys(() => setSid(s.id))} aria-current={sid === s.id ? 'true' : undefined}>
            <span className="ellipsis" style={{ flex: 1 }}>{s.name}</span>
            <span className="tiny muted">{[...annotations.values()].filter((a) => a.shortlistIds.includes(s.id)).length}</span>
          </div>
        ))}
      </div>
      <div className="family-detail">
        {!cur ? (
          <Empty title="No shortlist selected">Create a shortlist, then add records from the inspector or with the bulk action.</Empty>
        ) : (
          <>
            <div className="section col">
              <div className="row nowrap">
                <Field label="Name" className="grow">
                  <TextInput ariaLabel="Shortlist name" value={cur.name} onChange={(v) => void attempt(() => updateShortlist({ ...cur, name: v }))} />
                </Field>
                <button className="small" style={{ alignSelf: 'end' }} disabled={members.length < 2} onClick={() => onCompare(members.slice(0, 4).map((m) => m.id))}>
                  Compare first {Math.min(4, members.length)}
                </button>
                <button className="danger small" style={{ alignSelf: 'end' }} onClick={() => void (async () => {
                  if (await confirmAction('Delete shortlist?', `"${cur.name}" will be deleted. Research records and other annotations are kept.`, 'Delete', true)) {
                    await attempt(() => deleteShortlist(cur.id));
                    setSid(null);
                  }
                })()}>
                  <Trash2 size={12} /> Delete shortlist
                </button>
              </div>
              <Field label="Description">
                <TextArea ariaLabel="Shortlist description" value={cur.description} onChange={(v) => void attempt(() => updateShortlist({ ...cur, description: v }))} rows={2} />
              </Field>
              <div className="tiny faint">{members.length} records shown (current filters apply).</div>
            </div>
            <MemberList list={members} selectedId={selectedId} onSelect={onSelect} onRemove={(id) => void attempt(() => annotate([id], (a) => ({ shortlistIds: a.shortlistIds.filter((x) => x !== cur.id) }), 'Remove from shortlist'))} removeLabel="Remove from shortlist" />
          </>
        )}
      </div>
    </div>
  );
}

export function CompareView({ ids, byId, annotations, onRemove, onSelect }: { ids: string[]; byId: Map<string, ResearchEntry>; annotations: Map<string, ResearchAnnotation>; onRemove: (id: string) => void; onSelect: (id: string) => void }) {
  const entries = ids.map((id) => byId.get(id)).filter((e): e is ResearchEntry => !!e);
  const quantities = entries.map((e) => new Map(sourceQuantities(e).map((r) => [r.label, r])));
  const labels = [...new Set(quantities.flatMap((m) => [...m.keys()]))];
  if (entries.length < 2)
    return (
      <Empty title="Pick 2 to 4 records to compare">
        Use the Compare button in the inspector, or select records with the checkboxes and choose "Compare selected".
        {entries.length === 1 ? ` (${entries[0]!.original_name} is waiting for a partner.)` : ''}
      </Empty>
    );
  return (
    <div className="workspace" aria-label="Side-by-side comparison">
      <table className="dt compare">
        <thead>
          <tr>
            <th style={{ width: 140 }} />
            {entries.map((e) => (
              <th key={e.id}>
                <div className="row nowrap">
                  <button className="ghost small" onClick={() => onSelect(e.id)}>{e.original_name}</button>
                  <div className="spacer" />
                  <button className="ghost icon small" aria-label={`Remove ${e.original_name} from comparison`} onClick={() => onRemove(e.id)}>
                    <X size={12} />
                  </button>
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="muted">Source</td>
            {entries.map((e) => (
              <td key={e.id}>
                {e.source_game} · {e.profession}
                {e.specialization ? ` / ${e.specialization}` : ''}
              </td>
            ))}
          </tr>
          <tr>
            <td className="muted">Type</td>
            {entries.map((e) => (
              <td key={e.id}>
                {e.kind} · {human(e.content_type)}
              </td>
            ))}
          </tr>
          <tr>
            <td className="muted">Archetype</td>
            {entries.map((e) => (
              <td key={e.id}>{effPrimary(e, annotations.get(e.id))}</td>
            ))}
          </tr>
          <tr>
            <td className="muted">Description</td>
            {entries.map((e) => (
              <td key={e.id} className="small">{e.description}</td>
            ))}
          </tr>
          {labels.map((l) => (
            <tr key={l}>
              <td className="muted">{l}</td>
              {quantities.map((m, i) => {
                const r = m.get(l);
                return (
                  <td key={entries[i]!.id} className={`num ${!r || r.value === null ? 'faint' : ''}`}>
                    {r ? r.display : '—'}
                  </td>
                );
              })}
            </tr>
          ))}
          <tr>
            <td className="muted">Tags</td>
            {entries.map((e) => (
              <td key={e.id} className="tiny">{effTags(e, annotations.get(e.id)).join(', ') || '—'}</td>
            ))}
          </tr>
          <tr>
            <td className="muted">Verification</td>
            {entries.map((e) => (
              <td key={e.id}>
                <Badge tone={verificationTone(e.verification_status)}>{human(e.verification_status)}</Badge>
              </td>
            ))}
          </tr>
        </tbody>
      </table>
      <div className="tiny faint" style={{ marginTop: 6 }}>Values are shown in each source game's own units; "unknown" means the source did not document a value. "—" means the record has no such property.</div>
    </div>
  );
}
