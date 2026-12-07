/**
 * Durable backup orchestration (DS-14). IndexedDB is the working store; this module writes
 * validated full-workspace checkpoints through the local service:
 *  - automatic recovery backup every N minutes (default 15) while changes occur,
 *  - forced backups before imports, restores, migrations and approvals,
 *  - status reporting that never claims protection after a failure.
 */
import { useSyncExternalStore } from 'react';
import { getDb } from '@/db/db';
import { exportWorkspace, type BackupKind, type BackupPayload } from '@/db/workspace';
import { onWorkspaceChange } from '@/db/repo';
import { api, ServiceUnavailableError } from './api';

export interface BackupStatus {
  serviceOnline: boolean | null; // null = unknown yet
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  lastError: string | null;
  pendingChanges: boolean;
  inProgress: boolean;
  intervalMinutes: number;
}

let status: BackupStatus = {
  serviceOnline: null,
  lastSuccessAt: null,
  lastAttemptAt: null,
  lastError: null,
  pendingChanges: false,
  inProgress: false,
  intervalMinutes: 15,
};
const subs = new Set<() => void>();
function set(p: Partial<BackupStatus>) {
  status = { ...status, ...p };
  subs.forEach((s) => s());
}
export function useBackupStatus(): BackupStatus {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => status,
  );
}
export const getBackupStatus = () => status;

/** Write a backup through the service. Throws on failure; the caller decides what to do. */
export async function writeBackup(kind: BackupKind, label = ''): Promise<{ name: string; skipped: boolean }> {
  set({ inProgress: true, lastAttemptAt: new Date().toISOString() });
  try {
    const payload = await exportWorkspace(kind, label);
    const r = await api.writeBackup(payload);
    const db = getDb();
    const meta = await db.meta.get('workspace');
    if (meta) await db.meta.put({ ...meta, lastBackupAt: r.createdAt, lastBackupChangeCounter: meta.changeCounter, lastBackupError: null });
    set({ serviceOnline: true, lastSuccessAt: r.createdAt, lastError: null, pendingChanges: false, inProgress: false });
    return r;
  } catch (e) {
    const msg = (e as Error).message;
    const db = getDb();
    const meta = await db.meta.get('workspace');
    if (meta) await db.meta.put({ ...meta, lastBackupError: msg });
    set({ serviceOnline: e instanceof ServiceUnavailableError ? false : status.serviceOnline, lastError: msg, inProgress: false });
    throw e;
  }
}

/** Backup used by migrations: payload already exported. */
export async function writePayload(p: BackupPayload): Promise<void> {
  await api.writeBackup(p);
}

let timer: ReturnType<typeof setInterval> | null = null;
let unsub: (() => void) | null = null;

export async function refreshServiceStatus(): Promise<void> {
  try {
    const s = await api.status();
    const intervalMinutes = Number(s.retention.intervalMinutes ?? 15);
    set({ serviceOnline: true, lastSuccessAt: s.lastBackup?.createdAt ?? status.lastSuccessAt, intervalMinutes, lastError: s.lastBackupError ?? status.lastError });
  } catch {
    set({ serviceOnline: false });
  }
}

/** Start automatic recovery backups. Safe to call more than once. */
export function startAutoBackup(): void {
  if (timer) return;
  void refreshServiceStatus();
  void getDb()
    .meta.get('workspace')
    .then((m) => m && set({ pendingChanges: m.changeCounter > m.lastBackupChangeCounter, lastSuccessAt: status.lastSuccessAt ?? m.lastBackupAt }));
  unsub = onWorkspaceChange(() => set({ pendingChanges: true }));
  const tick = async () => {
    if (!status.pendingChanges || status.inProgress) return;
    const last = status.lastSuccessAt ? Date.parse(status.lastSuccessAt) : 0;
    if (Date.now() - last < status.intervalMinutes * 60000) return;
    try {
      await writeBackup('auto', 'Automatic recovery backup');
    } catch {
      /* status already records the failure; retry next tick */
    }
  };
  timer = setInterval(() => void tick(), 30000);
  // Also try shortly after start if changes are pending from a previous session.
  setTimeout(() => void tick(), 5000);
}

export function stopAutoBackup(): void {
  if (timer) clearInterval(timer);
  timer = null;
  unsub?.();
  unsub = null;
}

/** Human-readable age, e.g. "4 min ago". */
export function ageText(iso: string | null): string {
  if (!iso) return 'never';
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

/**
 * Safety backup before a destructive operation. Returns true if the backup succeeded.
 * If the service is down the caller must ask the user (download a copy instead).
 */
export async function safetyBackup(kind: 'pre-import' | 'pre-restore' | 'pre-migration', label: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await writeBackup(kind, label);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
