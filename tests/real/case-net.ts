// Services, names and policies: who reaches whom. Every answer is a real request made from inside a Pod.
import { add, alive, apply, ask, box, dep, isReady, pod, quiet, ready, steady, svc, web } from './make.ts';
import type { Ground } from './ground.ts';

const client = pod('client'), ends = (g: Ground, name: string) => g.list('endpointslices').filter((e) => e.metadata.labels?.['kubernetes.io/service-name'] === name).flatMap((e) => (e.endpoints ?? []).map((p: any) => ({ pod: p.targetRef?.name ?? null, ready: p.conditions?.ready ?? null, serving: p.conditions?.serving ?? null, terminating: p.conditions?.terminating ?? null, ports: (e.ports ?? []).map((x: any) => `${x.name || '-'}:${x.port}/${x.protocol}`).sort().join() }))).sort((a, b) => `${a.pod}`.localeCompare(`${b.pod}`) || a.ports.localeCompare(b.ports));
/** A web Pod called web, a Service in front of it, and a client. What does the client get? */
const front = (id: string, s: any, more: { spec?: any; labels?: any; url?: string; urls?: string[]; also?: any[]; pods?: number } = {}) => add('svc', id, (g) => { quiet(g, client, pod('web', { containers: web(), ...more.spec }, more.labels ?? { app: 'web' }), ...(more.also ?? [])); apply(g, s); ready(g, more.pods ?? 2 + (more.also ?? []).filter((o) => o.kind === 'Pod').length); const e = g.still(() => ends(g, s.metadata.name)); return { ends: e, get: Object.fromEntries((more.urls ?? [more.url ?? 'http://web/']).map((u) => [u, steady(g, () => ask(g, 'client', u))])) }; });

