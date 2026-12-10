/** Building blocks shared by the Ability and Passive designers. */
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Archive, BookOpen, Copy, GitBranch, Lock, Plus, Save, Trash2, Undo2, X } from 'lucide-react';
import type { Ability, Archetype, DesignStatus, Passive, ResearchEntry } from '@/domain/types';
import { ARCHETYPES, DESIGN_STATUSES, DESIGN_STATUS_LABELS } from '@/domain/types';
import { WARNING_CATEGORY_LABELS, type DesignWarning, type WarningCategory } from '@/domain/validation';
import { createVariant, duplicateEntity, removeEntity, restoreArchived, saveEntity, type Usage } from '@/db/repo';
import { useTags } from '@/state/data';
import { useResearch } from '@/state/research';
import { Badge, ChipSelect, Dialog, Empty, Field, Select, SearchBox, StatusBadge, TextArea, TextInput, confirmAction } from '@/ui/components';
import { EntityIcon, ICON_CHOICES } from '@/ui/icons';
import { attempt, toast } from '@/ui/toast';
import type { EntityEditor } from './useEntityEditor';

type Def = Ability | Passive;
export const pathFor = (e: { kind: string; id: string }) => (e.kind === 'ability' ? `/abilities/${e.id}` : `/passives/${e.id}`);

export function IconPicker({ value, onChange, entity, disabled }: { value: string; onChange: (g: string) => void; entity: Def; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="ghost icon" aria-label="Change icon" title="Change icon" disabled={disabled} onClick={() => setOpen(true)} style={{ padding: 2 }}>
        <EntityIcon entity={entity} size={30} />
      </button>
      {open && (
        <Dialog title="Choose an icon" onClose={() => setOpen(false)}>
          <div className="row" style={{ gap: 4 }}>
            {Object.keys(ICON_CHOICES).map((g) => (
              <button key={g} aria-label={`Icon ${g}`} aria-pressed={value === g} className="icon" title={g} onClick={() => { onChange(g); setOpen(false); }}>
                <EntityIcon entity={{ ...entity, icon: { glyph: g } } as Def} size={26} />
              </button>
            ))}
          </div>
          <div className="tiny faint" style={{ marginTop: 8 }}>Colour and shape follow the kind (square: active, circle: passive, diamond: ability modifier).</div>
        </Dialog>
      )}
    </>
  );
}

/** Header with name, status and entity actions. */
export function DesignerHeader<T extends Def>({ ed, onCopyFrom, extra }: { ed: EntityEditor<T>; onCopyFrom?: () => void; extra?: ReactNode }) {
  const nav = useNavigate();
  const d = ed.draft;
  const dis = ed.locked;
  const label = d.kind === 'ability' ? 'ability' : 'passive';
  const remove = async () => {
    const u = ed.usage;
    const refs = u.classes.length + u.weapons.length + u.passives.length + u.builds.length;
    if (!(await confirmAction(`Remove ${d.name}?`, refs ? `${d.name} is referenced by ${refs} design element(s). It will be archived instead of deleted, so nothing breaks.` : `${d.name} is not used anywhere and will be deleted. You can undo this with Ctrl+Z.`, refs ? 'Archive' : 'Delete', true)))
      return;
    const r = await attempt(() => removeEntity(d));
    if (r) toast(r === 'archived' ? `${d.name} archived` : `${d.name} deleted`, 'ok');
  };
  return (
    <>
      <div className="designer-head">
        <IconPicker entity={d} value={d.icon.glyph} disabled={dis} onChange={(g) => ed.update((x) => ({ ...x, icon: { glyph: g } }), { label: 'Change icon' })} />
        <TextInput className="name-input" ariaLabel={`${label} name`} value={d.name} disabled={dis} onChange={(v) => ed.update((x) => ({ ...x, name: v }))} />
        <Select<DesignStatus>
          ariaLabel="Design status"
          value={d.status}
          onChange={(v) => {
            if (ed.locked) void attempt(() => saveEntity({ ...d, status: v }, { label: `Set status ${DESIGN_STATUS_LABELS[v]}` }));
            else ed.update((x) => ({ ...x, status: v }), { label: `Set status ${DESIGN_STATUS_LABELS[v]}` });
          }}
          options={DESIGN_STATUSES.map((s) => ({ value: s, label: DESIGN_STATUS_LABELS[s] }))}
        />
        <span className="tiny faint">rev {d.revision}</span>
        {d.sample && <Badge tone="info">sample</Badge>}
        {d.archived && <Badge tone="warn">archived</Badge>}
        <Badge tone={ed.sharedBy > 1 ? 'warn' : undefined} title="Number of classes and weapon sets using this definition">
          used by {ed.sharedBy}
        </Badge>
        {d.variantOf && (
          <Link className="small" to={pathFor({ kind: d.kind, id: d.variantOf })} title="This definition is an independent variant">
            <GitBranch size={12} /> variant of…
          </Link>
        )}
        {extra}
        <div className="spacer" />
        {onCopyFrom && (
          <button className="small" disabled={dis} onClick={onCopyFrom} title="Copy selected properties from another definition">
            Copy properties from…
          </button>
        )}
        <button className="small" title="Duplicate (Ctrl+D)" onClick={() => void attempt(() => duplicateEntity(d)).then((c) => c && nav(pathFor(c)))}>
          <Copy size={12} /> Duplicate
        </button>
        <button className="small" title="Create an independent variant linked to this definition" onClick={() => void attempt(() => createVariant(d)).then((c) => c && nav(pathFor(c)))}>
          <GitBranch size={12} /> Variant
        </button>
        {d.archived ? (
          <button className="small" onClick={() => void attempt(() => restoreArchived(d), `${d.name} restored`)}>
            <Undo2 size={12} /> Restore
          </button>
        ) : (
          <button className="small danger" onClick={() => void remove()}>
            {ed.sharedBy || ed.usage.passives.length || ed.usage.builds.length ? <Archive size={12} /> : <Trash2 size={12} />} Remove
          </button>
        )}
      </div>
      {ed.locked && (
        <div className="banner ok readonly-banner">
          <Lock size={14} /> This {label} is {DESIGN_STATUS_LABELS[d.status].toLowerCase()} and read-only.
          <div className="spacer" />
          <button className="small primary" onClick={() => void attempt(() => createVariant(d, { name: `${d.name} (draft)` })).then((c) => c && nav(pathFor(c)))}>
            Create new draft
          </button>
        </div>
      )}
      {ed.shared && !ed.locked && <SharedBanner ed={ed} />}
    </>
  );
}

