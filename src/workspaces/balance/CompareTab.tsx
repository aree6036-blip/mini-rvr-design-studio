import { Link } from 'react-router-dom';
import type { Metric } from '@/domain/balance';
import type { LabAbility } from '@/domain/lab';
import type { ScenarioProfile } from '@/domain/types';
import { effectDef, effectQuantity } from '@/domain/effects';
import { fmtQ } from '@/domain/quantity';
import { Badge, Empty } from '@/ui/components';
import { EntityIcon } from '@/ui/icons';
import { ModifiedValues, fmtMetric } from '../designer/balance';
import { Note, metricTitle } from './shared';
import { ScenarioSummary } from './ScenarioSummary';

export function CompareTab({ abilities, scenario, openKeys }: { abilities: LabAbility[]; scenario: ScenarioProfile; openKeys: Set<string> }) {
  if (!abilities.length) return <Empty title="Nothing selected">Tick abilities in the Abilities tab (up to 6) and press "Compare selected".</Empty>;
  const keys: string[] = [];
  const labels = new Map<string, Metric>();
  for (const a of abilities) for (const m of a.modified.metrics) if (!labels.has(m.key)) { labels.set(m.key, m); keys.push(m.key); }
  const direct: [string, (a: LabAbility) => string][] = [
    ['Cooldown', (a) => fmtQ(a.mod.modified.cooldown)],
    ['Cast time', (a) => fmtQ(a.mod.modified.castTime)],
    ['Channel', (a) => fmtQ(a.mod.modified.channelDuration)],
    ['Range', (a) => fmtQ(a.mod.modified.range)],
    ['Area radius', (a) => fmtQ(a.mod.modified.areaRadius)],
    ['Max targets', (a) => fmtQ(a.mod.modified.maxTargets)],
    ['Resource cost', (a) => `${fmtQ(a.mod.modified.resourceCost)}${a.mod.modified.resourceType ? ` ${a.mod.modified.resourceType}` : ''}`],
    ['Resource generation', (a) => fmtQ(a.mod.modified.resourceGeneration)],
    ['Category', (a) => a.mod.modified.category],
    ['Activation', (a) => a.mod.modified.activation],
  ];
  const w = `${100 / abilities.length}%`;
  const cols = (f: (a: LabAbility) => React.ReactNode) => abilities.map((a) => <td key={a.entry.ability.id}>{f(a)}</td>);
  return (
    <div className="col" style={{ gap: 8 }}>
      <Note>
        Side-by-side values are the modified values under scenario "{scenario.name}". Metrics keep their own units: nothing is added up or ranked into a score. "—" means the metric does not apply to that ability.
      </Note>
      <table className="dt compact bal-cmp" aria-label="Ability comparison">
        <thead>
          <tr>
            <th style={{ width: 170 }}>Property</th>
            {abilities.map((a) => (
              <th key={a.entry.ability.id} style={{ width: w }}>
                <span className="row nowrap" style={{ gap: 5 }}>
                  <EntityIcon entity={a.entry.ability} size={20} />
                  <Link to={`/abilities/${a.entry.ability.id}`}>{a.entry.ability.name}</Link>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr><td className="group" colSpan={abilities.length + 1}>Direct properties</td></tr>
          {direct.map(([label, f]) => (
            <tr key={label}>
              <td>{label}</td>
              {cols((a) => f(a))}
            </tr>
          ))}
          <tr><td className="group" colSpan={abilities.length + 1}>Individual effects</td></tr>
          <tr>
            <td>Effects</td>
            {cols((a) =>
              a.mod.modified.effects.length === 0 ? (
                <span className="faint">none</span>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 14 }}>
                  {a.mod.modified.effects.map((e) => {
                    const def = effectDef(e.type);
                    const params = (def?.params ?? []).filter((p) => p.kind === 'quantity').map((p) => `${p.label}: ${fmtQ(effectQuantity(e, p.key))}`);
                    return (
                      <li key={e.id} className="small">
                        <strong>{def?.label ?? e.type}</strong> <span className="faint">→ {e.target}</span>
                        {params.length > 0 && <div className="tiny muted">{params.join(', ')}</div>}
                      </li>
                    );
                  })}
                </ul>
              ),
            )}
          </tr>
          <tr><td className="group" colSpan={abilities.length + 1}>Numerical estimates (modified values)</td></tr>
          {keys.map((k) => {
            const lbl = labels.get(k)!;
            return (
              <tr key={k} data-metric-key={k}>
                <td title={metricTitle(lbl)}>
                  {lbl.label} <Badge tone={lbl.kind === 'expected' ? 'info' : undefined}>{lbl.kind}</Badge>
                </td>
                {abilities.map((a) => {
                  const m = a.modified.metrics.find((x) => x.key === k);
                  return m ? (
                    <td key={a.entry.ability.id} className={`num ${m.value === null ? 'faint' : ''}`} title={metricTitle(m)}>
                      {fmtMetric(m)} <Badge tone={m.kind === 'expected' ? 'info' : undefined}>{m.kind}</Badge>
                    </td>
                  ) : (
                    <td key={a.entry.ability.id} className="num faint">—</td>
                  );
                })}
              </tr>
            );
          })}
          <tr><td className="group" colSpan={abilities.length + 1}>Original vs modified</td></tr>
          <tr>
            <td>Passive changes</td>
            {cols((a) => (a.changed ? <ModifiedValues result={a.mod} /> : <span className="small faint">No passive modifies this ability.</span>))}
          </tr>
          <tr><td className="group" colSpan={abilities.length + 1}>Warnings</td></tr>
          <tr>
            <td>Warnings</td>
            {cols((a) =>
              a.warnings.length === 0 ? (
                <span className="faint">none</span>
              ) : (
                <div className="col" style={{ gap: 3 }}>
                  {a.warnings.map((x) => (
                    <div key={`${x.code}|${x.detailKey}`} className={`warn-item ${x.severity} small`}>
                      {x.message}
                      {!openKeys.has(`${x.entityId}|${x.code}|${x.detailKey}`) && <span className="tiny faint"> (acknowledged)</span>}
                    </div>
                  ))}
                </div>
              ),
            )}
          </tr>
          <tr><td className="group" colSpan={abilities.length + 1}>Design notes</td></tr>
          <tr>
            <td>Design notes</td>
            {cols((a) => (a.entry.ability.designNotes.trim() ? <span className="small" style={{ whiteSpace: 'pre-wrap' }}>{a.entry.ability.designNotes}</span> : <span className="faint">none</span>))}
          </tr>
        </tbody>
      </table>
      <div className="bal-box">
        <div className="small" style={{ fontWeight: 600, marginBottom: 2 }}>Scenario assumptions used</div>
        <ScenarioSummary scenario={scenario} full />
      </div>
    </div>
  );
}
