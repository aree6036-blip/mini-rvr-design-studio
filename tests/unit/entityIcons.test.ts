/** ICON-06: class/mastery icon registry, assets, suggestions, resolution, rendering safety and persistence round trip. */
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { freshDb } from './helpers';
import { saveClass } from '@/db/classOps';
import { applyImport, buildImportPreview, parseImportFile } from '@/db/transferImport';
import { newClass } from '@/domain/factories';
import { classBundleJson, liveInput, buildPackage, classDesignMarkdown, buildModel } from '@/domain/export';
import { assetRequirementsMd } from '@/domain/export/prompt';
import { createSnapshot } from '@/domain/snapshot';
import { ENTITY_ICONS, FALLBACK_GLYPH, classIcons, entityIconDef, masteryIcons, resolveClassIcon, resolveMasteryIcon, suggestedClassIcon, suggestedMasteryIcon, suggestedMasteryIcons } from '@/domain/entityIcons';
import { ENTITY_ICON_SVG } from '@/domain/entityIconSources.generated';
import { setClassIcon, setPathIcon, updatePath } from '@/domain/classEdit';
import { ARCHETYPES, type ClassDesign } from '@/domain/types';
import { classSchema } from '@/domain/schemas';
import { generate, generateSources, parseSvg } from '../../scripts/build-entity-icons.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const ASSETS = path.join(ROOT, 'src/assets/entity-icons');
const AT = '2026-01-02T03:04:05.000Z';

const soldier = (): ClassDesign => {
  const c = newClass('Tank', { name: 'Soldier' });
  ['Guardian', 'Vanguard', 'Commander'].forEach((n, i) => (c.masteryPaths[i]!.name = n));
  return c;
};

