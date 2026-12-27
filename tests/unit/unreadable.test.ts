// "Could not read" is not "does not exist": with any one list unreadable, KAC may say less, never something new.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sampleCluster } from '../fixtures/sample-cluster.ts';
import { startFake } from '../fixtures/fake-kube.ts';
import { diagnose } from '../../packages/core/diagnose.ts';
import { normalizeEvent } from '../../packages/core/events.ts';
import { buildGraph } from '../../packages/core/graph.ts';
import { tracePath } from '../../packages/core/trace.ts';
import { analyzeCluster } from '../../packages/core/cluster.ts';
import { buildNetwork } from '../../packages/core/network.ts';
import { rbacGraph } from '../../packages/core/rbac.ts';

const c = sampleCluster(); const s = c.objects as Record<string, any[]>; const D = 'kac-demo';
const without = (k: string) => { const x = { ...s }; delete x[k]; return x; };
const LISTS = Object.keys(s);

describe('one unreadable list', () => {
  const events = (s.events ?? []).map(normalizeEvent); const key = (f: any) => `${f.rule} ${f.resource.kind}/${f.resource.namespace ?? ''}/${f.resource.name}`;
  const all = diagnose({ s, events }).map(key);
  it('the sample still has its real defects', () => { expect(all).toHaveLength(13); expect(all).toContain(`config-error Pod/${D}/config-missing`); expect(all.filter((x) => x.startsWith('service-selector'))).toEqual([`service-selector Service/${D}/backend`]); });
  for (const k of LISTS) it(`${k}: no new finding, no new missing object`, () => {
    expect(diagnose({ s: without(k), events }).map(key).filter((x) => !all.includes(x))).toEqual([]);
    const missing = (g: any) => g.nodes.filter((n: any) => n.missing).map((n: any) => n.id); const full = missing(buildGraph(s)); expect(full).toContain(`ConfigMap/${D}/app-config`);
    expect(missing(buildGraph(without(k))).filter((x: string) => !full.includes(x))).toEqual([]);
  });
  it('events: says they could not be read, not that they expired', () => {
    const text = JSON.stringify(diagnose({ s, events: [], eventsUnread: true })); expect(text).not.toContain('--event-ttl'); expect(text).toContain('이벤트를 읽지 못했');
  });
  it('a namespace-scoped view does not call objects of other namespaces missing', () => {
    const route = { metadata: { name: 'r', namespace: D, uid: 'r' }, spec: { parentRefs: [{ name: 'gw', namespace: 'infra' }] } };
    const g = buildGraph({ ...s, gateways: [], httproutes: [route] }, D); expect(g.nodes.find((n) => n.id === 'Gateway/infra/gw')).toMatchObject({ health: 'unknown' }); expect(g.nodes.find((n) => n.id === 'Gateway/infra/gw')!.missing).toBeFalsy();
  });

  const nsLabels = Object.fromEntries(s.namespaces.map((n: any) => [n.metadata.name, n.metadata.labels ?? {}])); const ctx = { domain: 'cluster.local', proxyMode: 'nftables', proxyPresent: true, cni: 'Calico', nsLabels };
  for (const [from, to] of [['db-0', 'web'], ['locked', 'web'], ['db-0', 'backend']]) it(`trace ${from} → ${to}: the same verdict or "unknown"`, () => {
    const full = tracePath(s, { namespace: D, name: from }, { namespace: D, name: to }, ctx).result;
    for (const k of LISTS) { const t = tracePath(without(k), { namespace: D, name: from }, { namespace: D, name: to }, ctx); expect([full, 'unknown'], k).toContain(t.result); if (k === 'networkpolicies') expect(t.hops.filter((h) => h.id === 'policy' && h.ok !== null)).toEqual([]); }
    expect(tracePath(without('pods'), { namespace: D, name: from }, { namespace: D, name: to }, ctx).hops[0].detail).toContain('pods');
    expect(tracePath(s, { namespace: D, name: from }, { namespace: D, name: to }, { ...ctx, proxyPresent: null }).hops.map((h) => h.detail).join()).not.toContain('kube-proxy 없음');
  });

  it('readiness checks: the same status or "unknown"', () => {
    const input: any = { version: c.version, nodes: s.nodes, daemonsets: s.daemonsets, deployments: s.deployments, configmaps: s.configmaps, pods: s.pods, services: s.services, leases: s.leases, groups: [{ name: 'metrics.k8s.io', versions: ['v1'] }, { name: 'gateway.networking.k8s.io', versions: ['v1'] }], storageclasses: s.storageclasses, ingressclasses: s.ingressclasses, gatewayclasses: [{ metadata: { name: 'g' }, spec: {} }], servicecidrs: s.servicecidrs, readyz: '[+]ping ok', metricsOk: true };
    const st = (i: any) => Object.fromEntries(analyzeCluster(i).checks.map((x) => [x.id, x.status])); const full = st(input);
    const own: Record<string, string[]> = { nodes: ['nodes', 'pressure', 'skew'], daemonsets: ['cni', 'netpol', 'kube-proxy'], deployments: ['dns'], pods: ['cp'], metricsOk: ['metrics'], gatewayclasses: ['gateway'], storageclasses: ['storage'], ingressclasses: ['ingress'], readyz: ['api'] };
    for (const k of Object.keys(input).filter((x) => !['version', 'groups'].includes(x))) { const now = st({ ...input, [k]: null });
      for (const id of Object.keys(full)) expect([full[id], 'unknown'], `${k} → ${id}`).toContain(now[id]);
      for (const id of own[k] ?? []) expect(now[id], `${k} → ${id}`).toBe('unknown'); }
    expect(analyzeCluster({ ...input, daemonsets: null }).kubeProxy).toMatchObject({ present: null });
  });
  it('network: endpoints are unknown, not zero', () => {
    const n = buildNetwork(without('endpointslices')); expect(n.services[0].readyCount).toMatchObject({ value: null, source: 'unknown' });
    expect(buildNetwork(without('networkpolicies')).pods[0].policies.source).toBe('unknown');
  });
  it('RBAC: an unread role list is not a missing role; a namesake in another namespace is not the role', () => {
    const rb = { metadata: { name: 'rb', namespace: D }, subjects: [], roleRef: { kind: 'Role', name: 'deleted-role' } }; const base = { clusterroles: [], clusterrolebindings: [], rolebindings: [rb] };
    expect(rbacGraph({ ...base, roles: null }, D).roles[0]).toMatchObject({ missing: false, unread: true });
    expect(rbacGraph({ ...base, roles: [] }, D).roles[0].missing).toBe(true);
    expect(rbacGraph({ ...base, roles: [{ metadata: { name: 'deleted-role', namespace: 'other' } }] }, null).roles[0].missing).toBe(true);
  });
});

