// @vitest-environment node
/**
 * Local service security + durability tests (DS-M8, spec 24.7 / service hardening).
 * Starts the real service (server/src/main.ts via tsx) on a random loopback port with a temp data dir.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, existsSync, mkdirSync, writeFileSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Storage, stableStringify } from '../../server/src/storage';

const root = path.resolve(import.meta.dirname, '../..');
const CLIENT = 'mini-rvr-design-studio';
let proc: ChildProcess;
let port = 0;
let dataDir = '';

async function freePort(): Promise<number> {
  return new Promise((res) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => res(p));
    });
  });
}

interface Resp {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}
function req(method: string, url: string, opts: { headers?: Record<string, string>; body?: string | Buffer; host?: string; hostIp?: string; omitBody?: boolean } = {}): Promise<Resp> {
  return new Promise((resolve, reject) => {
    const r = http.request(
      { host: opts.hostIp ?? '127.0.0.1', port, path: url, method, headers: { Host: opts.host ?? `127.0.0.1:${port}`, ...(opts.headers ?? {}) }, setHost: false },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    r.on('error', reject);
    if (opts.body !== undefined && !opts.omitBody) r.write(opts.body);
    r.end();
  });
}
const JSON_H = { 'Content-Type': 'application/json', 'X-MRVR-Client': CLIENT, Origin: '' };
const jh = () => ({ ...JSON_H, Origin: `http://127.0.0.1:${port}` });

function makeBackup(data: Record<string, unknown[]>, kind = 'manual') {
  return { format: 'mini-rvr-design-studio-backup', formatVersion: 1, appSchemaVersion: 1, createdAt: new Date().toISOString(), workspaceId: 'ws_t', kind, label: '', research: null, counts: {}, payloadHash: createHash('sha256').update(stableStringify(data)).digest('hex'), data };
}

beforeAll(async () => {
  port = await freePort();
  dataDir = mkdtempSync(path.join(os.tmpdir(), 'mrvr-srv-'));
  proc = spawn(process.execPath, [path.join(root, 'node_modules/tsx/dist/cli.mjs'), 'server/src/main.ts', '--port', String(port), '--data', dataDir], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const t0 = Date.now();
  for (;;) {
    try {
      const r = await req('GET', '/api/health');
      if (r.status === 200) break;
    } catch {
      /* not up yet */
    }
    if (Date.now() - t0 > 30000) throw new Error('service did not start');
    await new Promise((r) => setTimeout(r, 150));
  }
}, 45000);
afterAll(() => {
  proc?.kill('SIGTERM');
  rmSync(dataDir, { recursive: true, force: true });
});

