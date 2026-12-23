// Long-lived connections: watch → SSE, followed logs, exec and port-forward, with an API server that misbehaves.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'node:http';
import net from 'node:net';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFake } from '../fixtures/fake-kube.ts';

let app: any, fake: any, port = 0, TOKEN = '', WATCH: any, stream: any; const D = 'kac-demo';
type Hook = (p: string, res: http.ServerResponse, url: URL) => any;
let hook: Hook = () => {}; let up: (u: URL, sock: any) => boolean = () => false; let watches = 0, lists = 0;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => any, ms = 4000) => { const t = Date.now(); while (!(await f())) { if (Date.now() - t > ms) throw new Error('not in time: ' + f); await wait(20); } };
beforeAll(async () => {
  fake = await startFake(0, { intercept: (_m, p, res, url) => { if (p.endsWith('/pods')) url.searchParams.get('watch') ? watches++ : lists++; return hook(p, res, url); }, upgrade: (u, s) => up(u, s) });
  const dir = mkdtempSync(join(tmpdir(), 'kac-live-')); const kc = join(dir, 'kc');
  writeFileSync(kc, `apiVersion: v1\nkind: Config\ncurrent-context: a\nusers: [{ name: u, user: { token: t } }]\nclusters: [{ name: a, cluster: { server: "http://127.0.0.1:${fake.port}", insecure-skip-tls-verify: true } }]\ncontexts: [{ name: a, context: { cluster: a, user: u } }]\n`);
  process.env.KAC_DATA_DIR = dir; process.env.KAC_KUBECONFIG = kc; TOKEN = (await import('../../apps/server/lib/store.ts')).TOKEN;
  (await import('../../apps/server/lib/kube.ts')).loadConfig(); WATCH = (await import('../../apps/server/lib/watch.ts')).WATCH; stream = await import('../../apps/server/lib/stream.ts');
  app = await (await import('../../apps/server/main.ts')).build(); await app.listen({ port: 0, host: '127.0.0.1' }); port = app.server.address().port;
});
afterAll(async () => { app.server.closeAllConnections(); await app.close(); fake.close(); });
beforeEach(() => { hook = () => {}; up = () => false; watches = lists = 0; });
/** A browser connection; `text` grows, `leave` closes the tab. */
const open = (path: string) => {
  const c = { text: '', ended: false, types: () => [...c.text.matchAll(/"type":"([A-Z]+)"/g)].map((m) => m[1]), leave: () => req.destroy() };
  const req = http.get({ port, host: '127.0.0.1', path: '/api' + path, headers: { host: '127.0.0.1:8003', cookie: `kac_token=${TOKEN}` } }, (res) => { res.setEncoding('utf8'); res.on('data', (x) => { c.text += x; }); res.on('close', () => { c.ended = true; }); });
  req.on('error', () => { c.ended = true; }); return c;
};
const isWatch = (p: string, u: URL) => p.endsWith('/pods') && u.searchParams.has('watch');
const PODS = `/watch?gvr=core/v1/pods&namespace=${D}`;

