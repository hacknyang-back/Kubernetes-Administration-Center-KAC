import { describe, expect, it } from 'vitest';
import { appName, DETAIL_MAX, layoutMap, mapOfNetwork, nextInDirection, placeProblems, sayMap, type MapModel, type MapPod } from '../../packages/core/cluster-map.ts';
import { buildNetwork } from '../../packages/core/network.ts';
import { diagnose } from '../../packages/core/diagnose.ts';
import { sampleCluster } from '../fixtures/sample-cluster.ts';

const pod = (i: number, node: string | null, tone: MapPod['tone'] = 'ok'): MapPod => ({ id: `ns/p-${i}`, name: `p-${i}`, ns: 'ns', app: `app-${i % 7}`, node, tone, status: 'Running', system: false, hollow: !node });
const big = (nodes: number, per: number): MapModel => ({ nodes: Array.from({ length: nodes }, (_, i) => ({ id: `n${i}`, cp: i === 0, ready: true, cordoned: false })), pods: Array.from({ length: nodes * per }, (_, i) => pod(i, `n${i % nodes}`, i % 97 ? 'ok' : 'err')), services: [] });

describe('cluster map', () => {
  const s = sampleCluster().objects; const model = mapOfNetwork(buildNetwork(s as any));
  it('starts from the sample cluster, not from nothing', () => { expect([model.nodes.length, model.pods.length > 20, model.services.length]).toEqual([4, true, 5]); });
  it('reads the names people gave', () => {
    expect(appName('ReplicaSet/web-6d4cf56db6', 'web-6d4cf56db6-k7x2p', 'w1')).toBe('web'); expect(appName('Node/cp-1', 'etcd-cp-1', 'cp-1')).toBe('etcd'); expect(appName('Job/backup-29000123', 'x', null)).toBe('backup'); expect(appName(null, 'solo', 'w1')).toBe('solo');
  });
  it('every Pod has one place, inside the drawing and apart from the others', () => {
    for (const w of [328, 760, 1180]) {
      const l = layoutMap(model, w); const pods = [...l.trays, ...l.nodes].flatMap((b) => b.groups).flatMap((g) => g.pods);
      expect(pods.length).toBe(model.pods.length); expect(new Set(pods.map((p) => p.pod.id)).size).toBe(pods.length);
      for (const p of pods) { expect(p.x - p.r).toBeGreaterThanOrEqual(0); expect(p.x + p.r).toBeLessThanOrEqual(l.width); expect(p.y + p.r).toBeLessThanOrEqual(l.height); }
      for (const a of pods) for (const b of pods) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(Math.min(a.r, b.r));
      for (const n of l.nodes) for (const g of n.groups) for (const p of g.pods) { expect(p.x).toBeGreaterThan(n.x); expect(p.x + p.r).toBeLessThanOrEqual(n.x + n.w); expect(p.y + p.r).toBeLessThanOrEqual(n.y + n.h); }
    }
  });
  it('findings point at what they are about', () => {
    const placed = placeProblems(model, diagnose({ s: s as any, events: [] })); expect(placed.length).toBe(13);
    const l = layoutMap(model, 1000); for (const p of placed) if (p.at) expect(l.at.has(p.at)).toBe(true);
    for (const p of placed) { const r = p.finding.resource, want = ({ Pod: `pod:${r.namespace}/${r.name}`, Service: `svc:${r.namespace}/${r.name}` } as Record<string, string>)[r.kind]; if (want) expect(p.at, `${p.finding.rule} ${r.name}`).toBe(want); }
    expect(placed.filter((p) => p.finding.resource.kind === 'PersistentVolumeClaim').every((p) => p.at === null)).toBe(true);
  });
  it('a Pod that was not placed waits outside the nodes; one whose node is unknown is not hidden', () => {
    const l = layoutMap({ nodes: [], services: [], pods: [pod(1, null), pod(2, 'gone')] }, 600); expect(l.trays.map((t) => t.groups[0].pods[0].pod.id)).toEqual(['ns/p-1', 'ns/p-2']);
  });
  it('thousands of Pods: tiles with counts and only the Pods in trouble, one node opened on request, quickly', () => {
    const m = big(100, 50); const t = performance.now(); const l = layoutMap(m, 1100); expect(performance.now() - t).toBeLessThan(200);
    expect(m.pods.length).toBeGreaterThan(DETAIL_MAX); expect(l.detail).toBe(false); expect(l.nodes).toHaveLength(100); expect(l.nodes.reduce((n, x) => n + x.count, 0)).toBe(5000);
    expect([...l.nodes.flatMap((n) => n.groups).flatMap((g) => g.pods)].every((p) => p.pod.tone === 'err')).toBe(true);
    const open = layoutMap(m, 1100, { open: 'n7' }); expect(open.nodes[0].node.id).toBe('n7'); expect(open.nodes[0].groups.flatMap((g) => g.pods)).toHaveLength(50);
  });
  it('arrow keys reach the nearest thing in that direction', () => {
    const at = new Map([['a', { x: 0, y: 0 }], ['b', { x: 50, y: 5 }], ['c', { x: 0, y: 60 }], ['d', { x: 400, y: 0 }]]);
    expect(nextInDirection(at, 'a', 'ArrowRight')).toBe('b'); expect(nextInDirection(at, 'a', 'ArrowDown')).toBe('c'); expect(nextInDirection(at, 'a', 'ArrowUp')).toBe(null);
  });
  it('Cube says what the picture shows', () => {
    expect(sayMap(big(2, 3))).toContain('1개가 도움이 필요해요'); expect(sayMap({ ...big(2, 3), nodes: [{ id: 'n0', cp: false, ready: false, cordoned: false }] })).toContain('대답하지 않아요');
    expect(sayMap({ nodes: [], pods: [], services: [] })).toContain('아직 보이는');
    const well = big(2, 3); expect(sayMap({ ...well, pods: well.pods.map((p) => ({ ...p, tone: 'ok' as const })) })).toContain('모두 건강해요');
  });
});
