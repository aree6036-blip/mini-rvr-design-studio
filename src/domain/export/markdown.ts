/** CLASS_DESIGN.md: comprehensive, agent-friendly design document. Unknown values print as "unknown", never 0. */
import type { Ability, Effect, Passive, Quantity, WeaponSet } from '../types';
import { DESIGN_STATUS_LABELS, PASSIVE_CATEGORY_LABELS } from '../types';
import { EFFECT_TARGET_LABELS, effectDef } from '../effects';
import { describeEffect, describeRule, generateAbilityDescription, generatePassiveDescription } from '../descriptions';
import { fmtQ } from '../quantity';
import type { DesignModel, ItemApproval, ItemInfo } from './model';
import { approvalCounts } from './model';
import { exportIconRows, iconPhrase } from './icons';


export const APPROVAL_LABEL: Record<ItemApproval, string> = { approved: 'APPROVED', provisional: 'PROVISIONAL', unresolved: 'UNRESOLVED' };
export const UNSPECIFIED = 'unspecified';

const txt = (s: string): string => (s.trim() ? s.trim().replace(/\r?\n/g, ' ') : UNSPECIFIED);
export const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const q = (x: Quantity | undefined): string => fmtQ(x);

export function effectMd(e: Effect, indent = ''): string[] {
  const def = effectDef(e.type);
  const lines = [`${indent}- **${def?.label ?? e.type}** (\`${e.type}\`, effect id \`${e.id}\`) on ${EFFECT_TARGET_LABELS[e.target]}: ${describeEffect(e)}`];
  for (const [k, v] of Object.entries(e.params)) {
    const label = def?.params.find((p) => p.key === k)?.label ?? k;
    if (typeof v === 'object') lines.push(`${indent}  - ${label}: ${q(v)}${v.status === 'unknown' ? ' (UNRESOLVED)' : ''}`);
    else if (typeof v === 'boolean') lines.push(`${indent}  - ${label}: ${v ? 'yes' : 'no'}`);
    else lines.push(`${indent}  - ${label}: ${v.trim() ? v : UNSPECIFIED}`);
  }
  if (e.condition.trim()) lines.push(`${indent}  - Condition: ${e.condition.trim()}`);
  if (e.notes.trim()) lines.push(`${indent}  - Notes: ${e.notes.trim()}`);
  return lines;
}

