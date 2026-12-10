/**
 * Views of the structured mechanics shared by the Player Preview and the Balance Lab:
 * effect state badges (never colour alone), the derived-attribute panel and inactive modifiers.
 */
import { Ban, CircleCheck, CircleHelp } from 'lucide-react';
import type { DerivedReport, EffectState } from '@/domain/derived';
import type { InactiveModifier } from '@/domain/modifiers';
import { describeModifier } from '@/domain/descriptions';
import { fmtNum } from '@/domain/quantity';
import { Badge } from '@/ui/components';
import type { Id } from '@/domain/types';

export const STATE_LABELS: Record<EffectState, string> = { active: 'Active', conditional: 'Conditional', inactive: 'Inactive' };
const STATE_TONE: Record<EffectState, 'ok' | 'warn' | 'danger' | undefined> = { active: 'ok', conditional: 'warn', inactive: undefined };

/** State badge: icon + text, so the state is never conveyed by colour alone. */
export function StateBadge({ state, title }: { state: EffectState; title?: string }) {
  const Icon = state === 'active' ? CircleCheck : state === 'conditional' ? CircleHelp : Ban;
  return (
    <Badge tone={STATE_TONE[state]} title={title ?? STATE_LABELS[state]}>
      <span className="row nowrap" style={{ gap: 3 }} data-state={state}>
        <Icon size={11} aria-hidden="true" />
        {STATE_LABELS[state]}
      </span>
    </Badge>
  );
}

function fmtUnit(v: number | null, unit: string, unsupported = false): string {
  if (unsupported) return 'unsupported';
  if (v === null) return 'unknown';
  if (unit === '%') return `${fmtNum(v, 2)}%`;
  if (unit === 'x') return `×${fmtNum(v, 3)}`;
  if (unit === 'hp') return `${fmtNum(v, 1)} HP`;
  if (unit === 'studs_per_s') return `${fmtNum(v, 2)} studs/s`;
  if (unit === 's') return `${fmtNum(v, 2)} s`;
  return fmtNum(v, 2);
}

function Sources({ sources, conditional, inactive }: { sources: string[]; conditional: string[]; inactive?: string[] }) {
  if (!sources.length && !conditional.length && !(inactive ?? []).length) return <span className="faint">none</span>;
  return (
    <div className="col" style={{ gap: 1 }}>
      {sources.length > 0 && <div className="tiny"><strong>Applied:</strong> {sources.join('; ')}</div>}
      {conditional.length > 0 && <div className="tiny muted"><strong>Conditional (not applied):</strong> {conditional.join('; ')}</div>}
      {(inactive ?? []).length > 0 && <div className="tiny muted"><strong>Inactive (not applied):</strong> {inactive!.join('; ')}</div>}
    </div>
  );
}

const UNSUPPORTED_CALCULATIONS = [
  'Barrier absorbed damage, waste and overwrites: needs a damage-timing model (no combat simulation).',
  'Diminishing returns and crowd-control immunity are not applied to the duration table.',
  'Conditional effects that depend on combat state (health, buffs, positioning, events) are listed but never applied.',
  'Frequency of conditional follow-ups is not estimated.',
];

export function unsupportedList(derived: DerivedReport, extra: string[] = []): string[] {
  const rows = derived.attributes.filter((a) => !a.supported).map((a) => `${a.label}: ${a.note ?? 'unsupported'}`);
  return [...rows, ...UNSUPPORTED_CALCULATIONS, ...extra];
}

