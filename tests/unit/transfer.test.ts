import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync, strToU8 } from 'fflate';
import { freshDb } from './helpers';
import { saveEntity } from '@/db/repo';
import { newAbility, newBuild, newClass, newPassive, newPassiveRule, newWeapon } from '@/domain/factories';
import { newEffect } from '@/domain/effects';
import { q, unknownQ } from '@/domain/quantity';
import { createSnapshot, type WorkspaceData } from '@/domain/snapshot';
import { stableStringify } from '@/domain/validation';
import type { StudioDB } from '@/db/db';
import type { Ability, Passive } from '@/domain/types';
import {
  PACKAGE_FILES,
  PROMPT_INSTRUCTIONS,
  balanceReportCsv,
  abilitiesCsv,
  buildBalanceUpdate,
  buildBalanceUpdatePackage,
  buildEnvelope,
  buildModel,
  buildPackage,
  classBundleJson,
  classDesignMarkdown,
  csvCell,
  implementationPrompt,
  jsonSchemaFiles,
  liveInput,
  parseCsv,
  parseEnvelope,
  snapshotInput,
  toCsv,
} from '@/domain/export';
import { classPdf } from '@/domain/export/pdf';
import { IMPORT_LIMITS, TransferImportError, applyImport, buildImportPreview, choiceProblems, parseImportFile } from '@/db/transferImport';

const AT = '2026-01-02T03:04:05.000Z';

async function data(db: StudioDB): Promise<WorkspaceData> {
  return { classes: await db.classes.toArray(), abilities: await db.abilities.toArray(), passives: await db.passives.toArray(), weapons: await db.weapons.toArray(), builds: await db.builds.toArray(), rules: (await db.rules.get('global'))!, scenarios: await db.scenarios.toArray(), targets: await db.targets.toArray() };
}

function dmg(name: string, cooldown: number | null, amount: number, status: Ability['status'] = 'draft'): Ability {
  const e = newEffect('direct_damage');
  e.params.amount = q(amount, 'hp');
  e.params.hits = q(1, 'count');
  return newAbility({ name, status, cooldown: cooldown === null ? unknownQ('s') : q(cooldown, 's'), range: q(5, 'studs'), castTime: q(0, 's'), maxTargets: q(1, 'targets'), resourceCost: q(10, 'resource'), effects: [e], animationRequirements: 'Overhead swing', counterplay: 'Dodge the wind-up' });
}

async function seed(db: StudioDB) {
  const bash = await saveEntity(dmg('Shield Bash', 10, 120, 'approved'), { db });
  const taunt = await saveEntity(dmg('Taunt, loud "now"', null, 0), { db });
  const slam = await saveEntity(dmg('Slam', 20, 300), { db });
  const rule = newPassiveRule();
  rule.effects = [(() => { const e = newEffect('direct_damage'); e.params.amount = q(5, 'hp'); e.params.hits = q(1, 'count'); return e; })()];
  const psv = await saveEntity(newPassive({ name: 'Bulwark', status: 'approved', rules: [rule] }), { db });
  const cls = newClass('Tank', { name: 'Test Tank', status: 'draft', description: 'A wall.' });
  cls.baseAbilityIds[0] = bash.id;
  cls.baseAbilityIds[1] = taunt.id;
  cls.masteryPaths[0]!.nodes[0]!.refId = psv.id;
  cls.masteryPaths[0]!.nodes[1]!.refId = slam.id;
  await saveEntity(cls, { db });
  const wpn = await saveEntity(newWeapon({ name: 'Sword', abilityIds: [bash.id, null, null, null], compatibleClassIds: [cls.id], baseDamage: q(40, 'hp') }), { db });
  await saveEntity(newBuild(cls.id, { name: 'B1', weaponSetIds: [wpn.id, null] }), { db });
  return { bash, taunt, slam, psv, cls, wpn };
}

async function snapshotOf(db: StudioDB, clsId: string, name: string, note = '') {
  const cls = (await db.classes.get(clsId))!;
  const s = await createSnapshot(cls, await data(db), { name, note });
  await db.snapshots.add(s);
  return s;
}

