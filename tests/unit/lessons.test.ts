// The guided lessons as a student uses them: advance rule of the lesson player, hints, detours, and task orders the text allows.
import { describe, it, expect } from 'vitest';
import { act, createSim, run, tick, readyCount } from '../../packages/core/sim.ts';
import { POLICY_LIBRARY } from '../../packages/core/netpol-lab.ts';
import { blockers } from '../../packages/core/blockers.ts';
import { canI, RBAC_LIBRARY } from '../../packages/core/rbac.ts';
import { storageAct, createStorage, runStorage } from '../../packages/core/storage-sim.ts';
import { Player } from './lesson-player.ts';

const at = (id: string, step: number) => { const p = new Player(id); for (let k = 0; k < 300 && p.i < step - 1; k++) p.follow(1); expect(p.i).toBe(step - 1); return p; };
const pol = (id: string) => ({ type: 'apply', policy: structuredClone(POLICY_LIBRARY.find((x) => x.id === id)!.policy) });
const rb = (id: string) => ({ type: 'apply', obj: structuredClone(RBAC_LIBRARY.find((x) => x.id === id)!.obj) });

describe('HPA lesson follows the published algorithm', () => {
  const start = () => act(run(createSim({ replicas: 2, load: 150 }), 6), { type: 'createHPA', min: 2, max: 8, target: 50 });
  it('2 → 5 and stays there at 48%, because starting Pods count as 0% when scaling up', () => {
    let st = act(tick(start()), { type: 'setLoad', load: 1200 }); const seen = new Set<number>();
    for (let k = 0; k < 40; k++) { st = tick(st); seen.add(st.deployments[0].replicas); }
    expect([...seen]).toEqual([5]); expect(st.hpa!.lastUtil).toBe(48);
  });
  it('step 4 (hit the maximum) does not pass before the load is raised', () => {
    const p = at('hpa', 4); p.tick(60); expect(p.i).toBe(3); p.act({ type: 'setLoad', load: 4000 }); p.tick(12); expect(p.i).toBeGreaterThan(3);
  });
  it('the printed formula gives the printed recommendation at every tick', () => {
    let st = start(); let checked = 0;
    for (const load of [150, 1200, 4000, 100, 700, 0, 2500]) {
      st = act(st, { type: 'setLoad', load });
      for (let k = 0; k < 14; k++) {
        st = tick(st); const f = st.hpa!.formula!; const m = f.match(/^desired = ceil\(([\d ×/().]+)\) = (\d+)/)!; checked++;
        expect(Math.ceil(eval(m[1].replaceAll('×', '*')))).toBe(+m[2]);
        expect(f.replace(/ \(준비[^)]*\)$/, '').endsWith(String(st.deployments[0].replicas))).toBe(true);
      }
    }
    expect(checked).toBe(98);
  });
});

describe('sandbox objects do not hang', () => {
  it('unscheduled Pods disappear when deleted; old saves are cleaned up', () => {
    let st = run(act(run(createSim(), 6), { type: 'scale', deployment: 'web', replicas: 15 }), 4);
    st = run(act(st, { type: 'scale', deployment: 'web', replicas: 3 }), 10); expect(st.pods.length).toBe(3);
    const stale = structuredClone(st); stale.pods.push({ ...stale.pods[0], name: 'old', node: null, status: 'Terminating', ready: false }); expect(tick(stale).pods.some((p) => p.name === 'old')).toBe(false);
  });
  it('drain ends once the Pods it started with are gone, even after uncordon', () => {
    let st = act(run(createSim(), 6), { type: 'createPDB', minAvailable: 3 }); st = run(act(st, { type: 'drain', node: 'worker-1' }), 3); expect(st.draining).toEqual(['worker-1']);
    st = act(act(st, { type: 'cordon', node: 'worker-1', on: false }), { type: 'createPDB', minAvailable: 2 }); st = run(st, 40);
    expect(st.draining).toEqual([]); expect(readyCount(st)).toBe(3);
  });
  for (const mode of ['ReadWriteOnce', 'ReadWriteOncePod']) it(`two Pods on one ${mode} volume: the first one runs`, () => {
    let st = runStorage(storageAct(createStorage(), { type: 'createPVC', name: 'v', request: 1, storageClassName: 'fast', accessModes: [mode] }), 4);
    st = storageAct(storageAct(st, { type: 'createPod', name: 'a', pvc: 'v', node: 'worker-1' }), { type: 'createPod', name: 'b', pvc: 'v', node: 'worker-2' });
    st = runStorage(st, 20); expect(st.pods.filter((p) => p.status === 'Running').map((p) => p.name)).toEqual(['a']);
    st = runStorage(storageAct(st, { type: 'deletePod', name: 'a' }), 5); expect(st.pods.map((p) => p.status)).toEqual(['Running']);
  });
  it('a node chosen with nodeSelector is respected: a volume on another node leaves the Pod Pending', () => {
    let st = runStorage(storageAct(storageAct(createStorage(), { type: 'createPVC', name: 'v', request: 1, storageClassName: 'local-wffc' }), { type: 'createPod', name: 'a', pvc: 'v', node: 'worker-1' }), 6);
    st = runStorage(storageAct(runStorage(storageAct(st, { type: 'deletePod', name: 'a' }), 3), { type: 'createPod', name: 'b', pvc: 'v', node: 'worker-2' }), 6);
    expect(st.pods[0].status).toBe('Pending'); expect(st.log.at(-1)!.message).toContain("didn't match PersistentVolume's node affinity");
    expect(st.log.filter((e) => e.message.includes('nodeSelector')).map((e) => /hostname=([\w-]+)/.exec(e.message)![1])).toEqual(['worker-1', 'worker-2']);
  });
});

