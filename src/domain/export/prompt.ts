/** Generated documents of the implementation package: prompt, asset requirements, acceptance tests, README, changelog. */
import type { Effect, Quantity } from '../types';
import { BASE_ABILITY_SLOTS, EQUIPPED_MASTERY_ACTIVES, EQUIPPED_WEAPON_SETS, MASTERY_MAX_RANK, MASTERY_POINTS, SELECTED_BASE_ABILITIES } from '../types';
import { effectDef } from '../effects';
import { fmtQ, isSet } from '../quantity';
import type { DesignModel, ItemApproval, ItemInfo } from './model';
import { APPROVAL_LABEL, UNSPECIFIED, cell } from './markdown';
import { exportIconRows, iconPackagePath } from './icons';
import { ICON_SOURCE_LABEL } from '../entityIcons';

/** The ten instructions required by spec 19.5, in order. Tests assert each of these verbatim. */
export const PROMPT_INSTRUCTIONS = [
  'Implement only the approved scope listed in this package.',
  'Preserve all unrelated existing gameplay systems; do not refactor or change them.',
  'Treat approved values as authoritative; do not retune, round or "improve" them.',
  'Flag missing or unsupported mechanics explicitly instead of working around them silently.',
  'Do not invent missing gameplay rules, numbers, effects or behaviors; an unknown value stays unknown.',
  'Obtain the owner\'s approval before changing the design in any way.',
  'Run the applicable tests and report the results.',
  'Document every deviation from this package, with the reason.',
  'Report explicitly which features were not tested.',
  'Do not advance to another class or scope without explicit authorization.',
] as const;

interface Listed {
  kind: 'ability' | 'passive' | 'weapon';
  id: string;
  name: string;
  where: string;
  approval: ItemApproval;
  unknowns: string[];
  revision: number;
}

export function listItems(m: DesignModel): Listed[] {
  const out: Listed[] = [];
  const where = new Map<string, string[]>();
  const add = (id: string, w: string) => where.set(id, [...(where.get(id) ?? []), w]);
  m.baseSlots.forEach((s) => s.id && add(s.id, `base slot ${s.slot}`));
  m.paths.forEach((p) => p.nodes.forEach((n) => n.id && add(n.id, `${p.name} rank ${n.rank}`)));
  m.compatibleWeapons.forEach((w) => w.entity.abilityIds.forEach((id, i) => id && add(id, `weapon ${w.entity.name} slot ${i + 1}`)));
  const w = (id: string) => (where.get(id) ?? ['dependency']).join(', ');
  for (const a of m.abilities.values()) out.push({ kind: 'ability', id: a.entity.id, name: a.entity.name, where: w(a.entity.id), approval: a.approval, unknowns: a.unknowns, revision: a.entity.revision });
  for (const p of m.passives.values()) out.push({ kind: 'passive', id: p.entity.id, name: p.entity.name, where: w(p.entity.id), approval: p.approval, unknowns: p.unknowns, revision: p.entity.revision });
  for (const x of m.weapons.values()) out.push({ kind: 'weapon', id: x.entity.id, name: x.entity.name, where: x.entity.compatibleClassIds.includes(m.cls.id) ? 'compatible weapon set' : 'dependency', approval: x.approval, unknowns: x.unknowns, revision: x.entity.revision });
  return out;
}

/** Banner for exports of sample / experimental fixture classes (DS-M9). */
export const SAMPLE_BANNER = '> **SAMPLE / EXPERIMENTAL FIXTURE.** This class was created to validate the Mini RvR Design Studio workflow. It is not an approved Mini RvR design, its numbers are provisional, and it must NOT be implemented in the game.';

