// Pod columns against kubectl's printPod (pkg/printers/internalversion/printers.go, v1.34), and what the diagnosis calls "confirmed".
import { describe, it, expect } from 'vitest';
import { podView } from '../../packages/core/podstatus.ts';
import { diagnose, schedulingCauses } from '../../packages/core/diagnose.ts';
import { normalizeEvent, eventsFor } from '../../packages/core/events.ts';
import { canI, reviewGroups } from '../../packages/core/rbac.ts';

const ns = 'd', meta = { name: 'p', namespace: ns, uid: 'new' }; const cond = (type: string, status: string, x: any = {}) => ({ type, status, ...x });
const init = { initContainers: [{ name: 'i', image: 'a' }], containers: [{ name: 'a', image: 'b' }] };
const cs = (name: string, state: any, x: any = {}) => ({ name, ready: false, restartCount: 0, state, ...x }); const run = { running: {} };
const side = (ready: boolean, state: any, started = true) => ({ metadata: meta, spec: { initContainers: [{ name: 'proxy', image: 'a', restartPolicy: 'Always' }], containers: [{ name: 'app', image: 'b' }] },
  status: { phase: 'Running', conditions: [cond('Initialized', 'True'), cond('Ready', ready ? 'True' : 'False')], initContainerStatuses: [cs('proxy', state, { ready, started })], containerStatuses: [cs('app', run, { ready: true })] } });

describe('podView = kubectl get pods', () => {
  it.each<[string, any, any]>([
    ['unschedulable, has an init container', { metadata: meta, spec: init, status: { phase: 'Pending' } }, { status: 'Pending', ready: '0/1' }],
    ['evicted, no container statuses left', { metadata: meta, spec: init, status: { phase: 'Failed', reason: 'Evicted' } }, { status: 'Evicted', ready: '0/1', health: 'err' }],
    ['scheduling gate', { metadata: meta, spec: { containers: [{ name: 'a' }] }, status: { phase: 'Pending', conditions: [cond('PodScheduled', 'False', { reason: 'SchedulingGated' })] } }, { status: 'SchedulingGated' }],
    ['healthy sidecar', side(true, run), { status: 'Running', ready: '2/2', health: 'ok' }],
    ['sidecar runs but is not ready: the Pod is out of its Services', side(false, run), { status: 'Running', ready: '1/2', health: 'warn' }],
    ['sidecar crashes', side(false, { waiting: { reason: 'CrashLoopBackOff' } }, false), { status: 'Init:CrashLoopBackOff', ready: '1/2', health: 'err' }],
    ['finished Pod being deleted', { metadata: { ...meta, deletionTimestamp: 'x' }, spec: { containers: [{ name: 'a' }] }, status: { phase: 'Succeeded', containerStatuses: [cs('a', { terminated: { reason: 'Completed', exitCode: 0 } })] } }, { status: 'Completed', health: 'idle' }],
    ['init container restarted, the app did not', { metadata: meta, spec: init, status: { phase: 'Running', conditions: [cond('Initialized', 'True'), cond('Ready', 'True')], initContainerStatuses: [cs('i', { terminated: { exitCode: 0 } }, { ready: true, restartCount: 5 })], containerStatuses: [cs('a', run, { ready: true })] } }, { status: 'Running', restarts: 0 }],
    ['one container finished, one runs, Pod not Ready', { metadata: meta, spec: { containers: [{ name: 'a' }, { name: 'b' }] }, status: { phase: 'Running', conditions: [cond('Ready', 'False')], containerStatuses: [cs('a', { terminated: { exitCode: 0, reason: 'Completed' } }), cs('b', run, { ready: true })] } }, { status: 'NotReady', ready: '1/2' }],
    ['killed by a signal, no reason given', { metadata: meta, spec: { containers: [{ name: 'a' }] }, status: { phase: 'Failed', containerStatuses: [cs('a', { terminated: { exitCode: 137, signal: 9 } })] } }, { status: 'Signal:9', health: 'err' }],
  ])('%s', (_n, pod, want) => expect(podView(pod)).toMatchObject(want));
});

const ev = (note: string, uid = 'new', kind = 'Pod', name = 'p', last = '2026-01-01T01:00:00Z') => normalizeEvent({ metadata: { uid: note + last, name: 'x', namespace: ns }, regarding: { kind, name, namespace: ns, uid }, type: 'Warning', reason: 'Failed', note, deprecatedLastTimestamp: last });
const pull = { metadata: meta, spec: { containers: [{ name: 'c', image: 'acme/app:1' }] }, status: { phase: 'Pending', containerStatuses: [cs('c', { waiting: { reason: 'ImagePullBackOff', message: 'Back-off pulling image "acme/app:1"' } })] } };
const find = (s: any, events: any[] = []) => diagnose({ s, events }); const one = (s: any, rule: string, events: any[] = []) => find(s, events).find((f) => f.rule === rule)!;