describe('a step passes when its task is done, in any order the text allows', () => {
  it('netpol 2: allow rule first, then the deny policy', () => { const p = at('netpol', 2); p.act(pol('fe-to-be')); p.act(pol('deny-ingress')); expect(p.i).toBeGreaterThan(1); });
  it('netpol 4: DNS allowed first, then the deny policy', () => { const p = at('netpol', 4); p.act(pol('allow-dns')); p.act(pol('deny-egress')); expect(p.i).toBeGreaterThan(3); });
  it('service 3: with 4 replicas', () => { const p = at('service', 3); p.act({ type: 'scale', deployment: 'web', replicas: 4 }); p.tick(6); p.act({ type: 'setSelector', service: 'web', selector: { app: 'web' } }); p.tick(4); expect(p.finished).toBe(true); });
  it('rbac 5: node-reader bound first', () => { const p = at('rbac', 5); p.act(rb('cr-node-reader')); p.act(rb('crb-team-nodes')); expect(p.i).toBe(4); p.act(rb('rb-team-view')); expect(p.i).toBeGreaterThan(4); });
  it('self-healing 2: deleting an HPA is not deleting a Pod', () => { const p = at('self-healing', 2); p.act({ type: 'createHPA', min: 2, max: 8, target: 50 }); p.act({ type: 'deleteHPA' }); expect(p.i).toBe(1); });
  it('storage 6: data must be written before the Pod is replaced', () => {
    const p = at('storage', 6); const app = { type: 'createPod', name: 'app', pvc: 'data-local' };
    p.act({ type: 'deletePod', name: 'app' }); p.act(app); p.tick(5); p.act({ type: 'write', pod: 'app', text: 'x' }); expect(p.i).toBe(5);
    p.act({ type: 'deletePod', name: 'app' }); p.act(app); p.tick(5); expect(p.i).toBe(6);
  });
});