export function implementationPrompt(m: DesignModel): string {
  const { cls, input } = m;
  const items = listItems(m);
  const L: string[] = [];
  L.push(`# Implementation prompt: ${cls.name} (v${input.version})`, '');
  if (cls.sample) L.push(SAMPLE_BANNER, '');
  L.push('You are a coding agent (Claude Code or Codex) implementing one class of the Mini RvR Roblox game from a design handoff package produced by Mini RvR Design Studio. The design studio is a design laboratory only; this package is the specification you implement.', '');
  L.push(`Source: ${input.source.snapshotId ? `snapshot "${input.source.label}" (${input.source.snapshotId})` : 'current working design (not a stored snapshot)'}; content hash ${input.source.contentHash}.`, '');
  L.push('## Instructions (follow all ten)', '');
  PROMPT_INSTRUCTIONS.forEach((t, i) => L.push(`${i + 1}. ${t}`));
  L.push('');
  L.push('## How to read the three design-status levels', '');
  L.push('- **Approved**: final owner-approved design. Implement exactly as written in `abilities.json`, `passives.json`, `masteries.json`, `weapons.json`, `combat_rules.json` and `CLASS_DESIGN.md`.');
  L.push('- **Provisional**: the design exists but is not approved and may change. Do NOT implement it unless the owner explicitly includes it in your task; if included, isolate it so values can change and mark it provisional in code and report.');
  L.push('- **Unresolved**: a value is unknown (it is never zero), a slot is empty, or a question is open. Do NOT guess. Stop, flag it in your report, and ask the owner.', '');
  const section = (title: string, level: ItemApproval, guidance: string) => {
    const list = items.filter((x) => x.approval === level);
    L.push(`## ${title}`, '', guidance, '');
    if (!list.length) L.push('_None._', '');
    else {
      L.push('| Kind | Id | Name | Revision | Used as | Notes |', '|---|---|---|---|---|---|');
      for (const x of list) L.push(`| ${x.kind} | \`${x.id}\` | ${cell(x.name)} | ${x.revision} | ${cell(x.where)} | ${x.unknowns.length ? `unknown: ${cell(x.unknowns.join(', '))}` : ''} |`);
      L.push('');
    }
  };
  section('Approved scope (implement this)', 'approved', 'These items are approved. Their values are authoritative.');
  section('Provisional items (do not implement without explicit confirmation)', 'provisional', 'These items are drafts or under review. Values may change.');
  section('Unresolved items (do not guess; ask the owner)', 'unresolved', 'These items contain unknown values or missing definitions.');
  L.push('### Class structure status', '');
  L.push(`- Class "${cls.name}" is ${APPROVAL_LABEL[m.classApproval]} (status ${cls.status}).`);
  L.push(`- Combat rules: ${m.rulesProvisional ? 'PROVISIONAL placeholders. Do not treat rule numbers as approved balance values.' : 'not marked provisional.'}`, '');
  if (m.unresolved.length) {
    L.push('### Open design questions', '');
    for (const u of m.unresolved) L.push(`- ${u}`);
    L.push('');
  }
  const flags = m.warnings.filter((w) => w.category === 'discrepancy' || w.category === 'legacy' || w.category === 'unsupported');
  if (flags.length) {
    L.push('## Structured mechanics review flags (do not resolve yourself)', '');
    L.push('The structured definitions are authoritative for implementation, but the items below were flagged: the written description and the structure disagree (discrepancy), legacy data is ambiguous (legacy), or a value cannot be quantified (unsupported). Source tooltips and descriptions are NOT approved behaviour. Implement nothing for these items beyond what the structure says, and list them in your report as open questions for the owner.', '');
    for (const w of flags) L.push(`- [${w.category}] ${m.nameOf(w.entityId)} (\`${w.entityId}\`): ${w.message}`);
    L.push('');
  }
  L.push('## Package files', '');
  L.push('- `CLASS_DESIGN.md`: full human and agent readable design.', '- `class.json`, `abilities.json`, `passives.json`, `masteries.json`, `weapons.json`, `combat_rules.json`: machine-readable definitions (schema-validated envelopes; every quantity has value, unit and status).', '- `balance_report.csv`: analytical estimates (not simulation); unit and kind (theoretical or expected) per row.', '- `ASSET_REQUIREMENTS.md`, `ACCEPTANCE_TESTS.md`, `CHANGELOG.md`, `manifest.json` (file hashes and exact dependency revisions).', '- `icons/`: the class and mastery icon SVG files referenced by `ASSET_REQUIREMENTS.md` (visual only; they do not affect combat).', '');
  L.push('## Required final report', '');
  L.push('1. What you implemented (ids).', '2. Deviations from the package and why.', '3. Mechanics that are missing or unsupported in the game.', '4. Tests run and their results.', '5. Features that were not tested.', '6. Open questions for the owner.', '');
  return L.join('\n');
}

