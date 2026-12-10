/** Class implementation package (spec 19.4): a deterministic ZIP with the 14 fixed files plus the class/mastery icon SVGs under icons/. */
import { zipSync, strToU8 } from 'fflate';
import { z } from 'zod';
import { APP_SCHEMA_VERSION } from '../types';
import { sha256Hex } from '../snapshot';
import { balanceReportCsv } from './csv';
import { buildEnvelope, envelopeJson } from './envelope';
import { classDesignMarkdown } from './markdown';
import { iconPackageFiles } from './icons';
import { buildModel, safeName, type DesignModel, type ExportInput } from './model';
import { acceptanceTestsMd, assetRequirementsMd, changelogMd, implementationPrompt, readmeMd } from './prompt';

export const PACKAGE_FORMAT = 'mini-rvr-design-studio-package';
export const PACKAGE_FORMAT_VERSION = 1;

export const PACKAGE_FILES = [
  'README.md',
  'IMPLEMENTATION_PROMPT.md',
  'CLASS_DESIGN.md',
  'class.json',
  'abilities.json',
  'passives.json',
  'masteries.json',
  'weapons.json',
  'combat_rules.json',
  'balance_report.csv',
  'ASSET_REQUIREMENTS.md',
  'ACCEPTANCE_TESTS.md',
  'CHANGELOG.md',
  'manifest.json',
] as const;

const dep = z.object({ id: z.string(), name: z.string(), revision: z.number().int(), status: z.string() });
export const manifestSchema = z.object({
  format: z.literal(PACKAGE_FORMAT),
  formatVersion: z.number().int(),
  appSchemaVersion: z.number().int(),
  exportedAt: z.string(),
  className: z.string(),
  /** Present (true) only for sample/experimental fixture exports. */
  sample: z.boolean().optional(),
  version: z.string(),
  folder: z.string(),
  source: z.object({ classId: z.string(), snapshotId: z.string().nullable(), snapshotName: z.string().nullable(), contentHash: z.string() }),
  files: z.array(z.object({ path: z.string(), sha256: z.string().regex(/^[0-9a-f]{64}$/), size: z.number().int() })),
  dependencies: z.object({
    class: dep,
    abilities: z.array(dep),
    passives: z.array(dep),
    weapons: z.array(dep),
    builds: z.array(dep),
    combatRules: z.object({ id: z.literal('global'), revision: z.number().int(), provisional: z.boolean() }),
    scenarios: z.array(z.object({ id: z.string(), name: z.string(), revision: z.number().int() })),
    balanceTargets: z.array(z.object({ id: z.string(), label: z.string() })),
  }),
});
export type PackageManifest = z.infer<typeof manifestSchema>;

export interface BuiltPackage {
  folder: string;
  fileName: string;
  /** Path (inside the folder) -> file text. */
  files: Record<string, string>;
  manifest: PackageManifest;
  zip: Uint8Array;
}

export const packageFolder = (m: DesignModel): string => `${safeName(m.cls.name)}-v${safeName(m.input.version).replace(/_/g, '-')}`;

export function masteriesEnvelope(m: DesignModel) {
  const c = m.input.content;
  return buildEnvelope(
    'masteries',
    {
      classId: c.class.id,
      paths: m.paths.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        ...(p.icon ? { icon: p.icon } : {}),
        nodes: p.nodes.map((n) => ({ rank: n.rank, slotType: n.slotType, refId: n.id, refName: n.id ? m.nameOf(n.id) : null, approval: (n.ability ?? n.passive)?.approval ?? null })),
      })),
    },
    envSource(m.input),
    m.input.exportedAt,
  );
}

export const envSource = (i: ExportInput) => ({ classId: i.source.classId, snapshotId: i.source.snapshotId, contentHash: i.source.contentHash });

