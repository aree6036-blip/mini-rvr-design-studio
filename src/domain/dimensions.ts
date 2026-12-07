/**
 * Comparison dimensions (DS-10 §17). Each dimension is a short list of metrics with their own
 * units, plus the effects that contribute to it. There is deliberately NO overall score and no
 * cross-dimension aggregation: a protection-focused Tank must not look "worse" than a
 * damage-focused one.
 *
 * Sums across abilities ("combined ... per cooldown second") are upper bounds that assume every
 * ability is used on its own cooldown with no competition for the global cooldown, resources
 * or positioning. They are never DPS. If any contributor is unknown the sum is unknown (never
 * treated as zero); the known part is reported in the note.
 */
import type { Effect, Id } from './types';
import { DIMENSION_LABELS, effectDef, effectQuantity, isHostileTarget, type Dimension } from './effects';
import { qv } from './quantity';
import { finite, type Metric } from './balance';
import type { LabReport } from './lab';

export const DIMENSIONS = Object.keys(DIMENSION_LABELS) as Dimension[];

const FRIENDLY = new Set<Dimension>(['survivability', 'healing', 'ally_protection', 'mobility', 'group_support', 'offense', 'siege_utility']);
const HOSTILE = new Set<Dimension>(['offense', 'crowd_control', 'enemy_suppression', 'siege_utility']);
const ALLY_TARGETS = new Set(['allies_in_area', 'self_and_allies']);

/**
 * Dimensions an effect contributes to, taking its target and buff/debuff polarity into account.
 * - Buff/debuff modifiers: a debuff (or a hostile target) counts toward enemy-facing dimensions;
 *   a buff counts toward its primary friendly dimension, plus group support when it reaches allies.
 * - Defensive effects on self do not count as ally protection; on allies they do.
 * - Everything else uses the catalog's dimensions.
 */
export function effectDimensions(e: Effect): Dimension[] {
  const def = effectDef(e.type);
  if (!def) return [];
  const dims = [...def.dimensions];
  if (def.group === 'buff_debuff' && def.params.some((p) => p.key === 'polarity')) {
    const pol = e.params.polarity === 'debuff' || (e.params.polarity !== 'buff' && isHostileTarget(e.target)) ? 'debuff' : 'buff';
    if (pol === 'debuff') {
      const d = dims.filter((x) => HOSTILE.has(x) && x !== 'offense');
      return d.length ? d : ['enemy_suppression'];
    }
    const primary = dims.find((x) => FRIENDLY.has(x)) ?? 'group_support';
    const out = new Set<Dimension>([primary]);
    if (ALLY_TARGETS.has(e.target)) out.add('group_support');
    return [...out];
  }
  if (def.group === 'defense') {
    if (e.target === 'self') return dims.filter((x) => x !== 'ally_protection').length ? dims.filter((x) => x !== 'ally_protection') : dims;
    if (ALLY_TARGETS.has(e.target) || e.target === 'target') return dims.includes('ally_protection') ? dims : [...dims, 'ally_protection'];
  }
  return dims;
}

export interface Contributor {
  /** Ability or passive id. */
  sourceId: Id;
  sourceName: string;
  sourceKind: 'ability' | 'passive' | 'weapon';
  effectLabel: string;
}

export interface DimensionProfile {
  dimension: Dimension;
  label: string;
  contributors: Contributor[];
  metrics: Metric[];
}

function m(key: string, label: string, value: number | null, unit: Metric['unit'], kind: Metric['kind'], assumptions: string[], note?: string, status?: Metric['status']): Metric {
  const v = finite(value);
  return { key, label, value: v, unit, kind, status: status ?? (v === null ? 'unknown' : 'ok'), assumptions, note };
}

/** Sum that is unknown when any part is unknown; reports the known part in a note. */
export function strictSum(values: (number | null)[]): { value: number | null; known: number; total: number; knownSum: number } {
  let knownSum = 0;
  let known = 0;
  for (const v of values)
    if (v !== null && Number.isFinite(v)) {
      knownSum += v;
      known++;
    }
  return { value: values.length && known === values.length ? knownSum : null, known, total: values.length, knownSum };
}

function sumMetric(key: string, label: string, values: (number | null)[], unit: Metric['unit'], kind: Metric['kind'], assumptions: string[]): Metric | null {
  if (!values.length) return null;
  const s = strictSum(values);
  const note = s.value === null ? `${s.total - s.known} of ${s.total} contributors have unknown values. Known part: ${Math.round(s.knownSum * 10) / 10} from ${s.known}.` : undefined;
  return m(key, label, s.value, unit, kind, assumptions, note);
}

function maxMetric(key: string, label: string, values: (number | null)[], unit: Metric['unit'], kind: Metric['kind'], assumptions: string[]): Metric | null {
  if (!values.length) return null;
  const known = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const note = known.length < values.length ? `${values.length - known.length} of ${values.length} contributors unknown; maximum of the known values.` : undefined;
  return m(key, label, known.length ? Math.max(...known) : null, unit, kind, assumptions, note);
}

