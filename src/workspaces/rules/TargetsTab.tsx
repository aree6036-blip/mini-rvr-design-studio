import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ABILITY_CATEGORIES, ARCHETYPES, BALANCE_METRICS, type BalanceTarget } from '@/domain/types';
import { analyzeAbility } from '@/domain/balance';
import { checkTargets } from '@/domain/validation';
import { deleteTarget, newTarget, saveTarget } from '@/db/balanceOps';
import { useAbilities, useClasses, useRules, useScenarios, useTargets } from '@/state/data';
import { useViewState } from '@/state/prefs';
import { Checkbox, NumberInput, Select, TextInput, confirmAction } from '@/ui/components';
import { attempt } from '@/ui/toast';
import { ScenarioSelect } from '../designer/balance';

type ScopeKind = BalanceTarget['scope']['kind'];

export function TargetsTab() {
  const targets = useTargets();
  const abilities = useAbilities();
  const classes = useClasses();
  const rules = useRules();
  const scenarios = useScenarios();
  const [scnId, setScnId] = useViewState<string>('rules.targetScenario', 'scn_small_group');
  const [open, setOpen] = useState<string | null>(null);
  const scenario = scenarios.find((s) => s.id === scnId) ?? scenarios[0];

  const violators = useMemo(() => {
    const out = new Map<string, { id: string; name: string }[]>();
    if (!rules || !scenario) return out;
    const caps = new Set<string>();
    for (const c of classes) for (const p of c.masteryPaths) for (const n of p.nodes) if (n.rank === 10 && n.refId) caps.add(n.refId);
    const live = abilities.filter((a) => !a.archived);
    for (const a of live) {
      const an = analyzeAbility(a, { rules, scenario });
      for (const t of targets) {
        if (checkTargets(a, an, [t], { archetype: a.primaryArchetype, capstone: caps.has(a.id) }).length) {
          const l = out.get(t.id) ?? [];
          l.push({ id: a.id, name: a.name });
          out.set(t.id, l);
        }
      }
    }
    return out;
  }, [abilities, classes, rules, scenario, targets]);

  const save = (t: BalanceTarget) => void attempt(() => saveTarget(t, { coalesce: true }));
  const del = async (t: BalanceTarget) => {
    if (await confirmAction('Delete balance target', `Delete target "${t.label}"?`, 'Delete', true)) await attempt(() => deleteTarget(t));
  };
  const setScope = (t: BalanceTarget, kind: ScopeKind) =>
    save({ ...t, scope: kind === 'all' ? { kind } : kind === 'capstone' ? { kind } : kind === 'category' ? { kind, category: ABILITY_CATEGORIES[0] } : { kind, archetype: ARCHETYPES[0] } });

  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="small faint">
        Balance targets are designer-defined acceptable ranges. Abilities outside a range are flagged; values are never changed automatically. Empty min or max means no bound.
      </div>
      <div className="row" style={{ alignItems: 'center' }}>
        <span className="lbl small">Scenario for "Outside range"</span>
        <ScenarioSelect scenarios={scenarios} value={scenario?.id ?? scnId} onChange={setScnId} />
        <div className="spacer" />
        <button className="small primary" onClick={() => void attempt(() => saveTarget(newTarget()))}>
          Add target
        </button>
      </div>
      <div className="scroll-pane">
        <table className="dt compact tgt" aria-label="Balance targets">
          <thead>
            <tr>
              <th>On</th>
              <th>Label</th>
              <th>Metric</th>
              <th>Scope</th>
              <th></th>
              <th>Min</th>
              <th>Max</th>
              <th>Notes</th>
              <th>Outside range</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {targets.length === 0 && (
              <tr>
                <td colSpan={10} className="faint">
                  No targets yet.
                </td>
              </tr>
            )}
            {targets.map((t) => {
              const bad = t.min !== null && t.max !== null && t.min > t.max;
              const v = violators.get(t.id) ?? [];
              return (
                <tr key={t.id}>
                  <td>
                    <Checkbox checked={t.enabled} onChange={(x) => save({ ...t, enabled: x })} label={<span className="sr-only" style={{ position: 'absolute', left: -9999 }}>Enabled {t.label}</span>} />
                  </td>
                  <td>
                    <TextInput ariaLabel={`Target label ${t.label}`} value={t.label} onChange={(x) => save({ ...t, label: x })} />
                  </td>
                  <td>
                    <Select ariaLabel={`Metric ${t.label}`} value={t.metric} onChange={(x) => save({ ...t, metric: x })} options={BALANCE_METRICS} />
                  </td>
                  <td>
                    <Select ariaLabel={`Scope ${t.label}`} value={t.scope.kind} onChange={(x) => setScope(t, x)} options={['all', 'category', 'archetype', 'capstone']} />
                  </td>
                  <td>
                    {t.scope.kind === 'category' && <Select ariaLabel={`Category ${t.label}`} value={t.scope.category} onChange={(x) => save({ ...t, scope: { kind: 'category', category: x } })} options={ABILITY_CATEGORIES} />}
                    {t.scope.kind === 'archetype' && <Select ariaLabel={`Archetype ${t.label}`} value={t.scope.archetype} onChange={(x) => save({ ...t, scope: { kind: 'archetype', archetype: x } })} options={ARCHETYPES} />}
                  </td>
                  <td>
                    <NumberInput ariaLabel={`Min ${t.label}`} value={t.min} placeholder="none" onChange={(x) => save({ ...t, min: x })} />
                  </td>
                  <td>
                    <NumberInput ariaLabel={`Max ${t.label}`} value={t.max} placeholder="none" onChange={(x) => save({ ...t, max: x })} />
                    {bad && <div className="tiny" style={{ color: 'var(--warn)' }}>Min is above max.</div>}
                  </td>
                  <td>
                    <TextInput ariaLabel={`Notes ${t.label}`} value={t.notes} onChange={(x) => save({ ...t, notes: x })} />
                  </td>
                  <td>
                    {t.enabled ? (
                      <button className="small" aria-expanded={open === t.id} aria-label={`Outside range count ${t.label}`} disabled={v.length === 0} onClick={() => setOpen(open === t.id ? null : t.id)}>
                        {v.length}
                      </button>
                    ) : (
                      <span className="faint">off</span>
                    )}
                    {open === t.id && (
                      <div className="col tiny" style={{ gap: 2, marginTop: 3 }}>
                        {v.map((a) => (
                          <Link key={a.id} to={`/abilities/${a.id}`}>
                            {a.name}
                          </Link>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>
                    <button className="small danger" aria-label={`Delete target ${t.label}`} onClick={() => void del(t)}>
                      Delete
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
