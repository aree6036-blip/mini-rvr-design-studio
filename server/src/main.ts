/**
 * Mini RvR Design Studio local service.
 *  - Serves the built web application on a stable loopback origin (http://127.0.0.1:47820).
 *  - Provides durable file-based backups, research archive storage and export saving.
 * Security: loopback-only bind, Host header allow-list (DNS-rebinding protection), same-origin
 * checks for state-changing requests, JSON content-type requirement, body size limits, strict
 * file-name patterns. No endpoint accepts arbitrary paths or executes anything.
 */
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { HttpError, Storage } from './storage.js';

const APP_ID = 'mini-rvr-design-studio';
const VERSION = '1.0.0';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, '..', '..');
const PORT = Number(arg('--port') ?? process.env.MRVR_PORT ?? 47820);
const DATA_DIR = path.resolve(arg('--data') ?? process.env.MRVR_DATA_DIR ?? path.join(os.homedir(), 'MiniRvRDesignStudio'));
const DIST = path.join(appRoot, 'dist');
const DEV = process.argv.includes('--dev');

const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const ALLOWED_ORIGINS = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`, ...(DEV ? ['http://127.0.0.1:47821', 'http://localhost:47821'] : [])]);

const storage = new Storage(DATA_DIR, appRoot);
const startedAt = new Date().toISOString();

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
};

function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const isBuf = Buffer.isBuffer(body);
  const payload = isBuf ? body : typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Cache-Control': 'no-store',
    'Content-Type': isBuf ? 'application/octet-stream' : typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    ...headers,
  });
  res.end(payload);
}

async function readBody(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  const len = Number(req.headers['content-length'] ?? 0);
  if (len > limit) throw new HttpError(413, 'Request body too large.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new HttpError(413, 'Request body too large.');
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readJson(req: http.IncomingMessage, limit: number): Promise<unknown> {
  const ct = String(req.headers['content-type'] ?? '');
  if (!ct.startsWith('application/json')) throw new HttpError(415, 'Content-Type must be application/json.');
  const buf = await readBody(req, limit);
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Invalid JSON.');
  }
}

function checkHost(req: http.IncomingMessage) {
  const host = String(req.headers.host ?? '');
  if (!ALLOWED_HOSTS.has(host) && !(DEV && /^(127\.0\.0\.1|localhost):47821$/.test(host))) throw new HttpError(403, 'Forbidden host.');
}

function checkSameOrigin(req: http.IncomingMessage) {
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  if (origin && !ALLOWED_ORIGINS.has(String(origin))) throw new HttpError(403, 'Cross-origin request refused.');
  if (!origin && site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'Cross-site request refused.');
  if (req.headers['x-mrvr-client'] !== APP_ID) throw new HttpError(403, 'Missing client header.');
}

/** Reads never need CORS: refuse API reads that a browser marks as cross-origin/cross-site. */
function checkReadOrigin(req: http.IncomingMessage) {
  const origin = req.headers.origin;
  const site = req.headers['sec-fetch-site'];
  if (origin && !ALLOWED_ORIGINS.has(String(origin))) throw new HttpError(403, 'Cross-origin request refused.');
  if (site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'Cross-site request refused.');
}

async function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, urlPath: string) {
  let rel: string;
  try {
    rel = decodeURIComponent(urlPath.split('?')[0] ?? '/');
  } catch {
    throw new HttpError(400, 'Bad path.');
  }
  if (rel.includes('\0') || rel.includes('\\')) throw new HttpError(400, 'Bad path.');
  rel = path.posix.normalize(rel);
  let file = path.join(DIST, rel);
  if (file !== DIST && !file.startsWith(DIST + path.sep)) throw new HttpError(403, 'Forbidden.');
  let st = await fs.stat(file).catch(() => null);
  if (!st || st.isDirectory()) {
    // SPA fallback
    file = path.join(DIST, 'index.html');
    st = await fs.stat(file).catch(() => null);
    if (!st) return send(res, 503, 'The application has not been built. Run setup (npm run build).');
  }
  const ext = path.extname(file);
  const data = await fs.readFile(file);
  const immutable = rel.startsWith('/assets/');
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : data);
}

const MB = 1024 * 1024;

async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
  checkHost(req);
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
  const p = url.pathname;
  const m = req.method ?? 'GET';
  if (!p.startsWith('/api/')) {
    if (m !== 'GET' && m !== 'HEAD') throw new HttpError(405, 'Method not allowed.');
    return serveStatic(req, res, p);
  }
  if (m !== 'GET') checkSameOrigin(req);
  else checkReadOrigin(req);

  if (p === '/api/health' && m === 'GET') return send(res, 200, { app: APP_ID, version: VERSION, startedAt, pid: process.pid });

  if (p === '/api/status' && m === 'GET') {
    const backups = await storage.listBackups();
    const research = await storage.currentResearch();
    return send(res, 200, {
      app: APP_ID,
      version: VERSION,
      dataDir: storage.dataDir,
      backupDir: storage.backupDir,
      exportsDir: storage.dir('exports'),
      retention: storage.settings.retention,
      backupCount: backups.length,
      lastBackup: backups[0] ?? null,
      lastBackupError: storage.lastBackupError,
      research,
      platform: process.platform,
      node: process.version,
    });
  }

  if (p === '/api/settings') {
    if (m === 'GET') return send(res, 200, { ...storage.settings, effectiveBackupDir: storage.backupDir, defaultBackupDir: storage.dir('backups') });
    if (m === 'PUT') {
      const body = (await readJson(req, MB)) as Record<string, unknown>;
      const s = await storage.saveSettings({
        backupDir: body.backupDir === undefined ? undefined : (body.backupDir as string | null),
        retention: body.retention as never,
      });
      await storage.log(`settings updated: backupDir=${s.backupDir ?? 'default'}`);
      return send(res, 200, { ...s, effectiveBackupDir: storage.backupDir, defaultBackupDir: storage.dir('backups') });
    }
  }

  if (p === '/api/backups') {
    if (m === 'GET') return send(res, 200, { backups: await storage.listBackups(), backupDir: storage.backupDir });
    if (m === 'POST') {
      const body = await readJson(req, 200 * MB);
      const r = await storage.writeBackup(body);
      if (!r.skipped) await storage.log(`backup written ${r.name} (${r.size} bytes)`);
      return send(res, 200, r);
    }
  }
  if (p === '/api/backups/retention' && m === 'POST') return send(res, 200, await storage.applyRetention());

  const bm = /^\/api\/backups\/([^/]+)(\/validate)?$/.exec(p);
  if (bm) {
    let name: string;
    try {
      name = decodeURIComponent(bm[1]!);
    } catch {
      throw new HttpError(400, 'Invalid backup name.');
    }
    if (bm[2] && m === 'POST') {
      const text = await storage.readBackup(name);
      let obj: unknown;
      try {
        obj = JSON.parse(text);
      } catch {
        return send(res, 200, { ok: false, errors: ['File is not valid JSON (corrupt).'] });
      }
      return send(res, 200, storage.checkPayload(obj));
    }
    if (!bm[2] && m === 'GET') return send(res, 200, await storage.readBackup(name), { 'Content-Type': 'application/json; charset=utf-8' });
    if (!bm[2] && m === 'DELETE') {
      await storage.deleteBackup(name);
      await storage.log(`backup deleted ${name}`);
      return send(res, 200, { ok: true });
    }
  }

  if (p === '/api/research/archive') {
    if (m === 'GET') {
      const r = await storage.readResearchArchive();
      if (!r) return send(res, 404, { error: 'No research archive stored.' });
      return send(res, 200, r.buf, { 'Content-Type': 'application/zip', 'X-File-Name': encodeURIComponent(r.name) });
    }
    if (m === 'POST') {
      const ct = String(req.headers['content-type'] ?? '');
      if (!ct.startsWith('application/zip') && !ct.startsWith('application/octet-stream')) throw new HttpError(415, 'Expected a ZIP upload.');
      const buf = await readBody(req, 200 * MB);
      const name = decodeURIComponent(String(req.headers['x-file-name'] ?? 'research.zip'));
      const r = await storage.saveResearchArchive(buf, name);
      await storage.log(`research archive stored ${r.sha256.slice(0, 16)} (${r.size} bytes)`);
      return send(res, 200, r);
    }
  }

  if (p === '/api/exports' && m === 'POST') {
    const body = (await readJson(req, 150 * MB)) as { fileName?: string; base64?: string; text?: string };
    if (typeof body.fileName !== 'string') throw new HttpError(400, 'fileName required.');
    const data = typeof body.base64 === 'string' ? Buffer.from(body.base64, 'base64') : Buffer.from(String(body.text ?? ''), 'utf8');
    const file = await storage.saveExport(body.fileName, data);
    await storage.log(`export saved ${body.fileName}`);
    return send(res, 200, { path: file });
  }

  if (p === '/api/shutdown' && m === 'POST') {
    send(res, 200, { ok: true });
    await storage.log('shutdown requested');
    setTimeout(() => server.close(() => process.exit(0)), 100);
    return;
  }

  throw new HttpError(404, 'Not found.');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e: unknown) => {
    const status = e instanceof HttpError ? e.status : 500;
    const msg = e instanceof Error ? e.message : String(e);
    if (status >= 500) void storage.log(`error ${req.method} ${req.url}: ${msg}`);
    if (!res.headersSent) send(res, status, { error: msg });
    else res.end();
  });
});
server.requestTimeout = 120000;

async function main() {
  await storage.init();
  server.on('error', async (e: NodeJS.ErrnoException) => {
    if (e.code === 'EADDRINUSE') {
      // Detect an already-running instance.
      try {
        const r = await fetch(`http://127.0.0.1:${PORT}/api/health`);
        const j = (await r.json()) as { app?: string };
        if (j.app === APP_ID) {
          console.log(`Mini RvR Design Studio is already running at http://127.0.0.1:${PORT}/`);
          process.exit(0);
        }
      } catch {
        /* not ours */
      }
      console.error(`ERROR: Port ${PORT} is used by another program. Close it or set MRVR_PORT to a different port.`);
      process.exit(2);
    }
    console.error(`ERROR: ${e.message}`);
    process.exit(1);
  });
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Mini RvR Design Studio service ${VERSION}`);
    console.log(`  App:       http://127.0.0.1:${PORT}/`);
    console.log(`  Data:      ${storage.dataDir}`);
    console.log(`  Backups:   ${storage.backupDir}`);
    void storage.log(`service started on 127.0.0.1:${PORT} (pid ${process.pid})`);
  });
  const stop = () => {
    void storage.log('service stopping');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

void main();
