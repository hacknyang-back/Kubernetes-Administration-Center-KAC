import { it, expect } from 'vitest';
import { benchAct, type Bench } from '../../packages/core/kube/bench.ts';
import { get } from '../../packages/core/kube/world.ts';
import { diagnosed, startProject, startIncident, resolved, projectQueries, replaced, reviewProject } from '../../packages/core/academy/project.ts';

const cmd = (b: Bench, line: string) => benchAct(b, { type: 'cmd', line });
const wait = (b: Bench) => benchAct(b, { type: 'pass', n: 15 });

it.each([1, 2])('B6 %i tracks one deployment through the incident, recovery, isolation and disk remount', seed => {
  const p = startProject(seed);
  expect(startIncident(p, p.bench)).toBeNull();
  let b = cmd(p.bench, 'kubectl apply -f catalog.yaml');
  for (const path of ['data', 'scratch']) b = cmd(b, `k exec deploy/scribe -- sh -c 'echo ticket > /${path}/note'`);
  expect(startIncident(p, wait(b))).toBeNull();
  b = wait(cmd(b, 'kubectl scale deploy catalog --replicas=2'));
  const o = startIncident(p, b)!;
  expect(o.selection).toBe(seed === 1);
  expect(diagnosed(o, [2, seed - 1])).toBe(true);
  expect(diagnosed(o, [0, 1])).toBe(false);
  expect(o.first.e?.response?.ok).toBe(true);
  expect(o.broken.e?.response?.ok).toBe(false);
  expect(resolved(o, o.b.w, false)).toBe(false);
  for (const q of projectQueries) expect(cmd(o.b, q).missing).toEqual([]);
  for (const line of o.examples) expect(resolved(o, wait(cmd(o.b, line)).w, false)).toBe(false);
  const open = wait(cmd(cmd(o.b, o.examples[0]), 'k delete netpol readers'));
  expect(reviewProject(open.w).e?.response?.ok).toBe(true);
  expect(resolved(o, open.w, false)).toBe(false);
  const fixed = wait([...o.examples].reverse().reduce(cmd, o.b));
  expect(resolved(o, fixed.w, false)).toBe(true);
  expect(resolved(o, fixed.w, true)).toBe(false);
  const changed = wait(cmd(fixed, 'k delete pod ' + p.initial.pod));
  expect(resolved(o, changed.w, true)).toBe(true);
  const lost = cmd(changed, "k exec deploy/scribe -- sh -c 'echo changed > /data/note'");
  expect(resolved(o, lost.w, true)).toBe(false);
  get(changed.w, 'services', 'expo', 'catalog').metadata.uid = 'replacement';
  expect(resolved(o, changed.w, true)).toBe(false);
});

it('B6 says that a replaced scribe or guest Pod ends the attempt, and only then', () => {
  const p = startProject(1), look = (b: Bench, o?: any, swap = false) => replaced(p, reviewProject(b.w), o, swap);
  expect(look(p.bench)).toEqual([]);
  const ready = (start: Bench) => wait(['kubectl apply -f catalog.yaml', 'kubectl scale deploy catalog --replicas=2',
    ...['data', 'scratch'].map(path => `k exec deploy/scribe -- sh -c 'echo ticket > /${path}/note'`)].reduce(cmd, start));
  const early = ready(wait(cmd(p.bench, 'kubectl delete pod -l app=scribe')));
  expect(startIncident(p, early)).toBeNull();
  expect(look(early)).toEqual(['scribe Pod']);
  expect(look(wait(cmd(p.bench, 'kubectl delete pod guest')))).toEqual(['guest Pod']);
  const o = startIncident(p, ready(p.bench))!, fixed = wait(o.examples.reduce(cmd, o.b));
  expect(look(fixed, o)).toEqual([]);
  const swapped = wait(cmd(fixed, 'k delete pod ' + p.initial.pod));
  expect(look(swapped, o)).toEqual(['scribe Pod']);
  expect(look(swapped, o, true)).toEqual([]);
});