function SharedBanner<T extends Def>({ ed }: { ed: EntityEditor<T> }) {
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const contexts = [
    ...new Map(ed.usage.classes.map((c) => [c.id, { kind: 'class' as const, id: c.id, label: `Class: ${c.name}` }])).values(),
    ...new Map(ed.usage.weapons.map((w) => [w.id, { kind: 'weapon' as const, id: w.id, label: `Weapon set: ${w.name}` }])).values(),
  ];
  const [ctx, setCtx] = useState('');
  return (
    <div className="banner warn readonly-banner">
      <AlertTriangle size={14} />
      <span>
        Shared by {ed.sharedBy} designs. Changes are kept as a draft until you save.{ed.dirty ? ' Unsaved changes.' : ''}
      </span>
      <div className="spacer" />
      <button className="small" disabled={!ed.dirty} onClick={ed.discard}>
        <X size={12} /> Discard
      </button>
      <button className="small primary" disabled={!ed.dirty} onClick={() => setOpen(true)}>
        <Save size={12} /> Save…
      </button>
      {open && (
        <Dialog
          title="Save changes to a shared definition"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button onClick={() => setOpen(false)}>Cancel</button>
              <button onClick={() => void ed.saveShared('variant', contexts.find((c) => c.id === ctx)).then((v) => { setOpen(false); if (v) nav(pathFor(v)); })}>
                Create independent variant
              </button>
              <button className="primary" onClick={() => void ed.saveShared('shared').then(() => setOpen(false))}>
                Update shared ({ed.sharedBy})
              </button>
            </>
          }
        >
          <p>
            <strong>{ed.draft.name}</strong> is used by:
          </p>
          <ul className="small">
            {contexts.map((c) => (
              <li key={c.id}>{c.label}</li>
            ))}
          </ul>
          <p className="small">"Update shared" changes it everywhere. "Create independent variant" saves your changes as a new definition; the original stays unchanged.</p>
          <Field label="Use the variant in (optional)">
            <Select ariaLabel="Variant context" value={ctx} onChange={setCtx} options={[{ value: '', label: 'Nowhere yet (keep original everywhere)' }, ...contexts.map((c) => ({ value: c.id, label: `Replace only in ${c.label}` }))]} />
          </Field>
        </Dialog>
      )}
    </div>
  );
}