describe('watch', () => {
  it('says LIVE only once the API server accepted the watch', async () => {
    let let_ = () => {}; hook = (p, _r, u) => (isWatch(p, u) ? new Promise<void>((r) => { let_ = r; }) : undefined);
    const c = open(PODS); await until(() => watches === 1); await wait(100); expect(c.types()).toEqual(['RESYNC']); let_(); await until(() => c.types().includes('LIVE')); c.leave();
  });
  it('a watch that ends at once is asked again 1, 2, 4 … seconds later, and the browser is told', async () => {
    hook = (p, res, u) => { if (isWatch(p, u)) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(); } };
    const c = open(PODS); await wait(3200); expect(watches).toBeLessThanOrEqual(4); expect(watches).toBeGreaterThanOrEqual(2); expect(watches + lists).toBeLessThanOrEqual(5); expect(c.types().at(-1)).toBe('ERROR'); c.leave();
  });
  it('410: a new list position and a RESYNC within 5 seconds, then live again', async () => {
    let n = 0; hook = (p, res, u) => { if (isWatch(p, u) && !n++) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ type: 'ERROR', object: { kind: 'Status', code: 410 } }) + '\n'); } };
    const c = open(PODS); await until(() => c.types().filter((t) => t === 'RESYNC').length === 2, 5000); await until(() => c.types().at(-1) === 'LIVE'); expect(watches).toBe(2); c.leave();
  });
  it('an HTML line does not end KAC: it is an error of that connection', async () => {
    let n = 0; hook = (p, res, u) => { if (isWatch(p, u) && !n++) { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<html><body>login</body></html>\n'); } };
    const c = open(PODS); await until(() => c.types().includes('ERROR')); await until(() => c.types().at(-1) === 'LIVE', 5000); c.leave();
  });
  it('a tab closed while KAC still looks for the kind opens no watch afterwards', async () => {
    const { loadConfig } = await import('../../apps/server/lib/kube.ts'); loadConfig(); hook = (p) => (p === '/apis' ? wait(400) : undefined); // a new connection: nothing is cached
    const c = open(PODS); await wait(100); c.leave(); await wait(900); expect(watches).toBe(0);
  });
  it('a watch that gets no answer at all is given up, told to the browser and tried again', async () => {
    WATCH.openMs = 300; let n = 0; hook = (p, _r, u) => (isWatch(p, u) && n++ === 0 ? new Promise(() => {}) : undefined);
    try { const c = open(PODS); await until(() => c.types().includes('LIVE')); expect(c.types()).toEqual(['RESYNC', 'ERROR', 'LIVE']); c.leave(); } finally { WATCH.openMs = 30_000; }
  });
  it('a connection that went silent is told as not live', async () => {
    const old = WATCH.silentMs; WATCH.silentMs = 300; WATCH.longMs = 100; try { const c = open(PODS); await until(() => c.types().filter((t) => t === 'LIVE').length === 2); expect(c.types()).toEqual(['RESYNC', 'LIVE', 'ERROR', 'LIVE']); c.leave(); } finally { WATCH.silentMs = old; WATCH.longMs = 10_000; }
  });
  it('a connection that went silent is closed and opened again', async () => {
    const old = WATCH.silentMs; WATCH.silentMs = 300; let n = 0; let gone = false;
    hook = (p, res, u) => { if (isWatch(p, u) && !n++) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.flushHeaders(); res.on('close', () => { gone = true; }); } };
    const c = open(PODS); await until(() => gone); WATCH.silentMs = old; await until(() => watches === 2, 5000); c.leave();
  });
  it('a tab closed before the API server answered leaves no connection behind', async () => {
    let gone = false; hook = async (p, res, u) => { if (isWatch(p, u)) { res.on('close', () => { gone = true; }); await wait(400); } };
    const c = open(PODS); await until(() => watches === 1); c.leave(); await until(() => gone, 2000); await wait(1500); expect(watches).toBe(1);
  });
});
describe('logs', () => {
  const LOG = `/logs?namespace=${D}&name=db-0&follow=1`;
  it('a tab closed before the API server answered leaves no connection behind', async () => {
    let gone = false, asked = false; hook = async (p, res) => { if (p.endsWith('/log')) { asked = true; res.on('close', () => { gone = true; }); await wait(300); res.writeHead(200); res.write('x\n'); } };
    const c = open(LOG); await until(() => asked); c.leave(); await until(() => gone, 2000);
  });
  it('an API connection that dies ends the answer', async () => {
    hook = async (p, res) => { if (p.endsWith('/log')) { res.writeHead(200); res.write('one\n'); await wait(100); res.destroy(); } };
    const c = open(LOG); await until(() => c.text.includes('one')); await until(() => c.ended, 2000);
  });
});
describe('exec and port-forward', () => {
  const pin = (f: () => any) => f();
  it('output split inside a character is put together again', async () => { expect((await pin(() => stream.execOnce(D, 'db-0', 'postgres', ['echo', '파드']))).stdout).toBe('파드\n'); });
  it('a command whose connection is never answered times out and leaves no connection', async () => {
    let sock: any = null; up = (_u, s) => { sock = s; s.on('error', () => {}); return true; };
    const r = await stream.execOnce(D, 'db-0', 'postgres', ['hostname'], 300); expect(r.status).toBe('Timeout'); await until(() => sock.destroyed || sock.readableEnded, 2000);
  });
  it('stopping a forward also ends its open connections', async () => {
    const f = await stream.startForward(D, 'db-0', 5432); const s = net.connect(f.localPort, f.localHost.replace(/[[\]]/g, '')); let closed = false; s.on('close', () => { closed = true; }); s.on('error', () => {});
    await until(() => f.connections === 1); await wait(100); expect(closed).toBe(false); stream.stopForward(f.id); await until(() => closed, 1000);
  });
});