describe('server: what could not be read is reported', () => {
  let app: any, fake: any, TOKEN = ''; let deny: (m: string, p: string) => any = () => {};
  beforeAll(async () => {
    fake = await startFake(0, { intercept: (m, p) => deny(m, p) }); const dir = mkdtempSync(join(tmpdir(), 'kac-unread-')); const kc = join(dir, 'kc');
    writeFileSync(kc, `apiVersion: v1\nkind: Config\ncurrent-context: a\nusers: [{ name: u, user: { token: t } }]\nclusters: [{ name: a, cluster: { server: "http://127.0.0.1:${fake.port}", insecure-skip-tls-verify: true } }]\ncontexts: [{ name: a, context: { cluster: a, user: u } }]\n`);
    process.env.KAC_DATA_DIR = dir; process.env.KAC_KUBECONFIG = kc; TOKEN = (await import('../../apps/server/lib/store.ts')).TOKEN;
    (await import('../../apps/server/lib/kube.ts')).loadConfig(); app = await (await import('../../apps/server/main.ts')).build();
  });
  afterAll(async () => { await app.close(); fake.close(); });
  const get = (url: string) => app.inject({ method: 'GET', url: '/api' + url, headers: { host: '127.0.0.1:8003', cookie: `kac_token=${TOKEN}` } });
  const refuse = async (re: RegExp, url: string, code = 403) => { deny = (_m, p) => (re.test(p) ? code : undefined); const r = await get(url); deny = () => {}; return r; };

  it('events', async () => {
    expect((await refuse(/\/events$/, '/diagnose')).json().unavailable.events).toBe('forbidden');
    expect((await refuse(/\/events$/, `/object?gvr=core/v1/pods&namespace=${D}&name=mem-hog`)).json().eventsUnread).toBe('forbidden');
    expect((await refuse(/\/events$/, '/events')).statusCode).toBe(403);
  });
  it('every list refused is an error, not an empty healthy cluster', async () => {
    for (const url of ['/diagnose', '/network', '/graph']) expect((await refuse(/^\/(api\/v1|apis\/[^/]+\/[^/]+)\/.+/, url)).json(), url).toMatchObject({ error: 'forbidden' });
  });
  it('readiness, trace and RBAC do not turn a refusal into a fault', async () => {
    const st = (r: any) => Object.fromEntries(r.json().checks.map((x: any) => [x.id, x.status]));
    expect(st(await refuse(/\/nodes$/, '/overview'))).toMatchObject({ nodes: 'unknown', pressure: 'unknown' }); expect(st(await refuse(/\/(deployments|daemonsets)$/, '/overview'))).toMatchObject({ dns: 'unknown', cni: 'unknown' });
    expect((await refuse(/\/endpointslices$/, `/trace?src=${D}/db-0&svc=${D}/web`)).json().result).toBe('unknown');
    const g = (await refuse(/\/clusterroles$/, `/rbac/graph?namespace=${D}`)).json(); expect(g.unavailable).toContain('clusterroles'); expect(g.roles.filter((r: any) => r.kind === 'ClusterRole' && r.missing)).toEqual([]);
  });
  it('trace of a limited account: the same verdict or "unknown"', async () => {
    const egress = (to: any) => fetch(`http://127.0.0.1:${fake.port}/apis/networking.k8s.io/v1/namespaces/${D}/networkpolicies/zz`, { method: 'PATCH', headers: { 'content-type': 'application/apply-patch+yaml' }, body: JSON.stringify({ apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy', metadata: { name: 'zz', namespace: D }, spec: { podSelector: { matchLabels: { app: 'web' } }, policyTypes: ['Egress'], egress: [{ to }] } }) });
    const pods = (await get(`/list?gvr=core/v1/pods&namespace=${D}`)).json().items; const src = pods.find((p: any) => p.metadata.labels?.app === 'web').metadata.name; const url = `/trace?src=${D}/${src}&svc=${D}/web`;
    await egress([{ podSelector: {} }]); expect((await get(url)).json().result).toBe('dns-blocked');
    // only its own namespace is readable: CoreDNS cannot be seen, so an isolated Pod's name lookup is unknown
    expect((await refuse(/^\/(api\/v1|apis\/[^/]+\/[^/]+)\/(?!namespaces\/kac-demo)/, url)).json().result).toBe('unknown');
    // the namespace list is refused but single namespaces are readable: labels of kube-system decide
    await fetch(`http://127.0.0.1:${fake.port}/api/v1/namespaces/kube-system`, { method: 'PATCH', headers: { 'content-type': 'application/apply-patch+yaml' }, body: JSON.stringify({ apiVersion: 'v1', kind: 'Namespace', metadata: { name: 'kube-system', labels: { role: 'system' } } }) });
    await egress([{ podSelector: {} }, { namespaceSelector: { matchLabels: { role: 'system' } } }]); expect((await get(url)).json().result).toBe('ok');
    expect((await refuse(/^\/api\/v1\/namespaces$/, url)).json().result).toBe('ok'); expect((await refuse(/^\/api\/v1\/namespaces(\/kube-system)?$/, url)).json().result).toBe('unknown');
    await fetch(`http://127.0.0.1:${fake.port}/apis/networking.k8s.io/v1/namespaces/${D}/networkpolicies/zz`, { method: 'DELETE' });
  });
  it('policy matrix and simulation of a limited account: the full account\'s answer, or a refusal', async () => {
    const own = /^\/(api\/v1|apis\/[^/]+\/[^/]+)\/(?!namespaces\/kac-demo)/; const noLabels = /^\/(api\/v1|apis\/[^/]+\/[^/]+)\/(?!namespaces\/kac-demo\/)/;
    const sim = async (re: RegExp | null, src: string, dst: string) => { deny = (_m, p) => (re?.test(p) ? 403 : undefined); const r = await app.inject({ method: 'POST', url: '/api/netpol/simulate', headers: { host: '127.0.0.1:8003', cookie: `kac_token=${TOKEN}`, 'x-kac-request': '1' }, payload: { src: { namespace: D, name: src }, dst: { namespace: D, name: dst }, port: 80 } }); deny = () => {}; return r; };
    const full = (await get(`/netpol/matrix?namespace=${D}`)).json(); expect(full.cells.flat()).toContain(false);
    expect((await refuse(own, `/netpol/matrix?namespace=${D}`)).json().cells).toEqual(full.cells);
    const all = (await sim(null, 'locked', 'db-0')).json().verdict; expect(all.allowed).toBe(false); expect((await sim(own, 'locked', 'db-0')).json().verdict).toEqual(all);
    const needsLabels = JSON.stringify((await get(`/list?gvr=networking.k8s.io/v1/networkpolicies&namespace=${D}`)).json()).includes('namespaceSelector');
    const r = await sim(noLabels, 'locked', 'db-0'); if (needsLabels) expect(r.statusCode).toBe(403); else expect(r.json().verdict).toEqual(all);
  });
  it('refused metrics are a refusal, not "metrics-server is missing"', async () => {
    const { groups } = await (await import('../../apps/server/lib/discovery.ts')).discover(); groups.push({ name: 'metrics.k8s.io', preferred: 'v1beta1', versions: ['v1beta1'] }); // the fake has no such group
    const r = await refuse(/^\/apis\/metrics\.k8s\.io\/[^/]+\/./, '/metrics'); groups.pop(); expect(r.statusCode, r.body).toBe(403);
  });
  it('an API group that failed once is asked again within seconds', async () => {
    deny = (_m, p) => (p === '/apis/apps/v1' ? 503 : undefined); await get('/discovery?force=1'); expect((await get('/diagnose')).json().unavailable.deployments).not.toBe('not_served'); expect((await get(`/list?gvr=apps/v1/deployments`)).json().error).toBe('discovery_failed'); deny = () => {};
    const now = Date.now(); const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 10_000); try { expect((await get('/diagnose')).json().unavailable.deployments).toBeUndefined(); } finally { clock.mockRestore(); }
  });
});
