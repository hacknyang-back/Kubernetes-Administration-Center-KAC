// Values of a Secret leave KAC only through "reveal", which is recorded: not through a request without a name, not through an annotation.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFake } from '../fixtures/fake-kube.ts';

let app: any, fake: any, TOKEN = '', dir = ''; const D = 'kac-demo'; const seen: string[] = []; let hook: (m: string, p: string, res: any) => any = () => {};
beforeAll(async () => {
  fake = await startFake(0, { intercept: (m, p, res) => { seen.push(`${m} ${p}`); return hook(m, p, res); } });
  dir = mkdtempSync(join(tmpdir(), 'kac-copies-')); const kc = join(dir, 'kc');
  writeFileSync(kc, `apiVersion: v1\nkind: Config\ncurrent-context: a\nusers: [{ name: u, user: { token: t } }]\nclusters: [{ name: a, cluster: { server: "http://127.0.0.1:${fake.port}", insecure-skip-tls-verify: true } }]\ncontexts: [{ name: a, context: { cluster: a, user: u } }]\n`);
  process.env.KAC_DATA_DIR = dir; process.env.KAC_KUBECONFIG = kc; TOKEN = (await import('../../apps/server/lib/store.ts')).TOKEN;
  (await import('../../apps/server/lib/kube.ts')).loadConfig(); app = await (await import('../../apps/server/main.ts')).build(); await post('/mode', { mode: 'admin' });
});
afterAll(async () => { await app.close(); fake.close(); });
beforeEach(() => { hook = () => {}; seen.length = 0; });
const h = () => ({ host: '127.0.0.1:8003', cookie: `kac_token=${TOKEN}`, 'x-kac-request': '1' });
const get = (u: string) => app.inject({ method: 'GET', url: '/api' + u, headers: h() }); const post = (u: string, payload: any) => app.inject({ method: 'POST', url: '/api' + u, headers: h(), payload });
const plain = 's3cr3t-sample', b64 = Buffer.from(plain).toString('base64'); const SECRETS = 'gvr=core/v1/secrets';
const writes = () => seen.filter((x) => /^(PATCH|POST|DELETE)/.test(x) && !/reviews$/.test(x));

describe('an object without a name is not its whole list', () => {
  it.each(['', '&name=', `&namespace=${D}`, `&namespace=${D}&name=`, `&namespace=${D}&name=&name=`])('GET /object?gvr=core/v1/secrets%s', async (q) => {
    const r = await get(`/object?${SECRETS}${q}`); expect(r.statusCode).toBeGreaterThanOrEqual(400); expect(r.body).not.toContain(b64); expect(seen.filter((x) => x.includes('/secrets'))).toEqual([]);
  });
  it('with its name it is shown, masked', async () => { const r = await get(`/object?${SECRETS}&namespace=${D}&name=db-credentials`); expect(r.statusCode).toBe(200); expect(r.body).not.toContain(b64); expect(r.json().object.data.password).toBe('<masked: 13 bytes>'); });
  it('a change without a name is refused before anything is sent', async () => {
    const gvr = 'apps/v1/deployments'; const n = existsSync(join(dir, 'audit.jsonl')) ? readFileSync(join(dir, 'audit.jsonl'), 'utf8') : '';
    for (const [u, b] of [['/action/scale', { gvr, namespace: D, replicas: 0 }], ['/action/restart', { gvr, namespace: D }], ['/action/rollback', { namespace: D }], ['/action/cordon', { on: true }], ['/drain', { opts: {} }], ['/drain/plan', { opts: {} }]] as const) for (const name of [undefined, ''])
      expect((await post(u, { ...b, name })).statusCode, `${u} ${name}`).toBe(422);
    expect(writes()).toEqual([]); expect(existsSync(join(dir, 'audit.jsonl')) ? readFileSync(join(dir, 'audit.jsonl'), 'utf8') : '').toBe(n);
  });
});

