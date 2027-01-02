import { afterEach, expect, it, vi } from 'vitest';
import { checkRoute, diagnosis, examples, faults, mix, probeOf, routeLab, routeQueries } from '../../packages/core/academy/service-lab.ts';
import { benchAct, type Bench } from '../../packages/core/kube/bench.ts';
import { copy, get } from '../../packages/core/kube/world.ts';
import { finding, observe } from '../../packages/core/academy.ts';
import { current, issue, retire } from '../../apps/web/src/lib/routing-attempt.ts';
import { previous, saveCredit } from '../../apps/web/src/lib/study.ts';

const cmd = (b: Bench, line: string) => benchAct(b, { type: 'cmd', line });
const wait = (b: Bench, n = 30) => benchAct(b, { type: 'pass', n });
afterEach(() => vi.unstubAllGlobals());
it('B2 uses actual evidence in all three single-fault cases and supports the displayed commands', () => {
  expect(new Set(Array.from({ length: 6 }, (_, i) => mix(i).join())).size).toBe(6);
  for (const fault of faults) {
    const lab = routeLab(401, fault);
    expect(finding(lab.before)).toBe(({ selector: 'selection', readiness: 'readiness', targetPort: 'port' })[fault]);
    expect(lab.causes).toEqual([fault]);
    expect(checkRoute(lab, wait(lab.bench).w).ok).toBe(false);
    for (const q of routeQueries(lab.target)) {
      const b = cmd(lab.bench, q);
      expect(b.missing).toEqual([]);
      if (q.includes(' logs ')) expect(b.log.at(-1)?.text).toContain(':' + lab.port);
      expect(b.log.at(-1)?.text).not.toMatch(/^(error|Error)|지원하지/);
    }
    const fixed = wait(cmd(lab.bench, examples(lab)[0]));
    expect(checkRoute(lab, fixed.w).ok).toBe(true);
    expect(cmd(fixed, routeQueries(lab.target).at(-1)!).log.at(-1)?.text).not.toMatch(/exit code/);
  }
});
it.each([11544, 11545, 11546, 11547])('B2 independent %i requires two fixes, preserves both labels and the probe', seed => {
  const lab = routeLab(seed), { ns, app } = lab.target;
  const [a, b] = examples(lab);
  expect(lab.causes.length).toBe(2);
  expect(diagnosis(lab, faults.slice(1))).toBe(seed % 2 === 1);
  expect(diagnosis(lab, [lab.causes[0], lab.causes[0]])).toBe(false);
  expect(lab.probe.status).not.toBe(200);
  for (const line of [a, b]) expect(checkRoute(lab, wait(cmd(lab.bench, line)).w).ok).toBe(false);
  const fixed = wait(cmd(cmd(lab.bench, b.replace('kubectl', 'k')), a));
  const original = copy(fixed.w);
  expect(probeOf(fixed.w, lab.target).status).toBe(200);
  expect(checkRoute(lab, fixed.w).ok).toBe(true);
  expect(fixed.w).toEqual(original);
  expect(checkRoute(routeLab(seed + 1), fixed.w).ok).toBe(false);
  const broad = wait(cmd(fixed, `k set selector svc/${app} app=${app}`));
  expect(observe(broad.w, lab.target)?.response?.ok).toBe(true);
  expect(checkRoute(lab, broad.w).ok).toBe(false);
  const off = wait(cmd(fixed, `k patch deploy ${app} --type=json -p '[{"op":"remove","path":"/spec/template/spec/containers/0/readinessProbe"}]'`));
  expect(observe(off.w, lab.target)?.response?.ok).toBe(true);
  expect(checkRoute(lab, off.w).ok).toBe(false);
  const scaled = wait(cmd(fixed, `k scale deploy/${app} --replicas=1`));
  expect(checkRoute(lab, scaled.w).ok).toBe(false);
  get(fixed.w, 'services', ns, app).metadata.uid = 'replaced';
  expect(checkRoute(lab, fixed.w).ok).toBe(false);
});
it('B2 retired, simultaneous and missing records fail closed without consuming legacy credit', () => {
  const db = new Map([['kac.learn.done', 'old'], ['kac.academy.solution.broken-svc', '1']]);
  vi.stubGlobal('localStorage', { getItem: k => db.get(k) ?? null, setItem: (k, v) => db.set(k, v) });
  const first = issue();
  expect(current(first.seed)).toBe(true);
  retire(first.seed);
  expect(current(first.seed)).toBe(false);
  const second = issue(), third = issue();
  expect(second.seed).toBe(first.seed + 1);
  expect(current(second.seed)).toBe(false);
  expect(current(third.seed)).toBe(true);
  saveCredit('routing', 'independent');
  expect(saveCredit('routing', 'practice')).toBe('independent');
  expect(previous('pods')).toBeNull();
  expect(db.get('kac.learn.done')).toBe('old');
  expect(db.get('kac.academy.solution.broken-svc')).toBe('1');
  vi.stubGlobal('localStorage', { getItem() { throw Error('blocked'); } });
  expect(current(third.seed)).toBe(false);
  expect(issue().review).toBe(true);
});

it('B2 treats malformed attempt numbers as review without overwriting the record', () => {
  for (const raw of ['', ' ', '0', '-0', '1e4', '0x2710', '12345.0', 'bad', '999999999']) {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem: () => raw, setItem });
    expect(issue().review, JSON.stringify(raw)).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
  }
});

it.each([83412, 83413, 83414, 83415])('B2 %i accepts direct YAML edits, saving only one object is insufficient', seed => {
  const lab = routeLab(seed);
  let b = lab.bench;
  for (const kind of ['svc', 'deploy']) {
    b = cmd(b, 'kubectl edit ' + kind + ' ' + lab.target.app);
    const { path, text } = b.edit!;
    const updated = kind === 'svc' ? text.replace(/(track|lane): old/, (_, key) => key + ': ' + lab.labels[key])
      .replace(/targetPort: \d+/, 'targetPort: ' + lab.port) :
      text.replace(/path: \/\w+/, 'path: ' + lab.path).replace(/port: \d+/, 'port: ' + lab.port);
    expect(updated).not.toBe(text);
    b = wait(benchAct(b, { type: 'save', path, text: updated }));
    expect(b.edit).toBeNull();
    expect(checkRoute(lab, b.w).ok).toBe(kind === 'deploy');
  }
  const brokenAgain = cmd(b, `kubectl set selector svc/${lab.target.app} app=other`);
  expect(checkRoute(lab, brokenAgain.w).ok).toBe(false);
});
