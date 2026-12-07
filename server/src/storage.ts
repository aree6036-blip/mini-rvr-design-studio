/**
 * File-based durable storage for backups, research archives and exports.
 * All paths are derived from configured roots; user-supplied names are validated against strict
 * patterns. Writes are atomic: temp file + fsync + rename, then read-back verification.
 */
import { createHash } from 'node:crypto';
import { promises as fs, constants as FS } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DEFAULT_RETENTION, planRetention, validatePolicy, type BackupInfo, type RetentionPolicy } from './retention.js';

export const BACKUP_NAME_RE = /^(\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)__([a-z-]{3,24})__([0-9a-f]{16})\.json$/;
export const EXPORT_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,150}\.(json|md|csv|pdf|zip|txt)$/;
const BACKUP_KINDS = new Set(['auto', 'manual', 'pre-import', 'pre-migration', 'pre-restore', 'approved-snapshot', 'export']);

export interface Settings {
  backupDir: string | null; // null = default <dataDir>/backups
  retention: RetentionPolicy;
}

export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .filter((k) => o[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`)
    .join(',')}}`;
}

export const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');

export async function atomicWrite(file: string, data: string | Buffer): Promise<void> {
  const dir = path.dirname(file);
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  const fh = await fs.open(tmp, 'w');
  try {
    await fh.writeFile(data);
    await fh.sync();
  } finally {
    await fh.close();
  }
  await fs.rename(tmp, file);
  try {
    const dh = await fs.open(dir, 'r');
    await dh.sync().catch(() => undefined);
    await dh.close();
  } catch {
    /* directory fsync is not supported on Windows */
  }
}

/** Reject backup locations that would be dangerous or nonsensical. */
export function checkBackupDir(p: string, appDir: string): string | null {
  if (!path.isAbsolute(p)) return 'The backup location must be an absolute path.';
  const n = path.resolve(p);
  const lower = n.toLowerCase();
  const forbidden = [process.env.SystemRoot, process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.ProgramData, '/etc', '/bin', '/usr', '/sys', '/proc', '/dev', '/boot']
    .filter((x): x is string => !!x)
    .map((x) => path.resolve(x).toLowerCase());
  if (forbidden.some((f) => lower === f || lower.startsWith(f + path.sep))) return 'System folders cannot be used for backups.';
  if (path.parse(n).root === n) return 'A drive root cannot be used directly; choose a folder.';
  const app = path.resolve(appDir).toLowerCase();
  if (lower === app || lower.startsWith(app + path.sep)) return 'Backups must be stored outside the application folder.';
  return null;
}

export class Storage {
  readonly dataDir: string;
  readonly appDir: string;
  settings: Settings = { backupDir: null, retention: { ...DEFAULT_RETENTION } };
  lastBackupError: string | null = null;

  constructor(dataDir: string, appDir: string) {
    this.dataDir = path.resolve(dataDir);
    this.appDir = path.resolve(appDir);
  }

  dir(name: 'research' | 'backups' | 'exports' | 'settings' | 'logs' | 'snapshots' | 'workspace' | 'assets') {
    return path.join(this.dataDir, name);
  }

  get backupDir(): string {
    return this.settings.backupDir ?? this.dir('backups');
  }

  async init(): Promise<void> {
    for (const d of ['research', 'backups', 'exports', 'settings', 'logs', 'snapshots', 'workspace', 'assets'] as const) await fs.mkdir(this.dir(d), { recursive: true });
    try {
      const raw = JSON.parse(await fs.readFile(path.join(this.dir('settings'), 'service-settings.json'), 'utf8')) as Partial<Settings>;
      this.settings = {
        backupDir: typeof raw.backupDir === 'string' && !checkBackupDir(raw.backupDir, this.appDir) ? raw.backupDir : null,
        retention: validatePolicy(raw.retention ?? {}),
      };
    } catch {
      /* defaults */
    }
    await fs.mkdir(this.backupDir, { recursive: true });
    // Clean up interrupted temp files from a previous crash.
    for (const d of [this.backupDir, this.dir('research'), this.dir('exports')]) {
      for (const f of await fs.readdir(d).catch(() => [] as string[])) if (f.startsWith('.') && f.endsWith('.tmp')) await fs.rm(path.join(d, f), { force: true });
    }
  }

  async saveSettings(next: Partial<Settings>): Promise<Settings> {
    const s: Settings = { ...this.settings };
    if (next.backupDir !== undefined) {
      if (next.backupDir === null || next.backupDir === '') s.backupDir = null;
      else {
        const err = checkBackupDir(next.backupDir, this.appDir);
        if (err) throw new HttpError(400, err);
        const resolved = path.resolve(next.backupDir);
        await fs.mkdir(resolved, { recursive: true });
        await fs.access(resolved, FS.W_OK);
        s.backupDir = resolved;
      }
    }
    if (next.retention) s.retention = validatePolicy(next.retention);
    await atomicWrite(path.join(this.dir('settings'), 'service-settings.json'), JSON.stringify(s, null, 2));
    this.settings = s;
    return s;
  }

  // --- Backups ---------------------------------------------------------------------------------

  async listBackups(): Promise<(BackupInfo & { size: number; hashPrefix: string })[]> {
    const files = await fs.readdir(this.backupDir).catch(() => [] as string[]);
    const out: (BackupInfo & { size: number; hashPrefix: string })[] = [];
    for (const f of files) {
      const m = BACKUP_NAME_RE.exec(f);
      if (!m) continue;
      const st = await fs.stat(path.join(this.backupDir, f)).catch(() => null);
      if (!st) continue;
      const ts = m[1]!.replace(/T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/, 'T$1:$2:$3.$4Z');
      out.push({ name: f, kind: m[2]!, createdAt: ts, size: st.size, hashPrefix: m[3]! });
    }
    return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /** Validate a backup object structurally and by checksum. */
  checkPayload(obj: unknown): { ok: boolean; errors: string[]; payloadHash?: string; kind?: string; counts?: Record<string, number> } {
    const errors: string[] = [];
    if (!obj || typeof obj !== 'object') return { ok: false, errors: ['Not a JSON object.'] };
    const b = obj as Record<string, unknown>;
    if (b.format !== 'mini-rvr-design-studio-backup') errors.push('Format mismatch.');
    if (typeof b.payloadHash !== 'string' || !/^[0-9a-f]{64}$/.test(b.payloadHash)) errors.push('Missing payload hash.');
    if (!b.data || typeof b.data !== 'object') errors.push('Missing data.');
    if (typeof b.kind !== 'string' || !BACKUP_KINDS.has(b.kind)) errors.push('Unknown backup kind.');
    if (errors.length) return { ok: false, errors };
    const actual = sha256(stableStringify(b.data));
    if (actual !== b.payloadHash) errors.push('Checksum mismatch: backup data is corrupt.');
    const counts: Record<string, number> = {};
    for (const [k, v] of Object.entries(b.data as Record<string, unknown>)) counts[k] = Array.isArray(v) ? v.length : -1;
    return { ok: errors.length === 0, errors, payloadHash: b.payloadHash as string, kind: b.kind as string, counts };
  }

  async writeBackup(obj: unknown): Promise<{ skipped: boolean; name: string; createdAt: string; size: number; kind: string }> {
    const c = this.checkPayload(obj);
    if (!c.ok) throw new HttpError(400, `Backup rejected: ${c.errors.join(' ')}`);
    const kind = c.kind!;
    const list = await this.listBackups();
    const hash16 = c.payloadHash!.slice(0, 16);
    if (kind === 'auto') {
      const latest = list[0];
      if (latest && latest.hashPrefix === hash16) {
        return { skipped: true, name: latest.name, createdAt: latest.createdAt, size: latest.size, kind: latest.kind };
      }
    }
    const created = new Date();
    const name = `${created.toISOString().replace(/:/g, '-').replace('.', '-')}__${kind}__${hash16}.json`;
    const file = path.join(this.backupDir, name);
    const text = JSON.stringify(obj);
    try {
      await atomicWrite(file, text);
      // Verify the durable copy.
      const back = await fs.readFile(file, 'utf8');
      const v = this.checkPayload(JSON.parse(back));
      if (!v.ok) throw new Error(`Verification after write failed: ${v.errors.join(' ')}`);
      this.lastBackupError = null;
    } catch (e) {
      this.lastBackupError = (e as Error).message;
      await fs.rm(file, { force: true }).catch(() => undefined);
      throw new HttpError(500, `Backup write failed: ${(e as Error).message}`);
    }
    await this.applyRetention().catch(() => undefined);
    return { skipped: false, name, createdAt: created.toISOString(), size: Buffer.byteLength(text), kind };
  }

  backupPath(name: string): string {
    if (!BACKUP_NAME_RE.test(name)) throw new HttpError(400, 'Invalid backup name.');
    return path.join(this.backupDir, name);
  }

  async readBackup(name: string): Promise<string> {
    try {
      return await fs.readFile(this.backupPath(name), 'utf8');
    } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(404, 'Backup not found.');
    }
  }

  async deleteBackup(name: string): Promise<void> {
    const m = BACKUP_NAME_RE.exec(name);
    if (!m) throw new HttpError(400, 'Invalid backup name.');
    if (m[2] === 'approved-snapshot') throw new HttpError(403, 'Approved snapshot backups are retained indefinitely.');
    await fs.rm(this.backupPath(name), { force: false }).catch(() => {
      throw new HttpError(404, 'Backup not found.');
    });
  }

  async applyRetention(now = new Date()): Promise<{ removed: string[] }> {
    const list = await this.listBackups();
    const plan = planRetention(list, now, this.settings.retention);
    for (const n of plan.remove) await fs.rm(path.join(this.backupDir, n), { force: true });
    return { removed: plan.remove };
  }

  // --- Research archive -------------------------------------------------------------------------

  async saveResearchArchive(buf: Buffer, fileName: string): Promise<{ sha256: string; size: number; fileName: string }> {
    if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) throw new HttpError(400, 'Not a ZIP archive.');
    const hash = sha256(buf);
    const target = path.join(this.dir('research'), `research-${hash.slice(0, 16)}.zip`);
    await atomicWrite(target, buf);
    const safeName = fileName.replace(/[^A-Za-z0-9 ._()-]/g, '_').slice(0, 120) || 'research.zip';
    await atomicWrite(path.join(this.dir('research'), 'current.json'), JSON.stringify({ file: path.basename(target), sha256: hash, size: buf.length, originalName: safeName, savedAt: new Date().toISOString() }, null, 2));
    return { sha256: hash, size: buf.length, fileName: safeName };
  }

  async currentResearch(): Promise<{ file: string; sha256: string; size: number; originalName: string; savedAt: string } | null> {
    try {
      const cur = JSON.parse(await fs.readFile(path.join(this.dir('research'), 'current.json'), 'utf8'));
      if (typeof cur.file !== 'string' || !/^research-[0-9a-f]{16}\.zip$/.test(cur.file)) return null;
      await fs.access(path.join(this.dir('research'), cur.file));
      return cur;
    } catch {
      // Fall back to a research ZIP placed in research/ by the installer.
      const files = await fs.readdir(this.dir('research')).catch(() => [] as string[]);
      const z = files.find((f) => /^mini-rvr-research.*\.zip$/i.test(f));
      if (!z) return null;
      const buf = await fs.readFile(path.join(this.dir('research'), z));
      return this.saveResearchArchive(buf, z).then((r) => ({ file: `research-${r.sha256.slice(0, 16)}.zip`, sha256: r.sha256, size: r.size, originalName: r.fileName, savedAt: new Date().toISOString() }));
    }
  }

  async readResearchArchive(): Promise<{ buf: Buffer; name: string } | null> {
    const cur = await this.currentResearch();
    if (!cur) return null;
    return { buf: await fs.readFile(path.join(this.dir('research'), cur.file)), name: cur.originalName };
  }

  // --- Exports ------------------------------------------------------------------------------------

  async saveExport(fileName: string, data: Buffer): Promise<string> {
    if (!EXPORT_NAME_RE.test(fileName) || fileName.includes('..')) throw new HttpError(400, 'Invalid export file name.');
    const file = path.join(this.dir('exports'), fileName);
    await atomicWrite(file, data);
    return file;
  }

  async log(line: string): Promise<void> {
    const f = path.join(this.dir('logs'), 'service.log');
    try {
      const st = await fs.stat(f).catch(() => null);
      if (st && st.size > 5 * 1024 * 1024) await fs.rename(f, `${f}.1`);
      await fs.appendFile(f, `${new Date().toISOString()} ${line}${os.EOL}`);
    } catch {
      /* logging must never break the service */
    }
  }
}

export class HttpError extends Error {
  constructor(
    public status: number,
    msg: string,
  ) {
    super(msg);
  }
}
