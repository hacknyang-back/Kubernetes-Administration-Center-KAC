// A cluster that answers slowly, strangely or far too much, and objects made to be hard to judge: KAC goes on, and its record stays true.
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import type { Duplex } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { startFake } from '../fixtures/fake-kube.ts';
import { diagnose } from '../../packages/core/diagnose.ts';
import { evaluateTraffic } from '../../packages/core/netpol.ts';
import { failure } from '../../apps/server/lib/record.ts';

let app: any, fake: any, store: any, kube: any, stream: any; const D = 'kac-demo', POD = 'web-6d4cf56db6-k7x2p', DEP = 'apps/v1/deployments'; const seen: string[] = [];
let hook: (m: string, p: string, res: any) => any = () => {}; let talk: ((ws: WebSocket, url: URL) => void) | null = null; let upgrades: ((url: URL, sock: Duplex) => boolean) | null = null; const uncaught: any[] = []; const caught = (e: any) => { uncaught.push(e); };
const wss = new WebSocketServer({ noServer: true, handleProtocols: () => 'v4.channel.k8s.io' }), wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
beforeAll(async () => {
  fake = await startFake(0, { intercept: (m, p, res) => { seen.push(`${m} ${p}`); return hook(m, p, res); }, upgrade: (url, sock, req) => (upgrades ? upgrades(url, sock) : talk ? (wss.handleUpgrade(req, sock, Buffer.alloc(0), (ws) => talk!(ws, url)), true) : false) });
  const dir = mkdtempSync(join(tmpdir(), 'kac-odd-')), kc = join(dir, 'kc');
  writeFileSync(kc, `apiVersion: v1\nkind: Config\ncurrent-context: a\nusers: [{ name: u, user: { token: t } }]\nclusters: [{ name: a, cluster: { server: "http://127.0.0.1:${fake.port}", insecure-skip-tls-verify: true } }]\ncontexts: [{ name: a, context: { cluster: a, user: u } }]\n`);
  process.env.KAC_DATA_DIR = dir; process.env.KAC_KUBECONFIG = kc; store = await import('../../apps/server/lib/store.ts'); kube = await import('../../apps/server/lib/kube.ts'); stream = await import('../../apps/server/lib/stream.ts');
  kube.loadConfig(); app = await (await import('../../apps/server/main.ts')).build(); process.on('uncaughtException', caught); process.on('unhandledRejection', caught);
});
afterAll(async () => { process.off('uncaughtException', caught); process.off('unhandledRejection', caught); stream.stopAllForwards(); await app.close(); fake.close(); });
beforeEach(async () => { hook = () => {}; talk = null; upgrades = null; uncaught.length = 0; await post('/mode', { mode: 'admin' }); seen.length = 0; });
const h = () => ({ host: '127.0.0.1:8003', cookie: `kac_token=${store.TOKEN}`, 'x-kac-request': '1' });
const get = (u: string) => app.inject({ method: 'GET', url: '/api' + u, headers: h() }); const post = (u: string, payload: any) => app.inject({ method: 'POST', url: '/api' + u, headers: h(), payload });
const last = (action: string) => store.readAudit().find((e: any) => e.action === action); const writes = () => seen.filter((x) => /^(PATCH|POST|DELETE)/.test(x) && !/reviews$/.test(x));
const frame = (ch: number, data = '') => Buffer.concat([Buffer.from([ch]), Buffer.from(data)]);
const OK = JSON.stringify({ status: 'Success' });

