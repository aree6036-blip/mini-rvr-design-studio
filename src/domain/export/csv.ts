/** CSV helpers and spreadsheet exports (abilities, passives, weapons, balance report). */
import { describeCondition, describeFollowUp, describeRule } from '../descriptions';
import type { Ability, Passive, Quantity, WeaponSet } from '../types';
import { analyzeLoadout } from '../lab';
import { isSet } from '../quantity';
import type { Metric } from '../balance';
import { buildModel, type DesignModel, type ExportInput } from './model';

export type Cell = string | number | boolean | null | undefined;

/** RFC 4180 escaping; text cells that a spreadsheet could execute as formulas get a leading apostrophe. */
export function csvCell(v: Cell): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: Cell[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** Minimal RFC 4180 parser (used for round-trip tests and import checks). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Quantity -> numeric cell (blank when unknown / not applicable; never 0). */
const qn = (x: Quantity): number | null => (isSet(x) ? x.value : null);
const qs = (x: Quantity): string => (x.status === 'set' ? '' : x.status);

const ABILITY_QUANTITIES = ['cooldown', 'castTime', 'channelDuration', 'charges', 'chargeRecovery', 'range', 'minRange', 'areaRadius', 'coneAngle', 'maxTargets', 'resourceCost', 'resourceGeneration'] as const;

export function abilitiesCsv(abilities: Ability[], approval: (id: string) => string = () => '', unknowns: (id: string) => string[] = () => []): string {
  const header = ['id', 'name', 'status', 'approval', 'revision', 'category', 'activation', 'target_type', 'resource_type', ...ABILITY_QUANTITIES.flatMap((k) => [k, `${k}_unit`, `${k}_state`]), 'effect_count', 'effects', 'weapon_requirements', 'activation_conditions', 'counterplay', 'animation', 'vfx', 'audio', 'unknown_fields', 'follow_up_ability_id', 'follow_up', 'effect_lifetimes'];
  const rows = abilities.map((a) => [
    a.id,
    a.name,
    a.status,
    approval(a.id),
    a.revision,
    a.category,
    a.activation,
    a.targetType,
    a.resourceType,
    ...ABILITY_QUANTITIES.flatMap((k) => [qn(a[k]), a[k].unit, qs(a[k])]),
    a.effects.length,
    a.effects.map((e) => e.type).join('; '),
    a.weaponRequirements,
    a.activationConditions,
    a.counterplay,
    a.animationRequirements,
    a.vfxRequirements,
    a.sfxRequirements,
    unknowns(a.id).join('; '),
    a.followUp?.abilityId ?? '',
    a.followUp ? describeFollowUp(a, (id) => id) : '',
    a.effects.map((e) => e.lifetime ?? 'legacy').join('; '),
  ]);
  return toCsv(header, rows);
}

export function passivesCsv(passives: Passive[], approval: (id: string) => string = () => ''): string {
  const header = ['id', 'name', 'status', 'approval', 'revision', 'category', 'enabled_by_default', 'rule_count', 'triggers', 'effects', 'modifiers', 'probability', 'probability_unit', 'internal_cooldown_s', 'duration_s', 'description', 'trigger_alternatives', 'refresh_policies', 'structured_conditions', 'generated_mechanics'];
  const rows: Cell[][] = [];
  for (const p of passives) {
    const r0 = p.rules[0];
    rows.push([
      p.id,
      p.name,
      p.status,
      approval(p.id),
      p.revision,
      p.category,
      p.enabledByDefault,
      p.rules.length,
      p.rules.map((r) => r.trigger.type).join('; '),
      p.rules.flatMap((r) => r.effects.map((e) => e.type)).join('; '),
      p.rules.flatMap((r) => r.modifiers.map((m) => `${m.property}:${m.operation}:${isSet(m.value) ? m.value.value : m.value.status}`)).join('; '),
      r0 ? qn(r0.restrictions.probability) : null,
      r0 ? r0.restrictions.probability.unit : '',
      r0 ? qn(r0.restrictions.internalCooldown) : null,
      r0 ? qn(r0.restrictions.duration) : null,
      p.shortDescription,
      p.rules.map((r) => (r.trigger.alternatives ?? []).map((a) => a.type).join('|')).join('; '),
      p.rules.map((r) => r.restrictions.refresh).join('; '),
      p.rules.flatMap((r) => [...r.conditions, ...r.effects.flatMap((e) => e.conditions ?? []), ...r.modifiers.flatMap((m) => m.conditions ?? [])].map((c) => describeCondition(c, (id) => id))).join('; '),
      p.rules.map((r) => describeRule(r, (id) => id)).join(' | '),
    ]);
  }
  return toCsv(header, rows);
}

export function weaponsCsv(weapons: WeaponSet[], nameOf: (id: string) => string, approval: (id: string) => string = () => ''): string {
  const header = ['id', 'name', 'status', 'approval', 'revision', 'category', 'hands', 'damage_type', 'base_damage_hp', 'base_damage_state', 'attack_interval_s', 'attack_interval_state', 'attack_range_studs', 'attack_range_state', 'ability_1', 'ability_2', 'ability_3', 'ability_4', 'compatible_class_ids'];
  const rows = weapons.map((w) => [
    w.id,
    w.name,
    w.status,
    approval(w.id),
    w.revision,
    w.weaponCategory,
    w.hands,
    w.damageType,
    qn(w.baseDamage),
    qs(w.baseDamage),
    qn(w.attackInterval),
    qs(w.attackInterval),
    qn(w.attackRange),
    qs(w.attackRange),
    ...w.abilityIds.map((id) => (id ? `${nameOf(id)} (${id})` : '')),
    w.compatibleClassIds.join('; '),
  ]);
  return toCsv(header, rows);
}

const metricRow = (scenario: string, entityType: string, id: string, name: string, source: string, variant: string, m: Metric): Cell[] => [
  scenario,
  entityType,
  id,
  name,
  source,
  variant,
  m.key,
  m.label,
  m.value,
  m.unit,
  m.kind,
  m.status,
  m.assumptions.join(' | '),
  m.note ?? '',
];

export const BALANCE_REPORT_HEADER = ['scenario', 'entity_type', 'entity_id', 'entity_name', 'source', 'variant', 'metric_key', 'metric', 'value', 'unit', 'kind', 'status', 'assumptions', 'note'];

/**
 * Per-ability metrics from analyzeLoadout for every scenario stored with the design.
 * `value` is blank (status "unknown") when a metric cannot be computed; it is never 0.
 */
export function balanceReportCsv(modelOrInput: DesignModel | ExportInput): string {
  const m = 'cls' in modelOrInput ? modelOrInput : buildModel(modelOrInput);
  const c = m.input.content;
  const rows: Cell[][] = [];
  for (const sc of c.scenarios) {
    const rep = analyzeLoadout(m.loadout, c.rules, sc, c.balanceTargets);
    for (const a of rep.abilities) {
      const src = a.entry.sources.join('+');
      for (const mt of a.original.metrics) rows.push(metricRow(sc.name, 'ability', a.entry.ability.id, a.entry.ability.name, src, 'definition', mt));
      if (a.changed) for (const mt of a.modified.metrics) rows.push(metricRow(sc.name, 'ability', a.entry.ability.id, a.entry.ability.name, src, 'with_passives', mt));
    }
    for (const w of rep.weapons) for (const mt of w.metrics) rows.push(metricRow(sc.name, 'weapon', w.weaponId, w.name, 'weapon', 'definition', mt));
    for (const mt of rep.survivability) rows.push(metricRow(sc.name, 'class', c.class.id, c.class.name, 'class', 'definition', mt));
  }
  return toCsv(BALANCE_REPORT_HEADER, rows);
}
