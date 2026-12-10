/**
 * Workspace lifecycle: initialization, full-workspace backup payloads, validation, migration
 * and transactional restore (DS-14).
 */
import { getDb, USER_TABLES, withLockedDeleteAllowed, type StudioDB, type UserTable } from './db';
import { APP_SCHEMA_VERSION, type WorkspaceMeta } from '@/domain/types';
import { defaultBalanceTargets, defaultRules, defaultScenarios } from '@/domain/factories';
import { newId, nowIso } from '@/domain/ids';
import { sha256Hex } from '@/domain/snapshot';
import { stableStringify } from '@/domain/validation';
import { ENTITY_SCHEMAS, rulesSchema, validateRecords } from '@/domain/schemas';
import { clearUndo, markChanged } from './repo';

export const BACKUP_FORMAT = 'mini-rvr-design-studio-backup';
export const BACKUP_FORMAT_VERSION = 1;

export type BackupKind = 'auto' | 'manual' | 'pre-import' | 'pre-migration' | 'pre-restore' | 'approved-snapshot' | 'export';

/** Tables written to backups. Custom families are carried separately (they live with research families). */
const BACKUP_TABLES = USER_TABLES.filter((t) => t !== 'records' || true);

export interface BackupPayload {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  appSchemaVersion: number;
  createdAt: string;
  workspaceId: string;
  kind: BackupKind;
  label: string;
  research: { contentHash: string; name: string; recordCount: number; generatedAt: string } | null;
  counts: Record<string, number>;
  payloadHash: string; // sha-256 of stableStringify(data)
  data: Record<string, unknown[]>;
}

export async function ensureWorkspace(db: StudioDB = getDb()): Promise<WorkspaceMeta> {
  return db.transaction('rw', [db.meta, db.rules, db.scenarios, db.targets], async () => {
    let meta = await db.meta.get('workspace');
    if (!meta) {
      meta = {
        key: 'workspace',
        workspaceId: newId('ws'),
        schemaVersion: APP_SCHEMA_VERSION,
        createdAt: nowIso(),
        lastChangeAt: nowIso(),
        changeCounter: 0,
        lastBackupAt: null,
        lastBackupChangeCounter: 0,
        lastBackupError: null,
      };
      await db.meta.put(meta);
    }
    if (!(await db.rules.get('global'))) await db.rules.put(defaultRules());
    if ((await db.scenarios.count()) === 0) await db.scenarios.bulkPut(defaultScenarios());
    if ((await db.targets.count()) === 0) await db.targets.bulkPut(defaultBalanceTargets());
    return meta;
  });
}

/** True when the browser store holds no designer data (fresh install or cleared storage). */
export async function isWorkspaceEmpty(db: StudioDB = getDb()): Promise<boolean> {
  const counts = await Promise.all([db.abilities.count(), db.passives.count(), db.classes.count(), db.weapons.count(), db.annotations.count(), db.snapshots.count()]);
  return counts.every((c) => c === 0);
}

export async function exportWorkspace(kind: BackupKind, label = '', db: StudioDB = getDb()): Promise<BackupPayload> {
  const meta = (await db.meta.get('workspace')) ?? (await ensureWorkspace(db));
  const data: Record<string, unknown[]> = {};
  await db.transaction('r', [...BACKUP_TABLES.map((t) => db.table(t)), db.families, db.researchInfo, db.meta], async () => {
    for (const t of BACKUP_TABLES) data[t] = await db.table(t).toArray();
    data.customFamilies = await db.families.where('origin').equals('custom').toArray();
  });
  const info = await db.researchInfo.get('current');
  const counts = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length]));
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    appSchemaVersion: APP_SCHEMA_VERSION,
    createdAt: nowIso(),
    workspaceId: meta.workspaceId,
    kind,
    label,
    research: info ? { contentHash: info.contentHash, name: info.name, recordCount: info.recordCount, generatedAt: info.generatedAt } : null,
    counts,
    payloadHash: await sha256Hex(stableStringify(data)),
    data,
  };
}

