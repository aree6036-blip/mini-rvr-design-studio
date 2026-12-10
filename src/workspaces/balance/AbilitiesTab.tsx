import { Link } from 'react-router-dom';
import type { Metric } from '@/domain/balance';
import type { LabAbility, LabFollowUp } from '@/domain/lab';
import type { Id } from '@/domain/types';
import { SOURCE_LABELS } from '@/domain/loadout';
import { Badge, Empty } from '@/ui/components';
import { EntityIcon } from '@/ui/icons';
import { fmtMetric } from '../designer/balance';
import { InactiveModifierList } from './derivedViews';
import { MetricList, metricTitle } from './shared';

export const MAX_COMPARE = 6;

const COLUMNS: { key: string; label: string; help: string }[] = [
  { key: 'cooldown', label: 'Cooldown', help: 'Seconds. Theoretical (the ability definition).' },
  { key: 'damage_per_use', label: 'Damage / use', help: 'HP, raw single-target damage before mitigation, hit chance and crits. Theoretical.' },
  { key: 'expected_damage_per_target', label: 'Exp. dmg / target', help: 'HP per target after scenario hit chance, crits and target mitigation. Expected.' },
  { key: 'damage_per_cooldown_second', label: 'Dmg / cooldown s', help: 'HP per second of the ability cycle (max of cooldown, cast + channel, GCD). Theoretical, NOT combat DPS.' },
  { key: 'healing_per_use', label: 'Healing / use', help: 'HP, raw healing per target. Theoretical.' },
  { key: 'effective_healing', label: 'Eff. healing', help: 'HP after healing modifiers and scenario availability, all targets. Expected.' },
  { key: 'control_duration', label: 'Control dur.', help: 'Seconds, sum of crowd-control durations per use. Theoretical.' },
  { key: 'control_uptime', label: 'Control uptime', help: 'Percent of the cycle one target is controlled. Theoretical.' },
  { key: 'effect_uptime', label: 'Max effect uptime', help: 'Percent, highest buff or debuff uptime. Theoretical.' },
  { key: 'resource_cost', label: 'Cost', help: 'Resource points per use. Theoretical.' },
];

const find = (ms: Metric[], key: string) => ms.find((m) => m.key === key);

function Cell({ mod, orig }: { mod?: Metric; orig?: Metric }) {
  if (!mod && !orig) return <td className="num faint">—</td>;
  const m = mod ?? orig!;
  const differs = !!mod && !!orig && (mod.value !== orig.value || mod.status !== orig.status);
  return (
    <td className="num bal-cell" title={metricTitle(m)}>
      <span className={differs ? 'changed' : m.value === null ? 'faint' : ''}>{fmtMetric(m)}</span>
      {differs && orig && <span className="bal-orig" aria-label={`original ${fmtMetric(orig)}`}> ← {fmtMetric(orig)}</span>}
    </td>
  );
}