describe('JSON export', () => {
  it('is schema-valid, versioned and round-trips', async () => {
    const db = await freshDb();
    const { cls } = await seed(db);
    const snap = await snapshotOf(db, cls.id, 'v1');
    const input = snapshotInput(snap, { exportedAt: AT });
    const json = JSON.parse(classBundleJson(input));
    expect(json.format).toBe('mini-rvr-design-studio-export');
    expect(json.formatVersion).toBe(1);
    expect(json.source).toEqual({ classId: cls.id, snapshotId: snap.id, contentHash: snap.contentHash });
    const parsed = parseEnvelope(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(stableStringify(parsed.envelope.data)).toBe(stableStringify(snap.content));
    expect(Object.keys(jsonSchemaFiles())).toContain('class_bundle.schema.json');
    expect(parseEnvelope({ ...json, kind: 'masteries' }).ok).toBe(false);
  });
  it('refuses to output schema-invalid data', () => {
    expect(() => buildEnvelope('abilities', { abilities: [{ id: 'x' }] }, { classId: null, snapshotId: null, contentHash: 'a'.repeat(64) }, AT)).toThrow(/not valid/);
  });
});

describe('implementation package', () => {
  it('contains the 14 fixed files plus the class/mastery icon SVGs with correct manifest hashes and is deterministic', async () => {
    const db = await freshDb();
    const { cls } = await seed(db);
    const snap = await snapshotOf(db, cls.id, 'v1', 'First cut');
    const input = snapshotInput(snap, { exportedAt: AT, version: '1.0' });
    const pkg = await buildPackage(input);
    expect(pkg.folder).toBe('Test_Tank-v1.0');
    const files = unzipSync(pkg.zip);
    const iconPaths = Object.keys(pkg.files).filter((f) => f.startsWith('icons/')).sort();
    expect(iconPaths).toContain('icons/classes/soldier.svg'); // Tank archetype: suggested default
    expect(iconPaths.length).toBeGreaterThanOrEqual(2);
    expect(Object.keys(files).sort()).toEqual([...PACKAGE_FILES, ...iconPaths].map((f) => `${pkg.folder}/${f}`).sort());
    const manifest = JSON.parse(new TextDecoder().decode(files[`${pkg.folder}/manifest.json`]));
    expect(manifest.files).toHaveLength(13 + iconPaths.length);
    for (const f of manifest.files) {
      const bytes = files[`${pkg.folder}/${f.path}`]!;
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
      expect(hash).toBe(f.sha256);
      expect(bytes.length).toBe(f.size);
    }
    expect(manifest.source).toMatchObject({ snapshotId: snap.id, contentHash: snap.contentHash });
    expect(manifest.dependencies.abilities.map((a: { id: string; revision: number }) => a.id).sort()).toEqual(snap.content.abilities.map((a) => a.id).sort());
    expect(manifest.dependencies.class.revision).toBe(snap.content.class.revision);
    expect(pkg.files['CHANGELOG.md']).toContain('First cut');
    const again = await buildPackage(input);
    expect(Buffer.from(again.zip).equals(Buffer.from(pkg.zip))).toBe(true);
    // Research records are never included, only ids.
    expect(Object.keys(files).some((n) => /research/i.test(n))).toBe(false);
  });
});

describe('exported values', () => {
  it('match the snapshot and the live design exactly; unknown stays unknown', async () => {
    const db = await freshDb();
    const { cls, bash, taunt } = await seed(db);
    const snap = await snapshotOf(db, cls.id, 'v1');
    const live = await liveInput((await db.classes.get(cls.id))!, await data(db), { exportedAt: AT, version: '1.0' });
    const fromSnap = snapshotInput(snap, { exportedAt: AT, version: '1.0' });
    expect(live.source.contentHash).toBe(snap.contentHash);
    const a = await buildPackage(live);
    const b = await buildPackage(fromSnap);
    for (const f of ['abilities.json', 'passives.json', 'weapons.json', 'class.json', 'combat_rules.json', 'balance_report.csv', 'ACCEPTANCE_TESTS.md']) expect(f.endsWith('.json') ? JSON.parse(a.files[f]!).data : a.files[f]).toEqual(f.endsWith('.json') ? JSON.parse(b.files[f]!).data : b.files[f]);
    const abilities = JSON.parse(b.files['abilities.json']!).data.abilities as Ability[];
    expect(abilities.find((x) => x.id === bash.id)!.cooldown).toEqual({ value: 10, unit: 's', status: 'set' });
    expect(abilities.find((x) => x.id === bash.id)!.effects[0]!.params.amount).toEqual({ value: 120, unit: 'hp', status: 'set' });
    expect(abilities.find((x) => x.id === taunt.id)!.cooldown).toEqual({ value: null, unit: 's', status: 'unknown' });
    const md = classDesignMarkdown(buildModel(fromSnap));
    expect(md).toContain('cooldown 10 s');
    expect(md).toContain('cooldown unknown');
    expect(md).not.toMatch(/cooldown 0 s/);
    expect(md).toContain('Overhead swing');
    expect(md).toContain('Visual FX requirements: unspecified');
    expect(md).toContain('Base slot 3: EMPTY [UNRESOLVED]');
    const csv = parseCsv(abilitiesCsv(snap.content.abilities));
    const head = csv[0]!;
    const row = csv.find((r) => r[0] === taunt.id)!;
    expect(row[head.indexOf('cooldown')]).toBe('');
    expect(row[head.indexOf('cooldown_state')]).toBe('unknown');
    expect(row[1]).toBe('Taunt, loud "now"');
    const brow = parseCsv(balanceReportCsv(fromSnap));
    const bh = brow[0]!;
    expect(bh).toEqual(expect.arrayContaining(['unit', 'kind', 'status']));
    expect(brow.length).toBeGreaterThan(5);
    expect(brow.slice(1).every((r) => r[bh.indexOf('value')] === '' || Number.isFinite(Number(r[bh.indexOf('value')])))).toBe(true);
  });
  it('csv escaping and formula protection', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell(-5)).toBe('-5');
    expect(parseCsv(toCsv(['x', 'y'], [['line\nbreak', 'q"']]))).toEqual([['x', 'y'], ['line\nbreak', 'q"']]);
  });
  it('produces a PDF', async () => {
    const db = await freshDb();
    const { cls } = await seed(db);
    const live = await liveInput((await db.classes.get(cls.id))!, await data(db), { exportedAt: AT });
    const pdf = classPdf(buildModel(live));
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
  });
});

