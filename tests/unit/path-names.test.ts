// Names from a request stay inside their part of the API path: no detour to unmasked Secrets, no skipped confirmation.
import { it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFake } from '../fixtures/fake-kube.ts';

let fake: any, app: any, dir = '', TOKEN = ''; const seen: string[] = [];
const json = (res: any, o: any) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
beforeAll(async () => {
  // the sample cluster has no metrics API; serve just enough of one for /api/metrics to go on
  const g = (name: string, version: string) => ({ name, versions: [{ version }], preferredVersion: { version } });
  fake = await startFake(0, { intercept: (m, p, res) => { seen.push(`${m} ${p}`); if (p === '/apis') json(res, { groups: [g('metrics.k8s.io', 'v1beta1'), g('apps', 'v1')] }); else if (p.startsWith('/apis/metrics.k8s.io/v1beta1')) json(res, { items: [] }); } });
  dir = mkdtempSync(join(tmpdir(), 'kac-path-')); const kc = join(dir, 'kc');
  writeFileSync(kc, `apiVersion: v1\nkind: Config\nclusters:\n- name: s\n  cluster: { server: "http://127.0.0.1:${fake.port}", insecure-skip-tls-verify: true }\nusers:\n- name: u\n  user: { token: t }\ncontexts:\n- name: c\n  context: { cluster: s, user: u }\ncurrent-context: c\n`);
  process.env.KAC_DATA_DIR = dir; process.env.KAC_KUBECONFIG = kc;
  TOKEN = (await import('../../apps/server/lib/store.ts')).TOKEN; (await import('../../apps/server/lib/kube.ts')).loadConfig();
  app = await (await import('../../apps/server/main.ts')).build();
});
afterAll(async () => { await app.close(); fake.close(); });
const H = () => ({ host: '127.0.0.1:8003', cookie: `kac_token=${TOKEN}`, 'x-kac-request': '1' });
const get = (url: string) => app.inject({ method: 'GET', url: '/api' + url, headers: H() });
const post = (url: string, payload: any) => app.inject({ method: 'POST', url: '/api' + url, headers: H(), payload });
const value = Buffer.from('s3cr3t-sample').toString('base64');

it.each(['../../../../../api/v1/secrets?x=', '../../../../../api/v1/secrets#', '..', '%2e%2e'])('metrics of namespace %s never reads Secrets', async (ns) => {
  seen.length = 0; const r = await get(`/metrics?namespace=${encodeURIComponent(ns)}`);
  expect(r.body).not.toContain(value); expect(seen.filter((x) => x.includes('/secrets'))).toEqual([]);
});
it('metrics of an ordinary namespace still work', async () => { expect((await get('/metrics?namespace=kac-demo')).json().available).toBe(true); });
it.each(['./kube-system', 'kube-system/.', 'x/../kube-system'])('rollback in %s does not reach kube-system without the typed name', async (ns) => {
  await post('/mode', { mode: 'admin' }); seen.length = 0;
  const r = await post('/action/rollback', { namespace: ns, name: 'coredns' }); expect([400, 404]).toContain(r.statusCode);
  expect(seen.filter((x) => x.includes('/namespaces/kube-system/'))).toEqual([]); await post('/mode', { mode: 'read' });
});
it("deleting an object named '..' does not delete its namespace", async () => {
  await post('/mode', { mode: 'admin' }); seen.length = 0;
  expect((await post('/delete', { gvr: 'core/v1/pods', namespace: 'kac-demo', name: '..', confirm: '..' })).statusCode).toBe(400);
  expect(seen.filter((x) => x.startsWith('DELETE'))).toEqual([]); await post('/mode', { mode: 'read' });
  if (existsSync(join(dir, 'audit.jsonl'))) expect(readFileSync(join(dir, 'audit.jsonl'), 'utf8')).not.toContain(value);
});
