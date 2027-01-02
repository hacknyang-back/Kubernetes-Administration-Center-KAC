import { createBench } from '../kube/bench.ts';
import { enter } from '../kube/desk.ts';
import { http, lookup } from '../kube/net.ts';
import { cond, copy, get, list, owner, type World } from '../kube/world.ts';
import { namesOf, roundOf, spare, startRepair, works } from '../repair.ts';
import { docs } from './resources.ts';
import { stable } from './rollout.ts';

export const topics = {
  cordon: ['노드와 유지보수', 'Ready는 노드 상태입니다. cordon은 일반적인 새 배치를 막고 기존 Pod는 남깁니다. drain은 퇴거를 시도합니다. 점검 뒤 uncordon으로 새 배치를 허용합니다.'],
  rbac: ['ServiceAccount와 최소 권한', 'Pod의 신분은 ServiceAccount입니다. Role이 동작과 대상을 정하고 RoleBinding이 이를 주체와 연결합니다. 이 공간에서 watcher만 Pod 조회·목록·변경 감시 권한을 가져야 합니다.'],
  dns: ['이름 해석', '같은 공간의 Service 이름은 보통 그 Service의 ClusterIP로 해석됩니다. Pod에서 이름으로 보낸 요청과 주소로 보낸 요청을 비교하세요.'],
  netpol: ['NetworkPolicy', '정책을 지원하는 네트워크에서 허용 범위는 방향별로 합쳐집니다. 새 허용 규칙을 추가할 때 대상 Pod와 출발 Pod, 실제 목적지 포트를 함께 좁히세요.'],
  ingress: ['Ingress', 'IngressClass를 처리하는 컨트롤러가 있어야 합니다. 호스트와 경로를 일치시킨 뒤 backend가 가리키는 Service의 입구로 보냅니다.'],
  gateway: ['Gateway와 HTTPRoute', 'GatewayClass를 처리하는 컨트롤러가 Gateway의 리스너를 준비합니다. HTTPRoute는 parentRefs로 연결하고 backendRefs로 Service를 고릅니다. 연결 승인과 대상 응답을 따로 보세요.'],
};
export type Topic = keyof typeof topics;
export const topicsInOrder = Object.keys(topics) as Topic[];
type Row = [string, string];
type Snapshot = { rows: Row[]; valid: boolean };
export type Exercise = {
  id: Topic; seed: number; ns: string; goal: string; bench: ReturnType<typeof createBench>; read: string[]; fix: string[];
  reason: string; other: string; explain: string; inspect: (w: World) => Snapshot;
};
const answer = (q: ReturnType<typeof http> | null) => q?.code ? 'HTTP ' + q.code + (q.pod ? ' → ' + q.pod.metadata.name : '') : q?.err ?? '미확인';
const ready = (w: World, ns: string, app: string) => list(w, 'pods', ns).find(p =>
  p.metadata.labels?.app === app && !p.metadata.deletionTimestamp && cond(p, 'Ready')?.status === 'True');
// Said in the table: a repair that looks right but is refused must name its reason.
const scope = (extra: string[]): Row => ['변경 범위', extra.length ? `${extra.join(', ')} · 과제 밖의 변경입니다. 다른 주제를 열었다가 이 주제를 다시 시작하세요` : '허용 범위 안'];
// What the student changed beside the task. A Pod made to look around is fine, and so is removing it; one that was there at the start is not.
function beside(start: World, w: World, task: (d: World['did'][number]) => boolean): string[] {
  const was = new Set(list(start, 'pods').map(p => p.metadata.namespace + '/' + p.metadata.name)), mine = new Set<string>(), extra = new Set<string>();
  for (const d of w.did) {
    const id = d.ns + '/' + d.name;
    if (d.kind === 'Pod' && !was.has(id) && ['create', 'run', 'apply'].includes(d.verb)) mine.add(id);
    if (!(d.kind === 'Pod' && mine.has(id)) && !task(d)) extra.add(d.kind + ' ' + d.name);
  }
  return [...extra];
}
const exactly = (arr: string[] | undefined, want: string[]) => arr?.length === want.length && want.every(v => arr.includes(v));