describe('an encoded slash in a name is not a way to another object', () => {
  // the API server decodes the path first: namespaces/kac-demo%2Fsecrets%2Fdb-credentials is that Secret, and a Namespace is not masked
  it.each(['kac-demo/secrets/db-credentials', 'kac-demo/secrets', 'kac-demo%2Fsecrets%2Fdb-credentials'])('GET /object of the namespace %s', async (name) => {
    const r = await get(`/object?gvr=core/v1/namespaces&name=${encodeURIComponent(name)}`); expect(r.statusCode).toBe(400); expect(r.body).not.toContain(b64); expect(seen.filter((x) => x.includes('/secrets'))).toEqual([]);
  });
  it('a change does not reach kube-system without the typed name', async () => {
    expect((await post('/action/restart', { gvr: 'apps/v1/deployments', namespace: 'x/../kube-system', name: 'coredns' })).statusCode).toBe(400); expect(writes()).toEqual([]);
  });
  it('an answer of another kind than the one asked for is not shown', async () => {
    hook = (m, p, res) => { if (p.endsWith('/namespaces/odd')) res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ kind: 'Secret', metadata: { name: 'odd' }, data: { password: b64 } })); };
    const r = await get('/object?gvr=core/v1/namespaces&name=odd'); expect(r.statusCode).toBe(502); expect(r.body).not.toContain(b64);
  });
});

describe('a name must be text: ["kube-system"] is not a way around the typed name', () => {
  const ns = ['kube-system']; const gvr = 'apps/v1/deployments';
  it('changes in kube-system ask for the name', async () => {
    for (const [u, b] of [['/action/restart', { gvr }], ['/action/scale', { gvr, replicas: 3 }], ['/action/rollback', {}]] as const) {
      expect((await post(u, { ...b, namespace: 'kube-system', name: 'coredns' })).statusCode, u).toBe(428); expect((await post(u, { ...b, namespace: ns, name: 'coredns' })).statusCode, u).toBe(400);
    }
    expect(writes()).toEqual([]);
  });
  it('a command, a check or a container in kube-system asks for the name', async () => {
    const name = (await get('/list?gvr=core/v1/pods&namespace=kube-system')).json().items.find((p: any) => p.status?.phase === 'Running').metadata.name; seen.length = 0;
    expect((await post('/exec', { namespace: 'kube-system', name, command: ['ls'] })).statusCode).toBe(428); expect((await post('/exec', { namespace: ns, name, command: ['ls'] })).statusCode).toBe(400);
    expect((await post('/netcheck', { src: { namespace: ns, name }, host: 'a.b', port: 80 })).statusCode).toBe(400); expect((await post('/portforward', { namespace: ns, name, port: 80 })).statusCode).toBe(400);
  });
  it('a manifest: name and namespace are text', async () => {
    for (const m of ['{ name: a, namespace: [kube-system] }', '{ name: 123, namespace: x }', '{ name: [a] }']) { const r = await post('/apply', { yaml: `apiVersion: v1\nkind: ConfigMap\nmetadata: ${m}\n` }); expect(r.statusCode, m).toBe(422); }
    expect(writes()).toEqual([]);
  });
});

describe('safeguards that one way in had and another did not', () => {
  it('replicas 0 in a manifest asks for the name, as the scale button does', async () => {
    const yaml = (n: number) => `apiVersion: apps/v1\nkind: Deployment\nmetadata: { name: web, namespace: ${D} }\nspec: { replicas: ${n} }\n`;
    const r = await post('/apply', { yaml: yaml(0) }); expect(r.statusCode).toBe(428); expect(r.json().message).toContain('"web"'); expect(writes()).toEqual([]);
    expect((await post('/apply', { yaml: yaml(0), dryRun: true })).statusCode).toBe(200); expect((await post('/apply', { yaml: yaml(0), confirm: 'web' })).statusCode).toBe(200); expect((await post('/apply', { yaml: yaml(2) })).statusCode).toBe(200);
  });
  it('a port-forward to a Pod of kube-system asks for the name', async () => {
    const name = (await get('/list?gvr=core/v1/pods&namespace=kube-system')).json().items.find((p: any) => p.status?.phase === 'Running').metadata.name; const pod = { namespace: 'kube-system', name, port: 80 };
    expect((await post('/portforward', pod)).statusCode).toBe(428); expect((await get('/portforwards')).json().forwards).toEqual([]);
    const f = await post('/portforward', { ...pod, confirm: name }); expect(f.statusCode).toBe(200); await post('/portforward/stop', { id: f.json().id });
  });
  it('back in read-only mode no port-forward stays open, and each end is recorded', async () => {
    const f = (await post('/portforward', { namespace: D, name: 'db-0', port: 5432 })).json(); expect((await post('/mode', { mode: 'read' })).json()).toEqual({ mode: 'read', closed: 1 });
    expect((await get('/portforwards')).json().forwards).toEqual([]); await expect(fetch(`http://${f.localHost}:${f.localPort}/`)).rejects.toThrow();
    expect((await get('/audit')).json().find((e: any) => e.action === 'pod.portforward.stop')).toMatchObject({ target: f.id, message: 'mode.read' }); await post('/mode', { mode: 'admin' });
  });
  it('a change that waited for the user name while read-only mode came back is not carried out', async () => {
    (await import('../../apps/server/lib/kube.ts')).loadConfig(); // a new connection: the user name is not known yet
    hook = async (_m, p) => { if (p.endsWith('/selfsubjectreviews')) { await new Promise((r) => setTimeout(r, 150)); return 404; } };
    const both = [post('/action/scale', { gvr: 'apps/v1/deployments', namespace: D, name: 'web', replicas: 3 }), post('/portforward', { namespace: D, name: 'db-0', port: 5435 })];
    await new Promise((r) => setTimeout(r, 60)); await post('/mode', { mode: 'read' }); for (const r of await Promise.all(both)) expect(r.statusCode).toBe(403);
    expect(writes().filter((x) => !x.includes('/apis/authentication'))).toEqual([]); expect((await get('/portforwards')).json().forwards).toEqual([]); await post('/mode', { mode: 'admin' });
  });
  it('one that is still being opened then does not stay either', async () => {
    const stream = await import('../../apps/server/lib/stream.ts'); const p = stream.startForward(D, 'db-0', 5434); stream.stopAllForwards(); await expect(p).rejects.toThrow('all port-forwards were closed'); expect(stream.listForwards()).toEqual([]);
  });
});