describe('implementation prompt', () => {
  it('has the ten instructions and approved / provisional / unresolved sections', async () => {
    const db = await freshDb();
    const { cls, bash, slam, taunt } = await seed(db);
    const live = await liveInput((await db.classes.get(cls.id))!, await data(db), { exportedAt: AT });
    const p = implementationPrompt(buildModel(live));
    expect(PROMPT_INSTRUCTIONS).toHaveLength(10);
    PROMPT_INSTRUCTIONS.forEach((t, i) => expect(p).toContain(`${i + 1}. ${t}`));
    const sec = (title: string) => {
      const i = p.indexOf(`## ${title}`);
      expect(i).toBeGreaterThan(-1);
      return p.slice(i, p.indexOf('\n## ', i + 5) === -1 ? undefined : p.indexOf('\n## ', i + 5));
    };
    expect(sec('Approved scope')).toContain(bash.id);
    expect(sec('Provisional items')).toContain(slam.id);
    expect(sec('Unresolved items')).toContain(taunt.id);
    expect(sec('Approved scope')).not.toContain(taunt.id);
  });
});

describe('targeted balance update', () => {
  it('lists the exact changed property with before and after values', async () => {
    const db = await freshDb();
    const { cls, slam } = await seed(db);
    const s1 = await snapshotOf(db, cls.id, 'v1');
    const cur = (await db.abilities.get(slam.id))!;
    await saveEntity({ ...cur, cooldown: q(14, 's'), changeNote: 'Slam felt too frequent' }, { db });
    const s2 = await snapshotOf(db, cls.id, 'v2', 'Tuning pass: Slam cooldown');
    const u = await buildBalanceUpdate(snapshotInput(s1, { exportedAt: AT }), snapshotInput(s2, { exportedAt: AT }));
    const ch = u.data.changes.filter((c) => c.entityId === slam.id);
    expect(ch).toHaveLength(1);
    expect(ch[0]).toMatchObject({ property: 'cooldown', beforeDisplay: '20 s', afterDisplay: '14 s', unit: 's' });
    expect(ch[0]!.before).toEqual({ value: 20, unit: 's', status: 'set' });
    expect(u.data.affected.abilityIds).toEqual([slam.id]);
    expect(u.data.affected.classReferences.join('\n')).toContain('Path 1'.replace('Path 1', 'Mastery path 1'));
    expect(u.data.rationale.join(' ')).toContain('Tuning pass');
    expect(u.data.rationale.join(' ')).toContain('Slam felt too frequent');
    expect(u.data.regressionTests.join('\n')).toContain('cooldown is 14 s (was 20 s)');
    expect(u.data.updatedDefinitions.abilities.map((a) => a.id)).toEqual([slam.id]);
    expect(u.prompt).toContain('20 s');
    expect(u.markdown).toContain('## Changed properties');
    const pkg = await buildBalanceUpdatePackage(snapshotInput(s1, { exportedAt: AT }), snapshotInput(s2, { exportedAt: AT }));
    expect(Object.keys(unzipSync(pkg.zip)).map((n) => n.split('/')[1]).sort()).toEqual(['BALANCE_UPDATE.md', 'REGRESSION_TESTS.md', 'UPDATE_PROMPT.md', 'balance_update.json', 'manifest.json']);
  });
  it('reports no differences for identical versions', async () => {
    const db = await freshDb();
    const { cls } = await seed(db);
    const s1 = await snapshotOf(db, cls.id, 'v1');
    const u = await buildBalanceUpdate(snapshotInput(s1, { exportedAt: AT }), snapshotInput(s1, { exportedAt: AT }));
    expect(u.data.changes).toHaveLength(0);
  });
});

