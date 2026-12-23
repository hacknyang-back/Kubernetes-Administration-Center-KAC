// A view, a write and a running job stay with the cluster they started on, even when another tab switches context.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFake } from '../fixtures/fake-kube.ts';

let app: any, a: any, b: any, TOKEN = '';
const seen: Record<'a' | 'b', string[]> = { a: [], b: [] };
let onA: (method: string, path: string) => any = () => {};
beforeAll(async () => {
  a = await startFake(0, { intercept: (m, p) => { seen.a.push(`${m} ${p}`); return onA(m, p); } });
  b = await startFake(0, { intercept: (m, p) => { seen.b.push(`${m} ${p}`); } });
  const dir = mkdtempSync(join(tmpdir(), 'kac-switch-')); const kc = join(dir, 'kc');
  writeFileSync(kc, `apiVersion: v1\nkind: Config\ncurrent-context: a\nusers: [{ name: u, user: { token: t } }]\nclusters:\n- { name: a, cluster: { server: "http://127.0.0.1:${a.port}", insecure-skip-tls-verify: true } }\n- { name: b, cluster: { server: "http://127.0.0.1:${b.port}", insecure-skip-tls-verify: true } }\ncontexts:\n- { name: a, context: { cluster: a, user: u } }\n- { name: b, context: { cluster: b, user: u } }\n- { name: broken, context: { cluster: gone, user: u } }\n`);
  process.env.KAC_DATA_DIR = dir; process.env.KAC_KUBECONFIG = kc;
  TOKEN = (await import('../../apps/server/lib/store.ts')).TOKEN;
  (await import('../../apps/server/lib/kube.ts')).loadConfig();
  app = await (await import('../../apps/server/main.ts')).build();
});
afterAll(async () => { await app.close(); a.close(); b.close(); });

const headers = (cluster?: string) => ({ host: '127.0.0.1:8003', cookie: `kac_token=${TOKEN}`, 'x-kac-request': '1', ...(cluster ? { 'x-kac-cluster': cluster } : {}) });
const get = (url: string, cluster?: string) => app.inject({ method: 'GET', url, headers: headers(cluster) });
const post = (url: string, payload: any, cluster?: string) => app.inject({ method: 'POST', url, headers: headers(cluster), payload });
const id = async () => (await get('/api/session')).json().config.id as string;
const use = async (context: string, admin = false) => { await post('/api/context', { context }); if (admin) await post('/api/mode', { mode: 'admin' }); return id(); };
const scale = { gvr: 'apps/v1/deployments', namespace: 'kac-demo', name: 'web', replicas: 5 };

describe('one view, one cluster', () => {
  it('a write or read from a view of A is refused after the switch to B', async () => {
    const ida = await use('a'); const idb = await use('b', true); expect(ida).not.toBe(idb);
    seen.a = []; seen.b = [];
    for (const r of [await post('/api/action/scale', scale, ida), await post('/api/mode', { mode: 'admin' }, ida), await get('/api/list?gvr=core/v1/pods', ida), await get(`/api/watch?gvr=core/v1/pods&cluster=${ida}`)]) {
      expect(r.statusCode).toBe(409); expect(r.json().error).toBe('context_changed');
    }
    expect([...seen.a, ...seen.b]).toEqual([]);
    expect((await post('/api/action/scale', scale, idb)).statusCode).toBe(200);
    expect(await use('a')).toBe(ida); // the same target keeps its id, also across a KAC restart
  });
  it('a drain that is running finishes on the cluster it started on', async () => {
    const ida = await use('a', true); seen.a = []; seen.b = []; let evictions = 0;
    onA = async (_m, p) => { if (p.endsWith('/eviction') && ++evictions === 1) await post('/api/context', { context: 'b' }); };
    const r = await post('/api/drain', { name: 'worker-3', confirm: 'worker-3', opts: { ignoreDaemonSets: true, deleteEmptyDirData: true, force: true } }, ida); onA = () => {};
    expect(r.statusCode).toBe(200); expect(r.json().results.length).toBeGreaterThan(1);
    expect(seen.a.filter((x) => x.endsWith('/eviction'))).toHaveLength(r.json().results.length);
    expect(seen.b.filter((x) => !x.startsWith('GET'))).toEqual([]);
    expect((await get('/api/audit')).json().find((e: any) => e.action === 'drain').context).toBe('a');
  });
  it('a slow answer from A does not end up in the caches used for B', async () => {
    await post('/api/context', { context: 'a' });
    await fetch(`http://127.0.0.1:${a.port}/apis/events.k8s.io/v1/namespaces/kac-demo/events/only-on-a`, { method: 'PATCH', headers: { 'content-type': 'application/apply-patch+yaml' }, body: JSON.stringify({ metadata: { name: 'only-on-a', namespace: 'kac-demo' }, reason: 'OnlyOnA', type: 'Normal', note: 'x', regarding: { kind: 'Pod', name: 'p', namespace: 'kac-demo' } }) });
    onA = async (_m, p) => { if (p.endsWith('/events')) { onA = () => {}; await post('/api/context', { context: 'b' }); } };
    expect((await get('/api/events')).body).toContain('OnlyOnA');
    expect((await get('/api/events')).body).not.toContain('OnlyOnA');
  });
  it('a failed switch keeps the working connection', async () => {
    const ida = await use('a', true);
    const r = (await post('/api/context', { context: 'broken' })).json(); expect(r.ok).toBe(false); expect(r.error).toBeTruthy();
    const s = (await get('/api/session')).json();
    expect(s).toMatchObject({ connected: true, mode: 'admin', error: null, config: { id: ida, current: 'a' } });
  });
  it('the typed confirmation names the object and the cluster', async () => {
    const r = await post('/api/delete', { gvr: 'apps/v1/deployments', namespace: 'kac-demo', name: 'web' });
    expect(r.statusCode).toBe(428); expect(r.json()).toMatchObject({ target: 'Deployment kac-demo/web', context: 'a' });
  });
});
