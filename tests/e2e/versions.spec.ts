import { test, expect, type Page } from '@playwright/test';
import { open, setInput } from './helpers';

const slot = (page: Page, key: string) => page.locator(`[data-slot="${key}"]`).first();
const lib = (page: Page, name: string) => page.getByRole('listbox', { name: /library|Research records/ }).getByRole('option', { name, exact: true }).first();

async function newAbility(page: Page, name: string, effect: string, field: string, value: string) {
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
}

async function newClass(page: Page, template: string, name: string, abilities: string[]) {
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

const row = (page: Page, name: string | RegExp) => page.getByRole('option', { name, exact: typeof name === 'string' });

test('versions and experiments workspace', async ({ page }) => {
  const errors: string[] = [];
  await open(page, '#/versions', errors);
  await expect(page.getByRole('heading', { name: 'Versions & Experiments' })).toBeVisible();
  await expect(page.getByText('No classes yet')).toBeVisible();

  await newAbility(page, 'Smash', 'direct_damage', 'Amount', '200');
  await newAbility(page, 'Barrier', 'damage_mitigation', 'Magnitude', '30');
  await newClass(page, 'Tank', 'Bastion', ['Smash', 'Barrier']);

  // Snapshot button + Ctrl+Shift+S in the Class Builder
  await page.getByRole('button', { name: /^Snapshot/ }).click();
  await expect(page.getByText(/Snapshot ".*" created/).first()).toBeVisible();
  await page.keyboard.press('Control+Shift+S');
  await page.waitForTimeout(500);

  await page.goto('/#/versions');
  await row(page, 'Class Bastion').click();
  await expect(page).toHaveURL(/class=cls_/);
  await expect(row(page, /^Snapshot /)).toHaveCount(2);

  // Filter classes
  await page.getByLabel('Filter classes').fill('zzz');
  await expect(page.getByText('No classes match.')).toBeVisible();
  await page.getByLabel('Filter classes').fill('');

  // New snapshot dialog with a note (button)
  await page.getByRole('button', { name: 'New snapshot' }).click();
  await page.getByRole('textbox', { name: 'Snapshot name' }).fill('Before tuning');
  await page.getByRole('textbox', { name: 'Change note' }).fill('baseline for tuning');
  await page.getByRole('button', { name: 'Create snapshot', exact: true }).last().click();
  await expect(page).toHaveURL(/snapshot=snp_/);
  await expect(page.getByLabel('Snapshot name').first()).toHaveValue('Before tuning');

  // Edit note, verify integrity, archive/unarchive
  await page.getByLabel('Snapshot note').fill('edited note');
  await page.getByLabel('Snapshot note').blur();
  await expect(row(page, /^Snapshot Before tuning/)).toContainText('edited note');
  await page.getByRole('button', { name: 'Verify integrity' }).click();
  await expect(page.getByText(/Integrity verified/)).toBeVisible();

  // Edit the shared ability after the snapshot (cooldown), snapshot stays unchanged
  await page.goto('/#/abilities');
  await page.getByLabel('abilities library').getByText('Smash').first().click();
  await expect(page.getByRole('textbox', { name: 'ability name' })).toHaveValue('Smash');
  await setInput(page, 'Cooldown', '25');
  await expect(page.getByRole('spinbutton', { name: 'Cooldown', exact: true })).toHaveValue('25');
  await page.waitForTimeout(800);

  await page.goto('/#/versions?tab=versions');
  await row(page, 'Class Bastion').click();
  await row(page, /^Snapshot Before tuning/).click();
  await expect(page.getByText(/Before: "Before tuning"/)).toBeVisible();
  await expect(page.getByLabel('Abilities changes')).toContainText('Smash');
  await expect(page.getByLabel('Abilities changes')).toContainText('10 s');
  await expect(page.getByLabel('Abilities changes')).toContainText('25 s');

  // Compare with another snapshot
  const other = page.getByLabel('Compare with');
  await other.selectOption({ index: 1 });
  await expect(page.getByText(/Before: "Before tuning"/)).toBeVisible();
  await other.selectOption({ index: 0 });

  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await expect(page.getByText('archived').first()).toBeVisible();
  await page.getByText('Show archived').click();
  await page.getByRole('button', { name: 'Unarchive' }).click();
  await page.getByText('Show archived').click();

  // Open in Compare
  await page.getByRole('button', { name: 'Open in Compare' }).click();
  await expect(page).toHaveURL(/#\/compare/);
  await expect(page.getByRole('table', { name: 'Comparison' })).toBeVisible();
  await expect(page.getByLabel('Column 1 kind')).toHaveValue('snapshot');
  await page.goBack();

  // Restore as draft: Smash changed -> recreated as a variant
  await row(page, /^Snapshot Before tuning/).click();
  await page.getByRole('button', { name: 'Restore as draft' }).click();
  await page.getByRole('button', { name: 'Restore as new draft' }).click();
  await expect(page.getByRole('dialog', { name: 'Restored as new draft' })).toBeVisible();
  await expect(page.getByLabel('Recreated variants')).toContainText('Smash');
  await page.getByRole('button', { name: 'Stay here' }).click();

  // Delete unlocked snapshot (confirm)
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(row(page, /^Snapshot Before tuning/)).toHaveCount(0);

  // Approval: status select creates a locked snapshot; delete is disabled for it
  await row(page, 'Class Bastion').click();
  await page.getByLabel('Class status').selectOption('approved');
  await page.getByRole('dialog').getByRole('button', { name: 'Lock and snapshot' }).click();
  const approved = row(page, /Approved: Bastion/);
  await expect(approved).toBeVisible();
  await approved.click();
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
  await expect(page.getByLabel('Snapshot name').first()).toHaveValue(/Approved: Bastion/);

  // Experiment from a snapshot
  await page.getByRole('button', { name: 'Create experiment' }).click();
  await page.getByRole('textbox', { name: 'Hypothesis' }).fill('Is barrier too strong?');
  await page.getByRole('button', { name: 'Create experiment', exact: true }).last().click();
  await expect(page).toHaveURL(/tab=experiments/);
  await expect(page.getByLabel('Experiment name')).toHaveValue(/Experiment on/);

  // Edit hypothesis / notes, compare, save, archive
  await page.getByLabel('Hypothesis').fill('Barrier is too strong');
  await page.getByLabel('Hypothesis').blur();
  await page.getByLabel('Experiment notes').fill('try 20 percent');
  await page.getByLabel('Experiment notes').blur();
  await page.getByRole('button', { name: 'Compare with original' }).click();
  await expect(page.getByText(/Original vs working class/)).toBeVisible();
  await page.getByRole('button', { name: 'Hide comparison' }).click();
  await page.getByRole('button', { name: 'Save experiment' }).click();
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Open in Compare' }).click();
  await expect(page).toHaveURL(/#\/compare/);
  await page.goBack();
  await page.getByRole('button', { name: 'Open working class' }).click();
  await expect(page).toHaveURL(/#\/classes\/cls_/);
  await page.goBack();
  await page.getByRole('button', { name: 'Archive', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByText('No experiments yet.')).toBeVisible();
  await page.getByText('Show archived experiments').click();
  await row(page, /Experiment on/).click();
  await page.getByRole('button', { name: 'Unarchive' }).click();
  await expect(page.getByText('Archived', { exact: true })).toHaveCount(0);

  // Experiment from a class + Ctrl+Shift+S from elsewhere opens the dialog
  await page.getByRole('tab', { name: 'Versions' }).click();
  await row(page, 'Class Bastion').click();
  await page.getByRole('button', { name: 'Create experiment' }).click();
  await page.getByRole('button', { name: 'Create experiment', exact: true }).last().click();
  await expect(page).toHaveURL(/tab=experiments/);
  await page.goto('/#/rules');
  // Wait for the route to actually render: pressing the shortcut while the router still shows the
  // previous /versions page made the Versions handler run instead of the global one (flaky under load).
  await expect(page.getByRole('heading', { name: 'Combat Rules' }).first()).toBeVisible();
  await page.keyboard.press('Control+Shift+S');
  await expect(page).toHaveURL(/#\/versions/);
  await expect(page.getByRole('dialog', { name: 'Create snapshot' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();

  expect(errors).toEqual([]);
});
