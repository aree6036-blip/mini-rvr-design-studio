import { Link } from 'react-router-dom';
import type { ClassStatOverrides } from '@/domain/types';
import { resolvedStats } from '@/domain/balance';
import { fmtNum } from '@/domain/quantity';
import { useClasses, useRules } from '@/state/data';
import { Empty } from '@/ui/components';

const COLS: { key: keyof ClassStatOverrides; label: string; unit: string }[] = [
  { key: 'maxHealth', label: 'Max health', unit: 'hp' },
  { key: 'armor', label: 'Armor', unit: 'rating' },
  { key: 'resistance', label: 'Resistance', unit: 'rating' },
  { key: 'critChance', label: 'Crit chance', unit: '%' },
  { key: 'critDamage', label: 'Crit damage', unit: '%' },
  { key: 'blockChance', label: 'Block', unit: '%' },
  { key: 'parryChance', label: 'Parry', unit: '%' },
  { key: 'dodgeChance', label: 'Dodge', unit: '%' },
  { key: 'movementSpeed', label: 'Movement', unit: 'studs/s' },
  { key: 'resourceCapacity', label: 'Resource cap.', unit: '' },
  { key: 'resourceRegen', label: 'Resource regen', unit: 'per s' },
];

export function ClassesTab() {
  const classes = useClasses().filter((c) => !c.archived).sort((a, b) => a.name.localeCompare(b.name));
  const rules = useRules();
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="small faint">
        Layers, lowest to highest priority: global defaults (this workspace), class overrides (edited in the Class Builder), weapon properties, passive modifiers, scenario assumptions, and temporary experimental values in Balance Lab / Compare (never saved here).
        Highlighted values are overridden by the class; dimmed values are inherited from the global rules.
      </div>
      {!rules || classes.length === 0 ? (
        <Empty title="No classes yet">
          Create a class in the <Link to="/classes">Class Builder</Link> to see its stat overrides here.
        </Empty>
      ) : (
        <div className="scroll-pane">
          <table className="dt compact" aria-label="Class stat overrides">
            <thead>
              <tr>
                <th>Class</th>
                {COLS.map((c) => (
                  <th key={c.key} className="num">
                    {c.label}
                    {c.unit ? <span className="tiny faint"> ({c.unit})</span> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {classes.map((cl) => {
                const eff = resolvedStats(rules, cl.statOverrides);
                return (
                  <tr key={cl.id}>
                    <td>
                      <Link to={`/classes/${cl.id}`}>{cl.name}</Link>
                    </td>
                    {COLS.map((c) => {
                      const over = cl.statOverrides[c.key] !== undefined;
                      return (
                        <td key={c.key} className={`num ${over ? 'ov' : 'inh'}`} title={over ? 'Overridden by this class' : 'Inherited from global rules'} data-overridden={over}>
                          {fmtNum(eff[c.key])}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