describe('image pull: messages as containerd and the registries write them', () => {
  it.each([
    ['failed to resolve reference "docker.io/acme/app:1": pull access denied, repository does not exist or may require authorization: server message: insufficient_scope: authorization failed', /거절/],
    ['failed to resolve reference "ghcr.io/acme/app:1": failed to authorize: failed to fetch anonymous token: unexpected status from GET request to https://ghcr.io/token: 403 Forbidden', /인증 실패/],
    ['failed to pull and unpack image "docker.io/acme/app:1": no match for platform in manifest: not found', /CPU/],
    ['failed to resolve reference "docker.io/acme/app:1": docker.io/acme/app:1: not found', /레지스트리에 없음/],
    ['pulling from host registry-1.docker.io failed with status code [manifests 1]: 429 Too Many Requests - toomanyrequests: You have reached your unauthenticated pull rate limit', /한도 초과/],
    ['failed to do request: Head "https://r.example/v2/app/manifests/1": dial tcp: lookup r.example on 10.0.0.2:53: no such host', /접근할 수 없음/],
    ['failed to resolve reference "r.example/app@sha256:aa4031f0": r.example/app@sha256:aa4031f0: not found', /레지스트리에 없음/],
  ])('%s', (msg, want) => { const f = one({ pods: [pull] }, 'image-pull', [ev(`Failed to pull image "acme/app:1": ${msg}`)]); expect(f.summary).toMatch(want); expect(f.certainty).toBe('confirmed'); });
  it('two containers: each gets the cause of its own image', () => {
    const two = { ...pull, spec: { containers: [{ name: 'a', image: 'nginx:nope' }, { name: 'b', image: 'priv/x:1' }] }, status: { phase: 'Pending', containerStatuses: ['a', 'b'].map((n) => cs(n, { waiting: { reason: 'ImagePullBackOff' } })) } };
    const f = find({ pods: [two] }, [ev('Failed to pull image "nginx:nope": docker.io/library/nginx:nope: not found'), ev('Failed to pull image "priv/x:1": unexpected status: 401 Unauthorized'), ...['nginx:nope', 'priv/x:1'].flatMap((i) => [ev(`Back-off pulling image "${i}"`), ev('Error: ImagePullBackOff'), ev(`Back-off pulling image "${i}" again`)])]).filter((x) => x.rule === 'image-pull'); expect(f[0].summary).toMatch(/레지스트리에 없음/); expect(f[1].summary).toMatch(/인증 실패/);
  });
  it('words in the image name are not a cause', () => {
    const p = { ...pull, spec: { containers: [{ name: 'c', image: 'reg.example/denied-page:1' }] } }; expect(one({ pods: [p] }, 'image-pull', [ev('Failed to pull image "reg.example/denied-page:1": Head "https://reg.example/v2/denied-page/manifests/1": dial tcp: lookup reg.example: no such host')]).summary).toMatch(/접근할 수 없음/);
  });
  it('nor are words in the name of the registry', () => {
    const p = { ...pull, spec: { containers: [{ name: 'c', image: 'denied.example/app:1' }] } }; expect(one({ pods: [p] }, 'image-pull', [ev('Failed to pull image "denied.example/app:1": dial tcp: lookup denied.example: no such host')]).summary).toMatch(/접근할 수 없음/);
  });
  it('events of an earlier Pod with the same name are not evidence', () => {
    const f = one({ pods: [pull] }, 'image-pull', [ev('manifest unknown', 'old'), ev('unauthorized: authentication required')]); expect(f.summary).toMatch(/인증 실패/); expect(JSON.stringify(f.evidence)).not.toContain('manifest unknown');
  });
});
it('events: same object = same uid, except where the kubelet writes another one (Node name, static Pod hash)', () => {
  const list = [ev('a', 'old'), ev('b', 'new'), ev('c', 'hash'), ev('d', '')]; const texts = (o: any) => eventsFor(list, 'Pod', o).map((e) => e.message);
  expect(texts({ metadata: meta })).toEqual(['b', 'd']); expect(texts({ metadata: { ...meta, annotations: { 'kubernetes.io/config.mirror': 'hash' } } })).toEqual(['b', 'c', 'd']);
  // a Node event names no namespace and is stored in "default"
  const node = normalizeEvent({ metadata: { uid: 'n', name: 'x', namespace: 'default' }, involvedObject: { kind: 'Node', name: 'worker-1', uid: 'worker-1' }, type: 'Normal', reason: 'NodeNotReady', message: 'n' });
  expect(eventsFor([node], 'Node', { metadata: { name: 'worker-1', uid: 'real' } })).toHaveLength(1);
});

