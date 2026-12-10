import { Link } from 'react-router-dom';
import type { LabReport } from '@/domain/lab';
import type { ClassStatOverrides } from '@/domain/types';
import { resolvedStats } from '@/domain/balance';
import { fmtNum } from '@/domain/quantity';
import { Badge } from '@/ui/components';
import { Note, MetricList } from './shared';

const STATS: [keyof ClassStatOverrides, string, string][] = [
  ['maxHealth', 'Max health', 'hp'],
  ['armor', 'Armor rating', ''],
  ['resistance', 'Resistance rating', ''],
  ['critChance', 'Critical chance', '%'],
  ['critDamage', 'Critical damage bonus', '%'],
  ['blockChance', 'Block chance', '%'],
  ['parryChance', 'Parry chance', '%'],
  ['dodgeChance', 'Dodge chance', '%'],
  ['movementSpeed', 'Movement speed', ''],
  ['resourceCapacity', 'Resource capacity', ''],
  ['resourceRegen', 'Resource regeneration', '/s'],
];

export function SurvivabilityTab({ report, classStats, className, onOpenDerived }: { report: LabReport; classStats: ClassStatOverrides; className: string | null; onOpenDerived: () => void }) {
  const stats = resolvedStats(report.ctx.rules, classStats);
  return (
    <div className="col" style={{ gap: 10 }}>
      <Note>
        Survivability is an analytical estimate from the global combat rules{className ? ` and the stat overrides of ${className}` : ''} under scenario "{report.ctx.scenario.name}". It is not a simulation of any fight.
      </Note>
      <Note>
        These values use the class stats and global rules only. Armor, resistance, crit and avoidance values after passives, with sources and conditional effects, are in{' '}
        <button className="small" onClick={onOpenDerived}>Derived attributes</button>.
      </Note>
      <div className="row" style={{ alignItems: 'flex-start', gap: 14 }}>
        <div style={{ flex: '1 1 380px', minWidth: 300 }}>
          <h4>Survivability</h4>
          <MetricList label="Survivability metrics" metrics={report.survivability} />
        </div>
        <div style={{ flex: '1 1 300px', minWidth: 260 }}>
          <h4>Stat values in use</h4>
          <table className="dt compact" aria-label="Stat values in use">
            <thead>
              <tr>
                <th>Stat</th>
                <th className="num">Value</th>
                <th>Source</th>
              </tr>
            </thead>
            <tbody>
              {STATS.map(([k, label, unit]) => (
                <tr key={k}>
                  <td>{label}</td>
                  <td className="num">
                    {fmtNum(stats[k])}
                    {unit && ` ${unit}`}
                  </td>
                  <td>{classStats[k] !== undefined ? <Badge tone="accent">class override</Badge> : <Badge>global rules</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="tiny faint" style={{ marginTop: 4 }}>
            Global values come from <Link to="/rules">Global Combat Rules</Link>.
          </div>
        </div>
      </div>
      <div>
        <h4>Weapon sets</h4>
        {report.weapons.length === 0 && <div className="small faint">This subject has no weapon sets. Create one in <Link to="/weapons">Weapon Sets</Link>.</div>}
        <div className="col" style={{ gap: 8 }}>
          {report.weapons.map((w) => (
            <div key={w.weaponId} className="bal-box" aria-label={`Weapon ${w.name}`}>
              <div className="row" style={{ marginBottom: 4 }}>
                <Link to={`/weapons/${w.weaponId}`}>
                  <strong>{w.name}</strong>
                </Link>
                {w.weaponId === report.activeWeaponId && <Badge tone="ok">active</Badge>}
              </div>
              <MetricList label={`${w.name} metrics`} metrics={w.metrics} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
