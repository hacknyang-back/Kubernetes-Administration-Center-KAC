// What a change says about itself: the answer, the audit log, and what happens when only a part of it worked.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startFake } from '../fixtures/fake-kube.ts';

let app: any, a: any, b: any, TOKEN = '', dir = '', store: any; const D = 'kac-demo'; const DEP = 'apps/v1/deployments';
let hook: (m: string, p: string, res: any) => any = () => {}; const seen: string[] = [];
beforeAll(async () => {
  a = await startFake(0, { intercept: (m, p, res) => { seen.push(`${m} ${p}`); return hook(m, p, res); } }); b = await startFake(0, { readonly: true });
  dir = mkdtempSync(join(tmpdir(), 'kac-writes-')); const kc = join(dir, 'kc');
  const cl = (n: string, p: number) => `- { name: ${n}, cluster: { server: "http://127.0.0.1:${p}", insecure-skip-tls-verify: true } }`;
  writeFileSync(kc, `apiVersion: v1\nkind: Config\ncurrent-context: a\nusers: [{ name: u, user: { token: t } }]\nclusters:\n${cl('a', a.port)}\n${cl('b', b.port)}\ncontexts:\n- { name: a, context: { cluster: a, user: u } }\n- { name: b, context: { cluster: b, user: u } }\n`);
  process.env.KAC_DATA_DIR = dir; process.env.KAC_KUBECONFIG = kc; store = await import('../../apps/server/lib/store.ts'); TOKEN = store.TOKEN;
  (await import('../../apps/server/lib/kube.ts')).loadConfig(); app = await (await import('../../apps/server/main.ts')).build(); await post('/mode', { mode: 'admin' });
});
afterAll(async () => { await app.close(); a.close(); b.close(); });
beforeEach(() => { hook = () => {}; seen.length = 0; });
const h = () => ({ host: '127.0.0.1:8003', cookie: `kac_token=${TOKEN}`, 'x-kac-request': '1' });
const post = (u: string, payload: any) => app.inject({ method: 'POST', url: '/api' + u, headers: h(), payload });
const get = (u: string) => app.inject({ method: 'GET', url: '/api' + u, headers: h() });
const audit = async () => (await get('/audit')).json(); const last = async (action: string) => (await audit()).find((e: any) => e.action === action);
const writes = () => seen.filter((x) => /^(PATCH|POST|DELETE)/.test(x) && !/reviews$/.test(x));
const cm = (n: string) => `apiVersion: v1\nkind: ConfigMap\nmetadata: { name: ${n}, namespace: ${D} }\ndata: { a: "1" }\n`;

