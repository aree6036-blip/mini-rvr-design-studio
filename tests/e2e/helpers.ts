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

export const slot = (page: Page, key: string) => page.locator(`[data-slot="${key}"]`).first();
export const lib = (page: Page, name: string) => page.getByRole('listbox', { name: /library|Research records/ }).getByRole('option', { name, exact: true }).first();

export async function newAbility(page: Page, name: string, effect: string, field: string, value: string): Promise<string> {
  await page.goto('/#/abilities');
  await page.getByRole('button', { name: 'New ability' }).first().click();
  await expect(page).toHaveURL(/#\/abilities\/abl_/);
  await expect(page.getByRole('textbox', { name: 'ability name' })).toHaveValue('New ability');
  await setInput(page, 'ability name', name, 'textbox');
  await expect(page.locator('.editor-tab.active')).toContainText(name);
  await setInput(page, 'Cooldown', '10');
  await page.getByLabel('Add effect…').selectOption(effect);
  await setInput(page, field, value);
  await expect(page.locator('.effect-card')).toHaveCount(1);
  await page.waitForTimeout(600);
  return page.url().split('#')[1]!;
}

export async function newClass(page: Page, template: string, name: string, abilities: string[]) {
  await page.goto('/#/classes');
  await page.getByRole('button', { name: template, exact: true }).click();
  await expect(page).toHaveURL(/#\/classes\/cls_/);
  await setInput(page, 'Class name', name, 'textbox');
  await page.getByRole('tab', { name: /^Abilities/ }).click();
  for (const [i, a] of abilities.entries()) {
    await slot(page, `base:${i}`).click();
    await page.getByRole('tab', { name: /^Abilities/ }).click();
    await lib(page, a).dblclick();
    await expect(slot(page, `base:${i}`)).toContainText(a);
  }
}


/** Seed a small design (2 abilities, passive, Tank class, weapon set, build, snapshot) through the UI and return deep links to every workspace view. */
export async function seedTour(page: Page): Promise<string[]> {
  const abilityUrl = await newAbility(page, 'Smash', 'direct_damage', 'Amount', '200');
  await newAbility(page, 'Barrier', 'damage_mitigation', 'Magnitude', '30');
  await page.goto('/#/passives');
  await page.getByRole('button', { name: 'New passive' }).first().click();
  await expect(page).toHaveURL(/#\/passives\/psv_/);
  const passiveUrl = page.url().split('#')[1]!;
  await page.waitForTimeout(500);
  await newClass(page, 'Tank', 'Bastion', ['Smash', 'Barrier']);
  const classUrl = page.url().split('#')[1]!;
  await page.getByRole('button', { name: /^Snapshot/ }).click();
  await expect(page.getByText(/Snapshot ".*" created/).first()).toBeVisible();
  await page.goto('/#/weapons');
  await page.getByRole('button', { name: 'New weapon set' }).first().click();
  await expect(page).toHaveURL(/#\/weapons\/wpn_/);
  const weaponUrl = page.url().split('#')[1]!;
  await page.goto('/#/builds');
  await page.getByRole('button', { name: 'New build' }).click();
  await expect(page).toHaveURL(/#\/builds\/bld_/);
  const buildUrl = page.url().split('#')[1]!;
  await page.waitForTimeout(500);
  return ['/', '/research', abilityUrl, passiveUrl, '/classes', classUrl, `${classUrl}/mastery`, '/weapons', weaponUrl, '/builds', buildUrl, '/balance', '/compare', '/versions', '/rules', '/transfer', '/backup', '/settings'];
}

/** Visit every route, and every tab of the page's main tab list; call `onView` once the view is rendered. */
export async function visitAll(page: Page, routes: string[], onView: (name: string) => Promise<void>) {
  for (const r of routes) {
    await page.goto(`/#${r}`);
    await expect(page.locator('main').first()).toBeVisible();
    await page.waitForTimeout(400);
    await onView(r);
    const tabs = page.locator('main [role="tablist"]').first().getByRole('tab');
    const n = await tabs.count();
    for (let i = 0; i < n; i++) {
      const tab = tabs.nth(i);
      const label = ((await tab.textContent()) ?? `tab${i}`).trim();
      await tab.click();
      await page.waitForTimeout(300);
      await onView(`${r} > ${label}`);
    }
  }
}
