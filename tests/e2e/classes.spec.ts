import { test, expect, type Locator, type Page } from '@playwright/test';
import { hasZip, open, setInput, uploadResearch } from './helpers';

test.beforeAll(async ({ request }) => uploadResearch(request));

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
  // dnd-kit swallows the click that immediately follows a drag; real users never click that fast.
  await page.waitForTimeout(150);
}

const slot = (page: Page, key: string) => page.locator(`[data-slot="${key}"]`).first();
const lib = (page: Page, name: string) => page.getByRole('listbox', { name: /library|Research records/ }).getByRole('option', { name, exact: true }).first();

test('class builder: templates, slots, drag and drop, type rules, research adapt, paths, overrides, mastery preview, builds', async ({ page }) => {
  const errors: string[] = [];
  await open(page, '#/classes', errors);
  await expect(page.getByRole('heading', { name: 'Classes' })).toBeVisible();
  await page.getByRole('button', { name: 'Tank' }).click();
  await expect(page).toHaveURL(/#\/classes\/cls_/);
  await setInput(page, 'Class name', 'Iron Warden', 'textbox');

  // Base slot 1: create a new ability in place, rename via the inspector quick edit.
  await slot(page, 'base:0').click();
  await page.getByRole('button', { name: 'New ability here' }).click();
  await expect(slot(page, 'base:0')).toContainText('New ability');
  await setInput(page, 'Quick edit name', 'Shield Wall', 'textbox');
  await expect(slot(page, 'base:0')).toContainText('Shield Wall');
  await setInput(page, 'Quick edit cooldown', '20');

  // Library: create another ability, rename, drag into base slot 2.
  await page.getByRole('tab', { name: /^Abilities/ }).click();
  await page.getByRole('button', { name: 'New ability', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Quick edit name' })).toHaveValue('New ability');
  await setInput(page, 'Quick edit name', 'Taunt', 'textbox');
  await drag(page, lib(page, 'Taunt'), slot(page, 'base:1'));
  await expect(slot(page, 'base:1')).toContainText('Taunt');

  // Type rule: an active ability cannot go into a passive node.
  await drag(page, lib(page, 'Taunt'), slot(page, 'node:0:0'));
  await expect(page.locator('.toast').last()).toContainText('holds a passive');
  await expect(slot(page, 'node:0:0')).toContainText('Empty passive');

  // Click a slot, then double-click a library item to place it (rank 4 active node).
  await slot(page, 'node:0:1').click();
  await lib(page, 'Taunt').dblclick();
  await expect(slot(page, 'node:0:1')).toContainText('Taunt');
  await expect(page.getByLabel('Class structure').getByLabel('Validation warnings')).toContainText('both a base ability and a mastery ability');

  // Picker: create a passive directly in the rank 2 node.
  await slot(page, 'node:0:0').click();
  await page.getByRole('button', { name: 'Choose passive…' }).click();
  await page.getByLabel('Search picker').fill('Bulwark Stance');
  await page.getByRole('button', { name: /Create "Bulwark Stance"/ }).click();
  await expect(slot(page, 'node:0:0')).toContainText('Bulwark Stance');

  // Reorder base slots by dragging, then clear one.
  await drag(page, slot(page, 'base:0'), slot(page, 'base:1'));
  await expect(slot(page, 'base:0')).toContainText('Taunt');
  await expect(slot(page, 'base:1')).toContainText('Shield Wall');
  await page.getByRole('button', { name: 'Clear Base slot 1' }).click();
  await expect(slot(page, 'base:0')).toContainText('Empty active');
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('title', /Clear Base slot 1/);
  await page.keyboard.press('Control+z');
  await expect(slot(page, 'base:0')).toContainText('Taunt');

  // Research: drag an active record into base slot 3 (adapts, never copies numbers).
  if (hasZip) {
    await page.getByRole('tab', { name: 'Research' }).click();
    await page.getByLabel('Research kind').selectOption('active');
    await page.getByLabel('Search research').fill('Guard');
    const first = page.getByRole('listbox', { name: 'Research records' }).getByRole('option').first();
    await expect(first).toBeVisible();
    const name = (await first.getAttribute('aria-label'))!;
    await drag(page, first, slot(page, 'base:2'));
    await expect(slot(page, 'base:2')).toContainText(name);
    await slot(page, 'base:2').click();
    await expect(page.getByRole('spinbutton', { name: 'Quick edit cooldown' })).toHaveValue('');
    await page.getByLabel('Research kind').selectOption('passive');
    await drag(page, page.getByRole('listbox', { name: 'Research records' }).getByRole('option').first(), slot(page, 'base:3'));
    await expect(page.locator('.toast').last()).toContainText('passive record');
  }

  // Paths: rename, copy over another path via the actions menu.
  await setInput(page, 'Path 1 name', 'Bulwark', 'textbox');
  await page.getByRole('button', { name: 'Path 1 actions' }).click();
  await page.getByRole('menuitem', { name: /over path 2/ }).click();
  await expect(page.getByRole('textbox', { name: 'Path 2 name' })).toHaveValue('Bulwark (copy)');
  await expect(slot(page, 'node:1:0')).toContainText('Bulwark Stance');

  // Identity + stat override.
  await page.getByLabel('Class archetype').selectOption('Tank');
  await setInput(page, 'Override Max health', '12000');
  await expect(page.getByRole('spinbutton', { name: 'Override Max health' })).toHaveValue('12000');

  // Mastery builder: design mode columns + player preview allocation.
  await page.getByRole('tab', { name: 'Mastery builder' }).click();
  await expect(page).toHaveURL(/\/mastery$/);
  await page.getByRole('tab', { name: 'Player preview' }).click();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Add point to path 1' }).click();
  await expect(page.getByLabel('Path 1 rank')).toHaveText('4/10');
  await page.getByRole('group', { name: 'Mastery paths' }).getByLabel('equip').first().check();
  await expect(page.getByLabel('Hotbar 9')).toContainText('Taunt');
  for (let i = 0; i < 8; i++) await page.getByRole('button', { name: 'Add point to path 2' }).click();
  await expect(page.getByLabel('Path 2 rank')).toHaveText('8/10');
  await expect(page.getByRole('button', { name: 'Add point to path 2' })).toBeDisabled(); // 12-point cap
  await expect(page.getByRole('button', { name: 'Add point to path 3' })).toBeDisabled();
  await page.getByRole('button', { name: 'Remove point from path 1' }).click();
  await expect(page.getByLabel('Hotbar 9')).toContainText('Taunt'); // still unlocked by path 2 (copied path)
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Remove point from path 2' }).click();
  await expect(page.getByLabel('Hotbar 9')).not.toContainText('Taunt'); // no rank 4 anywhere -> unequipped
  await page.getByRole('button', { name: 'Add point to path 1' }).click();
  await page.getByRole('button', { name: 'Class ability 1: Taunt' }).click();
  await setInput(page, 'Sandbox build name', 'Warden test build', 'textbox');
  await page.getByRole('button', { name: 'Save as build' }).click();
  await expect(page.locator('.toast').last()).toContainText('Saved build');
  await page.getByRole('tab', { name: 'Design mode' }).click();
  await expect(page.getByRole('textbox', { name: 'Path 1 description' })).toBeVisible();

  // Duplicate, variant, approval lock.
  await page.getByRole('tab', { name: 'Class structure' }).click();
  await page.getByRole('button', { name: 'Variant' }).click();
  await expect(page.getByRole('textbox', { name: 'Class name' })).toHaveValue('Iron Warden (variant)');
  await page.getByLabel('Class status').selectOption('approved');
  await expect(page.getByText('read-only', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Class name' })).toBeDisabled();
  await page.getByLabel('Class status').selectOption('draft');
  await expect(page.getByRole('textbox', { name: 'Class name' })).toBeEnabled();
  await page.goto('/#/classes');
  await expect(page.getByRole('table', { name: 'Classes' })).toContainText('Iron Warden (variant)');
  expect(errors).toEqual([]);
});

test('weapon sets, compatibility matrix and player preview builds', async ({ page }) => {
  const errors: string[] = [];
  await open(page, '#/classes', errors);
  await page.getByRole('button', { name: 'Healer' }).click();
  await setInput(page, 'Class name', 'Lightbringer', 'textbox');
  for (const [i, n] of ['Mend', 'Purge', 'Ward', 'Renew', 'Halo'].entries()) {
    await slot(page, `base:${i}`).click();
    await page.getByRole('button', { name: 'New ability here' }).click();
    await expect(page.getByRole('textbox', { name: 'Quick edit name' })).toHaveValue('New ability');
    await setInput(page, 'Quick edit name', n, 'textbox');
    await expect(slot(page, `base:${i}`)).toContainText(n);
  }

  await page.goto('/#/weapons');
  await page.getByRole('button', { name: 'New weapon set' }).first().click();
  await expect(page).toHaveURL(/#\/weapons\/wpn_/);
  await setInput(page, 'Weapon set name', 'Mace and Tome', 'textbox');
  await page.getByLabel('Weapon hands').selectOption('main_and_off_hand');
  await setInput(page, 'Base damage', '120');
  await setInput(page, 'Attack interval', '2');
  await setInput(page, 'Attack range', '6');
  await expect(page.getByLabel('Balance metrics')).toContainText('60 hp/s');
  await drag(page, lib(page, 'Mend'), slot(page, 'w:0'));
  await expect(slot(page, 'w:0')).toContainText('Mend');
  await slot(page, 'w:1').click();
  await page.getByRole('button', { name: 'Choose ability for slot 2' }).click();
  await page.getByLabel('Search picker').fill('Smite');
  await page.getByRole('button', { name: /Create "Smite"/ }).click();
  await expect(slot(page, 'w:1')).toContainText('Smite');
  await drag(page, slot(page, 'w:1'), slot(page, 'w:3'));
  await expect(slot(page, 'w:3')).toContainText('Smite');
  await page.getByRole('group', { name: 'Compatible classes' }).getByLabel('Lightbringer').check();
  await page.getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.getByRole('textbox', { name: 'Weapon set name' })).toHaveValue('Mace and Tome (copy)');
  await setInput(page, 'Weapon set name', 'Staff', 'textbox');
  await page.getByRole('tab', { name: 'Compatibility matrix' }).click();
  const cell = page.getByLabel('Staff compatible with Lightbringer');
  await expect(cell).toBeChecked();
  await cell.click();
  await expect(cell).not.toBeChecked();
  await cell.click();
  await expect(cell).toBeChecked();
  await expect(page.getByLabel('Mace and Tome compatible with Lightbringer')).toBeChecked();
  await page.getByRole('tab', { name: 'Designer' }).click();

  // Player Preview
  await page.goto('/#/builds');
  await expect(page.getByRole('heading', { name: 'Player Preview' })).toBeVisible();
  await page.getByLabel('Class for new build').selectOption({ label: 'Lightbringer' });
  await page.getByRole('button', { name: 'New build' }).click();
  await expect(page).toHaveURL(/#\/builds\/bld_/);
  for (const n of ['Mend', 'Purge', 'Ward', 'Renew']) await page.getByRole('button', { name: new RegExp(`Class ability \\d+: ${n}`) }).click();
  await expect(page.getByRole('button', { name: /Class ability \d+: Halo/ })).toBeDisabled();
  await page.screenshot({ path: '/tmp/dbg/w2.png' });
  await page.getByLabel('Weapon set 1').selectOption({ label: 'Mace and Tome' });
  await page.getByLabel('Weapon set 2').selectOption({ label: 'Staff' });
  await expect(page.getByLabel('Hotbar 1')).toContainText('Mend');
  await expect(page.getByLabel('Hotbar 5')).toContainText('Mend');
  await page.getByRole('button', { name: 'Swap weapons' }).click();
  await expect(page.getByLabel('Hotbar 1')).toContainText('Mend'); // Staff is a duplicate: same abilities
  await expect(page.getByLabel('Hotbar 5')).toContainText('Mend');
  await page.getByLabel('Weapon set 2').selectOption('');
  await expect(page.getByLabel('Hotbar 1')).toContainText('—');
  await expect(page.getByLabel('Build issues')).toContainText('Weapon set 2 is empty');
  await setInput(page, 'Build name', 'Lightbringer PvP', 'textbox');
  await expect(page.getByLabel('Saved builds')).toContainText('Lightbringer PvP');
  await page.getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.getByRole('textbox', { name: 'Build name' })).toHaveValue('Lightbringer PvP (copy)');
  await page.reload();
  await expect(page.getByLabel('Hotbar 5')).toContainText('Mend');
  expect(errors).toEqual([]);
});