describe('import', () => {
  async function bundleBytes(db: StudioDB, clsId: string) {
    const live = await liveInput((await db.classes.get(clsId))!, await data(db), { exportedAt: AT });
    return new TextEncoder().encode(classBundleJson(live));
  }

  it('classifies new / unchanged / changed / conflict / missing / invalid records', async () => {
    const src = await freshDb();
    const { cls, slam: slam0, bash } = await seed(src);
    const slam = await saveEntity({ ...slam0, designNotes: 'tuned' }, { db: src });
    const bytes = await bundleBytes(src, cls.id);
    // Target workspace: contains Slam unchanged-older, Shield Bash approved but different.
    const db = await freshDb();
    await db.abilities.put({ ...(await src.abilities.get(slam.id))!, cooldown: q(25, 's'), revision: 1 });
    await db.abilities.put({ ...(await src.abilities.get(bash.id))!, cooldown: q(99, 's'), status: 'approved' });
    // Corrupt one record in the file.
    const json = JSON.parse(new TextDecoder().decode(bytes));
    json.data.abilities.push({ id: 'abl_bad', name: 'Broken' });
    const parsed = await parseImportFile(new TextEncoder().encode(JSON.stringify(json)), 'bundle.json');
    expect(parsed.kind).toBe('class_bundle');
    const pv = await buildImportPreview(parsed, db);
    const st = (id: string) => pv.plans.find((p) => p.id === id)!;
    expect(st(cls.id).state).toBe('new');
    expect(st(slam.id).state).toBe('changed');
    expect(st(slam.id).choice).toBe('update');
    expect(st(slam.id).diff.some((d) => d.path === 'cooldown')).toBe(true);
    expect(st(bash.id).state).toBe('conflict');
    expect(st(bash.id).lockedLocal).toBe(true);
    expect(st(bash.id).allowed).not.toContain('update');
    expect(pv.invalid.map((i) => i.id)).toContain('abl_bad');
    // Missing dependency: only the class (without abilities) into an empty workspace.
    const empty = await freshDb();
    const clsOnly = JSON.parse(new TextDecoder().decode(bytes));
    clsOnly.kind = 'class';
    clsOnly.data = { class: clsOnly.data.class, builds: [] };
    const p2 = await buildImportPreview(await parseImportFile(new TextEncoder().encode(JSON.stringify(clsOnly)), 'class.json'), empty);
    const c = p2.plans.find((p) => p.id === cls.id)!;
    expect(c.missingDeps).toContain(bash.id);
    expect(c.choice).toBe('skip');
    c.choice = 'create';
    expect(choiceProblems(p2).join(' ')).toContain('missing dependencies');
  });

  it('applies new records in one undoable step and records history', async () => {
    const src = await freshDb();
    const { cls } = await seed(src);
    const bytes = await bundleBytes(src, cls.id);
    const db = await freshDb();
    const pv = await buildImportPreview(await parseImportFile(bytes, 'b.json'), db);
    const res = await applyImport(pv, db);
    expect(res.created).toBeGreaterThan(5);
    expect(await db.classes.get(cls.id)).toBeTruthy();
    expect(await db.abilities.count()).toBe(3);
    const rec = (await db.records.toArray()).find((r) => r.direction === 'import')!;
    expect(rec.counts.created).toBe(res.created);
    const { undo } = await import('@/db/repo');
    await undo(db);
    expect(await db.classes.count()).toBe(0);
    expect(await db.abilities.count()).toBe(0);
  });

  it('variant choice creates new ids and remaps internal references', async () => {
    const src = await freshDb();
    const { cls, bash, psv, wpn } = await seed(src);
    const bytes = await bundleBytes(src, cls.id);
    const db = await freshDb();
    await applyImport(await buildImportPreview(await parseImportFile(bytes, 'b.json'), db), db);
    // Import again: everything is unchanged; choose variants for class, abilities, passives, weapon, builds.
    const pv = await buildImportPreview(await parseImportFile(bytes, 'b.json'), db);
    for (const p of pv.plans) if (['classes', 'abilities', 'passives', 'weapons', 'builds'].includes(p.table)) p.choice = 'variant';
    const before = await db.abilities.count();
    const res = await applyImport(pv, db);
    expect(res.variants).toBe(7);
    expect(await db.abilities.count()).toBe(before * 2);
    const newClassId = res.idMap[cls.id]!;
    const vc = (await db.classes.get(newClassId))!;
    expect(vc.id).not.toBe(cls.id);
    expect(vc.variantOf).toBe(cls.id);
    expect(vc.status).toBe('draft');
    expect(vc.baseAbilityIds[0]).toBe(res.idMap[bash.id]);
    expect(vc.baseAbilityIds[0]).not.toBe(bash.id);
    expect(vc.masteryPaths[0]!.nodes[0]!.refId).toBe(res.idMap[psv.id]);
    expect(vc.masteryPaths[0]!.id).not.toBe(cls.masteryPaths[0]!.id);
    const vw = (await db.weapons.get(res.idMap[wpn.id]!))!;
    expect(vw.compatibleClassIds).toEqual([newClassId]);
    expect(vw.abilityIds[0]).toBe(res.idMap[bash.id]);
    const vb = (await db.builds.toArray()).find((b) => b.classId === newClassId)!;
    expect(vb.weaponSetIds[0]).toBe(vw.id);
    const va = (await db.abilities.get(res.idMap[bash.id]!))!;
    expect(va.variantOf).toBe(bash.id);
    expect(va.effects[0]!.id).not.toBe((await db.abilities.get(bash.id))!.effects[0]!.id);
    expect((await db.abilities.get(bash.id))!.name).toBe('Shield Bash');
  });

  it('a failed import leaves the database unchanged', async () => {
    const src = await freshDb();
    const { cls, bash } = await seed(src);
    const bytes = await bundleBytes(src, cls.id);
    const db = await freshDb();
    // Local approved Shield Bash with different content: 'update' on it must fail at write time.
    await db.abilities.put({ ...(await src.abilities.get(bash.id))!, cooldown: q(99, 's'), status: 'approved' });
    const pv = await buildImportPreview(await parseImportFile(bytes, 'b.json'), db);
    const target = pv.plans.find((p) => p.id === bash.id)!;
    target.allowed.push('update'); // bypass the UI guard: the repo transaction must still protect the record
    target.choice = 'update';
    const snapshotBefore = { a: await db.abilities.toArray(), c: await db.classes.count(), p: await db.passives.count(), w: await db.weapons.count(), r: await db.records.count() };
    await expect(applyImport(pv, db)).rejects.toThrow(/locked/);
    expect(await db.abilities.toArray()).toEqual(snapshotBefore.a);
    expect(await db.classes.count()).toBe(snapshotBefore.c);
    expect(await db.passives.count()).toBe(snapshotBefore.p);
    expect(await db.weapons.count()).toBe(snapshotBefore.w);
    expect(await db.records.count()).toBe(snapshotBefore.r);
  });

  it('update keeps the newer imported revision and refuses to overwrite edits made after the preview', async () => {
    const src = await freshDb();
    const { cls, slam: slam0 } = await seed(src);
    const slam = await saveEntity({ ...slam0, designNotes: 'tuned' }, { db: src });
    await saveEntity({ ...slam, designNotes: 'tuned again' }, { db: src });
    const bytes = await bundleBytes(src, cls.id);
    const incomingRev = (await src.abilities.get(slam.id))!.revision;
    const db = await freshDb();
    await db.abilities.put({ ...slam0, revision: 1 });
    // Stale preview: the local record is edited after the preview was built.
    const pv = await buildImportPreview(await parseImportFile(bytes, 'b.json'), db);
    expect(pv.plans.find((p) => p.id === slam.id)!.choice).toBe('update');
    await saveEntity({ ...(await db.abilities.get(slam.id))!, designNotes: 'local edit' }, { db });
    await expect(applyImport(pv, db)).rejects.toThrow(/after the preview/);
    expect((await db.abilities.get(slam.id))!.designNotes).toBe('local edit');
    // Fresh preview applies and keeps the exact imported revision.
    const pv2 = await buildImportPreview(await parseImportFile(bytes, 'b.json'), db);
    pv2.plans.find((p) => p.id === slam.id)!.choice = 'update';
    await applyImport(pv2, db);
    expect((await db.abilities.get(slam.id))!.revision).toBe(incomingRev);
  });

  it('variants of balance targets get a distinct label and no design-entity fields', async () => {
    const src = await freshDb();
    const { cls } = await seed(src);
    const bytes = await bundleBytes(src, cls.id);
    const db = await freshDb();
    await applyImport(await buildImportPreview(await parseImportFile(bytes, 'b.json'), db), db);
    const pv = await buildImportPreview(await parseImportFile(bytes, 'b.json'), db);
    const t = pv.plans.find((p) => p.table === 'targets')!;
    expect(t).toBeTruthy();
    t.choice = 'variant';
    const res = await applyImport(pv, db);
    const v = (await db.targets.get(res.idMap[t.id]!))! as unknown as Record<string, unknown>;
    expect(String(v.label)).toMatch(/imported variant/);
    expect(v.name).toBeUndefined();
    expect(v.revision).toBeUndefined();
  });

  it('imports a class package zip and verifies the manifest', async () => {
    const src = await freshDb();
    const { cls } = await seed(src);
    const pkg = await buildPackage(await liveInput((await src.classes.get(cls.id))!, await data(src), { exportedAt: AT, version: '1.0' }));
    const parsed = await parseImportFile(pkg.zip, pkg.fileName);
    expect(parsed.kind).toBe('class_package');
    const db = await freshDb();
    const pv = await buildImportPreview(parsed, db);
    expect(pv.plans.find((p) => p.id === cls.id)!.state).toBe('new');
    const res = await applyImport(pv, db);
    expect(res.created).toBeGreaterThan(5);
    // Tamper with a file: rejected.
    const files = unzipSync(pkg.zip);
    files[`${pkg.folder}/abilities.json`] = strToU8(pkg.files['abilities.json']!.replace('Slam', 'Slim'));
    await expect(parseImportFile(zipSync(files), 't.zip')).rejects.toThrow(/checksum/);
  });
});

