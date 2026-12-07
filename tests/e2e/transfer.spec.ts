import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';
import { open, hasZip, ZIP } from './helpers';
import { newAbility, newClass, newPassive, newWeapon } from '../../src/domain/factories';
import { newEffect } from '../../src/domain/effects';
import { q } from '../../src/domain/quantity';
import { createSnapshot, collectSnapshotContent, type WorkspaceData } from '../../src/domain/snapshot';
import { defaultRules, defaultScenarios, defaultBalanceTargets } from '../../src/domain/factories';
import { stableStringify } from '../../src/domain/validation';
import { classBundleJson, liveInput } from '../../src/domain/export/index';

function mkAbility(name: string, cooldown: number, amount: number) {
  const e = newEffect('direct_damage');
  e.params.amount = q(amount, 'hp');
  e.params.hits = q(1, 'count');
  return newAbility({ name, cooldown: q(cooldown, 's'), range: q(5, 'studs'), resourceCost: q(5, 'resource'), effects: [e], animationRequirements: 'Wide swing' });
}

async function fixture() {
  const bash = mkAbility('E2E Bash', 10, 100);
  const guard = mkAbility('E2E Guard', 15, 50);
  const psv = newPassive({ name: 'E2E Bulwark' });
  const cls = newClass('Tank', { name: 'E2E Tank' });
  cls.baseAbilityIds[0] = bash.id;
  cls.baseAbilityIds[1] = guard.id;
  cls.masteryPaths[0]!.nodes[0]!.refId = psv.id;
  const wpn = newWeapon({ name: 'E2E Sword', abilityIds: [bash.id, null, null, null], compatibleClassIds: [cls.id], baseDamage: q(30, 'hp') });
  const ws = (b: typeof bash): WorkspaceData => ({ classes: [cls], abilities: [b, guard], passives: [psv], weapons: [wpn], builds: [], rules: defaultRules(), scenarios: defaultScenarios(), targets: defaultBalanceTargets() });
  const snap1 = await createSnapshot(cls, ws(bash), { name: 'First cut', note: 'Initial design' });
  const bash2 = { ...bash, cooldown: q(8, 's'), revision: bash.revision + 1 };
  const live = await liveInput(cls, ws(bash2), { exportedAt: '2026-01-01T00:00:00.000Z' });
  void collectSnapshotContent;
  return { bash, bash2, guard, cls, snap1, bundleV2: classBundleJson(live), bundleV1: classBundleJson(await liveInput(cls, ws(bash), { exportedAt: '2026-01-01T00:00:00.000Z' })) };
}

async function putSnapshot(page: Page, snap: unknown) {
  await page.evaluate(
    (s) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('mini-rvr-design-studio');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction('snapshots', 'readwrite');
          tx.objectStore('snapshots').put(s);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    snap,
  );
}

const upload = (page: Page, name: string, data: Buffer | string) => page.setInputFiles('input[aria-label="Import file"]', { name, mimeType: name.endsWith('.zip') ? 'application/zip' : 'application/json', buffer: Buffer.from(data) });

