// Pod status interpretation from conditions + container states, not just phase.
// Mirrors the STATUS column logic of `kubectl get pods` (printPod in kubectl/pkg/printers).
// https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/
// Sidecars (init containers with restartPolicy: Always): https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/

export type Health = 'ok' | 'warn' | 'err' | 'info' | 'idle';

export type ContainerView = {
  name: string; type: 'init' | 'sidecar' | 'app' | 'ephemeral'; image: string;
  state: string; reason?: string; message?: string; exitCode?: number;
  ready: boolean; started?: boolean; restartCount: number;
  lastState?: { reason?: string; exitCode?: number; finishedAt?: string; message?: string };
};

export type PodView = {
  status: string; health: Health; ready: string; restarts: number; containers: ContainerView[];
  conditions: { type: string; status: string; reason?: string; message?: string; lastTransitionTime?: string }[];
};

function stateOf(cs: any) {
  if (!cs?.state) return { state: 'Unknown' };
  if (cs.state.running) return { state: 'Running' };
  if (cs.state.waiting) return { state: 'Waiting', reason: cs.state.waiting.reason, message: cs.state.waiting.message };
  if (cs.state.terminated) return { state: 'Terminated', reason: cs.state.terminated.reason, message: cs.state.terminated.message, exitCode: cs.state.terminated.exitCode };
  return { state: 'Unknown' };
}

export function podView(pod: any): PodView {
  const spec = pod.spec ?? {}; const st = pod.status ?? {};
  const statusMap = (list: any[] = []) => new Map(list.map((c) => [c.name, c]));
  const initS = statusMap(st.initContainerStatuses), appS = statusMap(st.containerStatuses), ephS = statusMap(st.ephemeralContainerStatuses);
  const mk = (c: any, type: ContainerView['type'], s: any): ContainerView => {
    const term = s?.lastState?.terminated;
    return {
      name: c.name, type, image: c.image, ...stateOf(s), ready: !!s?.ready, started: s?.started, restartCount: s?.restartCount ?? 0,
      lastState: term ? { reason: term.reason, exitCode: term.exitCode, finishedAt: term.finishedAt, message: term.message } : undefined,
    };
  };
  const containers: ContainerView[] = [
    ...(spec.initContainers ?? []).map((c: any) => mk(c, c.restartPolicy === 'Always' ? 'sidecar' : 'init', initS.get(c.name))),
    ...(spec.containers ?? []).map((c: any) => mk(c, 'app', appS.get(c.name))),
    ...(spec.ephemeralContainers ?? []).map((c: any) => mk(c, 'ephemeral', ephS.get(c.name))),
  ];

  // Same steps in the same order as printPod: https://github.com/kubernetes/kubernetes/blob/v1.34.0/pkg/printers/internalversion/printers.go
  const is = (type: string) => (st.conditions ?? []).some((c: any) => c.type === type && c.status === 'True');
  const sidecar = new Set((spec.initContainers ?? []).filter((c: any) => c.restartPolicy === 'Always').map((c: any) => c.name));
  const total = (spec.containers ?? []).length + sidecar.size;
  const ended = (t: any) => t.reason || (t.signal ? `Signal:${t.signal}` : `ExitCode:${t.exitCode}`);
  let status: string = st.reason || st.phase || 'Unknown'; let ready = 0, restarts = 0, sidecarRestarts = 0, initializing = false;
  if ((st.conditions ?? []).some((c: any) => c.type === 'PodScheduled' && c.reason === 'SchedulingGated')) status = 'SchedulingGated';
  for (const [i, c] of (st.initContainerStatuses ?? []).entries()) {
    const n = c.restartCount ?? 0, t = c.state?.terminated, wait = c.state?.waiting?.reason;
    restarts += n; if (sidecar.has(c.name)) sidecarRestarts += n;
    if (t && !t.exitCode) continue;
    if (sidecar.has(c.name) && c.started) { if (c.ready) ready++; continue; }
    status = `Init:${t ? ended(t) : wait && wait !== 'PodInitializing' ? wait : `${i}/${spec.initContainers?.length ?? 0}`}`;
    initializing = true; break;
  }
  if (!initializing || is('Initialized')) {
    restarts = sidecarRestarts; let running = false;
    for (const c of [...(st.containerStatuses ?? [])].reverse()) {
      restarts += c.restartCount ?? 0; const t = c.state?.terminated;
      if (c.state?.waiting?.reason) status = c.state.waiting.reason;
      else if (t) status = ended(t);
      else if (c.ready && c.state?.running) { running = true; ready++; }
    }
    if (status === 'Completed' && running) status = is('Ready') ? 'Running' : 'NotReady';
  }
  if (pod.metadata?.deletionTimestamp) { if (st.reason === 'NodeLost') status = 'Unknown'; else if (st.phase !== 'Succeeded' && st.phase !== 'Failed') status = 'Terminating'; }

  const conditions = (st.conditions ?? []).map((c: any) => ({ type: c.type, status: c.status, reason: c.reason, message: c.message, lastTransitionTime: c.lastTransitionTime }));
  return { status, health: healthOf(status, ready, total, st.phase), ready: `${ready}/${total}`, restarts, containers, conditions };
}

