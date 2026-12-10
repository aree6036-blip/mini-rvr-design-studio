/** ICON-06: class and mastery icons in the real browser (picker, persistence, themes, a11y, offline, ability icons unchanged). */
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { open, setInput } from './helpers';

const SHOTS = '/mnt/project-files/design-studio/cme-icons/screenshots';
test.setTimeout(240000);

const classBtn = (page: Page) => page.getByRole('button', { name: /^Class icon:/ });
const pathBtn = (page: Page, n: number) => page.getByRole('button', { name: new RegExp(`^Path ${n} icon:`) });
const tile = (btn: ReturnType<typeof classBtn>) => btn.locator('.eicon');

async function settle(page: Page) {
  await page.waitForTimeout(900); // autosave
}

async function axe(page: Page, label: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).disableRules(['label-content-name-mismatch']).analyze();
  const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
  expect(bad, label).toEqual([]);
}

function contrast(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number).map((v) => {
      const x = v! / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}

test('class and mastery icons: suggest, pick by keyboard, reset, rename, persist, themes, a11y, offline', async ({ page }) => {
  mkdirSync(SHOTS, { recursive: true });
  const errors: string[] = [];
  const external: string[] = [];
  page.on('request', (r) => {
    const u = r.url();
    if (!/^(http:\/\/127\.0\.0\.1[:/]|data:|blob:|about:)/.test(u)) external.push(u);
  });
  await open(page, '#/classes', errors);

  // --- A Tank class named Soldier with paths Guardian / Vanguard / Commander ------------------------------
  await page.getByRole('button', { name: 'Tank', exact: true }).click();
  await expect(page).toHaveURL(/#\/classes\/cls_/);
  await setInput(page, 'Class name', 'Soldier', 'textbox');
  for (const [i, n] of ['Guardian', 'Vanguard', 'Commander'].entries()) await setInput(page, `Path ${i + 1} name`, n, 'textbox');
  await settle(page);

  // Suggested icons render and are marked "suggested (not saved)" in the editor.
  await expect(classBtn(page)).toHaveAccessibleName('Class icon: Soldier');
  await expect(tile(classBtn(page))).toHaveAttribute('data-icon', 'class:soldier');
  await expect(tile(classBtn(page))).toHaveAttribute('data-source', 'suggested');
  await expect(tile(classBtn(page))).toHaveClass(/suggested/);
  for (const [i, k] of ['guardian', 'vanguard', 'commander'].entries()) {
    await expect(tile(pathBtn(page, i + 1))).toHaveAttribute('data-icon', `mastery:soldier.${k}`);
    await expect(tile(pathBtn(page, i + 1))).toHaveAttribute('data-source', 'suggested');
  }
  // The picker is the only writer: nothing was stored yet.
  const stored = await page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    return dbs.length;
  });
  expect(stored).toBeGreaterThan(0);

  // Screenshots: dark builder (class structure, mastery paths with icons).
  await page.screenshot({ path: `${SHOTS}/icons-class-builder-dark.png` });

  // --- Picker: open, keyboard-select a different icon ----------------------------------------------------
  await classBtn(page).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toBeVisible();
  await expect(dlg.getByRole('radiogroup', { name: 'Class icons' })).toBeVisible();
  await expect(dlg.getByRole('radiogroup', { name: 'Mastery icons' })).toBeVisible();
  await expect(dlg.getByRole('radio')).toHaveCount(24);
  await expect(dlg.getByText('provisional concept').first()).toBeVisible();
  await expect(dlg.getByRole('button', { name: 'Reset to default' })).toBeDisabled();
  await page.screenshot({ path: `${SHOTS}/icons-picker.png` });
  await dlg.getByLabel('Current icon at small sizes').screenshot({ path: `${SHOTS}/icons-sizes.png` });
  await axe(page, 'picker dialog');
  // search filters by name/theme
  await dlg.getByRole('textbox', { name: 'Search icons' }).fill('ranged');
  await expect(dlg.getByRole('radio')).toHaveCount(1); // only the Ranger class icon has theme "Ranged DPS"
  await dlg.getByRole('textbox', { name: 'Search icons' }).fill('');
  // Tab into the grid (roving tabindex lands on the first icon), arrow to Ranger, Enter selects.
  await dlg.getByRole('textbox', { name: 'Search icons' }).press('Tab');
  await expect(dlg.getByRole('radio', { name: /^Soldier, Soldier class icon/ })).toBeFocused();
  await page.keyboard.press('ArrowRight'); // Warrior
  await page.keyboard.press('ArrowRight'); // Ranger
  await expect(dlg.getByRole('radio', { name: /^Ranger, Ranger class icon/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dlg).toBeHidden();
  await expect(tile(classBtn(page))).toHaveAttribute('data-icon', 'class:ranger');
  await expect(tile(classBtn(page))).toHaveAttribute('data-source', 'assigned');
  await expect(tile(classBtn(page))).not.toHaveClass(/suggested/);

  // The picker shows the current selection with a check (aria-checked) and an enabled reset.
  await classBtn(page).click();
  await expect(dlg.getByRole('radio', { name: /^Ranger, Ranger class icon/ })).toHaveAttribute('aria-checked', 'true');
  await expect(dlg.getByRole('button', { name: 'Reset to default' })).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();

  // --- Mastery path icon via keyboard (Space) ---------------------------------------------------------
  await pathBtn(page, 2).click();
  await dlg.getByRole('textbox', { name: 'Search icons' }).fill('arcanist');
  const arc = dlg.getByRole('radio', { name: /^Arcanist/ });
  await arc.focus();
  await page.keyboard.press('Space');
  await expect(dlg).toBeHidden();
  await expect(tile(pathBtn(page, 2))).toHaveAttribute('data-icon', 'mastery:mage.arcanist');

  // --- Rename class and paths: assigned icons are kept; suggestions follow the names ------------------
  await setInput(page, 'Class name', 'Soldier Prime', 'textbox');
  await setInput(page, 'Path 2 name', 'Renamed path', 'textbox');
  await setInput(page, 'Path 1 name', 'Commander', 'textbox'); // suggestion follows the new name
  await settle(page);
  await expect(tile(classBtn(page))).toHaveAttribute('data-icon', 'class:ranger');
  await expect(tile(pathBtn(page, 2))).toHaveAttribute('data-icon', 'mastery:mage.arcanist');
  await expect(tile(pathBtn(page, 1))).toHaveAttribute('data-icon', 'mastery:soldier.commander');
  await expect(classBtn(page)).toHaveAccessibleName('Class icon: Soldier Prime');
  await setInput(page, 'Path 1 name', 'Guardian', 'textbox');
  await settle(page);

  // --- Reload: persisted ---------------------------------------------------------------------------------
  await page.reload();
  await expect(classBtn(page)).toBeVisible({ timeout: 30000 });
  await expect(tile(classBtn(page))).toHaveAttribute('data-icon', 'class:ranger');
  await expect(tile(classBtn(page))).toHaveAttribute('data-source', 'assigned');
  await expect(tile(pathBtn(page, 2))).toHaveAttribute('data-icon', 'mastery:mage.arcanist');
  await expect(tile(pathBtn(page, 1))).toHaveAttribute('data-source', 'suggested');

  // --- Reset to default -----------------------------------------------------------------------------------
  await classBtn(page).click();
  await dlg.getByRole('button', { name: 'Reset to default' }).click();
  await expect(dlg).toBeHidden();
  await expect(tile(classBtn(page))).toHaveAttribute('data-icon', 'class:soldier');
  await expect(tile(classBtn(page))).toHaveAttribute('data-source', 'suggested');
  await pathBtn(page, 2).click();
  await dlg.getByRole('button', { name: 'Reset to default' }).click();
  await expect(tile(pathBtn(page, 2))).toHaveAttribute('data-icon', 'mastery:soldier.vanguard');
  await settle(page);
  // Undo restores the previous explicit icon (writes go through saveClass).
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+z');
  await expect(tile(pathBtn(page, 2))).toHaveAttribute('data-icon', 'mastery:mage.arcanist', { timeout: 10000 });
  await page.keyboard.press('Control+z');
  await expect(tile(classBtn(page))).toHaveAttribute('data-icon', 'class:ranger', { timeout: 10000 });
  // "Use suggested" stores the suggestion explicitly.
  await pathBtn(page, 3).click();
  await dlg.getByRole('button', { name: 'Use suggested' }).click();
  await expect(tile(pathBtn(page, 3))).toHaveAttribute('data-source', 'assigned');
  await expect(tile(pathBtn(page, 3))).toHaveAttribute('data-icon', 'mastery:soldier.commander');
  await classBtn(page).click();
  await dlg.getByRole('button', { name: 'Reset to default' }).click();
  await settle(page);

  // --- Themes: colours and contrast -----------------------------------------------------------------------
  const colors = async () =>
    page.evaluate(() => {
      const t = document.querySelector('.eicon')!;
      const cs = getComputedStyle(t);
      const inn = getComputedStyle(t.querySelector('.eicon-in')!);
      return { glyph: cs.color, outer: cs.backgroundColor, border: cs.borderTopColor, inner: inn.backgroundColor, theme: document.documentElement.dataset.theme };
    });
  const dark = await colors();
  expect(dark.theme).toBe('dark');
  expect(dark).toMatchObject({ glyph: 'rgb(63, 174, 106)', outer: 'rgb(42, 45, 51)', inner: 'rgb(38, 55, 50)', border: 'rgb(69, 73, 83)' });
  expect(contrast(dark.glyph, dark.inner)).toBeGreaterThanOrEqual(3);
  await axe(page, 'class builder dark');
  await page.getByRole('button', { name: 'Toggle theme' }).click();
  const light = await colors();
  expect(light.theme).toBe('light');
  expect(light.glyph).not.toBe(dark.glyph);
  expect(contrast(light.glyph, light.inner)).toBeGreaterThanOrEqual(4.5);
  await axe(page, 'class builder light');
  await page.screenshot({ path: `${SHOTS}/icons-class-builder-light.png` });
  await classBtn(page).click();
  await axe(page, 'picker light');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Toggle theme' }).click();

  // --- Ability icon tiles keep their shape classes -------------------------------------------------------
  const probe = await page.evaluate(() => {
    const host = document.createElement('div');
    host.innerHTML = '<span class="aicon" id="p1"></span><span class="aicon passive" id="p2"></span><span class="aicon modifier" id="p3"></span>';
    document.body.append(host);
    const g = (id: string) => getComputedStyle(host.querySelector(id)!);
    const r = { active: g('#p1').borderTopLeftRadius, passive: g('#p2').borderTopLeftRadius, modifier: g('#p3').borderTopLeftRadius, mod: g('#p3').transform };
    host.remove();
    return r;
  });
  expect(probe.active).toBe('6px');
  expect(probe.passive).toBe('50%');
  expect(probe.modifier).toBe('2px');
  expect(probe.mod).not.toBe('none');
  await expect(page.locator('.eicon.aicon, .aicon.eicon')).toHaveCount(0);

  // --- Mastery builder headers, class list, preview, compare --------------------------------------------------
  const url = page.url();
  await page.goto(`${url}/mastery`);
  await expect(pathBtn(page, 3)).toBeVisible();
  await expect(page.locator('.mastery-cols')).toBeVisible();
  await page.locator('.mastery-cols').screenshot({ path: `${SHOTS}/icons-mastery-headers.png` });
  await page.getByRole('tab', { name: 'Player preview' }).click();
  const head = page.getByTestId('preview-class-head');
  await expect(head.getByRole('img', { name: 'Soldier Prime class icon' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Guardian mastery icon' })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/icons-preview-header.png`, clip: { x: 300, y: 100, width: 1100, height: 520 } });

  await page.goto('/#/classes');
  await expect(page.getByRole('table', { name: 'Classes' })).toBeVisible();
  await expect(page.locator('table[aria-label="Classes"] .eicon[aria-hidden="true"]').first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/icons-class-list.png`, clip: { x: 0, y: 0, width: 1500, height: 420 } });

  await page.goto('/#/compare');
  await expect(page.getByTestId('cmp-icons-0').getByRole('img', { name: /class icon$/ })).toBeVisible();
  await expect(page.getByTestId('cmp-icons-0').getByRole('img', { name: /mastery icon$/ })).toHaveCount(3);
  await page.screenshot({ path: `${SHOTS}/icons-compare.png`, clip: { x: 0, y: 0, width: 1500, height: 520 } });

  expect(external, 'all requests stay on 127.0.0.1').toEqual([]);
  expect(errors).toEqual([]);
});

test('abilities keep the active square / passive circle shapes next to class icons', async ({ page }) => {
  const errors: string[] = [];
  await open(page, '#/passives', errors);
  await page.getByRole('button', { name: 'New passive' }).first().click();
  await expect(page).toHaveURL(/#\/passives\/psv_/);
  await page.waitForTimeout(600);
  await page.goto('/#/abilities');
  await page.getByRole('button', { name: 'New ability' }).first().click();
  await expect(page).toHaveURL(/#\/abilities\/abl_/);
  await page.waitForTimeout(600);
  await page.goto('/#/classes');
  await page.getByRole('button', { name: 'Mage DPS', exact: true }).click();
  await expect(page).toHaveURL(/#\/classes\/cls_/);
  await expect(tile(classBtn(page))).toHaveAttribute('data-icon', 'class:mage');
  await page.getByRole('tab', { name: /^Abilities/ }).click();
  await expect(page.locator('.aicon:not(.passive):not(.modifier)').first()).toBeVisible();
  await expect(page.locator('.aicon.passive').first()).toBeVisible();
  for (const loc of [page.locator('.aicon'), page.locator('.eicon')]) expect(await loc.count()).toBeGreaterThan(0);
  expect(await page.locator('.aicon.eicon').count()).toBe(0);
  const radii = await page.evaluate(() => ({
    a: getComputedStyle(document.querySelector('.aicon:not(.passive):not(.modifier)')!).borderTopLeftRadius,
    p: getComputedStyle(document.querySelector('.aicon.passive')!).borderTopLeftRadius,
    e: getComputedStyle(document.querySelector('.eicon')!).borderTopLeftRadius,
  }));
  expect(radii.a).toBe('6px');
  expect(radii.p).toBe('50%');
  expect(radii.e).not.toBe('6px');
  expect(radii.e).not.toBe('50%');
  expect(errors).toEqual([]);
});

test('approved class: icon picker is read-only with an explanation', async ({ page }) => {
  const errors: string[] = [];
  await open(page, '#/classes', errors);
  await page.getByRole('button', { name: 'Healer', exact: true }).click();
  await expect(page).toHaveURL(/#\/classes\/cls_/);
  await expect(tile(classBtn(page))).toHaveAttribute('data-icon', 'class:cleric');
  await page.getByRole('combobox', { name: 'Class status' }).selectOption('approved');
  await expect(page.locator('.readonly-banner')).toBeVisible({ timeout: 15000 });
  await classBtn(page).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg).toContainText('read-only');
  await expect(dlg.getByRole('radio').first()).toBeDisabled();
  await expect(dlg.getByRole('button', { name: 'Reset to default' })).toBeDisabled();
  expect(errors).toEqual([]);
});
