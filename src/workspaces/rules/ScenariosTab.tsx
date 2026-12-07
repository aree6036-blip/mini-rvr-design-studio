import { useState } from 'react';
import type { ScenarioProfile } from '@/domain/types';
import { defaultScenarios } from '@/domain/factories';
import { deleteScenario, newScenario, resetScenario, saveScenario, scenarioIssues } from '@/db/balanceOps';
import { useScenarios } from '@/state/data';
import { useViewState } from '@/state/prefs';
import { Badge, TextArea, TextInput, confirmAction } from '@/ui/components';
import { attempt } from '@/ui/toast';
import { IssueList, NumField } from './fields';

export function ScenariosTab() {
  const scenarios = useScenarios();
  const [sel, setSel] = useViewState<string>('rules.scenario', '');
  const list = [...scenarios].sort((a, b) => Number(b.builtin) - Number(a.builtin) || a.name.localeCompare(b.name));
  const cur = list.find((s) => s.id === sel) ?? list[0];
  const save = (next: ScenarioProfile) => void attempt(() => saveScenario(next, { coalesce: true }));
  const set = <K extends keyof ScenarioProfile>(k: K, v: ScenarioProfile[K]) => cur && save({ ...cur, [k]: v });
  const create = async (from?: ScenarioProfile) => {
    const s = newScenario(from);
    await attempt(() => saveScenario(s));
    setSel(s.id);
  };
  const del = async () => {
    if (cur && (await confirmAction('Delete scenario', `Delete custom scenario "${cur.name}"?`, 'Delete', true))) {
      await attempt(() => deleteScenario(cur));
      setSel('');
    }
  };
  const reset = async () => {
    if (cur && (await confirmAction('Reset built-in scenario', `Reset "${cur.name}" to its default assumptions?`, 'Reset'))) await attempt(() => resetScenario(cur));
  };
  const changed = cur?.builtin ? JSON.stringify({ ...defaultScenarios().find((d) => d.id === cur.id), updatedAt: '', revision: 0 }) !== JSON.stringify({ ...cur, updatedAt: '', revision: 0 }) : false;
  const N = (label: string, unit: string, k: keyof ScenarioProfile, min = 0, max?: number) =>
    cur && <NumField label={label} unit={unit} value={cur[k] as number} min={min} max={max} onChange={(v) => set(k, v as never)} />;

  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="small faint">Scenario profiles are assumptions for analytical estimates, not simulated encounters.</div>
      <div className="scn-cols">
        <div className="col" style={{ gap: 6 }}>
          <div className="row">
            <button className="small primary" onClick={() => void create()}>
              New scenario
            </button>
            <button className="small" disabled={!cur} onClick={() => void create(cur)}>
              Duplicate
            </button>
          </div>
          <div className="vlist" role="listbox" aria-label="Scenario profiles">
            {list.map((s) => (
              <div key={s.id} role="option" aria-selected={s.id === cur?.id} tabIndex={0} className={`vrow ${s.id === cur?.id ? 'sel' : ''}`} onClick={() => setSel(s.id)} onKeyDown={(e) => e.key === 'Enter' && setSel(s.id)}>
                <span className="ellipsis">{s.name}</span>
                {s.builtin && <Badge tone="info">built-in</Badge>}
              </div>
            ))}
          </div>
        </div>
        {cur && (
          <div className="sec" aria-label="Scenario editor" key={cur.id}>
            <div className="row" style={{ marginBottom: 6 }}>
              <h4 style={{ margin: 0 }}>{cur.name}</h4>
              {cur.builtin && <Badge tone="info">built-in</Badge>}
              <div className="spacer" />
              {cur.builtin ? (
                <button className="small" disabled={!changed} onClick={() => void reset()}>
                  Reset to defaults
                </button>
              ) : (
                <button className="small danger" onClick={() => void del()}>
                  Delete scenario
                </button>
              )}
            </div>
            <IssueList issues={scenarioIssues(cur)} />
            <div className="rgrid" style={{ margin: '6px 0' }}>
              <div className="nf">
                <span className="lbl small">Name</span>
                <TextInput ariaLabel="Scenario name" value={cur.name} onChange={(v) => set('name', v)} />
              </div>
              <div className="nf" style={{ gridColumn: 'span 2' }}>
                <span className="lbl small">Description</span>
                <TextArea ariaLabel="Scenario description" rows={2} value={cur.description} onChange={(v) => set('description', v)} />
              </div>
            </div>
            <div className="rgrid">
              {N('Encounter duration', 's', 'encounterDuration')}
              {N('Incoming damage', 'hp/s', 'incomingDamagePerSecond')}
              {N('Nearby enemies', 'count', 'nearbyEnemies')}
              {N('Nearby allies', 'count', 'nearbyAllies')}
              {N('Hit probability', '%', 'hitProbability', 0, 100)}
              {N('Crit probability', '%', 'critProbability', 0, 100)}
              {N('Melee uptime', '%', 'meleeUptime', 0, 100)}
              {N('Block frequency', 'per minute', 'blockFrequency')}
              {N('Dodge frequency', 'per minute', 'dodgeFrequency')}
              {N('Interrupt frequency', 'per minute', 'interruptFrequency')}
              {N('CC resistance', '% duration reduction', 'ccResistance', 0, 100)}
              {N('Target mitigation', '%', 'targetMitigation', 0, 100)}
              {N('Healing availability', '%', 'healingAvailability', 0, 100)}
              {N('Resource availability', '%', 'resourceAvailability', 0, 100)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