// ---------------------------------------------------------------------------------------------

export function assetRequirementsMd(m: DesignModel): string {
  const L: string[] = [`# Asset requirements: ${m.cls.name}`, '', `Requirements are copied from the design. "${UNSPECIFIED}" means the design does not state a requirement yet; do not invent one.`, ''];
  L.push('## Abilities', '', '| Ability | Id | Marker | Animation | Visual FX | Audio FX | Icon glyph |', '|---|---|---|---|---|---|---|');
  for (const a of m.abilities.values()) {
    const e = a.entity;
    const f = (s: string) => cell(s.trim() || UNSPECIFIED);
    L.push(`| ${cell(e.name)} | \`${e.id}\` | ${APPROVAL_LABEL[a.approval]} | ${f(e.animationRequirements)} | ${f(e.vfxRequirements)} | ${f(e.sfxRequirements)} | ${e.icon.glyph} |`);
  }
  L.push('', '## Passives', '', 'Passives have no animation, visual FX or audio fields in the design. Requirements: unspecified.', '', '| Passive | Id | Icon glyph |', '|---|---|---|');
  for (const p of m.passives.values()) L.push(`| ${cell(p.entity.name)} | \`${p.entity.id}\` | ${p.entity.icon.glyph} |`);
  L.push('', '## Weapons', '', 'Weapon sets have no model or animation fields in the design. Requirements: unspecified.', '');
  for (const w of m.weapons.values()) L.push(`- ${w.entity.name} (\`${w.entity.id}\`): ${w.entity.weaponCategory || UNSPECIFIED}, ${w.entity.hands}`);
  L.push('', '## Class and mastery icons', '', 'Visual identity of the class and its three mastery paths. Source assets are bundled with this package under `icons/` (24x24 outline SVG, `currentColor` stroke 1.65, round caps; the rounded tile is drawn by the UI, not baked into the glyph). "provisional" icons are concepts, not final art.', '');
  L.push('| Entity | Scope | Icon id | Selection | Status | Source asset | Package file |', '|---|---|---|---|---|---|---|');
  for (const r of exportIconRows(m.cls)) {
    L.push(`| ${cell(r.owner)} | ${r.scope} | ${r.iconId ? `\`${r.iconId}\`` : '-'} | ${ICON_SOURCE_LABEL[r.source]} | ${r.def?.designStatus ?? 'unknown'} | ${r.def ? `\`${r.def.assetPath}\`` : '-'} | ${r.def ? `\`${iconPackagePath(r.def)}\`` : '-'} |`);
  }
  L.push('', 'Icon glyphs are design-tool placeholders (lucide icon names), not final art.', '');
  return L.join('\n');
}

const QUANTITY_KEYS = ['cooldown', 'castTime', 'channelDuration', 'charges', 'chargeRecovery', 'range', 'minRange', 'areaRadius', 'coneAngle', 'maxTargets', 'resourceCost', 'resourceGeneration'] as const;

function effectFacts(e: Effect): { set: string[]; unknown: string[] } {
  const def = effectDef(e.type);
  const set: string[] = [];
  const unknown: string[] = [];
  for (const [k, v] of Object.entries(e.params)) {
    const label = def?.params.find((p) => p.key === k)?.label ?? k;
    if (typeof v === 'object') (isSet(v as Quantity) ? set : (v as Quantity).status === 'unknown' ? unknown : []).push(`${label} = ${fmtQ(v as Quantity)}`);
  }
  return { set, unknown };
}

export function acceptanceTestsMd(m: DesignModel): string {
  const { cls } = m;
  const L: string[] = [`# Acceptance tests: ${cls.name}`, '', 'Every test is derived from the exported values. Tests on unknown values are marked NOT TESTABLE: do not implement or assert them until the owner decides the value.', ''];
  L.push('## Structure', '');
  L.push(`- [ ] AT-STR-01 The class has exactly ${BASE_ABILITY_SLOTS} base ability slots (${m.baseSlots.filter((s) => s.item).length} defined in this package).`);
  L.push('- [ ] AT-STR-02 The class has exactly 3 mastery paths; each has nodes at ranks 2 (passive or modifier), 4 (active), 6 (passive), 8 (passive), 10 (capstone active).');
  L.push('- [ ] AT-STR-03 Across the three paths there are 6 mastery active abilities and 9 mastery passives.');
  L.push(`- [ ] AT-STR-04 A player has ${MASTERY_POINTS} mastery points in total and at most ${MASTERY_MAX_RANK} in one path; nodes unlock automatically at their rank.`);
  L.push(`- [ ] AT-STR-05 A player build selects ${SELECTED_BASE_ABILITIES} base abilities, equips ${EQUIPPED_MASTERY_ACTIVES} mastery actives and ${EQUIPPED_WEAPON_SETS} weapon sets.`);
  m.paths.forEach((p, pi) => L.push(`- [ ] AT-STR-0${6 + pi} Path ${pi + 1} "${p.name}": ${p.nodes.map((n) => `rank ${n.rank} = ${(n.ability ?? n.passive)?.entity.name ?? 'EMPTY (NOT TESTABLE)'}`).join('; ')}.`));
  L.push('');
  const abilityBlock = (info: ItemInfo<import('../types').Ability>, n: number) => {
    const a = info.entity;
    L.push(`### AT-ABL-${String(n).padStart(2, '0')} ${a.name} (\`${a.id}\`) [${APPROVAL_LABEL[info.approval]}]`, '');
    for (const k of QUANTITY_KEYS) {
      const v = a[k];
      if (isSet(v)) L.push(`- [ ] ${k} equals ${fmtQ(v)}`);
      else if (v.status === 'unknown' && info.unknowns.includes(k)) L.push(`- [ ] ${k}: NOT TESTABLE (value unknown)`);
    }
    L.push(`- [ ] activation is ${a.activation}; target type is ${a.targetType}`);
    if (a.activationConditions.trim()) L.push(`- [ ] activation conditions hold: ${a.activationConditions.trim().replace(/\n/g, ' ')}`);
    a.effects.forEach((e, i) => {
      const f = effectFacts(e);
      L.push(`- [ ] effect ${i + 1} (${e.type}) on ${e.target}: ${f.set.join('; ') || 'no numeric values'}`);
      for (const u of f.unknown) L.push(`  - NOT TESTABLE: ${u}`);
    });
    L.push('');
  };
  L.push('## Abilities', '');
  [...m.abilities.values()].forEach((a, i) => abilityBlock(a, i + 1));
  L.push('## Passives', '');
  [...m.passives.values()].forEach((p, i) => {
    L.push(`### AT-PSV-${String(i + 1).padStart(2, '0')} ${p.entity.name} (\`${p.entity.id}\`) [${APPROVAL_LABEL[p.approval]}]`, '');
    p.entity.rules.forEach((r, ri) => {
      L.push(`- [ ] rule ${ri + 1}: triggers on ${r.trigger.type}; probability ${fmtQ(r.restrictions.probability)}; internal cooldown ${fmtQ(r.restrictions.internalCooldown)}; duration ${fmtQ(r.restrictions.duration)}`);
      for (const e of r.effects) {
        const f = effectFacts(e);
        L.push(`- [ ] effect ${e.type}: ${f.set.join('; ') || 'no numeric values'}`);
        for (const u of f.unknown) L.push(`  - NOT TESTABLE: ${u}`);
      }
      for (const md of r.modifiers) L.push(`- [ ] modifier ${md.property} ${md.operation} ${md.operation === 'text' ? md.text || UNSPECIFIED : fmtQ(md.value)} applies to ${md.scope === 'specific' ? md.targetAbilityIds.map(m.nameOf).join(', ') : md.scope}`);
    });
    if (p.unknowns.length) L.push(`- NOT TESTABLE: unknown ${p.unknowns.join(', ')}`);
    L.push('');
  });
  L.push('## Weapons', '');
  [...m.weapons.values()].forEach((w, i) => {
    const e = w.entity;
    L.push(`### AT-WPN-${String(i + 1).padStart(2, '0')} ${e.name} (\`${e.id}\`) [${APPROVAL_LABEL[w.approval]}]`, '');
    L.push(`- [ ] compatible with ${cls.name}: ${e.compatibleClassIds.includes(cls.id) ? 'yes' : 'no'}`);
    for (const [k, v] of [['base damage', e.baseDamage], ['attack interval', e.attackInterval], ['attack range', e.attackRange]] as const) L.push(`- [ ] ${k}: ${isSet(v) ? `equals ${fmtQ(v)}` : 'NOT TESTABLE (value unknown)'}`);
    L.push(`- [ ] weapon abilities: ${e.abilityIds.map((id) => (id ? m.nameOf(id) : 'EMPTY (NOT TESTABLE)')).join(', ')}`, '');
  });
  L.push('## Regression', '', '- [ ] AT-REG-01 Existing classes, abilities and combat systems unrelated to this package behave exactly as before.', '- [ ] AT-REG-02 No value in the game for this class deviates from the package; every deviation is documented.', '');
  return L.join('\n');
}

export function changelogMd(m: DesignModel): string {
  const { input, cls } = m;
  const L: string[] = [`# Changelog: ${cls.name}`, ''];
  L.push(`## v${input.version} - ${input.exportedAt}`, '', `- Exported from ${input.source.snapshotId ? `snapshot "${input.source.label}"` : 'the current working design'} (class revision ${cls.revision}, content hash ${input.source.contentHash}).`);
  if (input.source.note.trim()) L.push(`- Snapshot note: ${input.source.note.trim().replace(/\n/g, ' ')}`);
  const notes = [cls, ...input.content.abilities, ...input.content.passives, ...input.content.weapons].filter((e) => e.changeNote.trim());
  for (const e of notes) L.push(`- ${e.kind} "${e.name}" (rev ${e.revision}): ${e.changeNote.trim().replace(/\n/g, ' ')}`);
  L.push('', '## Version history (stored snapshots of this class, newest first)', '');
  if (!input.history.length) L.push('No stored snapshots exist for this class.');
  for (const h of [...input.history].reverse()) L.push(`- ${h.at} "${h.label}"${h.status ? ` [${h.status}]` : ''}${h.contentHash ? ` ${h.contentHash.slice(0, 12)}` : ''}${h.note.trim() ? `: ${h.note.trim().replace(/\n/g, ' ')}` : ''}`);
  L.push('');
  return L.join('\n');
}

export function readmeMd(m: DesignModel, folder: string, files: string[]): string {
  const { cls, input } = m;
  const L = [`# ${cls.name} - implementation package v${input.version}`, '', `Folder: \`${folder}/\`. Exported ${input.exportedAt} by Mini RvR Design Studio from ${input.source.snapshotId ? `snapshot "${input.source.label}"` : 'the current working design'}.`, ''];
  if (cls.sample) L.push(SAMPLE_BANNER, '');
  L.push('Start with `IMPLEMENTATION_PROMPT.md` (give it to your coding agent), then `CLASS_DESIGN.md`. JSON files are versioned, schema-validated envelopes; `manifest.json` lists the sha-256 of every file and the exact revision of every dependency.', '', '## Files', '');
  for (const f of files) L.push(`- \`${f}\``);
  L.push('- `manifest.json`', '', '## Status summary', '');
  const items = listItems(m);
  for (const k of ['approved', 'provisional', 'unresolved'] as const) L.push(`- ${APPROVAL_LABEL[k]}: ${items.filter((x) => x.approval === k).length} item(s)`);
  L.push(`- Combat rules provisional: ${m.rulesProvisional ? 'yes' : 'no'}`, '', 'Unknown values are never zero. Research data is not included; only research source ids appear as references.', '');
  return L.join('\n');
}