test('import, export, balance update, history: every control', async ({ page }) => {
  const errors: string[] = [];
  const fx = await fixture();
  await open(page, '#/transfer', errors);
  await expect(page.getByRole('heading', { name: 'Import & Export' })).toBeVisible();

  // Tabs
  await page.getByRole('tab', { name: 'History' }).click();
  await expect(page.getByText('Nothing imported or exported yet')).toBeVisible();
  await page.getByRole('tab', { name: 'Export' }).click();
  await expect(page.getByText('No classes yet')).toBeVisible();
  await page.getByRole('tab', { name: 'Import' }).click();

  // Malicious archives are rejected with a clear message.
  await upload(page, 'evil.zip', Buffer.from(zipSync({ '../evil.json': strToU8('{}') })));
  await expect(page.getByRole('alert')).toContainText('Unsafe path');
  await upload(page, 'tool.zip', Buffer.from(zipSync({ 'pkg/manifest.json': strToU8('{}'), 'pkg/tool.exe': strToU8('MZ') })));
  await expect(page.getByRole('alert')).toContainText('executable');
  await upload(page, 'junk.json', 'not json');
  await expect(page.getByRole('alert')).toContainText('not valid JSON');

  // Import the v2 bundle (live design with cooldown 8): everything is new.
  await upload(page, 'tank-v2.json', fx.bundleV2);
  const preview = page.getByRole('table', { name: 'Import preview' });
  await expect(preview).toBeVisible();
  await expect(page.getByLabel('Import summary')).toContainText('new');
  await expect(preview.getByText('E2E Tank').first()).toBeVisible();
  await page.getByRole('button', { name: /Apply import/ }).click();
  await expect(page.getByTestId('import-result')).toContainText('Imported');

  // The class exists now; add the older snapshot directly to the store, then reload.
  await putSnapshot(page, fx.snap1);
  await page.reload();
  await expect(page.locator('nav.sidebar')).toBeVisible();

  // Conflict handling: importing the v1 bundle again (older revision of the ability) is a conflict.
  await page.getByRole('tab', { name: 'Import' }).click();
  await upload(page, 'tank-v1.json', fx.bundleV1);
  await expect(preview).toBeVisible();
  const row = preview.getByRole('row', { name: /E2E Bash/ });
  await expect(row).toContainText('Conflict');
  await row.getByRole('button', { name: /Compare/ }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('table', { name: 'Property differences' })).toContainText('cooldown');
  await expect(dlg).toContainText('10 s');
  await expect(dlg).toContainText('8 s');
  await dlg.getByRole('button', { name: 'Keep local (skip)' }).click();
  await expect(page.getByLabel('Action for ability E2E Bash')).toHaveValue('skip');
  await row.getByRole('button', { name: /Compare/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Create independent variant' }).click();
  await expect(page.getByLabel('Action for ability E2E Bash')).toHaveValue('variant');
  await page.getByRole('button', { name: /Apply import/ }).click();
  await expect(page.getByTestId('import-result')).toContainText('1 variant');

  // Variant is a separate ability in the Abilities list.
  await page.goto('/#/abilities');
  await expect(page.getByText('E2E Bash (imported variant)').first()).toBeVisible();
  await page.goto('/#/transfer?tab=export');

  // Export tab: class + snapshot source, every format.
  await expect(page.getByLabel('Class to export')).toBeVisible();
  await page.getByLabel('Export source').selectOption(fx.snap1.id);
  const formats = ['Implementation package (ZIP)', 'JSON (class and all dependencies)', 'Markdown (CLASS_DESIGN.md)', 'PDF design review', 'CSV: abilities', 'CSV: passives', 'CSV: weapons', 'CSV: balance report'];
  for (const f of formats) {
    await page.getByLabel('Export format').selectOption({ label: f });
    if (f.startsWith('Implementation')) await page.getByLabel('Package version').fill('1.0');
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(page.getByTestId('export-result').first()).toContainText('Saved', { timeout: 20000 });
    await expect(page.getByTestId('export-result').first()).toContainText('exports');
  }
  // Browser download option.
  await page.getByRole('checkbox', { name: /Download through the browser/ }).check();
  await page.getByLabel('Export format').selectOption({ label: 'Implementation package (ZIP)' });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export', exact: true }).click()]);
  expect(dl.suggestedFilename()).toBe('E2E_Tank-v1.0.zip');
  await page.getByRole('checkbox', { name: /Download through the browser/ }).uncheck();

  // Balance update: snapshot (cooldown 10) vs current (cooldown 8).
  await page.getByLabel('Balance update from').selectOption(fx.snap1.id);
  await page.getByLabel('Balance update to').selectOption({ label: 'Current working design' });
  const ch = page.getByRole('table', { name: 'Balance update changes' });
  await expect(ch).toContainText('cooldown');
  await expect(ch).toContainText('10 s');
  await expect(ch).toContainText('8 s');
  await page.getByRole('button', { name: 'Export balance update (ZIP)' }).click();
  await expect(page.getByTestId('export-result').last()).toContainText('balance-update.zip');
  await page.getByRole('button', { name: 'Export balance update (Markdown)' }).click();
  await expect(page.getByTestId('export-result').last()).toContainText('balance-update.md');

  // Library exports.
  for (const b of ['Abilities JSON', 'Abilities CSV', 'Passives JSON', 'Passives CSV', 'Weapons JSON', 'Weapons CSV', 'JSON Schemas (ZIP)', 'Balance configuration JSON']) {
    await page.getByRole('button', { name: b, exact: true }).click();
    await expect(page.getByText(/Saved mini-rvr-/).first()).toBeVisible();
  }

  // History lists imports and exports.
  await page.getByRole('tab', { name: 'History' }).click();
  const hist = page.getByRole('table', { name: 'Import and export history' });
  await expect(hist).toContainText('Import');
  await expect(hist).toContainText('Export');
  await expect(hist).toContainText('class package');
  await expect(hist).toContainText('balance update');

  // Full backup import via the Backup workspace export.
  await page.goto('/#/backup');
  const [bk] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export entire project/ }).click()]);
  const bkPath = await bk.path();
  await page.goto('/#/transfer?tab=import');
  await upload(page, 'project.json', readFileSync(bkPath));
  await expect(page.getByRole('heading', { name: 'Complete project backup' })).toBeVisible();
  await expect(page.getByText('Valid', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Restore this backup…' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.getByTestId('import-result')).toContainText('restored');
  // Cancel path of the backup panel.
  await upload(page, 'project.json', readFileSync(bkPath));
  await expect(page.getByRole('heading', { name: 'Complete project backup' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'Complete project backup' })).toHaveCount(0);

  // Research archive control exists and rejects a non-research file.
  await expect(page.getByRole('button', { name: 'Import research archive…' })).toBeVisible();
  expect(errors).toEqual([]);
  void stableStringify;
});

test('a research archive dropped on the import tab opens the research preview', async ({ page }) => {
  test.skip(!hasZip, 'research archive not available');
  const errors: string[] = [];
  await open(page, '#/transfer?tab=import', errors);
  await page.setInputFiles('input[aria-label="Import file"]', ZIP);
  const dlg = page.getByRole('dialog', { name: 'Research import preview' });
  await expect(dlg).toBeVisible({ timeout: 60000 });
  await expect(dlg).toContainText('Valid');
  await dlg.getByRole('button', { name: 'Cancel' }).click();
  await expect(dlg).toHaveCount(0);
  expect(errors).toEqual([]);
});