const ERR = /BackOff|Err|Error|OOMKilled|Invalid|Failed|ContainerCannotRun|DeadlineExceeded|Evicted|Unknown|ExitCode:[1-9]|Signal:/;
export function healthOf(status: string, ready: number, total: number, phase?: string): Health {
  if (ERR.test(status)) return 'err';
  if (status === 'Completed' && phase === 'Running') return 'warn'; // it ended well, and is about to be started again
  if (status === 'Completed' || phase === 'Succeeded') return 'idle';
  if (status === 'Running' && ready === total) return 'ok';
  if (['Terminating', 'ContainerCreating', 'PodInitializing'].includes(status)) return 'info'; // on its way; what holds it up is said by the diagnosis
  return 'warn';
}

/** Resource quantity → number (cores for cpu, bytes for memory). */
export function parseQuantity(q: string | number | undefined | null): number {
  if (q === undefined || q === null || q === '') return 0;
  if (typeof q === 'number') return q;
  const m = /^([+-]?[\d.]+(?:[eE][+-]?\d+)?)([a-zA-Z]*)$/.exec(q.trim());
  if (!m) return NaN;
  const n = parseFloat(m[1]);
  const mult: Record<string, number> = { '': 1, n: 1e-9, u: 1e-6, m: 1e-3, k: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, E: 1e18, Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4, Pi: 1024 ** 5, Ei: 1024 ** 6 };
  return m[2] in mult ? n * mult[m[2]] : NaN;
}

export function ownerOf(obj: any): { kind: string; name: string; uid: string } | null {
  const o = (obj?.metadata?.ownerReferences ?? []).find((r: any) => r.controller) ?? obj?.metadata?.ownerReferences?.[0];
  return o ? { kind: o.kind, name: o.name, uid: o.uid } : null;
}

export function isMirrorPod(pod: any) { return !!pod?.metadata?.annotations?.['kubernetes.io/config.mirror']; }

/** What a Pod asks for: containers and sidecars add up; another init container counts alone, with the sidecars started before it. Same as resourcehelper.PodRequests. */
export const sumOf = (sp: any, what: 'requests' | 'limits', r: string) => {
  const q = (c: any) => parseQuantity(c.resources?.[what]?.[r]); let run = (sp.containers ?? []).reduce((n: number, c: any) => n + q(c), 0), side = 0, peak = 0;
  for (const c of sp.initContainers ?? []) if (c.restartPolicy === 'Always') { side += q(c); run += q(c); } else peak = Math.max(peak, side + q(c));
  return Math.max(run, peak) + parseQuantity(sp.overhead?.[r]);
};
