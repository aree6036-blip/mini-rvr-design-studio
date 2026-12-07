/** Targeted balance update (spec 19.6): the difference between two design versions of one class. */
import { strToU8, zipSync } from 'fflate';
import type { Id, SnapshotContent } from '../types';
import { diffContent, sha256Hex, type EntityChange, type PropertyChange } from '../snapshot';
import { fmtQ, isQuantity } from '../quantity';
import { stableStringify } from '../validation';
import { buildEnvelope, envelopeJson, type Envelope, type ExportData } from './envelope';
import { PROMPT_INSTRUCTIONS } from './prompt';
import { cell } from './markdown';
import { safeName, type ExportInput } from './model';

export type BalanceChange = ExportData<'balance_update'>['changes'][number];

export interface BalanceUpdate {
  from: ExportInput;
  to: ExportInput;
  entityChanges: EntityChange[];
  data: ExportData<'balance_update'>;
  envelope: Envelope<'balance_update'>;
  markdown: string;
  prompt: string;
  regressionMd: string;
}

export interface BuiltBalanceUpdate extends BalanceUpdate {
  folder: string;
  fileName: string;
  files: Record<string, string>;
  zip: Uint8Array;
}

// ---------------------------------------------------------------------------------------------
// Path helpers
// ---------------------------------------------------------------------------------------------

function tokens(path: string): (string | number)[] {
  const out: (string | number)[] = [];
  const re = /([^.[\]]+)|\[([^\]]+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(path))) out.push(m[1] ?? `[${m[2]}]`);
  return out;
}

export function resolvePath(root: unknown, path: string): unknown {
  let cur: unknown = root;
  for (const t of tokens(path)) {
    if (cur === null || cur === undefined) return undefined;
    if (typeof t === 'string' && t.startsWith('[')) {
      const key = t.slice(1, -1);
      if (!Array.isArray(cur)) return undefined;
      const byId = cur.find((x) => x && typeof x === 'object' && (x as { id?: unknown }).id === key);
      cur = byId ?? cur[Number(key)];
    } else if (typeof cur === 'object') cur = (cur as Record<string, unknown>)[t as string];
    else return undefined;
  }
  return cur;
}

/** Merge value/unit/status differences of one Quantity into a single change at the quantity's path. */
export function collapseQuantityChanges(before: unknown, after: unknown, changes: PropertyChange[]): PropertyChange[] {
  const out: PropertyChange[] = [];
  const seen = new Set<string>();
  for (const ch of changes) {
    const m = /^(.*)\.(value|unit|status)$/.exec(ch.path);
    if (m && isQuantity(resolvePath(before, m[1]!)) && isQuantity(resolvePath(after, m[1]!))) {
      if (seen.has(m[1]!)) continue;
      seen.add(m[1]!);
      out.push({ path: m[1]!, before: resolvePath(before, m[1]!), after: resolvePath(after, m[1]!) });
    } else out.push(ch);
  }
  return out;
}

export function display(v: unknown): string {
  if (v === undefined) return 'absent';
  if (v === null) return 'none';
  if (isQuantity(v)) return fmtQ(v);
  if (typeof v === 'string') return v.trim() ? v : '(empty)';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const s = stableStringify(v);
  return s.length > 240 ? `${s.slice(0, 237)}...` : s;
}

function humanLabel(path: string, before: unknown, after: unknown): string {
  const toks = tokens(path);
  const out: string[] = [];
  let prev = '';
  for (const t of toks) {
    const s = String(t);
    if (s.startsWith('[')) {
      const key = s.slice(1, -1);
      const list = [resolvePath(before, out.join('.')), resolvePath(after, out.join('.'))].find((x) => Array.isArray(x)) as { id?: string; type?: string; name?: string }[] | undefined;
      const idx = list?.findIndex((x) => x?.id === key) ?? -1;
      const item = idx >= 0 ? list![idx] : undefined;
      const lab = prev === 'effects' ? item?.type ?? key : prev === 'rules' ? `rule ${idx + 1}` : prev === 'modifiers' ? `modifier ${idx + 1}` : prev === 'conditions' ? `condition ${idx + 1}` : prev === 'nodes' ? `node ${idx + 1}` : item?.name ?? key;
      out[out.length - 1] = `${out[out.length - 1]}[${lab}]`;
    } else out.push(s);
    prev = s;
  }
  return out.join('.') || path;
}

