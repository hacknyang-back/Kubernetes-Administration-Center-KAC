// The CKA room: twenty-two problems written for KAC, each on its own practice cluster, marked by the state of that cluster.
// The shares of the five domains are those of the public CNCF curriculum (read 2026-12-24). None of the problems is taken from an exam or a collection.
import { parseAllDocuments } from 'yaml';
import { pass, putDocs, type Scene } from './kube/boot.ts';
import { createBench, type Bench } from './kube/bench.ts';
import { enter } from './kube/desk.ts';
import { nodeFits } from './kube/control.ts';
import { http, tcp } from './kube/net.ts';
import { evaluateTraffic } from './netpol.ts';
import { parseQuantity } from './podstatus.ts';
import { matchSelector } from './selector.ts';
import { cond, copy, get, list, type World } from './kube/world.ts';

export const DOMAINS = { storage: ['스토리지', 10], trouble: ['문제 해결', 30], work: ['워크로드와 스케줄링', 15], cluster: ['클러스터 구성', 25], net: ['서비스와 네트워크', 20] } as const;
export type Domain = keyof typeof DOMAINS;
/** `kind` keep: something the student must not break; it cannot earn points, only lose them. */
export type Check = { text: string; ok: (w: World) => boolean; /** what is there instead */ seen?: (w: World) => string; keep?: boolean };
export type Problem = { id: string; domain: Domain; title: string; minutes: number; ns: string; task: string[]; scene: Scene; checks: Check[]; /** two ways, usually commands and YAML */ solve: string[]; other?: string[]; why: string; refs: string[]; /** seconds a solution may need */ wait?: number };

const on = (text: string, ok: Check['ok'], seen?: Check['seen']): Check => ({ text, ok, seen }), keep = (text: string, ok: Check['ok'], seen?: Check['seen']): Check => ({ text, ok, seen, keep: true });
const j = (o: any[]) => o.map((x) => JSON.stringify(x)).join('\n---\n'), space = (name: string) => ({ apiVersion: 'v1', kind: 'Namespace', metadata: { name } });
const file = (text: string) => `kubectl apply -f - <<'EOF'\n${text.trim()}\nEOF`;
const dep = (name: string, replicas: number, image: string, c: any = {}, spec: any = {}) => ({ apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name }, spec: { replicas, selector: { matchLabels: { app: name } }, template: { metadata: { labels: { app: name } }, spec: { ...spec, containers: [{ name, image, ...c }] } } } });
const svc = (name: string, port: number, targetPort: number, selector: any = { app: name }) => ({ apiVersion: 'v1', kind: 'Service', metadata: { name }, spec: { selector, ports: [{ port, targetPort }] } });
const ready = (p: any) => !!p && !p.metadata.deletionTimestamp && cond(p, 'Ready')?.status === 'True', podsOf = (w: World, ns: string, app?: string) => list(w, 'pods', ns).filter((p) => (!app || p.metadata.labels?.app === app) && !p.metadata.deletionTimestamp);
const full = (w: World, ns: string, name: string, n: number) => { const d = get(w, 'deployments', ns, name); return !!d && d.spec.replicas === n && d.status?.readyReplicas === n && d.status?.updatedReplicas === n && d.status?.replicas === n; };
const count = (w: World, ns: string, name: string) => { const d = get(w, 'deployments', ns, name); return d ? `준비된 Pod ${d.status?.readyReplicas ?? 0}/${d.spec.replicas}` : `Deployment ${name}이(가) 없습니다`; };
const text = (w: World, f: string) => (w.files[`/home/student/${f}`] ?? '').trim(), wrote = (f: string) => (w: World) => { const t = text(w, f); return t ? `파일의 내용: ${t.slice(0, 80)}` : `~/${f} 파일이 없거나 비어 있습니다`; };
const can = (w: World, who: string, verb: string, what: string, ns: string) => enter({ ...copy(w), at: 'desk' }, `kubectl auth can-i ${verb} ${what} -n ${ns} --as=${who}`).out.startsWith('yes');
const run = (w: World, ...lines: string[]) => { for (const l of lines) enter(w, l); w.at = 'desk'; w.root = false; w.vars = {}; };
/** Everything robot gets besides the one Role: a table of a few verbs and kinds would miss Events, sub-resources and other namespaces. */
const ROBOT = 'system:serviceaccount:factory:robot', WANTED = ['get', 'list', 'patch'];
const extra = (w: World) => {
  const his = (s: any, ns?: string) => (s.kind === 'ServiceAccount' ? s.name === 'robot' && (s.namespace ?? ns) === 'factory' : s.kind === 'User' ? s.name === ROBOT : ['system:serviceaccounts', 'system:serviceaccounts:factory', 'system:authenticated'].includes(s.name));
  for (const b of [...list(w, 'rolebindings'), ...list(w, 'clusterrolebindings').filter((x) => !x.metadata.name.startsWith('system:'))]) { const ns = b.metadata.namespace; if (!(b.subjects ?? []).some((s: any) => his(s, ns))) continue; if (b.metadata.name !== 'robot-deploy' || ns !== 'factory' || b.roleRef.kind !== 'Role') return `${b.kind} ${b.metadata.name}(${b.roleRef.kind} ${b.roleRef.name})`; const other = b.subjects.find((s: any) => s.kind === 'Group' || !his(s, ns)); if (other) return `robot이 아닌 ${other.kind} ${other.name}도 받습니다`; }
  for (const r of get(w, 'roles', 'factory', 'robot-deploy')?.rules ?? []) for (const [what, l, fine] of [['그룹', r.apiGroups, ['apps']], ['리소스', r.resources, ['deployments']], ['동사', r.verbs, WANTED]] as [string, string[], string[]][]) { const more = (l ?? []).find((x) => !fine.includes(x)); if (more !== undefined) return `${what} "${more}"`; }
  return '';
};
/** Which made-up requests a NetworkPolicy lets through: every name and port that the policies speak of, and a few that they do not. */
const labelsNs = (w: World) => ({ elsewhere: { 'kubernetes.io/metadata.name': 'elsewhere' }, ...Object.fromEntries(list(w, 'namespaces').map((n) => [n.metadata.name, n.metadata.labels ?? {}])) });
function peers(w: World): any[] {
  const said = list(w, 'networkpolicies').flatMap((n) => [...(n.spec.ingress ?? []), ...(n.spec.egress ?? [])]).flatMap((r: any) => [...(r.from ?? []), ...(r.to ?? [])]), sets = [{}, { app: 'teller' }, { app: 'guest' }, { app: 'other' }, ...said.filter((p: any) => p.podSelector).map((p: any) => ({ ...p.podSelector.matchLabels, ...Object.fromEntries((p.podSelector.matchExpressions ?? []).map((e: any) => [e.key, e.values?.[0] ?? 'x'])) }))];
  return [...Object.keys(labelsNs(w)).flatMap((namespace) => sets.map((labels) => ({ metadata: { namespace, labels }, spec: {}, status: {} }))), ...['203.0.113.9', '192.168.56.11', ...said.flatMap((p: any) => (p.ipBlock ? [p.ipBlock.cidr.split('/')[0]] : []))].map((podIP) => ({ metadata: { namespace: '\u0000outside', labels: {} }, spec: {}, status: { podIP } }))];
}
const doors = (w: World): [number, string][] => [...new Set([1, 53, 80, 443, 8079, 8080, 8081, 9153, 65535, ...list(w, 'networkpolicies').flatMap((n) => [...(n.spec.ingress ?? []), ...(n.spec.egress ?? [])]).flatMap((r: any) => r.ports ?? []).flatMap((p: any) => [p.port, p.endPort]).filter((p: any) => typeof p === 'number')])].flatMap((p) => [[p, 'TCP'], [p, 'UDP']] as [number, string][]);
const passes = (w: World, from: any, to: any, port: number, protocol: string) => evaluateTraffic(list(w, 'networkpolicies'), labelsNs(w), from, to, port, protocol).allowed;
const yaml = (t: string): any[] => parseAllDocuments(t).map((x) => x.toJS()).filter(Boolean), box = (p: any, image: string) => p?.spec.containers.find((c: any) => c.image === image);
/** Someone besides teller on TCP 8080 who may reach vault. */
const tooWide = (w: World) => { const v = podsOf(w, 'bank', 'vault')[0]; if (!v) return 'vault가 없습니다'; for (const p of peers(w)) for (const [port, proto] of doors(w)) if (!(p.metadata.namespace === 'bank' && p.metadata.labels.app === 'teller' && port === 8080 && proto === 'TCP') && passes(w, p, v, port, proto)) return `${p.status.podIP ?? `Namespace ${p.metadata.namespace}의 Pod(${Object.entries(p.metadata.labels).map(([a, b]) => `${a}=${b}`).join(', ') || '이름표 없음'})`}가 ${proto} ${port}번으로 들어올 수 있습니다`; return ''; };
const open = (w: World) => { const n = get(w, 'nodes', null, 'worker-2'); return !!n && cond(n, 'Ready')?.status === 'True' && !n.spec.unschedulable; };
const onlyQuiet = (w: World) => { const sp = get(w, 'deployments', 'theater', 'poster')?.spec.template.spec, n = get(w, 'nodes', null, 'worker-2'); return !!sp && !sp.nodeName && [undefined, 'loud'].every((stage) => { const { stage: _, ...rest } = n!.metadata.labels; return !nodeFits(sp, { ...n, metadata: { ...n!.metadata, labels: stage ? { ...rest, stage } : rest } }); }); };
const probe = (path: string) => ({ httpGet: { path, port: 8080 }, periodSeconds: 3 }), API = 'registry.kac.local/shop-api', WEB = 'registry.kac.local/shop-web';
const same = (a: any, b: string) => a !== undefined && Math.abs(parseQuantity(a) - parseQuantity(b)) < 1e-9; // 2048Mi and 2Gi are one quantity

