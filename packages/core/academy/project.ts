import { observe, type Target } from '../academy.ts';
import { createBench, type Bench } from '../kube/bench.ts';
import { pass } from '../kube/boot.ts';
import { enter } from '../kube/desk.ts';
import { copy, get, list, ownedBy, type World } from '../kube/world.ts';
import { diskSetup, disk, docs, sameDisk, written, survived } from './resources.ts';
import { stable } from './rollout.ts';

const book = { ns: 'expo', app: 'scribe', claim: 'ledger' };
const target: Target = { ns: book.ns, app: 'catalog', client: book.app, round: 'expo' };
const image = 'registry.kac.local/shop-api:1.5';
const template = `apiVersion: apps/v1
kind: Deployment
metadata: { name: catalog }
spec:
  replicas: 1
  selector: { matchLabels: { app: catalog } }
  template:
    metadata: { labels: { app: catalog } }
    spec:
      containers:
      - name: api
        image: ${image}
        readinessProbe:
          httpGet: { path: /ready, port: 8080 }
          periodSeconds: 2
---
apiVersion: v1
kind: Service
metadata: { name: catalog }
spec:
  selector: { app: catalog }
  ports: [{ port: 80, targetPort: 8080 }]
`;
export function startProject(seed: number) {
  const setup = docs([...diskSetup(book),
    { apiVersion: 'v1', kind: 'Pod', metadata: { name: 'guest', labels: { app: 'guest' } },
      spec: { containers: [{ name: 'guest', image: 'busybox:1.37', command: ['sleep', '3600'] }] } }]);
  const bench = createBench({ scene: { seed, ns: book.ns, setup, files: { 'catalog.yaml': template } } });
  const initial = disk(bench.w, book);
  return { bench, initial, seed };
}
export type Project = ReturnType<typeof startProject>;
export function reviewProject(w: World) {
  const { ns, app } = target;
  const e = observe(w, target);
  const d = get(w, 'deployments', ns, app);
  const cs = d?.spec.template.spec.containers;
  const probe = cs?.[0]?.readinessProbe?.httpGet;
  const appPods = d ? ownedBy(w, 'replicasets', d).flatMap(rs => ownedBy(w, 'pods', rs)).filter(p => !p.metadata.deletionTimestamp) : [];
  const policy = get(w, 'networkpolicies', ns, 'readers');
  const spec = policy?.spec, rule = spec?.ingress?.[0], source = rule?.from?.[0], port = rule?.ports?.[0];
  const policies = list(w, 'networkpolicies', ns).length;
  const guest = observe(w, { ...target, client: 'guest' })?.response;
  const ready = !!e && e.desired === 2 && e.readyPods === 2 && e.pods.length === 2 && e.selected === 2 &&
    e.supported && e.selector.app === app && e.port === 80 && e.targetPort === 8080 && e.slices?.ready.length === 2 &&
    e.pods.every(p => p.matches && p.ports.includes(8080) && p.ip && e.slices?.ready.includes(p.ip) &&
      appPods.some(q => q.metadata.name === p.name)) &&
    d.status?.updatedReplicas === 2 && cs?.length === 1 && cs[0].image === image && probe?.path === '/ready' && probe?.port === 8080;
  const isolated = policies === 1 && spec?.podSelector?.matchLabels?.app === app && spec.ingress?.length === 1 &&
    rule?.from?.length === 1 && source?.podSelector?.matchLabels?.app === book.app && !source.namespaceSelector &&
    rule.ports?.length === 1 && port?.port === 8080 && !port.endPort && (port.protocol ?? 'TCP') === 'TCP' &&
    guest?.from === 'guest' && guest.error === 'timeout';
  return { e, ready, isolated, guest, policies, disk: disk(w, book), policy: policy?.metadata.uid as string | undefined,
    source: source?.podSelector?.matchLabels?.app as string | undefined, guestId: get(w, 'pods', ns, 'guest')?.metadata.uid as string | undefined };
}
type Review = ReturnType<typeof reviewProject>;
export function deployed(project: Project, w: World) {
  const r = reviewProject(w);
  return !!r.e?.response?.ok && !!r.guest?.ok && r.policies === 0 && r.ready && written(project.initial, r.disk) &&
    get(project.bench.w, 'pods', book.ns, 'guest')?.metadata.uid === r.guestId;
}
/** What was replaced so that this attempt can no longer pass. The scribe Pod may change only in the last check (`swap`). */
export function replaced(project: Project, now: Review, o: Outage | undefined, swap: boolean): string[] {
  const disk = (o?.first.disk ?? project.initial).uid, guest = get(project.bench.w, 'pods', book.ns, 'guest')?.metadata.uid;
  return [...(!swap && now.disk.uid !== disk ? ['scribe Pod'] : []), ...(now.guestId !== guest ? ['guest Pod'] : [])];
}
const patch = (resource: string, path: string, value: number | string) =>
  `kubectl patch ${resource} --type=json -p '${JSON.stringify([{ op: 'replace', path, value }])}'`;
