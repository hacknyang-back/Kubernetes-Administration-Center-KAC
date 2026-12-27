import { describe, it, expect } from 'vitest';
import { parse } from 'yaml';
import { authorize, saIdentity, createRbacLab, rbacAct, RBAC_LIBRARY, rbacGraph, PROBES } from '../../packages/core/rbac.ts';
import { createNetpolLab, netpolAct, POLICY_LIBRARY, flowAllowed, evaluateFlows } from '../../packages/core/netpol-lab.ts';
import { createStorage, storageAct, runStorage, pvcOf, pvOf } from '../../packages/core/storage-sim.ts';

const lib = (id: string) => structuredClone(RBAC_LIBRARY.find((x) => x.id === id)!.obj);
describe('rbac', () => {
  it('RoleBinding to a ClusterRole never grants cluster-scoped resources; resourceNames never match list', () => {
    const o = { roles: [{ metadata: { name: 'one', namespace: 'a' }, rules: [{ apiGroups: [''], resources: ['configmaps'], resourceNames: ['cfg'], verbs: ['get', 'list'] }] }],
      clusterroles: [{ metadata: { name: 'nodes' }, rules: [{ apiGroups: [''], resources: ['nodes'], verbs: ['list'] }] }],
      rolebindings: [{ metadata: { name: 'rb', namespace: 'a' }, subjects: [{ kind: 'User', name: 'u' }], roleRef: { kind: 'ClusterRole', name: 'nodes' } }, { metadata: { name: 'rb2', namespace: 'a' }, subjects: [{ kind: 'User', name: 'u' }], roleRef: { kind: 'Role', name: 'one' } }],
      clusterrolebindings: [] };
    expect(authorize(o, { user: 'u', verb: 'list', group: '', resource: 'nodes' }).allowed).toBe(false);
    expect(authorize(o, { user: 'u', verb: 'get', group: '', resource: 'configmaps', namespace: 'a', name: 'cfg' }).allowed).toBe(true);
    expect(authorize(o, { user: 'u', verb: 'get', group: '', resource: 'configmaps', namespace: 'a', name: 'other' }).allowed).toBe(false);
    expect(authorize(o, { user: 'u', verb: 'list', group: '', resource: 'configmaps', namespace: 'a' }).allowed).toBe(false);
  });
  it('ServiceAccount groups match; roleRef is immutable; graph flags missing roles', () => {
    let st = rbacAct(createRbacLab(), { type: 'apply', obj: lib('rb-ci-pod-reader') });
    const g = rbacGraph(st, 'dev');
    expect(g.roles.find((r) => r.name === 'pod-reader')!.missing).toBe(true);
    const changed = lib('rb-ci-pod-reader'); changed.roleRef.name = 'deployer';
    st = rbacAct(st, { type: 'apply', obj: changed });
    expect(st.log.at(-1)!.text).toContain('immutable');
    st.clusterrolebindings.push({ metadata: { name: 'all-sa' }, subjects: [{ kind: 'Group', name: 'system:serviceaccounts:dev' }], roleRef: { kind: 'ClusterRole', name: 'view' } });
    expect(authorize(st, { ...saIdentity('dev', 'ci-bot'), verb: 'list', group: 'apps', resource: 'deployments', namespace: 'x' }).allowed).toBe(true);
  });
});

describe('netpol lab', () => {
  it('uses AND within one peer and OR across peers', () => {
    const p = (id: string) => structuredClone(POLICY_LIBRARY.find((x) => x.id === id)!.policy);
    let st = netpolAct(createNetpolLab(), { type: 'apply', policy: p('deny-ingress') });
    st = netpolAct(st, { type: 'apply', policy: p('be-to-db') });
    expect(flowAllowed(st, 'fe-db')).toBe(false);
    st = netpolAct(st, { type: 'apply', policy: p('or-trap') });
    expect(flowAllowed(st, 'fe-db')).toBe(true);
    expect(netpolAct(st, { type: 'apply', policy: { kind: 'Pod' } }).log.at(-1)!.text).toContain('거부');
  });
});

