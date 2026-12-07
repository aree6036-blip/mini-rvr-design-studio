/**
 * DS-M8 recovery E2E (spec 24.7): durable backups, failed-backup detection, corrupt backup rejection,
 * restore safety, recovery after browser storage removal, protection before migrations.
 * Runs against the shared service data directory (MRVR_E2E_DATA).
 */
import { test, expect, type Browser, type Page } from '@playwright/test';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { HEADERS, setInput, uploadResearch } from './helpers';

let BACKUPS = '';

test.beforeAll(async ({ request }) => {
  await uploadResearch(request);
  BACKUPS = (await (await request.get('/api/status', { headers: HEADERS })).json()).backupDir;
});

async function boot(page: Page, dismiss = true) {
  await page.goto('/');
  await expect(page.locator('nav.sidebar')).toBeVisible({ timeout: 60000 });
  const start = page.getByRole('button', { name: 'Start with an empty workspace' });
  if (dismiss && (await start.isVisible().catch(() => false))) await start.click();
}

async function addAbility(page: Page, name: string) {
  await page.goto('/#/abilities');
  await page.getByRole('button', { name: 'New ability' }).first().click();
  await expect(page).toHaveURL(/#\/abilities\/abl_/);
  await expect(page.getByRole('textbox', { name: 'ability name' })).toHaveValue('New ability');
  await setInput(page, 'ability name', name, 'textbox');
  await expect(page.locator('.editor-tab.active')).toContainText(name);
}

async function latestBackup(request: Page['request']) {
  const r = await request.get('/api/backups', { headers: HEADERS });
  const list = (await r.json()).backups as { name: string; kind: string }[];
  const name = list[0]!.name;
  const payload = await (await request.get(`/api/backups/${name}`, { headers: HEADERS })).json();
  return { name, kind: list[0]!.kind, abilityNames: (payload.data.abilities as { name: string }[]).map((a) => a.name) };
}

/** Press Ctrl+S until the newest durable backup contains the ability (autosave may still be in flight). */
async function saveUntilBackedUp(page: Page, name: string) {
  await expect
    .poll(
      async () => {
        await page.locator('body').click({ position: { x: 5, y: 5 } });
        await page.keyboard.press('Control+S');
        await page.waitForTimeout(300);
        return (await latestBackup(page.request)).abilityNames.includes(name);
      },
      { timeout: 20000 },
    )
    .toBe(true);
}

async function freshContext(browser: Browser, baseURL: string | undefined) {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1920, height: 1080 } });
  return { ctx, page: await ctx.newPage() };
}

test('automatic durable backup is written by Ctrl+S and recovery works after browser storage is removed', async ({ page, browser, baseURL }) => {
  await boot(page);
  await addAbility(page, 'Recovery Probe');
  await saveUntilBackedUp(page, 'Recovery Probe');
  const latest = await latestBackup(page.request);
  expect(['manual', 'auto']).toContain(latest.kind);
  expect((await page.request.post(`/api/backups/${latest.name}/validate`, { headers: HEADERS })).ok()).toBe(true);
  // The backup file lives on disk next to the service, not in the browser.
  expect((await fs.readdir(BACKUPS)).some((f) => f === latest.name)).toBe(true);

  // 1) Same profile, IndexedDB deleted (what "clear site data" does)
  await page.evaluate(
    () =>
      new Promise<void>((res, rej) => {
        const r = indexedDB.deleteDatabase('mini-rvr-design-studio');
        r.onsuccess = () => res();
        r.onerror = () => rej(r.error);
        r.onblocked = () => res();
      }),
  );
  // 2) a brand-new browser profile against the same service data
  const { ctx, page: p2 } = await freshContext(browser, baseURL);
  await p2.goto('/');
  await expect(p2.getByRole('dialog', { name: 'Restore your workspace?' })).toBeVisible({ timeout: 60000 });
  await p2.getByRole('button', { name: 'Restore latest backup' }).click();
  await expect(p2.getByText('Workspace restored from the durable backup.')).toBeVisible();
  await p2.goto('/#/abilities');
  await expect(p2.getByLabel('abilities library').getByText('Recovery Probe').first()).toBeVisible();
  // research survived through the service archive
  await p2.goto('/#/');
  if (process.env.MRVR_RESEARCH_ZIP || (await fs.stat(path.resolve('research-data/mini-rvr-research.zip')).catch(() => null))) await expect(p2.locator('.stat').first()).toContainText('3,280');
  await ctx.close();
});

