import type { ScenarioProfile } from '@/domain/types';

export function ScenarioSummary({ scenario: s, full }: { scenario: ScenarioProfile; full?: boolean }) {
  const parts = [
    `${s.nearbyEnemies} enemies, ${s.nearbyAllies} allies nearby`,
    `hit ${s.hitProbability}%`,
    `crit ${s.critProbability}%`,
    `target mitigation ${s.targetMitigation}%`,
    `incoming ${s.incomingDamagePerSecond} hp/s`,
    `encounter ${s.encounterDuration}s`,
  ];
  if (full)
    parts.push(`melee uptime ${s.meleeUptime}%`, `healing availability ${s.healingAvailability}%`, `resource availability ${s.resourceAvailability}%`, `CC resistance ${s.ccResistance}%`, `blocks ${s.blockFrequency}/min`, `dodges ${s.dodgeFrequency}/min`, `interrupts ${s.interruptFrequency}/min`);
  return (
    <div className="tiny muted" aria-label="Scenario assumptions">
      {s.description && <div>{s.description}</div>}
      {parts.join(' · ')}
    </div>
  );
}
