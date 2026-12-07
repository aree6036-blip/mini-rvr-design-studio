import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ZIP = process.env.MRVR_RESEARCH_ZIP ?? path.resolve('research-data/mini-rvr-research.zip');
const HEADERS = { 'X-MRVR-Client': 'mini-rvr-design-studio', Origin: 'http://127.0.0.1:47830' };

test.beforeAll(async ({ request }) => {
  if (existsSync(ZIP)) await request.post('/api/research/archive', { headers: { ...HEADERS, 'Content-Type': 'application/zip', 'X-File-Name': 'mini-rvr-research.zip' }, data: readFileSync(ZIP) });
});

test('boots, auto-imports research, navigates, writes and validates a backup', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({ timeout: 60000 });
  // Earlier tests leave backups on the service; a fresh browser is offered a restore.
  const start = page.getByRole('button', { name: 'Start with an empty workspace' });
  if (await start.isVisible().catch(() => false)) await start.click();
  if (existsSync(ZIP)) await expect(page.locator('.stat').first()).toContainText('3,280');
  for (const link of await page.locator('nav.sidebar a').all()) {
    await link.click();
    await expect(page.locator('main h1').first()).toBeVisible();
  }
  await page.goto('/#/backup');
  await page.getByRole('button', { name: 'Create backup now' }).click();
  await expect(page.locator('.toast').first()).toContainText(/Backup written|No changes/);
  await page.locator('button[aria-label^="Validate"]').first().click();
  await expect(page.locator('.toast').last()).toContainText('valid');
  // Theme toggle
  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(errors).toEqual([]);
});

test('service refuses cross-origin and foreign hosts', async ({ request }) => {
  const r1 = await request.post('/api/backups', { headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example', 'X-MRVR-Client': 'mini-rvr-design-studio' }, data: {} });
  expect(r1.status()).toBe(403);
  const r2 = await request.post('/api/backups', { headers: { 'Content-Type': 'application/json' }, data: {} });
  expect(r2.status()).toBe(403);
  const r3 = await request.get('/api/backups/..%2F..%2Fetc%2Fpasswd', { headers: HEADERS });
  expect(r3.status()).toBe(400);
  const r4 = await request.post('/api/backups', { headers: { ...HEADERS, 'Content-Type': 'application/json' }, data: { format: 'mini-rvr-design-studio-backup', kind: 'manual', payloadHash: 'a'.repeat(64), data: {} } });
  expect(r4.status()).toBe(400);
});
