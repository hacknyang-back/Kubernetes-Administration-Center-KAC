// The same questions to KAC: may the Pod go there, does the request arrive. Each answer is brought to the words of reference.ts.
import { misfit } from '../../packages/core/kube/control.ts';
import { connect } from '../../packages/core/kube/net.ts';
import { tracePath } from '../../packages/core/trace.ts';
import type { Layout, Wires } from './random.ts';
import { behind } from './reference.ts';

export const mayGo = (l: Layout) => l.nodes.filter((n) => !misfit({ s: { nodes: l.nodes, pods: l.pods, namespaces: l.namespaces } } as any, l.pod, n)).map((n) => n.metadata.name);
/** The EndpointSlice as the controller writes it: Pods that match, ready or not. */
export function slices(w: Wires) { const sp = w.service.spec.ports[0], n = { pods: w.pods, namespaces: w.namespaces, policies: [] }, ready = behind(n, w.service, sp); return ready.length ? [...new Set(ready.map((e) => e.port))].map((port, i) => ({ metadata: { name: `svc-${i}`, namespace: w.service.metadata.namespace, labels: { 'kubernetes.io/service-name': 'svc' } }, addressType: 'IPv4', ports: [{ port, protocol: sp.protocol }], endpoints: ready.filter((e) => e.port === port).map((e) => ({ addresses: [e.pod.status.podIP], conditions: { ready: true }, nodeName: e.pod.spec.nodeName, targetRef: { kind: 'Pod', name: e.pod.metadata.name } })) })) : []; }
const labelsBy = (w: Wires) => Object.fromEntries(w.namespaces.map((n) => [n.metadata.name, n.metadata.labels]));
export function traced(w: Wires) {
  const from = w.pods.find((p) => p.metadata.name === w.from)!, t = tracePath({ pods: w.pods, services: [w.service], endpointslices: slices(w), networkpolicies: w.policies, nodes: [] }, { namespace: from.metadata.namespace, name: w.from }, { namespace: w.service.metadata.namespace, name: 'svc' }, { domain: 'cluster.local', proxyMode: null, proxyPresent: true, cni: null, nsLabels: labelsBy(w) });
  return { result: t.result, to: t.endpoints.filter((e) => e.verdict?.allowed).map((e) => e.pod).sort(), not: t.endpoints.filter((e) => e.verdict && !e.verdict.allowed).map((e) => e.pod).sort() };
}