export function exercise(id: Topic, seed: number): Exercise {
  if (id === 'ingress' || id === 'gateway') return edge(id, seed);
  const round = roundOf(id, seed), bench = startRepair(id, seed);
  const { ns, back, front, worker } = namesOf(seed);
  const to = get(bench.w, 'networkpolicies', ns, 'default-deny')?.spec.podSelector.matchLabels.app;
  const from = to === front ? back : front;
  const check = (verb: string) => `kubectl auth can-i ${verb} -n ${ns} --as=system:serviceaccount:${ns}:watcher`;
  const additional = {
    cordon: [`kubectl get pods -n ${ns} -l app=${back} -o wide`],
    rbac: ['kubectl get role watcher -o yaml', check('get pods'), check('watch pods'), check('delete pods'), check('get secrets')],
    dns: [`kubectl get svc ${back}`],
    netpol: [`kubectl exec deploy/${worker} -- wget -qO- -T 2 http://${to}`, 'kubectl get pods --show-labels'],
  };
  const inspect = (original: World): Snapshot => {
    const w = copy(original);
    const rows: Row[] = [];
    let narrow = true, extra: string[];
    if (id === 'cordon') {
      for (const name of ['worker-1', 'worker-2']) {
        const n = get(w, 'nodes', null, name);
        const count = list(w, 'pods', ns).filter(p => p.spec.nodeName === name && p.metadata.labels?.app === back).length;
        rows.push([name, n ? `Ready ${cond(n, 'Ready')?.status} · ${n.spec.unschedulable ? '새 배치 중단' : '배치 허용'} · ${back} ${count}개` : '없음']);
        narrow &&= !!n && cond(n, 'Ready')?.status === 'True' && !n.spec.unschedulable;
      }
      const d = get(w, 'deployments', ns, back);
      rows.push([back + ' 준비 / 목표', `${d?.status?.readyReplicas ?? 0} / ${d?.spec.replicas ?? '?'}`]);
      narrow &&= d?.spec.replicas === 6;
    } else if (id === 'rbac') {
      const rb = get(w, 'rolebindings', ns, 'watcher'), role = get(w, 'roles', ns, 'watcher');
      const watcher = get(w, 'deployments', ns, 'watcher');
      const originalWatcher = get(bench.w, 'deployments', ns, 'watcher');
      const sa = watcher?.spec.template.spec.serviceAccountName;
      // A watcher Pod that keeps failing may be deleted: its Deployment makes the next one.
      extra = beside(bench.w, w, d => d.ns === ns && (d.name === 'watcher' && (d.kind === 'Role' || d.kind === 'RoleBinding') || d.kind === 'Pod' && d.name.startsWith('watcher-')));
      const same = watcher?.metadata.uid === originalWatcher.metadata.uid && watcher.metadata.generation === originalWatcher.metadata.generation;
      if (!same && !extra.length) extra.push('Deployment watcher');
      const subject = rb?.subjects?.[0], rule = role?.rules?.[0];
      rows.push(['Pod → ServiceAccount', sa ?? '없음'], ['RoleBinding → 주체', subject?.name ?? '없음'],
        ['Role → verbs', rule?.verbs?.join(' · ') ?? '없음'],
        ['Role → 대상', role?.rules?.map(r => (r.resources ?? []).map(x => r.apiGroups?.[0] ? x + '.' + r.apiGroups[0] : x).join(', ')).join(' / ') || '없음'],
        ['watcher 준비 / 목표', `${watcher?.status?.readyReplicas ?? 0} / ${watcher?.spec.replicas ?? '?'}`]);
      for (const verb of ['get pods', 'list pods', 'watch pods', 'delete pods', 'get secrets']) {
        const line = enter(copy(w), check(verb)).out.trim();
        rows.push([verb, line]);
        narrow &&= line.startsWith(verb === 'delete pods' || verb === 'get secrets' ? 'no' : 'yes');
      }
      narrow &&= same && watcher.status?.readyReplicas === 1 && sa === 'watcher' &&
        rb?.subjects?.length === 1 && subject?.name === sa && subject.kind === 'ServiceAccount' &&
        subject.namespace === ns && rb.roleRef?.kind === 'Role' && rb.roleRef.name === 'watcher' && role?.rules?.length === 1 &&
        exactly(rule?.verbs, ['get', 'list', 'watch']) && exactly(rule?.resources, ['pods']) && exactly(rule?.apiGroups, ['']);
    } else if (id === 'dns') {
      const p = ready(w, ns, front), ip = get(w, 'services', ns, back)?.spec.clusterIP;
      const name = p && lookup(w, { pod: p }, back);
      const direct = p && ip && http(w, { pod: p }, 'http://' + ip + '/');
      const through = p && http(w, { pod: p }, 'http://' + back + '/');
      const dns = get(w, 'deployments', 'kube-system', 'coredns');
      rows.push(['CoreDNS Ready', String(dns?.status?.readyReplicas ?? 0)], [front + ' → ' + back, name?.ips?.join(', ') || name?.err || '미확인'],
        ['ClusterIP ' + (ip ?? ''), answer(direct)], ['Service 이름', answer(through)]);
      narrow = !!ip && !!name?.ips?.includes(ip) && !!direct?.ok && !!through?.ok;
    } else {
      const policies = list(w, 'networkpolicies', ns);
      const deny = get(w, 'networkpolicies', ns, 'default-deny');
      const allow = policies.find(v => v !== deny)?.spec, rule = allow?.ingress?.[0];
      const only = (s: any, app: string) => s?.matchLabels?.app === app && Object.keys(s.matchLabels).length === 1 && !s.matchExpressions?.length;
      const target = get(w, 'services', ns, to)?.spec.ports?.[0];
      rows.push(['대상 ' + to, '정책 ' + policies.map(p => p.metadata.name).join(', ')], ['입구 → Pod', [target?.port, target?.targetPort].join(' → ') + '/' + (target?.protocol ?? 'TCP')],
        ['허용 규칙', policies.flatMap(p => (p.spec.ingress ?? []).map(r => `${p.metadata.name}: ` +
          (r.from?.length ? r.from.map(f => Object.entries(f.podSelector?.matchLabels ?? {}).map(([k, v]) => k + '=' + v).join(',') || '넓은 출발지').join(', ') : '모든 출발지') +
          ' → ' + (r.ports?.length ? r.ports.map(x => `${x.port ?? '모든 포트'}${x.endPort ? '-' + x.endPort : ''}/${x.protocol ?? 'TCP'}`).join(', ') : '모든 포트'))).join(' | ') || '없음']);
      for (const client of [from, worker]) {
        const p = ready(w, ns, client);
        const q = p && http(w, { pod: p }, 'http://' + to + '/');
        rows.push([client + ' → ' + to, answer(q)]);
        narrow &&= !!p && (client === from ? !!q?.ok : q?.err === 'timeout');
      }
      narrow &&= policies.length === 2 && only(deny?.spec.podSelector, to) && only(allow?.podSelector, to) &&
        allow.ingress?.length === 1 && rule?.from?.length === 1 && only(rule.from[0]?.podSelector, from) &&
        !rule.from[0].namespaceSelector && rule.ports?.length === 1 && rule.ports[0].port === 8080 &&
        !rule.ports[0].endPort && (rule.ports[0].protocol ?? 'TCP') === 'TCP';
    }
    extra ??= spare({ ...bench, w });
    rows.unshift(scope(extra));
    return { rows, valid: narrow && !extra.length && works(copy(w), id, seed) };
  };
  return { id, ns, seed, goal: round.goal, bench, read: [...round.find, ...additional[id]], fix: round.fix,
    reason: round.cause, other: round.others[seed % round.others.length], explain: round.why, inspect };
}

