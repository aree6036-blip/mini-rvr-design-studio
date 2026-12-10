/** Manual follow-up preview (CME-08): drives the follow-up state machine by hand. Never saved. */
import { useState } from 'react';
import type { Ability, Id } from '@/domain/types';
import { initialFollowUpState, stepFollowUp, triggerDef, type FollowUpAction, type FollowUpState } from '@/domain/mechanics';
import { describeFollowUp } from '@/domain/descriptions';
import { Badge } from '@/ui/components';
import { EntityIcon } from '@/ui/icons';

const PHASE_LABELS: Record<FollowUpState['phase'], string> = {
  ready: 'Ready',
  initial_active: 'Initial state active',
  unlocked: 'Follow-up available',
  consumed: 'Follow-up used',
  expired: 'Expired',
  cancelled: 'Cancelled',
};

export function FollowUpPreview({ initial, abilities }: { initial: Ability; abilities: Map<Id, Ability> }) {
  const f = initial.followUp;
  const followUp = f?.abilityId ? abilities.get(f.abilityId) : undefined;
  const [state, setState] = useState<FollowUpState>(() => initialFollowUpState(initial));
  if (!f || !followUp) return null;
  const step = (a: FollowUpAction) => setState((s) => stepFollowUp(initial, s, a));
  const slotAbility = abilities.get(state.slotAbilityId) ?? initial;
  const names = (id: Id) => abilities.get(id)?.name ?? 'Missing ability';
  const eventLabel = triggerDef(f.unlockEvent).label;
  return (
    <div role="group" className="bal-box col" style={{ gap: 6 }} aria-label={`Follow-up preview ${initial.name}`} data-followup-initial={initial.id}>
      <div className="row">
        <strong>Follow-up preview: {initial.name}</strong>
        <Badge tone="info" title="Manual preview state; nothing is saved">not saved</Badge>
      </div>
      <div className="tiny muted">{describeFollowUp(initial, names)}</div>
      <div className="row" style={{ alignItems: 'center', gap: 10 }}>
        <div role="group" className="hotkey" aria-label="Preview slot" data-slot-ability={slotAbility.id} style={{ minWidth: 110 }}>
          <EntityIcon entity={slotAbility} size={22} />
          <div className="ellipsis tiny" data-testid="followup-slot">{slotAbility.name}</div>
        </div>
        <div className="col small" style={{ gap: 1 }}>
          <span>Slot shows: <strong>{slotAbility.name}</strong></span>
          <span>Phase: <strong data-testid="followup-phase">{PHASE_LABELS[state.phase]}</strong></span>
          <span>Uses left: <strong>{state.usesLeft === null ? 'n/a' : state.usesLeft}</strong></span>
        </div>
      </div>
      <div className="row" role="group" aria-label={`Follow-up controls ${initial.name}`}>
        <button className="small" onClick={() => step('use_initial')}>Use {initial.name}</button>
        <button className="small" onClick={() => step('unlock_event')}>{eventLabel}</button>
        <button className="small" onClick={() => step('use_follow_up')}>Use {followUp.name}</button>
        <button className="small" onClick={() => step('expire')}>Expire</button>
        <button className="small" onClick={() => step('weapon_swap')}>Weapon swap</button>
        <button className="small" onClick={() => step('interrupt')}>Interrupt</button>
        <button className="small" onClick={() => step('reset')}>Reset</button>
      </div>
      <div className="tiny faint">There is no extra hotbar slot: the follow-up temporarily replaces {initial.name} in its own slot and the slot is restored afterwards.</div>
      <ol className="tiny" style={{ margin: 0, paddingLeft: 18 }} aria-label="Follow-up log">
        {state.log.length === 0 && <li className="faint">No actions yet.</li>}
        {state.log.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ol>
    </div>
  );
}
