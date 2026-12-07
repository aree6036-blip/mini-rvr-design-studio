import { exportWorkspace, isWorkspaceEmpty } from '@/db/workspace';
import { downloadBlob } from '@/services/api';
import { safetyBackup } from '@/services/backup';
import { confirmAction } from '@/ui/components';

/**
 * Back up the workspace before an import changes it. If the local service cannot write the
 * backup, the user may download a copy instead (same pattern as the restore flow).
 * Returns false when the user cancels.
 */
export async function ensurePreImportBackup(label: string): Promise<boolean> {
  if (await isWorkspaceEmpty()) return true;
  const b = await safetyBackup('pre-import', label);
  if (b.ok) return true;
  const go = await confirmAction('Safety backup failed', `The current workspace could not be backed up through the local service (${b.error}). A copy will be downloaded by the browser instead before importing. Continue?`, 'Download copy and import');
  if (!go) return false;
  const cur = await exportWorkspace('pre-import', 'Downloaded before import');
  downloadBlob(JSON.stringify(cur), `mini-rvr-pre-import-${Date.now()}.json`, 'application/json');
  return true;
}
