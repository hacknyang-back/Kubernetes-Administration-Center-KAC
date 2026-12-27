// What still keeps a lesson step from passing, read from the lab's state — shown when "보여 주기" cannot move the lesson on.
import { depPods, readyCount, type SimState, type Preset } from './sim.ts';
import { evaluateFlows, type NetpolLab } from './netpol-lab.ts';
import { PROBES, probeResult, type RbacLab } from './rbac.ts';
import type { StorageState } from './storage-sim.ts';
import type { EngineId, LessonPreset } from './lessons.ts';
import type { Bench } from './kube/bench.ts';
import { at as clock } from './kube/world.ts';
import { diagnose } from './diagnose.ts';
import { normalizeEvent } from './events.ts';

function cluster(st: SimState, preset: Preset): string[] {
  const d = st.deployments[0], o: string[] = [], want = preset.replicas ?? 3; const pods = depPods(st), pending = pods.find((p) => !p.node);
  if (readyCount(st) !== d.replicas) o.push(`Ready가 ${readyCount(st)}/${d.replicas}개입니다`);
  if (pending?.lastSchedMsg) o.push(`Pending Pod: ${pending.lastSchedMsg}`);
  const broken = pods.find((p) => /BackOff|ErrImage/.test(p.status)); if (broken) o.push(`${broken.status}: 이미지 ${broken.image}`);
  if (d.replicas !== want) o.push(`replicas가 ${d.replicas}입니다 (이 수업은 ${want}개로 시작)`);
  if (d.image !== (preset.image ?? 'nginx:1.27')) o.push(`Deployment 이미지가 ${d.image}입니다`);
  if (Object.keys(d.nodeSelector).length) o.push(`nodeSelector ${JSON.stringify(d.nodeSelector)}가 갈 수 있는 노드를 줄입니다`);
  if (d.tolerations.length) o.push('Pod 템플릿에 toleration이 있어 taint를 견딥니다');
  if (st.services[0].selector.app !== 'web') o.push(`Service selector가 app=${st.services[0].selector.app}입니다`);
  for (const n of st.nodes) {
    if (!n.ready) o.push(`${n.name}이 꺼져 있습니다`);
    const held = pods.filter((p) => p.node === n.name).length;
    if (n.unschedulable) o.push(`${n.name}이 cordon 상태입니다${held ? ` — ${n.name}에 Pod ${held}개가 남아 있습니다 (cordon은 Pod를 내보내지 않습니다)` : ''}`);
    const t = n.taints.filter((x) => !x.key.includes('kubernetes.io/')); if (t.length) o.push(`${n.name}에 taint ${t.map((x) => `${x.key}:${x.effect}`).join(', ')}가 있습니다`);
  }
  const workers = st.nodes.length - 1, had = preset.workers ?? 3; if (workers !== had) o.push(`워커가 ${workers}대입니다 (이 수업은 ${had}대로 시작)`);
  if (st.draining.length) o.push(`drain이 끝나지 않았습니다: ${st.draining.join(', ')}`);
  if (st.pdb) o.push(`PDB minAvailable=${st.pdb.minAvailable}가 축출을 제한합니다`);
  if (st.hpa) o.push(`HPA가 replicas를 ${st.hpa.min}~${st.hpa.max} 사이로 정합니다 (부하 ${st.load} req/s)`);
  return o;
}

function storage(st: StorageState): string[] {
  const last = (object: string) => st.log.findLast((e) => e.object === object && e.actor !== 'user')?.message;
  return [
    ...st.pvcs.filter((c) => c.phase === 'Pending' || c.deleting).map((c) => `PVC ${c.name}: ${c.deleting ? '삭제 중' : 'Pending'} — ${last(`PersistentVolumeClaim/${c.name}`) ?? '아직 처리 전'}`),
    ...st.pods.filter((p) => p.status !== 'Running').map((p) => `Pod ${p.name}: ${p.status} — ${last(`Pod/${p.name}`) ?? '아직 처리 전'}`),
    ...st.pvs.filter((v) => v.phase !== 'Bound').map((v) => `PV ${v.name}: ${v.phase} — 어떤 PVC와도 묶여 있지 않습니다`),
    ...st.pvcs.filter((c) => c.phase === 'Bound' && !c.deleting).map((c) => `PVC ${c.name}는 PV ${c.volume}를 씁니다`),
    ...(st.pvcs.length ? [] : ['PVC가 하나도 없습니다']), ...(st.pods.length ? [] : ['Pod가 하나도 없습니다']),
  ];
}

function kube({ w, missing }: Bench, home = 'default'): string[] {
  const at = w.at === 'desk' ? [] : [w.at.startsWith('pod:') ? '지금 컨테이너 안에 있습니다. exit로 나오세요' : `지금 노드 ${w.at}에 접속해 있습니다. exit로 나오면 책상으로 돌아옵니다`];
  const found = diagnose({ s: w.s, events: w.events.map(normalizeEvent), now: Date.parse(clock(w.t)) }).filter((f) => f.severity !== 'info').slice(0, 4).map((f) => `${f.resource.kind} ${f.resource.name}: ${f.title}`);
  const gone = [...new Map(w.did.filter((d) => d.verb === 'delete').map((d) => [`${d.kind}/${d.ns ?? ''}/${d.name}`, d])).values()].filter((d) => !Object.values(w.s).some((l) => l.some((o) => o.kind === d.kind && o.metadata.name === d.name && o.metadata.namespace === d.ns))).slice(-3).map((d) => `${d.kind} ${d.name}을(를) 지웠습니다`);
  const none = (w.s.deployments ?? []).filter((d) => d.spec.replicas === 0).map((d) => `Deployment ${d.metadata.name}의 replicas가 0입니다`);
  return [...at, ...(w.ns !== home ? [`kubectl의 기본 Namespace가 ${w.ns}입니다 (이 수업은 ${home})`] : []), ...gone, ...none, ...found, ...(missing.length ? [`이 연습장이 지원하지 않는 것을 썼습니다: ${missing.at(-1)}`] : [])];
}

export function blockers(engine: EngineId, st: any, preset: Preset = {}): string[] {
  if (engine === 'cluster') return cluster(st, preset);
  if (engine === 'storage') return storage(st);
  if (engine === 'kube') return kube(st, (preset as LessonPreset).scene?.ns);
  const say = (label: string, allowed: boolean) => `${label}: 지금은 ${allowed ? '허용' : '거부'} (목표: ${allowed ? '거부' : '허용'})`;
  if (engine === 'netpol') return evaluateFlows(st as NetpolLab).filter((f) => f.allowed !== (f.want === 'allow')).map((f) => say(f.label, f.allowed));
  return PROBES.map((p) => ({ p, allowed: probeResult(st as RbacLab, p.id).allowed })).filter((x) => x.allowed !== (x.p.want === 'allow')).map(({ p, allowed }) => say(`${p.who} ${p.req.verb} ${p.req.resource}${p.req.subresource ? '/' + p.req.subresource : ''}${p.req.namespace ? ` (${p.req.namespace})` : ''}`, allowed));
}
