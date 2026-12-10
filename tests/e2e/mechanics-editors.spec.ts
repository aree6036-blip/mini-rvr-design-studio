import { test, expect, type Locator, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { open, setInput, uploadResearch } from './helpers';

const SHOTS = '/mnt/project-files/design-studio/cme-icons/screenshots';
try {
  mkdirSync(SHOTS, { recursive: true });
} catch {
  /* network mount may be unavailable; screenshots are best effort */
}
const shot = async (page: Page, name: string, target?: Locator) => {
  try {
    if (target) await target.scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${SHOTS}/${name}.png` });
  } catch {
    /* best effort */
  }
};

/** Commit a quantity inside a scope. */
async function qin(scope: Locator, label: string, value: string) {
  const el = scope.getByRole('spinbutton', { name: label, exact: true });
  await el.fill(value);
  await el.press('Enter');
}

test.beforeAll(async ({ request }) => uploadResearch(request));

test('structured mechanics are fully editable: weapon tags, attributes, lifetimes, conditions, triggers, recipients, barrier, refresh, cc, follow-up', async ({ page }) => {
  test.setTimeout(150000);
  const errors: string[] = [];
  await open(page, '#/weapons', errors);

  // --- Weapon set with tag and hand types --------------------------------------------------
  await page.getByRole('button', { name: 'New weapon set' }).first().click();
  await expect(page).toHaveURL(/#\/weapons\/wpn_/);
  await setInput(page, 'Weapon set name', 'Greatsword Set', 'textbox');
  await page.getByRole('group', { name: 'Weapon tags', exact: true }).getByRole('combobox').selectOption('great_weapon');
  await expect(page.getByRole('group', { name: 'Weapon tags', exact: true })).toContainText('great weapon');
  await page.getByRole('textbox', { name: 'Weapon tags (custom)' }).fill('heavy');
  await page.getByRole('button', { name: 'Add custom Weapon tags' }).click();
  await expect(page.getByRole('group', { name: 'Weapon tags', exact: true })).toContainText('heavy');
  await setInput(page, 'Main-hand type', 'greatsword', 'textbox');
  await setInput(page, 'Off-hand type', 'none', 'textbox');
  await page.waitForTimeout(600);
  await shot(page, 'cme-weapon-tags');

  // --- Cleave (target of modifiers) ----------------------------------------------------------
  await page.goto('/#/abilities');
  await page.getByRole('button', { name: 'New ability' }).first().click();
  await expect(page).toHaveURL(/#\/abilities\/abl_/);
  await setInput(page, 'ability name', 'Cleave', 'textbox');
  await setInput(page, 'Cooldown', '12');
  await page.getByLabel('Add effect…').selectOption('area_damage');
  await setInput(page, 'Amount', '100');

  // --- Guard: barrier policy, cc duration, recipients, follow-up -------------------------------
  await page.getByRole('button', { name: 'New ability' }).first().click();
  await expect(page.getByRole('textbox', { name: 'ability name' })).toHaveValue('New ability');
  await setInput(page, 'ability name', 'Guard', 'textbox');
  await expect(page.locator('.editor-tab.active')).toContainText('Guard');
  await page.getByLabel('Add effect…').selectOption('barrier');
  const barrier = page.locator('.effect-card[data-effect-type="barrier"]');
  await qin(barrier, 'Amount', '100');
  await expect(barrier.getByLabel('Maximum capacity', { exact: true })).toHaveCount(0);
  await expect(barrier.getByLabel('"Stronger" compares', { exact: true })).toHaveCount(0);
  await barrier.getByLabel('Reapplication while active', { exact: true }).selectOption('replace_if_stronger');
  await barrier.getByLabel('"Stronger" compares', { exact: true }).selectOption('remaining_capacity');
  await barrier.getByLabel('Reapplication while active', { exact: true }).selectOption('add_capacity_to_cap');
  await expect(barrier.getByLabel('"Stronger" compares', { exact: true })).toHaveCount(0);
  await qin(barrier, 'Maximum capacity', '300');
  await expect(barrier.getByLabel('Maximum barrier stacks', { exact: true })).toHaveCount(0);
  await expect(page.getByTestId('generated-description')).toContainText('300');

  // Lifetime: fixed shows the duration; permanent hides it with a hint.
  await barrier.getByLabel('Lifetime', { exact: true }).selectOption('fixed');
  await qin(barrier, 'Duration', '8');
  await barrier.getByLabel('Lifetime', { exact: true }).selectOption('until_cancelled');
  await expect(barrier.getByRole('spinbutton', { name: 'Duration', exact: true })).toHaveCount(0);
  await expect(barrier.getByTestId('duration-hidden')).toContainText('Duration not used');

  // CC duration modifier
  await page.getByLabel('Add effect…').selectOption('cc_duration_modifier');
  const cc = page.locator('.effect-card[data-effect-type="cc_duration_modifier"]');
  await cc.getByLabel('Crowd-control category', { exact: true }).selectOption('all_movement_impairing');
  await qin(cc, 'Value', '-50');
  await qin(cc, 'Minimum duration', '1');
  await expect(page.getByTestId('generated-description')).toContainText(/movement-impairing|slow/i);
  await cc.getByLabel('Operation', { exact: true }).selectOption('add');
  await expect(cc.locator('.qty .unit').first()).toContainText('s');
  await cc.getByLabel('Operation', { exact: true }).selectOption('percent');

  // Recipients with radius, cap and exclude self
  await page.getByLabel('Add effect…').selectOption('direct_heal');
  const heal = page.locator('.effect-card[data-effect-type="direct_heal"]');
  await qin(heal, 'Amount', '50');
  await heal.getByRole('button', { name: 'Specify recipients' }).click();
  await expect(heal.getByLabel('Effect target', { exact: true })).toBeDisabled();
  await heal.getByLabel('Recipient type', { exact: true }).selectOption('nearby_allies');
  await qin(heal, 'Recipient radius', '20');
  await qin(heal, 'Recipient target cap', '5');
  await heal.getByLabel('Recipient include self', { exact: true }).selectOption('exclude');
  await heal.getByLabel('Recipient line of sight', { exact: true }).selectOption('required');
  await expect(page.getByTestId('generated-description')).toContainText(/20/);

  // Structured effect condition (weapon wielded, tag)
  await heal.getByRole('button', { name: 'Add effect condition' }).click();
  await heal.getByLabel('Effect structured condition 1 type', { exact: true }).selectOption('weapon_wielded');
  await heal.getByRole('group', { name: 'Weapon tags', exact: true }).getByRole('combobox').selectOption('great_weapon');
  await expect(heal.getByRole('group', { name: 'Weapon tags', exact: true })).toContainText('great weapon');

  // Follow-up action
  await page.getByRole('button', { name: 'Add follow-up' }).click();
  const fu = page.getByTestId('followup-editor');
  await expect(fu).toContainText('Replaces this ability in the same slot (no extra hotbar slot); player-activated; expiry restores the original');
  await fu.getByLabel('Follow-up unlock event', { exact: true }).selectOption('successful_block');
  await qin(fu, 'Initial state duration', '3');
  await qin(fu, 'Follow-up availability window', '4');
  await fu.getByLabel('Follow-up cooldown', { exact: true }).selectOption('shared');
  await fu.getByLabel('Follow-up on weapon swap', { exact: true }).selectOption('cancel');
  await fu.getByRole('button', { name: 'Create follow-up ability' }).click();
  await expect(fu.getByRole('link', { name: /Guard follow-up/ })).toBeVisible();
  await expect(fu.getByLabel('Follow-up ability', { exact: true })).toHaveValue(/abl_/);
  await expect(page.getByTestId('generated-description')).toContainText('Follow-up:');
  await expect(page.getByTestId('generated-description')).toContainText('Guard follow-up');
  await page.waitForTimeout(600);

  // Categorized validation
  const warnings = page.getByLabel('Validation warnings');
  await expect(warnings.locator('.warn-group').first()).toBeVisible();
  await expect(warnings).toContainText(/Incomplete draft|Design warning|Invalid data/);
  await shot(page, 'cme-followup', fu);
  await shot(page, 'cme-ability-editor', page.locator('.effect-card[data-effect-type="direct_heal"]'));

  // The follow-up link opens the created ability, which exists in the library.
  await fu.getByRole('link', { name: /Guard follow-up/ }).click();
  await expect(page.getByRole('textbox', { name: 'ability name' })).toHaveValue('Guard follow-up');
  await page.getByRole('link', { name: /Guard follow-up/ }).count();

  // --- Passive ----------------------------------------------------------------------------
  await page.goto('/#/passives');
  await page.getByRole('button', { name: 'New passive' }).first().click();
  await expect(page).toHaveURL(/#\/passives\/psv_/);
  await setInput(page, 'passive name', 'Great Weapon Mastery', 'textbox');
  const r1 = page.locator('.rule-card[data-rule-index="0"]');

  // Rule 1: always + weapon wielded (tag great_weapon) + attribute modifiers (permanent)
  await r1.locator('.flow-step.conditions').getByRole('button', { name: 'Add condition' }).click();
  await r1.getByLabel('Condition 1 type', { exact: true }).selectOption('weapon_wielded');
  await r1.locator('.flow-step.conditions').getByRole('group', { name: 'Weapon tags', exact: true }).getByRole('combobox').selectOption('great_weapon');
  await expect(r1.locator('.flow-step.conditions')).toContainText('great weapon');

  const fx1 = r1.locator('.flow-step.effects');
  await fx1.getByLabel('Add effect…').selectOption('attribute_modifier');
  await fx1.getByLabel('Add effect…').selectOption('attribute_modifier');
  await fx1.getByLabel('Add effect…').selectOption('attribute_modifier');
  const attr = fx1.locator('.effect-card[data-effect-type="attribute_modifier"]');
  await expect(attr).toHaveCount(3);
  // armor +15% relative
  await attr.nth(0).getByLabel('Attribute', { exact: true }).selectOption('armor');
  await attr.nth(0).getByLabel('Operation', { exact: true }).selectOption('percent');
  await qin(attr.nth(0), 'Value', '15');
  await attr.nth(0).getByLabel('Lifetime', { exact: true }).selectOption('while_weapon_wielded');
  await expect(attr.nth(0).getByTestId('duration-hidden')).toBeVisible();
  // crit chance received -5 pp
  await attr.nth(1).getByLabel('Attribute', { exact: true }).selectOption('crit_chance_received');
  await attr.nth(1).getByLabel('Operation', { exact: true }).selectOption('percentage_points');
  await qin(attr.nth(1), 'Value', '-5');
  await expect(attr.nth(1)).toContainText('relative % gives 9.5%');
  await expect(attr.nth(1)).toContainText('percentage points give 5%');
  await expect(attr.nth(1).locator('.qty .unit').first()).toContainText('pp');
  await attr.nth(1).getByLabel('Lifetime', { exact: true }).selectOption('while_enabled');
  // crit bonus received -15%
  await attr.nth(2).getByLabel('Attribute', { exact: true }).selectOption('crit_bonus_damage_received');
  await attr.nth(2).getByLabel('Operation', { exact: true }).selectOption('percent');
  await qin(attr.nth(2), 'Value', '-15');
  await attr.nth(2).getByLabel('Lifetime', { exact: true }).selectOption('while_enabled');
  // unsupported attribute shows a badge, then restore
  await attr.nth(2).getByLabel('Attribute', { exact: true }).selectOption('strength');
  await expect(attr.nth(2)).toContainText('unsupported:');
  await attr.nth(2).getByLabel('Attribute', { exact: true }).selectOption('crit_bonus_damage_received');
  await expect(attr.nth(2)).not.toContainText('unsupported:');
  await shot(page, 'cme-effect-attribute', attr.nth(1));

  // Modifiers (rule 1)
  const mods = r1.locator('.flow-step.modifiers');
  await mods.getByRole('button', { name: 'Add ability modifier' }).click();
  const m0 = mods.locator('[data-modifier-index="0"]');
  await m0.getByLabel('Add ability…').selectOption({ label: 'Cleave' });
  await m0.getByLabel('Modifier 1 property', { exact: true }).selectOption('cooldown');
  await m0.getByLabel('Modifier 1 operation', { exact: true }).selectOption('multiply');
  await qin(m0, 'Modifier 1 value', '0.5');
  await expect(m0.locator('.qty .unit').first()).toContainText('×');
  await mods.getByRole('button', { name: 'Add ability modifier' }).click();
  const m1 = mods.locator('[data-modifier-index="1"]');
  await m1.getByLabel('Add ability…').selectOption({ label: 'Cleave' });
  await m1.getByLabel('Modifier 2 property', { exact: true }).selectOption('add_effect');
  await m1.getByLabel('Choose effect to add…').selectOption('stun');
  await m1.getByRole('button', { name: 'Add modifier condition' }).click();
  await m1.getByLabel('Modifier 2 condition 1 type', { exact: true }).selectOption('weapon_wielded');
  await m1.getByRole('group', { name: 'Weapon tags', exact: true }).getByRole('combobox').selectOption('great_weapon');
  await expect(m1).toContainText('conditional');
  await mods.getByRole('button', { name: 'Add ability modifier' }).click();
  const m2 = mods.locator('[data-modifier-index="2"]');
  await m2.getByLabel('Add ability…').selectOption({ label: 'Cleave' });
  await m2.getByLabel('Modifier 3 property', { exact: true }).selectOption('damage');
  await qin(m2, 'Modifier 3 value', '10');
  await m2.getByRole('checkbox', { name: 'Enabled' }).uncheck();
  await expect(m2).toContainText('disabled');
  await expect(mods).toContainText('set → +flat → ×(1+Σ%) → ×multipliers');
  // Only this effect + replace effect
  await mods.getByRole('button', { name: 'Add ability modifier' }).click();
  const m3 = mods.locator('[data-modifier-index="3"]');
  await m3.getByLabel('Add ability…').selectOption({ label: 'Cleave' });
  await m3.getByLabel('Modifier 4 property', { exact: true }).selectOption('damage');
  await qin(m3, 'Modifier 4 value', '5');
  await m3.getByLabel('Modifier 4 only effect', { exact: true }).selectOption({ index: 1 });
  await m3.getByRole('button', { name: 'Duplicate modifier 4' }).click();
  await expect(mods.locator('[data-modifier-index]')).toHaveCount(5);
  await mods.getByRole('button', { name: 'Remove modifier 5', exact: true }).click();
  await m3.getByLabel('Modifier 4 property', { exact: true }).selectOption('replace_effect');
  await m3.getByLabel('Modifier 4 effect', { exact: true }).selectOption({ index: 1 });
  await m3.getByLabel('Choose replacement effect…').selectOption('direct_damage');
  await expect(m3).toContainText('Replacement effect');
  await shot(page, 'cme-passive-editor-modifiers', mods);

  // Rule 2: directional trigger, alternatives, event filters, restrictions, timing check
  await page.getByRole('button', { name: 'Add rule' }).click();
  const r2 = page.locator('.rule-card[data-rule-index="1"]');
  await r2.getByLabel('Trigger type', { exact: true }).selectOption('critical_hit');
  await expect(r2.locator('.flow-step.trigger')).toContainText('legacy');
  await r2.getByLabel('Trigger type', { exact: true }).selectOption('critical_hit_received');
  await expect(r2.getByTestId('trigger-flow')).toContainText('enemy → owner');
  await expect(r2.locator('.flow-step.trigger')).not.toContainText('legacy:');
  await r2.getByRole('button', { name: /Event filters/ }).click();
  await r2.getByLabel('Event delivery', { exact: true }).selectOption('direct');
  await r2.getByLabel('Event damage type', { exact: true }).selectOption('physical');
  await r2.getByLabel('Add source ability…').selectOption({ label: 'Cleave' });
  await r2.getByRole('checkbox', { name: 'Filter by source weapon' }).check();
  await r2.getByRole('group', { name: 'Source weapon filter' }).getByRole('group', { name: 'Weapon tags', exact: true }).getByRole('combobox').selectOption('great_weapon');
  await r2.getByRole('button', { name: /Add alternative trigger/ }).click();
  await r2.getByLabel('Alternative 1 type', { exact: true }).selectOption('successful_dodge');
  await qin(r2, 'Alternative 1 estimated rate', '0.1');
  await r2.getByRole('button', { name: 'Add alternative condition' }).click();
  await r2.getByLabel('Alternative 1 condition 1 type', { exact: true }).selectOption('enemy_nearby');
  await r2.getByLabel('Overlap between alternatives', { exact: true }).selectOption('overlapping');
  await expect(r2.locator('.flow-step.trigger')).toContainText('once per underlying event');
  await r2.getByRole('button', { name: 'Duplicate alternative 1', exact: true }).click();
  await expect(r2.locator('[data-alt-index]')).toHaveCount(2);
  await r2.getByRole('button', { name: 'Remove alternative 2', exact: true }).click();

  // Legacy weapon_equipped condition: ambiguity badge + explicit conversion
  const c2 = r2.locator('.flow-step.conditions');
  await c2.getByRole('button', { name: 'Add condition' }).click();
  await c2.getByLabel('Condition 1 type', { exact: true }).selectOption('weapon_equipped');
  await expect(c2.locator('.badge', { hasText: 'legacy, ambiguous' })).toBeVisible();
  await c2.getByRole('button', { name: /Convert to "currently wielded"/ }).click();
  await expect(c2.locator('.badge', { hasText: 'legacy, ambiguous' })).toHaveCount(0);
  await expect(c2.getByLabel('Condition 1 type', { exact: true })).toHaveValue('weapon_wielded');

  // Rule 2 effect + restrictions
  const fx2 = r2.locator('.flow-step.effects');
  await fx2.getByLabel('Add effect…').selectOption('block_enhancement');
  const rs = r2.locator('.flow-step.restrictions');
  await qin(rs, 'Effect duration', '5');
  await qin(rs, 'Internal cooldown', '0');
  await rs.getByLabel('Refresh behavior', { exact: true }).selectOption('no_refresh');
  await expect(rs.getByLabel('Stacking behavior', { exact: true })).toBeVisible();
  await rs.getByRole('button', { name: /Timing check/ }).click();
  await rs.getByLabel('Timing check trigger times', { exact: true }).fill('0, 1.5, 4');
  const tbl = rs.getByLabel('Timing check results');
  await expect(tbl).toContainText('expiry unchanged');
  await expect(tbl.locator('tbody tr')).toHaveCount(3);
  await shot(page, 'cme-timing-check', tbl);
  await rs.getByLabel('Refresh behavior', { exact: true }).selectOption('refresh');
  await expect(tbl).toContainText('refreshed');
  await rs.getByLabel('Refresh behavior', { exact: true }).selectOption('no_refresh');

  // Descriptions reflect the structure
  await page.waitForTimeout(600);
  const desc = page.getByTestId('generated-description');
  await expect(desc).toContainText(/critical/i);
  await expect(desc).toContainText(/great weapon/i);
  await expect(desc).toContainText(/armor/i);
  await shot(page, 'cme-passive-editor-rule', r2.locator('.flow-step.trigger'));
  await page.getByRole('region', { name: /Validation/ }).getByLabel('Validation warnings').count();
  expect(errors).toEqual([]);
});
