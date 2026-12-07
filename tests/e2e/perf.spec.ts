/**
 * DS-M8 performance measurements (spec section 25), taken in a real Chromium against the built app and a
 * fresh service data directory. Results are written to test-results/perf.json and printed.
 * Ceilings are deliberately generous sanity limits (a regression of an order of magnitude), not targets.
 * Run alone with `npm run perf`.
 */
import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { hasZip, newAbility, newClass, setInput, uploadResearch } from './helpers';

test.skip(!hasZip, 'research archive not available');
test.setTimeout(420000);

const results: Record<string, unknown> = {};
const round = (n: number) => Math.round(n * 10) / 10;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
const pct = (a: number[], p: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.ceil((p / 100) * a.length) - 1)]!;

/**
 * Change a control inside the page and measure until the visible text under `root` stops changing (in-page clock, no
 * Playwright latency). Returns -1 when the text never changed, so a no-op change cannot pass as "fast".
 */
async function settle(page: Page, arg: { root: string; target: string; kind: 'input' | 'select'; value: string }): Promise<number> {
  return page.evaluate(async ({ root, target, kind, value }) => {
    const rootEl = document.querySelector(root) as HTMLElement;
    const el = document.querySelector(target) as HTMLInputElement | HTMLSelectElement;
    let text = rootEl.textContent;
    let last: number | null = null;
    const t0 = performance.now();
    const proto = kind === 'input' ? HTMLInputElement.prototype : HTMLSelectElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event(kind === 'input' ? 'input' : 'change', { bubbles: true }));
    for (;;) {
      await new Promise((r) => setTimeout(r, 4));
      const now = performance.now();
      const cur = rootEl.textContent;
      if (cur !== text) {
        text = cur;
        last = now;
      }
      if ((last !== null && now - last > 250) || now - t0 > 5000) break;
    }
    return last === null ? -1 : last - t0;
  }, arg);
}

test.afterAll(() => {
  const env = {
    date: new Date().toISOString(),
    node: process.version,
    platform: `${os.platform()} ${os.release()} ${os.arch()}`,
    cpu: `${os.cpus()[0]?.model ?? 'unknown'} x${os.cpus().length}`,
    memoryGB: Math.round(os.totalmem() / 1e9),
    browser: 'Chromium (Playwright headless), viewport 1920x1080',
    note: 'Sandbox measurements, not the owner hardware. Wall-clock times include Playwright round trips (a few ms) except where marked in-page.',
  };
  mkdirSync('test-results', { recursive: true });
  const out = { environment: env, results };
  writeFileSync('test-results/perf.json', JSON.stringify(out, null, 2));
  console.log('PERF RESULTS\n' + JSON.stringify(out, null, 2));
});