describe('registry and assets (ICON-01/06)', () => {
  it('has 6 class + 18 mastery icons with unique keys, valid assets and glyphs', () => {
    expect(ENTITY_ICONS).toHaveLength(24);
    expect(classIcons()).toHaveLength(6);
    expect(masteryIcons()).toHaveLength(18);
    expect(new Set(ENTITY_ICONS.map((i) => i.key)).size).toBe(24);
    for (const i of ENTITY_ICONS) {
      expect(i.key).toBe(`${i.kind}:${i.id}`);
      expect(existsSync(path.join(ROOT, i.assetPath)), i.assetPath).toBe(true);
      expect(i.glyph.length).toBeGreaterThan(0);
      expect(['established', 'provisional']).toContain(i.designStatus);
    }
    expect(ENTITY_ICONS.filter((i) => i.designStatus === 'established').map((i) => i.key).sort()).toEqual(['class:soldier', 'mastery:soldier.commander', 'mastery:soldier.guardian', 'mastery:soldier.vanguard']);
  });

  it('manifest ids and paths match the SVG files, each parsed against the allow-list', () => {
    const manifest = JSON.parse(readFileSync(path.join(ASSETS, 'manifest.json'), 'utf8')) as { icons: { id: string; kind: string; path: string }[] };
    expect(manifest.icons).toHaveLength(24);
    for (const m of manifest.icons) {
      const file = path.join(ASSETS, m.path.replace(/^icons\//, ''));
      expect(existsSync(file), m.path).toBe(true);
      expect(parseSvg(readFileSync(file, 'utf8'), m.path).length).toBeGreaterThan(0);
      expect(entityIconDef(`${m.kind}:${m.id}`)?.assetPath).toBe(`src/assets/entity-icons/${m.path.replace(/^icons\//, '')}`);
    }
    expect(Object.keys(ENTITY_ICON_SVG).filter((k) => k.endsWith('.svg'))).toHaveLength(24);
  });

  it('copied files are byte-identical to the source package (sha-256)', () => {
    const lines = readFileSync(path.join(import.meta.dirname, 'fixtures/entity-icons.sha256'), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(25);
    for (const line of lines) {
      const [hash, rel] = line.split(/\s+/) as [string, string];
      const got = createHash('sha256').update(readFileSync(path.join(ASSETS, rel.replace(/^icons\//, '')))).digest('hex');
      expect(got, rel).toBe(hash);
    }
  });

  it('the committed generated modules match a fresh in-memory regeneration', () => {
    expect(readFileSync(path.join(ROOT, 'src/domain/entityIconGlyphs.generated.ts'), 'utf8')).toBe(generate(ROOT));
    expect(readFileSync(path.join(ROOT, 'src/domain/entityIconSources.generated.ts'), 'utf8')).toBe(generateSources(ROOT));
    for (const [rel, svg] of Object.entries(ENTITY_ICON_SVG)) expect(svg, rel).toBe(readFileSync(path.join(ASSETS, rel), 'utf8'));
  });

  it('the SVG parser rejects anything outside the allow-list', () => {
    const wrap = (inner: string, attrs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"${attrs}>${inner}</svg>`;
    expect(() => parseSvg(wrap('<path d="M0 0h1"/>'), 'ok')).not.toThrow();
    expect(() => parseSvg(wrap('<script>alert(1)</script>'), 'x')).toThrow();
    expect(() => parseSvg(wrap('<path d="M0 0" onload="x()"/>'), 'x')).toThrow(/not allowed/);
    expect(() => parseSvg(wrap('<path d="M0 0" style="fill:red"/>'), 'x')).toThrow(/not allowed/);
    expect(() => parseSvg(wrap('<g><path d="M0 0"/></g>'), 'x')).toThrow();
    expect(() => parseSvg(wrap('<path d="javascript:alert(1)<"/>'), 'x')).toThrow();
    expect(() => parseSvg(wrap('<path d="M0 0"/>', ' onclick="x"'), 'x')).toThrow(/not allowed/);
    expect(() => parseSvg(wrap('<path d="M0 0"/>').replace('1.65', '3'), 'x')).toThrow(/must be/);
    expect(() => parseSvg('<!-- c -->' + wrap('<path d="M0 0"/>'), 'x')).toThrow();
    expect(() => parseSvg(wrap('<path d="M0 0"/>') + '<svg/>', 'x')).toThrow();
  });

  it('fallback glyph only uses allow-listed elements', () => {
    expect(FALLBACK_GLYPH.every((g) => ['path', 'circle', 'rect', 'line', 'polyline'].includes(g.tag))).toBe(true);
  });
});

describe('suggestions and resolution (ICON-02)', () => {
  it('suggests class icons by archetype', () => {
    const map = Object.fromEntries(ARCHETYPES.map((a) => [a, suggestedClassIcon({ archetype: a })]));
    expect(map).toEqual({ Tank: 'class:soldier', 'Melee DPS': 'class:warrior', 'Ranged DPS': 'class:ranger', 'Mage DPS': 'class:mage', Healer: 'class:cleric', Utility: 'class:bard' });
  });

  it('Soldier: class and Guardian/Vanguard/Commander resolve to the suggested icons', () => {
    const c = soldier();
    expect(resolveClassIcon(c)).toEqual({ iconId: 'class:soldier', source: 'suggested' });
    expect([0, 1, 2].map((i) => resolveMasteryIcon(c, i))).toEqual([
      { iconId: 'mastery:soldier.guardian', source: 'suggested' },
      { iconId: 'mastery:soldier.vanguard', source: 'suggested' },
      { iconId: 'mastery:soldier.commander', source: 'suggested' },
    ]);
  });

  it('matches path names case-insensitively and falls back to position without duplicates', () => {
    const c = soldier();
    c.masteryPaths[0]!.name = 'COMMANDER ';
    c.masteryPaths[1]!.name = 'Something else';
    c.masteryPaths[2]!.name = 'Another';
    expect(suggestedMasteryIcons(c)).toEqual(['mastery:soldier.commander', 'mastery:soldier.vanguard', 'mastery:soldier.guardian']);
    expect(suggestedMasteryIcon(c, 7)).toBeNull();
    const fresh = newClass('Mage DPS', { name: 'Anything' });
    expect(suggestedMasteryIcons(fresh).every((k) => k?.startsWith('mastery:mage.'))).toBe(true);
    expect(new Set(suggestedMasteryIcons(fresh)).size).toBe(3);
  });

  it('an assigned icon survives renaming the class and the path', () => {
    let c = soldier();
    c = setClassIcon(c, 'class:mage');
    c = setPathIcon(c, 0, 'mastery:mage.arcanist');
    c = { ...c, name: 'Renamed' };
    c = updatePath(c, 0, { name: 'Totally different' });
    expect(resolveClassIcon(c)).toEqual({ iconId: 'class:mage', source: 'assigned' });
    expect(resolveMasteryIcon(c, 0)).toEqual({ iconId: 'mastery:mage.arcanist', source: 'assigned' });
    expect(resolveMasteryIcon(c, 1).source).toBe('suggested');
    // reset removes the field entirely
    const r = setPathIcon(setClassIcon(c, null), 0, null);
    expect('icon' in r).toBe(false);
    expect('icon' in r.masteryPaths[0]!).toBe(false);
  });

  it('keeps an unknown assigned id and renders the fallback', () => {
    const c = setClassIcon(soldier(), 'class:dragon-knight');
    expect(resolveClassIcon(c)).toEqual({ iconId: 'class:dragon-knight', source: 'unknown_assigned' });
    expect(entityIconDef('class:dragon-knight')).toBeUndefined();
    const odd = { archetype: 'Weird' as never, masteryPaths: [] };
    expect(resolveClassIcon(odd)).toEqual({ iconId: '', source: 'fallback' });
  });
});

describe('persistence, export and import (ICON-05)', () => {
  async function data(db: Awaited<ReturnType<typeof freshDb>>) {
    return { classes: await db.classes.toArray(), abilities: await db.abilities.toArray(), passives: await db.passives.toArray(), weapons: await db.weapons.toArray(), builds: await db.builds.toArray(), rules: (await db.rules.get('global'))!, scenarios: await db.scenarios.toArray(), targets: await db.targets.toArray() };
  }

  it('saves through saveClass, round-trips assigned, unknown and absent icons through JSON export/import', async () => {
    const src = await freshDb();
    let c = soldier();
    c = setClassIcon(c, 'class:legacy-future-icon'); // unknown id must survive unchanged
    c = setPathIcon(c, 1, 'mastery:warrior.berserker');
    const saved = await saveClass(c, { db: src });
    expect(saved.icon).toEqual({ iconId: 'class:legacy-future-icon' });
    const stored = (await src.classes.get(c.id))!;
    expect(classSchema.safeParse(stored).success).toBe(true);
    expect(stored.masteryPaths.map((p) => p.icon?.iconId)).toEqual([undefined, 'mastery:warrior.berserker', undefined]);
    const json = classBundleJson(await liveInput(stored, await data(src), { exportedAt: AT, version: '1.0' }));
    const dst = await freshDb();
    await applyImport(await buildImportPreview(await parseImportFile(new TextEncoder().encode(json), 'c.json'), dst), dst);
    const back = (await dst.classes.get(c.id))!;
    expect(back.icon).toEqual({ iconId: 'class:legacy-future-icon' });
    expect(back.masteryPaths.map((p) => p.icon?.iconId)).toEqual([undefined, 'mastery:warrior.berserker', undefined]);
    expect(resolveClassIcon(back).source).toBe('unknown_assigned');
  });

  it('a legacy class without icon fields exports and imports; suggestions are not written', async () => {
    const src = await freshDb();
    const legacy = soldier();
    expect('icon' in legacy).toBe(false);
    await saveClass(legacy, { db: src });
    const stored = (await src.classes.get(legacy.id))!;
    expect('icon' in stored).toBe(false);
    const input = await liveInput(stored, await data(src), { exportedAt: AT, version: '1.0' });
    const md = classDesignMarkdown(buildModel(input));
    expect(md).toContain('Class icon: `class:soldier` (suggested default; established)');
    expect(md).toContain('Icon: `mastery:soldier.guardian` (suggested default');
    const dst = await freshDb();
    await applyImport(await buildImportPreview(await parseImportFile(new TextEncoder().encode(classBundleJson(input)), 'c.json'), dst), dst);
    expect('icon' in (await dst.classes.get(legacy.id))!).toBe(false);
  });

  it('snapshots copy the class icon fields immutably', async () => {
    const db = await freshDb();
    const c = setClassIcon(soldier(), 'class:cleric');
    await saveClass(c, { db });
    const snap = await createSnapshot((await db.classes.get(c.id))!, await data(db), { name: 's' });
    await db.snapshots.add(snap);
    await saveClass(setClassIcon((await db.classes.get(c.id))!, 'class:bard'), { db });
    expect((await db.snapshots.get(snap.id))!.content.class.icon).toEqual({ iconId: 'class:cleric' });
    expect(snap.content.class.icon).toEqual({ iconId: 'class:cleric' });
  });

  it('class package contains the icon SVGs, lists them in the manifest and ASSET_REQUIREMENTS.md', async () => {
    const db = await freshDb();
    const c = setPathIcon(setClassIcon(soldier(), 'class:mage'), 2, 'mastery:soldier.guardian');
    await saveClass(c, { db });
    const input = await liveInput((await db.classes.get(c.id))!, await data(db), { exportedAt: AT, version: '1.0' });
    const pkg = await buildPackage(input);
    const iconFiles = Object.keys(pkg.files).filter((f) => f.startsWith('icons/'));
    expect(iconFiles).toContain('icons/classes/mage.svg');
    expect(iconFiles).toContain('icons/masteries/soldier/guardian.svg');
    expect(pkg.files['icons/classes/mage.svg']).toBe(readFileSync(path.join(ASSETS, 'classes/mage.svg'), 'utf8'));
    const names = pkg.manifest.files.map((f) => f.path);
    for (const f of iconFiles) expect(names).toContain(f);
    const zip = unzipSync(pkg.zip);
    for (const f of iconFiles) expect(zip[`${pkg.folder}/${f}`]).toBeTruthy();
    const req = assetRequirementsMd(buildModel(input));
    expect(req).toContain('`class:mage`');
    expect(req).toContain('assigned');
    expect(req).toContain('provisional');
    expect(req).toContain('src/assets/entity-icons/classes/mage.svg');
    expect(req).toContain('icons/masteries/soldier/guardian.svg');
    expect(pkg.files['masteries.json']).toContain('mastery:soldier.guardian');
    // deterministic
    const again = await buildPackage(input);
    expect(Buffer.from(again.zip).equals(Buffer.from(pkg.zip))).toBe(true);
    // import still verifies the manifest with the svg files present
    const parsed = await parseImportFile(pkg.zip, pkg.fileName);
    expect(parsed.kind).toBe('class_package');
  });

  it('a package with an unknown icon id lists no asset and still builds', async () => {
    const db = await freshDb();
    const c = setClassIcon(soldier(), 'class:unknown-thing');
    await saveClass(c, { db });
    const input = await liveInput((await db.classes.get(c.id))!, await data(db), { exportedAt: AT, version: '1.0' });
    const pkg = await buildPackage(input);
    expect(pkg.files['ASSET_REQUIREMENTS.md']).toContain('`class:unknown-thing`');
    expect(Object.keys(pkg.files)).not.toContain('icons/classes/unknown-thing.svg');
  });
});
