/**
 * Application startup:
 *  1. Open IndexedDB and ensure workspace defaults.
 *  2. Run schema migrations (with a durable pre-migration backup).
 *  3. Re-import the research dataset from the service's stored archive if the browser store
 *     lacks it (e.g. after browser data was cleared).
 *  4. Detect an empty workspace while durable backups exist → offer recovery.
 */
import { getDb } from '@/db/db';
import { ensureWorkspace, isWorkspaceEmpty, migrateWorkspaceIfNeeded } from '@/db/workspace';
import { applyResearchImport, parseResearchArchive } from '@/db/research';
import { api } from './api';
import { writePayload } from './backup';

export interface BootResult {
  researchLoaded: boolean;
  researchSource: 'existing' | 'service-archive' | 'none';
  workspaceEmpty: boolean;
  recoveryAvailable: { name: string; createdAt: string; kind: string } | null;
  serviceOnline: boolean;
  migrated: boolean;
  timings: Record<string, number>;
  warnings: string[];
}

export async function bootstrap(): Promise<BootResult> {
  const timings: Record<string, number> = {};
  const warnings: string[] = [];
  const t0 = performance.now();
  const db = getDb();
  await db.open();
  await ensureWorkspace(db);
  timings.openDb = performance.now() - t0;

  let serviceOnline = true;
  try {
    await api.health();
  } catch {
    serviceOnline = false;
    warnings.push('Local service not reachable: durable file backups are unavailable.');
  }

  let migrated = false;
  try {
    migrated = (await migrateWorkspaceIfNeeded(writePayload, db)) === 'migrated';
  } catch (e) {
    warnings.push(`Migration postponed: ${(e as Error).message}`);
  }

  let researchSource: BootResult['researchSource'] = 'none';
  if (await db.researchInfo.get('current')) researchSource = 'existing';
  else if (serviceOnline) {
    try {
      const t1 = performance.now();
      const arc = await api.researchArchive();
      if (arc) {
        const parsed = parseResearchArchive(arc.bytes, arc.name);
        await applyResearchImport(parsed, db);
        researchSource = 'service-archive';
        timings.researchImport = performance.now() - t1;
      }
    } catch (e) {
      warnings.push(`Research dataset could not be loaded automatically: ${(e as Error).message}`);
    }
  }

  const workspaceEmpty = await isWorkspaceEmpty(db);
  let recoveryAvailable: BootResult['recoveryAvailable'] = null;
  if (workspaceEmpty && serviceOnline) {
    try {
      const { backups } = await api.listBackups();
      // Offer the newest backup whose checksum verifies; corrupt files are skipped (and reported).
      const candidates = [...backups.filter((b) => b.kind !== 'pre-restore'), ...backups.filter((b) => b.kind === 'pre-restore')];
      let skipped = 0;
      for (const b of candidates.slice(0, 8)) {
        const v = await api.validateBackup(b.name).catch(() => ({ ok: false }));
        if (v.ok) {
          recoveryAvailable = { name: b.name, createdAt: b.createdAt, kind: b.kind };
          break;
        }
        skipped++;
      }
      if (skipped) warnings.push(`${skipped} newer backup file(s) failed validation (corrupt) and were skipped. See Backup and Recovery.`);
    } catch {
      /* ignore */
    }
  }
  timings.total = performance.now() - t0;
  return { researchLoaded: researchSource !== 'none', researchSource, workspaceEmpty, recoveryAvailable, serviceOnline, migrated, timings, warnings };
}
