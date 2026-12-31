import { observe, queries, type Evidence, type Target } from '../academy.ts';
import { createBench } from '../kube/bench.ts';
import { pass } from '../kube/boot.ts';
import { copy, get, ownedBy, type World } from '../kube/world.ts';
import { respond } from '../kube/apps.ts';
import { HOLD } from '../repair.ts';

export const faults = ['selector', 'readiness', 'targetPort'] as const;
export type Fault = typeof faults[number];
export function mix(seed: number) {
  const order = [...faults];
  order.push(...order.splice(0, seed % 3));
  return seed % 2 ? order.reverse() : order;
}

export function routeLab(seed: number, practice?: Fault) {
  const app = ['atlas', 'paper', 'wave', 'orbit'][seed % 4] + '-' + seed;
  const ns = 'lab-' + seed, client = 'viewer';
  const target: Target = { app, ns, client, round: ns + '/' + (practice ?? 'transfer') };
  const replicas = 2 + (seed % 2), port = 9000 + seed % 3000;
  const key = seed % 3 ? 'lane' : 'track', label = ['sky', 'gold', 'sea'][seed % 3];
  const labels = { app, [key]: label };
  const path = seed % 2 ? '/healthz' : '/ready';
  const broken = (f: Fault) => practice ? practice === f : f === 'readiness' || f === (seed % 2 ? 'targetPort' : 'selector');
  const httpGet = { port, path };
  if (broken('readiness')) {
    if (seed % 4 < 2) httpGet.path = '/status';
    else httpGet.port += 2;
  }
  const image = 'registry.kac.local/shop-api:1.5';
  const setup = [
    { apiVersion: 'v1', kind: 'Namespace', metadata: { name: ns } },
    { apiVersion: 'v1', kind: 'Pod', metadata: { name: client, labels: { app: client } },
      spec: { containers: [{ name: client, image: 'busybox:1.37', command: ['sleep', '3600'] }] } },
    { apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name: app },
      spec: { replicas, selector: { matchLabels: labels }, template: { metadata: { labels }, spec: { containers: [
        { name: app, image, env: [{ name: 'PORT', value: String(port) }], readinessProbe: { httpGet, periodSeconds: 2 } },
      ] } } } },
    { apiVersion: 'v1', kind: 'Service', metadata: { name: app },
      spec: { selector: broken('selector') ? { app, [key]: 'old' } : labels, ports: [{ port: 80, targetPort: broken('targetPort') ? port + 1 : port }] } },
  ].map(x => JSON.stringify(x)).join('\n---\n');
  const bench = createBench({ scene: { ns, setup, seed } });
  const before = observe(bench.w, target)!;
  const clientId = get(bench.w, 'pods', ns, client).metadata.uid as string;
  const probe = probeOf(bench.w, target);
  const causes = faults.filter(f => f === 'selector' ? !before.selected :
    f === 'readiness' ? probe.status !== 200 : before.pods.every(p => !p.ports.includes(Number(before.targetPort))));
  return { bench, before, target, labels, image, port, path, replicas, clientId, causes, practice, seed, probe };
}
export type RouteLab = ReturnType<typeof routeLab>;

export function probeOf(original: World, { ns, app }: Target) {
  const w = copy(original);
  const d = get(w, 'deployments', ns, app);
  const probe = d?.spec.template.spec.containers[0]?.readinessProbe?.httpGet;
  const pod = d && ownedBy(w, 'replicasets', d).flatMap(rs => ownedBy(w, 'pods', rs))
    .find(p => !p.metadata.deletionTimestamp && p.spec.containers[0]?.readinessProbe?.httpGet?.path === probe?.path &&
      p.spec.containers[0]?.readinessProbe?.httpGet?.port === probe?.port);
  const status = pod && probe && typeof (probe.path ?? '/') === 'string' ? respond(w, pod, probe.port, probe.path ?? '/')?.code : undefined;
  return { path: probe?.path as string | undefined, port: probe?.port as number | undefined,
    pod: pod?.metadata.name as string | undefined, status };
}
export const routeQueries = (t: Target) => [...queries(t),
  `kubectl get deploy ${t.app} -n ${t.ns} -o yaml`, `kubectl get events -n ${t.ns} --field-selector reason=Unhealthy`,
  `kubectl exec -n ${t.ns} ${t.client} -- wget -qO- http://${t.app}/`];

