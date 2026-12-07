/** DS-M8 offline verification: every network request of a full tour stays on the local service (127.0.0.1). */
import { test, expect } from '@playwright/test';
import { open, seedTour, uploadResearch, visitAll } from './helpers';

test.beforeAll(async ({ request }) => uploadResearch(request));

test('a tour of every workspace only talks to 127.0.0.1 and works with all external networks blocked', async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!);
  const requests: string[] = [];
  const blocked: string[] = [];
  // Anything that is not the local service is aborted AND recorded: the app must not even try.
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    const local = u.hostname === '127.0.0.1' && u.port === origin.port;
    const inline = u.protocol === 'data:' || u.protocol === 'blob:';
    if (local || inline) return route.continue();
    blocked.push(route.request().url());
    return route.abort();
  });
  page.on('request', (r) => requests.push(r.url()));
  const errors: string[] = [];
  await open(page, '#/', errors);
  const routes = await seedTour(page);
  const views: string[] = [];
  await visitAll(page, routes, async (v) => void views.push(v));
  // exports (incl. the PDF generator) and backups are local too
  await page.goto('/#/transfer?tab=export');
  for (const format of ['pdf', 'package']) {
    await page.getByLabel('Export format').selectOption(format);
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(page.getByTestId('export-result')).toBeVisible({ timeout: 60000 });
  }
  await page.goto('/#/backup');
  await page.getByRole('button', { name: 'Create backup now' }).click();
  await expect(page.locator('.toast').filter({ hasText: /Backup written|No changes/ }).first()).toBeVisible();

  expect(views.length).toBeGreaterThan(30);
  expect(requests.length).toBeGreaterThan(10);
  const nonLocal = requests.filter((u) => {
    const x = new URL(u);
    return !(x.protocol === 'data:' || x.protocol === 'blob:' || (x.hostname === '127.0.0.1' && x.port === origin.port));
  });
  expect(nonLocal, 'requests to non-local hosts').toEqual([]);
  expect(blocked, 'requests that had to be blocked').toEqual([]);
  expect(errors).toEqual([]);
});