describe('several documents', () => {
  it("KAC's own read-only account can be applied: all names are asked for once, before anything is written", async () => {
    const yaml = readFileSync(resolve(import.meta.dirname, '../../deploy/rbac/kac-readonly.yaml'), 'utf8');
    const r = await post('/apply', { yaml }); expect(r.statusCode).toBe(428); expect(r.json().message).toContain('"kac-system, hacknyang-kac-viewer"'); expect(writes()).toEqual([]);
    const ok = (await post('/apply', { yaml, confirm: 'kac-system, hacknyang-kac-viewer' })).json(); expect(ok.results.map((x: any) => x.status)).toEqual(['saved', 'saved', 'saved', 'saved']); expect(ok.outcome).toBeUndefined();
  });
  it('a document that cannot be sent stops all of them before the first write', async () => {
    const r = await post('/apply', { yaml: `${cm('one')}---\napiVersion: x.io/v1\nkind: Nope\nmetadata: { name: n }\n` }); expect(r.statusCode).toBe(404); expect(writes()).toEqual([]);
  });
  it('one refused in the middle: saved, failed, not tried', async () => {
    hook = (m, p) => (m === 'PATCH' && p.endsWith('/two') ? 422 : undefined);
    const r = (await post('/apply', { yaml: ['one', 'two', 'three'].map(cm).join('---\n') })).json(); expect(r.results.map((x: any) => x.status)).toEqual(['saved', 'failed', 'skipped']); expect(r.results[1].error.message).toContain('two'); expect(r.outcome).toMatchObject({ result: 'partial' }); expect(r.outcome.message).toContain('저장됨 1');
    expect((await get(`/object?gvr=core/v1/configmaps&namespace=${D}&name=one`)).statusCode).toBe(200); expect((await get(`/object?gvr=core/v1/configmaps&namespace=${D}&name=three`)).statusCode).toBe(404);
    const dry = (await post('/apply', { dryRun: true, yaml: ['one', 'two', 'three'].map(cm).join('---\n') })).json(); expect(dry.results.map((x: any) => x.status)).toEqual(['checked', 'failed', 'checked']);
  });
});
describe('drain', () => {
  const opts = { ignoreDaemonSets: true, deleteEmptyDirData: true, force: true }; const evicts = (p: string) => p.endsWith('/eviction');
  it('some refused: partial, in the answer and in the log', async () => {
    let n = 0; hook = (_m, p) => (evicts(p) && n++ === 0 ? 429 : undefined);
    const r = (await post('/drain', { name: 'worker-1', confirm: 'worker-1', opts })).json(); const all = r.results.length; expect(all).toBeGreaterThan(1);
    expect(r.outcome).toEqual({ result: 'partial', message: `일부만 축출 요청됨 (${all - 1}/${all}) · partly evicted` }); expect(await last('drain')).toMatchObject({ result: 'partial', message: r.outcome.message });
  });
  it('all refused: an error in the log', async () => {
    hook = (_m, p) => (evicts(p) ? 429 : undefined); const r = (await post('/drain', { name: 'worker-2', confirm: 'worker-2', opts })).json(); expect(r.outcome.result).toBe('error'); expect(await last('drain')).toMatchObject({ result: 'error' });
  });
  it('a Pod that is already gone is not a failure; an error after the cordon says that the node is cordoned', async () => {
    let n = 0; hook = (_m, p) => (evicts(p) && n++ === 0 ? 404 : undefined); expect((await post('/drain', { name: 'worker-2', confirm: 'worker-2', opts })).json().outcome).toBeUndefined();
    let c = false; hook = (m, p) => { if (m === 'PATCH') c = true; return c && p.endsWith('poddisruptionbudgets') ? 500 : undefined; }; const r = await post('/drain', { name: 'worker-2', confirm: 'worker-2', opts }); expect(r.statusCode).toBe(500); expect(r.json().message).toContain('이미 cordon');
  });
  it('the Pods are listed after the cordon, so one placed just before it is not forgotten', async () => {
    await post('/drain', { name: 'worker-3', confirm: 'worker-3', opts }); const cordon = seen.indexOf('PATCH /api/v1/nodes/worker-3'); expect(seen.lastIndexOf('GET /api/v1/pods')).toBeGreaterThan(cordon); expect(cordon).toBeGreaterThan(-1);
  });
});
describe('what the API server says about a Secret stays out of the log', () => {
  it('a refused Secret: status only', async () => {
    hook = (m, p, res) => { if (m === 'PATCH' && p.includes('/secrets/')) res.writeHead(422, { 'Content-Type': 'application/json' }).end(JSON.stringify({ kind: 'Status', reason: 'Invalid', message: 'stringData.pin: expected string, got &value.valueUnstructured{Value:48291357}' })); };
    const r = await post('/apply', { yaml: `apiVersion: v1\nkind: Secret\nmetadata: { name: s, namespace: ${D} }\nstringData: { pin: 48291357 }\n` }); expect(r.body).toContain('48291357'); // the person who typed it sees why
    expect(readFileSync(join(dir, 'audit.jsonl'), 'utf8')).not.toContain('48291357'); expect(await last('apply')).toMatchObject({ result: 'error', status: 422 });
  });
  it('a value the API server quotes back is cut for every kind', async () => {
    hook = (m, p, res) => { if (m === 'PATCH' && p.includes('/pods/')) res.writeHead(422, { 'Content-Type': 'application/json' }).end(JSON.stringify({ kind: 'Status', reason: 'Invalid', message: 'env[0].value: expected string, got &value.valueUnstructured{Value:59402468}' })); };
    await post('/apply', { yaml: `apiVersion: v1\nkind: Pod\nmetadata: { name: q, namespace: ${D} }\nspec: { containers: [{ name: a, image: b, env: [{ name: PW, value: 59402468 }] }] }\n` }); expect(readFileSync(join(dir, 'audit.jsonl'), 'utf8')).not.toContain('59402468'); expect((await last('apply')).message).toContain('expected string');
  });
});
it('file modes are read as kubectl reads them: 0400 is octal', async () => {
  const d = (await post('/apply', { dryRun: true, yaml: `apiVersion: v1\nkind: Pod\nmetadata: { name: m, namespace: ${D}, labels: { a: "0400" } }\nspec: { containers: [{ name: a, image: b }], volumes: [{ name: v, secret: { secretName: s, defaultMode: 0400 } }] }\n` })).json(); expect(d.results[0].object.spec.volumes[0].secret.defaultMode).toBe(256); expect(d.results[0].object.metadata.labels.a).toBe('0400');
});
it('a failing /readyz is an error, however long the list before the failed line', async () => {
  hook = (_m, p, res) => { if (p === '/readyz') res.writeHead(500, { 'Content-Type': 'text/plain' }).end(Array.from({ length: 20 }, (_, i) => `[+]poststarthook/some-long-hook-name-${i} ok`).join('\n') + '\n[-]shutdown failed: reason withheld\nreadyz check failed'); };
  expect((await get('/overview')).json().checks.find((c: any) => c.id === 'api').status).toBe('err');
});
describe('audit log', () => {
  const file = () => join(dir, 'audit.jsonl'); const scale = (replicas: number) => post('/action/scale', { gvr: DEP, namespace: D, name: 'web', replicas });
  it('a change is written down before it starts and when it ends; one without an end is shown as such', async () => {
    const n = readFileSync(file(), 'utf8').split('\n').length; await scale(4); const lines = readFileSync(file(), 'utf8').trim().split('\n').slice(n - 1).map((x) => JSON.parse(x)); expect(lines.map((x) => x.result)).toEqual(['started', 'ok']); expect(lines[0].id).toBe(lines[1].id);
    expect((await audit()).filter((e: any) => e.id === lines[0].id)).toHaveLength(1);
    store.audit({ id: 'cut', action: 'drain', target: 'Node x', result: 'started' }); expect((await audit())[0]).toMatchObject({ id: 'cut', result: 'started' });
  });
  it('a log that cannot be written does not turn a change into an error, but a Secret is not shown without its record', async () => {
    renameSync(file(), file() + '.bak'); mkdirSync(file());
    try {
      const r = await scale(5); expect(r.statusCode).toBe(200); expect(r.json().warnings.join()).toContain('감사 기록을 쓰지 못했습니다');
      expect((await post('/secret/reveal', { namespace: D, name: 'db-credentials', key: 'password' })).statusCode).toBe(500);
    } finally { rmdirSync(file()); renameSync(file() + '.bak', file()); }
  });
  it('a line cut in the middle: the page opens and says how many lines it skipped, and the next record gets its own line', async () => {
    appendFileSync(file(), '{"at":"2026-01-01T00:00:00Z","acti'); await scale(3); const e = await audit(); expect(e[0]).toMatchObject({ action: 'audit.skipped' }); expect(e[0].message).toContain('1줄'); expect(e[1]).toMatchObject({ action: 'scale', result: 'ok' });
  });
  it('after a cluster switch the user name of the new cluster is recorded', async () => {
    await get('/session'); await post('/context', { context: 'b' }); await post('/mode', { mode: 'admin' }); await scale(2); expect(await last('scale')).toMatchObject({ context: 'b', identity: 'sample-viewer', result: 'error' });
    await post('/context', { context: 'a' }); await post('/mode', { mode: 'admin' });
  });
});
describe('requests that cannot do what they say', () => {
  it('delete without a name is refused, not turned into a delete of the whole list', async () => { for (const x of [{ namespace: D }, { namespace: D, name: '' }, { name: 'web' }]) expect((await post('/delete', { gvr: DEP, confirm: x.name, ...x })).statusCode).toBe(422); expect(writes()).toEqual([]); });
  it('a paused Deployment: restart and rollback say why they would do nothing', async () => {
    await fetch(`http://127.0.0.1:${a.port}/apis/apps/v1/namespaces/${D}/deployments/web`, { method: 'PATCH', headers: { 'content-type': 'application/merge-patch+json' }, body: '{"spec":{"paused":true}}' });
    for (const r of [await post('/action/restart', { gvr: DEP, namespace: D, name: 'web' }), await post('/action/rollback', { namespace: D, name: 'web' })]) { expect(r.statusCode).toBe(409); expect(r.json().message).toContain('kubectl rollout resume'); }
    await fetch(`http://127.0.0.1:${a.port}/apis/apps/v1/namespaces/${D}/deployments/web`, { method: 'PATCH', headers: { 'content-type': 'application/merge-patch+json' }, body: '{"spec":{"paused":null}}' });
  });
  it('a change that only starts something says "requested"', async () => {
    expect((await post('/action/restart', { gvr: DEP, namespace: D, name: 'web' })).json().accepted).toBe(true); expect((await post('/action/scale', { gvr: DEP, namespace: D, name: 'web', replicas: 2 })).json().accepted).toBe(true);
  });
});