describe('strange frames on a stream', () => {
  it.each<[string, (ws: WebSocket) => void, number | null]>([
    ['an empty frame', (ws) => ws.send(Buffer.alloc(0)), null], ['a channel that does not exist', (ws) => ws.send(frame(7, 'x')), null], ['a request to close our own output', (ws) => { ws.send(Buffer.from([255, 1])); ws.close(); }, null],
    ['a status that is not JSON', (ws) => ws.send(frame(3, 'oops')), null], ['a status that is a word', (ws) => ws.send(frame(3, '"oops"')), null], ['causes that are no list', (ws) => ws.send(frame(3, JSON.stringify({ status: 'Failure', details: { causes: {} } }))), null], ['a cause that is nothing', (ws) => ws.send(frame(3, JSON.stringify({ status: 'Failure', details: { causes: [null] } }))), null],
    ['output after the end', (ws) => { ws.send(frame(1, 'a')); ws.send(frame(3, OK)); ws.send(frame(1, 'late')); }, 0], ['an ordinary answer', (ws) => { ws.send(frame(1, 'a')); ws.send(frame(3, OK)); }, 0],
  ])('exec: %s', async (_n, f, code) => { talk = (ws) => f(ws); const r = await stream.execOnce(D, POD, 'web', ['ls'], 1500); expect(r.exitCode).toBe(code); if (code === 0) expect(r.stdout).toBe('a'); await wait(80); expect(uncaught).toEqual([]); expect(process.stdout.writableEnded).toBe(false); });
  it('port-forward: an empty frame, or one that asks to close, ends that connection and nothing else', async () => {
    for (const bad of [Buffer.alloc(0), Buffer.from([255, 1])]) { talk = (ws) => { ws.send(bad); ws.close(); }; const f = await stream.startForward(D, POD, 80); await new Promise<void>((r) => net.connect(f.localPort, f.localHost).on('error', () => {}).on('close', () => r()).resume()); stream.stopForward(f.id); }
    expect(uncaught).toEqual([]); expect(process.stdout.writableEnded).toBe(false);
  });
  it('a watch line that is not an object is an error to try again, not the end of KAC', async () => {
    const { relayWatch } = await import('../../apps/server/lib/watch.ts'); let out = ''; const res: any = Object.assign(new (await import('node:events')).EventEmitter(), { destroyed: false, writeHead() {}, flushHeaders() {}, write: (x: string) => { out += x; } });
    hook = (m, p, r) => { if (p.endsWith('/pods')) { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end('null\n'); } }; relayWatch('/api/v1/pods', '1', res); await vi.waitFor(() => expect(out).toContain('"type":"ERROR"')); res.destroyed = true; res.emit('close'); expect(out).toContain('JSON이 아닌'); expect(uncaught).toEqual([]);
  });
});

describe('streams end, and do not pile up', () => {
  it('a Pod that sends more than the browser reads has to wait, and so has a browser', async () => {
    let sent = 0, stop = false; const chunk = Buffer.concat([Buffer.from([0]), Buffer.alloc(64 * 1024)]);
    talk = (ws) => { ws.send(Buffer.from([0, 80, 0])); ws.send(Buffer.from([1, 80, 0])); const more = () => { if (stop || ws.readyState !== 1) return; if (ws.bufferedAmount < 1e6) { ws.send(chunk); sent += chunk.length; } setImmediate(more); }; more(); };
    let f = await stream.startForward(D, POD, 80); let c = net.connect(f.localPort, f.localHost); c.on('error', () => {}); c.pause(); await wait(1200); expect(sent).toBeGreaterThan(1e6); expect(sent).toBeLessThan(40e6);
    let got = 0; c.on('data', (x) => { got += x.length; }); c.resume(); await vi.waitFor(() => expect(got).toBeGreaterThan(50e6), 8000); stop = true; c.destroy(); stream.stopForward(f.id); // it goes on once it is read
    talk = (ws) => { ws.send(Buffer.from([0, 80, 0])); ws.send(Buffer.from([1, 80, 0])); ws.pause(); }; f = await stream.startForward(D, POD, 80); c = net.connect(f.localPort, f.localHost); c.on('error', () => {}); let taken = 0; const big = Buffer.alloc(1 << 20);
    for (let i = 0; i < 60; i++) { if (!c.write(big)) await Promise.race([new Promise((r) => c.once('drain', r)), wait(100)]); } taken = c.bytesWritten - c.writableLength; expect(taken).toBeLessThan(40e6); c.destroy(); stream.stopForward(f.id);
  }, 20_000);
  it('a connection that opens after the limit is closed, and one that never opens goes with its client', async () => {
    let open = 0; const track = (s: Duplex) => { open++; s.on('close', () => { open--; }); s.on('end', () => s.end()); s.on('error', () => {}); s.resume(); };
    upgrades = (_u, s) => { track(s); return true; }; const r = await stream.execOnce(D, POD, 'web', ['ls'], 300).catch((e: any) => e); expect(r.exitCode ?? null).toBe(null); await vi.waitFor(() => expect(open).toBe(0));
    const f = await stream.startForward(D, POD, 80); const cs = Array.from({ length: 20 }, () => net.connect(f.localPort, f.localHost).on('error', () => {})); await vi.waitFor(() => expect(open).toBe(20)); for (const c of cs) c.destroy(); await vi.waitFor(() => expect(open).toBe(0), 3000); stream.stopForward(f.id);
  }, 15_000);
});