// ---------------------------------------------------------------------------------------------

type Kind = EntityChange['kind'];
function entityOf(c: SnapshotContent, kind: Kind, id: Id | null): unknown {
  if (id === null) return undefined;
  switch (kind) {
    case 'class':
      return c.class;
    case 'ability':
      return c.abilities.find((x) => x.id === id);
    case 'passive':
      return c.passives.find((x) => x.id === id);
    case 'weapon':
      return c.weapons.find((x) => x.id === id);
    case 'build':
      return c.builds.find((x) => x.id === id);
    case 'rules':
      return c.rules;
    case 'scenario':
      return c.scenarios.find((x) => x.id === id);
    case 'target':
      return c.balanceTargets.find((x) => x.id === id);
  }
}

function flatten(ec: EntityChange, before: SnapshotContent, after: SnapshotContent): BalanceChange[] {
  const entityId = ec.afterId ?? ec.beforeId ?? '';
  const b = entityOf(before, ec.kind, ec.beforeId);
  const a = entityOf(after, ec.kind, ec.afterId);
  const base = { entityKind: ec.kind, entityId, entityName: ec.name };
  const norm = (v: unknown) => (v === undefined ? null : (JSON.parse(JSON.stringify(v)) as unknown));
  if (ec.change !== 'changed') {
    return [{ ...base, change: ec.change, property: '(entity)', label: ec.change === 'added' ? 'entity added' : 'entity removed', before: null, after: null, beforeDisplay: ec.change === 'added' ? 'absent' : 'present', afterDisplay: ec.change === 'added' ? 'present' : 'absent', unit: null }];
  }
  const out: BalanceChange[] = [];
  if (ec.beforeId !== ec.afterId && ec.changes.length === 0) {
    out.push({ ...base, change: 'changed', property: '(id)', label: 'identity', before: ec.beforeId, after: ec.afterId, beforeDisplay: String(ec.beforeId), afterDisplay: String(ec.afterId), unit: null });
  }
  for (const ch of collapseQuantityChanges(b, a, ec.changes)) {
    const unitSrc = isQuantity(ch.after) ? ch.after : isQuantity(ch.before) ? ch.before : null;
    out.push({ ...base, change: 'changed', property: ch.path, label: humanLabel(ch.path, b, a), before: norm(ch.before), after: norm(ch.after), beforeDisplay: display(ch.before), afterDisplay: display(ch.after), unit: unitSrc ? unitSrc.unit : null });
  }
  return out;
}

const pick = <T extends { id: string }>(list: T[], ids: Set<string>): T[] => list.filter((x) => ids.has(x.id));

