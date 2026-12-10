#!/usr/bin/env node
/**
 * Deterministic generator for src/domain/entityIconGlyphs.generated.ts (ICON-01).
 * Reads src/assets/entity-icons/manifest.json and every listed SVG, validates each file against a strict
 * allow-list (anything else is rejected, never skipped) and emits plain element/attribute data so the UI renders
 * glyphs as React elements and never parses or injects SVG markup at run time.
 *
 *   node scripts/build-entity-icons.mjs          write the generated file
 *   node scripts/build-entity-icons.mjs --check  exit 1 when the committed file is stale
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ASSET_DIR = 'src/assets/entity-icons';
export const OUT_FILE = 'src/domain/entityIconGlyphs.generated.ts';
export const SOURCES_FILE = 'src/domain/entityIconSources.generated.ts';

const ROOT_ATTRS = { xmlns: 'http://www.w3.org/2000/svg', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.65', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
const FREE_ROOT_ATTRS = new Set(['role', 'aria-label']);
const CHILD_ATTRS = {
  path: ['d'],
  circle: ['cx', 'cy', 'r'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'],
};
const VALUE_RE = /^[0-9A-Za-z\s.,+\-]*$/; // path data / numbers only

function parseAttrs(src, file) {
  const attrs = {};
  const re = /\s*([A-Za-z][\w:-]*)\s*=\s*"([^"]*)"/gy;
  let m;
  let pos = 0;
  while ((m = re.exec(src))) {
    if (m[1] in attrs) throw new Error(`${file}: duplicate attribute ${m[1]}`);
    attrs[m[1]] = m[2];
    pos = re.lastIndex;
  }
  if (src.slice(pos).trim() !== '') throw new Error(`${file}: unparseable attributes: ${src.slice(pos).trim()}`);
  return attrs;
}

/** Parse one SVG file into [{tag, attrs}] children; throws on anything outside the allow-list. */
export function parseSvg(text, file) {
  const tagRe = /<\s*(\/)?\s*([A-Za-z][\w:-]*)((?:\s+[^<>]*?)?)\s*(\/)?>/g;
  const elements = [];
  let depth = 0;
  let sawRoot = false;
  let closedRoot = false;
  let last = 0;
  let m;
  const gap = (s) => {
    if (s.trim() !== '') throw new Error(`${file}: unexpected content outside elements: ${s.trim().slice(0, 40)}`);
  };
  while ((m = tagRe.exec(text))) {
    gap(text.slice(last, m.index));
    last = tagRe.lastIndex;
    const [, closing, tag, attrSrc, selfClose] = m;
    if (closedRoot) throw new Error(`${file}: content after </svg>`);
    if (closing) {
      if (tag !== 'svg' || depth !== 1) throw new Error(`${file}: unexpected closing tag </${tag}>`);
      depth = 0;
      closedRoot = true;
      continue;
    }
    const attrs = parseAttrs(attrSrc, file);
    if (!sawRoot) {
      if (tag !== 'svg' || selfClose) throw new Error(`${file}: root must be <svg>`);
      sawRoot = true;
      depth = 1;
      for (const [k, v] of Object.entries(attrs)) {
        if (FREE_ROOT_ATTRS.has(k)) continue;
        if (!(k in ROOT_ATTRS)) throw new Error(`${file}: attribute "${k}" not allowed on <svg>`);
        if (ROOT_ATTRS[k] !== v) throw new Error(`${file}: <svg ${k}="${v}"> must be "${ROOT_ATTRS[k]}"`);
      }
      for (const k of Object.keys(ROOT_ATTRS)) if (!(k in attrs)) throw new Error(`${file}: <svg> is missing ${k}`);
      continue;
    }
    if (depth !== 1 || !selfClose) throw new Error(`${file}: <${tag}> must be a self-closing child of <svg>`);
    const allowed = CHILD_ATTRS[tag];
    if (!allowed) throw new Error(`${file}: element <${tag}> not allowed`);
    for (const [k, v] of Object.entries(attrs)) {
      if (!allowed.includes(k)) throw new Error(`${file}: attribute "${k}" not allowed on <${tag}>`);
      if (!VALUE_RE.test(v)) throw new Error(`${file}: unsafe value in ${tag}@${k}`);
    }
    if (!Object.keys(attrs).length) throw new Error(`${file}: <${tag}> has no attributes`);
    elements.push({ tag, attrs });
  }
  gap(text.slice(last));
  if (!closedRoot) throw new Error(`${file}: missing </svg>`);
  if (!elements.length) throw new Error(`${file}: no drawing elements`);
  return elements;
}