it('what a program sends just before it closes still reaches a slow Pod', async () => {
  let ours: any, pod!: WebSocket, got = 0, over = false, n = 0; const send = WebSocket.prototype.send; const spy = vi.spyOn(WebSocket.prototype, 'send').mockImplementation(function (this: any, ...a: any[]) { if (!this._isServer) ours = this; return (send as any).apply(this, a); });
  try {
    talk = (ws) => { pod = ws; ws.send(Buffer.from([0, 80, 0])); ws.send(Buffer.from([1, 80, 0])); ws.on('message', (d: Buffer) => { if (d[0] === 0) got += d.length - 1; }); ws.on('close', () => { over = true; }); };
    const f = await stream.startForward(D, POD, 80), c = net.connect(f.localPort, f.localHost).on('error', () => {}); c.resume(); await vi.waitFor(() => expect(pod).toBeDefined()); await wait(150); pod.pause();
    while (!(ours?.bufferedAmount > 1 << 20)) { c.write(Buffer.alloc(16384)); n += 16384; await wait(1); } await wait(50); c.end(Buffer.alloc(5000)); n += 5000; await wait(400); pod.resume(); await vi.waitFor(() => expect(over).toBe(true), 5000); expect(got).toBe(n); stream.stopForward(f.id);
  } finally { spy.mockRestore(); }
}, 20_000);

it('answers that stay open end with the sign-in that opened them', async () => {
  const said = vi.spyOn(console, 'warn').mockImplementation(() => {}); hook = (_m, p, r) => { if (p.endsWith('/log')) { r.writeHead(200, { 'Content-Type': 'text/plain' }); r.write('2026-01-01T00:00:00Z a\n'); } };
  try {
    await app.listen({ port: 0, host: '127.0.0.1' }); const port = app.server.address().port, over: string[] = [];
    for (const url of ['/api/watch?gvr=core/v1/pods', `/api/logs?namespace=${D}&name=${POD}&container=web&follow=1`]) await new Promise<void>((ok, no) => http.get({ port, host: '127.0.0.1', path: url, headers: h() }, (r) => { expect(r.statusCode).toBe(200); r.on('error', () => {}).on('close', () => over.push(url)).once('data', () => ok()); }).on('error', no));
    expect(over).toEqual([]); await app.inject({ url: '/sw.js', headers: { host: '127.0.0.1:8003', 'service-worker': 'script' } }); await vi.waitFor(() => expect(over).toHaveLength(2));
  } finally { said.mockRestore(); }
});

it('a log that the cluster had not answered yet when all sign-ins ended does not open afterwards', async () => {
  const said = vi.spyOn(console, 'warn').mockImplementation(() => {}); let answer: (() => void) | undefined, lines = '', over = false;
  hook = (_m, p, r) => { if (p.endsWith('/log')) { answer = () => { r.writeHead(200, { 'Content-Type': 'text/plain' }); r.write('2026-01-01T00:00:00Z later\n'); }; return new Promise(() => {}); } };
  try {
    if (!app.server.listening) await app.listen({ port: 0, host: '127.0.0.1' }); const port = app.server.address().port;
    const { RENEW } = await import('../../apps/server/main.ts'); Object.assign(RENEW, { everyMs: 0 });
    http.get({ port, host: '127.0.0.1', path: `/api/logs?namespace=${D}&name=${POD}&container=web&follow=1`, headers: h() }, (r) => { r.on('data', (d) => { lines += d; }).on('error', () => {}).on('close', () => { over = true; }); }).on('error', () => { over = true; });
    await vi.waitFor(() => expect(answer).toBeDefined()); await app.inject({ url: '/sw.js', headers: { host: '127.0.0.1:8003', 'service-worker': 'script' } }); answer!();
    await vi.waitFor(() => expect(over).toBe(true), 2000); expect(lines).toBe('');
  } finally { said.mockRestore(); }
});

