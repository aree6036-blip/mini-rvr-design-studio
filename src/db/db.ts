/**
 * IndexedDB (Dexie) — the single authoritative working store (DS-01 / DS-14).
 * File-based backups written by the local service are recovery checkpoints, never a second
 * writable database.
 */
import Dexie, { type Table } from 'dexie';
import type {
  Ability,
  BalanceTarget,
  ClassDesign,
  CombatRules,
  Experiment,
  ImportExportRecord,
  MechanicFamily,
  MechanicTag,
  Passive,
  PlayerBuild,
  Preference,
  ResearchAnnotation,
  ResearchDatasetInfo,
  ResearchEntry,
  ScenarioProfile,
  Shortlist,
  Snapshot,
  WarningAcknowledgement,
  WeaponSet,
  WorkspaceMeta,
} from '@/domain/types';

export class SnapshotImmutableError extends Error {
  constructor(msg = 'Snapshots are immutable: their content cannot be changed.') {
    super(msg);
    this.name = 'SnapshotImmutableError';
  }
}

export class StudioDB extends Dexie {
  research!: Table<ResearchEntry, string>;
  researchInfo!: Table<ResearchDatasetInfo, string>;
  tags!: Table<MechanicTag, string>;
  families!: Table<MechanicFamily, string>;
  annotations!: Table<ResearchAnnotation, string>;
  shortlists!: Table<Shortlist, string>;
  abilities!: Table<Ability, string>;
  passives!: Table<Passive, string>;
  classes!: Table<ClassDesign, string>;
  weapons!: Table<WeaponSet, string>;
  builds!: Table<PlayerBuild, string>;
  rules!: Table<CombatRules, string>;
  scenarios!: Table<ScenarioProfile, string>;
  targets!: Table<BalanceTarget, string>;
  acks!: Table<WarningAcknowledgement, string>;
  snapshots!: Table<Snapshot, string>;
  experiments!: Table<Experiment, string>;
  prefs!: Table<Preference, string>;
  meta!: Table<WorkspaceMeta, string>;
  records!: Table<ImportExportRecord, string>;

  constructor(name = 'mini-rvr-design-studio') {
    super(name);
    this.version(1).stores({
      research: 'id, source_game, kind, content_type, primary_archetype, profession, specialization, verification_status, *mechanic_tags, *mechanic_families',
      researchInfo: 'key',
      tags: 'id, category',
      families: 'id, origin',
      annotations: 'id, reviewStatus, relevance, applicability, *shortlistIds, *customFamilyIds',
      shortlists: 'id',
      abilities: 'id, category, status, variantOf',
      passives: 'id, category, status, variantOf',
      classes: 'id, archetype, status',
      weapons: 'id, status',
      builds: 'id, classId',
      rules: 'id',
      scenarios: 'id',
      targets: 'id',
      acks: 'id, entityId',
      snapshots: 'id, classId, status, experimentId, createdAt',
      experiments: 'id, baseClassId, workingClassId',
      prefs: 'key',
      meta: 'key',
      records: 'id, at',
    });

    // Snapshot immutability: content and hash can never change after creation.
    // Locked (approved) snapshots cannot be deleted.
    this.snapshots.hook('updating', (mods, _key, obj) => {
      const m = mods as Record<string, unknown>;
      for (const k of Object.keys(m)) {
        if (!(k === 'content' || k.startsWith('content.') || k === 'contentHash' || k === 'classId' || k === 'createdAt')) continue;
        // Dexie may report unchanged arrays as modified; compare actual values.
        const before = Dexie.getByKeyPath(obj, k);
        if (JSON.stringify(before) !== JSON.stringify(m[k])) throw new SnapshotImmutableError();
      }
      return undefined;
    });
    this.snapshots.hook('deleting', (_key, obj) => {
      if ((obj as Snapshot).locked && !allowLockedDelete) throw new SnapshotImmutableError('Approved snapshots are locked and cannot be deleted.');
    });
  }
}

/** Only set during a full workspace restore, which replaces all tables in one transaction. */
let allowLockedDelete = false;
export async function withLockedDeleteAllowed<T>(fn: () => Promise<T>): Promise<T> {
  allowLockedDelete = true;
  try {
    return await fn();
  } finally {
    allowLockedDelete = false;
  }
}

/** User (design) tables: everything except the imported research dataset. */
export const USER_TABLES = [
  'annotations',
  'shortlists',
  'abilities',
  'passives',
  'classes',
  'weapons',
  'builds',
  'rules',
  'scenarios',
  'targets',
  'acks',
  'snapshots',
  'experiments',
  'prefs',
  'records',
] as const;
export type UserTable = (typeof USER_TABLES)[number];

/** Custom families live in `families` with origin 'custom' and are part of user data. */
export const RESEARCH_TABLES = ['research', 'researchInfo', 'tags', 'families'] as const;

let _db: StudioDB | null = null;
export function getDb(): StudioDB {
  if (!_db) _db = new StudioDB();
  return _db;
}
/** For tests: use an isolated database. */
export function setDb(db: StudioDB | null) {
  _db = db;
}
