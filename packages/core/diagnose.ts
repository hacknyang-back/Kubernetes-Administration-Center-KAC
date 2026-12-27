// Diagnosis rules, transcribed from the official debug guides:
//  https://kubernetes.io/docs/tasks/debug/debug-application/debug-pods/
//  https://kubernetes.io/docs/tasks/debug/debug-application/debug-service/
//  https://kubernetes.io/docs/tasks/debug/debug-application/debug-running-pod/
//  https://kubernetes.io/docs/tasks/debug/debug-cluster/
// Every finding carries evidence (event text, condition, field). 'confirmed' only when the evidence
// states the cause directly; otherwise 'possible'. To add a rule, append to RULES.
import { podView as viewOf, parseQuantity, sumOf } from './podstatus.ts';
import { matchMap } from './selector.ts';
import { podRefs } from './graph.ts';
import { eventsFor, type KEvent } from './events.ts';
import { policiesFor } from './netpol.ts';

export type Evidence = { type: 'event' | 'condition' | 'field' | 'derived'; text: string; at?: string };
export type Finding = {
  rule: string; severity: 'err' | 'warn' | 'info'; certainty: 'confirmed' | 'possible';
  resource: { kind: string; namespace?: string; name: string };
  title: string; summary: string; evidence: Evidence[]; next: string[]; refs: string[];
};
export type Ctx = { s: Record<string, any[]>; events: KEvent[]; eventsUnread?: boolean; cni?: { name: string | null; policy: string }; /** when the lists were read (ms): tells a trouble that goes on from one that is over */ now?: number };
/** Ten rules look at every Pod. What kubectl would print about it is worked out once for one diagnosis, and not kept: the practice cluster changes its Pods in place. */
let views = new WeakMap<object, ReturnType<typeof viewOf>>();
const podView = (p: any) => { let v = views.get(p); if (!v) views.set(p, (v = viewOf(p))); return v; };
type Rule = { id: string; run: (c: Ctx) => Finding[] };

const EVENT_TTL_NOTE = '관련 이벤트 없음 — kube-apiserver 기본 --event-ttl(1시간)이 지나 만료되었을 수 있습니다.';
const ev = (c: Ctx, kind: string, o: any, re?: RegExp, last = 4): Evidence[] =>
  eventsFor(c.events, kind, o).filter((e) => !re || re.test(e.reason) || re.test(e.message)).slice(-last)
    .map((e) => ({ type: 'event' as const, text: `${e.type} ${e.reason}${e.count > 1 ? ` (x${e.count})` : ''}: ${e.message}`, at: e.last }));
const orTtl = (c: Ctx, list: Evidence[]): Evidence[] => list.length ? list : [{ type: 'derived', text: c.eventsUnread ? '이벤트를 읽지 못했습니다 (조회 권한 없음 등 · events not readable) — 이벤트 근거 없이 판단했습니다.' : EVENT_TTL_NOTE }];
/** The objects of one namespace. Rules ask per Service and per Pod, so a large list is split once, not searched each time. */
const split = new WeakMap<any[], Map<string, any[]>>();
const inNs = (list: any[] | undefined, ns: string): any[] => {
  if (!list) return []; const m = split.get(list) ?? Map.groupBy(list, (o) => o.metadata.namespace); split.set(list, m);
  return m.get(ns) ?? [];
};
const podR = (p: any) => ({ kind: 'Pod', namespace: p.metadata.namespace, name: p.metadata.name });
const k = (ns: string | undefined) => (ns ? ` -n ${ns}` : '');

/** Messages come from the cluster, and whoever makes a Pod chooses part of them. Searching a very long one would hold up all of KAC. */
const cut = (s: string) => s.slice(0, 4000);

/** Split a FailedScheduling message ("0/4 nodes are available: 1 node(s) had untolerated taint ..., 3 Insufficient cpu.") */
export function schedulingCauses(msg: string): { cause: string; text: string }[] {
  const body = cut(msg).replace(/^.*?nodes are available:\s*/, '').replace(/\s*preemption:.*$/, '').replace(/\.\s*$/, '');
  return body.split(/,\s*(?=\d+\s)/).map((part) => {
    const t = part.trim();
    const cause =
      /Too many pods/.test(t) ? '노드의 Pod 수 한도 도달 (allocatable pods)' :
      /Insufficient (cpu|memory|ephemeral-storage|pods|[\w./-]+)/.test(t) ? '자원 부족 (requests가 노드 allocatable을 넘음)' :
      /untolerated taint|had taint/.test(t) ? 'taint를 허용(toleration)하지 않음' :
      /didn't match Pod's node affinity\/selector|node\(s\) didn't match node selector/.test(t) ? 'nodeSelector / node affinity 불일치' :
      /pods? (anti-)?affinity/.test(t) ? 'Pod (anti-)affinity 조건 불만족' :
      /unbound immediate PersistentVolumeClaims|unbound PersistentVolumeClaims|persistentvolumeclaim .* not found/.test(t) ? 'PVC가 바인딩되지 않음' :
      /volume node affinity conflict|didn't match PersistentVolume's node affinity/.test(t) ? 'PV의 노드 affinity 충돌' :
      /were unschedulable/.test(t) ? '노드가 cordon(스케줄 불가) 상태' :
      /didn't have free ports/.test(t) ? 'hostPort 충돌' :
      /topology spread/.test(t) ? 'topologySpreadConstraints 불만족' : '기타';
    return { cause, text: t };
  }).filter((x) => x.text);
}

const EXIT: Record<number, string> = { 1: '애플리케이션 일반 오류', 2: '셸 사용 오류', 126: '실행 권한 없음', 127: '명령을 찾을 수 없음 (command/args 확인)', 128: '잘못된 exit 인자', 137: 'SIGKILL (128+9) — OOM 또는 강제 종료', 139: 'SIGSEGV (128+11) — 메모리 접근 오류', 143: 'SIGTERM (128+15) — 정상 종료 요청' };

const PULL: [RegExp, string][] = [
  [/toomanyrequests|too many requests|rate limit/i, '레지스트리 요청 한도 초과'],
  [/no match(ing manifest)? for (platform|\S+\/\S+)/i, '이 노드의 CPU 종류(플랫폼)용 이미지가 없음 (no image for this platform)'],
  [/may require (authorization|'docker login')/i, '레지스트리가 접근을 거절함 — 비공개 저장소의 인증이 없거나(imagePullSecrets) 저장소 이름이 틀림 (access denied)'],
  [/unauthorized|denied|authentication required|\b403\b/i, '레지스트리 인증 실패 (imagePullSecrets 확인)'],
  [/not found|manifest unknown|does not exist/i, '이미지 또는 태그가 레지스트리에 없음'],
  [/no such host|i\/o timeout|dial tcp|connection refused/i, '노드에서 레지스트리에 접근할 수 없음 (DNS/네트워크)'],
];

