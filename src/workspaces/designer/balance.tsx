/** Live balance estimate panels for the designers (not a combat simulation; see domain/balance.ts). */
import { useMemo } from 'react';
import type { Ability, Effect, Passive, Quantity, ScenarioProfile } from '@/domain/types';
import type { BalanceContext, Metric } from '@/domain/balance';
import { effectDef, effectQuantity } from '@/domain/effects';
import { fmtNum, fmtQ } from '@/domain/quantity';
import { useRules, useScenarios } from '@/state/data';
import { useViewState } from '@/state/prefs';
import { Badge, Select } from '@/ui/components';
import { UNIT_LABELS, type Unit } from '@/domain/types';
import type { ModificationResult } from '@/domain/modifiers';

export function fmtMetric(m: Metric): string {
  if (m.status === 'not_applicable') return 'n/a';
  if (m.value === null) return m.status === 'invalid' ? 'invalid' : 'unknown';
  const u = m.unit === 'hp/s' || m.unit === 'hp/res' ? m.unit : m.unit === 'per_encounter' ? '/encounter' : UNIT_LABELS[m.unit as Unit] ?? m.unit;
  if (m.unit === '%') return `${fmtNum(m.value, 1)}%`;
  return `${fmtNum(m.value)}${u ? ` ${u}` : ''}`;
}

/** Scenario picker + context shared by both designers (choice remembered). */
export function useBalanceContext(): { ctx: BalanceContext | null; scenarios: ScenarioProfile[]; scenarioId: string; setScenarioId: (s: string) => void } {
  const rules = useRules();
  const scenarios = useScenarios();
  const [scenarioId, setScenarioId] = useViewState<string>('designer.scenario', 'scn_small_group');
  const scenario = scenarios.find((s) => s.id === scenarioId) ?? scenarios[0];
  const ctx = useMemo(() => (rules && scenario ? { rules, scenario } : null), [rules, scenario]);
  return { ctx, scenarios, scenarioId: scenario?.id ?? scenarioId, setScenarioId };
}

export function ScenarioSelect({ scenarios, value, onChange }: { scenarios: ScenarioProfile[]; value: string; onChange: (v: string) => void }) {
  return <Select ariaLabel="Balance scenario" value={value} onChange={onChange} options={scenarios.map((s) => ({ value: s.id, label: s.name }))} />;
}

export function MetricsTable({ metrics }: { metrics: Metric[] }) {
  if (!metrics.length) return <div className="small faint">No numeric metrics for these effects yet.</div>;
  return (
    <table className="dt compact metric-row" aria-label="Balance metrics">
      <tbody>
        {metrics.map((m) => (
          <tr key={m.key} title={[...m.assumptions, m.note].filter(Boolean).join('\n')}>
            <td>{m.label}</td>
            <td className={`num ${m.value === null ? 'faint' : ''}`}>{fmtMetric(m)}</td>
            <td>
              <Badge tone={m.kind === 'expected' ? 'info' : undefined}>{m.kind}</Badge>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const NUMERIC_FIELDS: [keyof Ability, string][] = [
  ['cooldown', 'Cooldown'],
  ['castTime', 'Cast time'],
  ['channelDuration', 'Channel'],
  ['range', 'Range'],
  ['areaRadius', 'Area radius'],
  ['maxTargets', 'Max targets'],
  ['resourceCost', 'Resource cost'],
];

const same = (a: Quantity | null, b: Quantity | null) => JSON.stringify(a) === JSON.stringify(b);

/** Original vs modified values for one ability (spec §11.5). */
export function ModifiedValues({ result }: { result: ModificationResult }) {
  const { original: o, modified: m } = result;
  const rows: { label: string; before: string; after: string }[] = [];
  for (const [k, label] of NUMERIC_FIELDS) if (!same(o[k] as Quantity, m[k] as Quantity)) rows.push({ label, before: fmtQ(o[k] as Quantity), after: fmtQ(m[k] as Quantity) });
  const origById = new Map(o.effects.map((e) => [e.id, e]));
  for (const e of m.effects) {
    const before = origById.get(e.id);
    const def = effectDef(e.type);
    if (!before) {
      rows.push({ label: `Added effect: ${def?.label ?? e.type}`, before: '—', after: 'added' });
      continue;
    }
    for (const p of def?.params ?? []) {
      if (p.kind !== 'quantity') continue;
      const a = effectQuantity(before, p.key);
      const b = effectQuantity(e, p.key);
      if (!same(a, b)) rows.push({ label: `${def?.label}: ${p.label}`, before: fmtQ(a), after: fmtQ(b) });
    }
  }
  for (const e of o.effects) if (!m.effects.some((x: Effect) => x.id === e.id)) rows.push({ label: `Removed effect: ${effectDef(e.type)?.label ?? e.type}`, before: 'present', after: 'removed' });
  if (m.weaponRequirements !== o.weaponRequirements) rows.push({ label: 'Weapon requirements', before: o.weaponRequirements || '—', after: m.weaponRequirements || '—' });
  return (
    <div className="col" style={{ gap: 4 }}>
      {rows.length === 0 ? (
        <div className="small faint">No numerical change (the modifiers may be descriptive, or values are unknown).</div>
      ) : (
        <table className="dt compact">
          <thead>
            <tr>
              <th>Property</th>
              <th className="num">Original</th>
              <th className="num">Modified</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td>{r.label}</td>
                <td className="num">{r.before}</td>
                <td className="num changed">{r.after}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {result.applied.some((a) => a.conditional) && <div className="tiny faint">Includes conditional modifiers (rules with a trigger other than "always", or with conditions), shown as values while the condition holds.</div>}
      {result.conflicts.map((c) => (
        <div key={c} className="warn-item warning small">{c}</div>
      ))}
      {result.notes.map((c) => (
        <div key={c} className="tiny muted">{c}</div>
      ))}
    </div>
  );
}

export const MODIFIER_ORDER_NOTE =
  'Modifier order: "set" replaces the base value (several different sets conflict; the last passive wins), "add" values are summed, then "percent" values are summed and applied once, then "multiply" factors are multiplied: final = (base or set + Σadd) × (1 + Σpercent/100) × Πmultiply. Results below zero clamp to 0 and are flagged. Unknown base values stay unknown. Text changes are listed, not interpreted.';

export function passiveNames(abilities: Ability[], passives: Passive[]): (id: string) => string {
  const m = new Map<string, string>([...abilities, ...passives].map((x) => [x.id, x.name]));
  return (id) => m.get(id) ?? '(missing)';
}
