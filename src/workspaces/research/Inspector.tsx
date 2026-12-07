import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ExternalLink, GitCompare, Star, Wand2 } from 'lucide-react';
import type { MechanicFamily, MechanicTag, ResearchAnnotation, ResearchEntry, Shortlist, Ability, Passive, Archetype } from '@/domain/types';
import { APPLICABILITY, APPLICABILITY_LABELS, ARCHETYPES, RELEVANCE, REVIEW_STATUSES } from '@/domain/types';
import { appliedStatuses, effFamilies, effPrimary, effSecondary, effTags, modeValues, sourceQuantities, suggestedApplicability } from '@/domain/researchFilter';
import { annotate, adaptResearch, emptyAnnotation, tagPatch } from '@/db/annotations';
import { Badge, ChipSelect, Empty, Field, Select, TextArea, StatusBadge } from '@/ui/components';
import { AbilityIcon, EntityIcon } from '@/ui/icons';
import { attempt } from '@/ui/toast';

const human = (s: string) => s.replace(/_/g, ' ');

export function verificationTone(s: string): 'ok' | 'warn' | 'danger' | 'info' {
  if (s.startsWith('verified')) return 'ok';
  if (s === 'conflict') return 'danger';
  if (s === 'unverified') return 'warn';
  return 'info';
}

