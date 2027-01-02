// Cube's Service lesson. Only a projection of the practice world crosses into the comparison.
// http() increments counters and writes app logs, so probe a copy, never the student's world.
import { ctxOf, listening, portOf } from './kube/apps.ts';
import { benchAct, benchTick, type BenchAct } from './kube/bench.ts';
import { http, slicesOf } from './kube/net.ts';
import { cond, copy, get, list, type World } from './kube/world.ts';
import { CASES, HOLD, look, namesOf, startRepair, works, type Repair } from './repair.ts';
import { matchMap } from './selector.ts';
import { PROBLEMS, type Mark, type Problem } from './cka.ts';
import { links, variant } from './academy-unit.ts';
import { LESSONS } from './lessons.ts';

/** Each required resource must resolve exactly once. A broken catalog cannot issue results. */
export function validLinks(required: string[] = Object.values(links)) {
  const catalog = [
    ...LESSONS.map(l => '#/learn/' + l.id), ...CASES.map(c => '#/repair/' + c.id), ...PROBLEMS.map(p => '#/cka/p/' + p.id),
  ];
  return required.length === 5 && new Set(required).size === 5 &&
    required.every(url => catalog.filter(path => path === url).length === 1);
}

export type CourseRepair = Repair & { round: string };
export type Target = { round: string; ns: string; app: string; client: string };

function request(w: World, { ns, client, app }: Target) {
  const pod = list(w, 'pods', ns).find(p => p.metadata.labels?.app === client && !p.metadata.deletionTimestamp && cond(p, 'Ready')?.status === 'True');
  if (!pod) return null;
  const answer = http(w, { pod }, `http://${app}/`);
  return { from: pod.metadata.name as string, ok: answer.ok, code: answer.code, error: answer.err, to: answer.pod?.metadata.name as string | undefined };
}

type Entry = { addresses: string[]; conditions?: { ready?: boolean | null; terminating?: boolean; serving?: boolean } };
type Slice = { metadata: { name: string }; endpoints: Entry[]; ports?: { port?: number }[] };
/** A missing list is different from zero Slices, and from a Slice with no endpoints.
 * Count distinct addresses even when an endpoint occurs in two Slices during an update. */
export function readSlices(slices: Slice[] | undefined) {
  if (!Array.isArray(slices) || slices.some(s => !Array.isArray(s.endpoints) ||
      s.endpoints.some(e => !Array.isArray(e.addresses) || !e.addresses.length || e.addresses.some(a => !a)))) return null;
  const entries = slices.flatMap(s => s.endpoints);
  return {
    names: slices.map(s => s.metadata.name),
    entries: entries.length,
    ready: [...new Set(entries.filter(e => e.conditions?.ready !== false).flatMap(e => e.addresses))],
    ending: entries.some(e => e.conditions?.terminating),
    raw: slices.map(s => ({ name: s.metadata.name, ports: s.ports?.map(p => p.port),
      endpoints: s.endpoints.map(e => ({ addresses: [...e.addresses], conditions: { ...e.conditions } })) })),
  };
}

