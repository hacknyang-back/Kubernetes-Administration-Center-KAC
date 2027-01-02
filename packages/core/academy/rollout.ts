import { observe, type Target } from '../academy.ts';
import { createBench } from '../kube/bench.ts';
import { pass } from '../kube/boot.ts';
import { enter } from '../kube/desk.ts';
import { cond, copy, get, ownedBy, type World } from '../kube/world.ts';
import { namesOf, roundOf, shopWorks, worldOf, HOLD } from '../repair.ts';

export type Stuck = 'image' | 'env' | 'requests' | 'oom';
const revision = (o: any) => Number(o?.metadata.annotations?.['deployment.kubernetes.io/revision'] ?? 0);
export function rollout(w: World, target: Target) {
  const { ns, app } = target;
  const d = get(w, 'deployments', ns, app);
  if (!d) return null;
  const sets = ownedBy(w, 'replicasets', d).map(rs => {
    const c = rs.spec.template.spec.containers[0];
    const pods = ownedBy(w, 'pods', rs).filter(p => !p.metadata.deletionTimestamp).map(p => {
      const status = p.status?.containerStatuses?.[0];
      const last = status?.lastState?.terminated ?? status?.state?.terminated;
      const event = w.events.filter(e => e.involvedObject.uid === p.metadata.uid && e.type === 'Warning').at(-1);
      return {
        name: String(p.metadata.name), ready: cond(p, 'Ready')?.status === 'True',
        node: p.spec.nodeName as string | undefined, phase: p.status?.phase as string | undefined,
        reason: (cond(p, 'PodScheduled')?.reason ?? status?.state?.waiting?.reason ?? last?.reason) as string | undefined,
        last: last?.reason as string | undefined, code: last?.exitCode as number | undefined,
        restarts: Number(status?.restartCount ?? 0), warning: event && String(event.reason + ' · ' + event.message),
      };
    });
    return { id: String(rs.metadata.uid), name: String(rs.metadata.name), rev: revision(rs), pods,
      target: Number(rs.spec.replicas), ready: pods.filter(p => p.ready).length, image: String(c.image),
      cpu: c.resources?.requests?.cpu as string | undefined, memory: c.resources?.limits?.memory as string | undefined,
      request: c.resources?.requests?.memory as string | undefined, keys: (c.env ?? []).map(x => String(x.name)) as string[] };
  }).sort((a, b) => a.rev - b.rev);
  const current = sets.find(s => s.rev === revision(d));
  return { tick: w.t, uid: String(d.metadata.uid), desired: Number(d.spec.replicas), sets, current,
    stuck: current?.pods.find(p => !p.ready), updated: Number(d.status?.updatedReplicas ?? 0),
    ready: Number(d.status?.readyReplicas ?? 0), rev: revision(d), response: observe(w, target)?.response };
}
export type Rollout = NonNullable<ReturnType<typeof rollout>>;

export function incident(id: Stuck, seed: number) {
  const w = worldOf(id, seed), { ns, front, back } = namesOf(seed);
  const app = roundOf(id, seed).touch[0].split('/')[1];
  const target = { ns, app, client: app === front ? back : front, round: id + seed };
  const initial = rollout(w, target)!;
  const prior = initial.sets.find(s => s.rev < initial.rev && s.ready === initial.desired)!;
  const pod = initial.stuck!;
  const logs = `kubectl logs ${pod.name} -n ${ns} --previous`;
  const line = pod.restarts ? enter(copy(w), logs).out.split('\n')[0] : '';
  const queries = [`kubectl get rs -n ${ns} -l app=${app}`, `kubectl rollout history deploy/${app} -n ${ns}`,
    `kubectl describe pod ${pod.name} -n ${ns}`, `kubectl get events -n ${ns} --sort-by=.lastTimestamp`,
    ...(pod.restarts ? [logs] : []), `kubectl rollout status deploy/${app} -n ${ns}`];
  return { id, seed, initial, prior, target, line, queries, bench: createBench({}, w) };
}
export type Incident = ReturnType<typeof incident>;
export function failure({ initial: { stuck }, line }: Incident) {
  if (!stuck?.node && stuck?.reason === 'Unschedulable') return 'requests';
  if (stuck?.node && ['ErrImagePull', 'ImagePullBackOff'].includes(stuck.reason ?? '')) return 'image';
  if (stuck?.last === 'OOMKilled') return 'oom';
  if (stuck?.restarts && line.includes('required environment variable')) return 'env';
  return null;
}
export function stable(w: World, check: (copy: World) => boolean) {
  const next = copy(w);
  for (let t = 0; t <= HOLD; t++) {
    if (t) pass(next, 1);
    if (!check(next)) return false;
  }
  return true;
}
/** A rollback restores the earlier Pod template. A corrected new release belongs to a different exercise. */
export function rolledBack(lab: Incident, w: World) {
  const { initial, target, prior, seed } = lab;
  return stable(w, snap => {
    const r = rollout(snap, target);
    return !!r && r.tick > initial.tick && r.uid === initial.uid && r.rev > initial.rev &&
      r.current?.id === prior.id && r.current.ready === initial.desired && r.desired === initial.desired &&
      r.updated === r.desired && r.response?.ok === true && shopWorks(snap, namesOf(seed));
  });
}