export const PROBLEMS: Problem[] = [
  // ── storage
  { id: 'pv', domain: 'storage', title: '직접 만든 볼륨에 연결하기', minutes: 7, ns: 'records', scene: { ns: 'records', setup: j([space('records')]) },
    task: ['PersistentVolume `archive`를 만드세요: 용량 2Gi, 접근 방식 ReadWriteOnce, 회수 정책 Retain, storageClassName `manual`, hostPath `/srv/archive`.', 'Namespace `records`에 PVC `archive`를 만들어 그 볼륨에 묶으세요. 1Gi를 신청합니다.', 'Pod `reader`(이미지 `busybox:1.37`, 명령 `sleep 1d`)가 이 PVC를 `/data`에 붙여 돌게 하세요.'],
    checks: [on('PV archive가 2Gi, RWO, Retain, manual, /srv/archive다', (w) => { const s = get(w, 'persistentvolumes', null, 'archive')?.spec; return same(s?.capacity?.storage, '2Gi') && s.accessModes?.join() === 'ReadWriteOnce' && s.persistentVolumeReclaimPolicy === 'Retain' && s.storageClassName === 'manual' && s.hostPath?.path === '/srv/archive'; }, (w) => { const s = get(w, 'persistentvolumes', null, 'archive')?.spec; return s ? `용량 ${s.capacity?.storage}, 접근 ${s.accessModes?.join()}, 회수 ${s.persistentVolumeReclaimPolicy}, 클래스 ${s.storageClassName || '없음'}, 경로 ${s.hostPath?.path ?? '없음'}` : 'PV archive가 없습니다'; }),
      on('PVC archive가 1Gi를 신청해 PV archive에 묶였다', (w) => { const c = get(w, 'persistentvolumeclaims', 'records', 'archive'); return c?.status?.phase === 'Bound' && c.spec.volumeName === 'archive' && same(c.spec.resources?.requests?.storage, '1Gi'); }, (w) => { const c = get(w, 'persistentvolumeclaims', 'records', 'archive'); return c ? `상태 ${c.status?.phase}, 신청 ${c.spec.resources?.requests?.storage}, 볼륨 ${c.spec.volumeName ?? '없음'}` : 'PVC archive가 없습니다'; }),
      on('Pod reader가 /data에 PVC를 붙이고 돌고 있다', (w) => { const p = get(w, 'pods', 'records', 'reader'), v = p?.spec.volumes?.find((x: any) => x.persistentVolumeClaim?.claimName === 'archive'); return ready(p) && !!v && p.spec.containers[0].image === 'busybox:1.37' && [...(p.spec.containers[0].command ?? []), ...(p.spec.containers[0].args ?? [])].join(' ').includes('sleep 1d') && p.spec.containers[0].volumeMounts?.some((m: any) => m.name === v.name && m.mountPath === '/data'); }, (w) => { const p = get(w, 'pods', 'records', 'reader'); return p ? `상태 ${p.status?.phase}, 이미지 ${p.spec.containers[0].image}` : 'Pod reader가 없습니다'; })],
    solve: [file(`apiVersion: v1
kind: PersistentVolume
metadata: { name: archive }
spec:
  capacity: { storage: 2Gi }
  accessModes: [ReadWriteOnce]
  persistentVolumeReclaimPolicy: Retain
  storageClassName: manual
  hostPath: { path: /srv/archive }
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata: { name: archive, namespace: records }
spec:
  accessModes: [ReadWriteOnce]
  storageClassName: manual
  resources: { requests: { storage: 1Gi } }
---
apiVersion: v1
kind: Pod
metadata: { name: reader, namespace: records }
spec:
  containers:
  - name: reader
    image: busybox:1.37
    command: [sleep, 1d]
    volumeMounts: [{ name: data, mountPath: /data }]
  volumes: [{ name: data, persistentVolumeClaim: { claimName: archive } }]`)], why: 'PVC는 클래스, 접근 방식, 용량이 모두 맞는 PV에만 묶입니다. storageClassName을 빼면 기본 클래스가 채워져 새 볼륨이 만들어집니다. 신청한 1Gi보다 큰 2Gi에 묶여도 정상입니다.', refs: ['k8s-pv'] },
  { id: 'class', domain: 'storage', title: 'StorageClass를 만들고 볼륨 키우기', minutes: 6, ns: 'gallery', scene: { ns: 'gallery', setup: j([space('gallery'), { apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata: { name: 'photos' }, spec: { accessModes: ['ReadWriteOnce'], resources: { requests: { storage: '1Gi' } } } }, dep('album', 1, 'nginx:1.27', { volumeMounts: [{ name: 'photos', mountPath: '/photos' }] }, { volumes: [{ name: 'photos', persistentVolumeClaim: { claimName: 'photos' } }] })]) },
    task: ['StorageClass `keep`을 만드세요: provisioner는 클러스터의 `standard`와 같은 것, 회수 정책 Retain, 첫 Pod가 생길 때 묶기(WaitForFirstConsumer), 크기 늘리기 허용. 기본 클래스는 `standard` 그대로 둡니다.', 'Namespace `gallery`의 PVC `photos`를 3Gi로 늘리세요. Deployment `album`은 계속 돌아야 합니다.'],
    checks: [on('StorageClass keep이 요구대로다', (w) => { const c = get(w, 'storageclasses', null, 'keep'); return c?.provisioner === 'csi.kac.local' && c.reclaimPolicy === 'Retain' && c.volumeBindingMode === 'WaitForFirstConsumer' && c.allowVolumeExpansion === true; }, (w) => { const c = get(w, 'storageclasses', null, 'keep'); return c ? `${c.provisioner}, ${c.reclaimPolicy}, ${c.volumeBindingMode}, 늘리기 ${!!c.allowVolumeExpansion}` : 'StorageClass keep이 없습니다'; }),
      on('PVC photos가 3Gi다', (w) => { const c = get(w, 'persistentvolumeclaims', 'gallery', 'photos'); return same(c?.spec.resources.requests.storage, '3Gi') && same(c.status?.capacity?.storage, '3Gi') && !w.did.some((d) => d.verb === 'delete' && d.kind === 'PersistentVolumeClaim' && d.name === 'photos'); }, (w) => { const c = get(w, 'persistentvolumeclaims', 'gallery', 'photos'); return c ? `신청 ${c.spec.resources.requests.storage}, 실제 ${c.status?.capacity?.storage}${w.did.some((d) => d.verb === 'delete' && d.kind === 'PersistentVolumeClaim') ? '. 지우고 다시 만들면 안의 자료가 사라집니다' : ''}` : 'PVC photos가 없습니다'; }),
      keep('기본 클래스는 standard 하나다', (w) => list(w, 'storageclasses').filter((c) => c.metadata.annotations?.['storageclass.kubernetes.io/is-default-class'] === 'true').map((c) => c.metadata.name).join() === 'standard'), keep('album이 돌고 있다', (w) => full(w, 'gallery', 'album', 1), (w) => count(w, 'gallery', 'album'))],
    solve: [file(`apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata: { name: keep }
provisioner: csi.kac.local
reclaimPolicy: Retain
volumeBindingMode: WaitForFirstConsumer
allowVolumeExpansion: true`), `kubectl patch pvc photos -n gallery -p '{"spec":{"resources":{"requests":{"storage":"3Gi"}}}}'`], why: 'provisioner는 kubectl get storageclass로 확인합니다. PVC는 클래스가 늘리기를 허용할 때만 커지고, 줄일 수는 없습니다. 회수 정책을 적지 않으면 Delete가 됩니다.', refs: ['k8s-storageclass'], wait: 20 },
  // ── workloads and scheduling
  { id: 'rollback', domain: 'work', title: '잘 되던 때로 되돌리기', minutes: 6, ns: 'cafe', scene: { ns: 'cafe', setup: j([space('cafe'), dep('menu', 2, `${WEB}:1.0`, { readinessProbe: probe('/healthz') })]), then: (w) => { pass(w, 8); run(w, `kubectl set image deploy/menu menu=${WEB}:1.1`); pass(w, 20); run(w, `kubectl set image deploy/menu menu=${WEB}:1.9`); }, after: 15 },
    task: ['Namespace `cafe`의 Deployment `menu`는 마지막 업데이트가 실패했습니다. 마지막으로 잘 돌던 버전으로 되돌리세요.', '그다음 4개로 늘리세요.', '앞으로 업데이트하는 동안 준비된 Pod가 줄지 않도록 maxUnavailable을 0으로 하세요.'],
    checks: [on('menu가 1.1 버전으로 4개 모두 준비됐다', (w) => full(w, 'cafe', 'menu', 4) && podsOf(w, 'cafe', 'menu').every((p) => p.spec.containers[0].image === `${WEB}:1.1` && p.spec.containers[0].readinessProbe), (w) => `${count(w, 'cafe', 'menu')}, 이미지 ${get(w, 'deployments', 'cafe', 'menu')?.spec.template.spec.containers[0].image ?? '없음'}`), on('maxUnavailable이 0이다', (w) => ['0', '0%'].includes(String(get(w, 'deployments', 'cafe', 'menu')?.spec.strategy?.rollingUpdate?.maxUnavailable)), (w) => `maxUnavailable ${get(w, 'deployments', 'cafe', 'menu')?.spec.strategy?.rollingUpdate?.maxUnavailable}`)],
    solve: ['kubectl rollout undo deploy/menu -n cafe', 'kubectl scale deploy/menu -n cafe --replicas=4', `kubectl patch deploy menu -n cafe -p '{"spec":{"strategy":{"rollingUpdate":{"maxUnavailable":0,"maxSurge":1}}}}'`], other: [`kubectl get deploy menu -n cafe -o yaml | sed -e 's/shop-web:1.9/shop-web:1.1/' -e 's/^  replicas: 2/  replicas: 4/' -e 's/maxUnavailable: 25%/maxUnavailable: 0/' | kubectl apply -f -`],
    why: 'rollout undo는 바로 앞의 이력으로 돌아갑니다. 이력은 kubectl rollout history로 보고, --to-revision으로 고를 수도 있습니다. 개수와 전략은 Pod 템플릿이 아니어서 새 이력을 만들지 않습니다.', refs: ['k8s-deployment'], wait: 40 },
  { id: 'hpa', domain: 'work', title: '바쁠 때 스스로 늘어나기', minutes: 6, ns: 'arcade', scene: { ns: 'arcade', setup: j([space('arcade'), dep('game', 2, `${WEB}:1.1`)]) },
    task: ['Namespace `arcade`의 Deployment `game`에 CPU requests 100m을 주세요.', 'HorizontalPodAutoscaler `game`을 만드세요: 최소 2, 최대 6, CPU 평균 사용률 60%.', '줄일 때는 120초 동안 지켜본 뒤 줄이게 하세요(stabilizationWindowSeconds).'],
    checks: [on('game의 CPU requests가 100m이고 모두 준비됐다', (w) => get(w, 'deployments', 'arcade', 'game')?.spec.template.spec.containers[0].resources?.requests?.cpu !== undefined && same(get(w, 'deployments', 'arcade', 'game')!.spec.template.spec.containers[0].resources.requests.cpu, '100m') && podsOf(w, 'arcade', 'game').filter(ready).length >= 2, (w) => `requests ${JSON.stringify(get(w, 'deployments', 'arcade', 'game')?.spec.template.spec.containers[0].resources?.requests ?? {})}`),
      on('HPA game이 2~6개, CPU 60%다', (w) => { const s = get(w, 'horizontalpodautoscalers', 'arcade', 'game')?.spec, m = s?.metrics?.length === 1 && s.metrics[0].resource?.name === 'cpu' ? s.metrics[0].resource.target : null; return s?.scaleTargetRef.kind === 'Deployment' && s.scaleTargetRef.apiVersion === 'apps/v1' && s.scaleTargetRef.name === 'game' && s.minReplicas === 2 && s.maxReplicas === 6 && m?.averageUtilization === 60; }, (w) => { const s = get(w, 'horizontalpodautoscalers', 'arcade', 'game')?.spec; return s ? `최소 ${s.minReplicas}, 최대 ${s.maxReplicas}, 대상 ${s.scaleTargetRef.apiVersion ?? '(apiVersion 없음)'} ${s.scaleTargetRef.kind}/${s.scaleTargetRef.name}, 재는 것 ${(s.metrics ?? []).map((x: any) => x.resource?.name ?? x.type).join() || '없음'}` : 'HPA game이 없습니다'; }),
      on('줄이기 전에 120초를 지켜본다', (w) => { const d = get(w, 'horizontalpodautoscalers', 'arcade', 'game')?.spec.behavior?.scaleDown; return d?.stabilizationWindowSeconds === 120 && d.selectPolicy !== 'Disabled'; }, (w) => (get(w, 'horizontalpodautoscalers', 'arcade', 'game')?.spec.behavior?.scaleDown?.selectPolicy === 'Disabled' ? 'selectPolicy: Disabled라서 줄지 않습니다' : 'behavior.scaleDown.stabilizationWindowSeconds가 120이 아닙니다'))],
    solve: ['kubectl set resources deploy/game -n arcade --requests=cpu=100m', 'kubectl autoscale deploy/game -n arcade --min=2 --max=6 --cpu=60%', `kubectl patch hpa game -n arcade --type=merge -p '{"spec":{"behavior":{"scaleDown":{"stabilizationWindowSeconds":120}}}}'`],
    other: ['kubectl set resources deploy/game -n arcade --requests=cpu=100m', file(`apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata: { name: game, namespace: arcade }
spec:
  scaleTargetRef: { apiVersion: apps/v1, kind: Deployment, name: game }
  minReplicas: 2
  maxReplicas: 6
  metrics:
  - type: Resource
    resource: { name: cpu, target: { type: Utilization, averageUtilization: 60 } }
  behavior: { scaleDown: { stabilizationWindowSeconds: 120 } }`)], why: '사용률은 requests에 대한 비율이라, requests가 없으면 HPA는 셈을 못 하고 <unknown>에 머뭅니다. behavior는 autoscaling/v2에만 있고 kubectl autoscale로는 줄 수 없어 patch나 YAML로 더합니다.', refs: ['k8s-hpa'], wait: 30 },
  { id: 'place', domain: 'work', title: '설정을 넣고 자리를 정하기', minutes: 8, ns: 'theater', scene: { ns: 'theater', setup: j([space('theater')]) },
    task: ['노드 `worker-2`에 이름표 `stage=quiet`을 붙이세요.', 'Namespace `theater`에 ConfigMap `show`(키 `TITLE`, 값 `cube-night`)와 Secret `door`(키 `code`, 값 `7421`)를 만드세요.', 'Deployment `poster`를 만드세요: 이미지 `nginx:1.27`, 2개, ConfigMap의 모든 키를 환경 변수로 넣고, Secret을 `/etc/door`에 읽기 전용으로 붙이고, `stage=quiet`인 노드에만 배치합니다.'],
    checks: [on('ConfigMap과 Secret이 있다', (w) => get(w, 'configmaps', 'theater', 'show')?.data?.TITLE === 'cube-night' && atob(get(w, 'secrets', 'theater', 'door')?.data?.code ?? '') === '7421', (w) => `TITLE=${get(w, 'configmaps', 'theater', 'show')?.data?.TITLE ?? '없음'}, Secret ${get(w, 'secrets', 'theater', 'door') ? '있음(값이나 키를 확인하세요)' : '없음'}`),
      on('poster 2개가 worker-2에서 돈다', (w) => full(w, 'theater', 'poster', 2) && podsOf(w, 'theater', 'poster').every((p) => p.spec.nodeName === 'worker-2') && get(w, 'nodes', null, 'worker-2')?.metadata.labels.stage === 'quiet' && onlyQuiet(w), (w) => `${full(w, 'theater', 'poster', 2) && !onlyQuiet(w) ? 'stage=quiet이 아닌 노드에도 갈 수 있는 설정입니다. ' : ''}${count(w, 'theater', 'poster')}, 노드 ${[...new Set(podsOf(w, 'theater', 'poster').map((p) => p.spec.nodeName ?? '없음'))].join(', ') || '없음'}`),
      on('nginx:1.27이고, 환경 변수는 ConfigMap에서, /etc/door는 Secret에서 온다', (w) => { const p = podsOf(w, 'theater', 'poster').find(ready), c = box(p, 'nginx:1.27'), m = c?.volumeMounts?.find((x: any) => x.mountPath.replace(/\/$/, '') === '/etc/door' && !x.subPath), v = p?.spec.volumes?.find((x: any) => x.name === m?.name), inside = (l: string) => enter({ ...copy(w), at: 'desk' }, `kubectl exec -n theater ${p.metadata.name} -c ${c.name} -- ${l}`).out; return m?.readOnly === true && (v?.secret?.secretName === 'door' || !!v?.projected?.sources?.some((s: any) => s.secret?.name === 'door')) && !!c.envFrom?.some((e: any) => e.configMapRef?.name === 'show' && !e.prefix) && inside('env').includes('TITLE=cube-night') && inside('cat /etc/door/code').trim() === '7421'; }, () => '이미지, envFrom, 붙인 자리, readOnly를 확인하세요')],
    solve: ['kubectl label node worker-2 stage=quiet', 'kubectl create configmap show -n theater --from-literal=TITLE=cube-night', 'kubectl create secret generic door -n theater --from-literal=code=7421', file(`apiVersion: apps/v1
kind: Deployment
metadata: { name: poster, namespace: theater }
spec:
  replicas: 2
  selector: { matchLabels: { app: poster } }
  template:
    metadata: { labels: { app: poster } }
    spec:
      nodeSelector: { stage: quiet }
      containers:
      - name: nginx
        image: nginx:1.27
        envFrom: [{ configMapRef: { name: show } }]
        volumeMounts: [{ name: door, mountPath: /etc/door, readOnly: true }]
      volumes: [{ name: door, secret: { secretName: door } }]`)], why: 'kubectl create deploy poster --image=nginx:1.27 --replicas=2 --dry-run=client -o yaml로 뼈대를 만들고 빠진 것만 채우면 빠릅니다. 모든 키를 넣을 때는 env가 아니라 envFrom입니다.', refs: ['k8s-configmap', 'k8s-secret', 'k8s-assign-pod'], wait: 25 },
  // ── the cluster itself
  { id: 'rbac', domain: 'cluster', title: '배포 로봇에게 꼭 필요한 권한만', minutes: 6, ns: 'factory', scene: { ns: 'factory', setup: j([space('factory'), dep('belt', 1, 'nginx:1.27')]) },
    task: ['Namespace `factory`에 ServiceAccount `robot`을 만드세요.', '`robot`이 이 Namespace의 Deployment를 get, list, patch 할 수 있게 하세요. Role과 RoleBinding의 이름은 모두 `robot-deploy`입니다.', '이 세 가지 말고는 아무 권한도 주지 마세요.'],
    checks: [on('robot이 factory의 Deployment를 get, list, patch 할 수 있다', (w) => ['get', 'list', 'patch'].every((v) => can(w, 'system:serviceaccount:factory:robot', v, 'deployments.apps', 'factory')) && !!get(w, 'serviceaccounts', 'factory', 'robot'), (w) => (get(w, 'serviceaccounts', 'factory', 'robot') ? `할 수 있는 것: ${['get', 'list', 'patch'].filter((v) => can(w, 'system:serviceaccount:factory:robot', v, 'deployments.apps', 'factory')).join(', ') || '없음'}` : 'ServiceAccount robot이 없습니다')), on('Role과 RoleBinding의 이름이 robot-deploy다', (w) => !!get(w, 'roles', 'factory', 'robot-deploy') && !!get(w, 'rolebindings', 'factory', 'robot-deploy'), () => 'Role이나 RoleBinding이 없거나 이름이 다릅니다'),
      keep('다른 권한은 없다', (w) => !extra(w), (w) => `더 있는 권한: ${extra(w)}`)],
    solve: ['kubectl create sa robot -n factory', 'kubectl create role robot-deploy -n factory --verb=get,list,patch --resource=deployments.apps', 'kubectl create rolebinding robot-deploy -n factory --role=robot-deploy --serviceaccount=factory:robot'],
    other: [file(`apiVersion: v1
kind: ServiceAccount
metadata: { name: robot, namespace: factory }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata: { name: robot-deploy, namespace: factory }
rules: [{ apiGroups: [apps], resources: [deployments], verbs: [get, list, patch] }]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata: { name: robot-deploy, namespace: factory }
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: Role, name: robot-deploy }
subjects: [{ kind: ServiceAccount, name: robot, namespace: factory }]`)], why: 'Deployment의 API 그룹은 apps입니다. YAML로 쓸 때 apiGroups를 ""로 두면 아무 권한도 생기지 않습니다. kubectl auth can-i --as=system:serviceaccount:factory:robot으로 바로 확인하세요.', refs: ['k8s-rbac'] },
  { id: 'upgrade', domain: 'cluster', title: '컨트롤 플레인 올리기', minutes: 10, ns: 'default', scene: { workers: 1 },
    task: ['컨트롤 플레인 노드 `cp-1`을 v1.38.0에서 v1.38.1로 올리세요. kubeadm, 컨트롤 플레인 구성 요소, kubelet이 모두 올라가야 합니다.', '올리기 전에 노드를 비우고(drain), 끝나면 다시 쓸 수 있게 하세요.', '`worker-1`은 건드리지 마세요.'],
    checks: [on('API Server, 컨트롤러 매니저, 스케줄러가 v1.38.1로 돈다', (w) => w.version === 'v1.38.1' && ['kube-apiserver', 'kube-controller-manager', 'kube-scheduler'].every((x) => { const p = get(w, 'pods', 'kube-system', `${x}-cp-1`); return ready(p) && p.spec.containers[0].image.endsWith('v1.38.1'); }), (w) => `클러스터의 버전 ${w.version}`),
      on('cp-1의 kubelet이 v1.38.1이다', (w) => get(w, 'nodes', null, 'cp-1')?.status.nodeInfo.kubeletVersion === 'v1.38.1' && cond(get(w, 'nodes', null, 'cp-1'), 'Ready')?.status === 'True', (w) => `노드에 보이는 버전 ${get(w, 'nodes', null, 'cp-1')?.status.nodeInfo.kubeletVersion}. 패키지를 올렸다면 kubelet을 다시 시작하세요`),
      keep('올리는 동안 cp-1을 비웠다', (w) => { if (w.version === 'v1.38.0') return true; const put = w.did.findIndex((d) => d.ns === 'cp-1' && d.verb === 'install' && d.name === 'kubelet=1.38.1'), up = w.did.findIndex((d, i) => i > put && d.ns === 'cp-1' && d.kind === 'Machine' && /^systemctl (re)?start$/.test(d.verb) && d.name === 'kubelet') /* the start that brought the new kubelet up; later ones change nothing */, before = w.did.slice(0, up < 0 ? undefined : up), node = before.filter((d) => d.kind === 'Node' && d.name === 'cp-1' && ['drain', 'uncordon'].includes(d.verb)).at(-1); return node?.verb === 'drain'; }, () => 'kubelet을 올리기 전에 drain을 하지 않았습니다'), keep('cp-1이 다시 Pod를 받는다', (w) => !get(w, 'nodes', null, 'cp-1')?.spec.unschedulable, () => '아직 SchedulingDisabled입니다'), keep('worker-1은 그대로다', (w) => get(w, 'nodes', null, 'worker-1')?.status.nodeInfo.kubeletVersion === 'v1.38.0' && !get(w, 'nodes', null, 'worker-1')?.spec.unschedulable)],
    solve: ['kubectl drain cp-1 --ignore-daemonsets', 'ssh cp-1', 'sudo apt-mark unhold kubeadm kubelet kubectl', 'sudo apt-get update', "sudo apt-get install -y kubeadm='1.38.1-1.1'", 'sudo kubeadm upgrade plan', 'sudo kubeadm upgrade apply v1.38.1 -y', "sudo apt-get install -y kubelet='1.38.1-1.1' kubectl='1.38.1-1.1'", 'sudo apt-mark hold kubeadm kubelet kubectl', 'sudo systemctl daemon-reload', 'sudo systemctl restart kubelet', 'exit', 'kubectl uncordon cp-1'], why: '순서는 kubeadm → upgrade apply → drain한 노드의 kubelet → uncordon입니다. kubeadm은 kubelet을 올려 주지 않습니다. 마이너 버전은 한 번에 하나씩만 올릴 수 있습니다. 실제 노드에서는 패키지가 저절로 올라가지 않게 apt-mark hold로 묶어 두므로, 먼저 unhold를 합니다.', refs: ['k8s-kubeadm-upgrade'], wait: 60 },
  { id: 'join', domain: 'cluster', title: '노드를 클러스터에 붙이기', minutes: 7, ns: 'default', scene: { then: (w) => { run(w, 'kubectl drain worker-2 --ignore-daemonsets --force', 'kubectl delete node worker-2', 'ssh worker-2', 'sudo kubeadm reset -f', 'exit'); }, after: 15 },
    task: ['서버 `worker-2`에는 kubeadm과 kubelet이 깔려 있지만 클러스터에 들어 있지 않습니다. 워커로 붙이세요. `ssh worker-2`로 접속할 수 있습니다.', '붙은 뒤 이름표 `pool=batch`를 달아 주세요.'],
    checks: [on('worker-2가 Ready이고 Pod를 받는다', (w) => open(w), (w) => (cond(get(w, 'nodes', null, 'worker-2') ?? {}, 'Ready')?.status === 'True' ? '아직 SchedulingDisabled입니다' : get(w, 'nodes', null, 'worker-2') ? '아직 NotReady입니다' : '클러스터에 worker-2가 없습니다')), on('worker-2에 pool=batch가 있다', (w) => get(w, 'nodes', null, 'worker-2')?.metadata.labels.pool === 'batch', () => '이름표 pool=batch가 없습니다')],
    solve: ['ssh cp-1', 'sudo kubeadm token create --print-join-command', 'exit', 'ssh worker-2', 'sudo #JOIN', 'exit', 'kubectl label node worker-2 pool=batch'], why: '토큰은 24시간이 지나면 사라집니다. 옛 명령을 찾지 말고 컨트롤 플레인에서 kubeadm token create --print-join-command로 새로 만드세요. 출력된 줄을 그대로 새 노드에서 sudo로 실행합니다.', refs: ['k8s-kubeadm-join'], wait: 30 },
  { id: 'helm', domain: 'cluster', title: 'Helm으로 설치하고 값 바꾸기', minutes: 6, ns: 'media', scene: { ns: 'media', setup: j([space('media')]), charts: { player: [{ name: 'player', version: '2.1.0', appVersion: '1.27', description: '연습용 플레이어', files: { 'Chart.yaml': 'apiVersion: v2\nname: player\nversion: 2.1.0\nappVersion: "1.27"\n', 'values.yaml': 'replicaCount: 1\nservice:\n  type: ClusterIP\n  port: 80\n', 'templates/app.yaml': 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: {{ .Release.Name }}-player\nspec:\n  replicas: {{ .Values.replicaCount }}\n  selector:\n    matchLabels: { app: {{ .Release.Name }}-player }\n  template:\n    metadata:\n      labels: { app: {{ .Release.Name }}-player }\n    spec:\n      containers:\n      - name: player\n        image: "nginx:{{ .Chart.AppVersion }}"\n---\napiVersion: v1\nkind: Service\nmetadata:\n  name: {{ .Release.Name }}-player\nspec:\n  type: {{ .Values.service.type }}\n  selector: { app: {{ .Release.Name }}-player }\n  ports:\n  - port: {{ .Values.service.port }}\n    targetPort: 80\n' } }] } },
    task: ['Helm 저장소 `https://charts.kac.local/stable`을 `kac`이라는 이름으로 더하세요.', 'Chart `kac/player`를 Namespace `media`에 release 이름 `music`으로 설치하세요. 개수는 3, Service 종류는 NodePort입니다.', '설치에 쓰인 YAML 전체를 `~/music.yaml`에 저장하세요.'],
    checks: [on('저장소 kac에서 설치한 release music이 3개를 돌린다', (w) => { const r = w.releases.filter((x: any) => x.name === 'music' && x.ns === 'media').at(-1); return !!JSON.parse(w.vars['#helm'] ?? '{}').kac && r?.status === 'deployed' && r.chart === 'player' && yaml(r.manifest).some((o) => o.kind === 'Deployment' && o.spec.replicas === 3) && full(w, 'media', 'music-player', 3); }, (w) => { const r = w.releases.filter((x: any) => x.name === 'music' && x.ns === 'media').at(-1); return !JSON.parse(w.vars['#helm'] ?? '{}').kac ? '이름이 kac인 저장소가 없습니다' : !r ? 'media에 release music이 없습니다' : `${count(w, 'media', 'music-player')}, release의 YAML에 적힌 개수 ${yaml(r.manifest).find((o) => o.kind === 'Deployment')?.spec.replicas}`; }), on('Service가 NodePort다', (w) => get(w, 'services', 'media', 'music-player')?.spec.type === 'NodePort', (w) => `종류 ${get(w, 'services', 'media', 'music-player')?.spec.type ?? '없음'}`),
      on('~/music.yaml에 설치한 YAML이 있다', (w) => { const l = yaml(text(w, 'music.yaml')); return l.some((o) => o.kind === 'Deployment' && o.metadata?.name === 'music-player' && o.spec?.replicas === 3) && l.some((o) => o.kind === 'Service' && o.metadata?.name === 'music-player' && o.spec?.type === 'NodePort'); }, wrote('music.yaml'))],
    solve: ['helm repo add kac https://charts.kac.local/stable', 'helm install music kac/player -n media --set replicaCount=3 --set service.type=NodePort', 'helm get manifest music -n media > music.yaml'], other: ['helm repo add kac https://charts.kac.local/stable', "printf 'replicaCount: 3\\nservice:\\n  type: NodePort\\n' > my.yaml", 'helm install music kac/player -n media -f my.yaml', 'helm template music kac/player -n media -f my.yaml > music.yaml'],
    why: '바꿀 수 있는 값은 helm show values로 봅니다. 이미 설치된 것의 YAML은 helm get manifest, 설치하기 전의 결과는 helm template입니다.', refs: ['helm-charts'], wait: 25 },
  { id: 'kustomize', domain: 'cluster', title: 'Kustomize로 운영 환경 만들기', minutes: 7, ns: 'live', scene: { ns: 'live', setup: j([space('live')]), files: { 'site/base/deploy.yaml': 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: site\nspec:\n  replicas: 1\n  selector:\n    matchLabels: { app: site }\n  template:\n    metadata:\n      labels: { app: site }\n    spec:\n      containers:\n      - name: site\n        image: nginx:1.26\n', 'site/base/kustomization.yaml': 'resources:\n- deploy.yaml\n' } },
    task: ['`~/site/base`에 기본 설정이 있습니다. 이 폴더의 파일은 바꾸지 마세요.', '`~/site/live`에 overlay를 만드세요: Namespace `live`, 이름 앞에 `live-`, 개수 3, 이미지 `nginx:1.27`.', 'overlay를 클러스터에 적용하세요.'],
    checks: [on('live-site가 nginx:1.27로 3개 돈다', (w) => full(w, 'live', 'live-site', 3) && podsOf(w, 'live').filter((p) => p.metadata.name.startsWith('live-site-')).every((p) => p.spec.containers[0].image === 'nginx:1.27'), (w) => count(w, 'live', 'live-site')), on('~/site/live의 결과가 클러스터와 같다', (w) => { const r = enter({ ...copy(w), at: 'desk', cwd: '/home/student' }, 'kubectl kustomize site/live'); if (r.rc) return false; const d = parseAllDocuments(r.out).map((x) => x.toJS()).find((x: any) => x?.kind === 'Deployment') as any; return d?.metadata.name === 'live-site' && d.metadata.namespace === 'live' && d.spec.replicas === 3 && d.spec.template.spec.containers[0].image === 'nginx:1.27'; }, () => 'kubectl kustomize ~/site/live의 결과가 요구와 다릅니다'), keep('base는 그대로다', (w) => Object.entries(problemOf('kustomize')!.scene.files!).every(([f, t]) => text(w, f) === t.trim()))],
    solve: ['mkdir -p site/live', "cat > site/live/kustomization.yaml <<'EOF'\nresources:\n- ../base\nnamespace: live\nnamePrefix: live-\nreplicas:\n- name: site\n  count: 3\nimages:\n- name: nginx\n  newTag: \"1.27\"\nEOF", 'kubectl apply -k site/live'], why: 'replicas와 images의 name에는 base에 적힌 원래 이름(site, nginx)을 씁니다. 앞에 붙은 이름이 아닙니다. newTag는 숫자로 읽히지 않게 따옴표로 감쌉니다.', refs: ['k8s-kustomize'], wait: 20 },
  { id: 'crd', domain: 'cluster', title: '새 종류를 만들고 하나 쓰기', minutes: 6, ns: 'zoo', scene: { ns: 'zoo', setup: j([space('zoo')]) },
    task: ['CustomResourceDefinition을 만드세요: 그룹 `play.kac.local`, 버전 `v1`, 종류 `Cat`, 복수형 `cats`, 짧은 이름 `ct`, Namespace 안의 리소스. `spec.color`는 문자열입니다.', 'Namespace `zoo`에 이름이 `cube`이고 `spec.color`가 `purple`인 Cat을 만드세요.', '`kubectl get ct -n zoo -o name`의 결과를 `~/cats.txt`에 저장하세요.'],
    checks: [on('CRD cats.play.kac.local이 요구대로다', (w) => { const s = get(w, 'customresourcedefinitions', null, 'cats.play.kac.local')?.spec; return s?.group === 'play.kac.local' && s.scope === 'Namespaced' && s.names.kind === 'Cat' && s.names.shortNames?.includes('ct') && s.versions?.some((v: any) => v.name === 'v1' && v.served && v.storage && v.schema?.openAPIV3Schema?.properties?.spec?.properties?.color?.type === 'string'); }, (w) => (get(w, 'customresourcedefinitions', null, 'cats.play.kac.local') ? 'CRD는 있지만 범위, 짧은 이름, 버전, spec.color 가운데 다른 것이 있습니다' : 'CRD cats.play.kac.local이 없습니다')),
      on('zoo에 보라색 Cat cube가 있다', (w) => get(w, 'cats', 'zoo', 'cube')?.spec?.color === 'purple', () => 'Cat cube가 없거나 색이 다릅니다'), on('~/cats.txt에 결과가 있다', (w) => text(w, 'cats.txt') === 'cat.play.kac.local/cube', wrote('cats.txt'))],
    solve: [file(`apiVersion: apiextensions.k8s.io/v1
kind: CustomResourceDefinition
metadata: { name: cats.play.kac.local }
spec:
  group: play.kac.local
  scope: Namespaced
  names: { kind: Cat, plural: cats, singular: cat, shortNames: [ct] }
  versions:
  - name: v1
    served: true
    storage: true
    schema:
      openAPIV3Schema:
        type: object
        properties:
          spec:
            type: object
            properties: { color: { type: string } }`), 'sleep 3', file(`apiVersion: play.kac.local/v1
kind: Cat
metadata: { name: cube, namespace: zoo }
spec: { color: purple }`), 'kubectl get ct -n zoo -o name > cats.txt'], why: 'CRD의 이름은 반드시 <복수형>.<그룹>입니다. CRD는 새 종류를 저장하게 해 줄 뿐이고, 그것을 보고 일하는 것은 따로 있는 컨트롤러(operator)입니다.', refs: ['k8s-crd'] },
  // ── services and networking
  { id: 'netpol', domain: 'net', title: '필요한 길만 열기', minutes: 8, ns: 'bank', scene: { ns: 'bank', setup: j([space('bank'), dep('vault', 1, `${API}:1.4`), svc('vault', 80, 8080), dep('teller', 1, `${WEB}:1.1`), dep('guest', 1, `${WEB}:1.1`)]) },
    task: ['Namespace `bank`에 NetworkPolicy `vault`를 만드세요. `app=vault`인 Pod에는 `app=teller`인 Pod만, TCP 8080번으로만 들어올 수 있습니다.', '다른 Pod(`guest` 등)에서 `vault`로 가는 요청은 막혀야 합니다. `teller`와 `guest`로 들어오는 것은 막지 마세요.'],
    checks: [on('teller는 vault에 닿고 guest는 못 닿는다', (w) => { const t = podsOf(w, 'bank', 'teller').find(ready), g = podsOf(w, 'bank', 'guest').find(ready); return !!t && !!g && http(w, { pod: t }, 'http://vault/').ok && !http(w, { pod: g }, 'http://vault/').ok; }, (w) => { const t = podsOf(w, 'bank', 'teller').find(ready), g = podsOf(w, 'bank', 'guest').find(ready); return `teller → vault ${t && http(w, { pod: t }, 'http://vault/').ok ? '됨' : '안 됨'}, guest → vault ${g && http(w, { pod: g }, 'http://vault/').ok ? '됨' : '안 됨'}`; }),
      on('정책 vault가 teller에게 8080번만 연다', (w) => { const s = get(w, 'networkpolicies', 'bank', 'vault')?.spec; return !!s && matchSelector(s.podSelector ?? {}, { app: 'vault' }) && !tooWide(w); }, (w) => (get(w, 'networkpolicies', 'bank', 'vault') ? tooWide(w) || '대상이 다릅니다' : 'NetworkPolicy vault가 없습니다')), keep('teller와 guest는 서로 닿고, vault가 나가는 길도 그대로다', (w) => { const t = podsOf(w, 'bank', 'teller').find(ready), g = podsOf(w, 'bank', 'guest').find(ready), v = podsOf(w, 'bank', 'vault').find(ready); return !!t && !!g && !!v && tcp(w, { pod: t }, g.status.podIP, 8080).ok && tcp(w, { pod: g }, t.status.podIP, 8080).ok && tcp(w, { pod: v }, g.status.podIP, 8080).ok; })],
    solve: [file(`apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: vault, namespace: bank }
spec:
  podSelector: { matchLabels: { app: vault } }
  policyTypes: [Ingress]
  ingress:
  - from: [{ podSelector: { matchLabels: { app: teller } } }]
    ports: [{ protocol: TCP, port: 8080 }]`)], why: '정책이 고른 Pod는 허락한 것만 받습니다. 따로 막는 정책이 필요 없습니다. 포트에는 Service의 80이 아니라 Pod의 8080을 적습니다. from과 ports를 다른 항목(-)으로 나누면 "teller 전부 또는 8080 전부"가 되어 버립니다.', refs: ['k8s-netpol'] },
  { id: 'ingress', domain: 'net', title: '주소 하나로 두 앱 열기', minutes: 7, ns: 'mall', scene: { ns: 'mall', ingress: true, setup: j([space('mall'), dep('home', 2, `${WEB}:1.1`), svc('home', 80, 8080), dep('order', 2, `${API}:1.4`), svc('order', 8000, 8080)]) },
    task: ['Namespace `mall`에 Ingress `mall`을 만드세요. IngressClass는 클러스터에 있는 것을 씁니다.', '호스트 `mall.kac.local`에서 `/order`로 시작하는 주소는 Service `order`의 8000번으로, 나머지는 Service `home`의 80번으로 보냅니다. 두 경로 모두 pathType은 Prefix입니다.'],
    checks: [on('Ingress mall의 규칙이 맞다', (w) => { const s = get(w, 'ingresses', 'mall', 'mall')?.spec, r = (s?.rules ?? []).filter((x: any) => x.host === 'mall.kac.local').flatMap((x: any) => x.http?.paths ?? []), tidy = (p: string) => p.replace(/\/+$/, ''), goes = (x: any) => `${x.backend.service?.name}:${x.backend.service?.port?.number}`; return ['/order', ''].every((p) => r.some((x: any) => tidy(x.path ?? '/') === p && x.pathType === 'Prefix')) && r.every((x: any) => goes(x) === (/^\/order(\/|$)/.test(x.path ?? '/') ? 'order:8000' : 'home:80')); }, (w) => { const s = get(w, 'ingresses', 'mall', 'mall')?.spec; return s ? `규칙: ${(s.rules ?? []).flatMap((r: any) => (r.http?.paths ?? []).map((p: any) => `${r.host ?? '*'}${p.path}→${p.backend.service?.name}:${p.backend.service?.port?.number}`)).join(', ')}` : 'Ingress mall이 없습니다'; }),
      on('컨트롤러가 이 Ingress를 맡았다', (w) => { const s = get(w, 'ingresses', 'mall', 'mall')?.spec; return !!s && !!get(w, 'ingressclasses', null, s.ingressClassName ?? ''); }, (w) => `ingressClassName ${get(w, 'ingresses', 'mall', 'mall')?.spec.ingressClassName ?? '없음'}. kubectl get ingressclass로 확인하세요`)],
    solve: ['kubectl create ingress mall -n mall --class=traefik --rule="mall.kac.local/order*=order:8000" --rule="mall.kac.local/*=home:80"'], other: [file(`apiVersion: networking.k8s.io/v1
kind: Ingress
metadata: { name: mall, namespace: mall }
spec:
  ingressClassName: traefik
  rules:
  - host: mall.kac.local
    http:
      paths:
      - { path: /order, pathType: Prefix, backend: { service: { name: order, port: { number: 8000 } } } }
      - { path: /, pathType: Prefix, backend: { service: { name: home, port: { number: 80 } } } }`)], why: 'kubectl create ingress에서 경로 끝의 *는 pathType Prefix라는 뜻입니다. 빼면 Exact가 됩니다. 더 긴 경로가 먼저 맞으므로 적는 순서는 상관없습니다.', refs: ['k8s-ingress'], wait: 15 },
  { id: 'gateway', domain: 'net', title: 'Gateway API로 조금씩 옮기기', minutes: 9, ns: 'port', scene: { ns: 'port', ingress: true, gateway: true, setup: j([space('port'), dep('ship-v1', 2, `${WEB}:1.0`), svc('ship-v1', 80, 8080), dep('ship-v2', 1, `${WEB}:2.0`), svc('ship-v2', 80, 8080)]) },
    task: ['Namespace `port`에 Gateway `harbor`를 만드세요: 클러스터에 있는 GatewayClass를 쓰고, listener `http`가 80번 포트에서 HTTP를 받습니다.', 'HTTPRoute `ship`을 만들어 호스트 `ship.kac.local`의 요청을 90은 `ship-v1`, 10은 `ship-v2`로 나누세요. 두 Service 모두 80번 포트입니다.'],
    checks: [on('Gateway harbor가 80번에서 HTTP를 받는다', (w) => { const g = get(w, 'gateways', 'port', 'harbor')?.spec; return !!g && !!get(w, 'gatewayclasses', null, g.gatewayClassName) && g.listeners?.some((l: any) => l.name === 'http' && l.port === 80 && l.protocol === 'HTTP'); }, (w) => (get(w, 'gateways', 'port', 'harbor') ? 'gatewayClassName이나 listener가 다릅니다' : 'Gateway harbor가 없습니다')),
      on('HTTPRoute ship이 harbor에 붙어 90 대 10으로 나눈다', (w) => { const o = get(w, 'httproutes', 'port', 'ship'), r = o?.spec, all = (x: any) => !x.matches?.length || x.matches.some((m: any) => (m.path?.value ?? '/') === '/' && m.path?.type !== 'Exact' && !m.headers?.length && !m.method && !m.queryParams?.length), split = (x: any) => { const wt = (n: string) => (x.backendRefs ?? []).filter((y: any) => y.name === n && y.port === 80 && (y.namespace ?? 'port') === 'port').reduce((s: number, y: any) => s + (y.weight ?? 1), 0), sum = (x.backendRefs ?? []).reduce((s: number, y: any) => s + (y.weight ?? 1), 0); return wt('ship-v2') > 0 && wt('ship-v1') === 9 * wt('ship-v2') && sum === 10 * wt('ship-v2'); };
        return !!r && r.hostnames?.join() === 'ship.kac.local' && (r.rules ?? []).some(all) && r.rules.every(split) && (o.status?.parents ?? []).some((p: any) => p.parentRef.name === 'harbor' && (p.parentRef.namespace ?? 'port') === 'port' && (p.parentRef.sectionName ?? 'http') === 'http' && p.conditions.some((c: any) => c.type === 'Accepted' && c.status === 'True')); }, (w) => (get(w, 'httproutes', 'port', 'ship') ? 'parentRefs, hostnames, 경로, 무게(weight)나 포트가 다릅니다. Gateway가 이 호스트를 받는지도 보세요' : 'HTTPRoute ship이 없습니다'))],
    solve: [file(`apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata: { name: harbor, namespace: port }
spec:
  gatewayClassName: traefik
  listeners: [{ name: http, port: 80, protocol: HTTP }]
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata: { name: ship, namespace: port }
spec:
  parentRefs: [{ name: harbor }]
  hostnames: [ship.kac.local]
  rules:
  - backendRefs:
    - { name: ship-v1, port: 80, weight: 90 }
    - { name: ship-v2, port: 80, weight: 10 }`)], why: '문(Gateway)과 길(HTTPRoute)이 나뉘어 있어, 길이 parentRefs로 어느 문에 붙을지 말해야 합니다. weight는 퍼센트가 아니라 비율이라 9와 1도 같은 뜻입니다.', refs: ['k8s-gateway'], wait: 15 },
  { id: 'nodeport', domain: 'net', title: '밖에 문을 내고 이름으로 찾기', minutes: 6, ns: 'radio', scene: { ns: 'radio', setup: j([space('radio'), dep('tuner', 2, 'nginx:1.27')]) },
    task: ['Namespace `radio`의 Deployment `tuner`를 Service `tuner`로 여세요: 종류 NodePort, Service 포트 8080, 컨테이너 포트 80, 노드 포트 30080.', '다른 Namespace에서도 통하는 이 Service의 전체 DNS 이름을 `~/dns.txt`에 한 줄로 적으세요.', '뒤에 있는 Pod의 IP를 한 줄에 하나씩 `~/ips.txt`에 적으세요.'],
    checks: [on('노드의 30080번으로 tuner가 답한다', (w) => { const s = get(w, 'services', 'radio', 'tuner')?.spec; return s?.type === 'NodePort' && s.ports.some((p: any) => p.port === 8080 && p.nodePort === 30080) && http(w, { node: 'worker-1' }, 'http://192.168.56.11:30080/').ok; }, (w) => { const s = get(w, 'services', 'radio', 'tuner')?.spec; return s ? `종류 ${s.type}, 포트 ${s.ports.map((p: any) => `${p.port}→${p.targetPort ?? p.port}, 노드 ${p.nodePort ?? '없음'}`).join()}` : 'Service tuner가 없습니다'; }),
      on('~/dns.txt가 맞다', (w) => /^tuner\.radio\.svc\.cluster\.local\.?$/.test(text(w, 'dns.txt')), wrote('dns.txt')), on('~/ips.txt가 맞다', (w) => { const ips = podsOf(w, 'radio', 'tuner').filter(ready).map((p) => p.status.podIP).sort().join(); return !!ips && text(w, 'ips.txt').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).sort().join() === ips; }, wrote('ips.txt'))],
    solve: [file(`apiVersion: v1
kind: Service
metadata: { name: tuner, namespace: radio }
spec:
  type: NodePort
  selector: { app: tuner }
  ports: [{ port: 8080, targetPort: 80, nodePort: 30080 }]`), 'echo tuner.radio.svc.cluster.local > dns.txt', "kubectl get pods -n radio -l app=tuner -o jsonpath='{range .items[*]}{.status.podIP}{\"\\n\"}{end}' > ips.txt"],
    other: ['kubectl expose deploy tuner -n radio --type=NodePort --port=8080 --target-port=80', `kubectl patch svc tuner -n radio --type=json -p '[{"op":"replace","path":"/spec/ports/0/nodePort","value":30080}]'`, 'echo tuner.radio.svc.cluster.local > dns.txt', "kubectl get pods -n radio -l app=tuner -o custom-columns=IP:.status.podIP --no-headers > ips.txt"], why: 'kubectl expose에는 노드 포트를 정하는 옵션이 없습니다. 만든 뒤 고치거나 YAML로 씁니다. 전체 이름은 <Service>.<Namespace>.svc.cluster.local입니다.', refs: ['k8s-service', 'k8s-dns'] },
  // ── troubleshooting
  { id: 'node', domain: 'trouble', title: 'NotReady인 노드 되살리기', minutes: 7, ns: 'default', scene: { then: (w) => { run(w, 'ssh worker-2', "sudo sed -i 's#/etc/kubernetes/pki/ca.crt#/etc/kubernetes/pki/ca.pem#' /var/lib/kubelet/config.yaml", 'sudo systemctl disable --now kubelet', 'exit'); }, after: 25 },
    task: ['노드 `worker-2`가 NotReady입니다. 원인을 찾아 고치세요. `ssh worker-2`로 접속할 수 있습니다.', '노드를 다시 부팅해도 고친 상태가 이어져야 합니다.'],
    checks: [on('worker-2가 Ready이고 Pod를 받는다', (w) => open(w), (w) => (cond(get(w, 'nodes', null, 'worker-2') ?? {}, 'Ready')?.status === 'True' ? '아직 SchedulingDisabled입니다' : w.hosts['worker-2'].kubelet ? 'kubelet은 켜졌지만 오류로 끝납니다. journalctl -u kubelet을 보세요' : 'kubelet이 꺼져 있습니다')), on('부팅할 때 kubelet이 켜진다', (w) => w.hosts['worker-2'].enabled, () => 'kubelet이 disabled입니다'), keep('노드를 지우지 않았다', (w) => !!get(w, 'nodes', null, 'worker-2'))],
    solve: ['ssh worker-2', 'sudo systemctl enable --now kubelet', 'sudo journalctl -u kubelet', "sudo sed -i 's#ca.pem#ca.crt#' /var/lib/kubelet/config.yaml", 'sudo systemctl restart kubelet', 'exit'], why: '문제가 두 겹이었습니다. kubelet이 꺼져 있었고, 켜 보니 설정이 없는 인증서 파일을 가리켰습니다. systemctl status → journalctl -u kubelet 순서로 보면 드러납니다. 켤 때는 enable까지 합니다.', refs: ['k8s-debug-cluster'], wait: 30 },
  { id: 'control', domain: 'trouble', title: '늘어나지 않는 Deployment', minutes: 7, ns: 'garden', scene: { ns: 'garden', setup: j([space('garden'), dep('rose', 1, 'nginx:1.27')]), then: (w) => { run(w, 'ssh cp-1', "sudo sed -i 's#kubeconfig=/etc/kubernetes/controller-manager.conf#kubeconfig=/etc/kubernetes/controller.conf#' /etc/kubernetes/manifests/kube-controller-manager.yaml", 'exit'); }, after: 20 },
    task: ['Namespace `garden`의 Deployment `rose`를 3으로 늘려도 Pod가 생기지 않습니다. 클러스터의 원인을 찾아 고치세요.', '`rose` 3개가 모두 돌게 하세요. Pod를 손으로 만들지 마세요.'],
    checks: [on('kube-controller-manager가 돌고 있다', (w) => ready(get(w, 'pods', 'kube-system', 'kube-controller-manager-cp-1')), (w) => `상태 ${get(w, 'pods', 'kube-system', 'kube-controller-manager-cp-1')?.status?.containerStatuses?.[0]?.state?.waiting?.reason ?? '돌지 않음'}`), on('rose가 3개 돈다', (w) => full(w, 'garden', 'rose', 3) && podsOf(w, 'garden').every((p) => p.metadata.ownerReferences?.length), (w) => count(w, 'garden', 'rose'))],
    solve: ['kubectl scale deploy rose -n garden --replicas=3', 'kubectl get pods -n kube-system', 'ssh cp-1', "sudo sed -i 's#/etc/kubernetes/controller.conf#/etc/kubernetes/controller-manager.conf#' /etc/kubernetes/manifests/kube-controller-manager.yaml", 'exit'], why: 'Deployment를 보고 ReplicaSet과 Pod를 만드는 것은 kube-controller-manager입니다. 이것이 멈추면 API는 명령을 받아 주지만 아무 일도 일어나지 않습니다. static Pod이므로 cp-1의 manifests 파일을 고칩니다.', refs: ['k8s-debug-cluster'], wait: 60 },
  { id: 'broken-svc', domain: 'trouble', title: '닿지 않는 Service', minutes: 6, ns: 'post', scene: { ns: 'post', setup: j([space('post'), dep('mail', 2, `${API}:1.4`, { readinessProbe: probe('/ready') }), svc('mail', 80, 80, { app: 'mail', tier: 'backend' }), dep('client', 1, `${WEB}:1.1`)]) },
    task: ['Namespace `post`에서 `client`가 `http://mail`을 부르면 실패합니다. Service `mail`을 고쳐 답을 받게 하세요.', 'Deployment `mail`은 바꾸지 마세요.'],
    checks: [on('client가 http://mail의 답을 받는다', (w) => { const c = podsOf(w, 'post', 'client').find(ready); return !!c && http(w, { pod: c }, 'http://mail/').ok && Object.entries(get(w, 'services', 'post', 'mail')!.spec.selector ?? {}).every(([k, v]) => ({ app: 'mail' } as Record<string, string>)[k] === v); }, (w) => { const s = get(w, 'services', 'post', 'mail')?.spec; return s ? `selector ${JSON.stringify(s.selector)}, targetPort ${s.ports[0].targetPort}` : 'Service mail이 없습니다'; }), keep('Deployment mail은 그대로다', (w) => { const d = get(w, 'deployments', 'post', 'mail'); const c = d?.spec.template.spec.containers[0]; return d?.metadata.generation === 1 && d.spec.replicas === 2 && JSON.stringify(d.spec.template.metadata.labels) === '{"app":"mail"}' && c.image === `${API}:1.4` && c.readinessProbe?.httpGet?.path === '/ready'; })],
    solve: ['kubectl get pods -n post --show-labels', 'kubectl set selector svc/mail -n post app=mail', `kubectl patch svc mail -n post --type=json -p '[{"op":"replace","path":"/spec/ports/0/targetPort","value":8080}]'`], other: ['kubectl delete svc mail -n post', 'kubectl expose deploy mail -n post --port=80 --target-port=8080'], why: '두 곳이 틀렸습니다. selector에 Pod에 없는 이름표(tier=backend)가 있었고, targetPort도 앱이 듣는 8080이 아니었습니다. 하나만 고치면 증상은 똑같이 "거절"이라 헛고친 것처럼 보입니다. 한 겹이 풀렸는지는 EndpointSlice로 봅니다. 비어 있다가 주소 두 개가 생깁니다.', refs: ['k8s-debug-service'] },
  { id: 'logs', domain: 'trouble', title: '로그에서 까닭 찾기', minutes: 5, ns: 'studio', scene: { ns: 'studio', setup: j([space('studio'), dep('mixer', 1, `${API}:1.4`, { env: [{ name: 'DB_HOST', value: 'tape' }, { name: 'DB_PASSWORD', value: 'x' }] })]), settle: 40 },
    task: ['Namespace `studio`의 Pod `mixer-…`가 다시 시작하기를 되풀이합니다. 바로 앞에 끝난 컨테이너의 로그를 `~/mixer.log`에 저장하세요.', '앱이 찾지 못하는 Service의 이름만 `~/missing.txt`에 적으세요.', '그 Service와 뒤의 데이터베이스를 만들 필요는 없습니다.'],
    checks: [on('~/mixer.log에 앞 컨테이너의 로그가 있다', (w) => /^(\S+ )?shop-api: cannot connect to database: dial tcp: lookup tape on 10\.96\.0\.10:53: no such host$/m.test(text(w, 'mixer.log')), wrote('mixer.log')), on('~/missing.txt가 맞다', (w) => /^tape(\.studio(\.svc(\.cluster\.local)?)?)?$/.test(text(w, 'missing.txt')), wrote('missing.txt'))],
    solve: ['kubectl logs deploy/mixer -n studio --previous > mixer.log || kubectl logs deploy/mixer -n studio > mixer.log', 'cat mixer.log', 'echo tape > missing.txt'], other: ['kubectl logs deploy/mixer -n studio > mixer.log', 'echo tape > missing.txt'], why: '다시 시작한 컨테이너의 까닭은 --previous(-p)로 봅니다. 지금 컨테이너의 로그는 막 켜져서 비어 있을 때가 많습니다. 진짜 클러스터에서 STATUS가 Error라면 방금 끝난 컨테이너가 아직 "지금 컨테이너"입니다. 이때 --previous는 그보다 앞의 것을 찾다가, 이미 치워졌으면 unable to retrieve container logs라고 합니다. 그러면 --previous를 빼고 읽습니다.', refs: ['k8s-debug-pods'] },
  { id: 'top', domain: 'trouble', title: '누가 많이 쓰나', minutes: 4, ns: 'lab', scene: { ns: 'lab', setup: j([space('lab'), space('lab-two'), dep('mouse', 1, 'nginx:1.27', {}, {}), dep('hamster', 1, 'polinux/stress', { command: ['stress'], args: ['--cpu', '1'], resources: { limits: { cpu: '400m' } } }), { ...dep('rabbit', 1, `${API}:1.4`), metadata: { name: 'rabbit', namespace: 'lab-two' } }].map((o: any) => ({ ...o, metadata: { ...o.metadata, ...(o.spec ? { labels: { study: 'cpu' } } : {}) }, ...(o.spec ? { spec: { ...o.spec, template: { ...o.spec.template, metadata: { labels: { ...o.spec.template.metadata.labels, study: 'cpu' } } } } } : {}) }))), settle: 40 },
    task: ['모든 Namespace에서 이름표가 `study=cpu`인 Pod 가운데 지금 CPU를 가장 많이 쓰는 Pod의 이름을 `~/busy.txt`에 적으세요.', '메모리를 가장 많이 쓰는 노드의 이름을 `~/node.txt`에 적으세요.'],
    checks: [on('~/busy.txt가 맞다', (w) => { const p = podsOf(w, 'lab', 'hamster')[0]; return !!p && text(w, 'busy.txt') === p.metadata.name; }, wrote('busy.txt')), on('~/node.txt가 맞다', (w) => { const l = enter({ ...copy(w), at: 'desk' }, 'kubectl top nodes --no-headers').out.trim().split('\n').map((x) => x.split(/\s+/)); const most = l.sort((a, b) => parseInt(b[3]) - parseInt(a[3]))[0]; return !!most?.[0] && text(w, 'node.txt') === most[0]; }, wrote('node.txt'))],
    solve: ['kubectl top pods -A -l study=cpu --sort-by=cpu', "kubectl top pods -A -l study=cpu --sort-by=cpu --no-headers | head -1 | awk '{print $2}' > busy.txt", "kubectl top nodes --sort-by=memory --no-headers | head -1 | awk '{print $1}' > node.txt"], why: 'kubectl top은 metrics-server가 있어야 답합니다. -A를 쓰면 첫 칸이 Namespace라서 이름은 둘째 칸입니다. 지금 쓰는 양(top)과 예약한 양(requests)은 다른 숫자입니다.', refs: ['k8s-metrics'] },
  { id: 'config', domain: 'trouble', title: '시작하지 못하는 앱', minutes: 7, ns: 'press', scene: { ns: 'press', setup: j([space('press'), { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'paper' }, data: { 'app.yaml': 'port: 8080\ntitle: morning\n' } }, dep('print', 2, `${API}:1.4`, { env: [{ name: 'CONFIG_FILE', value: '/etc/print/app.yaml' }], volumeMounts: [{ name: 'conf', mountPath: '/etc/print' }], resources: { requests: { memory: '32Mi' }, limits: { memory: '48Mi' } }, readinessProbe: probe('/ready') }, { volumes: [{ name: 'conf', configMap: { name: 'papers' } }] })]), settle: 30 },
    task: ['Namespace `press`의 Deployment `print`가 뜨지 않습니다. 원인을 모두 찾아 고쳐 2개가 계속 돌게 하세요.', 'ConfigMap `paper`의 내용은 바꾸지 마세요. 메모리 한도는 없애지 말고 128Mi 이상 256Mi 이하로 하세요.'],
    checks: [on('print 2개가 paper의 설정으로 준비됐다', (w) => full(w, 'press', 'print', 2) && podsOf(w, 'press', 'print').every((p) => { const v = p.spec.volumes?.find((x: any) => x.configMap?.name === 'paper' || x.projected?.sources?.some((s: any) => s.configMap?.name === 'paper')), c = p.spec.containers[0]; return !!v && c.volumeMounts?.some((m: any) => m.name === v.name) && c.env?.some((e: any) => e.name === 'CONFIG_FILE'); }), (w) => count(w, 'press', 'print')), on('메모리 한도가 128Mi 이상 256Mi 이하다', (w) => { const m = parseQuantity(get(w, 'deployments', 'press', 'print')?.spec.template.spec.containers[0].resources?.limits?.memory); return m >= 128 * 1024 ** 2 && m <= 256 * 1024 ** 2; }, (w) => `한도 ${get(w, 'deployments', 'press', 'print')?.spec.template.spec.containers[0].resources?.limits?.memory ?? '없음'}. 앱은 90Mi쯤 씁니다`), keep('ConfigMap paper는 그대로다', (w) => { const c = get(w, 'configmaps', 'press', 'paper'); return JSON.stringify(c?.data) === JSON.stringify({ 'app.yaml': 'port: 8080\ntitle: morning\n' }) && !c!.binaryData; })],
    solve: [`kubectl patch deploy print -n press --type=json -p '[{"op":"replace","path":"/spec/template/spec/volumes/0/configMap/name","value":"paper"}]'`, 'kubectl set resources deploy/print -n press --limits=memory=256Mi --requests=memory=128Mi'], other: [`kubectl get deploy print -n press -o yaml | sed -e 's/name: papers/name: paper/' -e 's/memory: 48Mi/memory: 256Mi/' | kubectl apply -f -`], why: '먼저 describe pod의 FailedMount가 없는 ConfigMap papers를 말합니다. 고치면 이번에는 OOMKilled가 나옵니다. 앞의 문제가 뒤의 문제를 가리고 있었습니다. 고친 뒤에도 1분쯤 지켜보세요.', refs: ['k8s-debug-pods', 'k8s-configmap'], wait: 60 },
  { id: 'dns', domain: 'trouble', title: '이름으로만 안 되는 연결', minutes: 7, ns: 'river', scene: { ns: 'river', setup: j([space('river'), dep('boat', 1, `${WEB}:1.1`), dep('bridge', 1, `${WEB}:1.1`), svc('bridge', 80, 8080)]), then: (w) => { putDocs(w, j([{ apiVersion: 'networking.k8s.io/v1', kind: 'NetworkPolicy', metadata: { name: 'boat-out', namespace: 'river' }, spec: { podSelector: { matchLabels: { app: 'boat' } }, policyTypes: ['Egress'], egress: [{ to: [{ podSelector: { matchLabels: { app: 'bridge' } } }], ports: [{ protocol: 'TCP', port: 8080 }] }] } }])); }, after: 5 },
    task: ['Namespace `river`의 `boat`가 `http://bridge`를 부르면 이름을 찾지 못합니다. Service의 IP로는 됩니다. 원인을 찾아 고치세요.', '`boat`가 나갈 수 있는 곳은 지금 허락된 곳과 클러스터의 DNS(53번, UDP와 TCP)뿐이어야 합니다.'],
    checks: [on('boat가 http://bridge의 답을 받는다', (w) => { const p = podsOf(w, 'river', 'boat').find(ready); return !!p && http(w, { pod: p }, 'http://bridge/').ok; }, (w) => { const p = podsOf(w, 'river', 'boat').find(ready); return p ? http(w, { pod: p }, 'http://bridge/').text : 'boat가 돌고 있지 않습니다'; }),
      on('DNS는 UDP와 TCP 53번이 모두 열렸다', (w) => { const p = podsOf(w, 'river', 'boat').find(ready), dns = podsOf(w, 'kube-system').filter((x) => x.metadata.labels?.['k8s-app'] === 'kube-dns'); return !!p && dns.length > 0 && dns.every((d) => passes(w, p, d, 53, 'UDP') && passes(w, p, d, 53, 'TCP')); }, () => 'UDP 53과 TCP 53 가운데 빠진 것이 있습니다'),
      keep('다른 곳으로 나가는 길은 막혀 있다', (w) => { const p = podsOf(w, 'river', 'boat').find(ready), b = podsOf(w, 'river', 'bridge')[0]; return !!p && !!b && !tcp(w, { pod: p }, '192.168.56.10', 6443).ok && doors(w).every(([port, proto]) => (passes(w, p, b, port, proto) === (port === 8080 && proto === 'TCP')) && podsOf(w, 'kube-system').every((d) => port === 53 || !passes(w, p, d, port, proto)) && peers(w).every((x) => (x.metadata.namespace === 'river' && x.metadata.labels.app === 'bridge') || (x.metadata.namespace === 'kube-system' && port === 53) || !passes(w, p, x, port, proto))); }, () => '필요 없는 길까지 열렸습니다')],
    solve: ['kubectl get networkpolicy -n river -o yaml', file(`apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: { name: boat-dns, namespace: river }
spec:
  podSelector: { matchLabels: { app: boat } }
  policyTypes: [Egress]
  egress:
  - to:
    - namespaceSelector: { matchLabels: { kubernetes.io/metadata.name: kube-system } }
      podSelector: { matchLabels: { k8s-app: kube-dns } }
    ports: [{ protocol: UDP, port: 53 }, { protocol: TCP, port: 53 }]`)], why: '나가는 길을 막는 정책을 켜면 DNS도 함께 막힙니다. IP로는 되고 이름으로만 안 되면 DNS 길을 의심하세요. 정책은 더해지므로 DNS만 허락하는 정책을 하나 더 두면 됩니다.', refs: ['k8s-netpol', 'k8s-dns'] },
];

// ── marking
export const problemOf = (id: string) => PROBLEMS.find((p) => p.id === id);
export type Mark = { share: number; rows: { text: string; ok: boolean; keep: boolean; seen: string }[] };
/** Mark a copy after settling. The timed paper, practice room and course share this clock. */
export const SETTLE = 20;
export function judge(p: Problem, b: Bench): Mark {
  const w = copy(b.w);
  pass(w, SETTLE);
  return mark(p, w);
}

/** What part of a problem is right. A thing that must stay whole earns nothing, but breaking it costs one step. */
export function mark(p: Problem, w: World): Mark {
  const rows = p.checks.map((c) => { let ok = false; try { ok = !!c.ok(w); } catch { /* an object of an odd shape is not the wanted one */ } let seen = ''; if (!ok) try { seen = c.seen?.(w) ?? ''; } catch { /* nothing to say */ } return { text: c.text, ok, keep: !!c.keep, seen }; });
  const todo = rows.filter((r) => !r.keep), right = todo.filter((r) => r.ok).length - rows.filter((r) => r.keep && !r.ok).length;
  return { share: Math.max(0, right) / todo.length, rows };
}
/** Each domain counts by its share of the curriculum, however many of its problems are in the set. */
export function total(marks: { id: string; share: number }[]): { score: number; domains: { id: Domain; name: string; weight: number; share: number; n: number }[] } {
  const domains = (Object.keys(DOMAINS) as Domain[]).map((id) => { const l = marks.filter((m) => problemOf(m.id)?.domain === id); return { id, name: DOMAINS[id][0], weight: DOMAINS[id][1], share: l.length ? l.reduce((s, m) => s + m.share, 0) / l.length : 0, n: l.length }; }).filter((d) => d.n);
  const all = domains.reduce((s, d) => s + d.weight, 0); return { score: all ? Math.round(domains.reduce((s, d) => s + d.weight * d.share, 0) / all * 100) : 0, domains };
}
/** 66 is the pass mark the Linux Foundation gives for the CKA (FAQ, read 2026-12-24). */
export const PASS = 66;
export const EXAMS = { full: { title: '모의시험', minutes: 120, take: { storage: 2, trouble: 5, work: 2, cluster: 4, net: 3 } }, short: { title: '짧은 모의시험', minutes: 50, take: { storage: 1, trouble: 2, work: 1, cluster: 2, net: 1 } } } as const;
export type ExamKind = keyof typeof EXAMS;
/** The problems of one sitting: the same seed gives the same paper. */
export function paper(kind: ExamKind, seed: number): string[] {
  let a = (seed * 2654435761) >>> 0; const next = () => { a = (Math.imul(a ^ (a >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0; return a / 4294967296; }, mix = <T,>(l: T[]) => { const o = [...l]; for (let i = o.length - 1; i > 0; i--) { const k = Math.floor(next() * (i + 1)); [o[i], o[k]] = [o[k], o[i]]; } return o; };
  return mix((Object.entries(EXAMS[kind].take) as [Domain, number][]).flatMap(([d, n]) => mix(PROBLEMS.filter((p) => p.domain === d)).slice(0, n))).map((p) => p.id);
}
export const startProblem = (id: string): Bench => createBench({ scene: { seed: 7, ...problemOf(id)!.scene } });
