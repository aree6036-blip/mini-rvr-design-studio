import { test, expect } from '@playwright/test';
import { open, setInput, uploadResearch } from './helpers';

test.beforeAll(async ({ request }) => uploadResearch(request));

test('ability designer: properties, effects, description, balance, copy, duplicate, variant, approval lock', async ({ page }) => {
  const errors: string[] = [];
  await open(page, '#/abilities', errors);
  await page.getByRole('button', { name: 'New ability' }).first().click();
  await expect(page).toHaveURL(/#\/abilities\/abl_/);
  await setInput(page, 'ability name', 'Shield Slam', 'textbox');
  await expect(page.locator('.editor-tab.active')).toContainText('Shield Slam');

  // Standard properties with units and explicit unknown state.
  await page.getByLabel('Ability category').selectOption('class');
  await page.getByLabel('Primary archetype').selectOption('Tank');
  await page.getByLabel('Activation type').selectOption('cast');
  await setInput(page, 'Cooldown', '10');
  await setInput(page, 'Cast time', '1');
  await setInput(page, 'Range', '8');
  await page.getByLabel('Target type').selectOption('enemy');
  await setInput(page, 'Resource cost', '25');
  await setInput(page, 'Counterplay', 'Dodge the wind-up', 'textbox');

  // Effects: add, edit, duplicate, reorder, remove.
  await page.getByLabel('Add effect…').selectOption('direct_damage');
  await setInput(page, 'Amount', '200');
  await page.getByLabel('Add effect…').selectOption('stun');
  await setInput(page, 'Duration', '2');
  await page.getByLabel('Add effect…').selectOption('custom');
  await setInput(page, 'Effect description', 'Generates threat', 'textbox');
  await expect(page.locator('.effect-card')).toHaveCount(3);
  await page.getByRole('button', { name: 'Duplicate effect 2' }).click();
  await expect(page.locator('.effect-card')).toHaveCount(4);
  await page.getByRole('button', { name: 'Remove effect 3' }).click();
  await expect(page.locator('.effect-card')).toHaveCount(3);
  await page.getByRole('button', { name: 'Move effect 2 up' }).click();
  await expect(page.locator('.effect-card').first()).toHaveAttribute('data-effect-type', 'stun');

  // Generated description + manual supplement; live balance estimate.
  await expect(page.getByTestId('generated-description')).toContainText('200');
  await page.getByLabel('Description mode').selectOption('manual');
  await page.getByRole('textbox', { name: 'Detailed description' }).fill('Slam the target with your shield.');
  await page.getByRole('textbox', { name: 'Detailed description' }).blur();
  const metrics = page.getByLabel('Balance metrics');
  await expect(metrics).toContainText('Damage per use');
  await expect(metrics).toContainText('200 HP');
  await expect(metrics).toContainText('Damage per cooldown second');
  await page.getByLabel('Balance scenario').selectOption({ label: 'Warband combat' });
  await expect(page.getByLabel('Validation warnings')).toContainText('Custom effect not included');

  // Duplicate (button) and copy properties into the copy.
  await page.locator('.designer-head').getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'ability name' })).toHaveValue('Shield Slam (copy)');
  await page.getByRole('button', { name: 'New ability' }).first().click();
  await expect(page.getByRole('textbox', { name: 'ability name' })).toHaveValue('New ability');
  await setInput(page, 'ability name', 'Blank Strike', 'textbox');
  await page.getByRole('button', { name: 'Copy properties from…' }).click();
  await page.getByLabel('Source ability').selectOption({ label: 'Shield Slam' });
  await page.getByLabel('Copy effects').selectOption('replace');
  await page.getByRole('dialog').getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Cooldown', exact: true })).toHaveValue('10');
  await expect(page.locator('.effect-card')).toHaveCount(3);

  // Variant keeps a link to its origin.
  await page.locator('.designer-head').getByRole('button', { name: 'Variant', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'ability name' })).toHaveValue('Blank Strike (variant)');
  await expect(page.getByRole('link', { name: /variant of/ })).toBeVisible();

  // Approved definitions are read-only; "Create new draft" makes an editable copy.
  await page.getByLabel('Design status').selectOption('approved');
  await expect(page.getByText(/is approved and read-only/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'ability name' })).toBeDisabled();
  await page.getByRole('button', { name: 'Create new draft' }).click();
  await expect(page.getByRole('textbox', { name: 'ability name' })).toHaveValue('Blank Strike (variant) (draft)');
  await expect(page.getByRole('textbox', { name: 'ability name' })).toBeEnabled();

  // Library filters, tabs and removal (unused → deleted).
  await page.getByLabel('Filter by status').selectOption('approved');
  await expect(page.getByLabel('abilities library').locator('.vrow')).toHaveCount(1);
  await page.getByLabel('Filter by status').selectOption('');
  await page.locator('.designer-head').getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.locator('.toast').last()).toContainText('deleted');
  await page.getByRole('button', { name: /^Close / }).first().click();

  // Undo restores the deleted ability.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByLabel('abilities library')).toContainText('Blank Strike (variant) (draft)');
  expect(errors).toEqual([]);
});