describe('lower or other findings when the state is intended or over', () => {
  const sc = { metadata: { name: 'std', annotations: { 'storageclass.kubernetes.io/is-default-class': 'true' } }, provisioner: 'csi.example', volumeBindingMode: 'WaitForFirstConsumer' };
  const pvc = (x: any) => ({ metadata: { name: 'data', namespace: ns }, spec: x, status: { phase: 'Pending' } });
  it('storageClassName "" is a choice (no provisioning), not the default class', () => {
    const f = find({ persistentvolumeclaims: [pvc({ storageClassName: '' })], storageclasses: [sc], pods: [] }); expect(f.map((x) => x.rule)).toEqual(['pvc-static']); expect(f[0].severity).toBe('warn');
    expect(find({ persistentvolumeclaims: [pvc({})], storageclasses: [sc], pods: [] })[0].rule).toBe('pvc-wffc');
  });
  const svc = { metadata: { name: 'web', namespace: ns }, spec: { selector: { app: 'web' }, ports: [{ port: 80 }] } };
  const dep = (name: string, replicas: number) => ({ metadata: { name, namespace: ns }, spec: { replicas, selector: { matchLabels: { app: 'web' } }, template: { metadata: { labels: { app: 'web' } } } }, status: {} });
  it('a Service whose workloads are scaled to 0 is a note, not an error', () => {
    const s = { services: [svc], endpointslices: [], pods: [] }; expect(one({ ...s, deployments: [dep('web', 0)] }, 'service-selector').severity).toBe('info');
    expect(one({ ...s, deployments: [dep('web', 0), dep('web2', 1)] }, 'service-selector').severity).toBe('err'); expect(one({ ...s, deployments: [] }, 'service-selector').severity).toBe('err');
  });
  it('an OOM kill the container has recovered from is lower and says when it was', () => {
    const pod = (state: any, ready: boolean) => ({ metadata: meta, spec: { containers: [{ name: 'a' }] }, status: { phase: 'Running', containerStatuses: [cs('a', state, { ready, restartCount: 1, lastState: { terminated: { reason: 'OOMKilled', exitCode: 137, finishedAt: '2026-01-01T00:00:00Z' } } })] } });
    const f = one({ pods: [pod(run, true)] }, 'oom'); expect(f.severity).toBe('warn'); expect(f.summary).toContain('2026-01-01T00:00:00Z'); expect(one({ pods: [pod({ waiting: { reason: 'CrashLoopBackOff' } }, false)] }, 'oom').severity).toBe('err');
  });
  it('a gated Pod is waiting on purpose', () => {
    const f = find({ pods: [{ metadata: meta, spec: { schedulingGates: [{ name: 'q.example/admission' }], containers: [{ name: 'a' }] }, status: { phase: 'Pending', conditions: [cond('PodScheduled', 'False', { reason: 'SchedulingGated', message: 'Scheduling is blocked due to non-empty scheduling gates' })] } }] });
    expect(f.map((x) => [x.rule, x.severity])).toEqual([['pod-gated', 'info']]); expect(f[0].summary).toContain('q.example/admission');
  });
  it('a sidecar that is not ready is reported', () => expect(one({ pods: [side(false, run)] }, 'readiness').summary).toContain('proxy'));
});
it.each([['3 Too many pods', 'Pod 수'], ["1 node(s) didn't satisfy existing pods anti-affinity rules", 'affinity'], ["1 node(s) didn't match pod anti-affinity rules", 'affinity']])('scheduler: %s', (m, want) => expect(schedulingCauses(`0/3 nodes are available: ${m}. preemption: 0/3 nodes are available: 3 No preemption victims found for incoming pod.`)[0].cause).toContain(want));
it('an access question about a ServiceAccount carries the groups every ServiceAccount has', () => {
  expect(reviewGroups('system:serviceaccount:kac-demo:default', [])).toEqual(['system:serviceaccounts', 'system:serviceaccounts:kac-demo', 'system:authenticated']);
  expect(reviewGroups('alice', ['dev'])).toEqual(['dev', 'system:authenticated']); expect(reviewGroups('system:anonymous', [])).toEqual(['system:unauthenticated']);
});
it('the printed can-i asks the same question: all namespaces, typed groups, quoted names', () => {
  const q = { verb: 'list', group: '', resource: 'pods' }; expect(canI({ ...q, user: '' })).toBe('kubectl auth can-i list pods -A'); expect(canI({ ...q, resource: 'nodes', user: '' })).toBe('kubectl auth can-i list nodes');
  expect(canI({ ...q, namespace: 'd', user: 'alice', groups: reviewGroups('alice', ['system:serviceaccounts']) })).toContain('--as-group=system:serviceaccounts'); expect(canI({ ...q, resource: '*', user: '' })).toBe("kubectl auth can-i list '*' -A"); expect(canI({ ...q, namespace: 'd', user: 'a b' })).toContain("--as='a b'");
});