const metricOf = (list: Metric[], key: string): number | null => list.find((x) => x.key === key)?.value ?? null;
const hasMetric = (list: Metric[], key: string) => list.some((x) => x.key === key);

const SUM_NOTE = 'Upper bound: every ability used on its own cooldown, no global-cooldown, resource or positioning limits. Not DPS.';

export function dimensionProfiles(report: LabReport): DimensionProfile[] {
  const contributors = new Map<Dimension, Contributor[]>(DIMENSIONS.map((d) => [d, []]));
  const add = (e: Effect, c: Omit<Contributor, 'effectLabel'>) => {
    for (const d of effectDimensions(e)) contributors.get(d)!.push({ ...c, effectLabel: effectDef(e.type)?.label ?? e.type });
  };
  for (const a of report.abilities) for (const e of a.mod.modified.effects) add(e, { sourceId: a.entry.ability.id, sourceName: a.entry.ability.name, sourceKind: 'ability' });
  for (const p of report.passives) {
    if (!p.entry.enabled) continue;
    for (const r of p.entry.passive.rules) {
      for (const e of r.effects) add(e, { sourceId: p.entry.passive.id, sourceName: p.entry.passive.name, sourceKind: 'passive' });
      for (const mod of r.modifiers) if (mod.addedEffect) add(mod.addedEffect, { sourceId: p.entry.passive.id, sourceName: p.entry.passive.name, sourceKind: 'passive' });
    }
  }

  const mod = report.abilities.map((a) => a.modified.metrics);
  const withKey = (key: string) => mod.filter((ms) => hasMetric(ms, key)).map((ms) => metricOf(ms, key));
  const sc = report.ctx.scenario;
  const scen = `Scenario "${sc.name}"`;
  const passiveContrib = (types: Set<string>) => {
    const vals: (number | null)[] = [];
    for (const p of report.passives) {
      if (!p.entry.enabled) continue;
      for (const ra of p.rules) {
        const rule = p.entry.passive.rules.find((r) => r.id === ra.ruleId);
        for (const e of rule?.effects ?? []) {
          if (!types.has(e.type)) continue;
          const met = ra.metrics.find((x) => x.key === `contrib_${e.id}`);
          if (met) vals.push(met.value);
        }
      }
    }
    return vals;
  };
  const effectsOf = (types: Set<string>, f: (e: Effect, abilityCd: number | null) => number | null) => {
    const vals: (number | null)[] = [];
    for (const a of report.abilities) for (const e of a.mod.modified.effects) if (types.has(e.type)) vals.push(f(e, qv(a.mod.modified.cooldown)));
    return vals;
  };
  const DMG = new Set(['direct_damage', 'damage_over_time', 'area_damage', 'conditional_damage']);
  const HEAL = new Set(['direct_heal', 'heal_over_time', 'area_heal']);
  const MOVE = new Set(['charge', 'leap', 'teleport', 'dash', 'disengage']);
  const HARD = new Set(['stun', 'knockdown', 'knockback', 'fear', 'stagger']);

  const out: DimensionProfile[] = [];
  const push = (d: Dimension, metrics: (Metric | null)[]) => {
    const cs = contributors.get(d)!;
    out.push({
      dimension: d,
      label: DIMENSION_LABELS[d],
      contributors: cs,
      metrics: [m(`${d}_contributors`, 'Contributing effects', cs.length, 'count', 'theoretical', ['Effects of abilities and enabled passives in this loadout.']), ...metrics.filter((x): x is Metric => !!x)],
    });
  };

  const active = report.weapons.find((w) => w.weaponId === report.activeWeaponId) ?? report.weapons[0];
  push('offense', [
    sumMetric('offense_sum_dpcs', 'Combined damage per cooldown second', withKey('damage_per_cooldown_second'), 'hp/s', 'theoretical', [SUM_NOTE]),
    maxMetric('offense_max_hit', 'Highest expected damage per target, one use', withKey('expected_damage_per_target'), 'hp', 'expected', [scen]),
    maxMetric('offense_max_area', 'Highest expected area damage, one use', withKey('area_damage_total'), 'hp', 'expected', [scen, `${sc.nearbyEnemies} nearby enemies`]),
    sumMetric('offense_passive', 'Passive damage contribution per second', passiveContrib(DMG), 'hp/s', 'expected', ['Activation rate × raw amount; before mitigation.']),
    active ? m('offense_auto', `Auto-attack damage per second (${active.name})`, metricOf(active.metrics, 'auto_attack_dps_expected'), 'hp/s', 'expected', [scen]) : null,
  ]);
  push('survivability', [
    m('surv_ehp_phys', 'Effective health vs physical', metricOf(report.survivability, 'ehp_physical'), 'hp', 'theoretical', ['EHP = max health / (1 − mitigation)']),
    m('surv_ehp_mag', 'Effective health vs magical', metricOf(report.survivability, 'ehp_magical'), 'hp', 'theoretical', ['EHP = max health / (1 − mitigation)']),
    m('surv_avoid', 'Combined avoidance chance', metricOf(report.survivability, 'avoidance'), '%', 'theoretical', ['Independent block, parry and dodge rolls']),
    m('surv_ttd', 'Time to defeat (no healing)', metricOf(report.survivability, 'time_to_defeat'), 's', 'expected', [scen]),
    maxMetric('surv_max_mit', 'Highest self mitigation from one ability', report.abilities.flatMap((a) => a.mod.modified.effects.filter((e) => e.type === 'damage_mitigation' && (e.target === 'self' || e.target === 'self_and_allies')).map((e) => qv(effectQuantity(e, 'percent'))) ), '%', 'theoretical', ['Strongest single effect while active']),
    sumMetric('surv_selfheal', 'Combined self-healing per cooldown second', effectsOf(new Set(['self_heal']), (e, cd) => { const a = qv(effectQuantity(e, 'amount')); return a === null || cd === null || cd <= 0 ? null : a / cd; }), 'hp/s', 'theoretical', [SUM_NOTE]),
  ]);
  push('healing', [
    sumMetric('heal_sum_hpcs', 'Combined healing per cooldown second', withKey('healing_per_cooldown_second'), 'hp/s', 'theoretical', [SUM_NOTE]),
    maxMetric('heal_max', 'Highest estimated effective healing, one use', withKey('effective_healing'), 'hp', 'expected', [scen, `${sc.nearbyAllies} nearby allies`]),
    sumMetric('heal_passive', 'Passive healing contribution per second', passiveContrib(HEAL), 'hp/s', 'expected', ['Activation rate × raw amount.']),
  ]);
  push('ally_protection', [
    maxMetric('prot_max_mit', 'Highest mitigation granted to allies', report.abilities.flatMap((a) => a.mod.modified.effects.filter((e) => e.type === 'damage_mitigation' && e.target !== 'self').map((e) => qv(effectQuantity(e, 'percent')))), '%', 'theoretical', ['Strongest single effect on allies while active']),
    maxMetric('prot_intercept', 'Highest damage redirected', effectsOf(new Set(['damage_interception']), (e) => qv(effectQuantity(e, 'percent'))), '%', 'theoretical', []),
    maxMetric('prot_barrier', 'Highest barrier per use (all targets)', withKey('barrier_amount'), 'hp', 'theoretical', ['Barrier fully consumed before expiry']),
  ]);
  push('crowd_control', [
    maxMetric('cc_uptime', 'Highest theoretical control uptime (single ability)', withKey('control_uptime'), '%', 'theoretical', ['Use on cooldown; hard CC limited by CC immunity']),
    sumMetric('cc_dur', 'Combined control duration, one use of each', withKey('control_duration'), 's', 'theoretical', ['Before CC resistance and diminishing returns']),
    m('cc_hard', 'Hard crowd-control effects', report.abilities.reduce((n, a) => n + a.mod.modified.effects.filter((e) => HARD.has(e.type)).length, 0), 'count', 'theoretical', ['Stun, knockdown, knockback, fear, stagger']),
  ]);
  push('mobility', [
    sumMetric('mob_dist', 'Combined movement distance, one use of each', effectsOf(MOVE, (e) => qv(effectQuantity(e, 'distance'))), 'studs', 'theoretical', []),
    (() => {
      const cds = report.abilities.filter((a) => a.mod.modified.effects.some((e) => MOVE.has(e.type))).map((a) => qv(a.mod.modified.cooldown));
      if (!cds.length) return null;
      const known = cds.filter((v): v is number => v !== null);
      return m('mob_cd', 'Shortest movement-ability cooldown', known.length ? Math.min(...known) : null, 's', 'theoretical', [], known.length < cds.length ? `${cds.length - known.length} cooldown(s) unknown.` : undefined);
    })(),
  ]);
  const uptimeOf = (d: Dimension) => {
    const ids = new Set(contributors.get(d)!.filter((c) => c.sourceKind === 'ability').map((c) => c.sourceId));
    return report.abilities.filter((a) => ids.has(a.entry.ability.id) && hasMetric(a.modified.metrics, 'effect_uptime')).map((a) => metricOf(a.modified.metrics, 'effect_uptime'));
  };
  push('group_support', [maxMetric('support_uptime', 'Highest effect uptime among support abilities', uptimeOf('group_support'), '%', 'theoretical', ['Use on cooldown'])]);
  push('enemy_suppression', [maxMetric('suppress_uptime', 'Highest effect uptime among suppression abilities', uptimeOf('enemy_suppression'), '%', 'theoretical', ['Use on cooldown'])]);
  push('siege_utility', [
    sumMetric('siege_dmg', 'Combined structural damage per cooldown second', effectsOf(new Set(['structural_damage']), (e, cd) => { const a = qv(effectQuantity(e, 'amount')); return a === null || cd === null || cd <= 0 ? null : a / cd; }), 'hp/s', 'theoretical', [SUM_NOTE]),
    sumMetric('siege_rep', 'Combined structural repair, one use of each', withKey('structural_repair'), 'hp', 'theoretical', []),
  ]);
  return out;
}
