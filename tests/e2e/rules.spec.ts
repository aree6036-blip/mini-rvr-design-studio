import { test, expect } from '@playwright/test';
import { open, setInput } from './helpers';

test('rules workspace: rules, scenarios, targets, class overrides', async ({ page }) => {
  const errors: string[] = [];
  await open(page, '#/rules', errors);
  await expect(page.getByRole('heading', { name: 'Combat Rules' })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Provisional status' })).toContainText('Provisional placeholder values');

  // Edit a rule, derived panel changes.
  const before = await page.getByTestId('ehp-physical').textContent();
  await setInput(page, 'Max health', '2000');
  await expect(page.getByTestId('ehp-physical')).not.toHaveText(before!);
  await page.getByLabel('Damage model', { exact: true }).selectOption('armor_rating');
  await setInput(page, 'Armor constant', '500');
  await expect(page.getByLabel('Derived values')).toContainText('rating / (rating + 500)');
  await page.getByLabel('Damage model', { exact: true }).selectOption('flat_mitigation');
  await expect(page.getByRole('spinbutton', { name: 'Armor constant', exact: true })).toBeDisabled();
  await setInput(page, 'Mitigation cap', '100');
  await expect(page.getByLabel('Validation warnings').first()).toContainText('100%');
  await setInput(page, 'Mitigation cap', '80');

  // damage types, other fields
  await page.getByRole('textbox', { name: 'New damage type' }).fill('void');
  await page.getByRole('button', { name: 'Add type' }).click();
  await expect(page.getByRole('region', { name: 'Health & damage model section' })).toContainText('void');
  await page.getByRole('button', { name: 'Remove void' }).click();
  for (const l of ['Crit chance', 'Crit damage bonus', 'Block chance', 'Parry chance', 'Dodge chance', 'Resource capacity', 'Resource regeneration', 'Movement speed', 'CC immunity duration', 'Healing suppression', 'Healing modifier', 'Area target cap', 'Global cooldown', 'Weapon swap cooldown', 'Base armor', 'Base resistance']) await setInput(page, l, '12');
  await page.getByLabel('Buff stacking', { exact: true }).selectOption('additive');
  await page.getByLabel('Debuff stacking', { exact: true }).selectOption('multiplicative');
  await page.getByLabel('Rules notes', { exact: true }).fill('note');
  await page.getByLabel('Rules notes', { exact: true }).blur();

  // provisional toggle
  await page.getByRole('checkbox', { name: 'Provisional' }).click();
  await expect(page.getByRole('status', { name: 'Provisional status' })).toContainText('no longer provisional');
  await page.getByRole('checkbox', { name: 'Provisional' }).click();

  // DR steps
  const drBox = page.getByRole('checkbox', { name: 'Diminishing returns' });
  if (!(await drBox.isChecked())) { await drBox.click(); await expect(drBox).toBeChecked(); }
  await page.getByRole('button', { name: 'Add DR step' }).click();
  const n = 4;
  await expect(page.getByLabel('Diminishing return steps').getByRole('spinbutton')).toHaveCount(n);
  await setInput(page, `DR step ${n}`, '33');
  await expect(page.getByRole('spinbutton', { name: `DR step ${n}`, exact: true })).toHaveValue('33');
  await page.getByRole('button', { name: `Remove DR step ${n}` }).click();
  await expect(page.getByLabel('Diminishing return steps').getByRole('spinbutton')).toHaveCount(n - 1);
  await drBox.click();
  await expect(drBox).not.toBeChecked();

  // reset
  await page.getByRole('button', { name: 'Reset to provisional defaults' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset to provisional defaults' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Max health', exact: true })).not.toHaveValue('2000');

  // scenarios
  await page.getByRole('tab', { name: 'Scenarios' }).click();
  await expect(page).toHaveURL(/tab=scenarios/);
  await expect(page.getByText('not simulated encounters')).toBeVisible();
  await page.getByRole('button', { name: 'New scenario' }).click();
  await expect(page.getByRole('option', { name: /^Custom scenario$/ })).toHaveAttribute('aria-selected', 'true');
  await setInput(page, 'Scenario name', 'My raid', 'textbox');
  await expect(page.getByRole('option', { name: /My raid/ })).toBeVisible();
  await setInput(page, 'Encounter duration', '75');
  await setInput(page, 'Hit probability', '150');
  await setInput(page, 'Nearby enemies', '7');
  await expect(page.getByRole('spinbutton', { name: 'Nearby enemies', exact: true })).toHaveValue('7');
  await page.getByRole('button', { name: 'Duplicate' }).click();
  await expect(page.getByRole('option', { name: /My raid \(copy\)/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('option', { name: /My raid \(copy\)/ })).toBeVisible();
  await page.getByRole('button', { name: 'Delete scenario' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('option', { name: /My raid \(copy\)/ })).toHaveCount(0);
  await page.getByRole('option', { name: /Duel/ }).click();
  await setInput(page, 'Incoming damage', '999');
  await page.getByRole('button', { name: 'Reset to defaults' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reset' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Incoming damage', exact: true })).toHaveValue('250');

  // targets
  await page.getByRole('tab', { name: 'Balance targets' }).click();
  await page.getByRole('button', { name: 'Add target' }).click();
  await setInput(page, 'Target label New target', 'Cheap cooldowns', 'textbox');
  await page.getByLabel('Metric Cheap cooldowns').selectOption('cooldown');
  await page.getByLabel('Scope Cheap cooldowns').selectOption('category');
  await page.getByLabel('Category Cheap cooldowns').selectOption('mastery');
  await page.getByLabel('Scope Cheap cooldowns').selectOption('archetype');
  await page.getByLabel('Archetype Cheap cooldowns').selectOption('Tank');
  await page.getByLabel('Scope Cheap cooldowns').selectOption('capstone');
  await page.getByLabel('Scope Cheap cooldowns').selectOption('all');
  await setInput(page, 'Min Cheap cooldowns', '30');
  await setInput(page, 'Max Cheap cooldowns', '10');
  await expect(page.getByText('Min is above max.')).toBeVisible();
  await setInput(page, 'Max Cheap cooldowns', '60');
  await setInput(page, 'Notes Cheap cooldowns', 'n', 'textbox');
  await page.getByRole('checkbox', { name: /Enabled Cheap cooldowns/ }).click();
  await page.getByRole('checkbox', { name: /Enabled Cheap cooldowns/ }).click();
  await page.getByLabel('Balance scenario', { exact: true }).selectOption({ index: 0 });
  await page.getByRole('button', { name: 'Delete target Cheap cooldowns' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByLabel('Target label Cheap cooldowns')).toHaveCount(0);

  // class overrides
  await page.goto('/#/classes');
  await page.getByRole('button', { name: 'Tank' }).click();
  await expect(page).toHaveURL(/#\/classes\/cls_/);
  await setInput(page, 'Class name', 'Rules Warden', 'textbox');
  await page.goto('/#/rules?tab=classes');
  await expect(page.getByRole('link', { name: 'Rules Warden' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Class stat overrides' })).toBeVisible();
  await page.getByRole('link', { name: 'Rules Warden' }).click();
  await expect(page).toHaveURL(/#\/classes\/cls_/);
  expect(errors).toEqual([]);
});
