// Every single extra action the lesson screens offer, at every step of every lesson: nobody is left stuck without a reason.
import { describe, it, expect } from 'vitest'; // imported by the detours-*.test.ts files, split so that they run side by side
import { LESSONS } from '../../packages/core/lessons.ts';
import { blockers } from '../../packages/core/blockers.ts';
import { IMAGES, type SimState } from '../../packages/core/sim.ts';
import { POLICY_LIBRARY } from '../../packages/core/netpol-lab.ts';
import { RBAC_LIBRARY } from '../../packages/core/rbac.ts';
import { Player } from './lesson-player.ts';

const pol = (id: string) => ({ type: 'apply', policy: structuredClone(POLICY_LIBRARY.find((x) => x.id === id)!.policy) });
const rb = (id: string) => ({ type: 'apply', obj: structuredClone(RBAC_LIBRARY.find((x) => x.id === id)!.obj) });

/** A terminal offers everything, so these are the slips people make: the wrong place, the wrong Namespace, deleting too much, a typo, clearing the screen, something the bench does not build. */
const SLIPS = ['clear', 'kubectl get podz', 'ssh worker-1', 'kubectl config set-context --current --namespace=kube-system', 'kubectl delete pods --all', 'kubectl delete deploy,sts,ds,job --all', 'kubectl scale deploy --all --replicas=0', 'kubectl port-forward svc/web 8080:80'];
/** Every single action the lesson screen offers at this moment. */
function offered(engine: string, st: any): any[] {
  if (engine === 'kube') return SLIPS.map((line) => ({ type: 'cmd', line }));
  if (engine === 'netpol') return POLICY_LIBRARY.flatMap((l) => [pol(l.id), { type: 'delete', namespace: 'shop', name: l.policy.metadata.name }]);
  if (engine === 'rbac') return RBAC_LIBRARY.flatMap((l) => [rb(l.id), { type: 'delete', kind: l.obj.kind, namespace: l.obj.metadata.namespace, name: l.obj.metadata.name }]);
  if (engine === 'storage') return [
    { type: 'createPV', name: 'pv-manual-5gi', capacity: 5, accessModes: ['ReadWriteOnce'], storageClassName: '', reclaimPolicy: 'Retain' },
    ...[['claim-manual', ''], ['data-fast', undefined], ['data-local', 'local-wffc'], ['my-claim', 'no-such-class'], ['my-claim', '']].map(([name, storageClassName]) => ({ type: 'createPVC', name, request: 3, storageClassName })),
    ...st.pvcs.flatMap((c: any) => [{ type: 'deletePVC', name: c.name }, ...['app', 'my-pod'].flatMap((name) => [undefined, 'worker-1', 'worker-2'].map((node) => ({ type: 'createPod', name, pvc: c.name, node })))]),
    ...st.pvs.map((v: any) => ({ type: 'deletePV', name: v.name })), ...st.pods.flatMap((p: any) => [{ type: 'deletePod', name: p.name }, { type: 'write', pod: p.name, text: 'x' }]),
  ];
  const s = st as SimState, web = { deployment: 'web' };
  return [
    ...[0, 1, 2, 5, 15, 40].map((replicas) => ({ type: 'scale', ...web, replicas })), ...[...IMAGES.good, IMAGES.bad, IMAGES.crash].map((image) => ({ type: 'setImage', ...web, image })), { type: 'rollback', ...web }, { type: 'addNode' },
    { type: 'setSelector', service: 'web', selector: { app: 'wbe' } }, { type: 'setTemplate', ...web, nodeSelector: { disktype: 'ssd' } }, { type: 'setTemplate', ...web, tolerations: [{ operator: 'Exists' }] },
    ...[1, 2, 3].map((minAvailable) => ({ type: 'createPDB', minAvailable })), { type: 'deletePDB' }, { type: 'createHPA', min: 2, max: 8, target: 50 }, { type: 'deleteHPA' }, ...[100, 600, 1200, 4000].map((load) => ({ type: 'setLoad', load })),
    ...s.pods.slice(0, 1).map((p) => ({ type: 'deletePod', pod: p.name })),
    ...s.nodes.flatMap((n) => [{ type: 'cordon', node: n.name, on: !n.unschedulable }, { type: 'drain', node: n.name }, { type: n.ready ? 'nodeDown' : 'nodeUp', node: n.name }, { type: 'taint', node: n.name, taint: { key: 'maintenance', effect: 'NoExecute' }, on: true }, { type: 'taint', node: n.name, taint: { key: 'dedicated', value: 'gpu', effect: 'NoSchedule' }, on: true }]),
  ];
}
export const detours = (pick: (lesson: string) => boolean) => describe('one detour at any step: the hints still finish the lesson, or the player says what is missing', () => {
  for (const l of LESSONS.filter((x) => pick(x.id))) it(l.id, { timeout: l.engine === 'kube' ? 120_000 : 40_000 }, () => {
    const p = new Player(l.id); const silent: string[] = []; let tried = 0, stuck = 0, opened = -1;
    for (let k = 0; k < 400 && !p.finished; k++) {
      if (p.i !== opened) {
        opened = p.i;
        for (const a of offered(l.engine ?? 'cluster', p.st)) {
          const q = p.fork(); tried++; q.act(a); q.tick(3); let from; do { from = q.i; q.follow(60); } while (q.i > from && !q.finished); if (q.finished) continue;
          stuck++; if (!blockers(l.engine ?? 'cluster', q.st, l.preset).length) silent.push(`step ${opened + 1} → stuck at ${q.i + 1}: ${JSON.stringify(a).slice(0, 110)}`);
        }
      }
      p.follow(1);
    }
    if (process.env.SHOW_DETOURS) console.log(`${l.id}: ${tried} detours, ${stuck} need the undo hint`);
    expect(p.finished).toBe(true); expect(silent).toEqual([]);
  });
});
