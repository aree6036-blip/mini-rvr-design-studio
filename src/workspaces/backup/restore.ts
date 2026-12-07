import { exportWorkspace, isWorkspaceEmpty, restoreWorkspace, validateBackup, type BackupPayload } from '@/db/workspace';
import { downloadBlob } from '@/services/api';
import { safetyBackup } from '@/services/backup';
import { confirmAction } from '@/ui/components';

/**
 * Restore flow (DS-14 §21.3): validate → back up current workspace → apply in one transaction.
 * A failed restore leaves the current workspace untouched.
 */
export async function restoreFromPayload(payload: unknown, label: string): Promise<boolean> {
  const v = await validateBackup(payload);
  if (!v.ok) throw new Error(`Backup is invalid: ${v.errors.slice(0, 3).join(' ')}`);
  const empty = await isWorkspaceEmpty();
  if (!empty) {
    const b = await safetyBackup('pre-restore', `Before restoring ${label}`);
    if (!b.ok) {
      const go = await confirmAction(
        'Safety backup failed',
        `The current workspace could not be backed up through the local service (${b.error}). A copy will be downloaded by the browser instead before restoring. Continue?`,
        'Download copy and restore',
      );
      if (!go) return false;
      const cur = await exportWorkspace('pre-restore', 'Downloaded before restore');
      downloadBlob(JSON.stringify(cur), `mini-rvr-pre-restore-${Date.now()}.json`, 'application/json');
    }
  }
  await restoreWorkspace(payload as BackupPayload);
  return true;
}