export function ClassificationFields<T extends Def>({ ed }: { ed: EntityEditor<T> }) {
  const tags = useTags();
  const d = ed.draft;
  const dis = ed.locked;
  const tagOpts = useMemo(() => tags.map((t) => ({ value: t.id, label: t.label })).sort((a, b) => a.label.localeCompare(b.label)), [tags]);
  return (
    <>
      <div className="form-grid">
        <Field label="Primary archetype">
          <Select<Archetype | ''> ariaLabel="Primary archetype" disabled={dis} value={d.primaryArchetype ?? ''} onChange={(v) => ed.update((x) => ({ ...x, primaryArchetype: v || null }))} options={[{ value: '', label: 'Not set' }, ...ARCHETYPES.map((a) => ({ value: a, label: a }))]} />
        </Field>
        <Field label="Secondary archetypes" className="span2">
          <ChipSelect disabled={dis} values={d.secondaryArchetypes} options={ARCHETYPES} onChange={(v) => ed.update((x) => ({ ...x, secondaryArchetypes: v as Archetype[] }))} placeholder="Add archetype…" />
        </Field>
      </div>
      <Field label="Mechanic tags">
        <ChipSelect disabled={dis} values={d.mechanicTags} options={tagOpts} onChange={(v) => ed.update((x) => ({ ...x, mechanicTags: v }))} placeholder="Add tag…" />
      </Field>
    </>
  );
}