describe('service security', () => {
  it('binds to loopback only', async () => {
    // Not reachable through any non-loopback interface address of this machine.
    const external = Object.values(os.networkInterfaces())
      .flat()
      .filter((i): i is os.NetworkInterfaceInfo => !!i && !i.internal && i.family === 'IPv4');
    for (const i of external) await expect(req('GET', '/api/health', { hostIp: i.address })).rejects.toThrow();
    // The listening socket is bound to 127.0.0.1 (check via /proc when available).
    if (existsSync('/proc/net/tcp')) {
      const hex = port.toString(16).toUpperCase().padStart(4, '0');
      const lines = readFileSync('/proc/net/tcp', 'utf8').split('\n').filter((l) => l.includes(`:${hex} `) && / 0A /.test(l));
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines) expect(l.trim().split(/\s+/)[1]).toBe(`0100007F:${hex}`);
    }
  });

  it('rejects foreign or missing Host headers (DNS rebinding) for pages and API', async () => {
    for (const host of ['evil.example', `evil.example:${port}`, `127.0.0.1.evil.example:${port}`, `127.0.0.1:${port + 1}`, `[::1]:${port}`, '']) {
      for (const url of ['/', '/api/health', '/api/backups']) {
        const r = await req('GET', url, { host, headers: host === '' ? { Host: '' } : {} });
        expect(r.status, `${host} ${url}`).toBe(403);
      }
    }
    expect((await req('GET', '/api/health', { host: `localhost:${port}` })).status).toBe(200);
  });

  it('rejects cross-origin writes and reads; requires the client header and JSON', async () => {
    const body = JSON.stringify(makeBackup({}));
    expect((await req('POST', '/api/backups', { body, headers: { ...jh(), Origin: 'http://evil.example' } })).status).toBe(403);
    expect((await req('POST', '/api/backups', { body, headers: { ...jh(), 'X-MRVR-Client': '' } })).status).toBe(403);
    expect((await req('POST', '/api/backups', { body, headers: { ...jh(), 'Sec-Fetch-Site': 'cross-site', Origin: '' } })).status).toBe(403);
    expect((await req('POST', '/api/backups', { body, headers: { ...jh(), 'Content-Type': 'text/plain' } })).status).toBe(415);
    expect((await req('GET', '/api/backups', { headers: { Origin: 'http://evil.example' } })).status).toBe(403);
    expect((await req('GET', '/api/status', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status).toBe(403);
    expect((await req('POST', '/api/shutdown', { headers: { Origin: 'http://evil.example', 'X-MRVR-Client': CLIENT } })).status).toBe(403);
    expect((await req('GET', '/api/status', { headers: { 'Sec-Fetch-Site': 'same-origin' } })).status).toBe(200);
  });

  it('never sends CORS headers, even to preflights, and sets hardening headers', async () => {
    for (const r of [await req('GET', '/api/health', { headers: { Origin: `http://127.0.0.1:${port}` } }), await req('OPTIONS', '/api/backups', { headers: { Origin: 'http://evil.example', 'Access-Control-Request-Method': 'POST' } }), await req('GET', '/')]) {
      expect(Object.keys(r.headers).filter((h) => h.startsWith('access-control-'))).toEqual([]);
    }
    const page = await req('GET', '/');
    expect(page.headers['x-content-type-options']).toBe('nosniff');
    expect(page.headers['content-security-policy']).toMatch(/default-src 'self'/);
    expect(page.headers['content-security-policy']).not.toMatch(/https?:\/\/|\*/);
    expect(page.headers['x-frame-options']).toBe('DENY');
  });

  it('blocks path traversal on static files', async () => {
    const attempts = ['/../package.json', '/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/assets/../../package.json', '/..%5c..%5cpackage.json', '/%00', '/%', '/..%252f..%252fpackage.json', '//etc/passwd', '/%2e%2e%2f%2e%2e%2fetc%2fpasswd'];
    for (const a of attempts) {
      const r = await req('GET', a);
      expect(r.body, a).not.toMatch(/"mini-rvr-design-studio"|root:/);
      expect([200, 400, 403, 404, 503], a).toContain(r.status);
    }
    expect((await req('POST', '/index.html', { headers: jh(), body: '{}' })).status).toBe(405);
  });

  it('blocks path traversal and bad names on data endpoints', async () => {
    for (const n of ['..%2f..%2fetc%2fpasswd', '..', '%2e%2e%2fsettings%2fservice-settings.json', 'x.json', '%', '2020-01-01T00-00-00-000Z__auto__0123456789abcdef.json%00.txt']) {
      for (const [m, suffix] of [['GET', ''], ['DELETE', ''], ['POST', '/validate']] as const) {
        const r = await req(m, `/api/backups/${n}${suffix}`, { headers: jh() });
        expect(r.status, `${m} ${n}`).toBeGreaterThanOrEqual(400);
        expect(r.status, `${m} ${n}`).toBeLessThan(500);
      }
    }
    for (const f of ['../evil.json', '..\\evil.json', 'a/b.json', '.hidden.json', 'x.exe', 'C:evil.json', '']) {
      const r = await req('POST', '/api/exports', { headers: jh(), body: JSON.stringify({ fileName: f, text: 'x' }) });
      expect(r.status, f).toBe(400);
    }
    expect((await req('POST', '/api/exports', { headers: jh(), body: JSON.stringify({ fileName: 'ok-export.json', text: '{}' }) })).status).toBe(200);
    expect(existsSync(path.join(dataDir, 'exports', 'ok-export.json'))).toBe(true);
    // backup location must be absolute and not a system/app folder
    for (const d of ['relative/dir', '../x', '/etc/mrvr', path.join(root, 'dist'), '/']) {
      expect((await req('PUT', '/api/settings', { headers: jh(), body: JSON.stringify({ backupDir: d }) })).status, d).toBe(400);
    }
  });

  it('enforces request size limits and strict body parsing', async () => {
    // Declared oversized body is refused before it is read.
    const big = await req('PUT', '/api/settings', { headers: { ...jh(), 'Content-Length': String(5 * 1024 * 1024) }, body: '{', omitBody: true }).catch(() => ({ status: 413 }) as Resp);
    expect(big.status).toBe(413);
    // Streamed oversize (no honest content-length) is also refused.
    const sent = await req('PUT', '/api/settings', { headers: jh(), body: Buffer.alloc(2 * 1024 * 1024, 0x20) }).catch(() => ({ status: 413 }) as Resp);
    expect(sent.status).toBe(413);
    expect((await req('PUT', '/api/settings', { headers: jh(), body: '{not json' })).status).toBe(400);
    expect((await req('POST', '/api/research/archive', { headers: { ...jh(), 'Content-Type': 'application/zip' }, body: 'not a zip' })).status).toBe(400);
    expect((await req('POST', '/api/research/archive', { headers: { ...jh(), 'Content-Type': 'text/html' }, body: 'x' })).status).toBe(415);
    // still healthy
    expect((await req('GET', '/api/health')).status).toBe(200);
  });
});

describe('durable backups (service)', () => {
  const put = (b: unknown) => req('POST', '/api/backups', { headers: jh(), body: JSON.stringify(b) });

  it('writes verified backups, skips unchanged auto backups, rejects corrupt payloads', async () => {
    const good = makeBackup({ abilities: [{ id: 'a' }] }, 'auto');
    const r1 = JSON.parse((await put(good)).body);
    expect(r1.skipped).toBe(false);
    expect(JSON.parse((await put(good)).body).skipped).toBe(true);
    const files = readdirSync(path.join(dataDir, 'backups')).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(1);
    expect(readdirSync(path.join(dataDir, 'backups')).filter((f) => f.endsWith('.tmp'))).toEqual([]);
    const bad = { ...makeBackup({ abilities: [{ id: 'a' }] }, 'manual'), data: { abilities: [{ id: 'tampered' }] } };
    const rb = await put(bad);
    expect(rb.status).toBe(400);
    expect(rb.body).toMatch(/Checksum|corrupt/i);
    expect((await put({ format: 'other' })).status).toBe(400);
    expect((await put(makeBackup({}, 'bogus-kind'))).status).toBe(400);
    // nothing corrupt landed on disk
    for (const f of readdirSync(path.join(dataDir, 'backups'))) expect(JSON.parse(readFileSync(path.join(dataDir, 'backups', f), 'utf8')).payloadHash).toBeTruthy();
  });

  it('validate endpoint flags a corrupt or truncated file already on disk', async () => {
    const dir = path.join(dataDir, 'backups');
    const good = makeBackup({ abilities: [{ id: 'v' }] }, 'manual');
    const name = JSON.parse((await put(good)).body).name as string;
    expect(JSON.parse((await req('POST', `/api/backups/${name}/validate`, { headers: jh() })).body).ok).toBe(true);
    const text = readFileSync(path.join(dir, name), 'utf8');
    const trunc = '2020-01-01T00-00-00-000Z__manual__aaaaaaaaaaaaaaaa.json';
    writeFileSync(path.join(dir, trunc), text.slice(0, Math.floor(text.length / 2)));
    const v1 = JSON.parse((await req('POST', `/api/backups/${trunc}/validate`, { headers: jh() })).body);
    expect(v1.ok).toBe(false);
    const flipped = '2020-01-02T00-00-00-000Z__manual__bbbbbbbbbbbbbbbb.json';
    writeFileSync(path.join(dir, flipped), text.replace('"v"', '"w"'));
    const v2 = JSON.parse((await req('POST', `/api/backups/${flipped}/validate`, { headers: jh() })).body);
    expect(v2.ok).toBe(false);
    expect(v2.errors.join()).toMatch(/Checksum/);
  });

  it('approved-snapshot backups cannot be deleted through the API', async () => {
    const name = JSON.parse((await put(makeBackup({ classes: [{ id: 'c' }] }, 'approved-snapshot'))).body).name as string;
    expect((await req('DELETE', `/api/backups/${name}`, { headers: jh() })).status).toBe(403);
  });
});

describe('storage durability (unit)', () => {
  const mk = () => new Storage(mkdtempSync(path.join(os.tmpdir(), 'mrvr-st-')), path.join(root, 'app-dir-placeholder'));

  it('detects a failed backup write, reports it, leaves no partial file and recovers afterwards', async () => {
    const st = mk();
    await st.init();
    // Make the backup location unwritable: its parent is a regular file.
    const blocker = path.join(st.dataDir, 'blocker');
    writeFileSync(blocker, 'x');
    st.settings.backupDir = path.join(blocker, 'sub');
    await expect(st.writeBackup(makeBackup({ a: [1] }))).rejects.toMatchObject({ status: 500 });
    expect(st.lastBackupError).toMatch(/./);
    st.settings.backupDir = null;
    expect(readdirSync(st.backupDir)).toEqual([]);
    await st.writeBackup(makeBackup({ a: [1] }));
    expect(st.lastBackupError).toBeNull();
    rmSync(st.dataDir, { recursive: true, force: true });
  });

  it('interrupted writes: stale temp files are removed at start-up and never listed as backups', async () => {
    const st = mk();
    await st.init();
    const good = await st.writeBackup(makeBackup({ a: [1] }));
    const tmp = path.join(st.backupDir, `.${good.name}.123.456.tmp`);
    writeFileSync(tmp, '{"format":"mini-rvr-design-st');
    expect((await st.listBackups()).map((b) => b.name)).toEqual([good.name]);
    const st2 = new Storage(st.dataDir, st.appDir);
    await st2.init();
    expect(existsSync(tmp)).toBe(false);
    expect((await st2.listBackups()).map((b) => b.name)).toEqual([good.name]);
    expect(JSON.parse(await st2.readBackup(good.name)).format).toBe('mini-rvr-design-studio-backup');
    rmSync(st.dataDir, { recursive: true, force: true });
  });

  it('retention removes old automatic backups but keeps manual, approved and the newest', async () => {
    const st = mk();
    await st.init();
    const old = (days: number, kind: string, h: string) => {
      const d = new Date(Date.now() - days * 86400000 - 3600000 * 5);
      const name = `${d.toISOString().replace(/:/g, '-').replace('.', '-')}__${kind}__${h.repeat(16)}.json`;
      mkdirSync(st.backupDir, { recursive: true });
      writeFileSync(path.join(st.backupDir, name), '{}');
      return name;
    };
    const autoOld = [old(30, 'auto', 'a'), old(30, 'auto', 'b'), old(31, 'auto', 'c')];
    const manualOld = old(400, 'manual', 'd');
    const approvedOld = old(900, 'approved-snapshot', 'e');
    const preOld = old(200, 'pre-import', 'f');
    const newest = (await st.writeBackup(makeBackup({ n: [1] }, 'auto'))).name;
    await st.applyRetention(); // writeBackup already applies retention; calling again must be idempotent
    const left = (await st.listBackups()).map((x) => x.name);
    expect(left).toContain(manualOld);
    expect(left).toContain(approvedOld);
    expect(left).toContain(newest);
    expect(left).not.toContain(preOld); // pre-* kept 90 days
    expect(left.filter((n) => autoOld.includes(n)).length).toBeLessThan(autoOld.length);
    rmSync(st.dataDir, { recursive: true, force: true });
  });
});