/** All design JSON envelopes of a class, keyed by package file name. */
export function classJsonFiles(m: DesignModel): Record<string, string> {
  const c = m.input.content;
  const s = envSource(m.input);
  const at = m.input.exportedAt;
  return {
    'class.json': envelopeJson(buildEnvelope('class', { class: c.class, builds: c.builds }, s, at)),
    'abilities.json': envelopeJson(buildEnvelope('abilities', { abilities: c.abilities }, s, at)),
    'passives.json': envelopeJson(buildEnvelope('passives', { passives: c.passives }, s, at)),
    'masteries.json': envelopeJson(masteriesEnvelope(m)),
    'weapons.json': envelopeJson(buildEnvelope('weapons', { weapons: c.weapons }, s, at)),
    'combat_rules.json': envelopeJson(buildEnvelope('balance_config', { rules: c.rules, scenarios: c.scenarios, balanceTargets: c.balanceTargets }, s, at)),
  };
}

/** Full-content JSON of a class (class + every dependency + rules). */
export function classBundleJson(input: ExportInput): string {
  return envelopeJson(buildEnvelope('class_bundle', input.content, envSource(input), input.exportedAt));
}

export async function buildPackage(input: ExportInput): Promise<BuiltPackage> {
  const m = buildModel(input);
  const c = input.content;
  const folder = packageFolder(m);
  const files: Record<string, string> = {
    'IMPLEMENTATION_PROMPT.md': implementationPrompt(m),
    'CLASS_DESIGN.md': classDesignMarkdown(m),
    ...classJsonFiles(m),
    'balance_report.csv': balanceReportCsv(m),
    'ASSET_REQUIREMENTS.md': assetRequirementsMd(m),
    'ACCEPTANCE_TESTS.md': acceptanceTestsMd(m),
    'CHANGELOG.md': changelogMd(m),
  };
  const iconFiles = iconPackageFiles(c.class);
  Object.assign(files, iconFiles);
  const names: string[] = [...PACKAGE_FILES, ...Object.keys(iconFiles)];
  files['README.md'] = readmeMd(m, folder, names.filter((f) => f !== 'manifest.json'));
  const entries: PackageManifest['files'] = [];
  for (const name of names) {
    if (name === 'manifest.json') continue;
    const text = files[name]!;
    entries.push({ path: name, sha256: await sha256Hex(text), size: strToU8(text).length });
  }
  const d = (e: { id: string; name: string; revision: number; status: string }) => ({ id: e.id, name: e.name, revision: e.revision, status: e.status });
  const manifest: PackageManifest = manifestSchema.parse({
    format: PACKAGE_FORMAT,
    formatVersion: PACKAGE_FORMAT_VERSION,
    appSchemaVersion: APP_SCHEMA_VERSION,
    exportedAt: input.exportedAt,
    className: c.class.name,
    ...(c.class.sample ? { sample: true } : {}),
    version: input.version,
    folder,
    source: { classId: input.source.classId, snapshotId: input.source.snapshotId, snapshotName: input.source.snapshotId ? input.source.label : null, contentHash: input.source.contentHash },
    files: entries,
    dependencies: {
      class: d(c.class),
      abilities: c.abilities.map(d),
      passives: c.passives.map(d),
      weapons: c.weapons.map(d),
      builds: c.builds.map(d),
      combatRules: { id: 'global', revision: c.rules.revision, provisional: c.rules.provisional },
      scenarios: c.scenarios.map((s) => ({ id: s.id, name: s.name, revision: s.revision })),
      balanceTargets: c.balanceTargets.map((t) => ({ id: t.id, label: t.label })),
    },
  });
  files['manifest.json'] = JSON.stringify(manifest, null, 2) + '\n';
  const mtime = new Date(Math.max(Date.parse(input.exportedAt) || 0, Date.UTC(1980, 0, 1)));
  const tree: Record<string, [Uint8Array, { mtime: Date; level: 6 }]> = {};
  for (const name of names) tree[`${folder}/${name}`] = [strToU8(files[name]!), { mtime, level: 6 }];
  const zip = zipSync(tree);
  return { folder, fileName: `${folder}.zip`, files, manifest, zip };
}
