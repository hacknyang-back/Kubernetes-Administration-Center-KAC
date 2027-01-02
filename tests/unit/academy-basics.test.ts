import { it, expect } from 'vitest';
import { benchAct, type Bench } from '../../packages/core/kube/bench.ts';
import { basicQueries, inventory, inspectStep, startBasics } from '../../packages/core/academy/basics.ts';
const run = (b: Bench, line: string) => benchAct(b, { type: 'cmd', line });
const settle = (b: Bench) => benchAct(b, { type: 'pass', n: 15 });
it('B1 compares containers, namespace and controller ownership before and after a repair', () => {
  let b = startBasics();
  const first = inventory(b.w);
  expect(first.solo!.boxes.map(x => x.ready)).toEqual([true, true]);
  expect(first.solo!.owner).toBeUndefined();
  expect(first.archive!.uid).not.toBe(first.solo!.uid);
  expect(first.sets[0].owner).toBe('site');
  expect(first.managed.every(p => p.owner === first.sets[0].name)).toBe(true);
  let prev = first;
  for (const [i, line] of ['kubectl delete pod solo -n studio', 'k delete pod ' + first.managed[0].name,
    'kubectl scale deployment/site --replicas=1', 'k scale deploy site --replicas=3'].entries()) {
    for (const q of basicQueries(prev, i)) {
      const tried = run(b, q);
      expect(tried.missing).toEqual([]);
      expect(tried.log.at(-1)?.text).toMatch(/NAMESPACE|NAME|apiVersion/);
    }
    const changed = run(b, line);
    if (i === 3) expect(inspectStep(first, prev, inventory(changed.w), i)).toMatch(/Ready/);
    b = settle(changed);
    const now = inventory(b.w);
    expect(inspectStep(first, prev, now, i)).toBeNull();
    expect(now.ready).toBe([2, 2, 1, 3][i]);
    prev = now;
  }
});
it('B1 wrong namespace, no change, scaling down then up, and replacement of the wrong object fail', () => {
  const b = startBasics(), first = inventory(b.w);
  const wrong = run(b, 'k delete pod solo -n archive');
  expect(inspectStep(first, first, inventory(wrong.w), 0)).toMatch(/보존/);
  expect(inspectStep(first, first, inventory(settle(b).w), 0)).toBeTruthy();
  const step1 = run(b, 'k delete pod solo'), prev = inventory(step1.w);
  const scaled = settle(run(settle(run(step1, 'k scale deploy/site --replicas=1')), 'k scale deploy/site --replicas=2'));
  expect(inspectStep(first, prev, inventory(scaled.w), 1)).toBeTruthy();
  const deleted = run(step1, 'k delete deployment site');
  expect(inspectStep(first, prev, inventory(deleted.w), 1)).toMatch(/보존/);
});
it('B1 says to start again when both managed Pods were deleted together', () => {
  let b = startBasics();
  const first = inventory(b.w);
  b = settle(run(b, 'kubectl delete pod solo -n studio'));
  const prev = inventory(b.w);
  const both = inventory(settle(run(b, `kubectl delete pod ${prev.managed.map(p => p.name).join(' ')} -n studio`)).w);
  expect(both.ready).toBe(2);
  expect(inspectStep(first, prev, both, 1)).toMatch(/‘처음부터’/);
  const one = inventory(settle(run(b, `kubectl delete pod ${prev.managed[0].name} -n studio`)).w);
  expect(inspectStep(first, prev, one, 1)).toBeNull();
});
it('B1 says to start again when a Pod changed by scaling down and up instead of a deletion', () => {
  let b = startBasics();
  const first = inventory(b.w);
  b = settle(run(b, 'kubectl delete pod solo -n studio'));
  const prev = inventory(b.w);
  b = settle(run(settle(run(b, 'kubectl scale deploy site -n studio --replicas=1')), 'kubectl scale deploy site -n studio --replicas=2'));
  const now = inventory(b.w);
  expect(now.ready).toBe(2);
  expect(inspectStep(first, prev, now, 1)).toMatch(/‘처음부터’/);
  expect(inspectStep(first, prev, { ...prev, tick: prev.tick + 1 }, 1)).toMatch(/정확히 하나/);
});