function edge(id: 'ingress' | 'gateway', seed: number): Exercise {
  const ns = 'museum', host = 'gallery.kac.local', gw = id === 'gateway';
  const labels = { app: 'gallery' };
  const apiVersion = 'gateway.networking.k8s.io/v1';
  const rules = gw ? [
    { apiVersion, kind: 'Gateway', metadata: { name: 'entry' }, spec: { gatewayClassName: 'traefik', listeners: [{ name: 'web', protocol: 'HTTP', port: 80 }] } },
    { apiVersion, kind: 'HTTPRoute', metadata: { name: 'art' }, spec: { hostnames: [host], parentRefs: [{ name: 'other' }], rules: [{ backendRefs: [{ name: 'gallery', port: 80 }] }] } },
  ] : [{ apiVersion: 'networking.k8s.io/v1', kind: 'Ingress', metadata: { name: 'art' },
    spec: { ingressClassName: 'traefik', rules: [{ host, http: { paths: [{ pathType: 'Prefix', path: '/', backend: { service: { name: 'gallery', port: { number: 8080 } } } }] } }] } }];
  const setup = docs([
    { apiVersion: 'v1', kind: 'Namespace', metadata: { name: ns } },
    { apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name: 'gallery' },
      spec: { replicas: 1, selector: { matchLabels: labels }, template: { metadata: { labels },
        spec: { containers: [{ name: 'gallery', image: 'registry.kac.local/shop-web:1.1' }] } } } },
    { apiVersion: 'v1', kind: 'Service', metadata: { name: 'gallery' }, spec: { selector: labels, ports: [{ port: 80, targetPort: 8080 }] } },
    ...rules,
  ]);
  const bench = createBench({ scene: { ns, setup, seed, ingress: true, gateway: gw } });
  const kind = gw ? 'httproute' : 'ingress', resource = gw ? 'httproutes' : 'ingresses';
  const fix = gw ? { path: '/spec/parentRefs/0/name', value: 'entry' } : { path: '/spec/rules/0/http/paths/0/backend/service/port/number', value: 80 };
  const inspect = (original: World): Snapshot => {
    const w = copy(original), o = get(w, resource, ns, 'art'), g = get(w, 'gateways', ns, 'entry');
    const addr = gw ? g?.status?.addresses?.[0]?.value : o?.status?.loadBalancer?.ingress?.[0]?.ip;
    const req = (name: string) => addr ? http(w, { outside: true }, 'http://' + addr + '/', { host: name }) : null;
    const otherHost = 'absent.kac.local';
    const q = req(host), other = req(otherHost);
    const hosts: string[] = gw ? o?.spec.hostnames ?? [] : [...(o?.spec.rules ?? []).map(r => r.host || '*'), ...(o?.spec.defaultBackend ? ['나머지 모두(defaultBackend)'] : [])];
    const rows: Row[] = [];
    let config = false;
    if (gw) {
      const parents: string[] = (o?.spec.parentRefs ?? []).map(p => p.name);
      const accepted = o?.status?.parents?.find(p => p.parentRef.name === 'entry')?.conditions?.some(c => c.type === 'Accepted' && c.status === 'True');
      const dest = o?.spec.rules?.[0]?.backendRefs?.[0];
      rows.push(['Gateway entry', cond(g ?? {}, 'Programmed')?.status ?? '미확인'], ['HTTPRoute → parent', parents.join(', ') || '없음'],
        ['entry 연결 승인', accepted ? '승인' : '미확인'], ['backendRef', `${dest?.name}:${dest?.port}`]);
      config = parents.includes('entry') && !!accepted && dest?.name === 'gallery' && dest?.port === 80 && cond(g ?? {}, 'Programmed')?.status === 'True';
    } else {
      const dest = o?.spec.rules?.[0]?.http?.paths?.[0]?.backend?.service;
      rows.push(['IngressClass', o?.spec.ingressClassName ?? '없음'], ['backend', `${dest?.name}:${dest?.port?.number}`]);
      config = dest?.name === 'gallery' && dest?.port?.number === 80;
    }
    const svc = get(w, 'services', ns, 'gallery')?.spec.ports?.[0];
    rows.push(['호스트 조건', hosts.join(', ') || (gw && o ? '제한 없음' : '없음')], ['Service → Pod', `${svc?.port} → ${svc?.targetPort}`],
      [host + '/', answer(q)], [otherHost + '/', answer(other)]);
    const before = get(bench.w, resource, ns, 'art');
    const extra = beside(bench.w, w, d => d.ns === ns && d.kind === before.kind && d.name === 'art');
    // A Pod of the student's that answers for the Service would be a way around the repair.
    for (const p of list(w, 'pods', ns)) if (p.metadata.labels?.app === 'gallery' && !owner(p)) extra.push('gallery Service에 들어간 Pod ' + p.metadata.name);
    rows.unshift(scope(extra));
    const valid = config && hosts.length > 0 && hosts.every(h => h === host) &&
      !!q?.ok && q.pod?.metadata.labels?.app === 'gallery' && other?.code === 404 && !extra.length; // deleting the route and making it again is a repair too
    return { rows, valid };
  };
  return { id, ns, seed, goal: `${kind} art만 고쳐 ${host}/ 요청을 gallery에 연결하세요. 다른 호스트는 열지 마세요.`,
    bench, inspect, read: ['kubectl get svc gallery', `kubectl get ${kind} art -o yaml`, gw ? 'kubectl get gateway entry -o yaml' : 'kubectl get ingressclass'],
    fix: [`kubectl patch ${kind} art --type=json -p '${JSON.stringify([{ op: 'replace', ...fix }])}'`],
    reason: gw ? 'HTTPRoute의 부모 이름 불일치' : 'backend가 잘못된 Service 포트를 참조',
    other: gw ? 'Service에 Pod가 없음' : 'IngressClass가 없음',
    explain: gw ? 'parentRefs의 이름이 실제 Gateway entry와 일치해야 리스너가 이 경로를 받을 수 있습니다.' :
      'backend는 Service 입구 80번을 지정합니다. Pod의 8080번으로 전달하는 것은 Service입니다.' };
}
export function restored(lab: Exercise, w: World) {
  return w.t > lab.bench.w.t && stable(w, snap => lab.inspect(snap).valid);
}