test('passive designer: rules, triggers, conditions, effects, modifiers, restrictions, modified abilities', async ({ page }) => {
  const errors: string[] = [];
  await open(page, '#/abilities', errors);
  await page.getByRole('button', { name: 'New ability' }).first().click();
  await setInput(page, 'ability name', 'Cleave', 'textbox');
  await setInput(page, 'Cooldown', '12');
  await page.getByLabel('Add effect…').selectOption('area_damage');
  await setInput(page, 'Amount', '100');

  await page.goto('/#/passives');
  await page.getByRole('button', { name: 'New passive' }).first().click();
  await expect(page).toHaveURL(/#\/passives\/psv_/);
  await setInput(page, 'passive name', 'Battle Rhythm', 'textbox');
  await page.getByLabel('Passive category').selectOption('ability_modifier');

  // Trigger with type-specific inputs.
  await page.getByLabel('Trigger type').selectOption('use_ability');
  await page.locator('.flow-step.trigger').getByLabel('Add ability…').selectOption({ label: 'Cleave' });
  await page.getByLabel('Trigger type').selectOption('health_threshold');
  await page.getByLabel('Threshold direction').selectOption('below');
  await setInput(page, 'Trigger threshold', '35');
  await page.getByLabel('Trigger type').selectOption('successful_block');
  await setInput(page, 'Estimated trigger rate', '0.2');

  // Conditions with AND/OR and NOT.
  await page.getByRole('button', { name: 'Add condition' }).click();
  await page.getByRole('button', { name: 'Add condition' }).click();
  await page.getByLabel('Condition 2 type').selectOption('enemy_nearby');
  await setInput(page, 'Condition 2 threshold', '3');
  await page.getByLabel('Condition logic').selectOption('any');
  await expect(page.locator('.condition-row').nth(1)).toContainText('OR');
  await page.locator('.condition-row').first().getByLabel('NOT').check();
  await page.getByRole('button', { name: 'Remove condition 1' }).click();

  // Effects inside the rule.
  await page.locator('.flow-step.effects').getByLabel('Add effect…').selectOption('damage_mitigation');
  await setInput(page, 'Magnitude', '10');

  // Ability modifier: -25% cooldown on Cleave → original vs modified values.
  await page.getByRole('button', { name: 'Add ability modifier' }).click();
  await page.locator('.flow-step.modifiers').getByLabel('Add ability…').selectOption({ label: 'Cleave' });
  await page.getByLabel('Modifier 1 property').selectOption('cooldown');
  await setInput(page, 'Modifier 1 value', '-25');
  const mod = page.getByRole('region', { name: /Modified abilities/ });
  await expect(mod).toContainText('Cleave');
  await expect(mod).toContainText('12 s');
  await expect(mod).toContainText('9 s');

  // Add-effect modifier.
  await page.getByRole('button', { name: 'Add ability modifier' }).click();
  await page.getByLabel('Modifier 2 scope').selectOption('all_abilities');
  await page.getByLabel('Modifier 2 property').selectOption('add_effect');
  await page.locator('.flow-step.modifiers').getByLabel('Choose effect to add…').selectOption('slow');
  await expect(mod).toContainText('Added effect: Slow');
  await page.getByRole('button', { name: 'Remove modifier 2' }).click();

  // Restrictions and validation.
  await setInput(page, 'Activation probability', '150');
  await expect(page.getByLabel('Validation warnings')).toContainText('outside 0-100%');
  await setInput(page, 'Activation probability', '50');
  await setInput(page, 'Internal cooldown', '6');
  await page.getByLabel('Stacking behavior').selectOption('unbounded');
  await expect(page.getByLabel('Validation warnings')).toContainText('unbounded');
  await page.getByLabel('Stacking behavior').selectOption('refresh');
  await page.getByLabel('Prevent recursion (effects cannot re-trigger this rule)').uncheck();

  // Balance estimate uses the trigger rate.
  await expect(page.getByLabel('Balance metrics').first()).toContainText('Estimated activations per minute');

  // Rules: duplicate, reorder, remove.
  await page.getByRole('button', { name: 'Duplicate rule 1' }).click();
  await expect(page.locator('.rule-card')).toHaveCount(2);
  await page.getByRole('button', { name: 'Move rule 2 up' }).click();
  await page.getByRole('button', { name: 'Remove rule 2' }).click();
  await expect(page.locator('.rule-card')).toHaveCount(1);
  await page.getByRole('button', { name: 'Add rule' }).click();
  await expect(page.locator('.rule-card')).toHaveCount(2);

  // Generated description reflects the rules.
  await expect(page.getByTestId('generated-description')).toContainText('Ability modifier');
  await expect(page.getByTestId('generated-description')).toContainText('Cleave');

  // Research reference picker.
  await page.getByRole('button', { name: 'Add research reference' }).click();
  await page.getByRole('textbox', { name: 'Search research references' }).fill('guard');
  const add = page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).first();
  if (await add.isVisible().catch(() => false)) {
    await add.click();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await expect(page.getByRole('region', { name: /Source research \(1\)/ })).toBeVisible();
  } else {
    await page.getByRole('button', { name: 'Close dialog' }).click();
  }

  // The ability shows the passive that modifies it.
  await page.goto('/#/abilities');
  await page.getByLabel('abilities library').getByText('Cleave').click();
  await expect(page.getByRole('region', { name: /Modified by passives/ })).toContainText('Battle Rhythm');
  expect(errors).toEqual([]);
});