front('plain', svc('web', [{ port: 80, targetPort: 8080 }]), { urls: ['http://web/', 'http://web:80/healthz', 'http://web:8080/', 'http://web/nothing', 'http://webb/'] });
front('named-target', svc('web', [{ port: 80, targetPort: 'http' }]));
front('named-target-missing', svc('web', [{ port: 80, targetPort: 'nothing' }]));
front('named-target-wrong-protocol', svc('web', [{ port: 80, targetPort: 'http', protocol: 'UDP' }]));
front('named-target-of-a-sidecar', svc('web', [{ port: 80, targetPort: 'side' }]), { spec: { initContainers: [{ name: 's', image: 'registry.kac.local/shop-web:1.0', restartPolicy: 'Always', ports: [{ name: 'side', containerPort: 8080 }] }], containers: box() } });
front('target-defaults-to-port', svc('web', [{ port: 8080 }]), { url: 'http://web:8080/' });
front('target-wrong', svc('web', [{ port: 80, targetPort: 8081 }]));
front('selector-wrong', svc('web', [{ port: 80, targetPort: 8080 }], { selector: { app: 'other' } }));
front('selector-two-labels', svc('web', [{ port: 80, targetPort: 8080 }], { selector: { app: 'web', tier: 'front' } }));
front('two-ports', svc('web', [{ name: 'a', port: 80, targetPort: 8080 }, { name: 'b', port: 81, targetPort: 8081 }]), { urls: ['http://web/', 'http://web:81/'] });
front('headless', svc('web', [{ port: 80, targetPort: 8080 }], { clusterIP: 'None' }), { urls: ['http://web/', 'http://web:8080/'] });
front('headless-no-ports', { apiVersion: 'v1', kind: 'Service', metadata: { name: 'web' }, spec: { clusterIP: 'None', selector: { app: 'web' } } }, { url: 'http://web:8080/' });
front('not-ready', svc('web', [{ port: 80, targetPort: 8080 }]), { pods: 1, spec: { containers: web({ readinessProbe: { httpGet: { path: '/nothing', port: 8080 }, periodSeconds: 2 } }) } });
front('not-ready-published', svc('web', [{ port: 80, targetPort: 8080 }], { publishNotReadyAddresses: true }), { pods: 1, spec: { containers: web({ readinessProbe: { httpGet: { path: '/nothing', port: 8080 }, periodSeconds: 2 } }) } });
front('not-ready-headless', svc('web', [{ port: 80 }], { clusterIP: 'None' }), { pods: 1, url: 'http://web:8080/', spec: { containers: web({ readinessProbe: { httpGet: { path: '/nothing', port: 8080 }, periodSeconds: 2 } }) } });
front('names', svc('web', [{ port: 80, targetPort: 8080 }]), { urls: ['http://web.svc-names/', 'http://web.svc-names.svc/', 'http://web.svc-names.svc.cluster.local/', 'http://web.svc-names.cluster.local/', 'http://web.default/', 'http://web.svc/'] });
front('external-name', { apiVersion: 'v1', kind: 'Service', metadata: { name: 'out' }, spec: { type: 'ExternalName', externalName: 'web.svc-external-name.svc.cluster.local' } }, { also: [svc('web', [{ port: 80, targetPort: 8080 }])], url: 'http://out/' });
front('host-network', svc('web', [{ port: 80, targetPort: 8080 }]), { spec: { hostNetwork: true, nodeName: 'worker-1' } });
add('svc', 'local-only', (g) => { quiet(g, pod('web', { nodeName: 'worker-1', containers: web() }), pod('far', { nodeName: 'worker-2' }), pod('near', { nodeName: 'worker-1' }), svc('web', [{ port: 80, targetPort: 8080 }], { internalTrafficPolicy: 'Local' })); ready(g, 3); return { near: steady(g, () => ask(g, 'near', 'http://web/')), far: steady(g, () => ask(g, 'far', 'http://web/')) }; });
add('svc', 'no-selector', (g) => { quiet(g, client, pod('web', { containers: web() })); ready(g, 2); const ip = g.get('pods', 'web').status.podIP; apply(g, { apiVersion: 'v1', kind: 'Service', metadata: { name: 'web' }, spec: { ports: [{ port: 80, targetPort: 8080 }] } }); const before = { ends: g.still(() => ends(g, 'web')), get: steady(g, () => ask(g, 'client', 'http://web/')) }; quiet(g, { apiVersion: 'discovery.k8s.io/v1', kind: 'EndpointSlice', metadata: { name: 'web-1', labels: { 'kubernetes.io/service-name': 'web' } }, addressType: 'IPv4', ports: [{ name: '', port: 8080, protocol: 'TCP' }], endpoints: [{ addresses: [ip], conditions: { ready: true } }] }); return { before, after: steady(g, () => ask(g, 'client', 'http://web/')) }; });
add('svc', 'different-named-ports', (g) => { quiet(g, client, pod('one', { containers: web() }, { app: 'web' }), pod('two', { containers: [{ name: 'n', image: 'nginx:1.27', ports: [{ name: 'http', containerPort: 80 }] }] }, { app: 'web' }), svc('web', [{ port: 80, targetPort: 'http' }])); ready(g, 3); return g.still(() => ends(g, 'web')); });
add('svc', 'finished-pods-leave', (g) => { quiet(g, pod('web', { restartPolicy: 'Never', containers: [{ name: 'c', image: 'busybox:1.37', command: ['sleep', '6'] }] }), svc('web', [{ port: 80 }])); g.until(() => g.get('pods', 'web')?.status?.phase === 'Succeeded', 40); return g.still(() => ends(g, 'web')); });
add('svc', 'terminating', (g) => { quiet(g, client, pod('web', { terminationGracePeriodSeconds: 40, containers: web({ lifecycle: { preStop: { exec: { command: ['sleep', '35'] } } } }) }), svc('web', [{ port: 80, targetPort: 8080 }])); ready(g, 2); g.k('kubectl delete pod web --wait=false'); g.pass(8); const r = { ends: ends(g, 'web'), get: steady(g, () => ask(g, 'client', 'http://web/')) }; return r; });
add('svc', 'both-kinds-of-pods', (g) => { quiet(g, client, dep('web', 2, { containers: web() }), svc('web', [{ port: 80, targetPort: 8080 }])); ready(g, 3); const p = alive(g, 'web')[0].metadata.name; g.q(`kubectl label pod ${p} app=out --overwrite`); ready(g, 4); return { ends: g.still(() => ends(g, 'web').length), pods: alive(g).length, owner: !!g.get('pods', p)?.metadata.ownerReferences?.length }; });
add('svc', 'node-port', (g) => { quiet(g, client, pod('web', { nodeName: 'worker-1', containers: web() }), svc('web', [{ port: 80, targetPort: 8080, nodePort: 31080 }], { type: 'NodePort' })); ready(g, 2); const ip = (n: string) => g.get('nodes', n).status.addresses.find((a: any) => a.type === 'InternalIP').address; return Object.fromEntries(['worker-1', 'worker-2', 'cp-1'].map((n) => [n, steady(g, () => ask(g, 'client', `http://${ip(n)}:31080/`))])); }, { alone: true });
add('svc', 'node-port-taken', (g) => { apply(g, svc('a', [{ port: 80, nodePort: 31081 }], { type: 'NodePort' })); apply(g, svc('b', [{ port: 80, nodePort: 31081 }], { type: 'NodePort' })); apply(g, svc('c', [{ port: 80, nodePort: 8080 }], { type: 'NodePort' })); }, { alone: true });
add('svc', 'load-balancer-without-one', (g) => { apply(g, svc('web', [{ port: 80 }], { type: 'LoadBalancer' })); return g.still(() => ({ lb: g.get('services', 'web')?.status?.loadBalancer ?? null, nodePort: !!g.get('services', 'web')?.spec.ports[0].nodePort })); });
add('svc', 'refused-by-the-server', (g) => {
  apply(g, svc('a', [])); apply(g, svc('b', [{ port: 0 }])); apply(g, svc('c', [{ port: 80 }, { port: 81 }])); apply(g, svc('d', [{ name: 'x', port: 80 }, { name: 'x', port: 81 }])); apply(g, svc('9e', [{ port: 80 }])); apply(g, svc('F', [{ port: 80 }])); apply(g, svc('g', [{ port: 80 }], { clusterIP: '1.2.3.4' })); apply(g, svc('h', [{ port: 80 }], { type: 'Clusterip' })); apply(g, svc('i', [{ port: 80, targetPort: 'a_b' }]));
});
add('svc', 'cluster-ip-stays', (g) => { apply(g, svc('web', [{ port: 80 }])); g.k(`kubectl patch svc web -p '{"spec":{"clusterIP":"10.96.77.77"}}'`); });
add('svc', 'environment', (g) => { quiet(g, svc('web', [{ port: 80 }])); quiet(g, client); ready(g, 1); return g.q('kubectl exec client -- env').text.split('\n').filter((l) => /^WEB_/.test(l)).map((l) => l.split('=')[0]).sort(); });
add('svc', 'stateful-names', (g) => { quiet(g, client, svc('db', [{ port: 8080 }], { clusterIP: 'None' }), { apiVersion: 'apps/v1', kind: 'StatefulSet', metadata: { name: 'db' }, spec: { serviceName: 'db', replicas: 2, selector: { matchLabels: { app: 'db' } }, template: { metadata: { labels: { app: 'db' } }, spec: { terminationGracePeriodSeconds: 0, containers: web() } } } }); ready(g, 3); return Object.fromEntries(['http://db-0.db:8080/', 'http://db-1.db:8080/', 'http://db-2.db:8080/', 'http://db-0:8080/'].map((u) => [u, steady(g, () => ask(g, 'client', u))])); });
add('svc', 'itself-through-the-full-name', (g) => { quiet(g, pod('web', { containers: web() }), svc('web', [{ port: 80, targetPort: 8080 }])); ready(g, 1); g.pass(10); return steady(g, () => ask(g, 'web', `http://web.${g.ns}/`)); });
// the name of the Pod is in its own /etc/hosts, so the Service of the same name is never asked
add('svc', 'itself-through-its-service', (g) => { quiet(g, pod('web', { containers: web() }), svc('web', [{ port: 80, targetPort: 8080 }])); ready(g, 1); g.pass(10); return steady(g, () => ask(g, 'web', 'http://web/')); });

