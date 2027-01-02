import { createBench } from '../kube/bench.ts';
import { cond, get, ownedBy, type World } from '../kube/world.ts';
import { ctxOf } from '../kube/apps.ts';
import { readFile } from '../kube/files.ts';
import { parseQuantity } from '../podstatus.ts';
import { namesOf, shopWorks } from '../repair.ts';
import { rollout, stable, type Incident } from './rollout.ts';

export function capacity(lab: Incident, w: World) {
  return stable(w, snap => {
    const r = rollout(snap, lab.target), c = r?.current;
    if (!r || !c || r.uid !== lab.initial.uid || r.desired !== lab.initial.desired ||
        r.updated !== r.desired || c.ready !== r.desired || c.image !== lab.initial.current?.image) return false;
    const same = (q: string | undefined, goal: string) => !!q && parseQuantity(q) === parseQuantity(goal);
    const sized = lab.id === 'requests' ? same(c.cpu, '50m') :
      lab.id === 'oom' && same(c.request, '128Mi') && same(c.memory, '256Mi');
    return sized && shopWorks(snap, namesOf(lab.seed));
  });
}

export const journal = { ns: 'notes', app: 'writer', claim: 'journal' };
export function diskSetup({ ns, app, claim }: typeof journal) {
  return [
    { apiVersion: 'v1', kind: 'Namespace', metadata: { name: ns } },
    { apiVersion: 'v1', kind: 'PersistentVolumeClaim', metadata: { name: claim },
      spec: { storageClassName: 'standard', accessModes: ['ReadWriteOnce'], resources: { requests: { storage: '1Gi' } } } },
    { apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name: app },
      spec: { replicas: 1, strategy: { type: 'Recreate' }, selector: { matchLabels: { app } },
        template: { metadata: { labels: { app } }, spec: {
          volumes: [{ name: 'file', persistentVolumeClaim: { claimName: claim } }, { name: 'temp', emptyDir: {} }],
          containers: [{ name: 'writer', image: 'busybox:1.37', command: ['sleep', '3600'], volumeMounts: [
            { name: 'file', mountPath: '/data' }, { name: 'temp', mountPath: '/scratch' },
          ] }],
        } } } },
  ];
}
export const docs = (objects: object[]) => objects.map(o => JSON.stringify(o)).join('\n---\n');
export function startDisk() {
  return createBench({ scene: { ns: journal.ns, setup: docs(diskSetup(journal)) } });
}
export function disk(w: World, { ns, app, claim } = journal) {
  const pvc = get(w, 'persistentvolumeclaims', ns, claim);
  const pv = pvc && get(w, 'persistentvolumes', null, pvc.spec.volumeName);
  const d = get(w, 'deployments', ns, app);
  const pods = d ? ownedBy(w, 'replicasets', d).flatMap(rs => ownedBy(w, 'pods', rs)).filter(p => !p.metadata.deletionTimestamp) : [];
  const p = pods.length === 1 ? pods[0] : null;
  const c = p?.spec.containers.find(c => c.name === 'writer');
  const x = c && ctxOf(w, p, c);
  const mount = (path: string) => p?.spec.volumes?.find(v => v.name === c?.volumeMounts?.find(m => m.mountPath === path)?.name);
  const bound = !!pvc && !!pv && !!p && !!x && !pv.metadata.deletionTimestamp && !pvc.metadata.deletionTimestamp &&
    pvc.status?.phase === 'Bound' && pv.status?.phase === 'Bound' && pv.spec.claimRef?.uid === pvc.metadata.uid &&
    mount('/data')?.persistentVolumeClaim?.claimName === claim && !!mount('/scratch')?.emptyDir &&
    d.spec.replicas === 1 && cond(p, 'Ready')?.status === 'True';
  return {
    tick: w.t, bound, owner: d?.metadata.uid as string | undefined,
    pod: p?.metadata.name as string | undefined, uid: p?.metadata.uid as string | undefined,
    claim, pvc: pvc?.metadata.uid as string | undefined, phase: pvc?.status?.phase as string | undefined,
    pv: pv?.metadata.uid as string | undefined, volume: pv?.metadata.name as string | undefined,
    policy: pv?.spec.persistentVolumeReclaimPolicy as string | undefined,
    note: x ? readFile(x, '/data/note') : null, temp: x ? readFile(x, '/scratch/note') : null,
  };
}
export type Disk = ReturnType<typeof disk>;
export function sameDisk(a: Disk, b: Disk) {
  return a.bound && b.bound && a.owner === b.owner && !!a.pv && a.pv === b.pv && a.pvc === b.pvc &&
    !!a.policy && a.policy === b.policy && b.tick > a.tick;
}
export function written(a: Disk, b: Disk) {
  return sameDisk(a, b) && a.uid === b.uid && !!b.note?.trim() && b.note === b.temp;
}
export function survived(a: Disk, b: Disk) {
  return sameDisk(a, b) && !!a.note?.trim() && a.note === a.temp && b.uid !== a.uid && b.note === a.note && b.temp === null;
}
export function diskCommands(r: Disk) {
  return ['kubectl get pods -o wide', 'kubectl get pvc', 'kubectl get pv',
    ...(r.volume ? [`kubectl describe pv ${r.volume}`] : []),
    ...(r.pod ? [`kubectl exec ${r.pod} -- cat /data/note`, `kubectl exec ${r.pod} -- cat /scratch/note`] : [])];
}
