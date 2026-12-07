import { test, expect, type Page } from '@playwright/test';
import { open, setInput } from './helpers';

async function newAbility(page: Page, name: string, cooldown: string, effects: { type: string; field: string; value: string }[]) {
  const prev = page.url();
  await page.getByRole('button', { name: 'New ability' }).first().click();
  await expect(page).toHaveURL(/#\/abilities\/abl_/);
  await expect.poll(() => page.url()).not.toBe(prev);
  await setInput(page, 'ability name', name, 'textbox');
  await page.getByLabel('Primary archetype').selectOption('Tank');
  await setInput(page, 'Cooldown', cooldown);
  for (const e of effects) {
    await page.getByLabel('Add effect…').selectOption(e.type);
    await setInput(page, e.field, e.value);
  }
  await expect(page.locator('.effect-card')).toHaveCount(effects.length);
  return page.url();
}

test('balance lab: subjects, scenarios, side-by-side, build overrides, tabs, warning acknowledgement and re-open', async ({ page }) => {
  test.setTimeout(300000);
  const errors: string[] = [];
  await open(page, '#/abilities', errors);

  // Seed: two abilities with effects.
  const pulseUrl = await newAbility(page, 'Bulwark Pulse', '4', [
    { type: 'direct_damage', field: 'Amount', value: '200' },
    { type: 'invulnerability', field: 'Duration', value: '5' },
  ]);
  await newAbility(page, 'Heavy Strike', '10', [{ type: 'direct_damage', field: 'Amount', value: '300' }]);

  // Seed: class with both abilities as base slots and a passive in the rank 2 node of path 1.
  await page.goto('/#/classes');
  await page.getByRole('button', { name: 'Tank' }).click();
  await expect(page).toHaveURL(/#\/classes\/cls_/);
  await setInput(page, 'Class name', 'Test Warden', 'textbox');
  for (const [i, name] of [[0, 'Bulwark Pulse'], [1, 'Heavy Strike']] as const) {
    await page.locator(`[data-slot="base:${i}"]`).first().click();
    await page.getByRole('button', { name: 'Choose ability…' }).click();
    await page.getByLabel('Search picker').fill(name);
    await page.getByRole('listbox', { name: 'Picker results' }).getByRole('option', { name: new RegExp(name) }).first().click();
    await expect(page.locator(`[data-slot="base:${i}"]`).first()).toContainText(name);
  }
  await page.locator('[data-slot="node:0:0"]').first().click();
  await page.getByRole('button', { name: 'Choose passive…' }).click();
  await page.getByLabel('Search picker').fill('Stone Skin');
  await page.getByRole('button', { name: /Create "Stone Skin"/ }).click();
  await expect(page.locator('[data-slot="node:0:0"]').first()).toContainText('Stone Skin');

  // Seed: a saved build of this class.
  await page.goto('/#/builds');
  await page.getByLabel('Class for new build').selectOption({ label: 'Test Warden' });
  await page.getByRole('button', { name: 'New build' }).click();
  await expect(page).toHaveURL(/#\/builds\/bld_/);
  const buildId = page.url().split('/').pop()!;

  // Balance Lab: empty state first, then the class subject.
  await page.goto('/#/balance');
  await expect(page.getByRole('heading', { name: 'Balance Lab' })).toBeVisible();
  await expect(page.getByLabel('Balance results')).toContainText('Choose what to analyse');
  await page.getByLabel('Subject class').selectOption({ label: 'Test Warden' });
  await expect(page.getByLabel('Loadout scope')).toContainText('Class potential');
  await expect(page.getByRole('link', { name: 'provisional rules' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Edit scenarios' })).toBeVisible();
  const table = page.getByRole('table', { name: 'Ability metrics' });
  const pulseRow = table.locator('tr', { hasText: 'Bulwark Pulse' });
  await expect(pulseRow).toContainText('200');
  await expect(table.locator('tr', { hasText: 'Heavy Strike' })).toContainText('300');
  await expect(table).not.toContainText(/DPS|NaN|Infinity/);
  const before = await table.locator('tr', { hasText: 'Heavy Strike' }).innerText();

  // Scenario change changes expected values; conditional checkbox is operable.
  await page.getByLabel('Balance scenario').selectOption({ label: 'Warband combat' });
  await expect(table.locator('tr', { hasText: 'Heavy Strike' })).not.toHaveText(before);
  await page.getByLabel('Apply conditional modifiers').uncheck();
  await page.getByLabel('Apply conditional modifiers').check();

  // Select two abilities and compare side by side.
  await page.getByLabel('Select Bulwark Pulse for comparison').check();
  await page.getByLabel('Select Heavy Strike for comparison').check();
  await page.getByRole('button', { name: /Compare selected/ }).click();
  const cmp = page.getByRole('table', { name: 'Ability comparison' });
  await expect(cmp).toContainText('Direct properties');
  await expect(cmp).toContainText('Bulwark Pulse');
  await expect(cmp).toContainText('Heavy Strike');
  await expect(page.getByLabel('Scenario assumptions').last()).toContainText('enemies');
  await expect(cmp).toContainText('Individual effects');
  await page.getByRole('tab', { name: 'Abilities' }).click();
  await page.getByRole('button', { name: 'Clear selection' }).click();

  // Dimensions on the class subject: contributors are listed in collapsible details.
  await page.getByRole('tab', { name: 'Dimensions' }).click();
  await page.locator('[aria-label^="Dimension "] summary').first().click();
  await expect(page.locator('[aria-label^="Dimension "] details[open]')).toHaveCount(1);
  await page.getByRole('tab', { name: 'Abilities' }).click();

  // Build subject with temporary overrides.
  await page.getByLabel('Subject kind').selectOption('build');
  await page.getByLabel('Subject build').selectOption(buildId);
  await expect(page.getByLabel('Temporary overrides')).toContainText('Temporary overrides (not saved)');
  await page.getByRole('button', { name: 'Add point to path 1' }).click();
  await page.getByRole('button', { name: 'Add point to path 1' }).click();
  await expect(page.getByLabel('Path 1 points')).toHaveText('2/10');
  await page.getByRole('button', { name: 'Remove point from path 1' }).click();
  await page.getByRole('button', { name: 'Add point to path 1' }).click();
  await page.getByLabel('Active weapon set override').selectOption('1');
  const toggle = page.getByLabel('Passive toggles').getByRole('checkbox', { name: /Stone Skin/ });
  await expect(toggle).toBeVisible();
  await toggle.uncheck();
  await toggle.check();
  await page.getByRole('button', { name: 'Reset overrides' }).click();
  await expect(page.getByLabel('Path 1 points')).toHaveText('0/10');
  await page.getByRole('button', { name: 'Add point to path 1' }).click();
  await page.getByRole('button', { name: 'Add point to path 1' }).click();

  // Passives, survivability, dimensions.
  await page.getByRole('tab', { name: 'Passives' }).click();
  await expect(page.getByLabel('Passive Stone Skin')).toContainText('enabled');
  await page.getByRole('tab', { name: 'Survivability & weapons' }).click();
  await expect(page.getByRole('table', { name: 'Survivability metrics' })).toContainText('Effective health');
  await expect(page.getByRole('table', { name: 'Stat values in use' })).toContainText('global rules');
  await page.getByRole('tab', { name: 'Dimensions' }).click();
  await expect(page.getByText('No overall score: dimensions are not comparable to each other.')).toBeVisible();
  await expect(page.locator('[aria-label^="Dimension "]')).toHaveCount(9);

  // Other subject kinds, and deep links.
  await page.getByLabel('Subject kind').selectOption('abilities');
  await page.getByLabel('Add ability…').selectOption({ label: 'Heavy Strike' });
  await page.getByRole('tab', { name: 'Abilities' }).click();
  await expect(page.getByRole('table', { name: 'Ability metrics' })).toContainText('Heavy Strike');
  await page.getByLabel('Add passive…').selectOption({ label: 'Stone Skin' });
  await page.getByLabel('Subject kind').selectOption('weapon');
  await expect(page.getByLabel('Balance results')).toContainText(/No weapon sets yet|Choose what to analyse/);
  await page.goto(`/#/balance?build=${buildId}`);
  await expect(page.getByLabel('Subject build')).toHaveValue(buildId);

  // Warnings: acknowledge with a justification, then change the inputs and see it re-open.
  await page.getByLabel('Subject kind').selectOption('class');
  await page.getByRole('tab', { name: /^Warnings/ }).click();
  const openList = page.getByLabel('Open warnings');
  const immunity = openList.locator('.warn-item', { hasText: 'permanent uptime' });
  await expect(immunity).toBeVisible();
  await page.getByLabel('Severity filter').selectOption('error');
  await page.getByLabel('Severity filter').selectOption('all');
  await immunity.getByRole('button', { name: 'Acknowledge…' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Acknowledge' })).toBeDisabled();
  await dialog.getByLabel('Justification').fill('Intended: a short invulnerability window');
  await dialog.getByRole('button', { name: 'Acknowledge' }).click();
  const ackd = page.getByLabel('Acknowledged warnings');
  await expect(ackd).toContainText('Intended: a short invulnerability window');
  await expect(openList).not.toContainText('permanent uptime');

  // Dismiss another warning (optional justification), then re-open it manually.
  const other = openList.locator('.warn-item').first();
  if (await other.isVisible().catch(() => false)) {
    await other.getByRole('button', { name: 'Dismiss…' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Dismiss' }).click();
    await expect(ackd.getByRole('button', { name: 'Re-open' })).toHaveCount(2);
    await ackd.getByRole('button', { name: 'Re-open' }).last().click();
    await expect(ackd.getByRole('button', { name: 'Re-open' })).toHaveCount(1);
  }

  // Editing the cooldown changes the warning's inputs: it re-opens automatically.
  await page.goto(`/${pulseUrl.slice(pulseUrl.indexOf('#'))}`);
  await setInput(page, 'Cooldown', '3');
  await page.waitForTimeout(600);
  await page.goto('/#/balance');
  await page.getByRole('tab', { name: /^Warnings/ }).click();
  await expect(page.getByLabel('Open warnings').locator('.warn-item', { hasText: 'permanent uptime' })).toBeVisible();
  if (process.env.MRVR_SHOTS) {
    await page.screenshot({ path: `${process.env.MRVR_SHOTS}/balance-warnings.png` });
    await page.getByRole('tab', { name: /^Abilities/ }).click();
    await page.screenshot({ path: `${process.env.MRVR_SHOTS}/balance-abilities.png` });
    await page.getByRole('tab', { name: /^Dimensions/ }).click();
    await page.screenshot({ path: `${process.env.MRVR_SHOTS}/balance-dimensions.png` });
  }
  expect(errors).toEqual([]);
});