test('corrupt newest backup is skipped at recovery, flagged by validation and cannot be restored', async ({ page, browser, baseURL, request }) => {
  await boot(page);
  await addAbility(page, 'Good Probe');
  await saveUntilBackedUp(page, 'Good Probe');
  const good = await latestBackup(request);
  const text = await fs.readFile(path.join(BACKUPS, good.name), 'utf8');
  const corruptTruncated = '2999-01-01T00-00-00-000Z__auto__aaaaaaaaaaaaaaaa.json';
  const corruptFlipped = '2999-01-02T00-00-00-000Z__manual__bbbbbbbbbbbbbbbb.json';
  await fs.writeFile(path.join(BACKUPS, corruptTruncated), text.slice(0, Math.floor(text.length / 2)));
  await fs.writeFile(path.join(BACKUPS, corruptFlipped), text.replace('"Good Probe"', '"Evil Probe"'));
  try {
    // Backup page: validation reports both as invalid
    await page.goto('/#/backup');
    await page.getByRole('button', { name: `Validate ${corruptFlipped}` }).click();
    await expect(page.locator('.toast').last()).toContainText(/INVALID.*Checksum/);
    await page.getByRole('button', { name: `Validate ${corruptTruncated}` }).click();
    await expect(page.locator('.toast').last()).toContainText('INVALID');
    // Preview of a flipped file: invalid and the restore button is disabled
    await page.getByRole('button', { name: `Preview ${corruptFlipped}` }).click();
    await expect(page.getByRole('dialog').getByText('Invalid', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Restore this backup' })).toBeDisabled();
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    // Restore from a tampered file picked from disk is refused too
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Restore from file…' }).click();
    await (await chooser).setFiles({ name: 'tampered.json', mimeType: 'application/json', buffer: Buffer.from(text.replace('"Good Probe"', '"Evil Probe"')) });
    await expect(page.getByRole('button', { name: 'Restore this backup' })).toBeDisabled();
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    // New profile: the prompt offers the newest VALID backup, never the corrupt ones
    const { ctx, page: p2 } = await freshContext(browser, baseURL);
    await p2.goto('/');
    const dlg = p2.getByRole('dialog', { name: 'Restore your workspace?' });
    await expect(dlg).toBeVisible({ timeout: 60000 });
    await expect(dlg).not.toContainText('2999');
    await expect(p2.getByText(/failed validation/).first()).toBeVisible();
    await dlg.getByRole('button', { name: 'Restore latest backup' }).click();
    await expect(p2.getByText('Workspace restored from the durable backup.')).toBeVisible();
    await p2.goto('/#/abilities');
    await expect(p2.getByLabel('abilities library').getByText('Good Probe').first()).toBeVisible();
    await expect(p2.getByLabel('abilities library').getByText('Evil Probe')).toHaveCount(0);
    await ctx.close();
  } finally {
    await fs.rm(path.join(BACKUPS, corruptTruncated), { force: true });
    await fs.rm(path.join(BACKUPS, corruptFlipped), { force: true });
  }
});

test('failed and unavailable backups are detected and never reported as protection', async ({ page }) => {
  await boot(page);
  await addAbility(page, 'Unsafe Probe');
  const indicator = page.locator('.topbar button.badge');
  await page.route('**/api/backups', (route) => (route.request().method() === 'POST' ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Backup write failed: disk full' }) }) : route.continue()));
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+S');
  await expect(page.locator('.toast').filter({ hasText: 'Backup failed' }).first()).toContainText('disk full');
  await expect(indicator).toContainText('Last backup failed');
  await page.goto('/#/backup');
  await expect(page.locator('.banner.danger')).toContainText('The last backup attempt failed');
  await page.unroute('**/api/backups');
  // service unreachable
  await page.route('**/api/backups', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await page.getByRole('button', { name: 'Create backup now' }).click();
  await expect(page.locator('.toast').filter({ hasText: /not reachable/ }).first()).toBeVisible();
  await expect(indicator).not.toContainText(/Backed up/);
  await page.unroute('**/api/backups');
  // recovery: next backup succeeds and the indicator reflects it
  await saveUntilBackedUp(page, 'Unsafe Probe');
  await expect(indicator).toContainText('Backed up');
});

test('restore never corrupts the working data: a safety backup is written and the restore can be undone from it', async ({ page, request }) => {
  await boot(page);
  await addAbility(page, 'Keep One');
  await saveUntilBackedUp(page, 'Keep One');
  const base = await latestBackup(request);
  await addAbility(page, 'Added After');
  await page.goto('/#/backup');
  await page.getByRole('button', { name: `Preview ${base.name}` }).click();
  await expect(page.getByRole('dialog').getByText('Valid', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Restore this backup' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(page.locator('.toast').filter({ hasText: 'Workspace restored.' })).toBeVisible();
  await page.goto('/#/abilities');
  await expect(page.getByLabel('abilities library').getByText('Keep One').first()).toBeVisible();
  await expect(page.getByLabel('abilities library').getByText('Added After')).toHaveCount(0);
  // "Before restore" safety backup exists and still contains the later work
  const list = (await (await request.get('/api/backups', { headers: HEADERS })).json()).backups as { name: string; kind: string }[];
  const pre = list.find((b) => b.kind === 'pre-restore');
  expect(pre).toBeTruthy();
  const payload = await (await request.get(`/api/backups/${pre!.name}`, { headers: HEADERS })).json();
  expect((payload.data.abilities as { name: string }[]).map((a) => a.name)).toContain('Added After');
});

test('a workspace from an older schema is backed up (pre-migration) before any migration is attempted and stays intact', async ({ page, request }) => {
  await boot(page);
  await addAbility(page, 'Migration Probe');
  await saveUntilBackedUp(page, 'Migration Probe');
  const before = (await (await request.get('/api/backups', { headers: HEADERS })).json()).backups.length as number;
  // Pretend this browser store was written by an older application version (schema 0).
  await page.evaluate(
    () =>
      new Promise<void>((res, rej) => {
        const open = indexedDB.open('mini-rvr-design-studio');
        open.onerror = () => rej(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('meta', 'readwrite');
          const st = tx.objectStore('meta');
          const g = st.get('workspace');
          g.onsuccess = () => st.put({ ...g.result, schemaVersion: 0 });
          tx.oncomplete = () => (db.close(), res());
          tx.onerror = () => rej(tx.error);
        };
      }),
  );
  await page.reload();
  await expect(page.locator('nav.sidebar')).toBeVisible({ timeout: 60000 });
  // No migration exists from schema 0, so it is postponed with a warning - but the pre-migration backup was written first.
  await expect(page.locator('.toast').filter({ hasText: 'Migration postponed' }).first()).toBeVisible();
  const after = (await (await request.get('/api/backups', { headers: HEADERS })).json()).backups as { name: string; kind: string }[];
  expect(after.length).toBeGreaterThanOrEqual(before);
  const pre = after.find((b) => b.kind === 'pre-migration');
  expect(pre, 'pre-migration backup written').toBeTruthy();
  const payload = await (await request.get(`/api/backups/${pre!.name}`, { headers: HEADERS })).json();
  expect((payload.data.abilities as { name: string }[]).map((a) => a.name)).toContain('Migration Probe');
  await page.goto('/#/abilities');
  await expect(page.getByLabel('abilities library').getByText('Migration Probe').first()).toBeVisible();
});