export function observe(original: World, target: Target) {
  const w = copy(original), { ns, app } = target;
  const svc = get(w, 'services', ns, app), deploy = get(w, 'deployments', ns, app);
  if (!svc?.metadata.uid || !deploy?.metadata.uid || !Array.isArray(w.s.pods)) return null;
  const selector: Record<string, string> = { ...svc.spec.selector };
  const pods = list(w, 'pods', ns);
  const intended = pods.filter(p => matchMap(deploy.spec.selector?.matchLabels, p.metadata.labels)).map(p => {
    const ports = p.spec.containers.flatMap(c => {
      const x = ctxOf(w, p, c);
      return x && portOf(x) && listening(w, p, portOf(x)) ? [portOf(x)] : [];
    }) as number[];
    return {
      name: String(p.metadata.name), labels: { ...p.metadata.labels } as Record<string, string>,
      phase: p.status?.phase as string | undefined, ready: cond(p, 'Ready')?.status as string | undefined,
      ip: p.status?.podIP as string | undefined, ports,
      matches: matchMap(selector, p.metadata.labels),
    };
  });
  const slices = readSlices(Array.isArray(w.s.endpointslices) ? slicesOf(w, svc) : undefined);
  const port = svc.spec.ports?.[0];
  const supported = !!port && svc.spec.ports.length === 1 && !svc.spec.publishNotReadyAddresses &&
    !!Object.keys(selector).length && !slices?.ending && svc.spec.type !== 'ExternalName' && svc.spec.clusterIP !== 'None' &&
    typeof (port.targetPort ?? port.port) === 'number' && (port.protocol ?? 'TCP') === 'TCP';
  return {
    ...target, tick: w.t, uid: String(svc.metadata.uid), deployment: String(deploy.metadata.uid), selector,
    desired: deploy.spec.replicas as number, pods: intended, readyPods: intended.filter(p => p.ready === 'True').length,
    selected: pods.filter(p => matchMap(selector, p.metadata.labels)).length,
    elsewhere: list(w, 'pods').filter(p => p.metadata.namespace !== ns && matchMap(selector, p.metadata.labels)).length,
    slices, port: port?.port as number | undefined, targetPort: (port?.targetPort ?? port?.port) as number | string | undefined,
    response: slices ? request(w, target) : null, supported,
  };
}
export type Evidence = NonNullable<ReturnType<typeof observe>>;
export function finding(e: Evidence | null) {
  if (!e?.supported || !e.pods.length || !e.slices?.names.length || !e.response) return 'unknown';
  if (!e.selected) return 'selection';
  if (!e.slices.ready.length)
    return e.slices.entries && e.pods.some(p => p.matches && p.ready === 'False') ? 'readiness' : 'unknown';
  if (e.pods.some(p => p.matches && p.ports.length && !p.ports.includes(Number(e.targetPort)))) return 'port';
  return e.response.ok ? 'responded' : 'unknown';
}

/** Identify the failed direction from the actual requests, without reading the scenario's answer. */
export function openRound(id: 'selector' | 'port' | 'readiness', seed: number, round: string) {
  const st = startRepair(id, seed), { ns, front, back } = namesOf(seed);
  const targets = [{ app: front, client: back }, { app: back, client: front }].map(pair => ({ ...pair, round, ns }));
  const failed = targets.filter(t => request(copy(st.w), t)?.ok === false);
  if (failed.length !== 1) throw Error('요청이 실패한 구간을 하나로 좁힐 수 없습니다.');
  return { st: { ...st, round }, target: failed[0] };
}
export function queries({ app, ns }: Pick<Target, 'app' | 'ns'>) {
  return [`kubectl get svc ${app} -n ${ns} -o wide`, `kubectl get pods -n ${ns} --show-labels`,
    `kubectl get endpointslices -n ${ns} -l kubernetes.io/service-name=${app} -o yaml`,
    `kubectl describe svc ${app} -n ${ns}`, `kubectl logs deploy/${app} -n ${ns}`];
}

/** Course checks are live. A previously earned repair-shop grade stays in the repair shop. */
export function advance(st: CourseRepair, action?: BenchAct): CourseRepair {
  if (action?.type === 'pass') {
    for (let i = 0; i < action.n; i++) st = advance(st);
    return st;
  }
  const next = { ...st, ...(action ? benchAct(st, action) : benchTick(st)) };
  if (next.healed !== null && next.w.t > st.w.t && !works(copy(next.w), next.id, next.seed))
    return { ...next, healed: null, calm: 0, checkedAt: next.w.t };
  return { ...look(next, st.w), round: st.round };
}
export function recheck(before: Evidence, target: Target, st: CourseRepair) {
  if (st.round !== target.round || st.healed === null || st.calm < HOLD || finding(before) !== 'selection' || before.response?.ok !== false) return null;
  const after = observe(st.w, target);
  if (!after || !works(copy(st.w), st.id, st.seed) || after.tick <= before.tick || after.round !== before.round || after.ns !== before.ns ||
      after.app !== before.app || after.client !== before.client || after.uid !== before.uid || after.deployment !== before.deployment ||
      finding(after) !== 'responded' || !after.response?.ok || !after.slices?.ready.length ||
      !after.pods.some(p => p.matches && p.ready === 'True' && p.name === after.response?.to && p.ip &&
        after.slices?.ready.includes(p.ip) && p.ports.includes(Number(after.targetPort)))) return null;
  return after;
}

export function passed(p: Problem, result: Mark) {
  return p.id === variant && result.share === 1 && result.rows.length === p.checks.length &&
    result.rows.some(row => !row.keep) && result.rows.some(row => row.keep) &&
    new Set(result.rows.map(row => row.text)).size === result.rows.length &&
    result.rows.every((row, i) => row.ok === true && row.text === p.checks[i].text && row.keep === !!p.checks[i].keep);
}
