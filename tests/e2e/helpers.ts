import { expect, type Page, type APIRequestContext } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const ZIP = process.env.MRVR_RESEARCH_ZIP ?? path.resolve('research-data/mini-rvr-research.zip');
export const hasZip = existsSync(ZIP);
export const HEADERS = { 'X-MRVR-Client': 'mini-rvr-design-studio', Origin: `http://127.0.0.1:${process.env.MRVR_E2E_PORT ?? 47830}` };

export async function uploadResearch(request: APIRequestContext) {
  if (hasZip) await request.post('/api/research/archive', { headers: { ...HEADERS, 'Content-Type': 'application/zip', 'X-File-Name': 'mini-rvr-research.zip' }, data: readFileSync(ZIP) });
}

/** Open a route on a fresh workspace; dismiss the recovery prompt left by earlier tests' backups. */
export async function open(page: Page, hash: string, errors: string[]) {
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('nav.sidebar')).toBeVisible({ timeout: 60000 });
  const start = page.getByRole('button', { name: 'Start with an empty workspace' });
  if (await start.isVisible().catch(() => false)) await start.click();
  await page.goto(`/${hash}`);
}

/** Commit a QuantityInput / TextInput value (they commit on Enter or blur). */
export async function setInput(page: Page, label: string | RegExp, value: string, role: 'spinbutton' | 'textbox' = 'spinbutton') {
  const el = page.getByRole(role, { name: label, exact: typeof label === 'string' }).first();
  await el.fill(value);
  await el.press('Enter');
}
