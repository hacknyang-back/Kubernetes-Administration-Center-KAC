// Where may a Pod go? The scheduler of a real cluster is asked about every node.
import { add, alive, apply, box, cond, dep, fate, isReady, mayGo, NODES, pod, quiet, ready, SLEEP } from './make.ts';
import type { Ground } from './ground.ts';

const to = (id: string, spec: any, more: any = {}) => add('sched', id, (g) => { for (const o of more.before ?? []) quiet(g, o); if (more.wait) ready(g, more.wait); return mayGo(g, pod('p', spec, more.labels)); }, more.alone ? { alone: true } : {});
const need = (...terms: any[]) => ({ affinity: { nodeAffinity: { requiredDuringSchedulingIgnoredDuringExecution: { nodeSelectorTerms: terms } } } }), ex = (key: string, operator: string, values?: string[]) => ({ matchExpressions: [{ key, operator, ...(values ? { values } : {}) }] });
const CP = 'node-role.kubernetes.io/control-plane', ZONE = 'topology.kubernetes.io/zone', HOST = 'kubernetes.io/hostname';

to('plain', {});
// tolerations against the taint of the control plane (no value, NoSchedule)
to('tol-exists', { tolerations: [{ key: CP, operator: 'Exists', effect: 'NoSchedule' }] });
to('tol-equal-empty', { tolerations: [{ key: CP, operator: 'Equal', effect: 'NoSchedule' }] });
to('tol-equal-wrong-value', { tolerations: [{ key: CP, operator: 'Equal', value: 'true', effect: 'NoSchedule' }] });
to('tol-no-effect', { tolerations: [{ key: CP, operator: 'Exists' }] });
to('tol-wrong-effect', { tolerations: [{ key: CP, operator: 'Exists', effect: 'NoExecute' }] });
to('tol-everything', { tolerations: [{ operator: 'Exists' }] });
to('tol-default-operator', { tolerations: [{ key: CP }] });
// nodeSelector and node affinity
to('selector-zone', { nodeSelector: { [ZONE]: 'zone-a' } });
to('selector-none', { nodeSelector: { disk: 'ssd' } });
to('selector-cp-no-toleration', { nodeSelector: { [CP]: '' } });
to('affinity-in', need(ex(ZONE, 'In', ['zone-b', 'zone-z'])));
to('affinity-notin', need(ex(ZONE, 'NotIn', ['zone-a'])));
to('affinity-notin-missing-label', { ...need(ex(ZONE, 'NotIn', ['zone-a'])), tolerations: [{ operator: 'Exists' }] });
to('affinity-exists', { ...need(ex(ZONE, 'Exists')), tolerations: [{ operator: 'Exists' }] });
to('affinity-doesnotexist', { ...need(ex(ZONE, 'DoesNotExist')), tolerations: [{ operator: 'Exists' }] });
to('affinity-terms-or', need(ex(ZONE, 'In', ['zone-a']), ex(HOST, 'In', ['worker-2'])));
to('affinity-expressions-and', need({ matchExpressions: [...ex(ZONE, 'In', ['zone-a']).matchExpressions, ...ex(HOST, 'In', ['worker-2']).matchExpressions] }));
to('affinity-and-selector', { ...need(ex(ZONE, 'Exists')), nodeSelector: { [HOST]: 'worker-2' } });
to('affinity-preferred-only', { affinity: { nodeAffinity: { preferredDuringSchedulingIgnoredDuringExecution: [{ weight: 100, preference: ex('disk', 'Exists') }] } } });
add('sched', 'affinity-gt-lt', (g) => { g.k('kubectl label node worker-1 rank=5'); g.k('kubectl label node worker-2 rank=50'); const r = { gt: mayGo(g, pod('p', need(ex('rank', 'Gt', ['5'])))), lt: mayGo(g, pod('p', need(ex('rank', 'Lt', ['50'])))) }; g.q('kubectl label node worker-1 worker-2 rank-'); return r; }, { alone: true });
add('sched', 'affinity-empty-terms', (g) => { apply(g, pod('p', need())); });
// affinity between Pods
const near = (kind: 'podAffinity' | 'podAntiAffinity', term: any) => ({ affinity: { [kind]: { requiredDuringSchedulingIgnoredDuringExecution: [{ topologyKey: HOST, labelSelector: { matchLabels: { app: 'db' } }, ...term }] } } }), db = (node = 'worker-1', labels: any = { app: 'db' }, spec: any = {}) => pod('db', { nodeName: node, ...spec }, labels);
to('pod-affinity-host', near('podAffinity', {}), { before: [db()], wait: 1 });
to('pod-affinity-zone', near('podAffinity', { topologyKey: ZONE }), { before: [db()], wait: 1 });
to('pod-affinity-nobody', near('podAffinity', {}));
to('pod-affinity-self', near('podAffinity', { labelSelector: { matchLabels: { app: 'p' } } }));
to('pod-affinity-other-namespace', near('podAffinity', { labelSelector: { matchLabels: { 'k8s-app': 'kube-dns' } } }));
to('pod-affinity-named-namespace', { tolerations: [{ operator: 'Exists' }], ...near('podAffinity', { labelSelector: { matchLabels: { component: 'etcd' } }, namespaces: ['kube-system'] }) });
to('pod-affinity-all-namespaces', { tolerations: [{ operator: 'Exists' }], ...near('podAffinity', { labelSelector: { matchLabels: { component: 'etcd' } }, namespaceSelector: {} }) });
to('pod-anti-host', near('podAntiAffinity', {}), { before: [db()], wait: 1 });
to('pod-anti-zone', { tolerations: [{ operator: 'Exists' }], ...near('podAntiAffinity', { topologyKey: ZONE }) }, { before: [db()], wait: 1 });
to('pod-anti-seen-from-the-other-side', {}, { before: [db('worker-1', { app: 'db' }, near('podAntiAffinity', { labelSelector: { matchLabels: { app: 'p' } } }))], wait: 1 });
to('pod-anti-all-hosts', near('podAntiAffinity', {}), { before: [db(), { ...db('worker-2'), metadata: { name: 'db2', labels: { app: 'db' } } }], wait: 2 });
to('pod-anti-preferred', { affinity: { podAntiAffinity: { preferredDuringSchedulingIgnoredDuringExecution: [{ weight: 100, podAffinityTerm: { topologyKey: HOST, labelSelector: { matchLabels: { app: 'db' } } } }] } } }, { before: [db()], wait: 1 });
to('pod-affinity-finished-pod', near('podAffinity', {}), { before: [pod('db', { nodeName: 'worker-1', restartPolicy: 'Never', containers: [{ name: 'c', image: 'busybox:1.37', command: ['true'] }] }, { app: 'db' })] });
// spreading
const spread = (...c: any[]) => ({ topologySpreadConstraints: c.map((x) => ({ maxSkew: 1, topologyKey: HOST, whenUnsatisfiable: 'DoNotSchedule', labelSelector: { matchLabels: { app: 'db' } }, ...x })) }), two = [db(), { ...db(), metadata: { name: 'db2', labels: { app: 'db' } } }], one = [db()];
to('spread-self-counts', spread({}), { before: one, wait: 1, labels: { app: 'db' } });
to('spread-self-does-not-match', spread({}), { before: one, wait: 1 });
to('spread-self-does-not-match-two', spread({}), { before: two, wait: 2 });
to('spread-skew-2', spread({ maxSkew: 2 }), { before: two, wait: 2, labels: { app: 'db' } });
to('spread-zone', spread({ topologyKey: ZONE }), { before: one, wait: 1, labels: { app: 'db' } });
to('spread-zone-node-without-label', { ...spread({ topologyKey: ZONE }), tolerations: [{ operator: 'Exists' }] }, { before: one, wait: 1, labels: { app: 'db' } });
to('spread-ignores-taints-by-default', spread({}), { before: [db(), { ...db('worker-2'), metadata: { name: 'db2', labels: { app: 'db' } } }], wait: 2, labels: { app: 'db' } });
to('spread-honors-taints', spread({ nodeTaintsPolicy: 'Honor' }), { before: [db(), { ...db('worker-2'), metadata: { name: 'db2', labels: { app: 'db' } } }], wait: 2, labels: { app: 'db' } });
to('spread-node-affinity-honored', { ...spread({}), nodeSelector: { [HOST]: 'worker-1' } }, { before: two, wait: 2, labels: { app: 'db' } });
to('spread-node-affinity-ignored', { ...spread({ nodeAffinityPolicy: 'Ignore' }), nodeSelector: { [HOST]: 'worker-1' } }, { before: two, wait: 2, labels: { app: 'db' } });
to('spread-min-domains', spread({ minDomains: 5 }), { before: one, wait: 1, labels: { app: 'db' } });
to('spread-min-domains-met', spread({ topologyKey: ZONE, minDomains: 2 }), { before: one, wait: 1, labels: { app: 'db' } });
to('spread-schedule-anyway', spread({ whenUnsatisfiable: 'ScheduleAnyway' }), { before: two, wait: 2, labels: { app: 'db' } });
to('spread-two-rules', spread({}, { topologyKey: ZONE, maxSkew: 2 }), { before: two, wait: 2, labels: { app: 'db' } });
to('spread-label-keys', { ...spread({ matchLabelKeys: ['ver'] }) }, { before: [db('worker-1', { app: 'db', ver: '1' })], wait: 1, labels: { app: 'db', ver: '2' } });
// resources: a node gives 2 CPUs and 3900Mi
const cpu = (n: string, more: any = {}) => box({ resources: { requests: { cpu: n } }, ...more });
to('cpu-too-much', { containers: cpu('3') });
to('cpu-most-of-a-node', { containers: cpu('1500m') });
to('memory-too-much', { containers: box({ resources: { requests: { memory: '5Gi' } } }) });
to('cpu-and-memory-too-much', { containers: box({ resources: { requests: { cpu: '9', memory: '9Gi' } } }) });
to('limits-count-as-requests', { containers: box({ resources: { limits: { cpu: '3' } } }) });
to('two-containers-add-up', { containers: [...cpu('1200m'), ...box({ resources: { requests: { cpu: '1200m' } } }, 'd')] });
to('init-the-larger-counts', { initContainers: box({ resources: { requests: { cpu: '3' } }, command: ['true'] }, 'i'), containers: cpu('100m') });
to('init-does-not-add', { initContainers: box({ resources: { requests: { cpu: '1200m' } }, command: ['true'] }, 'i'), containers: cpu('1200m') });
to('sidecar-adds', { initContainers: box({ resources: { requests: { cpu: '1200m' } }, restartPolicy: 'Always' }, 's'), containers: cpu('1200m') });
to('sidecar-then-init', { initContainers: [...box({ resources: { requests: { cpu: '1200m' } }, restartPolicy: 'Always' }, 's'), ...box({ resources: { requests: { cpu: '1200m' } }, command: ['true'] }, 'i')], containers: cpu('100m') });
to('init-then-sidecar', { initContainers: [...box({ resources: { requests: { cpu: '1200m' } }, command: ['true'] }, 'i'), ...box({ resources: { requests: { cpu: '1200m' } }, restartPolicy: 'Always' }, 's')], containers: cpu('100m') });
to('unknown-resource', { containers: box({ resources: { limits: { 'example.com/gpu': 1 } } }) });
to('cpu-taken-by-another', { containers: cpu('1200m') }, { before: [pod('big', { nodeName: 'worker-1', containers: cpu('1200m') })], wait: 1, alone: true });
to('finished-pods-give-back', { containers: cpu('1200m') }, { before: [pod('big', { nodeName: 'worker-1', restartPolicy: 'Never', containers: [{ name: 'c', image: 'busybox:1.37', command: ['true'], resources: { requests: { cpu: '1200m' } } }] })], alone: true });
to('ephemeral-storage-too-much', { containers: box({ resources: { requests: { 'ephemeral-storage': '9Ti' } } }) });
// ports of the node
const port = (p: any) => box({ ports: [{ containerPort: 80, hostPort: 8099, ...p }] }), holds = (id: string, mine: any, theirs: any, more: any = {}) => to(id, { containers: port(mine), ...more }, { before: [pod('holder', { nodeName: 'worker-1', containers: port(theirs) })], wait: 1, alone: true });
holds('hostport-taken', {}, {});
holds('hostport-other-protocol', { protocol: 'UDP' }, {});
holds('hostport-other-address', { hostIP: '127.0.0.1' }, { hostIP: '127.0.0.2' });
holds('hostport-one-address-against-all', { hostIP: '127.0.0.1' }, {});
to('hostport-of-a-sidecar', { initContainers: [{ name: 's', ...SLEEP, restartPolicy: 'Always', ports: [{ containerPort: 80, hostPort: 8099 }] }] }, { before: [pod('holder', { nodeName: 'worker-1', containers: port({}) })], wait: 1, alone: true });
// what does not go through the scheduler, or never starts
add('sched', 'nodename-ignores-taint', (g) => { apply(g, pod('p', { nodeName: 'cp-1' })); ready(g, 1); return fate(g.get('pods', 'p')); });
add('sched', 'nodename-too-big', (g) => { apply(g, pod('p', { nodeName: 'worker-1', containers: cpu('3') })); return g.still(() => { const s = g.get('pods', 'p')?.status; return { phase: s?.phase, reason: s?.reason ?? null, message: s?.message ?? null }; }); });
add('sched', 'nodename-not-in-cluster', (g) => { apply(g, pod('p', { nodeName: 'nowhere' })); return g.still(() => { const p = g.get('pods', 'p'); return p ? { phase: p.status.phase, conditions: (p.status.conditions ?? []).map((c: any) => c.type) } : null; }, { least: 8 }); });
add('sched', 'nodename-against-selector', (g) => { apply(g, pod('p', { nodeName: 'worker-1', nodeSelector: { disk: 'ssd' } })); return g.still(() => { const s = g.get('pods', 'p')?.status; return { phase: s?.phase, reason: s?.reason ?? null, message: s?.message ?? null }; }); });
add('sched', 'gate', (g) => { apply(g, pod('p', { schedulingGates: [{ name: 'example.com/wait' }] })); const c = g.still(() => cond(g.get('pods', 'p'), 'PodScheduled')); const before = { status: c?.status, reason: c?.reason, message: c?.message }; g.k(`kubectl patch pod p --type=json -p '[{"op":"remove","path":"/spec/schedulingGates"}]'`); return { before, after: ready(g, 1) }; });
add('sched', 'other-scheduler', (g) => { apply(g, pod('p', { schedulerName: 'mine' })); return g.still(() => { const p = g.get('pods', 'p'); return { phase: p?.status?.phase, conditions: p?.status?.conditions ?? [] }; }, { least: 8 }); });
add('sched', 'taint-noschedule', (g) => { g.k('kubectl taint node worker-1 team=data:NoSchedule'); const r = { bare: mayGo(g, pod('p')), right: mayGo(g, pod('p', { tolerations: [{ key: 'team', value: 'data', effect: 'NoSchedule' }] })), wrong: mayGo(g, pod('p', { tolerations: [{ key: 'team', value: 'web' }] })) }; g.k('kubectl taint node worker-1 team-'); return r; }, { alone: true });
add('sched', 'taint-both-workers', (g) => { g.k('kubectl taint node worker-1 worker-2 team=data:NoSchedule'); const r = mayGo(g, pod('p')); g.k('kubectl taint node worker-1 worker-2 team:NoSchedule-'); return r; }, { alone: true });
add('sched', 'taint-prefer', (g) => { g.k('kubectl taint node worker-1 slow=:PreferNoSchedule'); const r = mayGo(g, pod('p')); g.k('kubectl taint node worker-1 slow-'); return r; }, { alone: true });
add('sched', 'taint-noexecute', (g) => {
  quiet(g, pod('bare', { nodeName: 'worker-1' }), pod('stays', { nodeName: 'worker-1', tolerations: [{ key: 'fix', operator: 'Exists', effect: 'NoExecute' }] }), pod('later', { nodeName: 'worker-1', tolerations: [{ key: 'fix', operator: 'Exists', effect: 'NoExecute', tolerationSeconds: 15 }] })); ready(g, 3);
  g.k('kubectl taint node worker-1 fix=:NoExecute'); g.pass(6); const soon = alive(g).map((p) => p.metadata.name).sort(); g.pass(18); const late = alive(g).map((p) => p.metadata.name).sort(); g.k('kubectl taint node worker-1 fix-'); return { soon, late };
}, { alone: true });
add('sched', 'cordon', (g) => { g.k('kubectl cordon worker-1'); const taints = g.get('nodes', 'worker-1').spec.taints?.map((t: any) => `${t.key}:${t.effect}`) ?? null; const r = { taints, plain: mayGo(g, pod('p')), tolerates: mayGo(g, pod('p', { tolerations: [{ key: 'node.kubernetes.io/unschedulable', operator: 'Exists' }] })) }; g.k('kubectl cordon worker-1'); g.k('kubectl uncordon worker-1'); g.k('kubectl uncordon worker-1'); return r; }, { alone: true });
add('sched', 'cordon-everything', (g) => { g.k('kubectl cordon worker-1 worker-2'); const r = mayGo(g, pod('p')); g.k('kubectl uncordon worker-1 worker-2'); return r; }, { alone: true });
// priority
const fill = (name: string, node: string, cls?: string, more: any = {}) => pod(name, { nodeName: node, ...(cls ? { priorityClassName: cls } : {}), containers: cpu('1300m'), ...more }), CLASSES = [{ apiVersion: 'scheduling.k8s.io/v1', kind: 'PriorityClass', metadata: { name: 'kac-high' }, value: 1000 }, { apiVersion: 'scheduling.k8s.io/v1', kind: 'PriorityClass', metadata: { name: 'kac-polite' }, value: 1000, preemptionPolicy: 'Never' }];
const push = (id: string, cls: string | undefined, more: any = {}) => add('sched', id, (g: Ground) => {
  quiet(g, ...CLASSES); quiet(g, fill('a', 'worker-1', more.held), fill('b', 'worker-2', more.held)); ready(g, 2); for (const o of more.before ?? []) quiet(g, o); g.pass(3); quiet(g, pod('new', { ...(cls ? { priorityClassName: cls } : {}), containers: cpu('1300m') }));
  const r = g.still(() => { const p = g.get('pods', 'new'); return { running: isReady(p), left: alive(g).filter((x) => x.metadata.name !== 'new').length, why: cond(p, 'PodScheduled')?.message?.replace(/ preemption:.*/, '') ?? null }; }, { least: 12, calm: 8 }); g.q('kubectl delete pod --all --force --grace-period=0'); g.q('kubectl delete priorityclass kac-high kac-polite'); return r;
}, { alone: true });
push('preempt', 'kac-high'); push('preempt-same-priority', 'kac-high', { held: 'kac-high' }); push('preempt-none', undefined); push('preempt-never', 'kac-polite');
push('preempt-with-pdb-on-one', 'kac-high', { before: [{ apiVersion: 'policy/v1', kind: 'PodDisruptionBudget', metadata: { name: 'a' }, spec: { minAvailable: 1, selector: { matchLabels: { app: 'a' } } } }] });
add('sched', 'priority-class-missing', (g) => { apply(g, pod('p', { priorityClassName: 'nothing' })); });
add('sched', 'priority-is-written', (g) => { quiet(g, ...CLASSES); apply(g, pod('p', { priorityClassName: 'kac-high' }), pod('q')); const r = { p: g.get('pods', 'p')?.spec.priority, q: g.get('pods', 'q')?.spec.priority, policy: g.get('pods', 'q')?.spec.preemptionPolicy }; g.q('kubectl delete priorityclass kac-high kac-polite'); return r; }, { alone: true });
// a Deployment over the nodes
add('sched', 'deploy-one-per-host', (g) => { apply(g, dep('one', 3, near('podAntiAffinity', { labelSelector: { matchLabels: { app: 'one' } } }))); ready(g, 2, 'one'); return g.still(() => { const p = alive(g, 'one'); return { nodes: p.map((x) => x.spec.nodeName ?? null).sort(), why: p.map((x) => cond(x, 'PodScheduled')).find((c) => c?.status === 'False')?.message ?? null }; }); });
add('sched', 'deploy-spread', (g) => { apply(g, dep('even', 4, spread({ labelSelector: { matchLabels: { app: 'even' } } }))); ready(g, 2, 'even', 40); return g.still(() => Object.fromEntries([...NODES, 'none'].map((n) => [n, alive(g, 'even').filter((p) => (p.spec.nodeName ?? 'none') === n).length]))); });