describe('an old event is not the present cause', () => {
  const now = Date.parse('2026-01-01T02:00:00Z'), at = (min: number) => new Date(now - min * 60_000).toISOString(), say = (reason: string, kind: string, name: string, min: number, note: string) => normalizeEvent({ metadata: { uid: note, name: note, namespace: ns }, regarding: { kind, name, namespace: ns, uid: 'new' }, type: 'Warning', reason, note, deprecatedLastTimestamp: at(min), deprecatedCount: 3 }), rules = (s: any, e: any[]) => diagnose({ s, events: e, now }).map((f) => `${f.rule} ${f.severity}`);
  const pending = (state: any, more: any = {}) => ({ metadata: meta, spec: { nodeName: 'n', containers: [{ name: 'c', image: 'x' }], ...more.spec }, status: { phase: 'Pending', conditions: more.conditions ?? [], containerStatuses: [cs('c', state)], ...more.status } }), mount = [say('FailedMount', 'Pod', 'p', 30, 'MountVolume.SetUp failed for volume "v"')];
  it('volumes that are there by now', () => {
    expect(rules({ pods: [pending({ waiting: { reason: 'ContainerCreating' } })] }, mount)).toEqual(['mount-failed err']);
    expect(rules({ pods: [pending({ waiting: { reason: 'ImagePullBackOff' } })] }, mount)).not.toContain('mount-failed err');
    expect(rules({ pods: [pending({ waiting: { reason: 'PodInitializing' } }, { spec: { initContainers: [{ name: 'i', image: 'x' }] }, status: { initContainerStatuses: [cs('i', run)] } })] }, mount)).toEqual([]);
    expect(rules({ pods: [pending({ waiting: { reason: 'ContainerCreating' } }, { conditions: [cond('PodReadyToStartContainers', 'True')] })] }, mount)).toEqual([]);
    expect(rules({ pods: [pending({ waiting: { reason: 'PodInitializing' } }, { conditions: [cond('PodReadyToStartContainers', 'False')], spec: { initContainers: [{ name: 'i', image: 'x' }] }, status: { initContainerStatuses: [cs('i', { terminated: { exitCode: 0 } })] } })] }, mount)).toEqual(['mount-failed err']); // the node was started again
  });
  it('a StatefulSet that waits for its first Pod, not for the quota', () => {
    const set = (status: any, spec: any = {}) => ({ statefulsets: [{ metadata: meta, spec: { replicas: 3, ...spec }, status }] }), no = (min: number) => [say('FailedCreate', 'StatefulSet', 'p', min, 'exceeded quota')];
    expect(rules(set({ replicas: 1, readyReplicas: 1 }), no(5))).toEqual(['sts-unmet err']); expect(rules(set({ replicas: 1, readyReplicas: 0 }), no(5))).toEqual(['sts-unmet warn']); expect(rules(set({ replicas: 1, readyReplicas: 1 }), no(57))).toEqual(['sts-unmet warn']);
    const web = (i: number) => ({ metadata: { ...meta, name: `p-${i}`, uid: `u${i}`, ownerReferences: [{ kind: 'StatefulSet', name: 'p', controller: true }] }, spec: { nodeName: 'n', containers: [{ name: 'c', image: 'x' }] }, status: { phase: 'Running', conditions: [cond('Ready', 'False')], containerStatuses: [cs('c', run)] } }), sts = (pods: any[], e: any[]) => rules({ ...set({ replicas: pods.length, readyReplicas: 0 }), pods }, e).filter((r) => r.startsWith('sts')), miss = (i: number) => [say('FailedCreate', 'StatefulSet', 'p', 1, `create Pod p-${i} in StatefulSet p failed error: exceeded quota`)];
    expect(sts([web(1)], miss(0))).toEqual(['sts-unmet err']); expect(sts([web(0)], miss(1))).toEqual(['sts-unmet warn']);
  });
  it('a Job that counts per index says so', () => { const f = diagnose({ s: { jobs: [{ metadata: meta, spec: { completions: 3, backoffLimit: 2147483647, backoffLimitPerIndex: 1 }, status: { failed: 1, active: 1 } }] }, events: [], now })[0]; expect(f.rule).toBe('job-retrying'); expect(f.summary).toContain('인덱스마다 1회'); expect(JSON.stringify(f)).not.toContain('2147483647'); });
});