describe('back to read-only while a change is being prepared', () => {
  const opts = { ignoreDaemonSets: true, deleteEmptyDirData: true, force: true };
  it.each<[string, RegExp, string, any]>([
    ['restart', /deployments\/web$/, '/action/restart', { gvr: DEP, namespace: D, name: 'web' }], ['rollback', /deployments\/web$/, '/action/rollback', { namespace: D, name: 'web' }],
    ['apply', /configmaps\/late$/, '/apply', { yaml: `apiVersion: v1\nkind: ConfigMap\nmetadata: { name: late, namespace: ${D} }\n` }], ['drain', /poddisruptionbudgets$/, '/drain', { name: 'worker-2', confirm: 'worker-2', opts }],
  ])('%s sends nothing any more', async (_n, slow, url, body) => {
    let turned = false; hook = async (m, p) => { if (m === 'GET' && slow.test(p) && !turned) { turned = true; await post('/mode', { mode: 'read' }); } }; const r = await post(url, body); expect(turned).toBe(true); expect(r.statusCode).toBe(403); expect(r.json().error).toBe('read_only'); expect(writes()).toEqual([]);
  });
  it('a drain stops where it is and says how far it came', async () => {
    let n = 0; hook = async (m, p) => { if (/eviction$/.test(p) && ++n === 1) await post('/mode', { mode: 'read' }); }; const r = await post('/drain', { name: 'worker-2', confirm: 'worker-2', opts }); expect(writes().filter((x) => /eviction$/.test(x))).toHaveLength(1); expect(r.json().outcome.result).toBe('partial'); expect(last('drain').result).toBe('partial'); expect(r.body).toContain('읽기 전용 모드');
    await post('/mode', { mode: 'admin' }); await post('/action/cordon', { name: 'worker-2', on: false });
  });
});

describe('the record says what is known', () => {
  it('a change whose answer never came may have been made', async () => {
    const was = { ...kube.WRITE }; kube.WRITE.limitMs = 150; let late = false; hook = async (m, p) => { if (m === 'PATCH' && p.endsWith('/scale')) { await wait(400); late = true; } };
    try { const r = await post('/action/scale', { gvr: DEP, namespace: D, name: 'web', replicas: 4 }); expect(r.statusCode).toBe(502); expect(r.json().message).toContain('적용됐을 수 있습니다'); expect(last('scale').message).toContain('it may have been applied'); await vi.waitFor(() => expect(late).toBe(true)); await wait(50); expect((await get(`/object?gvr=${DEP}&namespace=${D}&name=web`)).json().object.spec.replicas).toBe(4); } finally { Object.assign(kube.WRITE, was); }
    expect(kube.WRITE.limitMs).toBeGreaterThan(30_000); // the longest that Kubernetes lets a webhook take
  });
  it('a check that did not run is not "ok"', async () => {
    const body = { src: { namespace: D, name: POD }, host: 'web', port: 80 }; talk = (ws) => { ws.send(frame(3, JSON.stringify({ status: 'Failure', message: 'exec: "sh": not found' }))); }; const r = await post('/netcheck', body); expect(r.json().result).toBe('exec-failed'); expect(last('pod.netcheck').result).toBe('error');
    talk = null; const ok = await post('/netcheck', body); expect(last('pod.netcheck')).toMatchObject({ result: 'ok', message: ok.json().result });
  });
  it('words that a webhook chooses do not reach it, as a reason, a field or a quoted value', () => {
    const e = (o: any) => Object.assign(new kube.KubeError(o.status ?? 422, o.reason ?? 'Invalid', o.message ?? 'no', o.details)); const bad = /hunter2|HunterTwo/;
    for (const secret of [true, false]) expect(failure(e({ reason: 'HunterTwoPassword' }), secret)).not.toMatch(bad);
    expect(failure(e({ message: 'value conflicts with "hunter2"' }), false)).not.toMatch(bad); expect(failure(e({ details: { causes: [{ field: 'hunter2' }] } }), false)).not.toMatch(bad);
    expect(failure(e({ status: 409, reason: 'Conflict', message: 'Apply failed with 1 conflict: conflict with "kubectl-client-side-apply": .spec.replicas' }), false)).toContain('conflict with "kubectl-client-side-apply"');
    expect(failure(e({ details: { causes: [{ field: 'spec.template.spec.containers[0].image' }] } }), false)).toContain('spec.template.spec.containers[0].image');
  });
});

