// A large cluster for measuring: the sample cluster plus many healthy apps. Objects are as heavy as real ones (managedFields included).
import { sampleCluster } from './sample-cluster.ts';

export function bigCluster(nodes = 100, pods = 5000, namespaces = 10) {
  const c = sampleCluster(), o: Record<string, any[]> = c.objects; let uid = 0;
  const pick = (list: string, name: string) => o[list].find((x) => x.metadata.name.startsWith(name)); const D = 'kac-demo';
  const from = { node: pick('nodes', 'worker-1'), dep: pick('deployments', 'web'), rs: pick('replicasets', 'web-6d4'), old: pick('replicasets', 'web-5b7'), pod: pick('pods', 'web-6d4'), svc: pick('services', 'web'), slice: pick('endpointslices', 'web'), ns: pick('namespaces', D), cm: pick('configmaps', 'web-config') };
  // what the API server adds to every object it stores: about 1.5 kB of field ownership for a Pod
  const managed = (manager: string, n: number) => ({ manager, operation: 'Update', apiVersion: 'v1', time: '2026-12-06T07:00:00Z', fieldsType: 'FieldsV1', fieldsV1: Object.fromEntries(Array.from({ length: n }, (_, i) => [`f:field${i}`, { '.': {}, [`k:{"type":"T${i}"}`]: { 'f:status': {}, 'f:type': {} } }])) });
  let app = 'web'; // the app being written: its Pods mount its own ConfigMap
  const copy = (x: any, name: string, namespace?: string, extra: any = {}) => { const y = JSON.parse(JSON.stringify(x).replaceAll('"web-config"', `"${app}-config"`)); y.metadata = { ...y.metadata, name, ...(namespace ? { namespace } : {}), uid: `big-${++uid}`, managedFields: [managed('kube-controller-manager', 6), managed('kubelet', 12)], ...extra }; return y; };
  const ownedBy = (x: any) => ({ ownerReferences: [{ apiVersion: x.apiVersion, kind: x.kind, name: x.metadata.name, uid: x.metadata.uid, controller: true, blockOwnerDeletion: true }] });
  for (let i = o.nodes.length; i < nodes; i++) { const n = copy(from.node, `node-${i}`); n.metadata.labels = { ...n.metadata.labels, 'kubernetes.io/hostname': n.metadata.name }; n.status.addresses = [{ type: 'InternalIP', address: `172.16.${i >> 8}.${i & 255}` }, { type: 'Hostname', address: n.metadata.name }]; o.nodes.push(n); }
  const names = o.nodes.map((n) => n.metadata.name).filter((n) => n !== 'cp-1'); const per = 10, apps = Math.ceil((pods - o.pods.length) / per);
  for (let i = 0; i < namespaces; i++) { const n = copy(from.ns, `team-${i}`); n.metadata.labels = { 'kubernetes.io/metadata.name': n.metadata.name }; o.namespaces.push(n); }
  for (let a = 0; a < apps && o.pods.length < pods; a++) {
    app = `app-${a}`; const ns = `team-${a % namespaces}`, name = app, labels = { app: name, 'pod-template-hash': 'abc12345' }, sel = (x: any) => { x.spec.selector = { matchLabels: x.kind === 'Deployment' ? { app: name } : labels }; x.spec.template.metadata.labels = x.kind === 'Deployment' ? { app: name } : labels; };
    const dep = copy(from.dep, app, ns, { labels: { app } }); sel(dep); dep.spec.replicas = per; dep.status = { ...dep.status, replicas: per, readyReplicas: per, updatedReplicas: per, availableReplicas: per }; o.deployments.push(dep);
    const rs = copy(from.rs, `${app}-abc12345`, ns, { labels, ...ownedBy(dep) }), old = copy(from.old, `${app}-old98765`, ns, { labels: { app }, ...ownedBy(dep) }); sel(rs); sel(old); rs.spec.replicas = per; rs.status = { ...rs.status, replicas: per, readyReplicas: per }; o.replicasets.push(rs, old);
    const mine: any[] = [];
    for (let k = 0; k < per && o.pods.length < pods; k++) { const i = a * per + k; const p = copy(from.pod, `${app}-abc12345-${i.toString(36).padStart(5, 'x')}`, ns, { labels, ...ownedBy(rs) }); p.spec.nodeName = names[i % names.length]; p.status.podIP = `10.${100 + (i >> 16)}.${(i >> 8) & 255}.${i & 255}`; p.status.podIPs = [{ ip: p.status.podIP }]; o.pods.push(p); mine.push(p); }
    const svc = copy(from.svc, app, ns, { labels: { app } }); svc.spec.selector = { app }; svc.spec.clusterIP = `10.97.${a >> 8}.${a & 255}`; svc.spec.clusterIPs = [svc.spec.clusterIP]; o.services.push(svc);
    const sl = copy(from.slice, `${app}-zz9xq`, ns, { labels: { ...from.slice.metadata.labels, 'kubernetes.io/service-name': app } }); sl.endpoints = mine.map((p) => ({ ...structuredClone(from.slice.endpoints[0]), addresses: [p.status.podIP], nodeName: p.spec.nodeName, targetRef: { kind: 'Pod', name: p.metadata.name, namespace: ns, uid: p.metadata.uid } })); o.endpointslices.push(sl);
    if (a % namespaces !== namespaces - 1) o.configmaps.push(copy(from.cm, `${app}-config`, ns)); // the last team forgot its ConfigMaps: 500 Pods with the same finding
    o.secrets.push({ apiVersion: 'v1', kind: 'Secret', type: 'Opaque', metadata: copy(from.cm, `${app}-secret`, ns).metadata, data: { token: Buffer.from(`sample-${a}`.repeat(200)).toString('base64') } });
  }
  return c;
}