export function abilityMd(info: ItemInfo<Ability>, m: DesignModel, heading = '###'): string[] {
  const a = info.entity;
  const L: string[] = [];
  L.push(`${heading} ${a.name} \`${a.id}\` [${APPROVAL_LABEL[info.approval]}]`);
  L.push('');
  L.push(`- Status: ${DESIGN_STATUS_LABELS[a.status]} (revision ${a.revision})${a.variantOf ? `; variant of \`${a.variantOf}\`` : ''}`);
  L.push(`- Category: ${a.category}; activation: ${a.activation}`);
  L.push(`- Description: ${txt(a.shortDescription || generateAbilityDescription(a))}`);
  L.push(`- Targeting: ${a.targetType}; range ${q(a.range)}; minimum range ${q(a.minRange)}; area radius ${q(a.areaRadius)}; cone angle ${q(a.coneAngle)}; max targets ${q(a.maxTargets)}`);
  L.push(`- Timing: cooldown ${q(a.cooldown)}; cast time ${q(a.castTime)}; channel duration ${q(a.channelDuration)}; charges ${q(a.charges)}; charge recovery ${q(a.chargeRecovery)}`);
  L.push(`- Resource (${a.resourceType || UNSPECIFIED}): cost ${q(a.resourceCost)}; generation ${q(a.resourceGeneration)}`);
  L.push(`- Weapon requirements: ${txt(a.weaponRequirements)}`);
  L.push(`- Positional requirements: ${txt(a.positionalRequirements)}`);
  L.push(`- Activation conditions: ${txt(a.activationConditions)}`);
  L.push(`- Movement restrictions: ${txt(a.movementRestrictions)}`);
  L.push(`- Counterplay: ${txt(a.counterplay)}`);
  L.push(`- Animation requirements: ${txt(a.animationRequirements)}`);
  L.push(`- Visual FX requirements: ${txt(a.vfxRequirements)}`);
  L.push(`- Audio FX requirements: ${txt(a.sfxRequirements)}`);
  if (a.sourceResearchIds.length) L.push(`- Source research ids (reference only; not Mini RvR values): ${a.sourceResearchIds.join(', ')}`);
  if (info.unknowns.length) L.push(`- UNRESOLVED values: ${info.unknowns.join(', ')} are unknown`);
  L.push(`- Effects (${a.effects.length}):`);
  if (!a.effects.length) L.push('  - none defined');
  for (const e of a.effects) L.push(...effectMd(e, '  '));
  L.push('');
  return L;
}

export function passiveMd(info: ItemInfo<Passive>, m: DesignModel, heading = '###'): string[] {
  const p = info.entity;
  const L: string[] = [];
  L.push(`${heading} ${p.name} \`${p.id}\` [${APPROVAL_LABEL[info.approval]}]`);
  L.push('');
  L.push(`- Status: ${DESIGN_STATUS_LABELS[p.status]} (revision ${p.revision}); category: ${PASSIVE_CATEGORY_LABELS[p.category]}; enabled by default: ${p.enabledByDefault ? 'yes' : 'no'}`);
  L.push(`- Description: ${txt(p.shortDescription || generatePassiveDescription(p, m.nameOf))}`);
  if (p.sourceResearchIds.length) L.push(`- Source research ids (reference only): ${p.sourceResearchIds.join(', ')}`);
  if (info.unknowns.length) L.push(`- UNRESOLVED values: ${info.unknowns.join(', ')} are unknown`);
  p.rules.forEach((r, i) => {
    L.push(`- Rule ${i + 1} (\`${r.id}\`): ${describeRule(r, m.nameOf)}`);
    L.push(`  - Trigger: ${r.trigger.type}${r.trigger.abilityIds.length ? ` [${r.trigger.abilityIds.map(m.nameOf).join(', ')}]` : ''}${r.trigger.type.endsWith('threshold') ? ` ${r.trigger.thresholdDirection} ${q(r.trigger.threshold)}` : ''}${r.trigger.text ? `; ${r.trigger.text}` : ''}; estimated trigger rate ${q(r.trigger.estimatedRate)} (designer estimate)`);
    L.push(`  - Conditions (${r.conditionLogic}): ${r.conditions.length ? r.conditions.map((c) => `${c.negate ? 'not ' : ''}${c.type} ${c.comparison} ${q(c.threshold)}${c.text ? ` ${c.text}` : ''}`).join('; ') : 'none'}`);
    const rs = r.restrictions;
    L.push(`  - Restrictions: probability ${q(rs.probability)}; internal cooldown ${q(rs.internalCooldown)}; duration ${q(rs.duration)}; max stacks ${q(rs.maxStacks)}; target limit ${q(rs.targetLimit)}; stacking ${rs.stacking}; refresh ${rs.refresh}; once per event ${rs.oncePerEvent ? 'yes' : 'no'}; prevent recursion ${rs.preventRecursion ? 'yes' : 'no'}${rs.custom ? `; ${rs.custom}` : ''}`);
    for (const e of r.effects) L.push(...effectMd(e, '  '));
    for (const md of r.modifiers) {
      const targets = md.scope === 'specific' ? md.targetAbilityIds.map((id) => `${m.nameOf(id)} (\`${id}\`)`).join(', ') : md.scope === 'category' ? `category ${md.targetCategory ?? 'unknown'}` : md.scope;
      L.push(`  - Modifier \`${md.id}\`: ${md.property} ${md.operation} ${md.operation === 'text' ? txt(md.text) : q(md.value)} on ${targets}${md.effectId ? ` (effect \`${md.effectId}\`)` : ''}`);
      if (md.addedEffect) L.push(...effectMd(md.addedEffect, '    '));
    }
  });
  L.push('');
  return L;
}

export function weaponMd(info: ItemInfo<WeaponSet>, m: DesignModel): string[] {
  const w = info.entity;
  const compat = w.compatibleClassIds.map((id) => (id === m.cls.id ? `${m.cls.name} (this class)` : id));
  return [
    `### ${w.name} \`${w.id}\` [${APPROVAL_LABEL[info.approval]}]`,
    '',
    `- Status: ${DESIGN_STATUS_LABELS[w.status]} (revision ${w.revision}); category: ${txt(w.weaponCategory)}; hands: ${w.hands}; damage type: ${w.damageType}`,
    `- Auto-attack: base damage ${q(w.baseDamage)} per hit; attack interval ${q(w.attackInterval)}; range ${q(w.attackRange)}; behavior: ${txt(w.autoAttackBehavior)}`,
    `- Weapon abilities: ${w.abilityIds.map((id, i) => `${i + 1}. ${id ? `${m.nameOf(id)} (\`${id}\`)` : 'empty (UNRESOLVED)'}`).join('; ')}`,
    `- Compatible classes: ${compat.length ? compat.join(', ') : 'none'}`,
    ...(info.unknowns.length ? [`- UNRESOLVED values: ${info.unknowns.join(', ')} are unknown`] : []),
    '',
  ];
}

export function classDesignMarkdown(m: DesignModel): string {
  const { cls, input } = m;
  const c = input.content;
  const L: string[] = [];
  L.push(`# ${cls.name} - class design (${input.source.label})`, '');
  if (cls.sample) L.push('> **SAMPLE / EXPERIMENTAL FIXTURE.** Validation content only: not an approved Mini RvR design and not to be implemented.', '');
  L.push('> Generated by Mini RvR Design Studio. Values are Mini RvR design values chosen by the owner. "unknown" means the value is not decided; it is never zero. Do not invent missing values.', '');
  L.push('## 1. Source and status legend', '');
  L.push(`- Class id: \`${cls.id}\` (revision ${cls.revision}, status ${DESIGN_STATUS_LABELS[cls.status]})`);
  L.push(`- Source: ${input.source.snapshotId ? `snapshot "${input.source.label}" (\`${input.source.snapshotId}\`)` : 'current working design (live, not a stored snapshot)'}`);
  L.push(`- Content hash (sha-256): \`${input.source.contentHash}\``);
  L.push(`- Exported at: ${input.exportedAt}; package version ${input.version}`);
  L.push('- Item markers: **APPROVED** = status approved or implemented and no unknown values; **PROVISIONAL** = values may still change; **UNRESOLVED** = contains unknown values or a slot is empty.');
  L.push(`- Combat rules: ${m.rulesProvisional ? 'PROVISIONAL (placeholder values, not approved balance values)' : 'not marked provisional'}`, '');
  const counts = approvalCounts(m);
  L.push('| Marker | Abilities | Passives | Weapon sets |', '|---|---|---|---|');
  for (const k of ['approved', 'provisional', 'unresolved'] as const) L.push(`| ${APPROVAL_LABEL[k]} | ${counts[k].abilities.length} | ${counts[k].passives.length} | ${counts[k].weapons.length} |`);
  L.push('');

  L.push('## 2. Class identity and role', '');
  L.push(`- Name: ${cls.name} [${APPROVAL_LABEL[m.classApproval]}]`);
  L.push(`- Archetype (intended role): ${cls.archetype}${cls.secondaryArchetypes.length ? `; secondary: ${cls.secondaryArchetypes.join(', ')}` : ''}`);
  L.push(`- Resource: ${txt(cls.resourceType)}`);
  const iconRows = exportIconRows(cls);
  L.push(`- Class icon: ${iconPhrase(iconRows[0]!)}. Icons are visual only; "suggested default" means no icon was assigned and the archetype suggestion applies.`);
  L.push(`- Description: ${txt(cls.description)}`);
  L.push(`- Identity notes: ${txt(cls.identityNotes)}`);
  L.push(`- Design notes: ${txt(cls.designNotes)}`);
  const so = Object.entries(cls.statOverrides);
  L.push(`- Class stat overrides: ${so.length ? so.map(([k, v]) => `${k} ${v}`).join('; ') : 'none (global combat rules apply)'}`, '');

  L.push(`## 3. Ten base class abilities`, '');
  L.push('| Slot | Ability | Id | Marker | Cooldown | Targeting |', '|---|---|---|---|---|---|');
  for (const s of m.baseSlots)
    L.push(`| ${s.slot} | ${s.item ? cell(s.item.entity.name) : s.missing ? 'MISSING' : 'EMPTY'} | ${s.id ? `\`${s.id}\`` : '-'} | ${s.item ? APPROVAL_LABEL[s.item.approval] : 'UNRESOLVED'} | ${s.item ? q(s.item.entity.cooldown) : 'unknown'} | ${s.item ? s.item.entity.targetType : 'unknown'} |`);
  L.push('');
  for (const s of m.baseSlots) {
    if (s.item) L.push(...abilityMd(s.item, m, '####').map((l, i) => (i === 0 ? l.replace('####', `#### Base slot ${s.slot}:`) : l)));
    else L.push(`#### Base slot ${s.slot}: ${s.missing ? 'MISSING' : 'EMPTY'} [UNRESOLVED]`, '');
  }

  L.push('## 4. Mastery paths', '');
  L.push('Structure: three paths; each path has two active abilities (ranks 4 and 10) and three passives (ranks 2, 6, 8). Nodes unlock automatically at their rank. Total 6 mastery actives and 9 mastery passives.', '');
  m.paths.forEach((p, pi) => {
    L.push(`### Path ${pi + 1}: ${p.name} (\`${p.id}\`)`, '', `Icon: ${iconPhrase(iconRows[pi + 1]!)}`, '', `Description: ${txt(p.description)}`, '');
    L.push('| Rank | Type | Name | Id | Marker |', '|---|---|---|---|---|');
    for (const n of p.nodes) {
      const it = n.ability ?? n.passive;
      L.push(`| ${n.rank} | ${n.slotType}${n.rank === 10 ? ' (capstone)' : ''} | ${it ? cell(it.entity.name) : n.missing ? 'MISSING' : 'EMPTY'} | ${n.id ? `\`${n.id}\`` : '-'} | ${it ? APPROVAL_LABEL[it.approval] : 'UNRESOLVED'} |`);
    }
    L.push('');
    for (const n of p.nodes) {
      if (n.ability) L.push(...abilityMd(n.ability, m, '####').map((l, i) => (i === 0 ? l.replace('####', `#### ${p.name} rank ${n.rank} active:`) : l)));
      else if (n.passive) L.push(...passiveMd(n.passive, m, '####').map((l, i) => (i === 0 ? l.replace('####', `#### ${p.name} rank ${n.rank} passive:`) : l)));
      else L.push(`#### ${p.name} rank ${n.rank} ${n.slotType}: ${n.missing ? 'MISSING' : 'EMPTY'} [UNRESOLVED]`, '');
    }
  });

  L.push('## 5. Weapon definitions and compatibility', '');
  L.push('| Weapon set | Id | Marker | Compatible with this class |', '|---|---|---|---|');
  for (const w of m.weapons.values()) L.push(`| ${cell(w.entity.name)} | \`${w.entity.id}\` | ${APPROVAL_LABEL[w.approval]} | ${w.entity.compatibleClassIds.includes(cls.id) ? 'yes' : 'no'} |`);
  L.push('');
  for (const w of m.weapons.values()) L.push(...weaponMd(w, m));
  if (!m.weapons.size) L.push('No weapon sets are part of this design.', '');
  const wpnAbilityIds = new Set(c.weapons.flatMap((w) => w.abilityIds.filter((x): x is string => !!x)));
  const inClass = new Set([...cls.baseAbilityIds, ...cls.masteryPaths.flatMap((p) => p.nodes.map((n) => n.refId))]);
  const weaponOnly = [...wpnAbilityIds].filter((id) => !inClass.has(id) && m.abilities.has(id));
  if (weaponOnly.length) {
    L.push('### Weapon abilities', '');
    for (const id of weaponOnly) L.push(...abilityMd(m.abilities.get(id)!, m, '####'));
  }

  L.push('## 6. Combat rules and scenarios in effect', '');
  const r = c.rules;
  L.push(`Rules revision ${r.revision}${r.provisional ? ' (PROVISIONAL placeholders)' : ''}. Damage model: ${r.damageModel}. Max health ${r.maxHealth} hp; base armor ${r.baseArmor}; base resistance ${r.baseResistance}; armor constant ${r.armorConstant}; mitigation cap ${r.mitigationCap}%; crit chance ${r.critChance}%; crit damage +${r.critDamage}%; block ${r.blockChance}%; parry ${r.parryChance}%; dodge ${r.dodgeChance}%; movement speed ${r.movementSpeed} studs/s; global cooldown ${r.globalCooldown} s; weapon swap cooldown ${r.weaponSwapCooldown} s; area target cap ${r.areaTargetCap}; CC immunity ${r.ccImmunityDuration} s. Full values: combat_rules.json.`, '');
  L.push(`Scenarios used for balance estimates: ${c.scenarios.map((s) => s.name).join(', ') || 'none'}.`, '');

  L.push('## 7. Dependencies (exact versions)', '');
  L.push('| Kind | Id | Name | Revision | Status |', '|---|---|---|---|---|');
  L.push(`| class | \`${cls.id}\` | ${cell(cls.name)} | ${cls.revision} | ${cls.status} |`);
  for (const a of c.abilities) L.push(`| ability | \`${a.id}\` | ${cell(a.name)} | ${a.revision} | ${a.status} |`);
  for (const p of c.passives) L.push(`| passive | \`${p.id}\` | ${cell(p.name)} | ${p.revision} | ${p.status} |`);
  for (const w of c.weapons) L.push(`| weapon | \`${w.id}\` | ${cell(w.name)} | ${w.revision} | ${w.status} |`);
  L.push(`| combat rules | \`global\` | Global combat rules | ${r.revision} | ${r.provisional ? 'provisional' : 'set'} |`, '');

  L.push('## 8. Validation warnings', '');
  if (!m.warnings.length) L.push('No validation warnings.', '');
  else {
    L.push('| Severity | Entity | Code | Message |', '|---|---|---|---|');
    for (const w of m.warnings) L.push(`| ${w.severity} | ${cell(m.nameOf(w.entityId))} (\`${w.entityId}\`) | ${w.code} | ${cell(w.message)} |`);
    L.push('');
  }

  L.push('## 9. Unresolved design questions', '');
  if (!m.unresolved.length) L.push('None recorded.', '');
  else for (const u of m.unresolved) L.push(`- ${u}`);
  L.push('');
  return L.join('\n');
}