export function SourceValues({ entry }: { entry: ResearchEntry }) {
  const rows = useMemo(() => sourceQuantities(entry), [entry]);
  const statuses = useMemo(() => appliedStatuses(entry), [entry]);
  const modes = useMemo(() => modeValues(entry), [entry]);
  return (
    <>
      <div className="section">
        <h4>Source numerical properties</h4>
        {rows.length === 0 ? (
          <div className="small faint">No structured numerical properties in the source record.</div>
        ) : (
          <table className="dt compact">
            <thead>
              <tr>
                <th>Property</th>
                <th className="num">Value</th>
                <th>Status</th>
                <th>Mode</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.path} title={r.path}>
                  <td>{r.label}</td>
                  <td className={`num ${r.value === null ? 'faint' : ''}`}>{r.display}</td>
                  <td className="tiny">{human(r.status)}</td>
                  <td className="tiny">{r.mode ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {rows.some((r) => r.note) && (
          <div className="tiny faint" style={{ marginTop: 4 }}>
            {rows.filter((r) => r.note).map((r) => (
              <div key={r.path}>
                {r.label}: {r.note}
              </div>
            ))}
          </div>
        )}
        <div className="tiny faint" style={{ marginTop: 4 }}>Source values use the source game's units and are reference only. They are not Mini RvR balance values.</div>
      </div>
      {statuses.length > 0 && (
        <div className="section">
          <h4>Applied boons and conditions (source)</h4>
          <table className="dt compact">
            <tbody>
              {statuses.map((s, i) => (
                <tr key={i}>
                  <td>
                    <Badge tone={s.kind === 'buff' ? 'ok' : 'warn'}>{s.kind}</Badge> {s.status}
                  </td>
                  <td className="num">{s.durationS === null ? 'duration unknown' : `${s.durationS} s`}</td>
                  <td className="num">{s.stacks === null ? '' : `×${s.stacks}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {modes.map((m) => (
        <div className="section" key={m.mode}>
          <h4>
            {m.mode === 'WvW' ? 'WvW (wiki)' : m.mode} values <span className="tiny faint">· {human(m.status)}</span>
          </h4>
          {m.note && <div className="small muted">{m.note}</div>}
          {m.facts.length > 0 && (
            <table className="dt compact">
              <tbody>
                {m.facts.map((f, i) => (
                  <tr key={i}>
                    <td>{f.name}</td>
                    <td>{f.args.join(', ') || <span className="faint">—</span>}</td>
                    <td className="tiny">{Object.entries(f.kw).map(([k, v]) => `${k}: ${v}`).join('; ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {m.history.length > 0 && (
            <div className="col" style={{ gap: 3, marginTop: 4 }}>
              {m.history.map((h, i) => (
                <div key={i} className="small">
                  <Badge tone="info" title="Historical change: not necessarily the current value">historical {h.date}</Badge> {h.change}
                </div>
              ))}
            </div>
          )}
          {m.sourceUrl && (
            <a className="small" href={m.sourceUrl} target="_blank" rel="noreferrer noopener">
              {m.mode} source <ExternalLink size={11} />
            </a>
          )}
        </div>
      ))}
      {entry.raw_facts && entry.raw_facts.length > 0 && (
        <details className="section">
          <summary className="small muted">Raw source facts ({entry.raw_facts.length})</summary>
          <pre className="raw">{JSON.stringify(entry.raw_facts, null, 1)}</pre>
        </details>
      )}
    </>
  );
}

export function Inspector({ entry, annotation, tags, families, shortlists, adaptations, compare, onToggleCompare }: {
  entry: ResearchEntry | undefined;
  annotation: ResearchAnnotation | undefined;
  tags: MechanicTag[];
  families: MechanicFamily[];
  shortlists: Shortlist[];
  adaptations: (Ability | Passive)[];
  compare: string[];
  onToggleCompare: (id: string) => void;
}) {
  const nav = useNavigate();
  const famById = useMemo(() => new Map(families.map((f) => [f.id, f])), [families]);
  const tagById = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);
  if (!entry) return <Empty title="No record selected">Select a research record to inspect its source data and annotate it.</Empty>;
  const a = annotation ?? emptyAnnotation(entry.id);
  const upd = (patch: (x: ResearchAnnotation) => Partial<ResearchAnnotation>, label: string) => void attempt(() => annotate([entry.id], patch, label));
  const tagsNow = effTags(entry, annotation);
  const famNow = effFamilies(entry, annotation);
  const primary = effPrimary(entry, annotation);
  const adapt = async (as: 'ability' | 'passive') => {
    const created = await attempt(() => adaptResearch([entry], new Map(annotation ? [[entry.id, annotation]] : []), as), `Created ${as} from ${entry.original_name}`);
    if (created) nav(created.kind === 'ability' ? `/abilities/${created.id}` : `/passives/${created.id}`);
  };
  const appl = a.applicability ?? suggestedApplicability(entry);
  const adaptAs: 'ability' | 'passive' = appl === 'passive' || appl === 'ability_modifier' || appl === 'class_mechanic' ? 'passive' : appl === 'reference_only' ? (entry.kind === 'passive' ? 'passive' : 'ability') : 'ability';
  return (
    <div className="inspector" aria-label="Research inspector">
      <div className="row nowrap" style={{ gap: 8, marginBottom: 6 }}>
        <AbilityIcon kind="research" size={28} />
        <div style={{ minWidth: 0 }}>
          <h2 className="ellipsis" title={entry.original_name}>{entry.original_name}</h2>
          <div className="small muted">
            {entry.source_game} · {entry.profession}
            {entry.specialization ? ` / ${entry.specialization}` : ''} · {human(entry.content_type)} · {entry.kind}
            {entry.tier ? ` · ${entry.tier}` : ''}
          </div>
        </div>
        <div className="spacer" />
        <button className={`ghost icon ${a.favorite ? 'fav' : ''}`} aria-pressed={a.favorite} aria-label={a.favorite ? 'Remove favorite' : 'Add favorite'} onClick={() => upd((x) => ({ favorite: !x.favorite }), a.favorite ? 'Unfavorite' : 'Favorite')}>
          <Star size={16} fill={a.favorite ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className="row" style={{ marginBottom: 8 }}>
        <button className="primary" onClick={() => void adapt(adaptAs)} title="Create an original Mini RvR definition referencing this record. The research record is not changed.">
          <Wand2 size={14} /> Adapt as {adaptAs}
        </button>
        <button onClick={() => void adapt(adaptAs === 'ability' ? 'passive' : 'ability')}>
          Adapt as {adaptAs === 'ability' ? 'passive' : 'ability'}
        </button>
        <button aria-pressed={compare.includes(entry.id)} onClick={() => onToggleCompare(entry.id)} disabled={!compare.includes(entry.id) && compare.length >= 4} title="Side-by-side comparison holds 2 to 4 records">
          <GitCompare size={14} /> {compare.includes(entry.id) ? 'In comparison' : 'Compare'}
        </button>
      </div>

      {(entry.verification_status !== 'verified_source_api' || entry.verification_notes) && (
        <div className={`banner ${verificationTone(entry.verification_status) === 'ok' ? 'info' : 'warn'}`} style={{ marginBottom: 8 }}>
          {verificationTone(entry.verification_status) !== 'ok' && <AlertTriangle size={14} />}
          <div>
            <Badge tone={verificationTone(entry.verification_status)}>{human(entry.verification_status)}</Badge>{' '}
            <span className="small">{entry.verification_notes}</span>
          </div>
        </div>
      )}
      {entry._retired ? <div className="banner warn" style={{ marginBottom: 8 }}>This record was removed by the latest research import. It is kept because annotations or designs reference it.</div> : null}
      {entry.expansion_flag && (
        <div className="small" style={{ marginBottom: 6 }}>
          <Badge tone="warn">expansion</Badge> {String(entry.expansion_flag)}
        </div>
      )}

      <div className="section">
        <h4>Description</h4>
        <p className="small">{entry.description || <span className="faint">No description.</span>}</p>
        {entry.source_description && entry.source_description !== entry.description && (
          <>
            <h4 style={{ marginTop: 6 }}>Source description</h4>
            <p className="small muted">{entry.source_description}</p>
          </>
        )}
      </div>

      <div className="section">
        <h4>Classification</h4>
        <div className="small">
          Source: <strong>{entry.primary_archetype}</strong>
          {entry.secondary_archetypes.length ? ` (+ ${entry.secondary_archetypes.join(', ')})` : ''}
          {a.primaryArchetype || a.secondaryArchetypes ? (
            <>
              {' '}→ corrected: <strong>{primary}</strong>
              {effSecondary(entry, annotation).length ? ` (+ ${effSecondary(entry, annotation).join(', ')})` : ''}
            </>
          ) : null}
        </div>
        <div className="tiny faint">{entry.classification_rationale}</div>
      </div>

      <div className="section">
        <h4>Related mechanics</h4>
        <div className="row" style={{ gap: 4 }}>
          {famNow.length === 0 && <Badge tone="warn">No mechanic family</Badge>}
          {famNow.map((f) => (
            <span key={f} className="chip" title={famById.get(f)?.description}>
              {famById.get(f)?.name ?? f}
              {famById.get(f)?.origin === 'custom' ? ' (custom)' : ''}
            </span>
          ))}
        </div>
        <div className="row" style={{ gap: 4, marginTop: 4 }}>
          {tagsNow.length === 0 && <Badge tone="warn">No mechanic tags</Badge>}
          {tagsNow.map((t) => (
            <span key={t} className={`chip ${a.addedTags.includes(t) ? 'added' : ''}`} title={tagById.get(t)?.definition}>
              {tagById.get(t)?.label ?? t}
            </span>
          ))}
          {a.removedTags.map((t) => (
            <span key={t} className="chip removed" title="Removed by your annotation">
              {tagById.get(t)?.label ?? t}
            </span>
          ))}
        </div>
      </div>

      <SourceValues entry={entry} />

      <div className="section">
        <h4>Research sources</h4>
        <div className="col" style={{ gap: 2 }}>
          {entry.source_urls.map((u) => (
            <a key={u} className="small ellipsis" href={u} target="_blank" rel="noreferrer noopener" title={u}>
              {u} <ExternalLink size={11} />
            </a>
          ))}
        </div>
        <div className="tiny faint">
          Retrieved {entry.retrieved_at} · {entry.source_version} · <span className="mono">{entry.id}</span>
        </div>
      </div>

      <div className="section">
        <h4>Mini RvR adaptations ({adaptations.length})</h4>
        {adaptations.length === 0 ? (
          <div className="small faint">Not adapted yet.</div>
        ) : (
          <div className="col" style={{ gap: 3 }}>
            {adaptations.map((x) => (
              <Link key={x.id} to={x.kind === 'ability' ? `/abilities/${x.id}` : `/passives/${x.id}`} className="row nowrap small">
                <EntityIcon entity={x} size={18} /> {x.name} <StatusBadge status={x.status} />
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="section annotation">
        <h4>Your annotations</h4>
        <div className="grid2">
          <Field label="Corrected primary archetype">
            <Select<Archetype | ''>
              ariaLabel="Corrected primary archetype"
              value={a.primaryArchetype ?? ''}
              onChange={(v) => upd(() => ({ primaryArchetype: v || null }), 'Correct archetype')}
              options={[{ value: '', label: `Keep source (${entry.primary_archetype})` }, ...ARCHETYPES.map((x) => ({ value: x, label: x }))]}
            />
          </Field>
          <Field label="Applicability">
            <Select
              ariaLabel="Applicability"
              value={a.applicability ?? ''}
              onChange={(v) => upd(() => ({ applicability: (v || null) as ResearchAnnotation['applicability'] }), 'Set applicability')}
              options={[{ value: '', label: `Not classified (suggested: ${APPLICABILITY_LABELS[suggestedApplicability(entry)]})` }, ...APPLICABILITY.map((x) => ({ value: x, label: APPLICABILITY_LABELS[x] }))]}
            />
          </Field>
          <Field label="Review status">
            <Select ariaLabel="Review status" value={a.reviewStatus} onChange={(v) => upd(() => ({ reviewStatus: v }), 'Set review status')} options={REVIEW_STATUSES.map((x) => ({ value: x, label: human(x) }))} />
          </Field>
          <Field label="Relevance">
            <Select ariaLabel="Relevance" value={a.relevance} onChange={(v) => upd(() => ({ relevance: v }), 'Set relevance')} options={RELEVANCE.map((x) => ({ value: x, label: human(x) }))} />
          </Field>
        </div>
        <Field label="Secondary archetypes">
          <div className="row">
            <ChipSelect values={effSecondary(entry, annotation)} options={ARCHETYPES} onChange={(v) => upd(() => ({ secondaryArchetypes: v as Archetype[] }), 'Correct secondary archetypes')} placeholder="Add archetype…" />
            {a.secondaryArchetypes && (
              <button className="small ghost" onClick={() => upd(() => ({ secondaryArchetypes: null }), 'Reset secondary archetypes')}>
                Reset to source
              </button>
            )}
          </div>
        </Field>
        <Field label="Mechanic tags (add or remove)">
          <ChipSelect
            values={tagsNow}
            options={tags.map((t) => ({ value: t.id, label: t.label }))}
            onChange={(next) => {
              const added = next.filter((t) => !tagsNow.includes(t));
              const removed = tagsNow.filter((t) => !next.includes(t));
              upd((x) => {
                let cur = x;
                for (const t of added) cur = { ...cur, ...tagPatch(entry, cur, t, true) };
                for (const t of removed) cur = { ...cur, ...tagPatch(entry, cur, t, false) };
                return { addedTags: cur.addedTags, removedTags: cur.removedTags };
              }, 'Edit tags');
            }}
            placeholder="Add tag…"
          />
        </Field>
        <Field label="Custom mechanic families">
          <ChipSelect values={a.customFamilyIds} options={families.filter((f) => f.origin === 'custom').map((f) => ({ value: f.id, label: f.name }))} onChange={(v) => upd(() => ({ customFamilyIds: v }), 'Edit custom families')} placeholder="Add custom family…" />
        </Field>
        <Field label="Shortlists">
          <ChipSelect values={a.shortlistIds} options={shortlists.map((s) => ({ value: s.id, label: s.name }))} onChange={(v) => upd(() => ({ shortlistIds: v }), 'Edit shortlists')} placeholder="Add to shortlist…" />
        </Field>
        <Field label="Design notes">
          <TextArea ariaLabel="Design notes" value={a.notes} rows={4} onChange={(v) => upd(() => ({ notes: v }), 'Edit research notes')} />
        </Field>
        <div className="tiny faint">Annotations are stored separately. The original research record is never modified.</div>
      </div>
    </div>
  );
}
