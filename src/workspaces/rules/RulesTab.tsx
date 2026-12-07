import { useState, type ReactNode } from 'react';
import type { CombatRules } from '@/domain/types';
import { survivability } from '@/domain/balance';
import { resetRules, rulesIssues, saveRules } from '@/db/balanceOps';
import { useScenarios } from '@/state/data';
import { Checkbox, ChipSelect, NumberInput, Select, TextArea, TextInput, confirmAction } from '@/ui/components';
import { attempt } from '@/ui/toast';
import { fmtMetric } from '../designer/balance';
import { IssueList, NumField } from './fields';

const STACKING = [
  { value: 'highest_only', label: 'Highest only' },
  { value: 'additive', label: 'Additive' },
  { value: 'multiplicative', label: 'Multiplicative' },
] as const;

const DAMAGE_TYPE_SUGGESTIONS = ['physical', 'magical', 'true', 'fire', 'frost', 'nature', 'holy', 'shadow'];

function Sec({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="sec" aria-label={`${title} section`}>
      <h4>{title}</h4>
      {children}
    </section>
  );
}

export function RulesTab({ rules }: { rules: CombatRules }) {
  const scenarios = useScenarios();
  const [newType, setNewType] = useState('');
  const save = (next: CombatRules) => void attempt(() => saveRules(next, { coalesce: true }));
  const set = <K extends keyof CombatRules>(k: K, v: CombatRules[K]) => save({ ...rules, [k]: v });
  const issues = rulesIssues(rules);
  const armor = rules.damageModel === 'armor_rating';
  const scenario = [...scenarios].sort((a, b) => a.name.localeCompare(b.name))[0];
  const surv = scenario ? survivability({ rules, scenario }) : [];
  const get = (k: string) => surv.find((m) => m.key === k);
  const dr = rules.diminishingReturns;
  const setSteps = (steps: number[]) => set('diminishingReturns', { ...dr, steps });
  const addType = () => {
    const t = newType.trim().toLowerCase();
    if (t && !rules.damageTypes.includes(t)) set('damageTypes', [...rules.damageTypes, t]);
    setNewType('');
  };
  const reset = async () => {
    if (await confirmAction('Reset combat rules', 'Replace every rule value with the provisional defaults? This can be undone with Ctrl+Z.', 'Reset to provisional defaults', true)) await attempt(() => resetRules());
  };
  const phys = get('mitigation_physical');
  const mag = get('mitigation_magical');
  const ehpP = get('ehp_physical');
  const ehpM = get('ehp_magical');

  return (
    <div className="rules-cols">
      <div className="col" style={{ gap: 8 }}>
        <div className={`banner ${rules.provisional ? 'warn' : 'ok'}`} role="status" aria-label="Provisional status">
          <strong>{rules.provisional ? 'Provisional placeholder values, not approved Mini RvR balance.' : 'Rules marked as reviewed (no longer provisional).'}</strong>
          <div className="spacer" />
          <Checkbox checked={rules.provisional} onChange={(v) => set('provisional', v)} label="Provisional" />
          <button className="small danger" onClick={() => void reset()}>
            Reset to provisional defaults
          </button>
        </div>
        <IssueList issues={issues} />

        <Sec title="Health & damage model">
          <div className="rgrid">
            <NumField label="Max health" unit="hp" value={rules.maxHealth} min={0} onChange={(v) => set('maxHealth', v)} />
            <div className="nf">
              <span className="lbl small">Damage model</span>
              <div className="in">
                <Select ariaLabel="Damage model" value={rules.damageModel} onChange={(v) => set('damageModel', v)} options={[{ value: 'flat_mitigation', label: 'Flat mitigation' }, { value: 'armor_rating', label: 'Armor rating' }]} />
              </div>
            </div>
            <NumField label="Armor constant" unit="rating (K)" value={rules.armorConstant} min={0} disabled={!armor} hint={armor ? undefined : 'Only used by the armor-rating model'} onChange={(v) => set('armorConstant', v)} />
            <NumField label="Base armor" unit={armor ? 'rating' : '% mitigation'} value={rules.baseArmor} min={0} onChange={(v) => set('baseArmor', v)} />
            <NumField label="Base resistance" unit={armor ? 'rating' : '% mitigation'} value={rules.baseResistance} min={0} onChange={(v) => set('baseResistance', v)} />
            <NumField label="Mitigation cap" unit="%" value={rules.mitigationCap} min={0} max={100} onChange={(v) => set('mitigationCap', v)} />
          </div>
          <div className="tiny faint" style={{ margin: '4px 0' }}>
            Flat mitigation: the armor/resistance value is read directly as a mitigation percentage, then capped. Armor rating: mitigation = rating / (rating + K), then capped.
          </div>
          <div className="row" style={{ alignItems: 'center', gap: 6 }}>
            <span className="lbl small">Damage types</span>
            <ChipSelect values={rules.damageTypes} options={DAMAGE_TYPE_SUGGESTIONS} onChange={(v) => set('damageTypes', v)} placeholder="Add damage type…" />
            <TextInput ariaLabel="New damage type" value={newType} onChange={setNewType} placeholder="New type" onCommitEnter={addType} />
            <button className="small" onClick={addType}>
              Add type
            </button>
          </div>
        </Sec>

        <Sec title="Crit & avoidance">
          <div className="rgrid">
            <NumField label="Crit chance" unit="%" value={rules.critChance} min={0} max={100} onChange={(v) => set('critChance', v)} />
            <NumField label="Crit damage bonus" unit="% (50 = 1.5x)" value={rules.critDamage} min={0} onChange={(v) => set('critDamage', v)} />
            <NumField label="Block chance" unit="%" value={rules.blockChance} min={0} max={100} onChange={(v) => set('blockChance', v)} />
            <NumField label="Parry chance" unit="%" value={rules.parryChance} min={0} max={100} onChange={(v) => set('parryChance', v)} />
            <NumField label="Dodge chance" unit="%" value={rules.dodgeChance} min={0} max={100} onChange={(v) => set('dodgeChance', v)} />
          </div>
        </Sec>

        <Sec title="Resources & movement">
          <div className="rgrid">
            <NumField label="Resource capacity" unit="resource" value={rules.resourceCapacity} min={0} onChange={(v) => set('resourceCapacity', v)} />
            <NumField label="Resource regeneration" unit="per s" value={rules.resourceRegen} min={0} onChange={(v) => set('resourceRegen', v)} />
            <NumField label="Movement speed" unit="studs/s" value={rules.movementSpeed} min={0} onChange={(v) => set('movementSpeed', v)} />
          </div>
        </Sec>

        <Sec title="Crowd control">
          <div className="rgrid">
            <NumField label="CC immunity duration" unit="s" value={rules.ccImmunityDuration} min={0} onChange={(v) => set('ccImmunityDuration', v)} hint="After a hard CC ends" />
          </div>
          <div className="row" style={{ gap: 8, marginTop: 6, alignItems: 'center' }}>
            <Checkbox checked={dr.enabled} onChange={(v) => set('diminishingReturns', { ...dr, enabled: v })} label="Diminishing returns" />
            <span className="tiny faint">Duration multiplier (%) for the 1st, 2nd, ... application</span>
          </div>
          <div className="row" style={{ gap: 6, marginTop: 4 }} aria-label="Diminishing return steps">
            {dr.steps.map((s, i) => (
              <div className="row nowrap" key={i} style={{ gap: 3 }}>
                <span className="tiny faint">#{i + 1}</span>
                <div style={{ width: 70 }}>
                  <NumberInput ariaLabel={`DR step ${i + 1}`} value={s} min={0} max={100} disabled={!dr.enabled} onChange={(v) => v !== null && setSteps(dr.steps.map((x, j) => (j === i ? v : x)))} />
                </div>
                <span className="unit">%</span>
                <button className="small" aria-label={`Remove DR step ${i + 1}`} disabled={!dr.enabled} onClick={() => setSteps(dr.steps.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
            ))}
            <button className="small" disabled={!dr.enabled} onClick={() => setSteps([...dr.steps, Math.max(0, Math.round((dr.steps[dr.steps.length - 1] ?? 100) / 2))])}>
              Add DR step
            </button>
          </div>
        </Sec>

        <Sec title="Healing">
          <div className="rgrid">
            <NumField label="Healing suppression" unit="% reduction" value={rules.healingSuppression} min={0} max={100} onChange={(v) => set('healingSuppression', v)} />
            <NumField label="Healing modifier" unit="% (global)" value={rules.healingModifier} onChange={(v) => set('healingModifier', v)} />
          </div>
        </Sec>

        <Sec title="Targets & cooldowns">
          <div className="rgrid">
            <NumField label="Area target cap" unit="targets" value={rules.areaTargetCap} min={1} step={1} onChange={(v) => set('areaTargetCap', v)} />
            <NumField label="Global cooldown" unit="s" value={rules.globalCooldown} min={0} onChange={(v) => set('globalCooldown', v)} />
            <NumField label="Weapon swap cooldown" unit="s" value={rules.weaponSwapCooldown} min={0} onChange={(v) => set('weaponSwapCooldown', v)} />
          </div>
        </Sec>

        <Sec title="Stacking">
          <div className="rgrid">
            <div className="nf">
              <span className="lbl small">Buff stacking</span>
              <Select ariaLabel="Buff stacking" value={rules.buffStacking} onChange={(v) => set('buffStacking', v)} options={STACKING} />
            </div>
            <div className="nf">
              <span className="lbl small">Debuff stacking</span>
              <Select ariaLabel="Debuff stacking" value={rules.debuffStacking} onChange={(v) => set('debuffStacking', v)} options={STACKING} />
            </div>
          </div>
        </Sec>

        <Sec title="Notes">
          <TextArea ariaLabel="Rules notes" rows={3} value={rules.notes} onChange={(v) => set('notes', v)} />
        </Sec>
      </div>

      <aside className="sec" aria-label="Derived values" style={{ position: 'sticky', top: 0 }}>
        <h4>Derived values</h4>
        <div className="tiny faint" style={{ marginBottom: 4 }}>
          Self stats from global rules (no class override){scenario ? `, scenario "${scenario.name}"` : ''}. Theoretical.
        </div>
        <table className="dt compact">
          <tbody>
            <tr title={phys?.assumptions.join('\n')}>
              <td>Physical mitigation</td>
              <td className="num" data-testid="mit-physical">{phys ? fmtMetric(phys) : 'unknown'}</td>
            </tr>
            <tr title={mag?.assumptions.join('\n')}>
              <td>Magical mitigation</td>
              <td className="num" data-testid="mit-magical">{mag ? fmtMetric(mag) : 'unknown'}</td>
            </tr>
            <tr title={ehpP?.note ?? ehpP?.assumptions.join('\n')}>
              <td>Effective health (physical)</td>
              <td className="num" data-testid="ehp-physical">{ehpP ? fmtMetric(ehpP) : 'unknown'}</td>
            </tr>
            <tr title={ehpM?.note ?? ehpM?.assumptions.join('\n')}>
              <td>Effective health (magical)</td>
              <td className="num" data-testid="ehp-magical">{ehpM ? fmtMetric(ehpM) : 'unknown'}</td>
            </tr>
          </tbody>
        </table>
        <div className="formula" style={{ marginTop: 6 }}>
          {armor ? `mitigation = min(rating / (rating + ${rules.armorConstant}), ${rules.mitigationCap}%)` : `mitigation = min(rating %, ${rules.mitigationCap}%)`}
          <br />
          effective health = max health / (1 - mitigation)
        </div>
      </aside>
    </div>
  );
}
