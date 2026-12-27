// The cluster as `kubeadm` would leave it: one control plane, workers, CoreDNS, kube-proxy, Calico, a storage driver. Lessons and incidents put their own objects on top.
import YAML from 'yaml';
import { modern, ApiErr, at, change, cond, create, CP, get, HOME, kindOf, list, setCond, VERSION, type World } from './world.ts';
import { controllers } from './control.ts';
import { kubelets } from './node.ts';

export type Scene = {
  seed?: number; workers?: number; /** objects, as YAML documents */ setup?: string; /** home folder of the student; names are relative to it */ files?: Record<string, string>; ns?: string;
  metrics?: boolean; ingress?: boolean; snapshots?: boolean; gateway?: boolean; load?: Record<string, number>; /** seconds that pass before the student sees the cluster */ settle?: number; charts?: Record<string, any>;
  /** last hand on the world, e.g. to stop a kubelet; time then goes on for `after` seconds */ then?: (w: World) => void; after?: number;
};
const P = '/etc/kubernetes', PKI = `${P}/pki`;
const flags = (o: Record<string, string>) => Object.entries(o).map(([k, v]) => `    - --${k}=${v}\n`).join('');
const manifest = (name: string, image: string, args: Record<string, string>, port: number, mounts: [string, string, string][], cpu: string) => `apiVersion: v1
kind: Pod
metadata:
  name: ${name}
  namespace: kube-system
  labels:
    component: ${name}
    tier: control-plane
spec:
  hostNetwork: true
  containers:
  - name: ${name}
    image: ${image}
    command:
    - ${name}
${flags(args)}    livenessProbe:
      httpGet: { host: 127.0.0.1, path: /livez, port: ${port}, scheme: HTTPS }
      initialDelaySeconds: 10
      failureThreshold: 8
    resources:
      requests: { cpu: ${cpu} }
    volumeMounts:
${mounts.map(([n, p]) => `    - { name: ${n}, mountPath: ${p}, readOnly: ${n !== 'etcd-data'} }`).join('\n')}
  volumes:
${mounts.map(([n, p, t]) => `  - { name: ${n}, hostPath: { path: ${p}, type: ${t} } }`).join('\n')}
`;
export const MANIFESTS: Record<string, string> = {
  'etcd.yaml': manifest('etcd', 'registry.k8s.io/etcd:3.6.6-0', { 'advertise-client-urls': 'https://192.168.56.10:2379', 'cert-file': `${PKI}/etcd/server.crt`, 'data-dir': '/var/lib/etcd', 'key-file': `${PKI}/etcd/server.key`, 'listen-client-urls': 'https://127.0.0.1:2379,https://192.168.56.10:2379', 'trusted-ca-file': `${PKI}/etcd/ca.crt` }, 2379, [['etcd-certs', `${PKI}/etcd`, 'DirectoryOrCreate'], ['etcd-data', '/var/lib/etcd', 'DirectoryOrCreate']], '100m'),
  'kube-apiserver.yaml': manifest('kube-apiserver', `registry.k8s.io/kube-apiserver:${VERSION}`, { 'advertise-address': '192.168.56.10', 'authorization-mode': 'Node,RBAC', 'client-ca-file': `${PKI}/ca.crt`, 'enable-admission-plugins': 'NodeRestriction', 'etcd-cafile': `${PKI}/etcd/ca.crt`, 'etcd-servers': 'https://127.0.0.1:2379', 'secure-port': '6443', 'service-cluster-ip-range': '10.96.0.0/16', 'tls-cert-file': `${PKI}/apiserver.crt` }, 6443, [['k8s-certs', PKI, 'DirectoryOrCreate']], '250m'),
  'kube-controller-manager.yaml': manifest('kube-controller-manager', `registry.k8s.io/kube-controller-manager:${VERSION}`, { 'cluster-cidr': '10.244.0.0/16', kubeconfig: `${P}/controller-manager.conf`, 'leader-elect': 'true', 'root-ca-file': `${PKI}/ca.crt`, 'use-service-account-credentials': 'true' }, 10257, [['k8s-certs', PKI, 'DirectoryOrCreate'], ['kubeconfig', `${P}/controller-manager.conf`, 'FileOrCreate']], '200m'),
  'kube-scheduler.yaml': manifest('kube-scheduler', `registry.k8s.io/kube-scheduler:${VERSION}`, { kubeconfig: `${P}/scheduler.conf`, 'leader-elect': 'true' }, 10259, [['kubeconfig', `${P}/scheduler.conf`, 'FileOrCreate']], '100m'),
};
const KUBELET = `apiVersion: kubelet.config.k8s.io/v1beta1\nkind: KubeletConfiguration\nauthentication:\n  x509:\n    clientCAFile: ${PKI}/ca.crt\ncgroupDriver: systemd\nclusterDNS:\n- 10.96.0.10\nclusterDomain: cluster.local\nstaticPodPath: ${P}/manifests\n`;
export const COREFILE = `.:53 {\n    errors\n    health {\n       lameduck 5s\n    }\n    ready\n    kubernetes cluster.local in-addr.arpa ip6.arpa {\n       pods insecure\n       fallthrough in-addr.arpa ip6.arpa\n       ttl 30\n    }\n    prometheus :9153\n    forward . /etc/resolv.conf\n    cache 30\n    loop\n    reload\n    loadbalance\n}\n`;
const ds = (name: string, image: string, more: any = {}) => ({ apiVersion: 'apps/v1', kind: 'DaemonSet', metadata: { name, namespace: 'kube-system', labels: { 'k8s-app': name } }, spec: { selector: { matchLabels: { 'k8s-app': name } }, template: { metadata: { labels: { 'k8s-app': name } }, spec: { hostNetwork: true, priorityClassName: 'system-node-critical', tolerations: [{ operator: 'Exists' }], serviceAccountName: name, containers: [{ name, image, ...more.c }], ...more.s } } } });
const dep = (name: string, ns: string, labels: any, replicas: number, spec: any) => ({ apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name, namespace: ns, labels }, spec: { replicas, selector: { matchLabels: labels }, template: { metadata: { labels }, spec } } });
const sa = (name: string, namespace: string) => ({ apiVersion: 'v1', kind: 'ServiceAccount', metadata: { name, namespace } });
const crd = (kind: string, plural: string, group: string, scope: string, short: string[] = []) => ({ apiVersion: 'apiextensions.k8s.io/v1', kind: 'CustomResourceDefinition', metadata: { name: `${plural}.${group}` }, spec: { group, scope, names: { kind, plural, singular: kind.toLowerCase(), shortNames: short }, versions: [{ name: 'v1', served: true, storage: true, schema: { openAPIV3Schema: { type: 'object', 'x-kubernetes-preserve-unknown-fields': true } } }] } });
export const GATEWAY_CRDS = [crd('GatewayClass', 'gatewayclasses', 'gateway.networking.k8s.io', 'Cluster', ['gc']), crd('Gateway', 'gateways', 'gateway.networking.k8s.io', 'Namespaced', ['gtw']), crd('HTTPRoute', 'httproutes', 'gateway.networking.k8s.io', 'Namespaced')];
const TRAEFIK = [{ apiVersion: 'v1', kind: 'Namespace', metadata: { name: 'traefik' } }, { apiVersion: 'networking.k8s.io/v1', kind: 'IngressClass', metadata: { name: 'traefik' }, spec: { controller: 'traefik.io/ingress-controller' } }, dep('traefik', 'traefik', { app: 'traefik' }, 1, { containers: [{ name: 'traefik', image: 'traefik:v3.6', ports: [{ name: 'web', containerPort: 8000 }] }] }), { apiVersion: 'v1', kind: 'Service', metadata: { name: 'traefik', namespace: 'traefik' }, spec: { type: 'LoadBalancer', selector: { app: 'traefik' }, ports: [{ name: 'web', port: 80, targetPort: 'web' }] } }];
const RULE = (g: string[], r: string[], v: string[]) => ({ apiGroups: g, resources: r, verbs: v });
// admin, edit and view: the rules of Kubernetes itself (bootstrappolicy, v1.38.0). admin holds edit, edit holds view.
const READ = ['get', 'list', 'watch'], WRITE = ['create', 'delete', 'deletecollection', 'patch', 'update'], RUNS = ['daemonsets', 'deployments', 'deployments/scale', 'replicasets', 'replicasets/scale', 'statefulsets', 'statefulsets/scale'];
const VIEW = [
  RULE([''], ['configmaps', 'endpoints', 'persistentvolumeclaims', 'persistentvolumeclaims/status', 'pods', 'replicationcontrollers', 'replicationcontrollers/scale', 'serviceaccounts', 'services', 'services/status'], READ), RULE([''], ['bindings', 'limitranges', 'namespaces/status', 'pods/log', 'pods/status', 'replicationcontrollers/status', 'resourcequotas', 'resourcequotas/status'], READ), RULE([''], ['namespaces'], READ), RULE(['', 'events.k8s.io'], ['events'], READ),
  RULE(['discovery.k8s.io'], ['endpointslices'], READ), RULE(['apps'], ['controllerrevisions', ...RUNS, 'daemonsets/status', 'deployments/status', 'replicasets/status', 'statefulsets/status'], READ), RULE(['autoscaling'], ['horizontalpodautoscalers', 'horizontalpodautoscalers/status'], READ), RULE(['batch'], ['cronjobs', 'cronjobs/status', 'jobs', 'jobs/status'], READ), RULE(['policy'], ['poddisruptionbudgets', 'poddisruptionbudgets/status'], READ),
  RULE(['networking.k8s.io'], ['ingresses', 'ingresses/status', 'networkpolicies'], READ), RULE(['resource.k8s.io'], ['resourceclaims', 'resourceclaims/status', 'resourceclaimtemplates'], READ),
];
const EDIT = [
  RULE([''], ['pods/attach', 'pods/exec', 'pods/portforward', 'pods/proxy', 'secrets', 'services/proxy'], READ), RULE([''], ['serviceaccounts'], ['impersonate']), RULE([''], ['pods', 'pods/attach', 'pods/exec', 'pods/portforward', 'pods/proxy'], WRITE), RULE([''], ['pods/eviction'], ['create']), RULE([''], ['configmaps', 'persistentvolumeclaims', 'replicationcontrollers', 'replicationcontrollers/scale', 'secrets', 'serviceaccounts', 'services', 'services/proxy'], WRITE), RULE([''], ['serviceaccounts/token'], ['create']), RULE(['', 'events.k8s.io'], ['events'], WRITE),
  RULE(['apps'], ['deployments/rollback', ...RUNS], WRITE), RULE(['autoscaling'], ['horizontalpodautoscalers'], WRITE), RULE(['batch'], ['cronjobs', 'jobs'], WRITE), RULE(['policy'], ['poddisruptionbudgets'], WRITE), RULE(['networking.k8s.io'], ['ingresses', 'networkpolicies'], WRITE), RULE(['coordination.k8s.io'], ['leases'], [...READ, ...WRITE]), RULE(['resource.k8s.io'], ['resourceclaims', 'resourceclaimtemplates'], WRITE), ...VIEW,
];
const ADMIN = [RULE(['authorization.k8s.io'], ['localsubjectaccessreviews'], ['create']), RULE(['rbac.authorization.k8s.io'], ['roles', 'rolebindings'], [...READ, ...WRITE]), ...EDIT];
const role = (name: string, rules: any[]) => ({ apiVersion: 'rbac.authorization.k8s.io/v1', kind: 'ClusterRole', metadata: { name, labels: { 'kubernetes.io/bootstrapping': 'rbac-defaults' } }, rules });

