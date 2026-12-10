import { APP_SCHEMA_VERSION } from '@/domain/types';
/**
 * Spec 24.7 recovery tests that need the browser-side workspace code: migration protection,
 * restore atomicity (interrupted write), empty-store detection and pre-migration backup contents.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { freshDb } from './helpers';
import { saveEntity } from '@/db/repo';
import { exportWorkspace, isWorkspaceEmpty, MIGRATIONS, migrateWorkspaceIfNeeded, restoreWorkspace, type BackupPayload } from '@/db/workspace';
import { newAbility } from '@/domain/factories';
import { q } from '@/domain/quantity';

afterEach(() => {
  delete MIGRATIONS[0];
});

async function olderWorkspace() {
  const db = await freshDb();
  await saveEntity(newAbility({ name: 'Old data', cooldown: q(10, 's') }), { db });
  const meta = (await db.meta.get('workspace'))!;
  await db.meta.put({ ...meta, schemaVersion: 0 });
  return db;
}

describe('migration protection (24.7)', () => {
  it('writes a durable pre-migration backup of the OLD data before migrating', async () => {
    const db = await olderWorkspace();
    MIGRATIONS[0] = (d) => ({ ...d, abilities: d.abilities!.map((a) => ({ ...(a as object), name: 'Migrated' })) });
    let received: BackupPayload | null = null;
    const r = await migrateWorkspaceIfNeeded(async (p) => {
      received = p;
      // at the time the backup is written, the working store is still untouched
      expect((await db.abilities.toArray())[0]!.name).toBe('Old data');
    }, db);
    expect(r).toBe('migrated');
    expect(received!.kind).toBe('pre-migration');
    expect((received!.data.abilities![0] as { name: string }).name).toBe('Old data');
    expect((await db.abilities.toArray())[0]!.name).toBe('Migrated');
    expect((await db.meta.get('workspace'))!.schemaVersion).toBe(APP_SCHEMA_VERSION);
    expect(await migrateWorkspaceIfNeeded(async () => undefined, db)).toBe('none');
  });

  it('does not migrate when the durable backup fails', async () => {
    const db = await olderWorkspace();
    let ran = false;
    MIGRATIONS[0] = (d) => ((ran = true), d);
    await expect(
      migrateWorkspaceIfNeeded(async () => {
        throw new Error('service offline');
      }, db),
    ).rejects.toThrow(/offline/);
    expect(ran).toBe(false);
    expect((await db.meta.get('workspace'))!.schemaVersion).toBe(0);
    expect((await db.abilities.toArray())[0]!.name).toBe('Old data');
  });

  it('leaves the data untouched when a migration step throws', async () => {
    const db = await olderWorkspace();
    MIGRATIONS[0] = () => {
      throw new Error('boom');
    };
    await expect(migrateWorkspaceIfNeeded(async () => undefined, db)).rejects.toThrow(/boom/);
    expect((await db.meta.get('workspace'))!.schemaVersion).toBe(0);
    expect((await db.abilities.toArray())[0]!.name).toBe('Old data');
  });
});

describe('restore atomicity (interrupted write, 24.7)', () => {
  it('rolls the whole restore back when a write fails midway', async () => {
    const db = await freshDb();
    const keep = await saveEntity(newAbility({ name: 'Keep me' }), { db });
    const other = await freshDb();
    await saveEntity(newAbility({ name: 'From backup' }), { db: other });
    const backup = await exportWorkspace('manual', '', other);
    // Passes validation (customFamilies is not schema-checked) but fails inside the restore transaction after tables were cleared.
    (backup.data as Record<string, unknown[]>).customFamilies = [{ noKey: true }];
    await expect(restoreWorkspace(backup, db)).rejects.toThrow();
    const names = (await db.abilities.toArray()).map((a) => a.name);
    expect(names).toEqual(['Keep me']);
    expect((await db.abilities.get(keep.id))!.revision).toBe(keep.revision);
  });

  it('detects an empty store after browser storage removal and a restore refills it', async () => {
    const db = await freshDb();
    await saveEntity(newAbility({ name: 'Precious' }), { db });
    expect(await isWorkspaceEmpty(db)).toBe(false);
    const backup = JSON.parse(JSON.stringify(await exportWorkspace('auto', '', db)));
    const cleared = await freshDb();
    expect(await isWorkspaceEmpty(cleared)).toBe(true);
    await restoreWorkspace(backup, cleared);
    expect(await isWorkspaceEmpty(cleared)).toBe(false);
    expect((await cleared.abilities.toArray())[0]!.name).toBe('Precious');
  });
});