// ---------------------------------------------------------------------------------------------
// Migrations
// ---------------------------------------------------------------------------------------------

export type Migration = (data: Record<string, unknown[]>) => Record<string, unknown[]>;
/** migrations[n] upgrades data from schema n to n+1. */
export const MIGRATIONS: Record<number, Migration> = {
  /**
   * 1 → 2: structured combat mechanics + class/mastery icons. Every schema-2 field is optional,
   * so schema-1 records are valid as they are. This migration deliberately changes NOTHING:
   * legacy ambiguity (e.g. the direction-less 'critical_hit' trigger, generic mitigation used
   * for armor, text-only weapon conditions) is never reinterpreted; validation flags it and the
   * owner decides. Snapshots (including approved ones) are carried over byte-for-byte, so their
   * content hashes still verify. Icon defaults are suggestions computed at display time, not
   * written. See SCHEMA_MIGRATIONS.md.
   */
  1: (data) => data,
};

export function migrateData(data: Record<string, unknown[]>, from: number, to = APP_SCHEMA_VERSION, registry = MIGRATIONS): Record<string, unknown[]> {
  if (from > to) throw new Error(`Backup schema ${from} is newer than this application (${to}). Update the application first.`);
  let d = structuredClone(data);
  for (let v = from; v < to; v++) {
    const m = registry[v];
    if (!m) throw new Error(`No migration from schema ${v} to ${v + 1}.`);
    d = m(d);
  }
  return d;
}

// ---------------------------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------------------------

export interface BackupValidation {
  ok: boolean;
  errors: string[];
  warnings: string[];
  counts: Record<string, number>;
  createdAt?: string;
  kind?: string;
  appSchemaVersion?: number;
  researchMatches: boolean | null;
}

export async function validateBackup(raw: unknown, db: StudioDB = getDb()): Promise<BackupValidation> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const res: BackupValidation = { ok: false, errors, warnings, counts: {}, researchMatches: null };
  if (!raw || typeof raw !== 'object') {
    errors.push('Not a JSON object.');
    return res;
  }
  const b = raw as Partial<BackupPayload>;
  if (b.format !== BACKUP_FORMAT) errors.push('Not a Mini RvR Design Studio backup (format mismatch).');
  if (typeof b.formatVersion !== 'number' || b.formatVersion > BACKUP_FORMAT_VERSION) errors.push('Unsupported backup format version.');
  if (typeof b.appSchemaVersion !== 'number') errors.push('Missing application schema version.');
  else if (b.appSchemaVersion > APP_SCHEMA_VERSION) errors.push(`Backup was made by a newer application (schema ${b.appSchemaVersion}).`);
  if (!b.data || typeof b.data !== 'object') {
    errors.push('Missing data section.');
    return res;
  }
  res.createdAt = b.createdAt;
  res.kind = b.kind;
  res.appSchemaVersion = b.appSchemaVersion;
  const hash = await sha256Hex(stableStringify(b.data));
  if (hash !== b.payloadHash) errors.push('Checksum mismatch: the backup is corrupt or was modified.');
  for (const [k, v] of Object.entries(b.data)) {
    if (!Array.isArray(v)) {
      errors.push(`Table ${k} is not a list.`);
      continue;
    }
    res.counts[k] = v.length;
  }
  if (errors.length) return res;
  let data = b.data as Record<string, unknown[]>;
  try {
    data = migrateData(data, b.appSchemaVersion!);
  } catch (e) {
    errors.push((e as Error).message);
    return res;
  }
  for (const [table, schema] of Object.entries(ENTITY_SCHEMAS)) {
    const recs = data[table];
    if (!recs) continue;
    const { errors: es } = validateRecords(schema as never, recs);
    for (const e of es.slice(0, 5)) errors.push(`${table}${e.id ? ` ${e.id}` : ` #${e.index}`}: ${e.message}`);
    if (es.length > 5) errors.push(`${table}: ${es.length - 5} more invalid records.`);
  }
  for (const r of data.rules ?? []) {
    const p = rulesSchema.safeParse(r);
    if (!p.success) errors.push(`rules: ${p.error.issues[0]?.path.join('.')}: ${p.error.issues[0]?.message}`);
  }
  // Referential integrity (warnings: the designer may restore and repair).
  const ids = (t: string) => new Set((data[t] ?? []).map((x) => (x as { id: string }).id));
  const abilities = ids('abilities');
  const passives = ids('passives');
  const classes = ids('classes');
  let dangling = 0;
  for (const c of (data.classes ?? []) as { baseAbilityIds: (string | null)[]; masteryPaths: { nodes: { refId: string | null }[] }[] }[]) {
    for (const a of c.baseAbilityIds) if (a && !abilities.has(a)) dangling++;
    for (const p of c.masteryPaths) for (const n of p.nodes) if (n.refId && !abilities.has(n.refId) && !passives.has(n.refId)) dangling++;
  }
  for (const b2 of (data.builds ?? []) as { classId: string }[]) if (!classes.has(b2.classId)) dangling++;
  if (dangling) warnings.push(`${dangling} dangling reference(s) found.`);
  const info = await db.researchInfo.get('current');
  if (b.research && info) {
    res.researchMatches = b.research.contentHash === info.contentHash;
    if (!res.researchMatches) warnings.push('Backup was made with a different research dataset version. Annotations are keyed by id and will be kept.');
  }
  res.ok = errors.length === 0;
  return res;
}

