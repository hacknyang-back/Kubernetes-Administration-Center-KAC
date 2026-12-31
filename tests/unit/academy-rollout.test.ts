import { expect, it } from 'vitest';
import { failure, incident, rolledBack, rollout } from '../../packages/core/academy/rollout.ts';
import { benchAct, type Bench } from '../../packages/core/kube/bench.ts';
import { get } from '../../packages/core/kube/world.ts';
import { roundOf } from '../../packages/core/repair.ts';
const cmd = (b: Bench, line: string) => benchAct(b, { type: 'cmd', line });
const wait = (b: Bench) => benchAct(b, { type: 'pass', n: 30 });

it.each(['image', 'env', 'requests'] as const)('B3 %s has a serving previous release and a broken rollout', id => {
  const lab = incident(id, 27);
  const { initial, target, bench } = lab;
  expect(initial.response?.ok).toBe(true);
  expect(initial.stuck?.warning).toBeTruthy();
  expect(initial.stuck?.node === undefined).toBe(id === 'requests');
  expect(!!lab.line).toBe(id === 'env');
  expect(failure(lab)).toBe(id);
  expect(rolledBack(lab, bench.w)).toBe(false);
  expect(rolledBack(lab, wait(bench).w)).toBe(false);
  for (const q of lab.queries) {
    const result = cmd(bench, q);
    expect(result.missing).toEqual([]);
    expect(result.log.at(-1)?.text).not.toMatch(/^(error|Error)|지원하지/);
  }
  const fixed = wait(cmd(bench, `kubectl rollout undo deploy/${target.app} --to-revision=1`));
  const now = rollout(fixed.w, target)!;
  expect(now.current?.id).toBe(lab.prior.id);
  expect(now.rev).toBe(3);
  expect(rolledBack(lab, fixed.w)).toBe(true);
  expect(cmd(fixed, lab.queries.at(-1)!).log.at(-1)?.text).toContain('successfully');
  const scaled = wait(cmd(fixed, 'k scale deploy/' + target.app + ' --replicas=1'));
  expect(rolledBack(lab, scaled.w)).toBe(false);
  get(fixed.w, 'deployments', target.ns, target.app).metadata.uid = 'different';
  expect(rolledBack(lab, fixed.w)).toBe(false);
});
it('B3 a healthy different template is not a rollback, repeated seeds still identify the failing stage', () => {
  const lab = incident('image', 5);
  const fixed = wait(cmd(lab.bench, roundOf('image', 5).fix[0]));
  expect(rollout(fixed.w, lab.target)?.updated).toBe(2);
  expect(rolledBack(lab, fixed.w)).toBe(false);
  for (const seed of [1, 2, 3, 4]) expect(failure(incident('env', seed))).toBe('env');
});