/** The text without the words that only name the image: a repository called "denied-page" is not a refusal. */
const withoutImage = (text: string, image: string) => {
  const names: string[] = [];
  const parts = image.replace(/@.*$/, '').replace(/:[^:/]*$/, '').split('/'); if (parts.length > 1 && /[.:]|^localhost$/.test(parts[0])) names.unshift(parts.shift()!); names.unshift(parts.join('/'));
  const hasName = (word: string, n: string) => { for (let i = n ? word.indexOf(n) : -1; i >= 0; i = word.indexOf(n, i + 1)) if (!/[\w.-]/.test(word[i - 1] ?? ' ') && !/[\w-]/.test(word[i + n.length] ?? ' ')) return true; return false; };
  return text.split('\n').map((l) => cut(l).split(/\s+/).filter((w) => !names.some((n) => hasName(w, n))).join(' ')).join('\n');
};

/** The kubelet forgets its back-off when a container has run for ten minutes, so a crash before that still counts. */
const LATELY = 10 * 60_000;
const lately = (c: Ctx, at?: string) => !!at && c.now !== undefined && c.now - Date.parse(at) < LATELY;
const over = (p: any) => ['Succeeded', 'Failed'].includes(p.status?.phase);
/** The kubelet starts nothing before all volumes are there, so a container that has got further says that an old FailedMount is over. */
const attached = (p: any) => { const c = (p.status?.conditions ?? []).find((x: any) => x.type === 'PodReadyToStartContainers')?.status; return c === 'True' || (c !== 'False' /* False: also after a restart of the node */ && podView(p).containers.some((ct) => ct.state === 'Running' || ct.state === 'Terminated' || ct.restartCount > 0 || (ct.state === 'Waiting' && !!ct.reason && !['ContainerCreating', 'PodInitializing'].includes(ct.reason)))); };
/** Why the controller could not make a Pod, in the words of the API server. */
const refused = (c: Ctx, kind: string, o: any) => ev(c, kind, o, /^FailedCreate$/, 1).filter((e) => c.now === undefined || !e.at || c.now - Date.parse(e.at) < RETRY); // an older one was followed by a success, or by another cause
/** In order: while a Pod with a lower number is there and not ready, that one is what the StatefulSet waits for, not the refusal of a later one. */
const waitsForOne = (c: Ctx, x: any, text: string) => {
  if (x.spec?.podManagementPolicy === 'Parallel') return false; const n = /create Pod \S+-(\d+) in/.exec(text)?.[1]; if (!c.s.pods || n === undefined) return (x.status?.readyReplicas ?? 0) < (x.status?.replicas ?? 0);
  return inNs(c.s.pods, x.metadata.namespace).some((p) => (p.metadata.ownerReferences ?? []).some((o: any) => o.kind === 'StatefulSet' && o.name === x.metadata.name) && +p.metadata.name.slice(x.metadata.name.length + 1) < +n && !(p.status?.conditions ?? []).some((y: any) => y.type === 'Ready' && y.status === 'True'));
};
/** A controller that is refused tries again after 1,000 s at the latest. */
const RETRY = 20 * 60_000;