export function AbilitiesTab({ abilities, followUps, names, openKeys, selected, setSelected, onCompare }: { abilities: LabAbility[]; followUps: LabFollowUp[]; names: (id: Id) => string; openKeys: Set<string>; selected: string[]; setSelected: (v: string[]) => void; onCompare: () => void }) {
  if (!abilities.length)
    return (
      <Empty title="No abilities to analyse">
        This subject contains no abilities. Add abilities to a class in the <Link to="/classes">Class Builder</Link>, or design them in <Link to="/abilities">Abilities</Link>.
      </Empty>
    );
  const toggle = (id: string, on: boolean) => {
    if (on) {
      if (selected.length >= MAX_COMPARE) return;
      setSelected([...selected, id]);
    } else setSelected(selected.filter((x) => x !== id));
  };
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="row">
        <button className="small primary" disabled={selected.length < 1} onClick={onCompare}>
          Compare selected ({selected.length}/{MAX_COMPARE})
        </button>
        {selected.length > 0 && (
          <button className="small" onClick={() => setSelected([])}>
            Clear selection
          </button>
        )}
        <span className="tiny faint">Cells show the modified value (enabled passives applied); the original is struck through when it differs. Units are never combined.</span>
      </div>
      <table className="dt compact" aria-label="Ability metrics">
        <thead>
          <tr>
            <th aria-label="Select for comparison" />
            <th>Ability</th>
            <th>Sources</th>
            {COLUMNS.map((c) => (
              <th key={c.key} className="num" title={c.help}>
                {c.label}
              </th>
            ))}
            <th className="num" title="Open warnings (not acknowledged or dismissed)">
              Warnings
            </th>
          </tr>
        </thead>
        <tbody>
          {abilities.map((a) => {
            const ab = a.entry.ability;
            const id = ab.id;
            const sel = selected.includes(id);
            const open = a.warnings.filter((w) => openKeys.has(`${w.entityId}|${w.code}|${w.detailKey}`)).length;
            return (
              <tr key={id} data-ability-id={id} className={sel ? 'sel' : ''}>
                <td>
                  <input type="checkbox" aria-label={`Select ${ab.name} for comparison`} checked={sel} disabled={!sel && selected.length >= MAX_COMPARE} onChange={(e) => toggle(id, e.target.checked)} />
                </td>
                <td>
                  <span className="row nowrap" style={{ gap: 5 }}>
                    <EntityIcon entity={ab} size={20} />
                    <Link to={`/abilities/${id}`}>{ab.name}</Link>
                    {a.changed && <Badge tone="accent" title="Enabled passives change at least one value">modified</Badge>}
                  </span>
                </td>
                <td>
                  <span className="row" style={{ gap: 3 }}>
                    {a.entry.sources.map((s) => (
                      <Badge key={s}>{SOURCE_LABELS[s]}</Badge>
                    ))}
                    {a.entry.capstone && <Badge tone="accent" title="Rank-10 mastery node">Capstone</Badge>}
                  </span>
                </td>
                {COLUMNS.map((c) => (
                  <Cell key={c.key} mod={find(a.modified.metrics, c.key)} orig={find(a.original.metrics, c.key)} />
                ))}
                <td className="num">{open > 0 ? <Badge tone="warn">{open}</Badge> : <span className="faint">0</span>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {abilities.some((a) => a.mod.inactive.length > 0) && (
        <section className="bal-box col" style={{ gap: 4 }} aria-label="Inactive modifiers">
          <h4>Inactive modifiers</h4>
          <div className="tiny faint">These passive modifiers target an ability but are not applied in the evaluated state (disabled, or a condition such as the wielded weapon is false).</div>
          {abilities
            .filter((a) => a.mod.inactive.length > 0)
            .map((a) => (
              <div key={a.entry.ability.id} data-inactive-ability={a.entry.ability.id}>
                <strong className="small">{a.entry.ability.name}</strong>
                <InactiveModifierList inactive={a.mod.inactive} names={names} />
              </div>
            ))}
        </section>
      )}
      <section className="col" style={{ gap: 6 }} aria-label="Conditional follow-ups">
        <h4>Conditional follow-ups</h4>
        {followUps.length === 0 ? (
          <div className="small faint">No ability in this subject has a configured follow-up.</div>
        ) : (
          followUps.map((f) => (
            <div role="group" key={`${f.initialId}-${f.ability.id}`} className="bal-box col" style={{ gap: 4 }} data-followup-of={f.initialId} aria-label={`Follow-up ${f.ability.name}`}>
              <div className="row">
                <Link to={`/abilities/${f.ability.id}`}><strong>{f.ability.name}</strong></Link>
                <Badge tone="info">follow-up of {f.initialName}</Badge>
                <Badge title="Not included in any per-use value or sum">analysed separately</Badge>
              </div>
              <div className="tiny muted">{f.note}</div>
              <MetricList label={`${f.ability.name} follow-up metrics`} metrics={f.analysis.metrics} />
              {f.analysis.unsupported.length > 0 && <div className="tiny warn-text">Unsupported effects: {f.analysis.unsupported.join('; ')}</div>}
            </div>
          ))
        )}
      </section>
    </div>
  );
}
