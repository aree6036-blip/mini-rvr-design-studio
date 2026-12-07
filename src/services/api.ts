/** Client for the local service (loopback only). All requests carry the client header. */
const HEADERS = { 'X-MRVR-Client': 'mini-rvr-design-studio' };

export class ServiceUnavailableError extends Error {
  constructor() {
    super('The local service is not reachable. File backups are unavailable until it is running.');
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers: { ...HEADERS, ...(init.headers ?? {}) } });
  } catch {
    throw new ServiceUnavailableError();
  }
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      const j = (await res.json()) as { error?: string };
      if (j.error) msg = j.error;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  const ct = res.headers.get('content-type') ?? '';
  if (ct.includes('application/json')) return (await res.json()) as T;
  return (await res.arrayBuffer()) as T;
}

export interface BackupListItem {
  name: string;
  kind: string;
  createdAt: string;
  size: number;
  hashPrefix: string;
}

export interface ServiceStatus {
  app: string;
  version: string;
  dataDir: string;
  backupDir: string;
  exportsDir: string;
  retention: Record<string, number>;
  backupCount: number;
  lastBackup: BackupListItem | null;
  lastBackupError: string | null;
  research: { sha256: string; size: number; originalName: string; savedAt: string } | null;
  platform: string;
  node: string;
}

export const api = {
  health: () => call<{ app: string; version: string }>('/api/health'),
  status: () => call<ServiceStatus>('/api/status'),
  settings: () => call<{ backupDir: string | null; effectiveBackupDir: string; defaultBackupDir: string; retention: Record<string, number> }>('/api/settings'),
  saveSettings: (s: { backupDir?: string | null; retention?: Record<string, number> }) =>
    call<{ backupDir: string | null; effectiveBackupDir: string; retention: Record<string, number> }>('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s) }),
  listBackups: () => call<{ backups: BackupListItem[]; backupDir: string }>('/api/backups'),
  writeBackup: (payload: unknown) =>
    call<{ skipped: boolean; name: string; createdAt: string; size: number; kind: string }>('/api/backups', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }),
  readBackup: (name: string) => call<unknown>(`/api/backups/${encodeURIComponent(name)}`),
  validateBackup: (name: string) => call<{ ok: boolean; errors: string[]; counts?: Record<string, number> }>(`/api/backups/${encodeURIComponent(name)}/validate`, { method: 'POST' }),
  deleteBackup: (name: string) => call<{ ok: boolean }>(`/api/backups/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  applyRetention: () => call<{ removed: string[] }>('/api/backups/retention', { method: 'POST' }),
  researchArchive: async (): Promise<{ bytes: Uint8Array; name: string } | null> => {
    let res: Response;
    try {
      res = await fetch('/api/research/archive', { headers: HEADERS });
    } catch {
      throw new ServiceUnavailableError();
    }
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Research archive request failed (${res.status}).`);
    return { bytes: new Uint8Array(await res.arrayBuffer()), name: decodeURIComponent(res.headers.get('x-file-name') ?? 'research.zip') };
  },
  storeResearchArchive: (bytes: Uint8Array, name: string) =>
    call<{ sha256: string; size: number }>('/api/research/archive', { method: 'POST', headers: { 'Content-Type': 'application/zip', 'X-File-Name': encodeURIComponent(name) }, body: bytes as BodyInit }),
  saveExport: (fileName: string, data: Uint8Array | string) =>
    call<{ path: string }>('/api/exports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(typeof data === 'string' ? { fileName, text: data } : { fileName, base64: bytesToBase64(data) }),
    }),
  shutdown: () => call<{ ok: boolean }>('/api/shutdown', { method: 'POST' }),
};

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(s);
}

/** Trigger a browser download (always available, even without the service). */
export function downloadBlob(data: Uint8Array | string, fileName: string, mime = 'application/octet-stream') {
  const blob = new Blob([data as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
