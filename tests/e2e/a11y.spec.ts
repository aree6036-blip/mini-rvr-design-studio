/** DS-M8 accessibility: axe on every workspace view in dark and light theme; 1366x768 layout smoke tour. */
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { open, seedTour, uploadResearch, visitAll } from './helpers';

test.beforeAll(async ({ request }) => uploadResearch(request));
test.setTimeout(480000);

for (const theme of ['dark', 'light'] as const) {
  test(`axe: no serious or critical violations on any workspace view (${theme} theme)`, async ({ page }) => {
    const errors: string[] = [];
    await open(page, '#/', errors);
    const routes = await seedTour(page);
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    if ((await page.locator('html').getAttribute('data-theme')) !== theme) throw new Error('theme not applied');
    // make the preference stick across navigations
    const toggle = page.getByRole('button', { name: 'Toggle theme' });
    if ((await page.locator('html').getAttribute('data-theme')) !== theme) await toggle.click();
    // rule -> unique offending nodes (target + first failure line) -> views where it was seen
    const found = new Map<string, Map<string, { summary: string; views: Set<string> }>>();
    await visitAll(page, routes, async (view) => {
      if ((await page.locator('html').getAttribute('data-theme')) !== theme) await toggle.click();
      const r = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        // WCAG 2.5.3 label-in-name is deliberately not enforced: slot, list-row and stepper widgets carry stable descriptive
        // accessible names ("Base slot 1: Smash", "Class Bastion") that other tests and screen-reader users rely on, while
        // their visible text is longer. Listed in KNOWN_LIMITATIONS.md.
        .disableRules(['label-content-name-mismatch'])
        .analyze();
      for (const v of r.violations.filter((x) => x.impact === 'serious' || x.impact === 'critical')) {
        const m = found.get(`${v.impact}/${v.id}`) ?? new Map();
        found.set(`${v.impact}/${v.id}`, m);
        for (const n of v.nodes) {
          const k = n.target.join(' ');
          const e = m.get(k) ?? { summary: (n.failureSummary ?? '').split('\n').slice(1, 3).join(' ').slice(0, 200), views: new Set<string>() };
          e.views.add(view);
          m.set(k, e);
        }
      }
    });
    const failures = [...found].map(([rule, nodes]) => `${rule}: ${nodes.size} unique node(s)\n` + [...nodes].slice(0, 400).map(([t, e]) => `    ${t} -- ${e.summary} (e.g. ${[...e.views][0]}, ${e.views.size} view(s))`).join('\n'));
    mkdirSync('test-results', { recursive: true });
    writeFileSync(`test-results/a11y-${theme}.txt`, failures.join('\n') || 'no violations');
    expect(failures.join('\n')).toBe('');
    expect(errors).toEqual([]);
  });
}

test('1366x768: shell does not overflow horizontally and main controls are reachable on every workspace', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const errors: string[] = [];
  await open(page, '#/', errors);
  const routes = await seedTour(page);
  const problems: string[] = [];
  await visitAll(page, routes, async (view) => {
    const m = await page.evaluate(() => {
      const de = document.documentElement;
      const main = document.querySelector('main')!.getBoundingClientRect();
      const side = document.querySelector('nav.sidebar')!.getBoundingClientRect();
      const top = document.querySelector('header.topbar')!.getBoundingClientRect();
      return { docOverflow: de.scrollWidth - de.clientWidth, bodyOverflow: document.body.scrollWidth - de.clientWidth, mainRight: main.right, vw: de.clientWidth, side: side.right, topRight: top.right, mainBottom: main.bottom, vh: de.clientHeight };
    });
    if (m.docOverflow > 0 || m.bodyOverflow > 0) problems.push(`${view}: page overflows horizontally by ${m.docOverflow}px`);
    if (m.mainRight > m.vw + 1) problems.push(`${view}: main extends beyond the viewport`);
    if (m.topRight > m.vw + 1) problems.push(`${view}: top bar extends beyond the viewport`);
    if (m.mainBottom > m.vh + 1) problems.push(`${view}: main extends below the viewport`);
    // the page heading is reachable (visible and inside the viewport)
    const h = page.locator('main h1, main h2, main input[aria-label*="name" i]').first();
    if (!(await h.isVisible().catch(() => false))) problems.push(`${view}: no visible heading or title field`);
  });
  // shell controls are reachable and visible
  for (const name of ['Search everything… Ctrl K', 'Toggle theme', 'Undo']) await expect(page.getByRole('button', { name })).toBeVisible();
  expect(problems).toEqual([]);
  expect(errors).toEqual([]);
});