test('measure import, startup, search, class editing, balance, backup and export', async ({ page, request }) => {
  await uploadResearch(request);

  // 1. Initial import: empty browser store, research archive stored by the service (import + first render of the dashboard).
  let t0 = Date.now();
  await page.goto('/');
  await expect(page.locator('.stat').first()).toContainText('3,280', { timeout: 120000 });
  const importMs = Date.now() - t0;
  results.initialResearchImportMs = { ms: importMs, what: '3,280 records parsed from the service archive and written to IndexedDB, until the dashboard shows the count (includes page load)' };
  expect(importMs).toBeLessThan(90000);
  const start = page.getByRole('button', { name: 'Start with an empty workspace' });
  if (await start.isVisible().catch(() => false)) await start.click();

  // 2. Startup with an existing store (reload to dashboard with data).
  const startup: number[] = [];
  for (let i = 0; i < 5; i++) {
    t0 = Date.now();
    await page.reload();
    await expect(page.locator('.stat').first()).toContainText('3,280', { timeout: 60000 });
    startup.push(Date.now() - t0);
    if (await start.isVisible().catch(() => false)) await start.click();
  }
  results.startupMs = { median: median(startup), runs: startup, what: 'reload until the dashboard shows data (store already populated)' };
  expect(median(startup)).toBeLessThan(20000);

  // 3. Search response over 3,280 records (in-page: input event until the results DOM settles; includes the app's debounce, if any).
  await page.goto('/#/research');
  await expect(page.getByTestId('result-count')).toContainText('3,280 of 3,280', { timeout: 60000 });
  await page.waitForTimeout(500);
  const search: Record<string, number> = {};
  for (const q of ['shield', 'heal', 'knockback', 'bleed', 'a']) {
    const ms = round(await settle(page, { root: 'main', target: 'input[aria-label="Search research"]', kind: 'input', value: q }));
    expect(ms, `query "${q}" changed the results`).toBeGreaterThanOrEqual(0);
    search[q] = ms;
    await settle(page, { root: 'main', target: 'input[aria-label="Search research"]', kind: 'input', value: '' });
  }
  await page.getByRole('textbox', { name: 'Search research' }).fill('shield');
  await expect(page.getByTestId('result-count')).not.toContainText('3,280 of'); // the query really filtered the list
  await page.getByRole('textbox', { name: 'Search research' }).fill('');
  await expect(page.getByTestId('result-count')).toContainText('3,280 of');
  results.searchResponseMs = { perQuery: search, max: Math.max(...Object.values(search)), what: 'input event to settled results list/count, in-page clock' };
  expect(Math.max(...Object.values(search))).toBeLessThan(5000);

  console.log('perf: seeding');
  // Seed a class with six abilities for the editing and balance measurements.
  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot'];
  for (const n of names) await newAbility(page, n, 'direct_damage', 'Amount', '150');
  console.log('perf: abilities done');
  await newClass(page, 'Tank', 'Perf Class', names);
  console.log('perf: class done');

  // 4. Class editing responsiveness: keystroke -> two animation frames (React render + paint) while typing in the class name.
  // newClass leaves the class open in the builder.
  await expect(page.getByRole('textbox', { name: 'Class name' })).toHaveValue('Perf Class');
  const lat = await page.evaluate(async () => {
    const el = document.querySelector('input[aria-label="Class name"]') as HTMLInputElement;
    el.focus();
    const out: number[] = [];
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    for (const ch of 'Perf Class edited quickly') {
      const t = performance.now();
      set.call(el, el.value + ch);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      out.push(performance.now() - t);
    }
    return out;
  });
  results.classEditKeystrokeMs = { median: round(median(lat)), p95: round(pct(lat, 95)), max: round(Math.max(...lat)), keystrokes: lat.length, what: 'class name field, input event to second animation frame, six-ability class open in the builder' };
  expect(pct(lat, 95)).toBeLessThan(1000);
  await page.getByRole('textbox', { name: 'Class name' }).press('Enter');
  await setInput(page, 'Class name', 'Perf Class', 'textbox');

  // 5. Balance recalculation: switch subject to the class, then change the scenario and measure the re-analysis.
  await page.goto('/#/balance');
  await page.getByLabel('Subject kind').selectOption('class');
  await page.getByLabel('Subject class').selectOption({ label: 'Perf Class' });
  await expect(page.getByLabel('Balance results')).toContainText('Alpha', { timeout: 30000 });
  const scenarios = await page.getByLabel('Balance scenario').locator('option').evaluateAll((o) => (o as HTMLOptionElement[]).map((x) => x.value));
  const bal: number[] = [];
  let unchanged = 0;
  for (let i = 0; i < 12; i++) {
    const v = scenarios[(i + 1) % scenarios.length]!;
    const ms = round(await settle(page, { root: '[aria-label="Balance results"]', target: 'select[aria-label="Balance scenario"]', kind: 'select', value: v }));
    if (ms >= 0) bal.push(ms); // scenarios that do not affect single-target damage legitimately leave the text unchanged
    else unchanged++;
  }
  expect(bal.length, 'at least some scenario changes altered the analysis').toBeGreaterThan(0);
  const tabs: Record<string, number> = {};
  for (const tab of ['Side-by-side', 'Passives', 'Survivability & weapons', 'Dimensions']) {
    const t = Date.now();
    await page.getByRole('tab', { name: new RegExp(`^${tab.replace(/[&]/g, '\\&')}`) }).click();
    await expect(page.getByLabel('Balance results')).toBeVisible();
    tabs[tab] = Date.now() - t;
  }
  results.balanceRecalculationMs = { scenarioChange: { median: median(bal), max: Math.max(...bal), runs: bal, changesWithoutVisibleDifference: unchanged }, tabSwitchWallClockMs: tabs, abilities: names.length, what: 'scenario change on a 6-ability class (in-page, DOM settled); tab switches are wall-clock' };
  expect(Math.max(...bal)).toBeLessThan(5000);

  // 6. Backup creation through the service (payload = whole design workspace; research is not duplicated into backups).
  await page.goto('/#/backup');
  t0 = Date.now();
  await page.getByRole('button', { name: 'Create backup now' }).click();
  await expect(page.locator('.toast').filter({ hasText: /Backup written|No changes/ }).first()).toBeVisible({ timeout: 60000 });
  const backupMs = Date.now() - t0;
  const list = (await (await request.get('/api/backups', { headers: { 'X-MRVR-Client': 'mini-rvr-design-studio' } })).json()).backups as { size: number }[];
  results.backupCreationMs = { ms: backupMs, backupBytes: list[0]?.size ?? null, what: 'click to confirmation: export workspace, POST, atomic write, read-back verification' };
  expect(backupMs).toBeLessThan(30000);

  // 7. Export durations (saved to the service exports folder).
  await page.goto('/#/transfer?tab=export');
  const exp: Record<string, number> = {};
  for (const format of ['json', 'markdown', 'package', 'pdf']) {
    await page.getByLabel('Export format').selectOption(format);
    t0 = Date.now();
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await expect(page.getByTestId('export-result')).toBeVisible({ timeout: 90000 });
    exp[format] = Date.now() - t0;
  }
  results.exportMs = { perFormat: exp, what: 'class with six abilities: click to saved-file confirmation (json, markdown, 14-file ZIP package, PDF)' };
  expect(Math.max(...Object.values(exp))).toBeLessThan(60000);
});
