import { test, expect } from '@playwright/test';
import { hasZip, open, uploadResearch } from './helpers';

test.skip(!hasZip, 'research archive not available');

test.beforeAll(async ({ request }) => uploadResearch(request));

test('research library: search, filter, annotate, shortlist, families, compare and adapt', async ({ page }) => {
  const errors: string[] = [];
  await open(page, '#/research', errors);
  const count = page.getByTestId('result-count');
  await expect(count).toContainText('3,280 of 3,280', { timeout: 60000 });

  // Filters combine and reset.
  await page.locator('.filters').getByLabel('RoR', { exact: true }).check();
  await expect(count).toContainText('1,514 of');
  await page.locator('.filters').getByLabel('passive', { exact: true }).check();
  await expect(count).toContainText('518 of'); // 472 tactics + 24 career mechanics + 22 renown abilities
  await page.locator('.filters').getByRole('button', { name: 'Reset' }).click();
  await expect(count).toContainText('3,280 of');

  // Full-text search over name / description / source description.
  await page.getByRole('textbox', { name: 'Search research' }).fill('Walk Between Worlds');
  await expect(page.locator('.rrow[data-rid]').first()).toContainText('Walk Between Worlds');
  await page.locator('.rrow[data-rid]').first().click();
  const insp = page.getByLabel('Research inspector');
  await expect(insp.getByRole('heading', { name: 'Walk Between Worlds' })).toBeVisible();
  await expect(insp).toContainText('Cooldown');
  await expect(insp).toContainText('30 s');

  // Annotations (never modify the record).
  await insp.getByRole('button', { name: 'Add favorite' }).click();
  await expect(insp.getByRole('button', { name: 'Remove favorite' })).toBeVisible();
  await insp.getByLabel('Corrected primary archetype').selectOption('Tank');
  await expect(insp).toContainText('corrected: Tank');
  await insp.getByLabel('Review status').selectOption('reviewed');
  await insp.getByLabel('Relevance').selectOption('high');
  await insp.getByLabel('Applicability').selectOption('standalone_active');
  await insp.getByRole('textbox', { name: 'Design notes' }).fill('Good escape for a skirmisher.');
  await insp.getByRole('textbox', { name: 'Design notes' }).blur();

  // Shortlists view: create a shortlist and add the record from the inspector.
  await page.getByRole('tab', { name: 'Shortlists' }).click();
  await page.getByRole('textbox', { name: 'New shortlist name' }).fill('Escapes');
  await page.getByRole('button', { name: 'Create' }).click();
  await insp.getByLabel('Add to shortlist…').selectOption({ label: 'Escapes' });
  await expect(page.locator('.family-detail')).toContainText('Walk Between Worlds');

  // Custom mechanic family.
  await page.getByRole('tab', { name: 'Mechanic families' }).click();
  await page.getByRole('textbox', { name: 'New custom family name' }).fill('Phase shifts');
  await page.getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('textbox', { name: 'Family name' })).toHaveValue('Phase shifts');
  await insp.getByLabel('Add custom family…').selectOption({ label: 'Phase shifts' });
  await expect(page.locator('.family-detail')).toContainText('Walk Between Worlds');

  // Favorites filter.
  await page.getByRole('tab', { name: 'Table' }).click();
  await page.getByRole('textbox', { name: 'Search research' }).fill('');
  await page.locator('.filters').getByLabel('Favorites only', { exact: true }).check();
  await expect(count).toContainText('1 of');
  await page.locator('.filters').getByRole('button', { name: 'Reset' }).click();

  // Compare two records via bulk selection.
  await page.getByRole('textbox', { name: 'Search research' }).fill('guard');
  await page.getByRole('checkbox', { name: /^Select / }).nth(0).check();
  await page.getByRole('checkbox', { name: /^Select / }).nth(1).check();
  await page.getByRole('button', { name: 'Compare selected' }).click();
  await expect(page.getByLabel('Side-by-side comparison')).toBeVisible();
  await page.getByRole('button', { name: 'Clear selection' }).click();

  // Cards view renders.
  await page.getByRole('tab', { name: 'Cards' }).click();
  await expect(page.locator('.rcard').first()).toBeVisible();

  // Adapt creates an ability and opens the designer; the source stays linked.
  await page.getByRole('tab', { name: 'Table' }).click();
  await page.getByRole('textbox', { name: 'Search research' }).fill('Walk Between Worlds');
  await page.locator('.rrow[data-rid]').first().click();
  await insp.getByRole('button', { name: 'Adapt as ability' }).click();
  await expect(page).toHaveURL(/#\/abilities\/abl_/);
  await expect(page.getByRole('textbox', { name: 'ability name' })).toHaveValue('Walk Between Worlds');
  await expect(page.getByRole('region', { name: /Source research/ })).toContainText('Walk Between Worlds');
  await expect(page.getByRole('spinbutton', { name: 'Cooldown', exact: true })).toHaveValue(''); // source numbers not copied

  // Back in the library, the record shows its adaptation.
  await page.goto('/#/research');
  await page.getByRole('textbox', { name: 'Search research' }).fill('Walk Between Worlds');
  await page.locator('.rrow[data-rid]').first().click();
  await expect(insp).toContainText('Mini RvR adaptations (1)');
  expect(errors).toEqual([]);
});
