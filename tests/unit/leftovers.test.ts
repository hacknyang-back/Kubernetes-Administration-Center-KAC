import { describe, expect, it } from 'vitest';
import YAML from 'yaml';
import { planDrain } from '../../packages/core/ops.ts';
import { templateFor, TEMPLATES } from '../../apps/web/src/lib/templates.ts';
import { LESSON_TITLES } from '../../packages/core/lesson-links.ts';
import { LESSONS } from '../../packages/core/lessons.ts';
import { KINDS } from '../../packages/core/kinds.ts';

describe('drain', () => {
  const pod = { metadata: { name: 'mon-1', namespace: 'a', ownerReferences: [{ kind: 'DaemonSet', name: 'mon', controller: true }] }, spec: { nodeName: 'n1' }, status: { phase: 'Running' } };
  const plan = (force: boolean, sets: Set<string> | null) => planDrain('n1', [pod], [], { ignoreDaemonSets: true, deleteEmptyDirData: false, force }, sets).items[0].action;
  it('a Pod whose DaemonSet is gone would not come back: blocked, evicted only with force', () => {
    expect(plan(false, new Set(['a/mon']))).toBe('skip'); expect(plan(false, new Set(['b/mon']))).toBe('blocked'); expect(plan(true, new Set())).toBe('evict'); expect(plan(false, null)).toBe('skip');
  });
});
describe('templates', () => {
  it('an address cannot write YAML: only names are taken from it', () => {
    const plain = templateFor(null, null, '');
    for (const [k, g] of [['ConfigMap\n---\nkind: Secret', null], ['Widget', 'x\nkind: Secret/v1/widgets'], ['constructor x', null], ['Widget', 'a.b/v1\ndata: {}/widgets']] as const) expect(templateFor(k, g, '')).toBe(plain);
    expect(YAML.parse(templateFor('constructor', null, '')).kind).toBe('constructor');
  });
  it('each is one valid document of its kind, in the namespace that was chosen', () => {
    for (const k of Object.keys(TEMPLATES)) { const docs = YAML.parseAllDocuments(templateFor(k, null, 'team-a')); for (const d of docs) expect(d.errors, k).toEqual([]); if (docs.length > 1) continue; const o = docs[0].toJS(); const kd = KINDS.find((x) => x.kind === k)!; expect(o.kind).toBe(k); expect(o.apiVersion).toBe(kd.group ? `${kd.group}/${kd.version}` : kd.version); expect(o.metadata.namespace).toBe(kd.namespaced ? 'team-a' : undefined); }
  });
  it('a kind without a template starts with its own first lines', () => { const o = YAML.parse(templateFor('StorageClass', 'storage.k8s.io/v1/storageclasses', '')); expect(o).toMatchObject({ apiVersion: 'storage.k8s.io/v1', kind: 'StorageClass' }); expect(o.metadata.namespace).toBeUndefined(); });
});
it('the links to lessons carry the titles of the lessons', () => expect(LESSON_TITLES).toEqual(Object.fromEntries(LESSONS.map((l) => [l.id, l.title]))));
