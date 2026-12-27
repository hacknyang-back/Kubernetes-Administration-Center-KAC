// Where may a Pod go, and does a request arrive: KAC against the answer sheet of tests/oracle, which takes no code from KAC. The long run is `node tests/oracle/exam.ts`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mayGo } from '../oracle/ask.ts';
import { examine, placement, right, traffic } from '../oracle/exam.ts';
import { layout, wires, type Layout, type Wires } from '../oracle/random.ts';

const saved = JSON.parse(readFileSync(new URL('../oracle/broken.json', import.meta.url), 'utf8')) as { placement: { was: string; right: string[]; layout: Layout }[]; traffic: { was: string; right: string; wires: Wires }[] };
describe('random layouts', () => {
  it('2,000 placements are those of the answer sheet', () => { const m = examine('placement', 2000); expect(m.wrong).toEqual([]); expect(m.kinds.fits).toBeGreaterThan(500); expect(m.kinds['does not fit']).toBeGreaterThan(500); });
  it('2,000 requests end as the answer sheet says, in the traced path and in the practice cluster', () => { const m = examine('traffic', 2000); expect(m.wrong).toEqual([]); expect(Object.keys(m.kinds).sort()).toEqual(['all', 'blocked', 'name blocked', 'no name', 'nobody there', 'some']); });
  it('the smallest layouts that v0.7.1 answered wrong stay right', () => {
    for (const x of saved.placement) { expect(right(x.layout), x.was).toEqual(x.right); expect(placement(x.layout), x.was).toBeNull(); } for (const x of saved.traffic) expect(traffic(x.wires), `${x.right}, v0.7.1 said ${x.was}`).toBeNull();
    expect(saved.placement.length).toBeGreaterThan(9); expect(saved.traffic.length).toBeGreaterThan(9);
  });
});
describe('the exam notices when a rule is missing', () => {
  const pods = (f: (s: any) => void) => (l: Layout) => { const x = structuredClone(l); f(x.pod.spec); for (const p of x.pods) f(p.spec); return x; };
  const blind: Record<string, (l: Layout) => Layout> = {
    'taints': (l) => { const x = structuredClone(l); for (const n of x.nodes) delete n.spec.taints; return x; }, 'tolerations': pods((s) => { delete s.tolerations; }), 'cordon': (l) => { const x = structuredClone(l); for (const n of x.nodes) delete n.spec.unschedulable; return x; }, 'node labels': pods((s) => { delete s.nodeSelector; delete s.affinity?.nodeAffinity; }),
    'requests': pods((s) => { for (const c of [...s.containers, ...(s.initContainers ?? [])]) delete c.resources; }), 'init containers': pods((s) => { delete s.initContainers; }), 'ports of the node': pods((s) => { for (const c of s.containers) delete c.ports; }), 'affinity to Pods': pods((s) => { delete s.affinity?.podAffinity; }), 'anti-affinity': pods((s) => { delete s.affinity?.podAntiAffinity; }), 'spread': pods((s) => { delete s.topologySpreadConstraints; }),
  };
  for (const [rule, without] of Object.entries(blind)) it(`placement without ${rule}`, () => { let n = 0; for (let i = 0; i < 2000; i++) if (placement(layout(i), (l) => mayGo(without(l)))) n++; expect(n).toBeGreaterThan(0); });
  const cut: Record<string, (w: Wires) => void> = { 'policies': (w) => { w.policies = []; }, 'egress': (w) => { for (const p of w.policies) delete p.spec.egress; }, 'endPort': (w) => { for (const p of w.policies) for (const r of [...(p.spec.ingress ?? []), ...(p.spec.egress ?? [])]) for (const x of r.ports ?? []) delete x.endPort; }, 'the Local policy': (w) => { delete w.service.spec.internalTrafficPolicy; }, 'readiness': (w) => { for (const p of w.pods) if (p.status?.conditions?.[0]) p.status.conditions[0].status = 'True'; } };
  for (const [rule, f] of Object.entries(cut)) it(`traffic without ${rule}`, () => { let n = 0; for (let i = 0; i < 2000; i++) { const w = structuredClone(wires(i)); f(w); if (traffic(wires(i), w)) n++; } expect(n).toBeGreaterThan(0); });
});
