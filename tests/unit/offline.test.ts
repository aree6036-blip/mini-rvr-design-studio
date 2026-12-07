// @vitest-environment node
/**
 * Offline guarantee (DS-M8): the built application references no external resources. Any URL string left in the bundle must
 * be an inert namespace, documentation/licence text or known dead library code (never fetched; the service CSP also blocks it).
 * Skipped when `dist/` has not been built.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const DIST = path.resolve(import.meta.dirname, '../../dist');

// host -> why it is acceptable
const INERT: Record<string, string> = {
  'www.w3.org': 'XML/SVG/MathML namespace identifiers',
  'json-schema.org': 'JSON Schema $schema identifiers (zod / exports)',
  'react.dev': 'React error message documentation links (strings only)',
  'reactrouter.com': 'React Router warning text',
  'github.com': 'library licence / issue references in comments',
  'tinyurl.com': 'React/core-js comment references',
  'bit.ly': 'library comment reference',
  'cdnjs.cloudflare.com': 'jsPDF pdfobject helper URL, only used by output("pdfobjectnewwindow") which the app never calls',
  'jspdf.default.namespaceuri': 'jsPDF XML namespace constant',
  localhost: 'text in the UI help ("http://localhost" examples) and Host allow-list strings',
  '127.0.0.1': 'documentation text for the local address',
};

describe.skipIf(!existsSync(DIST))('built app is offline-clean', () => {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p);
      else files.push(p);
    }
  };
  if (existsSync(DIST)) walk(DIST);

  it('index.html loads only local assets', () => {
    const html = readFileSync(path.join(DIST, 'index.html'), 'utf8');
    expect(html).not.toMatch(/(src|href)=["']?(https?:)?\/\//i);
  });

  it('every URL in the bundle is an allow-listed inert string; no CDN, font, analytics or tracking hosts', () => {
    const unknown = new Map<string, string>();
    for (const f of files.filter((x) => /\.(js|css|html)$/.test(x))) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/https?:\/\/([a-zA-Z0-9._-]+)(?::\d+)?[^\s"'`)]*/g)) {
        const host = m[1]!.toLowerCase();
        if (!(host in INERT)) unknown.set(host, `${path.basename(f)}: ${m[0].slice(0, 80)}`);
      }
      // CSS must not pull remote fonts or images
      if (f.endsWith('.css')) expect(text, f).not.toMatch(/@import\s+url\(\s*["']?https?:/i);
    }
    expect([...unknown.entries()]).toEqual([]);
  });

  it('no remote fonts, analytics or CDN script tags anywhere', () => {
    for (const f of files.filter((x) => /\.(js|css|html)$/.test(x))) {
      const text = readFileSync(f, 'utf8');
      expect(text, f).not.toMatch(/fonts\.(googleapis|gstatic)\.com|google-analytics|googletagmanager|unpkg\.com|cdn\.jsdelivr|segment\.io|sentry\.io|hotjar/i);
    }
  });
});