/**
 * Replace the working design data with a backup in one transaction.
 * Research data is not touched. Caller must have created a pre-restore backup first.
 */
export async function restoreWorkspace(raw: BackupPayload, db: StudioDB = getDb()): Promise<void> {
  const v = await validateBackup(raw, db);
  if (!v.ok) throw new Error(`Backup is invalid: ${v.errors.join(' ')}`);
  const data = migrateData(raw.data, raw.appSchemaVersion);
  await withLockedDeleteAllowed(() =>
    db.transaction('rw', [...USER_TABLES.map((t) => db.table(t)), db.families, db.meta], async () => {
      for (const t of USER_TABLES) {
        await db.table(t).clear();
        const recs = data[t];
        if (recs?.length) await db.table(t as UserTable).bulkPut(recs);
      }
      await db.families.where('origin').equals('custom').delete();
      if (data.customFamilies?.length) await db.families.bulkPut(data.customFamilies as never[]);
      const meta = await db.meta.get('workspace');
      await db.meta.put({
        key: 'workspace',
        workspaceId: raw.workspaceId || meta?.workspaceId || newId('ws'),
        schemaVersion: APP_SCHEMA_VERSION,
        createdAt: meta?.createdAt ?? nowIso(),
        lastChangeAt: nowIso(),
        changeCounter: (meta?.changeCounter ?? 0) + 1,
        lastBackupAt: meta?.lastBackupAt ?? null,
        lastBackupChangeCounter: meta?.lastBackupChangeCounter ?? 0,
        lastBackupError: null,
      });
    }),
  );
  await ensureWorkspace(db);
  clearUndo();
  await markChanged(db);
}

/** Startup migration with a pre-migration backup callback. */
export async function migrateWorkspaceIfNeeded(backup: (p: BackupPayload) => Promise<void>, db: StudioDB = getDb()): Promise<'none' | 'migrated'> {
  const meta = await db.meta.get('workspace');
  if (!meta || meta.schemaVersion >= APP_SCHEMA_VERSION) return 'none';
  const payload = await exportWorkspace('pre-migration', `Before migration to schema ${APP_SCHEMA_VERSION}`, db);
  await backup(payload); // throws if the durable backup fails: migration does not proceed
  const migrated = migrateData(payload.data, meta.schemaVersion);
  await withLockedDeleteAllowed(() =>
    db.transaction('rw', [...USER_TABLES.map((t) => db.table(t)), db.meta], async () => {
      for (const t of USER_TABLES) {
        await db.table(t).clear();
        if (migrated[t]?.length) await db.table(t).bulkPut(migrated[t]!);
      }
      await db.meta.put({ ...meta, schemaVersion: APP_SCHEMA_VERSION });
    }),
  );
  return 'migrated';
}