export function examples(lab: RouteLab) {
  const { target: { app }, labels, port, path } = lab;
  const cmds = {
    selector: `kubectl set selector svc/${app} ${Object.entries(labels).map(([k, v]) => k + '=' + v).join(',')}`,
    readiness: `kubectl patch deploy ${app} -p '${JSON.stringify({ spec: { template: { spec: { containers: [
      { name: app, readinessProbe: { httpGet: { port, path } } },
    ] } } } })}'`,
    targetPort: `kubectl patch svc ${app} --type=json -p '[{"op":"replace","path":"/spec/ports/0/targetPort","value":${port}}]'`,
  };
  return lab.causes.map(c => cmds[c]);
}
export function diagnosis(lab: RouteLab, picks: Fault[]) {
  return picks.length === lab.causes.length && lab.causes.every(c => picks.includes(c));
}

const sameLabels = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => b[k] === v);
function checks(lab: RouteLab, w: World, e: Evidence | null) {
  const { before, target: { ns, app, client }, replicas, port, path, labels } = lab;
  const d = get(w, 'deployments', ns, app);
  const cs = d?.spec.template.spec.containers;
  const c = cs?.[0], probe = c?.readinessProbe?.httpGet;
  const owned = d ? ownedBy(w, 'replicasets', d).flatMap(rs => ownedBy(w, 'pods', rs)).filter(p => !p.metadata.deletionTimestamp) : [];
  const keep = !!e && e.tick > before.tick && before.response?.ok === false &&
    e.deployment === before.deployment && e.uid === before.uid && get(w, 'pods', ns, client)?.metadata.uid === lab.clientId &&
    e.desired === replicas && cs?.length === 1 && c.name === app && c.image === lab.image &&
    c.env?.find(v => v.name === 'PORT')?.value === String(port) && sameLabels(labels, d.spec.template.metadata.labels ?? {});
  const selection = !!e && e.supported && sameLabels(labels, e.selector) && e.selected === replicas &&
    e.pods.length === replicas && owned.length === replicas && e.pods.every(p => p.matches && owned.some(q => q.metadata.name === p.name));
  const ready = !!e && probe?.path === path && probe.port === port && d.status?.updatedReplicas === replicas &&
    e.readyPods === replicas && e.slices?.ready.length === replicas && e.pods.every(p => p.ip && e.slices?.ready.includes(p.ip));
  const ports = !!e && e.port === 80 && e.targetPort === port && e.pods.length === replicas && e.pods.every(p => p.ports.includes(port));
  const route = !!e?.response?.ok && e.response.from === client && e.pods.some(p => p.name === e.response?.to && p.matches);
  return [keep, selection, ready, ports, route];
}
export const criteria = ['원래 객체·복제 수·앱 유지', '두 라벨과 소유 Pod 일치', '지정한 준비 검사와 모든 주소 준비', '입구·전달·수신 포트 일치', '요청자에서 대상 Pod까지 응답'];
export function checkRoute(lab: RouteLab, original: World) {
  const w = copy(original), after = observe(w, lab.target);
  const rows = checks(lab, w, after);
  // A momentary success on the last old Pod is insufficient. Probe only a private copy.
  for (let t = 0; t < HOLD && rows.every(Boolean); t++) {
    pass(w, 1);
    const next = checks(lab, w, observe(w, lab.target));
    next.forEach((v, i) => { if (!v) rows[i] = false; });
  }
  return { rows, after, ok: rows.every(Boolean) };
}
