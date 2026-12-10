import { fmtNum } from '@/domain/quantity';
import { Link } from 'react-router-dom';
import type { LabPassive } from '@/domain/lab';
import type { Id } from '@/domain/types';
import { describeRule } from '@/domain/descriptions';
import { REFRESH_LABELS } from '@/domain/types';
import { allTriggers, TRIGGER_LABELS } from '@/domain/mechanics';
import { Badge, Empty } from '@/ui/components';
import { EntityIcon } from '@/ui/icons';
import { fmtMetric } from '../designer/balance';
import { MetricList } from './shared';

export function PassivesTab({ passives, names, openKeys }: { passives: LabPassive[]; names: (id: Id) => string; openKeys: Set<string> }) {
  if (!passives.length)
    return (
      <Empty title="No passives in this subject">
        Add passives to mastery paths in the <Link to="/classes">Class Builder</Link>, or pick passives for a hand-picked set.
      </Empty>
    );
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="tiny faint">Activation estimates are expected values under independent Poisson triggers and a non-extending internal cooldown. They are not a simulation. Disabled passives are listed but not applied to abilities.</div>
      {passives.map((lp) => {
        const p = lp.entry.passive;
        return (
          <section key={p.id} className="bal-box" aria-label={`Passive ${p.name}`} data-passive-id={p.id}>
            <div className="row" style={{ marginBottom: 4 }}>
              <EntityIcon entity={p} size={20} />
              <Link to={`/passives/${p.id}`}>
                <strong>{p.name}</strong>
              </Link>
              <Badge tone={lp.entry.enabled ? 'ok' : undefined}>{lp.entry.enabled ? 'enabled' : 'disabled'}</Badge>
              <Badge tone={lp.entry.unlocked ? undefined : 'warn'}>{lp.entry.unlocked ? 'unlocked' : 'locked'}</Badge>
              {lp.entry.pathIndex !== null && <span className="tiny faint">Path {lp.entry.pathIndex + 1}, rank {lp.entry.rank}</span>}
            </div>
            {lp.entry.passive.rules.length === 0 && <div className="small faint">This passive has no rules.</div>}
            {lp.rules.map((ra, i) => {
              const rule = p.rules[i]!;
              const get = (k: string) => ra.metrics.find((m) => m.key === k);
              const rate = ra.activationRate === null ? 'unknown' : `${fmtNum(ra.activationRate * 60)}/min`;
              const contrib = ra.metrics.filter((m) => m.key.startsWith('contrib_'));
              const rest = ra.metrics.filter((m) => !m.key.startsWith('contrib_'));
              return (
                <div key={ra.ruleId} className="col" style={{ gap: 3, borderTop: i ? '1px dashed var(--border)' : undefined, paddingTop: i ? 4 : 0, marginTop: i ? 4 : 0 }} aria-label={`Rule ${i + 1}`}>
                  <div className="small">
                    <strong>Rule {i + 1}.</strong> {describeRule(rule, names)}
                  </div>
                  <div className="row small" style={{ gap: 14 }}>
                    <span>
                      Trigger: <code>{rule.trigger.type}</code>
                    </span>
                    <span>
                      Activations per minute: <strong>{get('activation_rate') ? fmtMetric(get('activation_rate')!) : rule.trigger.type === 'always' ? 'always on' : rate}</strong>
                    </span>
                    <span>
                      Per encounter: <strong>{get('activations_per_encounter') ? fmtMetric(get('activations_per_encounter')!) : 'n/a'}</strong>
                    </span>
                    <span>
                      Uptime: <strong>{get('passive_uptime') ? fmtMetric(get('passive_uptime')!) : 'n/a'}</strong>
                    </span>
                  </div>
                  <div className="tiny muted" data-testid="rule-trigger-notes">
                    Triggers: {allTriggers(rule.trigger).map((t) => TRIGGER_LABELS[t.type] ?? t.type).join(' or ')}
                    {rule.trigger.type !== 'always' && <> · Refresh policy: {REFRESH_LABELS[rule.restrictions.refresh]}</>}
                  </div>
                  {rest.length + contrib.length > 0 && <MetricList label={`Rule ${i + 1} metrics`} metrics={[...rest, ...contrib]} />}
                  {ra.notes.map((n) => (
                    <div key={n} className="tiny muted">{n}</div>
                  ))}
                </div>
              );
            })}
            {lp.warnings.map((w) => (
              <div key={`${w.code}|${w.detailKey}`} className={`warn-item ${w.severity} small`} style={{ marginTop: 4 }}>
                {w.message}
                {!openKeys.has(`${w.entityId}|${w.code}|${w.detailKey}`) && <span className="tiny faint"> (acknowledged)</span>}
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}