describe('copies of a Secret in its annotations', () => {
  // what kubectl, kapp and home-made scripts leave behind, and names that stay readable
  const notes = { 'kubectl.kubernetes.io/last-applied-configuration': `{"stringData":{"password":"${plain}"}}`, 'kapp.k14s.io/original': `{"data":{"password":"${b64}"}}`, 'example.com/backup': plain, 'meta.helm.sh/release-name': 'my-db' };
  const secret = { apiVersion: 'v1', kind: 'Secret', metadata: { name: 's', namespace: D, annotations: notes }, data: { password: b64 } };
  const serve = (m: string, p: string, res: any) => { if (m === 'GET' && p.endsWith('/secrets/s')) res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(secret)); else if (m === 'GET' && p.endsWith('/secrets')) { const { kind: _k, apiVersion: _a, ...item } = secret; res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ kind: 'SecretList', metadata: {}, items: [item] })); } else if (m === 'PATCH') res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(secret)); };
  it.each([['object', `/object?${SECRETS}&namespace=${D}&name=s`], ['list', `/list?${SECRETS}&namespace=${D}`], ['graph', `/graph?namespace=${D}`], ['diagnose', `/diagnose?namespace=${D}`]])('%s', async (_n, u) => {
    hook = serve; const r = await get(u); expect(r.statusCode).toBe(200); expect(r.body).not.toContain(plain); expect(r.body).not.toContain(b64);
  });
  it('the diff and the answer of an apply', async () => {
    hook = serve; const r = await post('/apply', { dryRun: true, yaml: `apiVersion: v1\nkind: Secret\nmetadata: { name: s, namespace: ${D} }\n` }); expect(r.statusCode).toBe(200); expect(r.body).not.toContain(plain); expect(r.body).not.toContain(b64);
  });
  it('keys and well-known names stay readable, other kinds are not touched', async () => {
    const { maskSecret } = await import('../../apps/server/routes/api.ts'); const a = maskSecret(secret).metadata.annotations;
    expect(Object.keys(a)).toEqual(Object.keys(notes)); expect(a['meta.helm.sh/release-name']).toBe('my-db'); expect(a['example.com/backup']).toBe('<masked: 13 bytes>'); expect(secret.metadata.annotations).toEqual(notes);
    const cm = { kind: 'ConfigMap', metadata: { annotations: notes } }; expect(maskSecret(cm)).toBe(cm);
  });
  it('a masked value is never written back, wherever it stands', async () => {
    for (const x of ['stringData: { a: "<masked: 3 bytes>" }', 'metadata: { name: s, annotations: { example.com/backup: "<masked: 13 bytes>" } }']) {
      const r = await post('/apply', { yaml: `apiVersion: v1\nkind: Secret\n${x.startsWith('metadata') ? '' : 'metadata: { name: s }\n'}${x}\n` }); expect(r.json().error).toBe('masked_secret');
    }
    expect(writes()).toEqual([]);
  });
});