/** Research references: list, open in the library, add by search, remove. */
export function SourceRefs<T extends Def>({ ed }: { ed: EntityEditor<T> }) {
  const store = useResearch();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const d = ed.draft;
  const hits = useMemo<ResearchEntry[]>(() => {
    if (!store || q.trim().length < 2) return [];
    return store.index
      .search(q)
      .slice(0, 40)
      .map((h) => store.byId.get(String(h.id))!)
      .filter(Boolean);
  }, [store, q]);
  return (
    <div>
      {d.sourceResearchIds.length === 0 && <div className="small faint">Original design (no research references).</div>}
      <div className="col" style={{ gap: 3 }}>
        {d.sourceResearchIds.map((id) => {
          const e = store?.byId.get(id);
          return (
            <div key={id} className="row nowrap small">
              <BookOpen size={13} className="faint" />
              <Link to={`/research?id=${encodeURIComponent(id)}`} className="ellipsis">
                {e ? `${e.original_name} (${e.source_game} ${e.profession}${e.specialization ? ` / ${e.specialization}` : ''})` : id}
              </Link>
              {!e && store && <Badge tone="warn">not in current dataset</Badge>}
              {!ed.locked && (
                <button className="ghost icon small" aria-label={`Remove reference ${e?.original_name ?? id}`} onClick={() => ed.update((x) => ({ ...x, sourceResearchIds: x.sourceResearchIds.filter((r) => r !== id) }))}>
                  <X size={12} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {!ed.locked && (
        <button className="small" style={{ marginTop: 6 }} disabled={!store} onClick={() => setOpen(true)}>
          <Plus size={12} /> Add research reference
        </button>
      )}
      {open && (
        <Dialog title="Add research reference" onClose={() => setOpen(false)} wide>
          <SearchBox value={q} onChange={setQ} autoFocus placeholder="Search research by name or description…" ariaLabel="Search research references" />
          <div className="col" style={{ gap: 0, marginTop: 6, maxHeight: '55vh', overflow: 'auto' }}>
            {q.trim().length >= 2 && hits.length === 0 && <Empty title="No matches" />}
            {hits.map((e) => {
              const has = d.sourceResearchIds.includes(e.id);
              return (
                <div key={e.id} className="vrow">
                  <span className="ellipsis" style={{ flex: 1 }}>
                    <strong>{e.original_name}</strong> <span className="small muted">{e.source_game} {e.profession} · {e.content_type.replace(/_/g, ' ')}</span>
                    <div className="tiny faint ellipsis">{e.description}</div>
                  </span>
                  <button className="small" disabled={has} onClick={() => ed.update((x) => ({ ...x, sourceResearchIds: [...x.sourceResearchIds, e.id] }), { label: 'Add research reference' })}>
                    {has ? 'Added' : 'Add'}
                  </button>
                </div>
              );
            })}
          </div>
        </Dialog>
      )}
    </div>
  );
}

export function ValidationList({ warnings }: { warnings: DesignWarning[] }) {
  if (!warnings.length) return <div className="small ok-text">No validation warnings.</div>;
  const order = { error: 0, warning: 1, info: 2 };
  const sorted = [...warnings].sort((a, b) => order[a.severity] - order[b.severity]);
  const catOrder = ['invalid', 'incomplete', 'design', 'unsupported', 'discrepancy', 'legacy', 'general'];
  const groups = catOrder
    .map((c) => ({ c, items: sorted.filter((w) => (w.category ?? 'general') === c) }))
    .filter((g) => g.items.length);
  return (
    <div className="warn-list" aria-label="Validation warnings">
      {groups.map((g) => (
        <div key={g.c} className="warn-group" data-category={g.c} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div className="tiny muted" style={{ fontWeight: 600 }}>
            {g.c === 'general' ? 'General' : WARNING_CATEGORY_LABELS[g.c as WarningCategory]} ({g.items.length})
          </div>
          {g.items.map((w) => (
            <div key={`${w.code}|${w.detailKey}`} className={`warn-item ${w.severity}`}>
              <Badge tone={w.severity === 'error' ? 'danger' : w.severity === 'warning' ? 'warn' : 'info'}>{w.severity}</Badge>
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      ))}
      <div className="tiny faint">Warnings inform; they never block saving an experimental draft.</div>
    </div>
  );
}

export function UsageList({ usage }: { usage: Usage }) {
  const rows = [
    ...usage.classes.map((c) => ({ key: `c${c.id}${c.where}`, label: `${c.name} · ${c.where}`, to: `/classes/${c.id}`, kind: 'Class' })),
    ...usage.weapons.map((w) => ({ key: `w${w.id}${w.slot}`, label: `${w.name} · slot ${w.slot}`, to: `/weapons/${w.id}`, kind: 'Weapon set' })),
    ...usage.passives.map((p) => ({ key: `p${p.id}${p.where}`, label: `${p.name} · ${p.where}`, to: `/passives/${p.id}`, kind: 'Passive' })),
    ...usage.builds.map((b) => ({ key: `b${b.id}`, label: b.name, to: `/builds/${b.id}`, kind: 'Build' })),
  ];
  if (!rows.length) return <div className="small faint">Not used by any class, weapon set, passive or build yet.</div>;
  return (
    <table className="dt compact">
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <td className="muted nowrap">{r.kind}</td>
            <td>{r.to ? <Link to={r.to}>{r.label}</Link> : r.label}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function DescriptionEditor<T extends Def>({ ed, generated }: { ed: EntityEditor<T>; generated: string }) {
  const d = ed.draft;
  return (
    <div className="col">
      <Field label="Short description (tooltip line)">
        <TextInput ariaLabel="Short description" disabled={ed.locked} value={d.shortDescription} onChange={(v) => ed.update((x) => ({ ...x, shortDescription: v }))} />
      </Field>
      <Field label="Description mode">
        <Select
          ariaLabel="Description mode"
          disabled={ed.locked}
          value={d.descriptionMode}
          onChange={(v) => ed.update((x) => ({ ...x, descriptionMode: v }))}
          options={[
            { value: 'generated', label: 'Generated only' },
            { value: 'generated_plus_manual', label: 'Generated + manual supplement' },
            { value: 'manual', label: 'Manual override' },
          ]}
        />
      </Field>
      {d.descriptionMode !== 'manual' && (
        <Field label="Generated description (updates as you edit)">
          <div className="gen-desc small" data-testid="generated-description">{generated || <span className="faint">Add effects to generate a description.</span>}</div>
        </Field>
      )}
      {d.descriptionMode !== 'generated' && (
        <Field label={d.descriptionMode === 'manual' ? 'Detailed description (manual)' : 'Manual supplement'}>
          <TextArea ariaLabel="Detailed description" disabled={ed.locked} rows={4} value={d.detailedDescription} onChange={(v) => ed.update((x) => ({ ...x, detailedDescription: v }))} />
        </Field>
      )}
    </div>
  );
}

export function NotesFields<T extends Def>({ ed }: { ed: EntityEditor<T> }) {
  const d = ed.draft;
  return (
    <div className="col">
      <Field label="Design notes">
        <TextArea ariaLabel="Design notes" disabled={ed.locked} rows={5} value={d.designNotes} onChange={(v) => ed.update((x) => ({ ...x, designNotes: v }))} />
      </Field>
      <Field label="Change note (what changed in this revision)">
        <TextInput ariaLabel="Change note" disabled={ed.locked} value={d.changeNote} onChange={(v) => ed.update((x) => ({ ...x, changeNote: v }))} />
      </Field>
      <div className="kv tiny">
        <span className="k">Stable ID</span>
        <span className="mono">{d.id}</span>
        <span className="k">Revision</span>
        <span>{d.revision}</span>
        <span className="k">Created</span>
        <span>{new Date(d.createdAt).toLocaleString()}</span>
        <span className="k">Updated</span>
        <span>{new Date(d.updatedAt).toLocaleString()}</span>
        <span className="k">Status</span>
        <span>
          <StatusBadge status={d.status} />
        </span>
      </div>
    </div>
  );
}

export function Section({ title, children, actions, id }: { title: string; children: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <section className="section designer-section" id={id} aria-label={title}>
      <div className="row nowrap" style={{ marginBottom: 6 }}>
        <h4>{title}</h4>
        <div className="spacer" />
        {actions}
      </div>
      {children}
    </section>
  );
}