export async function buildBalanceUpdate(from: ExportInput, to: ExportInput): Promise<BalanceUpdate> {
  const b = from.content;
  const a = to.content;
  const entityChanges = diffContent(b, a);
  const changes = entityChanges.flatMap((ec) => flatten(ec, b, a));

  // Affected ability ids.
  const abilityIds = new Set<Id>();
  const passiveIds = new Set<Id>();
  const globalChange = entityChanges.some((e) => e.kind === 'rules' || e.kind === 'scenario' || e.kind === 'target');
  for (const ec of entityChanges) {
    if (ec.kind === 'ability') abilityIds.add(ec.afterId ?? ec.beforeId!);
    if (ec.kind === 'passive') {
      passiveIds.add(ec.afterId ?? ec.beforeId!);
      for (const p of [entityOf(b, 'passive', ec.beforeId), entityOf(a, 'passive', ec.afterId)] as ({ rules: { modifiers: { targetAbilityIds: Id[] }[]; trigger: { abilityIds: Id[] } }[] } | undefined)[])
        for (const r of p?.rules ?? []) {
          for (const m of r.modifiers) m.targetAbilityIds.forEach((x) => abilityIds.add(x));
          r.trigger.abilityIds.forEach((x) => abilityIds.add(x));
        }
    }
  }
  if (globalChange) a.abilities.forEach((x) => abilityIds.add(x.id));
  // Keep only ids that exist in either version.
  const known = new Set([...b.abilities, ...a.abilities].map((x) => x.id));
  const affectedAbilityIds = [...abilityIds].filter((id) => known.has(id)).sort();

  // Class and weapon references.
  const classRefs: string[] = [];
  const clsChange = entityChanges.find((e) => e.kind === 'class');
  if (clsChange) classRefs.push(`Class "${a.class.name}" (${a.class.id}) itself changed: ${changes.filter((c) => c.entityKind === 'class').map((c) => c.label).join(', ') || 'identity'}`);
  const nameIn = (id: Id) => [...a.abilities, ...b.abilities].find((x) => x.id === id)?.name ?? [...a.passives, ...b.passives].find((x) => x.id === id)?.name ?? id;
  for (const cls of [a.class, b.class].filter((c, i, arr) => arr.findIndex((o) => o.id === c.id) === i)) {
    const ids = new Set<string>([...affectedAbilityIds, ...passiveIds]);
    cls.baseAbilityIds.forEach((id, i) => id && ids.has(id) && classRefs.push(`Class "${cls.name}" (${cls.id}): base slot ${i + 1} = ${nameIn(id)} (${id})`));
    cls.masteryPaths.forEach((p) => p.nodes.forEach((n) => n.refId && ids.has(n.refId) && classRefs.push(`Class "${cls.name}" (${cls.id}): ${p.name} rank ${n.rank} = ${nameIn(n.refId)} (${n.refId})`)));
  }
  const weaponRefs: string[] = [];
  const weaponChangeIds = new Set(entityChanges.filter((e) => e.kind === 'weapon').map((e) => e.afterId ?? e.beforeId!));
  for (const w of [...a.weapons, ...b.weapons.filter((x) => !a.weapons.some((y) => y.id === x.id))]) {
    if (weaponChangeIds.has(w.id)) weaponRefs.push(`Weapon "${w.name}" (${w.id}) changed`);
    w.abilityIds.forEach((id, i) => id && affectedAbilityIds.includes(id) && !globalChange && weaponRefs.push(`Weapon "${w.name}" (${w.id}): slot ${i + 1} = ${nameIn(id)} (${id})`));
  }
  const uniq = (xs: string[]) => [...new Set(xs)];

  // Rationale.
  const rationale: string[] = [];
  if (to.source.note.trim()) rationale.push(`Snapshot "${to.source.label}": ${to.source.note.trim().replace(/\n/g, ' ')}`);
  for (const ec of entityChanges) {
    const e = entityOf(a, ec.kind, ec.afterId) as { changeNote?: string } | undefined;
    if (e?.changeNote?.trim()) rationale.push(`${ec.kind} "${ec.name}": ${e.changeNote.trim().replace(/\n/g, ' ')}`);
  }
  if (!rationale.length) rationale.push('No rationale is recorded in the snapshot notes or change notes. Ask the owner before implementing.');

  // Regression tests.
  const tests: string[] = [];
  for (const c of changes) {
    if (c.change === 'changed') tests.push(`Verify ${c.entityKind} "${c.entityName}" (${c.entityId}) ${c.label} is ${c.afterDisplay} (was ${c.beforeDisplay}).`);
    else tests.push(`Verify ${c.entityKind} "${c.entityName}" (${c.entityId}) is ${c.change === 'added' ? 'present' : 'no longer present'}.`);
  }
  for (const id of affectedAbilityIds) tests.push(`Re-run the acceptance tests for ability "${nameIn(id)}" (${id}).`);
  for (const id of passiveIds) tests.push(`Re-run the acceptance tests for passive "${nameIn(id)}" (${id}), including every ability it modifies.`);
  if (globalChange) tests.push('Re-check balance_report.csv estimates for every ability: a combat rule, scenario or balance target changed.');
  const untouched = a.abilities.filter((x) => !affectedAbilityIds.includes(x.id)).map((x) => x.id);
  if (untouched.length) tests.push(`Regression: ${untouched.length} other ability definition(s) are unchanged (${untouched.join(', ')}); confirm their behavior did not change.`);
  if (!changes.length) tests.push('No differences were found: no implementation change is required.');

  // Updated definitions.
  const changedIds = (k: Kind) => new Set(entityChanges.filter((e) => e.kind === k && e.change !== 'removed').map((e) => e.afterId!));
  const updatedDefinitions = {
    class: clsChange && clsChange.change !== 'removed' ? a.class : null,
    abilities: pick(a.abilities, changedIds('ability')),
    passives: pick(a.passives, changedIds('passive')),
    weapons: pick(a.weapons, changedIds('weapon')),
    rules: entityChanges.some((e) => e.kind === 'rules') ? a.rules : null,
    scenarios: pick(a.scenarios, changedIds('scenario')),
    balanceTargets: pick(a.balanceTargets, changedIds('target')),
  };

  const ref = (i: ExportInput) => ({ snapshotId: i.source.snapshotId, label: i.source.label, contentHash: i.source.contentHash, classId: i.source.classId });
  const data = { from: ref(from), to: ref(to), changes, affected: { abilityIds: affectedAbilityIds, passiveIds: [...passiveIds].sort(), classReferences: uniq(classRefs), weaponReferences: uniq(weaponRefs) }, rationale, regressionTests: uniq(tests), updatedDefinitions };
  const envelope = buildEnvelope('balance_update', data, { classId: to.source.classId, snapshotId: to.source.snapshotId, contentHash: to.source.contentHash }, to.exportedAt);

  const regressionMd = ['# Regression tests', '', ...data.regressionTests.map((t) => `- [ ] ${t}`), ''].join('\n');
  const prompt = focusedPrompt(data, a.class.name);
  const markdown = updateMarkdown(data, a.class.name, to, from, prompt);
  return { from, to, entityChanges, data: envelope.data, envelope, markdown, prompt, regressionMd };
}