describe('storage sim', () => {
  it('Retain leaves a Released PV that does not rebind; missing class reports not found', () => {
    let st = storageAct(createStorage(), { type: 'createPVC', name: 'keep', request: 1, storageClassName: 'archive' });
    st = runStorage(st, 3);
    const pv = pvOf(st, 'keep')!; expect(pv.reclaimPolicy).toBe('Retain');
    st = runStorage(storageAct(st, { type: 'deletePVC', name: 'keep' }), 2);
    expect(st.pvs.find((v) => v.name === pv.name)!.phase).toBe('Released');
    st = runStorage(storageAct(st, { type: 'createPVC', name: 'keep2', request: 1, storageClassName: 'archive' }), 3);
    expect(pvOf(st, 'keep2')!.name).not.toBe(pv.name);
    st = runStorage(storageAct(st, { type: 'createPVC', name: 'bad', request: 1, storageClassName: 'nope' }), 2);
    expect(pvcOf(st, 'bad')!.phase).toBe('Pending');
    expect(st.log.filter((e) => e.reason === 'ProvisioningFailed').map((e) => e.object)).toEqual(['PersistentVolumeClaim/bad']);
  });
  it('RWO volume used from two nodes gives Multi-Attach error', () => {
    let st = runStorage(storageAct(createStorage(), { type: 'createPVC', name: 'd', request: 1 }), 3);
    st = runStorage(storageAct(st, { type: 'createPod', name: 'a', pvc: 'd', node: 'worker-1' }), 3);
    st = runStorage(storageAct(st, { type: 'createPod', name: 'b', pvc: 'd', node: 'worker-2' }), 3);
    expect([...new Set(st.log.filter((e) => e.reason === 'FailedAttachVolume').map((e) => `${e.object} ${e.message.includes('Multi-Attach')}`))]).toEqual(['Pod/b true']); expect(st.pods.map((p) => [p.name, p.status])).toEqual([['a', 'Running'], ['b', 'ContainerCreating']]);
  });
});

import { splitArgs } from '../../apps/web/src/components/PodTools.tsx';
describe('exec command line', () => {
  it('splits words and quotes without shell expansion', () => {
    expect(splitArgs('cat /etc/resolv.conf')).toEqual(['cat', '/etc/resolv.conf']);
    expect(splitArgs(`sh -c 'echo $HOME | wc -c'`)).toEqual(['sh', '-c', 'echo $HOME | wc -c']);
    expect(splitArgs(`echo "" x`)).toEqual(['echo', '', 'x']);
    expect(splitArgs('   ')).toEqual([]);
  });
});