describe('the commands shown do what the screen says', () => {
  const u = { user: 'system:serviceaccount:dev:ci-bot' };
  it('can-i: a subresource is a flag, a slash means an object name', () => {
    expect(canI({ ...u, verb: 'get', group: '', resource: 'pods', subresource: 'log', namespace: 'dev' })).toBe('kubectl auth can-i get pods --subresource=log -n dev --as=system:serviceaccount:dev:ci-bot');
    expect(canI({ user: 'alice', groups: ['dev-team', 'system:authenticated'], verb: 'patch', group: 'apps', resource: 'deployments', subresource: 'scale', name: 'web', namespace: 'dev' })).toBe('kubectl auth can-i patch deployments.apps/web --subresource=scale -n dev --as=alice --as-group=dev-team');
    expect(canI({ user: '', verb: 'list', group: '', resource: 'nodes' })).toBe('kubectl auth can-i list nodes');
  });
  it('nodeSelector: labels to drop are set to null, because the patch merges maps', () => {
    const cmd = (from: Record<string, string>, to: Record<string, string>) => act(act(createSim(), { type: 'setTemplate', deployment: 'web', nodeSelector: from }), { type: 'setTemplate', deployment: 'web', nodeSelector: to }).log.findLast((e) => e.reason === 'Patch')!.message;
    expect(cmd({ disktype: 'ssd' }, {})).toContain('"nodeSelector":{"disktype":null}'); expect(cmd({ disktype: 'ssd' }, { zone: 'b' })).toContain('"nodeSelector":{"disktype":null,"zone":"b"}');
  });
});
describe('only things a cluster records as Events are marked as Events', () => {
  it('a stalled rollout is a condition, a released volume is a phase', () => {
    const st = run(act(run(createSim(), 6), { type: 'setImage', deployment: 'web', image: 'nginx:1.28-typo' }), 40); expect(st.log.find((e) => e.reason === 'ProgressDeadlineExceeded')!.kind).toBe('step');
    let v = runStorage(storageAct(createStorage(), { type: 'createPVC', name: 'v', request: 1, storageClassName: 'archive' }), 4); v = runStorage(storageAct(v, { type: 'deletePVC', name: 'v' }), 3);
    expect(v.log.find((e) => e.reason === 'Released')!.kind).toBe('step');
  });
  it('a Pod the scheduler refuses for ReadWriteOncePod was never assigned to a node', () => {
    let st = runStorage(storageAct(createStorage(), { type: 'createPVC', name: 'v', request: 1, storageClassName: 'fast', accessModes: ['ReadWriteOncePod'] }), 4);
    st = runStorage(storageAct(storageAct(st, { type: 'createPod', name: 'a', pvc: 'v' }), { type: 'createPod', name: 'b', pvc: 'v' }), 6);
    expect(st.log.some((e) => e.object === 'Pod/b' && e.reason === 'Scheduled')).toBe(false); expect(st.pods.find((p) => p.name === 'b')!.node).toBeNull();
  });
});

describe('no step passes without its task', () => {
  const web = { deployment: 'web' }; const off = (node: string) => ({ type: 'nodeDown', node });
  it('scaling to 0 is not "all ready"', () => { const p = new Player('self-healing'); p.act({ type: 'scale', ...web, replicas: 0 }); p.tick(8); expect(p.i).toBe(0); });
  it('node failure: recovering at once shows no eviction', () => { const p = at('node-failure', 3); const node = p.st.nodes.find((n: any) => !n.ready).name; p.act({ type: 'nodeUp', node }); p.tick(10); expect(p.i).toBe(2); p.follow(60); expect(p.finished).toBe(true); });
  it('rbac 3: a click made in an earlier step does not count', () => { const p = new Player('rbac'); p.select('ci-logs'); p.act(rb('role-pod-reader')); p.act(rb('rb-ci-pod-reader')); expect(p.i).toBe(2); p.select('ci-logs'); expect(p.i).toBe(3); });
  it('drain 3: draining another node does not count', () => { const p = at('drain', 3); p.act({ type: 'drain', node: 'worker-2' }); for (const x of p.st.pods.filter((x: any) => x.node === 'worker-1')) p.act({ type: 'deletePod', pod: x.name }); p.tick(20); expect(p.i).toBe(2); });
  it('rolling update 4: the rollback must follow the broken image', () => {
    const p = at('rolling-update', 3); p.act({ type: 'rollback', ...web }); p.tick(12); p.act({ type: 'setImage', ...web, image: 'nginx:1.28-typo' }); p.tick(8); expect(p.i).toBe(3); p.act({ type: 'setImage', ...web, image: 'nginx:1.28' }); p.tick(12); expect(p.i).toBe(3);
  });
  it('pdb 6: an eviction from before the node failure does not count', () => { const p = at('pdb', 2); p.act({ type: 'taint', node: 'worker-1', taint: { key: 'maintenance', effect: 'NoExecute' }, on: true }); p.tick(6); p.act({ type: 'taint', node: 'worker-1', taint: { key: 'maintenance', effect: 'NoExecute' }, on: false }); for (let k = 0; k < 200 && p.i < 5; k++) p.follow(1); expect(p.i).toBe(5); p.tick(3); expect(p.i).toBe(5); p.act(off('worker-3')); p.tick(10); expect(p.finished).toBe(true); });
  it('hpa 4: the limit reached must be the maximum', () => { const p = at('hpa', 4); p.act({ type: 'setLoad', load: 100 }); for (let k = 0; k < 14; k++) { p.act({ type: 'scale', ...web, replicas: 8 }); p.tick(); } expect(p.i).toBe(3); });
});
describe('details found in review', () => {
  it('HPA leaves a Deployment at 0 replicas alone', () => { const st = run(act(act(run(createSim(), 6), { type: 'createHPA', min: 2, max: 8, target: 50 }), { type: 'scale', deployment: 'web', replicas: 0 }), 10); expect(st.deployments[0].replicas).toBe(0); expect(st.hpa!.formula).toContain('ScalingDisabled'); });
  it('rounding to the same number is not explained as tolerance', () => { const st = run(act(act(run(createSim(), 6), { type: 'createHPA', min: 2, max: 8, target: 50 }), { type: 'setLoad', load: 600 }), 2); expect(st.hpa!.formula).toBe('desired = ceil(3 × 40 / 50) = 3'); });
  it('a second PDB value is a patch, not another create', () => { const st = act(act(createSim(), { type: 'createPDB', minAvailable: 2 }), { type: 'createPDB', minAvailable: 3 }); expect(st.log.findLast((e) => e.actor === 'user')!.message).toContain('kubectl patch pdb web'); });
  it('can-i keeps groups that --as does not add by itself', () => expect(canI({ user: 'bob', groups: ['system:masters', 'system:authenticated'], verb: 'get', group: '', resource: 'nodes' })).toContain('--as-group=system:masters'));
  it('an old save with two assigned ReadWriteOncePod Pods still runs only one', () => {
    let st = runStorage(storageAct(createStorage(), { type: 'createPVC', name: 'v', request: 1, storageClassName: 'fast', accessModes: ['ReadWriteOncePod'] }), 4);
    st = storageAct(storageAct(st, { type: 'createPod', name: 'a', pvc: 'v' }), { type: 'createPod', name: 'b', pvc: 'v' }); for (const p of st.pods) { p.node = 'worker-1'; p.status = 'ContainerCreating'; }
    expect(runStorage(st, 6).pods.filter((p) => p.status === 'Running')).toHaveLength(1);
  });
  it('the hint names a cordoned node that still holds Pods, and an added node', () => {
    const st = act(act(run(createSim(), 6), { type: 'cordon', node: 'worker-1', on: true }), { type: 'addNode' }); const text = blockers('cluster', st).join('\n'); expect(text).toContain('worker-1에 Pod 1개가 남아 있습니다'); expect(text).toContain('워커가 4대');
  });
});

