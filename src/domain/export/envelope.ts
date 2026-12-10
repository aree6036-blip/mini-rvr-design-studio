/**
 * Versioned JSON export envelope (DS-12 §19.3). Every JSON export is validated by zod before it
 * is returned, and JSON Schema documents for each kind are generated from the same schemas.
 */
import { z } from 'zod';
import { APP_SCHEMA_VERSION } from '../types';
import { abilitySchema, balanceTargetSchema, buildSchema, classSchema, passiveSchema, rulesSchema, scenarioSchema, snapshotContentSchema, weaponSchema } from '../schemas';

export const EXPORT_FORMAT = 'mini-rvr-design-studio-export';
export const EXPORT_FORMAT_VERSION = 1;

export const EXPORT_KINDS = ['abilities', 'passives', 'weapons', 'class', 'class_bundle', 'masteries', 'balance_config', 'balance_update'] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

export const sourceSchema = z.object({
  classId: z.string().nullable(),
  snapshotId: z.string().nullable(),
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
});
export type EnvelopeSource = z.infer<typeof sourceSchema>;

const masteryNodeExport = z.object({
  rank: z.number().int(),
  slotType: z.enum(['active', 'passive']),
  refId: z.string().nullable(),
  refName: z.string().nullable(),
  approval: z.enum(['approved', 'provisional', 'unresolved']).nullable(),
});

const sourceRef = z.object({ snapshotId: z.string().nullable(), label: z.string(), contentHash: z.string(), classId: z.string() });
const changeSchema = z.object({
  entityKind: z.string(),
  entityId: z.string(),
  entityName: z.string(),
  change: z.enum(['added', 'removed', 'changed']),
  property: z.string(),
  label: z.string(),
  before: z.unknown().nullable(),
  after: z.unknown().nullable(),
  beforeDisplay: z.string(),
  afterDisplay: z.string(),
  unit: z.string().nullable(),
});

export const DATA_SCHEMAS = {
  abilities: z.object({ abilities: z.array(abilitySchema) }),
  passives: z.object({ passives: z.array(passiveSchema) }),
  weapons: z.object({ weapons: z.array(weaponSchema) }),
  class: z.object({ class: classSchema, builds: z.array(buildSchema) }),
  class_bundle: snapshotContentSchema,
  masteries: z.object({
    classId: z.string(),
    paths: z.array(z.object({ id: z.string(), name: z.string(), description: z.string(), icon: z.object({ iconId: z.string() }).optional(), nodes: z.array(masteryNodeExport).length(5) })).length(3),
  }),
  balance_config: z.object({ rules: rulesSchema, scenarios: z.array(scenarioSchema), balanceTargets: z.array(balanceTargetSchema) }),
  balance_update: z.object({
    from: sourceRef,
    to: sourceRef,
    changes: z.array(changeSchema),
    affected: z.object({ abilityIds: z.array(z.string()), passiveIds: z.array(z.string()), classReferences: z.array(z.string()), weaponReferences: z.array(z.string()) }),
    rationale: z.array(z.string()),
    regressionTests: z.array(z.string()),
    updatedDefinitions: z.object({
      class: classSchema.nullable(),
      abilities: z.array(abilitySchema),
      passives: z.array(passiveSchema),
      weapons: z.array(weaponSchema),
      rules: rulesSchema.nullable(),
      scenarios: z.array(scenarioSchema),
      balanceTargets: z.array(balanceTargetSchema),
    }),
  }),
} as const satisfies Record<ExportKind, z.ZodType>;

export type ExportData<K extends ExportKind> = z.infer<(typeof DATA_SCHEMAS)[K]>;

export const envelopeShellSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  formatVersion: z.number().int().min(1),
  appSchemaVersion: z.number().int().min(1),
  exportedAt: z.string(),
  kind: z.enum(EXPORT_KINDS),
  source: sourceSchema,
  data: z.unknown(),
});

export interface Envelope<K extends ExportKind = ExportKind> {
  format: typeof EXPORT_FORMAT;
  formatVersion: number;
  appSchemaVersion: number;
  exportedAt: string;
  kind: K;
  source: EnvelopeSource;
  data: ExportData<K>;
}

export function envelopeSchemaFor(kind: ExportKind) {
  return envelopeShellSchema.extend({ kind: z.literal(kind), data: DATA_SCHEMAS[kind] });
}

/** Build and validate an export envelope. Throws a readable error if the data is not schema-valid. */
export function buildEnvelope<K extends ExportKind>(kind: K, data: unknown, source: EnvelopeSource, exportedAt: string): Envelope<K> {
  const res = envelopeSchemaFor(kind).safeParse({ format: EXPORT_FORMAT, formatVersion: EXPORT_FORMAT_VERSION, appSchemaVersion: APP_SCHEMA_VERSION, exportedAt, kind, source, data });
  if (!res.success) {
    const i = res.error.issues[0];
    throw new Error(`Export data is not valid (${kind}): ${i?.path.join('.')}: ${i?.message}`);
  }
  return res.data as unknown as Envelope<K>;
}

export const envelopeJson = (e: Envelope): string => JSON.stringify(e, null, 2) + '\n';

export type ParsedEnvelope = { ok: true; envelope: Envelope } | { ok: false; errors: string[] };

/** Shell-level validation only; callers validate the records they import one by one. */
export function parseEnvelopeShell(raw: unknown): ParsedEnvelope {
  if (!raw || typeof raw !== 'object') return { ok: false, errors: ['Not a JSON object.'] };
  if ((raw as { format?: unknown }).format !== EXPORT_FORMAT) return { ok: false, errors: ['Not a Mini RvR Design Studio export (format mismatch).'] };
  const r = envelopeShellSchema.safeParse(raw);
  if (!r.success) return { ok: false, errors: r.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`) };
  if (r.data.formatVersion > EXPORT_FORMAT_VERSION) return { ok: false, errors: [`Export format version ${r.data.formatVersion} is newer than this application supports (${EXPORT_FORMAT_VERSION}).`] };
  if (r.data.appSchemaVersion > APP_SCHEMA_VERSION) return { ok: false, errors: [`Export was made by a newer application (schema ${r.data.appSchemaVersion}).`] };
  return { ok: true, envelope: r.data as unknown as Envelope };
}

/** Full validation of the data section against the schema of its kind. */
export function parseEnvelope(raw: unknown): ParsedEnvelope {
  const shell = parseEnvelopeShell(raw);
  if (!shell.ok) return shell;
  const r = envelopeSchemaFor(shell.envelope.kind).safeParse(raw);
  if (!r.success) return { ok: false, errors: r.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`) };
  return { ok: true, envelope: r.data as unknown as Envelope };
}

/** JSON Schema documents (draft 2020-12) for every export kind, keyed by file name. */
export function jsonSchemaFiles(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const kind of EXPORT_KINDS) {
    const schema = z.toJSONSchema(envelopeSchemaFor(kind), { unrepresentable: 'any' });
    out[`${kind}.schema.json`] = JSON.stringify(schema, null, 2) + '\n';
  }
  return out;
}

export function jsonSchemaFor(kind: ExportKind): unknown {
  return z.toJSONSchema(envelopeSchemaFor(kind), { unrepresentable: 'any' });
}
