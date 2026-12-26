// A page is drawn from what a cluster, the practice cluster and the browser's storage hold. One odd value there must not take the window away.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { createElement as h } from 'react';

const store = new Map<string, string>(); let answers: (path: string) => any = () => null;
vi.mock('../../apps/web/src/lib/state.tsx', async (original) => ({
  ...(await original<object>()),
  useApp: () => ({ ns: '', toast() {}, session: { mode: 'admin', connected: true, config: { id: 'x', current: 'c', contexts: [] } }, can: () => true, setObjNs() {}, density: 'learn' }),
  useFetch: (p: string | null) => ({ data: p ? answers(p) : null, error: null, loading: false, refresh() {}, live: true, at: '' }), useSlowly: (v: any) => v,
}));
beforeAll(() => {
  const g = globalThis as any; g.location = { hash: '', host: '127.0.0.1:8003', hostname: '127.0.0.1', search: '' }; g.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  g.document ??= { visibilityState: 'visible', documentElement: { dataset: {} } };
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
});
beforeEach(() => { store.clear(); answers = () => null; });

describe('the practice bench', () => {
  const drawn = async (yaml: string, look: (b: any) => string) => {
    const B = await import('../../packages/core/kube/bench.ts'), { Bench } = await import('../../apps/web/src/components/Bench.tsx');
    let b = B.benchAct(B.createBench(), { type: 'cmd', line: `cat <<'E' | kubectl apply -f -\n${yaml}\nE` }); for (let i = 0; i < 8; i++) b = B.benchTick(b);
    return renderToString(h(Bench as any, { st: b, onAct() {}, playing: false, onPlay() {}, onTick() {}, onSelect() {}, selected: look(b) }));
  };
  it.each(['0.5', '1', '"0.5"', '500m'])('a node that runs a Pod asking for cpu: %s', async (cpu) => {
    const page = await drawn(`apiVersion: v1\nkind: Pod\nmetadata: { name: x }\nspec: { containers: [{ name: c, image: "nginx:1.27", resources: { requests: { cpu: ${cpu}, memory: 67108864 } } }] }`, (b) => `node:${b.w.s.pods.find((p: any) => p.metadata.name === 'x').spec.nodeName}`);
    expect(page).toContain('Allocated resources'); expect(page).toMatch(/cpu +\d+m/); expect(page).not.toContain('NaN');
  });
  it('a Pod whose envFrom names nothing', async () => { expect(await drawn('apiVersion: v1\nkind: Pod\nmetadata: { name: x }\nspec: { containers: [{ name: c, image: "nginx:1.27", envFrom: [{}] }] }', () => 'pod:default/x')).toContain('nginx:1.27'); });
});

describe('objects whose names every object has', () => {
  const object = { metadata: { name: 'web', namespace: 'a', uid: 'u', resourceVersion: '1', creationTimestamp: '2026-01-01T00:00:00Z' }, spec: { replicas: 1, selector: { matchLabels: { a: 'b' } }, template: { spec: { containers: [{ name: 'c', image: 'i' }] } } } };
  it.each(['Pulled', 'constructor', '__proto__'])('an event with the reason %s', async (reason) => {
    const { ResourceDetail } = await import('../../apps/web/src/pages/ResourceDetail.tsx');
    answers = (p) => (p.startsWith('/object') ? { object, resource: { kind: 'Deployment' }, events: [], kubectl: null } : p.startsWith('/timeline') ? { events: [{ uid: '1', kind: 'Pod', name: 'p', reason, message: 'm', last: '2026-01-01T00:00:00Z' }] } : null);
    expect(renderToString(h(ResourceDetail as any, { gvr: 'apps/v1/deployments', ns: 'a', name: 'web' }))).toContain(reason);
  });
  it.each(['constructor', '__proto__'])('an object of the kind %s', async (kind) => {
    const { ResourceDetail } = await import('../../apps/web/src/pages/ResourceDetail.tsx');
    answers = (p) => (p.startsWith('/object') ? { object, resource: { kind }, events: [], kubectl: null } : null);
    expect(renderToString(h(ResourceDetail as any, { gvr: 'x.io/v1/things', ns: 'a', name: 'web' }))).toContain('web');
  });
  it.each(['password', 'constructor', '__proto__'])('a key of a Secret called %s stays covered until it is asked for', async (key) => {
    const { SecretSummary } = await import('../../apps/web/src/components/Summaries.tsx');
    const page = renderToString(h(SecretSummary as any, { o: JSON.parse(`{"metadata":{"name":"s","namespace":"a"},"data":{"${key}":"<masked: 3 bytes>"}}`) }));
    expect(page).toContain('masked: 3 bytes'); expect(page).toContain('보기</button>'); expect(page).not.toContain('숨기기');
  });
});

describe('what the browser kept', () => {
  it.each(['null', '{}', '[]', '[null]', '"x"', '5', '{"st":null}', '{ cut short'])('%s in every place counts as nothing kept, or as something readable', async (left) => {
    const P = await import('../../apps/web/src/lib/progress.ts'), { Learn } = await import('../../apps/web/src/pages/Learn.tsx'), { RepairShop } = await import('../../apps/web/src/pages/Repair.tsx');
    for (const k of ['log', 'done', 'best', 'save.v4.self-healing']) store.set(`kac.learn.${k}`, left);
    expect(P.loadState('self-healing')).toBeNull(); expect(P.readLog()).toEqual([]); expect(renderToString(h(Learn as any, { path: [] })).length).toBeGreaterThan(1000); expect(renderToString(h(RepairShop as any, { path: [] })).length).toBeGreaterThan(1000);
    P.logEv('self-healing', 'start'); P.markDone('self-healing'); P.keepBest('repair.x', 'A', () => true); expect(P.readLog()).toHaveLength(1); expect(P.readDone()).toMatchObject({ 'self-healing': true }); expect(P.readBest()).toEqual({ 'repair.x': 'A' });
  });
  it('what was kept before this version is still there', async () => {
    const P = await import('../../apps/web/src/lib/progress.ts'), log = [{ id: 'self-healing', ev: 'start', at: '2026-12-01T00:00:00Z' }, { id: 'self-healing', ev: 'complete', at: '2026-12-01T00:05:00Z', detail: 'x' }], st = { st: { w: 1 }, stepIdx: 2, selected: null, savedAt: '2026-12-01T00:05:00Z' };
    store.set('kac.learn.log', JSON.stringify(log)); store.set('kac.learn.done', '{"self-healing":true}'); store.set('kac.learn.best', '{"repair.image":"A"}'); store.set('kac.learn.save.v4.self-healing', JSON.stringify(st));
    expect([P.readLog(), P.readDone(), P.readBest(), P.loadState('self-healing')]).toEqual([log, { 'self-healing': true }, { 'repair.image': 'A' }, st]);
  });
});
