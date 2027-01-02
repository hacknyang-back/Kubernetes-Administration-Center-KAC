// One scene, two kinds of ownership. Label matches are intentionally independent of the UID chain.
import { createBench } from '../kube/bench.ts';
import { cond, get, list, ownedBy, owner, type World } from '../kube/world.ts';
import { matchMap } from '../selector.ts';

const nsObject = (name: string) => ({ apiVersion: 'v1', kind: 'Namespace', metadata: { name } });
const box = { name: 'web', image: 'nginx:1.28' };
const helper = { name: 'watch', image: 'busybox:1.37', command: ['sleep', '3600'] };
export function startBasics() {
  const setup = [
    nsObject('studio'), nsObject('archive'),
    ...['studio', 'archive'].map(namespace => ({
      apiVersion: 'v1', kind: 'Pod', metadata: { namespace, name: 'solo', labels: { app: 'preview' } },
      spec: { containers: [box, helper] },
    })),
    { apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name: 'site' },
      spec: { replicas: 2, selector: { matchLabels: { app: 'site' } },
        template: { metadata: { labels: { app: 'site' } }, spec: { containers: [box] } } } },
  ].map(x => JSON.stringify(x)).join('\n---\n');
  return createBench({ scene: { ns: 'studio', setup } });
}

function podInfo(p: any) {
  return {
    uid: String(p.metadata.uid), name: String(p.metadata.name), ns: String(p.metadata.namespace), label: p.metadata.labels?.app as string | undefined,
    owner: owner(p)?.name as string | undefined, ready: !p.metadata.deletionTimestamp && cond(p, 'Ready')?.status === 'True',
    phase: p.metadata.deletionTimestamp ? 'Terminating' : p.status?.phase as string | undefined,
    ip: p.status?.podIP as string | undefined,
    boxes: p.spec.containers.map(c => ({ name: String(c.name), image: String(c.image),
      ready: p.status?.containerStatuses?.some(s => s.name === c.name && s.ready) === true })) as { name: string; image: string; ready: boolean }[],
  };
}
export function inventory(w: World) {
  const ns = 'studio', d = get(w, 'deployments', ns, 'site');
  const sets = d ? ownedBy(w, 'replicasets', d) : [];
  const managed = sets.flatMap(rs => ownedBy(w, 'pods', rs)).filter(p => !p.metadata.deletionTimestamp).map(podInfo);
  const solo = (space: string) => {
    const p = get(w, 'pods', space, 'solo');
    return p ? podInfo(p) : null;
  };
  return {
    deletions: w.did.filter(d => d.ns === ns && d.kind === 'Pod' && d.verb === 'delete').map(d => ({ name: d.name, tick: d.t })),
    tick: w.t, uid: d?.metadata.uid as string | undefined, target: d?.spec.replicas as number | undefined,
    ready: managed.filter(p => p.ready).length, managed, sets: sets.map(rs => ({
      uid: String(rs.metadata.uid), name: String(rs.metadata.name), owner: String(owner(rs)?.name), target: Number(rs.spec.replicas),
    })),
    matching: list(w, 'pods', ns).filter(p => matchMap(d?.spec.selector?.matchLabels, p.metadata.labels)).length,
    solo: solo(ns), archive: solo('archive'),
  };
}
export type Inventory = ReturnType<typeof inventory>;
export const tasks = [
  'studio의 독립 Pod solo만 삭제하세요. archive의 동명 Pod와 관리되는 두 Pod를 보존하세요.',
  'site가 관리하는 Pod 한 개를 삭제하세요. 대체 Pod가 준비될 때까지 관찰하세요.',
  '필요한 수가 한 개로 줄었습니다. Deployment의 선언을 바꿔 한 개만 준비되게 하세요.',
  '접속량이 늘었습니다. 같은 Deployment에서 준비된 Pod를 세 개로 늘리세요.',
];
export function inspectStep(first: Inventory, prev: Inventory, now: Inventory, step: number) {
  if (!first.uid || !first.solo || !first.archive || !first.sets[0] || !first.managed.length ||
      now.uid !== first.uid || now.sets.length !== 1 || now.sets[0].uid !== first.sets[0].uid ||
      now.archive?.uid !== first.archive.uid || !now.archive.ready)
    return '보존할 객체가 바뀌었습니다. Namespace와 소유 관계를 확인하고 처음부터 시작하세요.';
  if (now.solo) return 'studio의 solo가 아직 있습니다. 삭제 대상의 이름과 -n으로 지정한 공간을 확인하세요.';
  const goal = [2, 2, 1, 3][step];
  if (!goal || now.tick <= prev.tick) return '이전 관찰 이후의 상태가 필요합니다. 먼저 과제를 수행하세요.';
  if (now.target !== goal) return 'Deployment의 spec.replicas를 확인하세요. Pod만 삭제해도 선언한 수는 그대로입니다.';
  if (now.sets[0].target !== goal || now.managed.length !== goal || now.ready !== goal || now.matching !== goal)
    return '선택된 수, 소유한 수와 Ready 수가 아직 목표에 맞지 않습니다. 시간을 진행한 뒤 Pod 상태를 확인하세요.';
  const replaced = prev.managed.filter(old => !now.managed.some(p => p.uid === old.uid)).length;
  if (step === 0 && replaced) return '처음 두 관리 Pod가 바뀌었습니다. 처음부터 독립 Pod만 삭제해 보세요.';
  if (step === 1 && replaced > 1) return '관리 Pod가 두 개 모두 바뀌었습니다. 이 판에서는 하나만 바뀐 모습을 볼 수 없습니다. 위의 ‘처음부터’를 눌러 다시 시작하세요.';
  if (step === 1 && replaced && !now.deletions.some(d => d.tick >= prev.tick &&
      prev.managed.some(p => p.name === d.name && !now.managed.some(q => q.uid === p.uid))))
    return 'Pod를 삭제한 것이 아니라 복제 수를 줄였다 늘려 Pod가 바뀌었습니다. 위의 ‘처음부터’를 눌러 다시 시작하고, 이번에는 Pod 하나만 삭제하세요.';
  if (step === 1 && !replaced) return '기존 Pod 중 정확히 하나의 UID가 바뀌어야 합니다. ReplicaSet이 소유한 Pod를 확인하세요.';
  return null;
}
export function basicQueries(i: Inventory, step: number) {
  const reads = ['kubectl get pods -A -l app=preview --show-labels', 'kubectl get deploy,rs,pods -n studio -o wide',
    'kubectl get pods -n studio --show-labels'];
  if (step === 0) reads.push('kubectl get pod solo -n studio -o yaml');
  if (step === 1 && i.managed[0]) reads.push(`kubectl get pod ${i.managed[0].name} -n studio -o yaml`);
  return reads;
}
