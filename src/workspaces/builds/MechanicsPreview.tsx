/**
 * Mechanics section of the Player Preview (CME-02/03/08/12/13): preview weapon swap (not saved),
 * passive effect states, modified ability values with inactive modifiers, derived attributes and
 * manual follow-up previews. Evaluated with the same domain code as the Balance Lab.
 */
import { useMemo, useState } from 'react';
import type { Ability, ClassDesign, Id, Passive, PlayerBuild, WeaponSet } from '@/domain/types';
import { analyzeLoadout } from '@/domain/lab';
import { buildLoadout } from '@/domain/loadout';
import { loadoutConditionContext } from '@/domain/derived';
import { ruleState } from '@/domain/mechanics';
import { describeEffect } from '@/domain/descriptions';
import { useRules, useScenarios, useTargets } from '@/state/data';
import { useViewState } from '@/state/prefs';
import { Badge } from '@/ui/components';
import { EntityIcon } from '@/ui/icons';
import { Section } from '../designer/parts';
import { ModifiedValues, ScenarioSelect } from '../designer/balance';
import { DerivedPanel, InactiveModifierList, StateBadge } from '../balance/derivedViews';
import { FollowUpPreview } from './FollowUpPreview';

export function MechanicsPreview({ build, cls, abilities, passives, weapons }: { build: PlayerBuild; cls: ClassDesign; abilities: Map<Id, Ability>; passives: Map<Id, Passive>; weapons: WeaponSet[] }) {
  const rules = useRules();
  const scenarios = useScenarios();
  const targets = useTargets();
  const [scenarioId, setScenarioId] = useViewState<string>('designer.scenario', 'scn_small_group');
  // Preview-only wielded set; never written back to the build.
  const [wield, setWield] = useState<0 | 1 | null>(null);
  const scenario = scenarios.find((s) => s.id === scenarioId) ?? scenarios[0];
  const wIndex = wield ?? build.activeWeaponIndex;
  const weaponMap = useMemo(() => new Map(weapons.map((w) => [w.id, w])), [weapons]);

  const loadout = useMemo(
    () => buildLoadout(build, { classes: [cls], abilities: [...abilities.values()], passives: [...passives.values()], weapons, builds: [build] }, wield === null ? undefined : { activeWeaponIndex: wield }),
    [build, cls, abilities, passives, weapons, wield],
  );
  const report = useMemo(() => (rules && scenario ? analyzeLoadout(loadout, rules, scenario, targets) : null), [loadout, rules, scenario, targets]);
  if (!rules || !scenario || !report) return null;

  const names = (id: Id) => abilities.get(id)?.name ?? passives.get(id)?.name ?? weaponMap.get(id)?.name ?? '(missing)';
  const ctx = loadoutConditionContext(loadout);
  const modified = report.abilities.filter((a) => a.mod.applied.length > 0 || a.mod.inactive.length > 0);
  const followUps = loadout.abilities.filter((e) => e.ability.followUp?.abilityId && abilities.get(e.ability.followUp.abilityId));
  const shownPassives = loadout.passives;

  return (
    <>
      <Section title="Mechanics preview (not saved)">
        <div className="row" style={{ gap: 8 }}>
          <span className="small muted">Preview wielding</span>
          <div className="row" role="group" aria-label="Preview wielded weapon set">
            {[0, 1].map((i) => {
              const w = weaponMap.get(build.weaponSetIds[i] ?? '');
              return (
                <button key={i} className={`small ${wIndex === i ? 'primary' : ''}`} aria-pressed={wIndex === i} disabled={!w} onClick={() => setWield(i as 0 | 1)}>
                  Wield set {i + 1}: {w?.name ?? 'empty'}
                </button>
              );
            })}
          </div>
          <button className="small" disabled={wield === null} onClick={() => setWield(null)}>Use saved set</button>
          <div className="spacer" />
          <ScenarioSelect scenarios={scenarios} value={scenario.id} onChange={setScenarioId} />
        </div>
        <div className="tiny faint" style={{ marginTop: 4 }}>
          Currently evaluated: <strong>{loadout.activeWeapon?.name ?? 'no weapon'}</strong> (set {wIndex + 1}){wield !== null && wield !== build.activeWeaponIndex ? ' (differs from the saved active set)' : ''}. Swapping here changes only the evaluated state: passive toggles and the saved build are untouched.
        </div>
      </Section>
      <Section title="Passive effects in this state">
        {shownPassives.length === 0 && <div className="small faint">No passives unlocked at this allocation.</div>}
        <div role="group" className="col" style={{ gap: 6 }} aria-label="Passive states">
          {shownPassives.map((lp) => {
            const p = lp.passive;
            return (
              <div role="group" key={p.id} className="bal-box col" style={{ gap: 3 }} data-passive-state={p.id} aria-label={`Passive state ${p.name}`}>
                <div className="row">
                  <EntityIcon entity={p} size={18} />
                  <strong>{p.name}</strong>
                  <Badge tone={lp.enabled ? 'ok' : undefined}>{lp.enabled ? 'toggle on' : 'toggle off'}</Badge>
                </div>
                {!lp.enabled && <div className="tiny faint">Disabled by the build toggle: none of its effects apply.</div>}
                {p.rules.map((r, i) => {
                  const rs = ruleState(r, ctx, names);
                  const state = lp.enabled ? rs.state : 'inactive';
                  const reasons = lp.enabled ? rs.reasons : ['Inactive: passive disabled'];
                  return (
                    <div key={r.id} className="col" style={{ gap: 2, borderTop: i ? '1px dashed var(--border)' : undefined, paddingTop: i ? 3 : 0 }} data-rule-state={state}>
                      <div className="row small">
                        <span>Rule {i + 1}</span>
                        <StateBadge state={state} />
                        <span className="muted" data-testid="rule-reason">{reasons.length ? reasons.join(' ') : r.trigger.type === 'always' ? 'Always on.' : ''}</span>
                      </div>
                      {r.effects.map((e) => {
                        const es = report.derived.effects.find((x) => x.effect.id === e.id && x.passiveId === p.id);
                        const st = lp.enabled ? (es?.state ?? state) : 'inactive';
                        return (
                          <div key={e.id} className="row small" style={{ paddingLeft: 12 }} data-effect-state={st}>
                            <StateBadge state={st} />
                            <span>{describeEffect(e)}</span>
                            {lp.enabled && es && es.reasons.length > 0 && st !== state && <span className="tiny muted">{es.reasons.join(' ')}</span>}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
        <div className="tiny faint" style={{ marginTop: 4 }}>
          Active: applied now. Conditional: depends on a combat event or a state the preview cannot verify, so it is listed but not applied. Inactive: a checkable condition is false (for example the required weapon is not wielded).
        </div>
      </Section>
      <Section title="Ability values with passives">
        {modified.length === 0 && <div className="small faint">No passive changes any equipped ability in this state.</div>}
        <div className="col" style={{ gap: 6 }}>
          {modified.map((a) => (
            <div role="group" key={a.entry.ability.id} className="bal-box col" style={{ gap: 4 }} aria-label={`Modified ${a.entry.ability.name}`} data-modified-ability={a.entry.ability.id}>
              <div className="row"><EntityIcon entity={a.entry.ability} size={18} /><strong>{a.entry.ability.name}</strong></div>
              {a.mod.applied.length > 0 ? <ModifiedValues result={a.mod} /> : <div className="small faint">No modifier is applied.</div>}
              <InactiveModifierList inactive={a.mod.inactive} names={names} />
            </div>
          ))}
        </div>
      </Section>
      <Section title="Derived attributes">
        <DerivedPanel derived={report.derived} />
      </Section>
      {followUps.length > 0 && (
        <Section title="Follow-up preview">
          <div className="col" style={{ gap: 6 }}>
            {followUps.map((e) => (
              <FollowUpPreview key={e.ability.id} initial={e.ability} abilities={abilities} />
            ))}
          </div>
        </Section>
      )}
    </>
  );
}
