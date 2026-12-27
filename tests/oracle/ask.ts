// The same questions to KAC: may the Pod go there, does the request arrive. Each answer is brought to the words of reference.ts.
import { endpoints as slices, misfit } from '../../packages/core/kube/control.ts';
import { connect } from '../../packages/core/kube/net.ts';
import { tracePath } from '../../packages/core/trace.ts';
import type { Layout, Wires } from './random.ts';
import type { Reach } from './reference.ts';

export const mayGo = (l: Layout): string[] => l.nodes.filter((n) => !misfit({ s: { nodes: l.nodes, pods: l.pods, namespaces: l.namespaces } } as any, l.pod, n)).map((n) => n.metadata.name);

const nodes = ['n0', 'n1'].map((name) => ({ metadata: { name, labels: {} }, spec: {}, status: { conditions: [{ type: 'Ready', status: 'True' }], addresses: [] } })), DNS = { metadata: { name: 'kube-dns', namespace: 'kube-system', uid: 'dns', labels: { 'k8s-app': 'kube-dns' } }, spec: { clusterIP: '10.2.0.10', selector: { 'k8s-app': 'kube-dns' }, ports: [{ name: 'dns', port: 53, protocol: 'UDP' }] } };
/** A practice cluster that holds just this: its own controller writes the EndpointSlices, which the tracing then reads. */
export function world(w: Wires): any {
  const proxies = nodes.map((n) => ({ metadata: { name: `kube-proxy-${n.metadata.name}`, namespace: 'kube-system', uid: `kp-${n.metadata.name}`, labels: { 'k8s-app': 'kube-proxy' } }, spec: { nodeName: n.metadata.name, hostNetwork: true, containers: [{ name: 'kube-proxy', image: 'registry.k8s.io/kube-proxy:v1.38.0' }] }, status: { phase: 'Running', conditions: [{ type: 'Ready', status: 'True' }] } }));
  const o = structuredClone({ v: 1, t: 100, seed: 1, n: 0, rv: 0, s: { nodes, namespaces: w.namespaces, pods: [...w.pods.map((p) => ({ ...p, spec: { ...p.spec, containers: p.spec.containers?.map((c: any) => ({ image: 'nginx:1.27', ...c })) } })), ...proxies], services: [w.service, DNS], networkpolicies: w.policies, endpointslices: [] }, events: [], rt: {}, vols: {}, hosts: Object.fromEntries(nodes.map((n) => [n.metadata.name, { kubelet: true, runtime: true, beat: 100 }])), files: {}, hits: {}, load: {}, vars: {}, did: [], releases: [], charts: {}, version: 'v1.38.0', ns: 'default', at: 'desk', cwd: '/', root: false }) as any;
  slices(o); return o;
}
const RESULT: Record<string, Reach['result'] | 'unknown'> = { 'no-dns': 'no name', 'dns-blocked': 'name blocked', 'no-endpoints': 'nobody there', ok: 'all', 'partly-denied': 'some', 'policy-denied': 'blocked', unknown: 'unknown' };
export function traced(w: Wires, o = world(w)): Omit<Reach, 'result'> & { result: Reach['result'] | 'unknown' } {
  const from = w.pods.find((p) => p.metadata.name === w.from)!, t = tracePath(o.s, { namespace: from.metadata.namespace, name: w.from }, { namespace: w.service.metadata.namespace, name: 'svc' }, { domain: 'cluster.local', proxyMode: null, proxyPresent: true, cni: null, nsLabels: Object.fromEntries(w.namespaces.map((n) => [n.metadata.name, n.metadata.labels])) });
  const result = RESULT[t.result], seen = ['all', 'some', 'blocked', 'unknown'].includes(result) ? t.endpoints.filter((e) => e.targetPort !== null && used(t.endpoints, e, w)) : [];
  return { result, to: seen.filter((e) => e.verdict?.allowed).map((e) => e.pod).sort(), not: seen.filter((e) => e.verdict && !e.verdict.allowed).map((e) => e.pod).sort() };
}
const used = (all: any[], e: any, w: Wires) => { const near = all.filter((x) => x.targetPort !== null && (w.service.spec.internalTrafficPolicy !== 'Local' || w.service.spec.clusterIP === 'None' || x.sameNode)); return near.includes(e) && (e.ready || (!near.some((x) => x.ready) && w.pods.some((p) => p.metadata.name === e.pod && p.metadata.deletionTimestamp && p.status.conditions[0]?.status === 'True'))); };
/** The practice cluster is asked once for each Pod behind the Service: a request that is held up by a policy times out, one that arrives is answered or refused by the Pod. */
export function sent(w: Wires, times: number, o = world(w)): { arrived: number; held: number } {
  const from = o.s.pods.find((p: any) => p.metadata.name === w.from); let held = 0; for (let i = 0; i < times; i++) { const e = connect(o, { pod: from }, w.service.spec.clusterIP, w.service.spec.ports[0].port, w.service.spec.ports[0].protocol); if ('err' in e && e.err === 'timeout') held++; } return { arrived: times - held, held };
}