/** Derived attributes: original vs modified, with sources, conditional lists and assumptions. */
export function DerivedPanel({ derived, extraUnsupported = [] }: { derived: DerivedReport; extraUnsupported?: string[] }) {
  const outgoing = derived.attributes.find((a) => a.key === 'damage_dealt');
  const attrs = derived.attributes.filter((a) => a.key !== 'damage_dealt');
  const survivability = derived.survivability;
  return (
    <div role="group" className="col" style={{ gap: 10 }} aria-label="Derived attributes">
      <div>
        <h4>Attributes</h4>
        <table className="dt compact" aria-label="Derived attribute table">
          <thead>
            <tr>
              <th>Attribute</th>
              <th className="num">Original</th>
              <th className="num">Modified</th>
              <th>Sources</th>
            </tr>
          </thead>
          <tbody>
            {attrs.map((a) => {
              const changed = a.supported && a.original !== a.modified;
              return (
                <tr key={a.key} data-row={a.key}>
                  <td>
                    {a.label}
                    {!a.supported && <div className="tiny warn-text">Unsupported: {a.note}</div>}
                    {a.supported && a.note && <div className="tiny faint">{a.note}</div>}
                  </td>
                  <td className="num" data-cell="original">{fmtUnit(a.original, a.unit)}</td>
                  <td className={`num ${changed ? 'changed' : ''}`} data-cell="modified">{fmtUnit(a.modified, a.unit, !a.supported)}</td>
                  <td><Sources sources={a.sources} conditional={a.conditional} inactive={a.inactive} /></td>
                </tr>
              );
            })}
            <tr data-row="damage_dealt">
              <td>
                {outgoing?.label ?? 'Outgoing damage'}
                {outgoing && !outgoing.supported && <div className="tiny warn-text">Unsupported: {outgoing.note}</div>}
              </td>
              <td className="num" data-cell="original">{fmtUnit(outgoing?.original ?? 100, '%')}</td>
              <td className={`num ${outgoing && outgoing.original !== outgoing.modified ? 'changed' : ''}`} data-cell="modified">{fmtUnit(outgoing ? outgoing.modified : 100, '%', !!outgoing && !outgoing.supported)}</td>
              <td>{outgoing ? <Sources sources={outgoing.sources} conditional={outgoing.conditional} inactive={outgoing.inactive} /> : <span className="faint">none</span>}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div>
        <h4>Survivability from the attributes</h4>
        <table className="dt compact" aria-label="Derived survivability table">
          <thead>
            <tr>
              <th>Value</th>
              <th className="num">Original</th>
              <th className="num">Modified</th>
            </tr>
          </thead>
          <tbody>
            {survivability.map((s) => (
              <tr key={s.key} data-row={s.key} title={s.assumptions.join('\n')}>
                <td>
                  {s.label}
                  <details className="tiny faint">
                    <summary>Assumptions</summary>
                    {s.assumptions.map((a) => (
                      <div key={a}>{a}</div>
                    ))}
                  </details>
                </td>
                <td className="num" data-cell="original">{fmtUnit(s.original, s.unit)}</td>
                <td className={`num ${s.original !== s.modified ? 'changed' : ''}`} data-cell="modified">{fmtUnit(s.modified, s.unit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <h4>Incoming crowd-control duration (5 s reference effect)</h4>
        {derived.cc.length === 0 ? (
          <div className="small faint">No active or conditional crowd-control duration modifiers.</div>
        ) : (
          <table className="dt compact" aria-label="Crowd-control duration table">
            <thead>
              <tr>
                <th>Category</th>
                <th className="num">Original</th>
                <th className="num">Modified</th>
                <th>Sources</th>
              </tr>
            </thead>
            <tbody>
              {derived.cc.map((c) => (
                <tr key={c.category} data-row={`cc_${c.category}`}>
                  <td>{c.label}</td>
                  <td className="num" data-cell="original">{fmtUnit(c.original, 's')}</td>
                  <td className={`num ${c.original !== c.modified ? 'changed' : ''}`} data-cell="modified">{fmtUnit(c.modified, 's')}</td>
                  <td><Sources sources={c.sources} conditional={c.conditional} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div role="group" className="bal-note small" aria-label="Derived assumptions">
        <strong>Assumptions</strong>
        <ul style={{ margin: '2px 0 0 16px', padding: 0 }}>
          {derived.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </div>
      <div role="group" className="bal-box small" aria-label="Unsupported calculations">
        <strong>Unsupported attributes and calculations</strong>
        <ul style={{ margin: '2px 0 0 16px', padding: 0 }}>
          {unsupportedList(derived, extraUnsupported).map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Modifiers that target an ability but are not applied, each with its reason. */
export function InactiveModifierList({ inactive, names }: { inactive: InactiveModifier[]; names: (id: Id) => string }) {
  if (!inactive.length) return null;
  return (
    <ul className="col" style={{ gap: 2, margin: 0, paddingLeft: 16 }} aria-label="Inactive modifiers">
      {inactive.map((m, i) => (
        <li key={`${m.modifier.id}-${i}`} className="tiny" data-inactive-modifier>
          <StateBadge state="inactive" /> <strong>{m.passiveName}</strong>: {describeModifier(m.modifier, names)} <span className="muted">Not applied: {m.reason}</span>
        </li>
      ))}
    </ul>
  );
}
