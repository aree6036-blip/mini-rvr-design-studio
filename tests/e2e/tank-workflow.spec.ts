/**
 * DS-M9: the Experimental Tank (sample) is built end to end through the UI, exactly as the owner
 * would work: research -> adapt -> abilities -> passives -> class slots -> mastery -> weapons ->
 * build -> Balance Lab -> experiment -> compare -> snapshot -> package export -> backup -> wipe
 * browser storage -> restore -> reopen.
 *
 * Deliberate shortcut (stated here and in docs/DEMO_WORKFLOW.md): the first abilities, passives,
 * the adapted record and the first weapon abilities are made by hand; the remaining empty class
 * slots are then filled with the in-app "Fill empty slots with sample content" action, because
 * hand-typing 25 more provisional definitions would only repeat the designer steps.
 *
 * Set MRVR_SHOTS=<dir> to save screenshots of every major workspace.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { hasZip, open, setInput, uploadResearch } from './helpers';

test.skip(!hasZip, 'research archive not available');
test.beforeAll(async ({ request }) => uploadResearch(request));

const CLASS = 'Experimental Tank (sample)';
let shotNo = 0;
async function shot(page: Page, name: string) {
  if (!process.env.MRVR_SHOTS) return;
  shotNo++;
  await page.screenshot({ path: `${process.env.MRVR_SHOTS}/tank-${String(shotNo).padStart(2, '0')}-${name}.png` });
}

async function drag(page: Page, src: Locator, dst: Locator) {
  await src.scrollIntoViewIfNeeded();
  await dst.scrollIntoViewIfNeeded();
  const a = (await src.boundingBox())!;
  const b = (await dst.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 4, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 16 });
  await page.mouse.up();
  await page.waitForTimeout(150); // dnd-kit swallows the click that immediately follows a drag
}

const slot = (page: Page, key: string) => page.locator(`[data-slot="${key}"]`).first();
const lib = (page: Page, name: string) => page.getByRole('listbox', { name: /library|Research records/ }).getByRole('option', { name, exact: true }).first();
const row = (page: Page, name: string | RegExp) => page.getByRole('option', { name, exact: typeof name === 'string' });
const filledSlots = (page: Page, prefix: 'base' | 'node') =>
  page.locator(`[data-slot^="${prefix}:"]`).evaluateAll((els) => new Set(els.filter((e) => !/Empty/.test(e.textContent ?? '')).map((e) => (e as HTMLElement).dataset.slot)).size);

async function newAbility(page: Page, name: string, cooldown: string, effect: string, field: string, value: string) {
  await page.goto('/#/abilities');
  await page.getByRole('button', { name: 'New ability' }).first().click();
  await expect(page).toHaveURL(/#\/abilities\/abl_/);
  await expect(page.getByRole('textbox', { name: 'ability name' })).toHaveValue('New ability');
  await setInput(page, 'ability name', name, 'textbox');
  await expect(page.locator('.editor-tab.active')).toContainText(name);
  await page.getByLabel('Ability category').selectOption('class');
  await page.getByLabel('Primary archetype').selectOption('Tank');
  await setInput(page, 'Cooldown', cooldown);
  await setInput(page, 'Range', '4');
  await setInput(page, 'Resource cost', '15');
  await page.getByLabel('Add effect…').selectOption(effect);
  await setInput(page, field, value);
  await expect(page.locator('.effect-card')).toHaveCount(1);
  await page.waitForTimeout(700);
}

async function placeFromLibrary(page: Page, key: string, tab: RegExp, name: string) {
  await slot(page, key).click();
  await page.getByRole('tab', { name: tab }).click();
  await lib(page, name).dblclick();
  await expect(slot(page, key)).toContainText(name);
}

test('Experimental Tank (sample): the full 16-step workflow through the UI', async ({ page, browser }) => {
  test.setTimeout(Number(process.env.MRVR_TEST_TIMEOUT ?? 540000));
  const errors: string[] = [];
  await open(page, '#/research', errors);

  // 1. Research browsing ------------------------------------------------------------------------
  const count = page.getByTestId('result-count');
  await expect(count).toContainText('3,280 of 3,280', { timeout: 60000 });
  await page.locator('.filters').getByLabel('active', { exact: true }).first().check();
  await page.getByRole('textbox', { name: 'Search research' }).fill('guard');
  await expect(page.locator('.rrow[data-rid]').first()).toBeVisible();
  const hits = await page.locator('.rrow[data-rid]').count();
  expect(hits).toBeGreaterThan(0);
  await page.locator('.rrow[data-rid]').first().click();
  const insp = page.getByLabel('Research inspector');
  await expect(insp.getByRole('heading').first()).toBeVisible();
  const sourceName = (await insp.getByRole('heading').first().innerText()).trim();
  await expect(insp).toContainText('Cooldown');
  await shot(page, 'research');

  // 2. Source adaptation: the record becomes a Mini RvR ability that keeps its research reference.
  await insp.getByRole('button', { name: 'Adapt as ability' }).click();
  await expect(page).toHaveURL(/#\/abilities\/abl_/);
  await expect(page.getByRole('textbox', { name: 'ability name' })).toHaveValue(sourceName);
  await expect(page.getByRole('region', { name: /Source research/ })).toContainText(sourceName);
  await expect(page.getByRole('spinbutton', { name: 'Cooldown', exact: true })).toHaveValue(''); // source numbers are never copied
  await setInput(page, 'ability name', 'Bastion Guard', 'textbox');
  await expect(page.locator('.editor-tab.active')).toContainText('Bastion Guard');
  await page.getByLabel('Ability category').selectOption('class');
  await page.getByLabel('Primary archetype').selectOption('Tank');
  await setInput(page, 'Cooldown', '20');
  await page.getByLabel('Add effect…').selectOption('damage_mitigation');
  await setInput(page, 'Magnitude', '20');
  await setInput(page, 'Duration', '4');
  await expect(page.getByRole('region', { name: /Source research/ })).toContainText(sourceName); // reference survives the rename
  await page.waitForTimeout(700);
  await shot(page, 'adapted-ability');

  // 3. Original active abilities ------------------------------------------------------------------
  await newAbility(page, 'Bulwark Strike', '6', 'direct_damage', 'Amount', '90');
  await expect(page.getByLabel('Balance metrics')).toContainText('90 HP');
  await shot(page, 'ability-designer');
  await newAbility(page, 'Ironhide Brace', '25', 'damage_mitigation', 'Magnitude', '30');

  // 4. Original passives ----------------------------------------------------------------------------
  await page.goto('/#/passives');
  await page.getByRole('button', { name: 'New passive' }).first().click();
  await expect(page).toHaveURL(/#\/passives\/psv_/);
  await setInput(page, 'passive name', 'Layered Plating', 'textbox');
  await page.getByLabel('Passive category').selectOption('permanent_attribute');
  await page.locator('.flow-step.effects').getByLabel('Add effect…').selectOption('damage_mitigation');
  await setInput(page, 'Magnitude', '5');
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'New passive' }).first().click();
  await expect(page.getByRole('textbox', { name: 'passive name' })).toHaveValue('New passive');
  await setInput(page, 'passive name', 'Braced Stance', 'textbox');
  await page.getByLabel('Passive category').selectOption('ability_modifier');
  await page.getByRole('button', { name: 'Add ability modifier' }).click();
  await page.locator('.flow-step.modifiers').getByLabel('Add ability…').selectOption({ label: 'Bulwark Strike' });
  await page.getByLabel('Modifier 1 property').selectOption('cooldown');
  await setInput(page, 'Modifier 1 value', '-10');
  await expect(page.getByRole('region', { name: /Modified abilities/ })).toContainText('Bulwark Strike');
  await page.waitForTimeout(700);
  await shot(page, 'passive-designer');

  // 5. Ten base class abilities ------------------------------------------------------------------------
  await page.goto('/#/classes');
  await page.getByRole('button', { name: 'Tank', exact: true }).click();
  await expect(page).toHaveURL(/#\/classes\/cls_/);
  await setInput(page, 'Class name', CLASS, 'textbox');
  await page.getByRole('tab', { name: /^Abilities/ }).click();
  await placeFromLibrary(page, 'base:0', /^Abilities/, 'Bulwark Strike');
  await placeFromLibrary(page, 'base:1', /^Abilities/, 'Ironhide Brace');
  await page.getByRole('tab', { name: /^Abilities/ }).click();
  await drag(page, lib(page, 'Bastion Guard'), slot(page, 'base:2'));
  await expect(slot(page, 'base:2')).toContainText('Bastion Guard');

  // 6. Mastery: two hand-made passives first (rank 2 and rank 6 of path 1) ...
  await placeFromLibrary(page, 'node:0:0', /^Passives/, 'Layered Plating');
  await placeFromLibrary(page, 'node:0:2', /^Passives/, 'Braced Stance');
  // ... then flag the class as sample content and use the bulk fixture loader for everything still empty.
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Mark as sample' }).click();
  await expect(page.locator('.toast').last()).toContainText('Marked as sample');
  await page.getByRole('button', { name: 'Fill empty slots with sample content' }).click();
  await expect(page.locator('.toast').last()).toContainText('Filled empty slots with sample content: 13 class abilities, 7 passives');
  await expect.poll(() => filledSlots(page, 'base')).toBe(10);
  await expect.poll(() => filledSlots(page, 'node')).toBe(15);
  await expect(slot(page, 'base:0')).toContainText('Bulwark Strike'); // hand-made content is never replaced
  await expect(slot(page, 'base:3')).toContainText('Anchor Chain');
  await expect(slot(page, 'node:0:0')).toContainText('Layered Plating');
  await expect(slot(page, 'node:2:4')).toContainText('Bastion Aura');
  await expect(page.getByLabel('Class structure').getByLabel('Validation warnings')).not.toContainText('Empty');
  await shot(page, 'class-builder');
  await page.getByRole('tab', { name: 'Mastery builder' }).click();
  await expect(page).toHaveURL(/\/mastery$/);
  await shot(page, 'mastery');
  await page.getByRole('tab', { name: 'Class structure' }).click();
  const classUrl = page.url();

  // 7. Compatible weapon sets ----------------------------------------------------------------------------
  const weapon = async (name: string, hands: string, dmg: string, interval: string, abilityName: string) => {
    await page.goto('/#/weapons');
    await page.getByRole('button', { name: 'New weapon set' }).first().click();
    await expect(page).toHaveURL(/#\/weapons\/wpn_/);
    await setInput(page, 'Weapon set name', name, 'textbox');
    await page.getByLabel('Weapon hands').selectOption(hands);
    await setInput(page, 'Base damage', dmg);
    await setInput(page, 'Attack interval', interval);
    await setInput(page, 'Attack range', '4');
    await slot(page, 'w:0').click();
    await page.getByRole('button', { name: 'Choose ability for slot 1' }).click();
    await page.getByLabel('Search picker').fill(abilityName);
    await page.getByRole('button', { name: new RegExp(`Create "${abilityName}"`) }).click();
    await expect(slot(page, 'w:0')).toContainText(abilityName);
    await page.getByRole('group', { name: 'Compatible classes' }).getByLabel(CLASS, { exact: true }).check();
    await page.waitForTimeout(700);
  };
  await weapon('Warden Shield and Hammer', 'main_and_off_hand', '70', '2.2', 'Warden Hammer Blow');
  await weapon('Warden Maul', 'two_hand', '110', '3', 'Warden Maul Sweep');
  await shot(page, 'weapon-set');
  await page.getByRole('tab', { name: 'Compatibility matrix' }).click();
  await expect(page.getByLabel(`Warden Maul compatible with ${CLASS}`)).toBeChecked();
  await expect(page.getByLabel(`Warden Shield and Hammer compatible with ${CLASS}`)).toBeChecked();
  await shot(page, 'weapon-matrix');
  // The sample class owns both weapon sets: refresh the marks, then fill the empty weapon slots.
  await page.goto(`/${classUrl.slice(classUrl.indexOf('#'))}`);
  await page.getByRole('button', { name: 'Refresh sample marks' }).click();
  await expect(page.locator('.toast').last()).toContainText('Sample flags refreshed');
  await page.getByRole('button', { name: 'Fill empty slots with sample content' }).click();
  await expect(page.locator('.toast').last()).toContainText('6 weapon abilities');

  // 8. Player build: 4 of 10 base abilities, mastery 8/4/0 (two actives need 8/4/0, not 8/2/2), two weapon sets
  await page.goto('/#/builds');
  await page.getByLabel('Class for new build').selectOption({ label: CLASS });
  await page.getByRole('button', { name: 'New build' }).click();
  await expect(page).toHaveURL(/#\/builds\/bld_/);
  await setInput(page, 'Build name', 'Tank sample build', 'textbox');
  for (const n of ['Bulwark Strike', 'Ironhide Brace', 'Bastion Guard', 'Shockwave Stomp']) await page.getByRole('button', { name: new RegExp(`Class ability \\d+: ${n}`) }).click();
  await expect(page.getByRole('button', { name: /Class ability \d+: Second Wind/ })).toBeDisabled(); // 4 of 10
  for (let i = 0; i < 8; i++) await page.getByRole('button', { name: 'Add point to path 1' }).click();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Add point to path 2' }).click();
  await expect(page.getByLabel('Path 1 rank', { exact: true })).toHaveText('8/10');
  await expect(page.getByLabel('Path 2 rank', { exact: true })).toHaveText('4/10');
  await expect(page.getByRole('button', { name: 'Add point to path 3' })).toBeDisabled(); // 12-point cap
  const equip = page.getByRole('group', { name: 'Mastery paths' }).getByLabel('equip');
  await expect(equip).toHaveCount(2);
  await equip.nth(0).check();
  await equip.nth(1).check();
  await expect(page.getByLabel('Hotbar 9')).not.toContainText('empty');
  await expect(page.getByLabel('Hotbar 0')).not.toContainText('empty');
  await page.getByLabel('Weapon set 1').selectOption({ label: 'Warden Shield and Hammer' });
  await page.getByLabel('Weapon set 2').selectOption({ label: 'Warden Maul' });
  await expect(page.getByLabel('Hotbar 1')).toContainText('Warden Hammer Blow');
  await expect(page.getByLabel('Hotbar 5')).toContainText('Bulwark Strike');
  await page.getByRole('button', { name: 'Swap weapons' }).click();
  await expect(page.getByLabel('Hotbar 1')).toContainText('Warden Maul Sweep');
  await page.getByRole('button', { name: 'Swap weapons' }).click();
  await expect(page.getByLabel('Hotbar 1')).toContainText('Warden Hammer Blow');
  await page.getByLabel('Build scenario').selectOption({ label: 'Small-group combat' });
  await expect(page.getByLabel('Build issues')).toHaveCount(0); // a complete, legal build has no issues
  await expect(page.getByLabel('Saved builds')).toContainText('sample');
  await page.waitForTimeout(700);
  await shot(page, 'build');

  // 9. Balance evaluation of the build -------------------------------------------------------------------
  await page.getByRole('link', { name: 'Open in Balance Lab' }).click();
  await expect(page).toHaveURL(/#\/balance\?build=bld_/);
  await expect(page.getByLabel('Subject build')).not.toHaveValue('');
  const table = page.getByRole('table', { name: 'Ability metrics' });
  await expect(table).toContainText('Bulwark Strike');
  await expect(table).toContainText('90');
  await expect(table).not.toContainText(/DPS|NaN|Infinity/);
  await shot(page, 'balance-abilities');
  await page.getByRole('tab', { name: 'Passives' }).click();
  await expect(page.getByLabel('Balance results')).toContainText('Layered Plating');
  await page.getByRole('tab', { name: 'Survivability & weapons' }).click();
  await expect(page.getByRole('table', { name: 'Survivability metrics' })).toContainText('Effective health');
  await shot(page, 'balance-survivability');
  await page.getByRole('tab', { name: 'Dimensions' }).click();
  await expect(page.getByText('No overall score: dimensions are not comparable to each other.')).toBeVisible();
  await shot(page, 'balance-dimensions');

  // 10. Experimental variant ---------------------------------------------------------------------------------
  await page.goto('/#/versions');
  await row(page, `Class ${CLASS}`).click();
  await page.getByRole('button', { name: 'Create experiment' }).click();
  await page.getByRole('textbox', { name: 'Hypothesis' }).fill('A bigger health pool lets the Tank survive without the weapon swap.');
  await page.getByRole('button', { name: 'Create experiment', exact: true }).last().click();
  await expect(page).toHaveURL(/tab=experiments/);
  await expect(page.getByLabel('Experiment name')).toHaveValue(`Experiment on ${CLASS}`);
  await page.getByRole('button', { name: 'Open working class' }).click();
  await expect(page).toHaveURL(/#\/classes\/cls_/);
  await expect(page.getByRole('textbox', { name: 'Class name' })).toHaveValue(`Experiment on ${CLASS}`);
  await setInput(page, 'Override Max health', '14000');
  await expect(page.getByRole('spinbutton', { name: 'Override Max health' })).toHaveValue('14000');
  await page.waitForTimeout(800);
  await shot(page, 'experiment-working-class');

  // 11. Compare versions: experiment vs original, then the Compare workspace
  await page.goBack();
  await expect(page.getByLabel('Experiment name')).toBeVisible();
  await page.getByRole('button', { name: 'Compare with original' }).click();
  await expect(page.getByText(/Original vs working class/)).toBeVisible();
  await expect(page.getByText(/maxHealth|Max health/i).first()).toBeVisible();
  await expect(page.getByText('14000', { exact: false }).first()).toBeVisible();
  await shot(page, 'version-compare');
  await page.getByRole('button', { name: 'Open in Compare' }).click();
  await expect(page).toHaveURL(/#\/compare/);
  const cmp = page.getByRole('table', { name: 'Comparison' });
  await expect(cmp).toBeVisible();
  await expect(cmp).toContainText(CLASS);
  await shot(page, 'compare-workspace');

  // 12. Named snapshot ---------------------------------------------------------------------------------------------
  await page.goto('/#/versions?tab=versions');
  await row(page, `Class ${CLASS}`).click();
  await page.getByRole('button', { name: 'New snapshot' }).click();
  await page.getByRole('textbox', { name: 'Snapshot name' }).fill('Tank sample v1');
  await page.getByRole('textbox', { name: 'Change note' }).fill('Complete experimental Tank before export');
  await page.getByRole('button', { name: 'Create snapshot', exact: true }).last().click();
  await expect(page).toHaveURL(/snapshot=snp_/);
  const snapId = /snapshot=(snp_[a-z0-9]+)/.exec(page.url())![1]!;
  await expect(page.getByLabel('Snapshot name').first()).toHaveValue('Tank sample v1');
  await page.getByRole('button', { name: 'Verify integrity' }).click();
  await expect(page.getByText(/Integrity verified/)).toBeVisible();
  await expect(row(page, /^Snapshot Tank sample v1/)).toContainText('sample');
  await shot(page, 'snapshot');
  // The class itself must still be a draft/experimental design: the fixture is never approved.
  await page.goto('/#/classes');
  const classRow = page.getByRole('table', { name: 'Classes' }).locator('tr', { hasText: CLASS }).first();
  await expect(classRow).toContainText('sample');
  await expect(classRow).not.toContainText('Approved');
  await expect(classRow).toContainText('10/10');
  await expect(classRow).toContainText('15/15');

  // 13. Implementation package ----------------------------------------------------------------------------------------
  await page.goto('/#/transfer?tab=export');
  await page.getByLabel('Class to export').selectOption({ label: CLASS });
  await page.getByLabel('Export source').selectOption(snapId);
  await page.getByLabel('Export format').selectOption({ label: 'Implementation package (ZIP)' });
  await page.getByLabel('Package version').fill('0.1');
  await page.getByRole('checkbox', { name: /Download through the browser/ }).check();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export', exact: true }).click()]);
  await shot(page, 'export');
  const files = unzipSync(new Uint8Array(readFileSync((await dl.path())!)));
  const names = Object.keys(files);
  // 14 package files + the class and mastery icon SVGs (ICON-05: 1 class + 3 paths, deduplicated)
  const iconFiles = names.filter((n) => /\/icons\/.+\.svg$/.test(n));
  expect(iconFiles.length).toBeGreaterThanOrEqual(1);
  expect(iconFiles.length).toBeLessThanOrEqual(4);
  expect(names).toHaveLength(14 + iconFiles.length);
  const folder = names[0]!.split('/')[0]!;
  expect(dl.suggestedFilename()).toBe(`${folder}.zip`);
  const text = (f: string) => strFromU8(files[`${folder}/${f}`]!);
  for (const f of ['README.md', 'IMPLEMENTATION_PROMPT.md', 'CLASS_DESIGN.md', 'class.json', 'abilities.json', 'passives.json', 'masteries.json', 'weapons.json', 'combat_rules.json', 'balance_report.csv', 'ASSET_REQUIREMENTS.md', 'ACCEPTANCE_TESTS.md', 'CHANGELOG.md', 'manifest.json']) expect(files[`${folder}/${f}`], f).toBeTruthy();
  const manifest = JSON.parse(text('manifest.json'));
  expect(manifest.format).toBe('mini-rvr-design-studio-package');
  expect(manifest.className).toBe(CLASS);
  expect(manifest.sample).toBe(true);
  expect(manifest.source.snapshotId).toBe(snapId);
  expect(manifest.files).toHaveLength(13 + iconFiles.length);
  for (const f of manifest.files as { path: string; sha256: string; size: number }[]) {
    const bytes = files[`${folder}/${f.path}`]!;
    expect(bytes.length, f.path).toBe(f.size);
    expect(createHash('sha256').update(bytes).digest('hex'), f.path).toBe(f.sha256);
  }
  expect(manifest.dependencies.class.status).not.toBe('approved');
  expect(manifest.dependencies.abilities.length).toBe(24); // 10 base + 6 mastery actives + 8 weapon abilities (hand-made ones occupy slots)
  expect(manifest.dependencies.passives).toHaveLength(9);
  expect(manifest.dependencies.weapons).toHaveLength(2);
  const abilities = JSON.parse(text('abilities.json')).data.abilities as { name: string; sample: boolean; sourceResearchIds: string[] }[];
  const abilityNames = abilities.map((a) => a.name);
  for (const n of ['Bulwark Strike', 'Ironhide Brace', 'Bastion Guard', 'Anchor Chain', 'Shockwave Stomp', 'Second Wind', 'Rampart Slam', 'Immovable Stand', 'Titan Quake', 'Bastion Aura']) expect(abilityNames).toContain(n);
  expect(abilities.every((a) => a.sample)).toBe(true);
  expect(abilities.find((a) => a.name === 'Bastion Guard')!.sourceResearchIds.length).toBe(1); // adapted record keeps its reference
  const cls = JSON.parse(text('class.json')).data.class;
  expect(cls.sample).toBe(true);
  expect(cls.baseAbilityIds.filter(Boolean)).toHaveLength(10);
  expect(cls.masteryPaths.flatMap((p: { nodes: { refId: string | null }[] }) => p.nodes).filter((n: { refId: string | null }) => n.refId)).toHaveLength(15);
  expect(JSON.parse(text('passives.json')).data.passives.every((p: { sample: boolean }) => p.sample)).toBe(true);
  expect(JSON.parse(text('weapons.json')).data.weapons.every((w: { sample: boolean }) => w.sample)).toBe(true);
  for (const f of ['README.md', 'IMPLEMENTATION_PROMPT.md', 'CLASS_DESIGN.md']) expect(text(f)).toContain('SAMPLE / EXPERIMENTAL FIXTURE');
  expect(text('CLASS_DESIGN.md')).toContain('Bulwark Strike');
  expect(text('balance_report.csv')).not.toMatch(/NaN|Infinity/);
  expect(text('IMPLEMENTATION_PROMPT.md')).toContain('Provisional');

  // 14. Backup the project ------------------------------------------------------------------------------------------------
  await page.goto('/#/backup');
  await page.getByRole('button', { name: 'Create backup now' }).click();
  await expect(page.locator('.toast').last()).toContainText(/Backup written|No changes/);
  const backupLabel = await page.locator('button[aria-label^="Preview "]').first().getAttribute('aria-label');
  const backupName = backupLabel!.replace(/^Preview /, '');
  await page.locator(`button[aria-label="Validate ${backupName}"]`).click();
  await expect(page.locator('.toast').last()).toContainText('valid');
  await shot(page, 'backup');
  // Also an exported project file (same data) so the file-restore path is exercised too.
  const [projectFile] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export entire project/ }).click()]);
  const projectJson = readFileSync((await projectFile.path())!, 'utf8');
  expect(projectJson).toContain(CLASS);

  // 15. Wipe browser storage (a brand-new browser context has an empty IndexedDB) and restore ----------------------------------
  const baseURL = `http://127.0.0.1:${process.env.MRVR_E2E_PORT ?? 47830}`;
  await page.close();
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1920, height: 1080 } });
  const fresh = await ctx.newPage();
  const errors2: string[] = [];
  await open(fresh, '#/classes', errors2);
  await expect(fresh.getByRole('heading', { name: 'Classes' })).toBeVisible();
  await expect(fresh.getByText(CLASS)).toHaveCount(0); // the wipe really lost the workspace
  await fresh.goto('/#/backup');
  await fresh.locator(`button[aria-label="Preview ${backupName}"]`).click();
  const preview = fresh.getByRole('dialog', { name: /Backup preview/ });
  await expect(preview.getByText('Valid', { exact: true })).toBeVisible();
  await preview.getByRole('button', { name: 'Restore this backup' }).click();
  await fresh.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(fresh.locator('.toast').last()).toContainText('Workspace restored');
  await shot(fresh, 'restore');

  // 16. Reopen the application: new page in the same context (IndexedDB persisted), no recovery prompt needed -----------------------
  await fresh.close();
  const reopened = await ctx.newPage();
  reopened.on('pageerror', (e) => errors2.push(e.message));
  await reopened.goto('/');
  await expect(reopened.locator('nav.sidebar')).toBeVisible({ timeout: 60000 });
  await expect(reopened.getByRole('button', { name: 'Start with an empty workspace' })).toHaveCount(0);
  await reopened.goto('/#/classes');
  const rrow = reopened.getByRole('table', { name: 'Classes' }).locator('tr', { hasText: CLASS }).first();
  await expect(rrow).toContainText('sample');
  await expect(rrow).toContainText('10/10');
  await expect(rrow).toContainText('15/15');
  await rrow.getByRole('link', { name: CLASS }).click();
  await expect.poll(() => filledSlots(reopened, 'base')).toBe(10);
  await expect.poll(() => filledSlots(reopened, 'node')).toBe(15);
  await expect(slot(reopened, 'base:0')).toContainText('Bulwark Strike');
  await expect(slot(reopened, 'node:2:4')).toContainText('Bastion Aura');
  await reopened.goto('/#/builds');
  await expect(reopened.getByLabel('Saved builds')).toContainText('Tank sample build');
  await reopened.getByLabel('Saved builds').getByText('Tank sample build').first().click();
  await expect(reopened.getByLabel('Path 1 rank', { exact: true })).toHaveText('8/10');
  await expect(reopened.getByLabel('Hotbar 1')).toContainText('Warden Hammer Blow');
  await reopened.goto('/#/versions?tab=versions');
  await reopened.getByRole('option', { name: `Class ${CLASS}`, exact: true }).click();
  await expect(row(reopened, /^Snapshot Tank sample v1/)).toBeVisible();
  await reopened.getByRole('tab', { name: 'Experiments' }).click();
  await expect(row(reopened, /^Experiment Experiment on/)).toBeVisible();
  await reopened.goto('/#/weapons');
  await reopened.getByRole('tab', { name: 'Designer' }).click(); // the matrix tab was the last view used
  await expect(reopened.getByLabel('Weapon set library')).toContainText('Warden Maul');
  await reopened.reload();
  await expect(reopened.getByLabel('Weapon set library')).toContainText('Warden Shield and Hammer');
  await shot(reopened, 'reopened');

  // The sample is removable: Settings -> Remove sample content deletes everything flagged sample (and nothing else).
  await reopened.goto('/#/settings');
  await expect(reopened.getByLabel('Sample content counts')).toContainText('2 class');
  await reopened.getByRole('button', { name: 'Remove sample content' }).click();
  await reopened.getByRole('dialog').getByRole('button', { name: 'Remove sample content' }).click();
  await expect(reopened.locator('.toast').last()).toContainText('Removed sample content');
  await expect(reopened.getByLabel('Sample content counts')).toContainText('none');
  await reopened.goto('/#/classes');
  await expect(reopened.getByText(CLASS)).toHaveCount(0);
  expect(errors2).toEqual([]);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('sample fixture: load from Settings, labelled everywhere, removal blocked by owner use, then removable', async ({ page }) => {
  test.setTimeout(240000);
  const errors: string[] = [];
  await open(page, '#/settings', errors);
  const counts = page.getByLabel('Sample content counts');
  await expect(counts).toContainText('none');
  await expect(page.getByRole('button', { name: 'Remove sample content' })).toBeDisabled();
  await page.getByRole('button', { name: 'Load sample Tank fixture' }).click();
  await expect(page.locator('.toast').last()).toContainText('Nothing is approved');
  await expect(counts).toContainText('1 class, 24 abilities, 9 passives, 2 weapon sets, 1 builds');
  await page.getByRole('button', { name: 'Load sample Tank fixture' }).click();
  await expect(page.locator('.toast').last()).toContainText('already loaded');
  await shot(page, 'settings-sample');

  // Visibly labelled in lists.
  await page.goto('/#/classes');
  const r = page.getByRole('table', { name: 'Classes' }).locator('tr', { hasText: 'Experimental Tank (sample)' });
  await expect(r).toContainText('sample');
  await expect(r).toContainText('10/10');
  await expect(r).toContainText('15/15');
  await expect(r).not.toContainText('Approved');
  await page.goto('/#/abilities');
  await expect(page.getByLabel('abilities library').locator('.vrow').first()).toContainText('sample');
  await page.goto('/#/passives');
  await expect(page.getByLabel('passives library').locator('.vrow').first()).toContainText('sample');
  await page.goto('/#/weapons');
  await expect(page.getByLabel('Weapon set library')).toContainText('sample');
  await page.goto('/#/builds');
  await expect(page.getByLabel('Saved builds')).toContainText('sample');

  // An owner class that uses a sample ability blocks removal; nothing is deleted.
  await page.goto('/#/classes');
  await page.getByRole('button', { name: 'Healer', exact: true }).click();
  await setInput(page, 'Class name', 'Owner Healer', 'textbox');
  await slot(page, 'base:0').click();
  await page.getByRole('tab', { name: /^Abilities/ }).click();
  await lib(page, 'Bulwark Strike').dblclick();
  await expect(slot(page, 'base:0')).toContainText('Bulwark Strike');
  await page.waitForTimeout(700);
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Remove sample content' }).click();
  const blocked = page.getByRole('dialog', { name: 'Sample content is in use' });
  await expect(blocked.getByLabel('Sample blockers')).toContainText('Owner Healer');
  await expect(blocked.getByLabel('Sample blockers')).toContainText('Bulwark Strike');
  await blocked.getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(counts).toContainText('24 abilities');

  // Owner removes the reference; removal now succeeds and leaves the owner class alone.
  await page.goto('/#/classes');
  await page.getByRole('table', { name: 'Classes' }).getByRole('link', { name: 'Owner Healer' }).click();
  await page.getByRole('button', { name: 'Clear Base slot 1' }).click();
  await expect(slot(page, 'base:0')).toContainText('Empty active');
  await page.waitForTimeout(700);
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Remove sample content' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove sample content' }).click();
  await expect(page.locator('.toast').last()).toContainText('Removed sample content');
  await expect(counts).toContainText('none');
  await page.goto('/#/classes');
  await expect(page.getByRole('table', { name: 'Classes' })).toContainText('Owner Healer');
  await expect(page.getByRole('table', { name: 'Classes' })).not.toContainText('Experimental Tank');
  // Undo brings the sample back (removal is one undoable step).
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('table', { name: 'Classes' })).toContainText('Experimental Tank (sample)');
  expect(errors).toEqual([]);
});