function changesTable(changes: BalanceChange[]): string[] {
  if (!changes.length) return ['No differences between the two versions.', ''];
  const L = ['| Entity | Id | Property | Previous | New | Unit |', '|---|---|---|---|---|---|'];
  for (const c of changes) L.push(`| ${c.entityKind} "${cell(c.entityName)}" | \`${c.entityId}\` | ${cell(c.label)} (\`${cell(c.property)}\`) | ${cell(c.beforeDisplay)} | ${cell(c.afterDisplay)} | ${c.unit ?? ''} |`);
  L.push('');
  return L;
}

function focusedPrompt(d: ExportData<'balance_update'>, className: string): string {
  const L = [`# Focused implementation prompt: ${className} balance update`, ''];
  L.push(`You are a coding agent (Claude Code or Codex). Apply ONLY the balance changes below to the existing ${className} implementation, moving it from version "${d.from.label}" (${d.from.contentHash.slice(0, 12)}) to "${d.to.label}" (${d.to.contentHash.slice(0, 12)}). Do not re-implement the class.`, '');
  L.push('## Instructions (follow all ten)', '');
  PROMPT_INSTRUCTIONS.forEach((t, i) => L.push(`${i + 1}. ${t}`));
  L.push('', '## Additional rules for this update', '', '- If an existing value in the game does not equal the "Previous" value below, stop and report it; do not assume.', '- Values marked unknown are undecided: do not implement them.', '- `balance_update.json` holds the structured updated definitions; they are authoritative.', '', '## Changes to apply', '', ...changesTable(d.changes));
  L.push('## Affected', '', `- Abilities: ${d.affected.abilityIds.join(', ') || 'none'}`, `- Passives: ${d.affected.passiveIds.join(', ') || 'none'}`, ...d.affected.classReferences.map((x) => `- ${x}`), ...d.affected.weaponReferences.map((x) => `- ${x}`), '', '## Rationale', '', ...d.rationale.map((r) => `- ${r}`), '', '## Tests to run', '', ...d.regressionTests.map((t) => `- [ ] ${t}`), '', '## Final report', '', 'List what you changed, deviations, tests run, tests not run, and open questions.', '');
  return L.join('\n');
}