export const RULES: Rule[] = [
  { id: 'pod-unschedulable', run: (c) => (c.s.pods ?? []).flatMap((p): Finding[] => {
    const cond = (p.status?.conditions ?? []).find((x: any) => x.type === 'PodScheduled' && x.status === 'False');
    if (!cond || p.status?.phase !== 'Pending') return [];
    if (cond.reason === 'SchedulingGated') return [{ rule: 'pod-gated', severity: 'info', certainty: 'confirmed', resource: podR(p), title: '스케줄링 게이트가 남아 있어 배치를 시작하지 않음 (SchedulingGated)',
      summary: `게이트 ${(p.spec?.schedulingGates ?? []).map((g: any) => g.name).join(', ')}를 건 컨트롤러가 지울 때까지 스케줄러가 이 Pod를 다루지 않습니다. 노드가 부족한 것이 아닙니다.`,
      evidence: [{ type: 'condition', text: `PodScheduled=False reason=${cond.reason}: ${cond.message ?? ''}`, at: cond.lastTransitionTime }], next: [`kubectl get pod ${p.metadata.name}${k(p.metadata.namespace)} -o jsonpath='{.spec.schedulingGates}'`], refs: ['k8s-debug-pods'] }];
    const msg = cond.message ?? '';
    const causes = schedulingCauses(msg);
    return [{ rule: 'pod-unschedulable', severity: 'err', certainty: msg ? 'confirmed' : 'possible', resource: podR(p),
      title: 'Pod를 배치할 노드가 없음 (Pending)', summary: causes.length ? `스케줄러가 밝힌 원인: ${[...new Set(causes.map((x) => x.cause))].join(', ')}` : '스케줄러 메시지가 없습니다.',
      evidence: [{ type: 'condition', text: `PodScheduled=False reason=${cond.reason}: ${msg}`, at: cond.lastTransitionTime }, ...causes.map((x) => ({ type: 'derived' as const, text: `${x.text} → ${x.cause}` })), ...ev(c, 'Pod', p, /FailedScheduling/)],
      next: [`kubectl describe pod ${p.metadata.name}${k(p.metadata.namespace)}`, 'kubectl describe nodes | grep -A5 "Allocated resources"', 'kubectl get nodes -o custom-columns=NAME:.metadata.name,TAINTS:.spec.taints'],
      refs: ['k8s-debug-pods', 'k8s-taints', 'k8s-assign-pod'] }];
  }) },

  { id: 'container-waiting', run: (c) => (c.s.pods ?? []).flatMap((p) => podView(p).containers.flatMap((ct): Finding[] => {
    const ns = p.metadata.namespace, name = p.metadata.name;
    if (ct.state !== 'Waiting' || !ct.reason) return [];
    const base = { resource: podR(p), refs: ['k8s-debug-pods'] as string[] };
    if (/ErrImagePull|ImagePullBackOff|InvalidImageName/.test(ct.reason)) {
      const others = [...(p.spec?.initContainers ?? []), ...(p.spec?.containers ?? [])].map((x: any) => x.image).filter((i: string) => i !== ct.image);
      const own = ev(c, 'Pod', p, /Failed|BackOff|pull/i, Infinity).filter((e) => !others.some((i) => e.text.includes(`"${i}"`))); // not the events of another container's image
      const all = withoutImage(own.map((e) => e.text).join('\n') + '\n' + (ct.message ?? ''), ct.image ?? '');
      // the order matters: a refusal and a missing platform also say "does not exist" / "not found"
      const sub = PULL.find(([re]) => re.test(all))?.[1] ?? (ct.reason === 'InvalidImageName' ? '이미지 이름 형식 오류' : null);
      const why = own.find((e) => PULL.find(([re]) => re.test(withoutImage(e.text, ct.image ?? '')))?.[1] === sub), evs = own.slice(-4); if (sub && why && !evs.includes(why)) evs.splice(0, 1, why); // the event that names the cause is always shown
      return [{ ...base, rule: 'image-pull', severity: 'err', certainty: sub ? 'confirmed' : 'possible',
        title: `이미지를 가져오지 못함 (${ct.reason})`, summary: `컨테이너 ${ct.name}: ${ct.image}${sub ? ` — ${sub}` : ' — 이벤트에서 세부 원인을 확인하지 못했습니다.'}`,
        evidence: [{ type: 'field', text: `containerStatuses[${ct.name}].state.waiting: ${ct.reason}${ct.message ? ` — ${ct.message}` : ''}` }, ...orTtl(c, evs)],
        next: [`kubectl describe pod ${name}${k(ns)}`, `kubectl get pod ${name}${k(ns)} -o jsonpath='{.spec.containers[*].image}'`], refs: ['k8s-images', 'k8s-debug-pods'] }];
    }
    if (ct.reason === 'CreateContainerConfigError') {
      const msg = ct.message ?? '';
      const m = /(configmap|secret) "([^"]+)" not found/i.exec(msg); const key = /couldn't find key (\S+) in (ConfigMap|Secret) ([\w./-]+)/i.exec(msg);
      return [{ ...base, rule: 'config-error', severity: 'err', certainty: m || key ? 'confirmed' : 'possible',
        title: '컨테이너 설정 오류 (CreateContainerConfigError)', summary: m ? `참조한 ${m[1]} "${m[2]}"가 네임스페이스 ${ns}에 없습니다.` : key ? `${key[2]} ${key[3]}에 키 ${key[1]}가 없습니다.` : msg,
        evidence: [{ type: 'field', text: `containerStatuses[${ct.name}].state.waiting.message: ${msg}` }, ...ev(c, 'Pod', p, /Failed/)],
        next: [`kubectl get configmap,secret${k(ns)}`, `kubectl describe pod ${name}${k(ns)}`], refs: ['k8s-configmap', 'k8s-secret'] }];
    }
    if (/CreateContainerError|RunContainerError|PreCreateHookError|PostStartHookError/.test(ct.reason))
      return [{ ...base, rule: 'container-create', severity: 'err', certainty: 'confirmed', title: `컨테이너 실행 실패 (${ct.reason})`, summary: ct.message ?? '', evidence: [{ type: 'field', text: `state.waiting: ${ct.reason} — ${ct.message ?? ''}` }, ...ev(c, 'Pod', p, /Failed/)], next: [`kubectl describe pod ${name}${k(ns)}`], refs: ['k8s-debug-pods'] }];
    return [];
  })) },

  // Between two tries a container is not always "CrashLoopBackOff": Kubernetes 1.38 shows it as Error or Completed for most of the first minutes, and for a moment it runs.
  { id: 'crashloop', run: (c) => (c.s.pods ?? []).filter((p) => !over(p) && !p.metadata.deletionTimestamp).flatMap((p) => podView(p).containers.flatMap((ct): Finding[] => {
    const ns = p.metadata.namespace, name = p.metadata.name, raw = [...(p.status?.initContainerStatuses ?? []), ...(p.status?.containerStatuses ?? [])].find((x: any) => x.name === ct.name), ls = ct.state === 'Terminated' ? { reason: ct.reason, exitCode: ct.exitCode, finishedAt: raw?.state?.terminated?.finishedAt, message: ct.message } : ct.lastState;
    const waits = ct.state === 'Waiting' && ct.reason === 'CrashLoopBackOff', ended = ct.state === 'Terminated' && ct.restartCount > 0 && !(ct.exitCode === 0 && (ct.type === 'init' || (ct.type === 'app' && p.spec?.restartPolicy === 'OnFailure'))) && p.spec?.restartPolicy !== 'Never', runs = ct.state === 'Running' && ct.restartCount > 1 && lately(c, raw?.state?.running?.startedAt);
    if ((!waits && !ended && !runs) || ls?.reason === 'OOMKilled') return []; // OOM has a rule of its own
    return [{ resource: podR(p), rule: 'crashloop', severity: runs && ct.ready ? 'warn' : 'err', certainty: ls ? 'confirmed' : 'possible',
      title: waits ? '컨테이너가 반복해서 종료됨 (CrashLoopBackOff)' : runs ? '컨테이너가 반복해서 종료됨 (지금은 다시 실행 중)' : '컨테이너가 반복해서 종료됨 (다시 시작을 기다리는 중)', summary: `컨테이너 ${ct.name}가 ${ct.restartCount}회 재시작. ${ls ? `마지막 종료: ${ls.reason ?? ''} exit ${ls.exitCode}${ls.exitCode !== undefined && EXIT[ls.exitCode] ? ` (${EXIT[ls.exitCode]})` : ls.exitCode === 0 ? ' (정상 종료 — 계속 돌아야 하는 컨테이너라면 명령이 곧바로 끝난 것입니다)' : ''}` : '이전 종료 정보 없음'}`,
      evidence: [{ type: 'field', text: `state=${ct.state}${ct.reason ? ` reason=${ct.reason}` : ''}, restartCount=${ct.restartCount}` }, ...(ls ? [{ type: 'field' as const, text: `${ct.state === 'Terminated' ? 'state' : 'lastState'}.terminated: reason=${ls.reason}, exitCode=${ls.exitCode}${ls.message ? `, message=${ls.message}` : ''}`, at: ls.finishedAt }] : []), ...ev(c, 'Pod', p, /BackOff|Unhealthy|Killing/)],
      next: [`kubectl logs ${name}${k(ns)} -c ${ct.name}${ended ? '' : ' --previous'}`, `kubectl describe pod ${name}${k(ns)}`], refs: ['k8s-debug-running-pod', 'k8s-pod-lifecycle'] }]; // a container that ended and was not started again yet is still the present one
  })) },

  { id: 'liveness', run: (c) => (c.s.pods ?? []).filter((p) => !over(p) && !p.metadata.deletionTimestamp).flatMap((p): Finding[] => {
    const last = new Map<string, { kind: string; at?: string }>(); for (const e of eventsFor(c.events, 'Pod', p)) { const m = e.reason === 'Killing' && /^Container (\S+) failed (liveness|startup) probe/.exec(cut(e.message)); if (m) last.set(m[1], { kind: m[2], at: e.last }); }
    return podView(p).containers.flatMap((ct): Finding[] => { const x = last.get(ct.name); if (!x || (ct.ready && !lately(c, x.at))) return [];
      return [{ rule: 'liveness', severity: ct.ready ? 'warn' : 'err', certainty: 'confirmed', resource: podR(p), title: `${x.kind} probe 실패로 kubelet이 컨테이너를 다시 시작함`, summary: `컨테이너 ${ct.name}: ${x.kind} probe가 정한 횟수만큼 실패했습니다. 앱이 스스로 끝난 것이 아닙니다. 경로, 포트, 기다리는 시간${x.kind === 'liveness' ? '(늦게 뜨는 앱이면 startupProbe)' : '(failureThreshold × periodSeconds)'}을 확인하세요. 재시작 ${ct.restartCount}회.`,
        evidence: ev(c, 'Pod', p, /^(Unhealthy|Killing)$/), next: [`kubectl describe pod ${p.metadata.name}${k(p.metadata.namespace)}`, `kubectl logs ${p.metadata.name}${k(p.metadata.namespace)} -c ${ct.name} --previous`], refs: ['k8s-probes', 'k8s-debug-running-pod'] }]; });
  }) },

  { id: 'mount-failed', run: (c) => (c.s.pods ?? []).filter((p) => p.status?.phase === 'Pending' && p.spec?.nodeName && !p.metadata.deletionTimestamp && !attached(p)).flatMap((p): Finding[] => {
    const evs = ev(c, 'Pod', p, /^(FailedMount|FailedAttachVolume|FailedMapVolume)$/, 2); if (!evs.length) return []; const lost = podRefs(p).filter((r) => !r.optional && c.s[r.list] && !inNs(c.s[r.list], p.metadata.namespace).some((o) => o.metadata.name === r.name)); if (lost.some((r) => evs.at(-1)!.text.includes(`"${r.name}" not found`))) return []; // the rule about missing objects says it
    return [{ rule: 'mount-failed', severity: 'err', certainty: 'confirmed', resource: podR(p), title: '볼륨을 붙이지 못해 컨테이너를 시작하지 못함', summary: evs.at(-1)!.text.replace(/^Warning \w+(?: \(x\d+\))?: /, '').slice(0, 600), evidence: evs, next: [`kubectl describe pod ${p.metadata.name}${k(p.metadata.namespace)}`], refs: ['k8s-debug-pods'] }];
  }) },

  { id: 'pod-failed', run: (c) => (c.s.pods ?? []).filter((p) => p.status?.phase === 'Failed' && !(p.metadata.ownerReferences ?? []).some((o: any) => o.kind === 'Job')).map((p): Finding => {
    const replaced = (p.metadata.ownerReferences ?? []).some((o: any) => o.controller), why = p.status.reason, t = podView(p).containers.find((ct) => ct.state === 'Terminated' && ct.exitCode);
    return { rule: 'pod-failed', severity: replaced ? 'info' : 'warn', certainty: 'confirmed', resource: podR(p), title: `Pod가 실패로 끝남 (${why ?? 'Failed'})`, summary: `${why ? `${why}: ${p.status.message ?? ''}` : t ? `컨테이너 ${t.name}가 exit ${t.exitCode}로 끝났고 다시 시작하지 않습니다(restartPolicy: ${p.spec?.restartPolicy ?? 'Always'}).` : p.status.message ?? ''}${replaced ? ' 컨트롤러가 새 Pod를 대신 만듭니다.' : ' 끝난 Pod는 저절로 다시 시작하지 않습니다.'}`,
      evidence: [{ type: 'field', text: `status.phase=Failed${why ? `, reason=${why}` : ''}${p.status.message ? `: ${p.status.message}` : ''}` }], next: [`kubectl describe pod ${p.metadata.name}${k(p.metadata.namespace)}`, `kubectl logs ${p.metadata.name}${k(p.metadata.namespace)}`], refs: ['k8s-pod-lifecycle', 'k8s-debug-pods'] };
  }) },

  { id: 'oom', run: (c) => (c.s.pods ?? []).flatMap((p) => podView(p).containers.filter((ct) => ct.lastState?.reason === 'OOMKilled' || (ct.state === 'Terminated' && ct.reason === 'OOMKilled')).map((ct): Finding => {
    const spec = [...(p.spec?.containers ?? []), ...(p.spec?.initContainers ?? [])].find((x: any) => x.name === ct.name);
    const lim = spec?.resources?.limits?.memory;
    const over = ct.state === 'Running' && ct.ready; // it happened, but the container works again
    return { rule: 'oom', severity: over ? 'warn' : 'err', certainty: 'confirmed', resource: podR(p), title: over ? '메모리 한도 초과로 종료된 적 있음 (OOMKilled) — 지금은 Ready' : '메모리 한도 초과로 종료됨 (OOMKilled)',
      summary: `컨테이너 ${ct.name}가 메모리 ${lim ? `limit ${lim}` : '(limit 미설정 — 노드 메모리 부족)'}을 넘어 커널 OOM killer에 의해 종료되었습니다 (exit 137).${over ? ` 마지막: ${ct.lastState?.finishedAt ?? '시각 기록 없음'}, 재시작 ${ct.restartCount}회. 다시 실행되어 Ready입니다.` : ''}`,
      evidence: [{ type: 'field', text: `${ct.state === 'Terminated' ? 'state' : 'lastState'}.terminated.reason=OOMKilled, exitCode=${ct.lastState?.exitCode ?? ct.exitCode}`, at: ct.lastState?.finishedAt }, { type: 'field', text: `resources.limits.memory=${lim ?? '없음'}, requests.memory=${spec?.resources?.requests?.memory ?? '없음'}` }],
      next: [`kubectl logs ${p.metadata.name}${k(p.metadata.namespace)} -c ${ct.name} --previous`, `kubectl top pod ${p.metadata.name}${k(p.metadata.namespace)} --containers  # Metrics API 필요`],
      refs: ['k8s-resources', 'k8s-memory-limit'] };
  })) },

  { id: 'readiness', run: (c) => (c.s.pods ?? []).flatMap((p) => {
    const v = podView(p);
    if (p.status?.phase !== 'Running' || v.health === 'err' || p.metadata.deletionTimestamp) return [];
    const notReady = v.containers.filter((ct) => (ct.type === 'app' || ct.type === 'sidecar') && ct.state === 'Running' && !ct.ready);
    if (!notReady.length) return [];
    const evs = ev(c, 'Pod', p, /Unhealthy|Readiness/);
    const svcs = (c.s.services ?? []).filter((s) => s.metadata.namespace === p.metadata.namespace && matchMap(s.spec?.selector, p.metadata.labels)).map((s) => s.metadata.name);
    return [{ rule: 'readiness', severity: 'warn', certainty: evs.some((e) => /Readiness probe failed/.test(e.text)) ? 'confirmed' : 'possible', resource: podR(p),
      title: '실행 중이지만 Ready가 아님 → Service 엔드포인트에서 제외', summary: `${notReady.map((x) => x.name).join(', ')} 컨테이너가 Ready가 아닙니다.${svcs.length ? ` 영향받는 Service: ${svcs.join(', ')}` : ''}`,
      evidence: [{ type: 'condition', text: `Ready=${v.conditions.find((x) => x.type === 'Ready')?.status ?? '?'}, ContainersReady=${v.conditions.find((x) => x.type === 'ContainersReady')?.status ?? '?'}` }, ...orTtl(c, evs)],
      next: [`kubectl describe pod ${p.metadata.name}${k(p.metadata.namespace)}`, `kubectl get endpointslices${k(p.metadata.namespace)} -l kubernetes.io/service-name=${svcs[0] ?? '<svc>'}`], refs: ['k8s-probes', 'k8s-debug-service'] }];
  }) },

  { id: 'service-endpoints', run: (c) => (c.s.services ?? []).flatMap((svc): Finding[] => {
    const ns = svc.metadata.namespace, name = svc.metadata.name, sel = svc.spec?.selector;
    if (svc.spec?.type === 'ExternalName' || !sel || !Object.keys(sel).length) return [];
    if (!c.s.endpointslices || !c.s.pods) return []; // unread is not "none"
    const slices = inNs(c.s.endpointslices, ns).filter((e) => e.metadata.labels?.['kubernetes.io/service-name'] === name);
    const eps = slices.flatMap((e) => e.endpoints ?? []);
    const ready = eps.filter((e: any) => e.conditions?.ready !== false);
    if (ready.length) {
      // named targetPort that no selected pod declares → possible
      const pods = inNs(c.s.pods, ns).filter((p) => matchMap(sel, p.metadata.labels));
      const named = (svc.spec?.ports ?? []).filter((pt: any) => typeof pt.targetPort === 'string');
      const bad = named.filter((pt: any) => pods.length && !pods.some((p) => (p.spec?.containers ?? []).some((ct: any) => (ct.ports ?? []).some((cp: any) => cp.name === pt.targetPort))));
      return bad.length ? [{ rule: 'service-targetport', severity: 'warn', certainty: 'possible', resource: { kind: 'Service', namespace: ns, name }, title: 'Service의 이름 있는 targetPort를 Pod가 선언하지 않음',
        summary: `targetPort ${bad.map((b: any) => b.targetPort).join(', ')}을(를) 선택된 Pod의 containerPort 이름에서 찾지 못했습니다.`, evidence: [{ type: 'field', text: `spec.ports[].targetPort=${bad.map((b: any) => b.targetPort).join(', ')}` }], next: [`kubectl get endpointslices${k(ns)} -l kubernetes.io/service-name=${name} -o yaml`], refs: ['k8s-service', 'k8s-debug-service'] }] : [];
    }
    const selStr = Object.entries(sel).map(([a, b]) => `${a}=${b}`).join(',');
    const matching = inNs(c.s.pods, ns).filter((p) => matchMap(sel, p.metadata.labels));
    const base = { resource: { kind: 'Service', namespace: ns, name }, refs: ['k8s-debug-service', 'k8s-endpointslices'] };
    if (!matching.length) {
      const near = inNs(c.s.pods, ns).filter((p) => Object.keys(sel).some((kk) => p.metadata.labels?.[kk] !== undefined)).slice(0, 3);
      const owners = [...(c.s.deployments ?? []), ...(c.s.statefulsets ?? [])].filter((w) => w.metadata.namespace === ns && matchMap(sel, w.spec?.template?.metadata?.labels ?? w.spec?.selector?.matchLabels));
      const off = owners.length > 0 && owners.every((w) => w.spec?.replicas === 0);
      return [{ ...base, rule: 'service-selector', severity: off ? 'info' : 'err', certainty: 'confirmed', title: off ? '워크로드가 replicas 0 → 엔드포인트 0개' : 'Service selector와 일치하는 Pod 없음 → 엔드포인트 0개',
        summary: off ? `selector ${selStr}에 맞는 ${owners.map((w) => w.metadata.name).join(', ')}의 replicas가 0이라 Pod가 없습니다. 일부러 줄였다면 정상입니다.` : `selector ${selStr}에 맞는 Pod가 네임스페이스 ${ns}에 없습니다.`,
        evidence: [{ type: 'field', text: `spec.selector: ${selStr}` }, { type: 'derived', text: `일치 Pod 0개, EndpointSlice 엔드포인트 ${eps.length}개` }, ...near.map((p) => ({ type: 'field' as const, text: `비슷한 Pod ${p.metadata.name} labels: ${Object.entries(p.metadata.labels ?? {}).map(([a, b]) => `${a}=${b}`).join(',')}` }))],
        next: [`kubectl get pods${k(ns)} -l ${selStr}`, `kubectl get pods${k(ns)} --show-labels`] }];
    }
    return [{ ...base, rule: 'service-notready', severity: 'err', certainty: 'confirmed', title: 'Service에 Ready 엔드포인트가 없음',
      summary: `selector에 맞는 Pod ${matching.length}개가 있지만 Ready 상태인 엔드포인트가 없습니다.`,
      evidence: [{ type: 'derived', text: `일치 Pod: ${matching.map((p) => `${p.metadata.name}(${podView(p).status}, ${podView(p).ready})`).join(', ')}` }, { type: 'derived', text: `EndpointSlice 엔드포인트 ${eps.length}개 중 ready 0개` }],
      next: [`kubectl get endpointslices${k(ns)} -l kubernetes.io/service-name=${name} -o wide`, `kubectl describe pod ${matching[0].metadata.name}${k(ns)}`] }];
  }) },

  { id: 'deployment', run: (c) => (c.s.deployments ?? []).flatMap((d): Finding[] => {
    const ns = d.metadata.namespace, name = d.metadata.name; const st = d.status ?? {};
    const prog = (st.conditions ?? []).find((x: any) => x.type === 'Progressing');
    const fail = (st.conditions ?? []).find((x: any) => x.type === 'ReplicaFailure' && x.status === 'True');
    const want = d.spec?.replicas ?? 1; const avail = st.availableReplicas ?? 0;
    const res = { kind: 'Deployment', namespace: ns, name };
    const out: Finding[] = [];
    if (prog?.reason === 'ProgressDeadlineExceeded') out.push({ rule: 'rollout-stuck', severity: 'err', certainty: 'confirmed', resource: res, title: '롤아웃 정체 (ProgressDeadlineExceeded)',
      summary: `progressDeadlineSeconds(${d.spec?.progressDeadlineSeconds ?? 600}s) 안에 롤아웃이 진행되지 않았습니다. 새 ReplicaSet의 Pod 상태를 확인하세요.`,
      evidence: [{ type: 'condition', text: `Progressing=False reason=ProgressDeadlineExceeded: ${prog.message}`, at: prog.lastUpdateTime }], next: [`kubectl rollout status deployment/${name}${k(ns)}`, `kubectl rollout history deployment/${name}${k(ns)}`, `kubectl rollout undo deployment/${name}${k(ns)}`], refs: ['k8s-deployment-failed'] });
    if (fail) out.push({ rule: 'replica-failure', severity: 'err', certainty: 'confirmed', resource: res, title: 'ReplicaSet이 Pod를 만들지 못함 (ReplicaFailure)', summary: fail.message, evidence: [{ type: 'condition', text: `ReplicaFailure=True reason=${fail.reason}: ${fail.message}` }], next: [`kubectl describe rs -l ${Object.entries(d.spec?.selector?.matchLabels ?? {}).map(([a, b]) => `${a}=${b}`).join(',')}${k(ns)}`, `kubectl describe quota${k(ns)}`], refs: ['k8s-quota', 'k8s-deployment-failed'] });
    if (!out.length && avail < want && !d.spec?.paused) out.push({ rule: 'replicas-unmet', severity: 'warn', certainty: 'possible', resource: res, title: '원하는 replicas 미충족', summary: `사용 가능 ${avail}/${want}. 롤아웃 중이거나 Pod에 문제가 있습니다 (아래 Pod 진단 참고).`, evidence: [{ type: 'field', text: `spec.replicas=${want}, status.availableReplicas=${avail}, readyReplicas=${st.readyReplicas ?? 0}, updatedReplicas=${st.updatedReplicas ?? 0}` }], next: [`kubectl rollout status deployment/${name}${k(ns)}`, `kubectl get pods${k(ns)} -l ${Object.entries(d.spec?.selector?.matchLabels ?? {}).map(([a, b]) => `${a}=${b}`).join(',')}`], refs: ['k8s-deployment'] });
    return out;
  }) },

  { id: 'workload-unmet', run: (c) => [
    ...(c.s.statefulsets ?? []).filter((x) => (x.status?.readyReplicas ?? 0) < (x.spec?.replicas ?? 1)).map((x): Finding => { let no = (x.status?.replicas ?? 0) < (x.spec?.replicas ?? 1) ? refused(c, 'StatefulSet', x) : []; if (no.length && waitsForOne(c, x, no[0].text)) no = []; return { rule: 'sts-unmet', severity: no.length ? 'err' : 'warn', certainty: no.length ? 'confirmed' : 'possible', resource: { kind: 'StatefulSet', namespace: x.metadata.namespace, name: x.metadata.name }, title: no.length ? 'StatefulSet이 Pod를 만들지 못함' : 'StatefulSet Ready replicas 미충족', summary: `Ready ${x.status?.readyReplicas ?? 0}/${x.spec?.replicas ?? 1}. ${no.length ? no[0].text : 'StatefulSet은 서수 순서대로(OrderedReady) 하나씩 만들 수 있어 앞 Pod 문제에 막힐 수 있습니다.'}`, evidence: [{ type: 'field', text: `podManagementPolicy=${x.spec?.podManagementPolicy ?? 'OrderedReady'}, readyReplicas=${x.status?.readyReplicas ?? 0}` }, ...no], next: [`kubectl rollout status statefulset/${x.metadata.name}${k(x.metadata.namespace)}`, `kubectl describe statefulset ${x.metadata.name}${k(x.metadata.namespace)}`], refs: ['k8s-statefulset'] }; }),
    ...(c.s.daemonsets ?? []).filter((x) => (x.status?.numberReady ?? 0) < (x.status?.desiredNumberScheduled ?? 0)).map((x): Finding => { const no = (x.status?.currentNumberScheduled ?? 0) < (x.status?.desiredNumberScheduled ?? 0) ? refused(c, 'DaemonSet', x) : []; return { rule: 'ds-unmet', severity: no.length ? 'err' : 'warn', certainty: no.length ? 'confirmed' : 'possible', resource: { kind: 'DaemonSet', namespace: x.metadata.namespace, name: x.metadata.name }, title: no.length ? 'DaemonSet이 Pod를 만들지 못함' : 'DaemonSet 일부 노드에서 Ready 아님', summary: `Ready ${x.status?.numberReady ?? 0}/${x.status?.desiredNumberScheduled ?? 0}${no.length ? `. ${no[0].text}` : ''}`, evidence: [{ type: 'field', text: `desiredNumberScheduled=${x.status?.desiredNumberScheduled}, numberReady=${x.status?.numberReady}, numberMisscheduled=${x.status?.numberMisscheduled ?? 0}` }, ...no], next: [`kubectl rollout status daemonset/${x.metadata.name}${k(x.metadata.namespace)}`], refs: ['k8s-daemonset'] }; }),
    ...(c.s.jobs ?? []).flatMap((j): Finding[] => {
      const st = j.status ?? {}, is = (t: string) => (st.conditions ?? []).find((x: any) => x.type === t && x.status === 'True'), f = is('Failed') ?? is('FailureTarget') /* decided; its last Pods still end */, base = { resource: { kind: 'Job', namespace: j.metadata.namespace, name: j.metadata.name }, next: [`kubectl logs job/${j.metadata.name}${k(j.metadata.namespace)}`, `kubectl describe job ${j.metadata.name}${k(j.metadata.namespace)}`], refs: ['k8s-job'] }, tries: Evidence = { type: 'field', text: `${j.spec?.backoffLimitPerIndex !== undefined ? `backoffLimitPerIndex=${j.spec.backoffLimitPerIndex}` : `backoffLimit=${j.spec?.backoffLimit ?? 6}`}, failed=${st.failed ?? 0}` };
      if (f) return [{ ...base, rule: 'job-failed', severity: 'err', certainty: 'confirmed', title: `Job 실패 (${f.reason})`, summary: f.message ?? '', evidence: [{ type: 'condition', text: `Failed=True reason=${f.reason}: ${f.message ?? ''}` }, tries] }];
      if (is('Complete') || is('SuccessCriteriaMet') || j.spec?.suspend) return []; const no = !st.active ? refused(c, 'Job', j) : [];
      if (no.length) return [{ ...base, rule: 'job-refused', severity: 'err', certainty: 'confirmed', title: 'Job이 Pod를 만들지 못함', summary: no[0].text, evidence: no }];
      return st.failed ? [{ ...base, rule: 'job-retrying', severity: 'warn', certainty: 'confirmed', title: 'Job의 Pod가 실패해 다시 시도하는 중', summary: `실패 ${st.failed}회, 성공 ${st.succeeded ?? 0}/${j.spec?.completions ?? 1}. ${j.spec?.backoffLimitPerIndex !== undefined ? `인덱스마다 ${j.spec.backoffLimitPerIndex}회를 넘겨 실패하면 그 인덱스는 다시 시도하지 않습니다.` : `${j.spec?.backoffLimit ?? 6}회를 넘겨 실패하면 Job이 실패로 끝납니다.`}`, evidence: [tries] }] : [];
    }),
  ] },

  { id: 'pvc', run: (c) => (c.s.persistentvolumeclaims ?? []).filter((p) => p.status?.phase === 'Pending').flatMap((pvc): Finding[] => {
    const ns = pvc.metadata.namespace, name = pvc.metadata.name; const scs = c.s.storageclasses;
    const scName = pvc.spec?.storageClassName;
    const def = scs?.find((s) => s.metadata.annotations?.['storageclass.kubernetes.io/is-default-class'] === 'true');
    const sc = scName === undefined ? def : scs?.find((s) => s.metadata.name === scName); // "" is a choice: no class, not the default one
    const evs = ev(c, 'PersistentVolumeClaim', pvc);
    const res = { kind: 'PersistentVolumeClaim', namespace: ns, name };
    const consumers = inNs(c.s.pods, ns).filter((p) => (p.spec?.volumes ?? []).some((v: any) => v.persistentVolumeClaim?.claimName === name));
    if (!scs || (sc?.volumeBindingMode === 'WaitForFirstConsumer' && !c.s.pods)) return []; // the cause depends on a list we could not read
    const base = { resource: res, next: [`kubectl describe pvc ${name}${k(ns)}`, 'kubectl get storageclass'], refs: ['k8s-pv', 'k8s-storageclass'] };
    if (scName === '') return [{ ...base, next: [`kubectl describe pvc ${name}${k(ns)}`, 'kubectl get pv'], rule: 'pvc-static', severity: 'warn', certainty: 'confirmed', title: 'PVC Pending — 맞는 PV를 기다림 (동적 프로비저닝 끔 · static PV only)', summary: 'storageClassName이 빈 문자열("")이라 기본 StorageClass도 쓰지 않습니다. 용량과 접근 모드가 맞고 storageClassName이 없는 PV가 있어야 바인딩됩니다.', evidence: [{ type: 'field', text: 'spec.storageClassName=""' }, ...evs] }];
    if (scName === undefined && !def) return [{ ...base, rule: 'pvc-no-default', severity: 'err', certainty: 'confirmed', title: 'PVC Pending — 기본 StorageClass 없음', summary: 'storageClassName이 없고 클러스터에 기본 StorageClass도 없어 동적 프로비저닝이 일어나지 않습니다. 수동으로 만든 PV가 맞으면 바인딩됩니다.', evidence: [{ type: 'field', text: 'spec.storageClassName 없음' }, { type: 'derived', text: `기본 StorageClass 0개 (전체 ${scs.length}개)` }, ...evs] }];
    if (scName && !sc) return [{ ...base, rule: 'pvc-sc-missing', severity: 'err', certainty: 'confirmed', title: `PVC Pending — StorageClass "${scName}" 없음`, summary: '지정한 StorageClass가 클러스터에 없습니다.', evidence: [{ type: 'field', text: `spec.storageClassName=${scName}` }, { type: 'derived', text: `존재하는 StorageClass: ${scs.map((s) => s.metadata.name).join(', ') || '없음'}` }, ...evs] }];
    if (sc?.volumeBindingMode === 'WaitForFirstConsumer' && !consumers.length) return [{ ...base, rule: 'pvc-wffc', severity: 'info', certainty: 'confirmed', title: 'PVC Pending — 정상 대기 (WaitForFirstConsumer)', summary: `StorageClass ${sc.metadata.name}는 이 PVC를 사용하는 Pod가 스케줄될 때까지 볼륨 생성을 미룹니다. 오류가 아닙니다.`, evidence: [{ type: 'field', text: `storageclass ${sc.metadata.name} volumeBindingMode=WaitForFirstConsumer` }, { type: 'derived', text: '이 PVC를 사용하는 Pod 0개' }, ...evs] }];
    const failed = evs.filter((e) => /ProvisioningFailed|failed/i.test(e.text));
    return [{ ...base, rule: 'pvc-pending', severity: 'warn', certainty: failed.length ? 'confirmed' : 'possible', title: 'PVC Pending — 프로비저닝 대기 또는 실패', summary: sc ? `프로비저너 ${sc.provisioner}가 볼륨을 만들지 않았습니다. 프로비저너(CSI 드라이버) 설치·상태를 확인하세요.` : '바인딩할 PV를 찾지 못했습니다.', evidence: [{ type: 'field', text: `storageClassName=${scName ?? `(기본: ${def?.metadata.name ?? '없음'})`}, accessModes=${(pvc.spec?.accessModes ?? []).join(',')}, request=${pvc.spec?.resources?.requests?.storage}` }, ...orTtl(c, evs)] }];
  }) },

  { id: 'node', run: (c) => (c.s.nodes ?? []).flatMap((n): Finding[] => {
    const conds = n.status?.conditions ?? []; const ready = conds.find((x: any) => x.type === 'Ready');
    const res = { kind: 'Node', name: n.metadata.name }; const out: Finding[] = [];
    if (ready?.status !== 'True') out.push({ rule: 'node-notready', severity: 'err', certainty: 'confirmed', resource: res, title: `노드 NotReady (${ready?.reason ?? 'Unknown'})`, summary: ready?.status === 'Unknown' ? 'kubelet이 상태 보고(Lease 갱신)를 멈췄습니다. 노드 전원·네트워크·kubelet을 확인하세요.' : ready?.message ?? '', evidence: [{ type: 'condition', text: `Ready=${ready?.status ?? '없음'} reason=${ready?.reason}: ${ready?.message ?? ''}`, at: ready?.lastHeartbeatTime }], next: [`kubectl describe node ${n.metadata.name}`, `kubectl get lease ${n.metadata.name} -n kube-node-lease -o yaml`], refs: ['k8s-debug-cluster', 'k8s-nodes'] });
    for (const t of ['MemoryPressure', 'DiskPressure', 'PIDPressure', 'NetworkUnavailable']) { const x = conds.find((y: any) => y.type === t && y.status === 'True'); if (x) out.push({ rule: 'node-pressure', severity: 'warn', certainty: 'confirmed', resource: res, title: `노드 ${t}`, summary: `${x.message ?? ''} — kubelet이 Pod를 축출(eviction)할 수 있습니다.`, evidence: [{ type: 'condition', text: `${t}=True reason=${x.reason}: ${x.message ?? ''}` }], next: [`kubectl describe node ${n.metadata.name}`], refs: ['k8s-node-pressure'] }); }
    if (n.spec?.unschedulable) out.push({ rule: 'node-cordoned', severity: 'info', certainty: 'confirmed', resource: res, title: '노드가 cordon됨 (스케줄 불가)', summary: '새 Pod가 이 노드에 배치되지 않습니다. 작업이 끝났으면 uncordon하세요.', evidence: [{ type: 'field', text: 'spec.unschedulable=true' }], next: [`kubectl uncordon ${n.metadata.name}`], refs: ['k8s-drain'] });
    return out;
  }) },

  { id: 'missing-refs', run: (c) => (c.s.pods ?? []).flatMap((p) => {
    if (podView(p).containers.some((ct) => ct.reason === 'CreateContainerConfigError')) return []; // already explained
    const miss = podRefs(p).filter((r) => !r.optional && c.s[r.list] && !inNs(c.s[r.list], p.metadata.namespace).some((o) => o.metadata.name === r.name));
    return miss.length ? [{ rule: 'missing-ref', severity: 'warn' as const, certainty: 'confirmed' as const, resource: podR(p), title: '존재하지 않는 리소스를 참조', summary: miss.map((m) => `${m.kind} ${m.name} (${m.rel})`).join(', '), evidence: miss.map((m) => ({ type: 'field' as const, text: `${m.rel} → ${m.kind} "${m.name}" 없음` })), next: [`kubectl get configmap,secret,pvc${k(p.metadata.namespace)}`], refs: ['k8s-configmap'] }] : [];
  }) },

  { id: 'netpol-isolation', run: (c) => {
    const nps = c.s.networkpolicies ?? []; if (!nps.length) return [];
    return (c.s.pods ?? []).flatMap((p) => {
      const r = policiesFor(p, nps);
      const denyAllIngress = r.ingressIsolated && r.policies.every((np) => !(np.spec?.ingress ?? []).length);
      const denyAllEgress = r.egressIsolated && r.policies.every((np) => !(np.spec?.egress ?? []).length);
      if (!denyAllIngress && !denyAllEgress) return [];
      const enforce = c.cni?.policy === 'yes' ? `CNI(${c.cni.name})가 정책을 적용하는 것으로 추정됩니다.` : c.cni?.policy === 'no' ? `CNI(${c.cni.name})는 정책을 적용하지 않아 실제로는 차단되지 않을 수 있습니다.` : '정책이 작성되었지만 적용 여부는 미확인입니다.';
      return [{ rule: 'netpol-deny', severity: 'info' as const, certainty: 'possible' as const, resource: podR(p), title: `NetworkPolicy가 모든 ${[denyAllIngress && '수신(ingress)', denyAllEgress && '송신(egress)'].filter(Boolean).join('·')}을 막음`,
        summary: `${r.policies.map((x) => x.metadata.name).join(', ')}가 이 Pod를 선택했고 허용 규칙이 없습니다.${denyAllEgress ? ' egress 차단 시 DNS(UDP/TCP 53)도 막혀 이름 해석이 실패합니다.' : ''} ${enforce}`,
        evidence: r.policies.map((np) => ({ type: 'field' as const, text: `${np.metadata.name}: policyTypes=${(np.spec?.policyTypes ?? []).join(',') || '(기본)'}, ingress 규칙 ${(np.spec?.ingress ?? []).length}개, egress 규칙 ${(np.spec?.egress ?? []).length}개` })),
        next: [`kubectl get networkpolicy${k(p.metadata.namespace)}`, `kubectl describe networkpolicy${k(p.metadata.namespace)}`], refs: ['k8s-netpol'] }];
    });
  } },

  { id: 'requests-exceed', run: (c) => {
    const nodes = c.s.nodes ?? []; if (!nodes.length) return [];
    const most = (r: string) => Math.max(...nodes.map((n) => parseQuantity(n.status?.allocatable?.[r]))), maxCpu = most('cpu'), maxMem = most('memory');
    return (c.s.pods ?? []).filter((p) => p.status?.phase === 'Pending' && !p.spec?.nodeName).flatMap((p) => {
      const cpu = sumOf(p.spec ?? {}, 'requests', 'cpu'), mem = sumOf(p.spec ?? {}, 'requests', 'memory'); // init containers and sidecars count too, as the scheduler counts them
      const over = [cpu > maxCpu && `CPU ${cpu} > 최대 노드 allocatable ${maxCpu}`, mem > maxMem && `메모리 ${(mem / 2 ** 30).toFixed(1)}Gi > 최대 노드 allocatable ${(maxMem / 2 ** 30).toFixed(1)}Gi`].filter(Boolean) as string[];
      if (!over.length && !nodes.some((n) => cpu <= parseQuantity(n.status?.allocatable?.cpu) && mem <= parseQuantity(n.status?.allocatable?.memory))) over.push(`CPU ${cpu}와 메모리 ${(mem / 2 ** 30).toFixed(1)}Gi를 함께 줄 수 있는 노드가 없음`);
      return over.length ? [{ rule: 'requests-exceed', severity: 'err' as const, certainty: 'confirmed' as const, resource: podR(p), title: '어떤 노드에도 들어갈 수 없는 requests', summary: `${over.join(', ')} — 노드를 늘리거나 requests를 줄여야 합니다.`, evidence: over.map((t) => ({ type: 'derived' as const, text: t })), next: ['kubectl describe nodes | grep -A6 Allocatable'], refs: ['k8s-resources'] }] : [];
    });
  } },
];

const SEV = { err: 0, warn: 1, info: 2 };
export function diagnose(ctx: Ctx, only?: string[]): Finding[] {
  views = new WeakMap(); return RULES.filter((r) => !only || only.includes(r.id)).flatMap((r): Finding[] => { try { return r.run(ctx); } catch (e: any) { return [{ rule: r.id, severity: 'warn', certainty: 'possible', resource: { kind: 'KAC', name: r.id }, title: `진단 규칙 실행 오류 (${r.id})`, summary: e.message, evidence: [], next: [], refs: [] }]; } })
    .sort((a, b) => SEV[a.severity] - SEV[b.severity] || a.resource.kind.localeCompare(b.resource.kind));
}