describe('malicious files', () => {
  const j = strToU8('{}');
  it('rejects path traversal, executables, nested archives and oversize content', async () => {
    await expect(parseImportFile(zipSync({ '../evil.json': j }), 'a.zip')).rejects.toThrow(/Unsafe path/);
    await expect(parseImportFile(zipSync({ 'ok/../../evil.json': j }), 'a.zip')).rejects.toThrow(/Unsafe path/);
    await expect(parseImportFile(zipSync({ '/abs.json': j }), 'a.zip')).rejects.toThrow(/Unsafe path/);
    await expect(parseImportFile(zipSync({ 'pkg/manifest.json': j, 'pkg/tool.exe': strToU8('MZ') }), 'a.zip')).rejects.toThrow(/executable/);
    await expect(parseImportFile(zipSync({ 'pkg/run.sh': strToU8('echo') }), 'a.zip')).rejects.toThrow(/executable/);
    await expect(parseImportFile(zipSync({ 'pkg/data.json': new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 1, 2]) }), 'a.zip')).rejects.toThrow(/executable/);
    const small = { ...IMPORT_LIMITS, maxEntryBytes: 1000 };
    await expect(parseImportFile(zipSync({ 'pkg/big.json': new Uint8Array(5000) }), 'a.zip', small)).rejects.toThrow(/per-file limit/);
    await expect(parseImportFile(zipSync({ 'a.json': j, 'b.json': j, 'c.json': j }), 'a.zip', { ...IMPORT_LIMITS, maxZipEntries: 2 })).rejects.toThrow(/too many/);
    await expect(parseImportFile(new Uint8Array(3000), 'x.json', { ...IMPORT_LIMITS, maxFileBytes: 2000 })).rejects.toThrow(/limit/);
  });
  it('rejects non-JSON, executables and unknown formats', async () => {
    await expect(parseImportFile(new TextEncoder().encode('not json'), 'x.json')).rejects.toBeInstanceOf(TransferImportError);
    await expect(parseImportFile(new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]), 'x.exe')).rejects.toThrow(/executable/);
    await expect(parseImportFile(new TextEncoder().encode('{"hello":1}'), 'x.json')).rejects.toThrow(/format/);
    await expect(parseImportFile(new Uint8Array(0), 'x.json')).rejects.toThrow(/empty/);
  });
});