describe('storage access modes', () => {
  it('RWO may be shared by pods on the same node; RWOP may not', () => {
    for (const [mode, expectErr] of [['ReadWriteOnce', false], ['ReadWriteOncePod', true]] as const) {
      let st = runStorage(storageAct(createStorage(), { type: 'createPVC', name: 'd', request: 1, accessModes: [mode] }), 3);
      st = runStorage(storageAct(st, { type: 'createPod', name: 'a', pvc: 'd', node: 'worker-1' }), 3);
      st = runStorage(storageAct(st, { type: 'createPod', name: 'b', pvc: 'd', node: 'worker-1' }), 3);
      expect(st.log.some((e) => e.reason === 'FailedAttachVolume' || (e.reason === 'FailedScheduling' && e.message.includes('ReadWriteOncePod'))), mode).toBe(expectErr);
      expect(pvOf(st, 'd')!.name).toMatch(/^pvc-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });
});

describe('free-form YAML in the labs: ordinary mistakes are refused with a reason, never evaluated', () => {
  const RB = 'kind: RoleBinding\nmetadata: { name: x, namespace: dev }\n', RO = 'kind: Role\nmetadata: { name: x, namespace: dev }\n';
  const REF = 'roleRef: { apiGroup: rbac.authorization.k8s.io, kind: Role, name: x }\n', SUBJ = 'subjects:\n- { kind: ServiceAccount, name: ci-bot, namespace: dev }\n';
  const bad: Record<string, [string, string]> = { // yaml, the field the reason must name
    'RoleBinding without roleRef': [RB + SUBJ, 'roleRef'],
    'subjects written as a map': [RB + 'subjects: { kind: ServiceAccount, name: ci-bot, namespace: dev }\n' + REF, 'subjects'],
    'empty item in subjects': [RB + 'subjects:\n-\n' + REF, 'subjects[0]'],
    'ServiceAccount subject without namespace in a ClusterRoleBinding': [RB.replace('kind: RoleBinding', 'kind: ClusterRoleBinding') + 'subjects:\n- { kind: ServiceAccount, name: ci-bot }\n' + REF, 'subjects[0].namespace'],
    'rules written as a map': [RO + 'rules:\n  apiGroups: [""]\n  resources: [pods]\n  verbs: [get]\n', 'rules'],
    'verbs and resources as text': [RO + 'rules:\n- apiGroups: [""]\n  resources: pods, services\n  verbs: get, list\n', 'rules[0].resources'],
    'apiGroups forgotten': [RO + 'rules:\n- resources: [pods]\n  verbs: [get]\n', 'rules[0].apiGroups'],
    'unknown kind': ['kind: rolebinding\nmetadata: { name: y }\n', 'RoleBinding'],
  };
  it('RBAC: in a RoleBinding a ServiceAccount without a namespace is the one next to it (real cluster: rbac-service-account-without-namespace)', () => {
    const st = rbacAct(rbacAct(createRbacLab(), { type: 'apply', obj: parse(RO + 'rules:\n- { apiGroups: [""], resources: [pods], verbs: [list] }\n') }), { type: 'apply', obj: parse(RB + 'subjects:\n- { kind: ServiceAccount, name: ci-bot }\n' + REF) }), ask = (ns: string) => authorize(st, { user: `system:serviceaccount:${ns}:ci-bot`, verb: 'list', group: '', resource: 'pods', namespace: 'dev' }).allowed;
    expect(st.rolebindings).toHaveLength(1); expect(ask('dev')).toBe(true); expect(ask('prod')).toBe(false);
  });
  for (const [name, [yaml, field]] of Object.entries(bad)) it(`RBAC: ${name}`, () => {
    const st = rbacAct(createRbacLab(), { type: 'apply', obj: parse(yaml) });
    expect(st.log.at(-1)!.text).toMatch(/^거부/); expect(st.log.at(-1)!.text).toContain(field); expect(st.roles.length + st.rolebindings.length).toBe(0);
    rbacGraph(st, null); for (const p of PROBES) authorize(st, p.req);
  });
  const NP = 'kind: NetworkPolicy\nmetadata: { name: x, namespace: shop }\n';
  const badNp: Record<string, [string, string]> = {
    'spec missing': [NP, 'spec'], 'podSelector missing': [NP + 'spec: { policyTypes: [Ingress] }\n', 'spec.podSelector'],
    'ingress as a map': [NP + 'spec:\n  podSelector: {}\n  ingress:\n    from:\n    - podSelector: {}\n', 'spec.ingress'],
    'from as a map': [NP + 'spec:\n  podSelector: {}\n  ingress:\n  - from:\n      podSelector: {}\n', 'spec.ingress[0].from'],
    'ports as plain numbers': [NP + 'spec:\n  podSelector: {}\n  ingress:\n  - ports: [8080]\n', 'spec.ingress[0].ports[0]'],
    'port number in quotes': [NP + 'spec:\n  podSelector: {}\n  ingress:\n  - ports: [{ port: "8080" }]\n', 'spec.ingress[0].ports[0].port'],
    'policyTypes as text': [NP + 'spec: { podSelector: {}, policyTypes: Ingress }\n', 'spec.policyTypes'], 'policyTypes in lower case': [NP + 'spec: { podSelector: {}, policyTypes: [ingress] }\n', 'spec.policyTypes[0]'],
    'empty item in from': [NP + 'spec:\n  podSelector: {}\n  ingress:\n  - from:\n    -\n', 'spec.ingress[0].from[0]'], 'ipBlock without cidr': [NP + 'spec:\n  podSelector: {}\n  ingress:\n  - from:\n    - ipBlock: {}\n', 'spec.ingress[0].from[0].ipBlock.cidr'],
    'matchExpressions as a map': [NP + 'spec: { podSelector: { matchExpressions: { key: a } } }\n', 'spec.podSelector.matchExpressions'],
    'metadata missing': ['kind: NetworkPolicy\nspec: { podSelector: {} }\n', 'metadata.name'], 'numeric name': ['kind: NetworkPolicy\nmetadata: { name: 123 }\nspec: { podSelector: {} }\n', 'metadata.name'],
  };
  for (const [name, [yaml, field]] of Object.entries(badNp)) it(`NetworkPolicy: ${name}`, () => {
    const st = netpolAct(createNetpolLab(), { type: 'apply', policy: parse(yaml) });
    expect(st.log.at(-1)!.text).toMatch(/^거부/); expect(st.log.at(-1)!.text).toContain(field); expect(st.policies).toEqual([]); evaluateFlows(st);
  });
  it('every manifest of the libraries is accepted, and a namespaced object without a namespace goes to the lab namespace', () => {
    for (const l of RBAC_LIBRARY) expect(rbacAct(createRbacLab(), { type: 'apply', obj: structuredClone(l.obj) }).log.at(-1)!.text).toMatch(/^kubectl apply/);
    for (const l of POLICY_LIBRARY) expect(netpolAct(createNetpolLab(), { type: 'apply', policy: structuredClone(l.policy) }).policies).toHaveLength(1);
    expect(rbacAct(createRbacLab(), { type: 'apply', obj: parse('kind: Role\nmetadata: { name: x }\nrules: []\n') }).roles[0].metadata.namespace).toBe('dev');
  });
});
