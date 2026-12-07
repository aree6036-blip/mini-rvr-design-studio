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

test('compare and coverage workspace', async ({ page }) => {
  const errors: string[] = [];
  await open(page, '#/compare', errors);
  await expect(page.getByText('Create a class in the')).toBeVisible();

  // Seed: abilities with effects, two classes, a passive in a mastery node, a weapon set, a build.
  await newAbility(page, 'Smash', 'direct_damage', 'Amount', '200');
  await newAbility(page, 'Barrier', 'damage_mitigation', 'Magnitude', '30');
  await newAbility(page, 'Mend', 'direct_heal', 'Amount', '150');
  await newAbility(page, 'Daze', 'stun', 'Duration', '2');

  await newClass(page, 'Tank', 'Bastion', ['Smash', 'Barrier']);
  await slot(page, 'node:0:0').click();
  await page.getByRole('button', { name: 'Choose passive…' }).click();
  await page.getByLabel('Search picker').fill('Fortify');
  await page.getByRole('button', { name: /Create "Fortify"/ }).click();
  await expect(slot(page, 'node:0:0')).toContainText('Fortify');
  await newClass(page, 'Healer', 'Mender', ['Mend']);

  await page.goto('/#/passives');
  await page.getByLabel('passives library').getByText('Fortify').first().click();
  await page.locator('.flow-step.effects').getByLabel('Add effect…').selectOption('damage_mitigation');
  await setInput(page, 'Magnitude', '15');

  await page.goto('/#/weapons');
  await page.getByRole('button', { name: 'New weapon set' }).first().click();
  await expect(page).toHaveURL(/#\/weapons\/wpn_/);
  await setInput(page, 'Weapon set name', 'Hammer', 'textbox');
  await setInput(page, 'Base damage', '100');
  await setInput(page, 'Attack interval', '2');
  await slot(page, 'w:0').click();
  await page.getByRole('button', { name: 'Choose ability for slot 1' }).click();
  await page.getByLabel('Search picker').fill('Daze');
  await page.getByRole('listbox', { name: 'Picker results' }).getByRole('option', { name: /Daze/ }).click();
  await expect(slot(page, 'w:0')).toContainText('Daze');
  await page.getByRole('group', { name: 'Compatible classes' }).getByLabel('Bastion').check();

  await page.goto('/#/builds');
  await page.getByLabel('Class for new build').selectOption({ label: 'Bastion' });
  await page.getByRole('button', { name: 'New build' }).click();
  await expect(page).toHaveURL(/#\/builds\/bld_/);
  await page.getByRole('button', { name: /Class ability \d+: Smash/ }).click();
  await page.getByLabel('Weapon set 1').selectOption({ label: 'Hammer' });
  await setInput(page, 'Build name', 'Bastion PvP', 'textbox');
  await expect(page.getByLabel('Saved builds')).toContainText('Bastion PvP');

  // Compare tab
  await page.goto('/#/compare');
  await expect(page.getByRole('heading', { name: 'Compare & Coverage' })).toBeVisible();
  await expect(page.getByLabel('Column 1 kind')).toBeVisible();
  await expect(page.getByLabel('Column 2 kind')).toBeVisible();
  await expect(page.getByLabel('Assumptions')).toContainText('scenario');
  await expect(page.getByRole('table', { name: 'Comparison' })).toContainText('Offensive potential');
  await expect(page.getByRole('table', { name: 'Comparison' })).toContainText('Personal survivability');
  await expect(page.getByRole('table', { name: 'Comparison' })).not.toContainText(/NaN|Infinity/);

  await page.getByLabel('Column 1 kind').selectOption('class');
  await page.getByLabel('Column 1 Class').selectOption({ label: 'Bastion' });
  await page.getByLabel('Column 2 kind').selectOption('snapshot');
  await expect(page.getByLabel('Column 2 Snapshot')).toContainText('No snapshots yet');
  await page.getByLabel('Column 2 kind').selectOption('weapon');
  await page.getByLabel('Column 2 Weapon set').selectOption({ label: 'Hammer' });
  await expect(page.getByLabel('Assumptions')).toContainText('different scopes');
  await page.getByLabel('Column 2 kind').selectOption('class');
  await page.getByLabel('Column 2 Class').selectOption({ label: 'Mender' });

  // Build column, duplicate it, change temporary overrides.
  await page.getByRole('button', { name: 'Add column' }).click();
  await page.getByLabel('Column 3 kind').selectOption('build');
  await page.getByLabel('Column 3 Saved build').selectOption({ label: 'Bastion: Bastion PvP' });
  await page.getByLabel('Column 3 Saved build').locator('xpath=ancestor::th').getByText(/Temporary overrides/).click();
  await page.getByRole('button', { name: 'Duplicate column 3' }).click();
  await expect(page.getByLabel('Column 4 kind')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add column' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Duplicate column 3' })).toBeDisabled();
  await page.getByLabel('Column 4 Saved build').locator('xpath=ancestor::th').getByText(/Temporary overrides/).click();
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Column 4 add point to path 1' }).click();
  await expect(page.getByLabel('Column 4 path 1 rank')).toHaveText('2/10');
  await page.getByRole('button', { name: 'Column 4 remove point from path 1' }).click();
  await page.getByRole('button', { name: 'Column 4 add point to path 1' }).click();
  await page.getByLabel('Column 4 active weapon').selectOption('1');
  await page.getByLabel('Column 4 passive Fortify').uncheck();
  await expect(page.getByRole('table', { name: 'Comparison' })).toContainText('(modified)');
  await expect(page.getByLabel('Column 3 path 1 rank')).toHaveText('0/10');
  await page.getByRole('button', { name: 'Column 3 reset overrides' }).isDisabled();
  await page.getByLabel('Column 4 passive Fortify').check();
  await page.getByRole('button', { name: 'Column 4 reset overrides' }).click();
  await page.getByRole('button', { name: 'Column 4 add point to path 1' }).click();
  await page.getByRole('button', { name: 'Column 4 add point to path 1' }).click();
  await expect(page.getByLabel('difference to column 1').first()).toBeVisible();

  // Contributors, warnings link, scenarios.
  await page.getByRole('table', { name: 'Comparison' }).locator('summary', { hasText: 'Contributors' }).first().click();
  await expect(page.getByRole('table', { name: 'Comparison' }).getByRole('link', { name: /Smash|Barrier|Mend|Daze|Fortify/ }).first()).toBeVisible();
  await expect(page.getByRole('table', { name: 'Comparison' }).getByRole('link', { name: /open warning/ }).first()).toHaveAttribute('href', /balance\?(class|build)=/);
  await page.getByLabel('Balance scenario').selectOption({ label: 'Warband combat' });
  await page.getByLabel('Same scenario for all columns').uncheck();
  const selects = page.getByRole('table', { name: 'Comparison' }).getByLabel('Balance scenario');
  await expect(selects).toHaveCount(4);
  await selects.nth(1).selectOption({ label: 'Small-group combat' });
  await expect(page.getByLabel('Assumptions')).toContainText('different scenarios');
  await page.getByRole('button', { name: 'Remove column 4' }).click();
  await expect(page.getByLabel('Column 4 kind')).toHaveCount(0);

  // Quick setups.
  await page.getByRole('button', { name: 'Compare all classes' }).click();
  await expect(page.getByLabel('Column 2 Class')).toBeVisible();
  await expect(page.getByLabel('Column 1 Class')).toHaveValue(/cls_/);
  await expect(page.getByLabel('Column 3 kind')).toHaveCount(0);
  await page.getByLabel('Build for scenario comparison').selectOption({ label: 'Bastion: Bastion PvP' });
  await page.getByRole('button', { name: 'This build across scenarios' }).click();
  await expect(page.getByLabel('Column 4 Saved build')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Same scenario for all columns' })).not.toBeChecked();
  await expect(page.getByLabel('Assumptions')).toContainText('different scenarios');
  await page.getByRole('checkbox', { name: 'Same scenario for all columns' }).check();

  // Coverage tab
  await page.getByRole('tab', { name: 'Coverage' }).click();
  await expect(page).toHaveURL(/tab=coverage/);
  await expect(page.getByText('Derived from current assignments; not a statement of final class design.')).toBeVisible();
  const matrix = page.getByRole('table', { name: 'Coverage matrix' });
  await expect(matrix).toContainText('Direct damage');
  await expect(matrix).toContainText('Stun');
  await expect(matrix).toContainText(/covered by \d of 2/);
  await page.getByRole('button', { name: /Direct damage in Bastion/ }).click();
  await expect(page.getByLabel('Coverage contributors')).toContainText('Smash');
  await expect(page.getByLabel('Coverage contributors').getByRole('link', { name: 'Smash' })).toHaveAttribute('href', /abilities\/abl_/);
  await page.getByRole('button', { name: /Damage mitigation in Bastion/ }).click();
  await expect(page.getByLabel('Coverage contributors')).toContainText('Fortify');

  // Source filters: weapon-only shows Stun (from Daze via Hammer).
  await page.getByRole('checkbox', { name: 'Base' }).uncheck();
  await page.getByRole('checkbox', { name: 'Mastery' }).uncheck();
  await expect(matrix.getByRole('button', { name: /Direct damage in Bastion/ })).toHaveCount(0);
  await expect(matrix.getByRole('button', { name: /Stun in Bastion/ })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Base' }).check();
  await page.getByRole('checkbox', { name: 'Mastery' }).check();
  await page.getByRole('checkbox', { name: 'Weapon' }).uncheck();
  await page.getByRole('checkbox', { name: 'Weapon' }).check();
  await page.getByRole('checkbox', { name: 'Include mechanic tags' }).uncheck();
  await expect(matrix).not.toContainText('Mechanic tags');
  await page.getByRole('checkbox', { name: 'Include mechanic tags' }).check();
  await page.getByRole('checkbox', { name: 'Show uncovered mechanics' }).uncheck();
  const withoutUncovered = await matrix.locator('tbody tr').count();
  await page.getByRole('checkbox', { name: 'Show uncovered mechanics' }).check();
  expect(await matrix.locator('tbody tr').count()).toBeGreaterThan(withoutUncovered);
  await page.getByLabel('Group filter').selectOption({ label: 'Crowd control' });
  await expect(matrix).toContainText('Stun');
  await expect(matrix).not.toContainText('Direct damage');
  await page.getByLabel('Group filter').selectOption('');
  await page.getByLabel('Filter mechanics').fill('heal');
  await expect(matrix).toContainText('Direct healing');
  await expect(matrix).not.toContainText('Stun');
  await page.getByLabel('Filter mechanics').fill('');

  // Class selection and equipped build mode.
  await page.getByRole('button', { name: 'Remove Mender' }).click();
  await expect(matrix).toContainText(/covered by \d of 1/);
  await page.getByRole('button', { name: 'All classes' }).click();
  await page.getByLabel('Coverage mode').selectOption('build');
  await expect(page.getByLabel('Build for Bastion')).toContainText('Bastion PvP');
  await expect(page.getByText('Mender: no build')).toBeVisible();
  await expect(matrix).toContainText('Mender (no build)');
  await page.getByLabel('Build for Bastion').selectOption({ label: 'Bastion PvP' });
  await expect(matrix.getByRole('button', { name: /Direct damage in Bastion/ })).toBeVisible();

  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  expect(dl.suggestedFilename()).toBe('coverage-matrix.csv');
  await page.getByLabel('Coverage mode').selectOption('class');

  // Persistence: tab and columns survive reload.
  await page.reload();
  await expect(page.getByRole('table', { name: 'Coverage matrix' })).toBeVisible();
  await page.getByRole('tab', { name: 'Compare' }).click();
  await expect(page.getByLabel('Column 4 kind')).toBeVisible();
  if (process.env.MRVR_SHOTS) {
    await page.screenshot({ path: `${process.env.MRVR_SHOTS}/compare.png`, fullPage: false });
    await page.getByRole('tab', { name: 'Coverage' }).click();
    await page.screenshot({ path: `${process.env.MRVR_SHOTS}/coverage.png`, fullPage: false });
  }
  expect(errors).toEqual([]);
});