describe('research detection', () => {
  it('routes research archives (which ship scripts) to the research importer but still rejects unsafe paths', async () => {
    const files = { 'r/data/master_research_library.json': strToU8('{"meta":{},"entries":[]}'), 'r/scripts/run.sh': strToU8('echo') };
    expect((await parseImportFile(zipSync(files), 'r.zip')).kind).toBe('research');
    await expect(parseImportFile(zipSync({ ...files, '../x.json': strToU8('{}') }), 'r.zip')).rejects.toThrow(/Unsafe path/);
  });
});

describe('types used by tests', () => {
  it('keeps Passive type referenced', () => {
    const p: Passive | null = null;
    expect(p).toBeNull();
  });
});

describe('approved scope', () => {
  it('treats every known definition in a locked approved snapshot as approved', async () => {
    const db = await freshDb();
    const { cls, slam, taunt } = await seed(db);
    const approved = await createSnapshot({ ...(await db.classes.get(cls.id))!, status: 'approved' }, await data(db), { name: 'v1 approved', status: 'approved' });
    expect(approved.locked).toBe(true);
    const m = buildModel(snapshotInput(approved, { exportedAt: AT }));
    expect(m.abilities.get(slam.id)!.approval).toBe('approved'); // draft live status, frozen in approved snapshot
    expect(m.abilities.get(taunt.id)!.approval).toBe('unresolved'); // unknown cooldown stays unresolved
    const draft = buildModel(snapshotInput(await snapshotOf(db, cls.id, 'draft'), { exportedAt: AT }));
    expect(draft.abilities.get(slam.id)!.approval).toBe('provisional');
  });
  it('warns when exporting the live design of an approved class', async () => {
    const db = await freshDb();
    const { cls } = await seed(db);
    const live = { ...(await db.classes.get(cls.id))!, status: 'approved' as const };
    const m = buildModel(await liveInput(live, await data(db), { exportedAt: AT }));
    expect(m.unresolved.some((u) => u.includes('export the approved snapshot'))).toBe(true);
  });
});