function updateMarkdown(d: ExportData<'balance_update'>, className: string, to: ExportInput, from: ExportInput, prompt: string): string {
  const L = [`# Balance update: ${className}`, '', `From **${d.from.label}** (\`${d.from.contentHash}\`${d.from.snapshotId ? `, snapshot ${d.from.snapshotId}` : ', current working design'}) to **${d.to.label}** (\`${d.to.contentHash}\`${d.to.snapshotId ? `, snapshot ${d.to.snapshotId}` : ', current working design'}). Exported ${to.exportedAt}.`, ''];
  void from;
  L.push('## Changed properties', '', ...changesTable(d.changes));
  L.push('## Affected', '', `- Ability ids: ${d.affected.abilityIds.map((x) => `\`${x}\``).join(', ') || 'none'}`, `- Passive ids: ${d.affected.passiveIds.map((x) => `\`${x}\``).join(', ') || 'none'}`, '- Class references:', ...(d.affected.classReferences.length ? d.affected.classReferences.map((x) => `  - ${x}`) : ['  - none']), '- Weapon references:', ...(d.affected.weaponReferences.length ? d.affected.weaponReferences.map((x) => `  - ${x}`) : ['  - none']), '');
  L.push('## Change rationale', '', ...d.rationale.map((r) => `- ${r}`), '', '## Regression tests', '', ...d.regressionTests.map((t) => `- [ ] ${t}`), '');
  L.push('## Updated definitions (structured)', '', 'Only definitions that changed or were added. Values are authoritative; `status: "unknown"` means undecided.', '', '```json', JSON.stringify(d.updatedDefinitions, null, 2), '```', '');
  L.push('---', '', prompt);
  return L.join('\n');
}

export async function buildBalanceUpdatePackage(from: ExportInput, to: ExportInput): Promise<BuiltBalanceUpdate> {
  const u = await buildBalanceUpdate(from, to);
  const folder = `${safeName(to.content.class.name)}-balance-update`;
  const files: Record<string, string> = {
    'BALANCE_UPDATE.md': u.markdown,
    'UPDATE_PROMPT.md': u.prompt,
    'REGRESSION_TESTS.md': u.regressionMd,
    'balance_update.json': envelopeJson(u.envelope),
  };
  const manifest = { format: 'mini-rvr-design-studio-balance-update', exportedAt: to.exportedAt, from: u.data.from, to: u.data.to, files: await Promise.all(Object.entries(files).map(async ([path, t]) => ({ path, sha256: await sha256Hex(t), size: strToU8(t).length }))) };
  files['manifest.json'] = JSON.stringify(manifest, null, 2) + '\n';
  const mtime = new Date(Math.max(Date.parse(to.exportedAt) || 0, Date.UTC(1980, 0, 1)));
  const tree: Record<string, [Uint8Array, { mtime: Date; level: 6 }]> = {};
  for (const [name, t] of Object.entries(files)) tree[`${folder}/${name}`] = [strToU8(t), { mtime, level: 6 }];
  return { ...u, folder, fileName: `${folder}.zip`, files, zip: zipSync(tree) };
}
