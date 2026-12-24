// A large cluster: what KAC asks of the API server and how long it calculates. Times are wide limits against a slip back to squared work, not a benchmark (scripts/perf.ts measures).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bigCluster } from '../fixtures/big-cluster.ts';
import { startFake } from '../fixtures/fake-kube.ts';
import { diagnose } from '../../packages/core/diagnose.ts';
import { buildNetwork } from '../../packages/core/network.ts';

const big = bigCluster(100, 5000); let app: any, fake: Awaited<ReturnType<typeof startFake>>, TOKEN = ''; const seen: string[] = [];
beforeAll(async () => {
  fake = await startFake(0, { cluster: big, intercept: (m, p) => { seen.push(`${m} ${p}`); } }); const dir = mkdtempSync(join(tmpdir(), 'kac-large-')), kc = join(dir, 'kc');
  writeFileSync(kc, `apiVersion: v1\nkind: Config\nclusters: [{name: s, cluster: {server: "http://127.0.0.1:${fake.port}", insecure-skip-tls-verify: true}}]\nusers: [{name: u, user: {token: t}}]\ncontexts: [{name: big, context: {cluster: s, user: u}}]\ncurrent-context: big\n`);
  process.env.KAC_DATA_DIR = dir; process.env.KAC_KUBECONFIG = kc; TOKEN = (await import('../../apps/server/lib/store.ts')).TOKEN; (await import('../../apps/server/lib/kube.ts')).loadConfig(); app = await (await import('../../apps/server/main.ts')).build();
});
afterAll(async () => { await app.close(); fake.close(); });
const get = async (url: string) => { const r = await app.inject({ url: '/api' + url, headers: { host: '127.0.0.1:8003', cookie: `kac_token=${TOKEN}` } }); expect(r.statusCode).toBe(200); return r; };

describe('100 nodes, 5,000 Pods', { timeout: 60_000 }, () => { // what is checked is counted, not timed; a busy machine may take long
  it('the fixture is what it says', () => expect([big.objects.nodes.length, big.objects.pods.length]).toEqual([100, 5000]));
  it('diagnosis and network are not squared in the number of Pods', () => {
    let t = performance.now(); const f = diagnose({ s: big.objects as any, events: [] }); expect(performance.now() - t).toBeLessThan(3000); expect(f.filter((x) => x.rule === 'missing-ref').length).toBeGreaterThan(400);
    t = performance.now(); expect(buildNetwork(big.objects as any).nodes.reduce((n, x) => n + x.podCount, 0)).toBe(4999); expect(performance.now() - t).toBeLessThan(2000); // one Pod waits for a node
  });
  it('a list leaves out what no page shows, an object keeps it', async () => {
    const pods = (await get('/list?gvr=core/v1/pods')).json().items; expect(pods).toHaveLength(5000); expect(pods.some((p: any) => p.metadata.managedFields)).toBe(false);
    const p = pods.find((x: any) => x.metadata.namespace === 'team-1'); expect((await get(`/object?gvr=core/v1/pods&namespace=team-1&name=${p.metadata.name}`)).json().object.metadata.managedFields.length).toBeGreaterThan(0);
  });
  it('the map asks for network and diagnosis at once: lists that both need are read once', async () => {
    seen.length = 0; await Promise.all([get('/network'), get('/diagnose')]); for (const l of ['pods', 'nodes', 'services', 'networkpolicies']) expect(seen.filter((x) => x.endsWith(`/${l}`)), l).toHaveLength(1);
  });
  it('relations never carry the content of a Secret or a ConfigMap', async () => {
    const all = (await get('/graph?namespace=team-1')).body + (await get('/diagnose?namespace=team-1')).body; expect(all).toContain('app-1-secret'.slice(0, 5)); expect(all).not.toContain(Buffer.from('sample-1').toString('base64').slice(0, 9));
  });
});