// ── policies. a and b live here, c in a second namespace; each of them serves on 8080 and asks.
const policy = (name: string, spec: any) => ({ apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy', metadata: { name }, spec }), A = { matchLabels: { app: 'a' } }, B = { matchLabels: { app: 'b' } };
const DNS = { to: [{ namespaceSelector: { matchLabels: { 'kubernetes.io/metadata.name': 'kube-system' } }, podSelector: { matchLabels: { 'k8s-app': 'kube-dns' } } }], ports: [{ protocol: 'UDP', port: 53 }, { protocol: 'TCP', port: 53 }] };
const net = (id: string, make: (g: Ground, ip: (n: string) => string) => any[]) => add('netpol', id, (g) => {
  const far = `${g.ns}-far`, there = (o: any) => ({ ...o, metadata: { ...o.metadata, namespace: far } });
  g.q(`kubectl create namespace ${far}`); g.q(`kubectl label namespace ${far} team=far`); quiet(g, pod('a', { nodeName: 'worker-1', containers: web() }), pod('b', { nodeName: 'worker-2', containers: web() }), svc('a', [{ port: 80, targetPort: 8080 }]), svc('b', [{ port: 80, targetPort: 8080 }]), there(pod('c', { nodeName: 'worker-1', containers: web() }))); ready(g, 2); g.until(() => isReady(g.get('pods', 'c', far)));
  const ip = (n: string) => (g.get('pods', n) ?? g.get('pods', n, far)).status.podIP, inC = (u: string) => { const q = g.q; return steady(g, () => ask({ ...g, q: (l) => q(l.replace('kubectl exec c', `kubectl exec -n ${far} c`)) }, 'c', u)); };
  for (const o of make(g, ip)) quiet(g, o); g.pass(5);
  const r = { 'b→a': steady(g, () => ask(g, 'b', `http://${ip('a')}:8080/`)), 'c→a': inC(`http://${ip('a')}:8080/`), 'a→b': steady(g, () => ask(g, 'a', `http://${ip('b')}:8080/`)), 'a→a': steady(g, () => ask(g, 'a', `http://${ip('a')}:8080/`)), 'a→service b': steady(g, () => ask(g, 'a', 'http://b/')), 'b→service a': steady(g, () => ask(g, 'b', 'http://a/')) };
  g.q(`kubectl delete namespace ${far} --wait=false`); return r;
});
net('none', () => []);
net('deny-in', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'] })]);
net('deny-in-everybody', () => [policy('p', { podSelector: {}, policyTypes: ['Ingress'] })]);
net('types-default', () => [policy('p', { podSelector: A })]);
net('types-default-with-egress', () => [policy('p', { podSelector: A, egress: [] })]);
net('types-default-with-egress-rule', () => [policy('p', { podSelector: A, egress: [{ to: [{ podSelector: B }] }] })]);
net('allow-everything-in', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{}] })]);
net('allow-pod', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ from: [{ podSelector: B }] }] })]);
net('allow-namespace', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ from: [{ namespaceSelector: { matchLabels: { team: 'far' } } }] }] })]);
net('allow-all-pods-means-here', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ from: [{ podSelector: {} }] }] })]);
net('allow-namespace-and-pod', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ from: [{ namespaceSelector: { matchLabels: { team: 'far' } }, podSelector: B }] }] })]);
net('allow-namespace-or-pod', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ from: [{ namespaceSelector: { matchLabels: { team: 'far' } } }, { podSelector: B }] }] })]);
net('allow-port', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ ports: [{ port: 8080 }] }] })]);
net('allow-service-port-is-wrong', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ ports: [{ port: 80 }] }] })]);
net('allow-udp-is-not-tcp', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ ports: [{ port: 8080, protocol: 'UDP' }] }] })]);
net('allow-named-port', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ ports: [{ port: 'http' }] }] })]);
net('allow-named-port-missing', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ ports: [{ port: 'other' }] }] })]);
net('allow-port-range', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ ports: [{ port: 8000, endPort: 8100 }] }] })]);
net('allow-from-and-port-apart', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ from: [{ podSelector: B }] }, { ports: [{ port: 8080 }] }] })]);
net('allow-address', (_g, ip) => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ from: [{ ipBlock: { cidr: `${ip('b')}/32` } }] }] })]);
net('allow-address-except', (_g, ip) => [policy('p', { podSelector: A, policyTypes: ['Ingress'], ingress: [{ from: [{ ipBlock: { cidr: '10.244.0.0/16', except: [`${ip('b')}/32`] } }] }] })]);
net('two-policies-add-up', () => [policy('p', { podSelector: A, policyTypes: ['Ingress'] }), policy('q', { podSelector: {}, policyTypes: ['Ingress'], ingress: [{ from: [{ podSelector: B }] }] })]);
net('deny-out', () => [policy('p', { podSelector: A, policyTypes: ['Egress'] })]);
net('out-to-pod-without-dns', () => [policy('p', { podSelector: A, policyTypes: ['Egress'], egress: [{ to: [{ podSelector: B }] }] })]);
net('out-to-pod-and-dns', () => [policy('p', { podSelector: A, policyTypes: ['Egress'], egress: [{ to: [{ podSelector: B }], ports: [{ port: 8080 }] }, DNS] })]);
net('out-to-pod-service-port', () => [policy('p', { podSelector: A, policyTypes: ['Egress'], egress: [{ to: [{ podSelector: B }], ports: [{ port: 80 }] }, DNS] })]);
net('out-dns-only-udp', () => [policy('p', { podSelector: A, policyTypes: ['Egress'], egress: [{ to: [{ podSelector: B }] }, { ports: [{ port: 53, protocol: 'UDP' }] }] })]);
net('out-allowed-in-denied', () => [policy('p', { podSelector: A, policyTypes: ['Egress'], egress: [{}] }), policy('q', { podSelector: B, policyTypes: ['Ingress'] })]);
net('expressions', () => [policy('p', { podSelector: { matchExpressions: [{ key: 'app', operator: 'NotIn', values: ['b'] }] }, policyTypes: ['Ingress'], ingress: [{ from: [{ podSelector: { matchExpressions: [{ key: 'app', operator: 'Exists' }] } }] }] })]);
add('netpol', 'refused-by-the-server', (g) => { const p = (from: any, ports?: any) => apply(g, policy('p', { podSelector: {}, ingress: [{ ...(from ? { from: [from] } : {}), ...(ports ? { ports } : {}) }] })); p({}); p({ ipBlock: { cidr: '10.0.0.0/8', except: ['11.0.0.0/16'] } }); p({ ipBlock: { cidr: '10.0.0.300/8' } }); p({ ipBlock: { cidr: '10.0.0.0/8' }, podSelector: {} }); p(null, [{ port: 'http', endPort: 90 }]); p(null, [{ port: 90, endPort: 80 }]); apply(g, policy('p', { policyTypes: ['Ingress'] })); apply(g, policy('p2', { podSelector: {}, policyTypes: ['In'] })); });
// what a reader of v0.8.0 asked: nslookup does not look into /etc/hosts, a port name is not a number
add('svc', 'own-name-in-dns', (g) => { quiet(g, pod('web', { containers: box() }), pod('lone', { containers: box() }), svc('web', [{ port: 80 }])); ready(g, 2); g.pass(8); g.k('kubectl exec web -- nslookup web.svc-own-name-in-dns.svc.cluster.local'); g.k('kubectl exec lone -- nslookup lone.svc-own-name-in-dns.svc.cluster.local'); });
add('svc', 'port-name-of-digits', (g) => { apply(g, svc('a', [{ port: 80, targetPort: '8080' }])); apply(g, svc('b', [{ port: 80, targetPort: 'p8080' }])); });
