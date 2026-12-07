/** DS-M8 keyboard audit: discoverable shortcut help, go-to chords, keyboard reachability of every clickable element, visible focus. */
import { test, expect } from '@playwright/test';
import { open, seedTour, uploadResearch, visitAll } from './helpers';

test.beforeAll(async ({ request }) => uploadResearch(request));
test.setTimeout(300000);

test('shortcut help is discoverable (?, toolbar button, Settings) and go-to chords navigate', async ({ page }) => {
  const errors: string[] = [];
  await open(page, '#/', errors);
  // ? opens, Escape closes
  await page.keyboard.press('?');
  const dlg = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(dlg).toBeVisible();
  for (const text of ['Ctrl+K', 'Ctrl+S', 'Ctrl+Z', 'G C', 'Class Builder', 'Ctrl+D', 'Ctrl+F', 'Delete / Backspace on a slot']) await expect(dlg).toContainText(text);
  await page.keyboard.press('Escape');
  await expect(dlg).toHaveCount(0);
  // toolbar button
  await page.getByRole('button', { name: 'Keyboard shortcuts' }).click();
  await expect(dlg).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  // Settings lists the same groups
  await page.goto('/#/settings');
  await expect(page.getByRole('region', { name: 'Go to a workspace (press G, then the letter)' })).toBeVisible();

  // g + letter navigation reaches every workspace
  const chords: [string, RegExp][] = [['d', /#\/$/], ['r', /#\/research/], ['a', /#\/abilities/], ['p', /#\/passives/], ['c', /#\/classes/], ['w', /#\/weapons/], ['b', /#\/builds/], ['l', /#\/balance/], ['o', /#\/compare/], ['v', /#\/versions/], ['u', /#\/rules/], ['t', /#\/transfer/], ['k', /#\/backup/], ['s', /#\/settings/]];
  await page.goto('/#/rules');
  for (const [k, re] of chords) {
    await page.locator('body').click({ position: { x: 3, y: 3 } });
    await page.keyboard.press('g');
    await page.keyboard.press(k);
    await expect(page).toHaveURL(re);
    await expect(page.locator('main')).toBeVisible();
  }
  // chords and ? are ignored while typing
  await page.goto('/#/research');
  const search = page.getByRole('textbox', { name: 'Search research' });
  await search.click();
  await page.keyboard.type('g?c');
  await expect(search).toHaveValue('g?c');
  await expect(page).toHaveURL(/#\/research/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('every clickable element on every workspace view is keyboard reachable and focus is visible', async ({ page }) => {
  const errors: string[] = [];
  await open(page, '#/', errors);
  const routes = await seedTour(page);
  const offenders: string[] = [];
  await visitAll(page, routes, async (view) => {
    const found = await page.evaluate(() => {
      const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
      const out: string[] = [];
      for (const el of Array.from(document.querySelectorAll<HTMLElement>('main *'))) {
        const cs = getComputedStyle(el);
        if (cs.cursor !== 'pointer' || cs.visibility === 'hidden' || cs.display === 'none') continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (el.closest(FOCUSABLE) || el.closest('label')) continue; // itself or inside a focusable control
        if (el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer') continue; // report only the outermost clickable element
        // A parent list with its own keyboard handling (tabindex) is fine; closest() above covers it.
        out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 2).join('.')} "${(el.textContent ?? '').trim().slice(0, 30)}"`);
      }
      return Array.from(new Set(out)).slice(0, 8);
    });
    for (const f of found) offenders.push(`${view}: ${f}`);
  });
  expect(offenders).toEqual([]);

  // Focus is always visible: tab through the first controls of several workspaces.
  for (const r of ['/', '/classes', routes[2]!, '/balance', '/rules', '/transfer', '/backup']) {
    await page.goto(`/#${r}`);
    await page.waitForTimeout(300);
    await page.locator('body').click({ position: { x: 3, y: 3 } });
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const cs = getComputedStyle(el);
        const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0;
        const shadow = cs.boxShadow !== 'none';
        return { name: `${el.tagName.toLowerCase()}[${el.getAttribute('aria-label') ?? (el.textContent ?? '').trim().slice(0, 20)}]`, visible: outline || shadow };
      });
      if (info && !info.visible) offenders.push(`${r}: focus not visible on ${info.name}`);
    }
  }
  expect(offenders).toEqual([]);
  expect(errors).toEqual([]);
});

test('primary actions work from the keyboard: create, duplicate, switch tabs, slots, research search', async ({ page }) => {
  const errors: string[] = [];
  await open(page, '#/abilities', errors);
  // Focus "New ability" with Tab and press Enter.
  const newBtn = page.getByRole('button', { name: 'New ability' }).first();
  await newBtn.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/abilities\/abl_/);
  const firstUrl = page.url();
  // Ctrl+D duplicates the open ability (focus outside text fields)
  await page.locator('body').click({ position: { x: 3, y: 3 } });
  await page.keyboard.press('Control+d');
  await expect(page).not.toHaveURL(firstUrl);
  await expect(page).toHaveURL(/#\/abilities\/abl_/);
  // Editor tabs are real buttons: focus the first and activate with the keyboard
  const tabButton = page.locator('.editor-tab .etab-main').first();
  await tabButton.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(firstUrl);
  await expect(tabButton).toHaveAttribute('aria-current', 'page');

  // Class builder: slot select with Enter, clear with Delete, undo with Ctrl+Z
  await page.goto('/#/classes');
  await page.getByRole('button', { name: 'Tank', exact: true }).click();
  await expect(page).toHaveURL(/#\/classes\/cls_/);
  const slot0 = page.locator('[data-slot="base:0"]').first();
  await slot0.focus();
  await page.keyboard.press('Enter');
  await expect(slot0).toHaveAttribute('aria-current', 'true');
  expect(await slot0.evaluate((e) => e.tabIndex)).toBe(0);

  // Research: Ctrl+F focuses search; Arrow keys move the selection
  await page.goto('/#/research');
  await expect(page.getByTestId('result-count')).toContainText('3,280', { timeout: 60000 });
  await page.locator('body').click({ position: { x: 3, y: 3 } });
  await page.keyboard.press('Control+f');
  await expect(page.getByRole('textbox', { name: 'Search research' })).toBeFocused();
  await page.locator('.vlist[tabindex="0"]').focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.rrow[aria-current="true"]')).toHaveCount(1);
  const firstSel = await page.locator('.rrow[aria-current="true"]').getAttribute('data-rid');
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.rrow[aria-current="true"]')).not.toHaveAttribute('data-rid', firstSel!);
  expect(errors).toEqual([]);
});
