import { expect, it } from 'vitest';
import { benchAct, type Bench } from '../../packages/core/kube/bench.ts';
import { failure, incident } from '../../packages/core/academy/rollout.ts';
import { startDisk, capacity, disk, written, survived, diskCommands } from '../../packages/core/academy/resources.ts';
import { roundOf } from '../../packages/core/repair.ts';
const cmd = (b: Bench, line: string) => benchAct(b, { type: 'cmd', line });
const wait = (b: Bench) => benchAct(b, { type: 'pass', n: 30 });

it.each(['requests', 'oom'] as const)('B4 %s requires deployment convergence and exact resource budget', id => {
  const lab = incident(id, 2);
  expect(failure(lab)).toBe(id);
  const pod = lab.initial.stuck!;
  if (id === 'oom') expect([pod.last, pod.code]).toEqual(['OOMKilled', 137]);
  else expect([pod.phase, pod.node]).toEqual(['Pending', undefined]);
  expect(capacity(lab, lab.bench.w)).toBe(false);
  const line = roundOf(id, 2).fix[0];
  expect(capacity(lab, wait(cmd(lab.bench, line.replace('50m', '100m').replace('256Mi', '512Mi'))).w)).toBe(false);
  expect(capacity(lab, wait(cmd(lab.bench, line)).w)).toBe(true);
  for (const q of ['kubectl describe node worker-1', 'kubectl top pods', 'kubectl get pods -o wide'])
    expect(cmd(lab.bench, q).log.at(-1)?.text).toMatch(/^Name:|^NAME/);
});

it('B4 separates PVC identity, contents and reclaim policy from the Pod lifetime', () => {
  let b = startDisk();
  const first = disk(b.w);
  expect(first.bound).toBe(true);
  expect(first.policy).toBe('Delete');
  expect(written(first, disk(wait(b).w))).toBe(false);
  const write = dir => `k exec ${first.pod} -- sh -c 'echo 기억 > /${dir}/note'`;
  b = cmd(b, write('data'));
  expect(written(first, disk(b.w))).toBe(false);
  b = cmd(b, write('scratch'));
  const before = disk(b.w);
  expect(written(first, before)).toBe(true);
  for (const q of diskCommands(before)) {
    const result = cmd(b, q);
    expect(result.missing).toEqual([]);
    expect(result.log.at(-1)?.text).not.toMatch(/^(Error|error)|지원하지/);
  }
  expect(survived(before, disk(wait(b).w))).toBe(false);
  const deleting = cmd(b, 'k delete pvc journal');
  expect(disk(deleting.w).bound).toBe(false);
  const fresh = wait(cmd(b, 'k delete pod ' + before.pod));
  const after = disk(fresh.w);
  expect(survived(before, after)).toBe(true);
  expect(after.note?.trim()).toBe('기억');
  expect(after.temp).toBeNull();
  for (const key of ['policy', 'pvc', 'pv', 'note', 'temp', 'owner'])
    expect(survived(before, { ...after, [key]: 'different' })).toBe(false);
});
