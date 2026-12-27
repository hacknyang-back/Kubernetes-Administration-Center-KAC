// The practice cluster gives the answers that a real Kubernetes 1.38 gave to the same YAML and the same commands (tests/real, kind on GitHub Actions). What still differs is named here, with the reason.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BENCH_SIMPLIFICATIONS } from '../../packages/core/kube/bench.ts';
import { cases } from '../real/cases.ts';
import { differences } from '../real/compare.ts';
import { playCase, type Answers } from '../real/run.ts';

const real = JSON.parse(readFileSync(new URL('../real/answers.json', import.meta.url), 'utf8')) as Answers;
/** Differences that are meant: each is said on the screen, in the row of this topic. */
const MEANT: Record<string, string> = {
  'svc-load-balancer-without-one': 'LoadBalancer 주소', 'pod-ends-0-always': 'CrashLoopBackOff가 보이는 때', 'pod-ends-3-always': 'CrashLoopBackOff가 보이는 때', 'pod-ends-3-onfailure': 'CrashLoopBackOff가 보이는 때', 'pod-init-fails-again-and-again': 'CrashLoopBackOff가 보이는 때',
};
describe('the answers of a real Kubernetes', () => {
  it('are of the version that the practice cluster claims, and cover the cases', () => { expect(real.kube).toBe('v1.38.0'); expect(cases.filter((c) => real.cases[c.id]).length).toBeGreaterThan(320); expect(Object.values(real.cases).filter((a) => 'error' in a)).toEqual([]); });
  for (const group of [...new Set(cases.map((c) => c.id.split('-')[0]))]) it(`${group}: the same state is left, and the same commands succeed and fail`, { timeout: 60_000 }, () => {
    const wrong = cases.filter((c) => c.id.split('-')[0] === group && real.cases[c.id]).flatMap((c) => { const d = differences(c.id, real.cases[c.id], playCase(c, 'practice')).filter((x) => x.what !== 'words'); if (!MEANT[c.id]) return d; expect(d.length, `${c.id} does not differ any more: take it off the list`).toBeGreaterThan(0); return []; });
    expect(wrong).toEqual([]);
  });
  it('what differs on purpose is said on the screen', () => { for (const [id, topic] of Object.entries(MEANT)) expect(BENCH_SIMPLIFICATIONS.map((x) => x.topic), id).toContain(topic); });
});