describe('found in the second review', () => {
  const web = { deployment: 'web' }; const maint = (on: boolean) => ({ type: 'taint', node: 'worker-1', taint: { key: 'maintenance', effect: 'NoExecute' }, on });
  it('rolling update 4: a rollback of an earlier typo does not count, and "보여 주기" still finishes', () => {
    const p = at('rolling-update', 2); const img = (image: string) => p.act({ type: 'setImage', ...web, image });
    img('nginx:1.28-typo'); p.act({ type: 'rollback', ...web }); p.tick(10); img('nginx:1.28'); p.tick(12); img('nginx:1.28-typo'); p.tick(8); expect(p.i).toBe(3);
    img('nginx:1.28'); p.tick(12); expect(p.i).toBe(3); p.follow(60); expect(p.finished).toBe(true);
  });
  it('rolling update 4: rolling back twice returns to the typo; "보여 주기" still finishes', () => { const p = at('rolling-update', 4); p.act({ type: 'rollback', ...web }); p.act({ type: 'rollback', ...web }); p.follow(60); expect(p.finished).toBe(true); });
  it('node failure 3: an eviction by a taint does not count', () => {
    const p = at('node-failure', 2); p.act(maint(true)); p.tick(6); p.act(maint(false)); p.tick(8);
    p.act({ type: 'nodeDown', node: 'worker-2' }); p.tick(1); p.act({ type: 'nodeUp', node: 'worker-2' }); p.tick(10); expect(p.i).toBe(2); p.follow(60); expect(p.finished).toBe(true);
  });
  it('node failure 3: an empty node went down, "보여 주기" still finishes', () => { const p = at('node-failure', 2); p.act({ type: 'addNode' }); p.act({ type: 'nodeDown', node: 'worker-4' }); p.follow(80); expect(p.finished).toBe(true); });
  it('HPA at 0 replicas has no utilisation', () => { const st = run(act(run(act(run(createSim(), 6), { type: 'createHPA', min: 2, max: 8, target: 50 }), 3), { type: 'scale', ...web, replicas: 0 }), 6); expect(st.hpa!.lastUtil).toBeNull(); });
});