export function putDocs(w: World, text: string, ns?: string) { for (const d of YAML.parseAllDocuments(text)) { if (d.errors.length) throw d.errors[0]; const o = modern(d.toJS()); if (o) put(w, o, ns); } }
function put(w: World, o: any, ns?: string) { const k = kindOf(w, o), old = k && get(w, k.resource, o.metadata.namespace ?? ns ?? 'default', o.metadata.name); if (old) change(w, old, { ...o, metadata: { ...old.metadata, ...o.metadata } }, { ns }); else create(w, o, { ns, by: 'setup' }); }
export function nodeObject(w: World, name: string, i: number) {
  const cp = name === CP, labels: any = { 'kubernetes.io/hostname': name, 'kubernetes.io/os': 'linux', 'kubernetes.io/arch': 'amd64', ...(cp ? { 'node-role.kubernetes.io/control-plane': '' } : { 'topology.kubernetes.io/zone': i % 2 ? 'zone-a' : 'zone-b' }) }, size = { cpu: '2', memory: '4Gi', pods: '110', 'ephemeral-storage': '40Gi' };
  const n = create(w, { apiVersion: 'v1', kind: 'Node', metadata: { name, labels }, spec: { podCIDR: `10.244.${i}.0/24`, podCIDRs: [`10.244.${i}.0/24`], ...(cp ? { taints: [{ key: 'node-role.kubernetes.io/control-plane', effect: 'NoSchedule' }] } : {}) }, status: { addresses: [{ type: 'InternalIP', address: `192.168.56.${10 + i}` }, { type: 'Hostname', address: name }], capacity: size, allocatable: { ...size, memory: '3900Mi' }, nodeInfo: { kubeletVersion: w.version, containerRuntimeVersion: 'containerd://2.2.0', osImage: 'Ubuntu 24.04.3 LTS', kernelVersion: '6.8.0-90-generic', architecture: 'amd64', operatingSystem: 'linux' } } }, { by: 'ctl' });
  for (const [t, r] of [['MemoryPressure', 'KubeletHasSufficientMemory'], ['DiskPressure', 'KubeletHasNoDiskPressure'], ['PIDPressure', 'KubeletHasSufficientPID']]) setCond(w, n, t, false, r); setCond(w, n, 'Ready', true, 'KubeletReady', 'kubelet is posting ready status');
  w.hosts[name] = { kubelet: true, enabled: true, runtime: true, beat: w.t, journal: [], images: ['registry.k8s.io/pause:3.10.1', `registry.k8s.io/kube-proxy:${VERSION}`, 'quay.io/calico/node:v3.31.0', 'registry.kac.local/csi-driver:1.0', ...(cp ? [`registry.k8s.io/kube-apiserver:${VERSION}`, `registry.k8s.io/kube-controller-manager:${VERSION}`, `registry.k8s.io/kube-scheduler:${VERSION}`, 'registry.k8s.io/etcd:3.6.6-0', 'registry.k8s.io/coredns/coredns:v1.13.1'] : [])], files: { '/var/lib/kubelet/config.yaml': KUBELET, [`${PKI}/ca.crt`]: '(certificate)\n', [`${P}/kubelet.conf`]: '(kubeconfig)\n' } };
  if (cp) Object.assign(w.hosts[name].files, Object.fromEntries(Object.entries(MANIFESTS).map(([f, t]) => [`${P}/manifests/${f}`, t])), Object.fromEntries(['ca.key', 'apiserver.crt', 'apiserver.key', 'sa.pub', 'sa.key', 'etcd/ca.crt', 'etcd/server.crt', 'etcd/server.key'].map((f) => [`${PKI}/${f}`, '(연습장)\n'])), { [`${P}/admin.conf`]: '(kubeconfig)\n', [`${P}/scheduler.conf`]: '(kubeconfig)\n', [`${P}/controller-manager.conf`]: '(kubeconfig)\n', '/var/lib/etcd/member/snap/db': '(etcd data)\n' });
  return n;
}
const OLD = 12 * 86400 + 1800;
export function createWorld(o: Scene = {}): World {
  const w: World = { v: 1, t: 0, seed: o.seed ?? 1, n: 0, rv: 1000, s: {}, events: [], rt: {}, vols: {}, hosts: {}, files: {}, ns: 'default', at: 'desk', root: false, did: [], hits: {}, load: { ...o.load }, vars: {}, cwd: HOME, charts: structuredClone(o.charts ?? {}), releases: [], version: VERSION };
  for (const [name, value] of [['system-node-critical', 2000001000], ['system-cluster-critical', 2000000000]] as const) create(w, { apiVersion: 'scheduling.k8s.io/v1', kind: 'PriorityClass', metadata: { name }, value });
  for (const name of ['default', 'kube-system', 'kube-public', 'kube-node-lease']) create(w, { apiVersion: 'v1', kind: 'Namespace', metadata: { name } }); for (const n of ['coredns', 'kube-proxy', 'calico-node', 'csi-kac-node', 'metrics-server']) create(w, sa(n, 'kube-system'));
  [CP, ...Array.from({ length: o.workers ?? 2 }, (_, i) => `worker-${i + 1}`)].forEach((n, i) => nodeObject(w, n, i));
  create(w, role('cluster-admin', [RULE(['*'], ['*'], ['*'])])); create(w, role('admin', ADMIN)); create(w, role('edit', EDIT)); create(w, role('view', VIEW));
  for (const [name, who, rules] of [['system:basic-user', ['system:authenticated'], [{ apiGroups: ['authorization.k8s.io'], resources: ['selfsubjectaccessreviews', 'selfsubjectrulesreviews'], verbs: ['create'] }, { apiGroups: ['authentication.k8s.io'], resources: ['selfsubjectreviews'], verbs: ['create'] }]], ['system:discovery', ['system:authenticated'], [{ nonResourceURLs: ['/api', '/api/*', '/apis', '/apis/*', '/healthz', '/livez', '/openapi', '/openapi/*', '/readyz', '/version', '/version/'], verbs: ['get'] }]], ['system:public-info-viewer', ['system:authenticated', 'system:unauthenticated'], [{ nonResourceURLs: ['/healthz', '/livez', '/readyz', '/version', '/version/'], verbs: ['get'] }]]] as [string, string[], any[]][]) {
    const metadata = { name, labels: { 'kubernetes.io/bootstrapping': 'rbac-defaults' } }, V = 'rbac.authorization.k8s.io/v1'; create(w, { apiVersion: V, kind: 'ClusterRole', metadata, rules }); create(w, { apiVersion: V, kind: 'ClusterRoleBinding', metadata, roleRef: { kind: 'ClusterRole', name }, subjects: who.map((g) => ({ kind: 'Group', name: g })) });
  }
  create(w, { apiVersion: 'rbac.authorization.k8s.io/v1', kind: 'ClusterRoleBinding', metadata: { name: 'cluster-admin' }, roleRef: { kind: 'ClusterRole', name: 'cluster-admin' }, subjects: [{ kind: 'Group', name: 'system:masters' }] });
  const objs: any[] = [
    { apiVersion: 'storage.k8s.io/v1', kind: 'StorageClass', metadata: { name: 'standard', annotations: { 'storageclass.kubernetes.io/is-default-class': 'true' } }, provisioner: 'csi.kac.local', reclaimPolicy: 'Delete', volumeBindingMode: 'WaitForFirstConsumer', allowVolumeExpansion: true }, { apiVersion: 'storage.k8s.io/v1', kind: 'CSIDriver', metadata: { name: 'csi.kac.local' }, spec: {} },
    { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'coredns', namespace: 'kube-system' }, data: { Corefile: COREFILE } }, { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'kube-proxy', namespace: 'kube-system' }, data: { 'config.conf': 'apiVersion: kubeproxy.config.k8s.io/v1alpha1\nkind: KubeProxyConfiguration\nclusterCIDR: 10.244.0.0/16\nmode: iptables\n' } },
    ds('kube-proxy', `registry.k8s.io/kube-proxy:${VERSION}`, { c: { command: ['/usr/local/bin/kube-proxy', '--config=/var/lib/kube-proxy/config.conf', '--hostname-override=$(NODE_NAME)'], volumeMounts: [{ name: 'kube-proxy', mountPath: '/var/lib/kube-proxy' }] }, s: { volumes: [{ name: 'kube-proxy', configMap: { name: 'kube-proxy' } }] } }), ds('calico-node', 'quay.io/calico/node:v3.31.0', { c: { resources: { requests: { cpu: '100m' } } } }), ds('csi-kac-node', 'registry.kac.local/csi-driver:1.0'),
    dep('coredns', 'kube-system', { 'k8s-app': 'kube-dns' }, 2, { serviceAccountName: 'coredns', priorityClassName: 'system-cluster-critical', nodeSelector: { 'kubernetes.io/os': 'linux' }, tolerations: [{ key: 'CriticalAddonsOnly', operator: 'Exists' }, { key: 'node-role.kubernetes.io/control-plane', effect: 'NoSchedule' }], containers: [{ name: 'coredns', image: 'registry.k8s.io/coredns/coredns:v1.13.1', args: ['-conf', '/etc/coredns/Corefile'], ports: [{ name: 'dns', containerPort: 53, protocol: 'UDP' }, { name: 'dns-tcp', containerPort: 53 }], resources: { requests: { cpu: '100m', memory: '70Mi' }, limits: { memory: '170Mi' } }, volumeMounts: [{ name: 'config-volume', mountPath: '/etc/coredns', readOnly: true }] }], volumes: [{ name: 'config-volume', configMap: { name: 'coredns', items: [{ key: 'Corefile', path: 'Corefile' }] } }] }),
    { apiVersion: 'v1', kind: 'Service', metadata: { name: 'kube-dns', namespace: 'kube-system', labels: { 'k8s-app': 'kube-dns' } }, spec: { clusterIP: '10.96.0.10', selector: { 'k8s-app': 'kube-dns' }, ports: [{ name: 'dns', port: 53, protocol: 'UDP' }, { name: 'dns-tcp', port: 53 }] } }, { apiVersion: 'v1', kind: 'Service', metadata: { name: 'kubernetes', namespace: 'default', labels: { component: 'apiserver', provider: 'kubernetes' } }, spec: { clusterIP: '10.96.0.1', ports: [{ name: 'https', port: 443, targetPort: 6443 }] } },
    { apiVersion: 'discovery.k8s.io/v1', kind: 'EndpointSlice', metadata: { name: 'kubernetes', namespace: 'default', labels: { 'kubernetes.io/service-name': 'kubernetes' } }, addressType: 'IPv4', endpoints: [{ addresses: ['192.168.56.10'], conditions: { ready: true } }], ports: [{ name: 'https', port: 6443, protocol: 'TCP' }] },
    ...(o.metrics !== false ? [dep('metrics-server', 'kube-system', { 'k8s-app': 'metrics-server' }, 1, { serviceAccountName: 'metrics-server', containers: [{ name: 'metrics-server', image: 'registry.k8s.io/metrics-server/metrics-server:v0.8.0', resources: { requests: { cpu: '100m', memory: '200Mi' } } }] })] : []), ...(o.ingress ? TRAEFIK : []),
    ...(o.snapshots ? [crd('VolumeSnapshotClass', 'volumesnapshotclasses', 'snapshot.storage.k8s.io', 'Cluster'), crd('VolumeSnapshot', 'volumesnapshots', 'snapshot.storage.k8s.io', 'Namespaced', ['vs']), { apiVersion: 'snapshot.storage.k8s.io/v1', kind: 'VolumeSnapshotClass', metadata: { name: 'kac-snap' }, driver: 'csi.kac.local', deletionPolicy: 'Delete' }] : []), ...(o.gateway ? [...GATEWAY_CRDS, { apiVersion: 'gateway.networking.k8s.io/v1', kind: 'GatewayClass', metadata: { name: 'traefik' }, spec: { controllerName: 'traefik.io/gateway-controller' } }] : []),
  ]; objs.forEach((x) => create(w, x, { by: 'setup' })); pass(w, 14);
  for (const l of Object.values(w.s)) for (const x of l) x.metadata.creationTimestamp = at(w.t - OLD); for (const l of Object.values(w.rt)) for (const c of Object.values(l)) c.at -= OLD; for (const p of list(w, 'pods')) if (p.status.startTime) p.status.startTime = at(w.t - OLD); w.events = []; // the cluster itself is twelve days old
  if (o.setup) putDocs(w, o.setup, o.ns); w.ns = o.ns ?? 'default'; for (const [f, t] of Object.entries(o.files ?? {})) w.files[f.startsWith('/') ? f : `${HOME}/${f}`] = t; pass(w, o.settle ?? 25); if (o.then) { o.then(w); pass(w, o.after ?? 20); } w.did = []; return w;
}
/** One second. `w` is changed in place; `tick` gives a new world. */
export function second(w: World) { w.t++; for (const k of Object.keys(w.hits)) if (w.rt[k] && w.hits[k]) w.hits[k] = w.hits[k] < 0.2 ? 0 : w.hits[k] * 0.8; controllers(w); kubelets(w); }
export function pass(w: World, n: number) { for (let i = 0; i < n; i++) second(w); }
export const tick = (prev: World): World => { const w = structuredClone(prev); second(w); return w; };
/** Everything that should run does run: for "wait until quiet" and for the tests. */
export const calm = (w: World) => list(w, 'pods').every((p) => p.metadata.deletionTimestamp === undefined && (cond(p, 'Ready')?.status === 'True' || ['Succeeded', 'Failed'].includes(p.status?.phase)));
export const fails = (f: () => unknown) => { try { f(); return null; } catch (e) { if (e instanceof ApiErr) return e.message; throw e; } };
