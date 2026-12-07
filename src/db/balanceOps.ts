/**
 * Writes for global combat rules, scenario profiles, balance targets and warning
 * acknowledgements. Everything goes through `write` so undo, change tracking and backups work.
 */
import type { BalanceTarget, CombatRules, ScenarioProfile, WarningAcknowledgement } from '@/domain/types';
import { defaultRules, defaultScenarios } from '@/domain/factories';
import { newId, nowIso } from '@/domain/ids';
import { warningKey, type DesignWarning } from '@/domain/validation';
import { write } from './repo';
import type { StudioDB } from './db';

type Opts = { db?: StudioDB; coalesce?: boolean };

export async function saveRules(next: CombatRules, opts: Opts = {}): Promise<CombatRules> {
  return write(
    'Edit global combat rules',
    async (w) => {
      const prev = await w.get<CombatRules>('rules', 'global');
      const v: CombatRules = { ...next, id: 'global', updatedAt: nowIso(), revision: (prev?.revision ?? 0) + 1 };
      await w.put('rules', v);
      return v;
    },
    { coalesceKey: opts.coalesce ? 'rules:global' : undefined, db: opts.db },
  );
}

/** Restore the provisional default rules (keeps nothing of the current values). */
export async function resetRules(opts: Opts = {}): Promise<CombatRules> {
  return saveRules(defaultRules(), opts);
}

export async function saveScenario(s: ScenarioProfile, opts: Opts = {}): Promise<ScenarioProfile> {
  return write(
    `Edit scenario ${s.name}`,
    async (w) => {
      const prev = await w.get<ScenarioProfile>('scenarios', s.id);
      const v = { ...s, updatedAt: nowIso(), revision: (prev?.revision ?? 0) + 1 };
      await w.put('scenarios', v);
      return v;
    },
    { coalesceKey: opts.coalesce ? `scenario:${s.id}` : undefined, db: opts.db },
  );
}

export function newScenario(from?: ScenarioProfile): ScenarioProfile {
  const base = from ?? defaultScenarios()[1]!;
  return { ...base, id: newId('scn'), name: from ? `${from.name} (copy)` : 'Custom scenario', builtin: false, description: from ? from.description : 'Custom assumptions.', revision: 0, updatedAt: nowIso() };
}

/** Custom scenarios can be deleted; built-in ones can only be reset to their defaults. */
export async function deleteScenario(s: ScenarioProfile, opts: Opts = {}): Promise<void> {
  if (s.builtin) throw new Error('Built-in scenarios cannot be deleted. Reset it instead.');
  await write(`Delete scenario ${s.name}`, (w) => w.del('scenarios', s.id), { db: opts.db });
}

export async function resetScenario(s: ScenarioProfile, opts: Opts = {}): Promise<ScenarioProfile | null> {
  const d = defaultScenarios().find((x) => x.id === s.id);
  if (!d) return null;
  return saveScenario({ ...d, revision: s.revision }, opts);
}

export async function saveTarget(t: BalanceTarget, opts: Opts = {}): Promise<BalanceTarget> {
  return write(`Edit balance target ${t.label}`, async (w) => (await w.put('targets', t), t), { coalesceKey: opts.coalesce ? `target:${t.id}` : undefined, db: opts.db });
}

export function newTarget(partial: Partial<BalanceTarget> = {}): BalanceTarget {
  return { id: newId('tgt'), metric: 'damage_per_use', label: 'New target', scope: { kind: 'all' }, min: null, max: null, enabled: true, notes: '', ...partial };
}

export async function deleteTarget(t: BalanceTarget, opts: Opts = {}): Promise<void> {
  await write(`Delete balance target ${t.label}`, (w) => w.del('targets', t.id), { db: opts.db });
}

/** Acknowledge or dismiss a warning with a justification. Re-opens when the warning's inputs change. */
export async function acknowledgeWarning(wn: DesignWarning, state: WarningAcknowledgement['state'], justification: string, opts: Opts = {}): Promise<WarningAcknowledgement> {
  const ack: WarningAcknowledgement = { id: warningKey(wn), entityId: wn.entityId, code: wn.code, state, justification: justification.trim(), inputsHash: wn.inputsHash, at: nowIso() };
  await write(`${state === 'dismissed' ? 'Dismiss' : 'Acknowledge'} warning`, (w) => w.put('acks', ack), { db: opts.db });
  return ack;
}

export async function reopenWarning(key: string, opts: Opts = {}): Promise<void> {
  await write('Re-open warning', (w) => w.del('acks', key), { db: opts.db });
}

/** Validation of rule values (the editor shows these; saving is never blocked). */
export function rulesIssues(r: CombatRules): string[] {
  const out: string[] = [];
  const pctKeys: [keyof CombatRules, string][] = [
    ['mitigationCap', 'Mitigation cap'],
    ['critChance', 'Critical chance'],
    ['blockChance', 'Block chance'],
    ['parryChance', 'Parry chance'],
    ['dodgeChance', 'Dodge chance'],
    ['healingSuppression', 'Healing suppression'],
  ];
  for (const [k, label] of pctKeys) {
    const v = r[k] as number;
    if (!Number.isFinite(v) || v < 0 || v > 100) out.push(`${label} must be between 0 and 100%.`);
  }
  if (r.mitigationCap >= 100) out.push('A mitigation cap of 100% makes effective health unbounded.');
  if (!(r.maxHealth > 0)) out.push('Maximum health must be greater than 0.');
  if (r.damageModel === 'armor_rating' && !(r.armorConstant > 0)) out.push('Armor constant must be greater than 0 for the armor-rating model.');
  if (r.critDamage < 0) out.push('Critical damage bonus cannot be negative.');
  if (r.healingModifier <= -100) out.push('A healing modifier of −100% or less removes all healing.');
  if (r.areaTargetCap < 1) out.push('Area target cap must be at least 1.');
  for (const k of ['globalCooldown', 'weaponSwapCooldown', 'ccImmunityDuration', 'resourceRegen', 'resourceCapacity', 'movementSpeed', 'baseArmor', 'baseResistance'] as const)
    if (!Number.isFinite(r[k]) || r[k] < 0) out.push(`${k} cannot be negative.`);
  if (r.diminishingReturns.enabled && r.diminishingReturns.steps.some((s) => s < 0 || s > 100)) out.push('Diminishing-return steps must be between 0 and 100%.');
  if (!r.damageTypes.length) out.push('At least one damage type is required.');
  return out;
}

export function scenarioIssues(s: ScenarioProfile): string[] {
  const out: string[] = [];
  for (const k of ['hitProbability', 'critProbability', 'meleeUptime', 'ccResistance', 'targetMitigation', 'healingAvailability', 'resourceAvailability'] as const)
    if (!Number.isFinite(s[k]) || s[k] < 0 || s[k] > 100) out.push(`${k} must be between 0 and 100%.`);
  for (const k of ['encounterDuration', 'incomingDamagePerSecond', 'nearbyEnemies', 'nearbyAllies', 'blockFrequency', 'dodgeFrequency', 'interruptFrequency'] as const)
    if (!Number.isFinite(s[k]) || s[k] < 0) out.push(`${k} cannot be negative.`);
  if (s.encounterDuration === 0) out.push('Encounter duration of 0 makes per-encounter estimates meaningless.');
  if (!s.name.trim()) out.push('Scenario needs a name.');
  return out;
}
