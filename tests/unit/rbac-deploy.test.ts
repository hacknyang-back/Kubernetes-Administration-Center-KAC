// The accounts KAC ships must not hold more than their description says. Judged with KAC's own RBAC evaluator, not a real API server.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseAllDocuments } from 'yaml';
import { authorize, ruleMatches, saIdentity } from '../../packages/core/rbac.ts';
import { KINDS } from '../../packages/core/kinds.ts';

const load = (f: string) => parseAllDocuments(readFileSync(resolve(import.meta.dirname, '../../deploy/rbac', f), 'utf8')).map((d) => d.toJS());
const of = (docs: any[], kind: string) => docs.filter((d) => d.kind === kind);

describe('deploy/rbac/kac-readonly.yaml', () => {
  const docs = load('kac-readonly.yaml');
  const o = { roles: [], rolebindings: [], clusterroles: of(docs, 'ClusterRole'), clusterrolebindings: of(docs, 'ClusterRoleBinding') };
  const can = (verb: string, group: string, resource: string, subresource?: string) => authorize(o, { ...saIdentity('kac-system', 'kac-viewer'), verb, group, resource, subresource, namespace: 'kac-demo', name: 'x' }).allowed;
  it('cannot read Secret values', () => { for (const v of ['get', 'list', 'watch']) expect(can(v, '', 'secrets'), v).toBe(false); });
  it.each([['nodes', 'proxy'], ['pods', 'exec'], ['pods', 'attach'], ['pods', 'portforward'], ['pods', 'proxy'], ['services', 'proxy']])('cannot reach %s/%s, which runs commands or opens connections with get alone', (r, s) => {
    for (const v of ['get', 'create']) expect(can(v, '', r, s), v).toBe(false);
  });
  it('still reads every kind KAC shows, except Secret', () => {
    const missing = KINDS.filter((k) => k.kind !== 'Secret' && !['get', 'list', 'watch'].every((v) => can(v, k.group, k.resource))).map((k) => k.kind);
    expect(missing).toEqual([]); expect(can('get', '', 'pods', 'log')).toBe(true);
  });
  it('changes nothing', () => { for (const k of KINDS) for (const v of ['create', 'update', 'patch', 'delete']) expect(can(v, k.group, k.resource), `${v} ${k.kind}`).toBe(false); });
});

describe('deploy/rbac/kac-admin.yaml', () => {
  it('node operations do not carry nodes/proxy; node logs are a role of their own', () => {
    const roles = of(load('kac-admin.yaml'), 'ClusterRole'); const proxy = { user: 'x', verb: 'get', group: '', resource: 'nodes', subresource: 'proxy', name: 'worker-1' };
    const holders = roles.filter((r) => r.rules.some((x: any) => ruleMatches(x, proxy))).map((r) => r.metadata.name);
    expect(holders).toEqual(['hacknyang-kac-node-logs']);
  });
});