/** Validate the manifest + every SVG; returns the parsed entries (shared by both generated files). */
function load(root) {
  const manifest = JSON.parse(readFileSync(path.join(root, ASSET_DIR, 'manifest.json'), 'utf8'));
  const keys = new Set();
  return manifest.icons.map((icon) => {
    if (!/^[a-z]+(\.[a-z]+)?$/.test(icon.id)) throw new Error(`bad icon id ${icon.id}`);
    if (icon.kind !== 'class' && icon.kind !== 'mastery') throw new Error(`bad kind for ${icon.id}`);
    if (icon.designStatus !== 'established' && icon.designStatus !== 'provisional') throw new Error(`bad designStatus for ${icon.id}`);
    const key = `${icon.kind}:${icon.id}`;
    if (keys.has(key)) throw new Error(`duplicate key ${key}`);
    keys.add(key);
    if (!/^icons\/(classes|masteries)\/[a-z]+(\/[a-z]+)?\.svg$/.test(icon.path)) throw new Error(`bad path ${icon.path}`);
    const text = readFileSync(path.join(root, ASSET_DIR, icon.path.replace(/^icons\//, '')), 'utf8');
    return { icon, key, text, els: parseSvg(text, icon.path) };
  });
}

const q = (v) => `'${String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** Text of src/domain/entityIconGlyphs.generated.ts: manifest data and glyph geometry (no markup). */
export function generate(root = ROOT) {
  const entries = load(root);
  const manifest = entries.map(({ icon, key }) => `  { key: ${q(key)}, id: ${q(icon.id)}, kind: ${q(icon.kind)}, name: ${q(icon.name)}, className: ${q(icon.className)}, theme: ${q(icon.theme)}, concept: ${q(icon.concept)}, path: ${q(icon.path)}, designStatus: ${q(icon.designStatus)} },`);
  const glyphs = entries.map(({ key, els }) => `  ${q(key)}: [${els.map((e) => `{ tag: ${q(e.tag)}, attrs: { ${Object.entries(e.attrs).map(([k, v]) => `${k}: ${q(v)}`).join(', ')} } }`).join(', ')}],`);
  return [
    '// GENERATED by scripts/build-entity-icons.mjs from src/assets/entity-icons. Do not edit; run `npm run build:icons`.',
    "export type GlyphTag = 'path' | 'circle' | 'rect' | 'line' | 'polyline';",
    'export interface GlyphElement {',
    '  tag: GlyphTag;',
    '  attrs: Readonly<Record<string, string>>;',
    '}',
    'export interface IconManifestEntry {',
    '  key: string;',
    '  id: string;',
    "  kind: 'class' | 'mastery';",
    '  name: string;',
    '  className: string;',
    '  theme: string;',
    '  concept: string;',
    '  path: string;',
    "  designStatus: 'established' | 'provisional';",
    '}',
    '',
    'export const ENTITY_ICON_MANIFEST: readonly IconManifestEntry[] = [',
    ...manifest,
    '];',
    '',
    'export const ENTITY_ICON_GLYPHS: Readonly<Record<string, readonly GlyphElement[]>> = {',
    ...glyphs,
    '};',
    '',
  ].join('\n');
}

/** Text of src/domain/entityIconSources.generated.ts: the original SVG files, for class packages only (never rendered). */
export function generateSources(root = ROOT) {
  const lines = load(root).map(({ icon, text }) => `  ${q(icon.path.replace(/^icons\//, ''))}: ${JSON.stringify(text)},`);
  return ['// GENERATED by scripts/build-entity-icons.mjs from src/assets/entity-icons. Do not edit; run `npm run build:icons`.', '/** Keyed by path below src/assets/entity-icons/. Used only to write package files; the UI renders registry glyphs. */', 'export const ENTITY_ICON_SVG: Readonly<Record<string, string>> = {', ...lines, '};', ''].join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outs = [[OUT_FILE, generate()], [SOURCES_FILE, generateSources()]];
  if (process.argv.includes('--check')) {
    for (const [f, text] of outs) {
      let cur = '';
      try { cur = readFileSync(path.join(ROOT, f), 'utf8'); } catch { /* missing */ }
      if (cur !== text) { console.error(`${f} is stale; run npm run build:icons`); process.exit(1); }
    }
    console.log('entity icon generated files up to date');
  } else {
    for (const [f, text] of outs) writeFileSync(path.join(ROOT, f), text);
    console.log(`wrote ${outs.map(([f]) => f).join(', ')}`);
  }
}