export function startIncident(project: Project, b: Bench) {
  if (!deployed(project, b.w)) return null;
  const first = reviewProject(b.w);
  const w = copy(b.w);
  const deny = { apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy', metadata: { name: 'readers' },
    spec: { podSelector: { matchLabels: { app: 'catalog' } }, policyTypes: ['Ingress'],
      ingress: [{ from: [{ podSelector: { matchLabels: { app: 'former' } } }], ports: [{ protocol: 'TCP', port: 8080 }] }] } };
  enter(w, `kubectl apply -n expo -f - <<'EOF'\n${JSON.stringify(deny)}\nEOF`);
  enter(w, project.seed % 2 ? patch('svc catalog -n expo', '/spec/selector/app', 'former') :
    patch('svc catalog -n expo', '/spec/ports/0/targetPort', 8181));
  pass(w, 5);
  const broken = reviewProject(w);
  if (!broken.e || broken.e.response?.ok !== false || broken.source !== 'former') return null;
  const selection = !broken.e.selected;
  return { first, broken, b: { ...b, w, edit: null }, selection,
    examples: [selection ? 'kubectl set selector svc/catalog app=catalog' : patch('svc catalog', '/spec/ports/0/targetPort', 8080),
      patch('networkpolicy readers', '/spec/ingress/0/from/0/podSelector/matchLabels/app', 'scribe')] };
}
export type Outage = NonNullable<ReturnType<typeof startIncident>>;
export const options = ['Service 선택 조건', 'Service 대상 포트', '정책의 출발지', '배포 이미지'] as const;
export function diagnosed(o: Outage, picks: number[]) {
  return picks.length === 2 && picks.includes(o.selection ? 0 : 1) && picks.includes(2);
}
export function rubric(o: Outage, r: Review, swapped: boolean) {
  const { first, broken } = o;
  return [
    r.e?.uid === first.e?.uid && r.e?.deployment === first.e?.deployment && r.ready,
    !!r.e?.response?.ok && r.e.response.from === r.disk.pod,
    !!r.isolated && r.policy === broken.policy && r.guestId === first.guestId,
    sameDisk(first.disk, r.disk) && r.disk.note === first.disk.note && (swapped ? survived(first.disk, r.disk) :
      r.disk.uid === first.disk.uid && r.disk.temp === first.disk.temp),
  ];
}
export function resolved(o: Outage, w: World, swapped: boolean) {
  return w.t > o.broken.disk.tick && stable(w, snap => rubric(o, reviewProject(snap), swapped).every(Boolean));
}
export const projectQueries = ['kubectl get deploy,pods,svc -n expo -o wide', 'kubectl get svc catalog -o yaml',
  'kubectl get pods --show-labels', 'kubectl get networkpolicy readers -o yaml', 'kubectl get endpointslices -o yaml',
  'kubectl exec deploy/scribe -- wget -qO- -T 2 http://catalog/', 'kubectl exec guest -- wget -qO- -T 2 http://catalog/'];