describe('too much', () => {
  it('an answer that is too large is refused with a way out', async () => {
    const was = { ...kube.ANSWER }; kube.ANSWER.maxBytes = 200_000; hook = (m, p, res) => { if (p.endsWith('/configmaps')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(`{"items":[${'"x",'.repeat(200_000)}"x"]}`); } };
    try { const r = await get('/list?gvr=core/v1/configmaps'); expect(r.statusCode).toBe(502); expect(r.json().message).toContain('네임스페이스를 골라'); } finally { Object.assign(kube.ANSWER, was); }
  });
  it('an API group with an entry that names nothing does not take the lists away', async () => {
    hook = (m, p, res) => { if (p === '/apis/batch/v1') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"resources":[{},null,{"name":"jobs","kind":"Job","namespaced":true}]}'); } }; const r = await get('/discovery?force=1'); expect(r.statusCode).toBe(200); expect(r.json().resources.filter((x: any) => x.group === 'batch').map((x: any) => x.resource)).toEqual(['jobs']); hook = () => {}; await get('/discovery?force=1');
  });
  it('a policy with thousands of addresses is judged in time, and the same as a small one', () => {
    const pod = (i: number) => ({ metadata: { name: `p${i}`, namespace: 'a', labels: { n: String(i) } }, status: { podIP: `10.0.0.${i}`, podIPs: [{ ip: `10.0.0.${i}` }, { ip: `fd00::${i}` }] } }), pods = Array.from({ length: 30 }, (_, i) => pod(i + 1)); const np = (from: any[]) => ({ metadata: { name: 'x', namespace: 'a' }, spec: { podSelector: {}, policyTypes: ['Ingress'], ingress: [{ from }] } });
    const tail = [{ ipBlock: { cidr: '10.0.0.0/28', except: ['10.0.0.4/32'] } }, { podSelector: { matchLabels: { n: '20' } } }], many = np([...Array.from({ length: 20_000 }, (_, i) => ({ ipBlock: { cidr: `fd99:${(i % 60000).toString(16)}::/32` } })), ...tail]);
    const table = (p: any) => { const known = { of: new Map(), peers: new Map() }; return pods.map((x) => pods.map((y) => evaluateTraffic([p], {}, x, y, undefined, 'TCP', known).allowed)); }; const t = performance.now(), got = table(many); expect(performance.now() - t).toBeLessThan(3000); expect(got).toEqual(table(np(tail))); expect(got[0][5]).toBe(true); expect(got[3][5]).toBe(false); expect(got[19][5]).toBe(true); expect(got[25][5]).toBe(false);
    expect(got).toEqual(pods.map((x) => pods.map((y) => evaluateTraffic([np(tail)], {}, x, y).allowed)));
  });
  it('an image name or a message made to be slow is not', () => {
    const p = (image: string, reason: string, message: string) => ({ metadata: { name: 'evil', namespace: D, uid: 'e' }, spec: { containers: [{ name: 'c', image }] }, status: { phase: 'Pending', conditions: [{ type: 'PodScheduled', status: 'False', reason: 'Unschedulable', message }], containerStatuses: [{ name: 'c', image, ready: false, restartCount: 0, state: { waiting: { reason, message } } }] } });
    const z = 'z'.repeat(80_000), t = performance.now(); for (const [i, m] of [[`b"c@${z}`, `couldn't parse image name "b\\"c@${z}"`], ['nginx', 'x'.repeat(64_000)], [z, z + z], ['a', ' '.repeat(80_000)]]) diagnose({ s: { pods: [p(i, 'ErrImagePull', m)] }, events: [] } as any); expect(performance.now() - t).toBeLessThan(1500);
  });
});
