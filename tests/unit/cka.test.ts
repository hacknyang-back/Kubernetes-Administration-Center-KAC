// The marking has to be right: every model answer (commands or YAML) gets full marks, an untouched cluster gets none, and breaking what must stay whole costs.
import { describe, expect, it } from 'vitest';
import { DOMAINS, EXAMS, PROBLEMS, mark, paper, problemOf, startProblem, total, type Domain } from '../../packages/core/cka.ts';
import { benchAct, benchTick, type Bench } from '../../packages/core/kube/bench.ts';
import { REFS } from '../../packages/core/refs.ts';

const type = (b: Bench, line: string) => benchAct(b, { type: 'cmd', line }), wait = (b: Bench, n: number) => { for (let i = 0; i < n; i++) b = benchTick(b); return b; };
const said = (b: Bench) => b.log.map((l) => l.text).join('\n');
export function answer(id: string, lines: string[]): Bench {
  let b = startProblem(id); for (const l of lines) b = type(b, l.replace('#JOIN', () => /kubeadm join .*/.exec(said(b))?.[0] ?? 'false')); return wait(b, problemOf(id)!.wait ?? 15);
}
describe('the CKA room', () => {
  for (const p of PROBLEMS) it(`${p.id}: the model answers get full marks, an untouched cluster none`, { timeout: 60_000 }, () => {
    const none = mark(p, wait(startProblem(p.id), 60).w); expect(none.share, JSON.stringify(none.rows)).toBe(0); expect(none.rows.filter((r) => !r.keep && r.ok), 'nothing is given').toEqual([]); expect(none.rows.filter((r) => r.keep && !r.ok), 'nothing is lost yet').toEqual([]);
    for (const r of none.rows.filter((x) => !x.keep)) expect(r.seen, `${r.text}: says what is there`).toBeTruthy();
    for (const way of [p.solve, p.other]) if (way) { const b = answer(p.id, way), m = mark(p, b.w); expect(b.missing).toEqual([]); expect(m.rows.filter((r) => !r.ok), said(b).slice(-1500)).toEqual([]); expect(m.share).toBe(1); expect(b.w.at).toBe('desk'); }
    expect(p.refs.every((r) => REFS[r as keyof typeof REFS]), p.refs.join()).toBe(true);
  });
  it('has the shares of the curriculum, and a paper is the same for the same seed', () => {
    expect(PROBLEMS.length).toBe(22); expect(new Set(PROBLEMS.map((p) => p.id)).size).toBe(22); expect(Object.values(DOMAINS).reduce((s, d) => s + d[1], 0)).toBe(100);
    for (const [d, [, w]] of Object.entries(DOMAINS)) expect(Math.abs(PROBLEMS.filter((p) => p.domain === (d as Domain)).length / 22 * 100 - w), d).toBeLessThan(5);
    for (const k of ['full', 'short'] as const) { const a = paper(k, 5); expect(a).toEqual(paper(k, 5)); expect(new Set(a).size).toBe(a.length); expect(a.length).toBe(Object.values(EXAMS[k].take).reduce((s, n) => s + n, 0)); expect(new Set([1, 2, 3, 4, 5].map((s) => paper(k, s).join())).size).toBeGreaterThan(3); expect(a.reduce((s, id) => s + problemOf(id)!.minutes, 0)).toBeLessThanOrEqual(EXAMS[k].minutes); }
  });
  it('takes another right answer, and not a wrong one', () => {
    const got = (id: string, lines: string[]) => mark(problemOf(id)!, answer(id, lines).w).share, sol = (id: string, a: string | RegExp, b: string) => problemOf(id)!.solve.map((l) => l.replace(a, b));
    expect(got('config', sol('config', 'limits=memory=256Mi', 'limits=memory=200M'))).toBe(1); expect(got('hpa', sol('hpa', 'cpu=100m', 'cpu=0.1'))).toBe(1); expect(got('pv', sol('pv', 'storage: 2Gi', 'storage: 2048Mi'))).toBe(1); expect(got('class', sol('class', '3Gi', '3072Mi'))).toBe(1);
    expect(got('netpol', sol('netpol', 'podSelector: { matchLabels: { app: vault } }', 'podSelector: { matchExpressions: [{ key: app, operator: In, values: [vault] }] }'))).toBe(1);
    expect(got('ingress', [problemOf('ingress')!.other![0].replace('      - { path: /,', '  - host: mall.kac.local\n    http:\n      paths:\n      - { path: /,')])).toBe(1);
    expect(got('place', sol('place', 'envFrom: [{ configMapRef: { name: show } }]', 'env: [{ name: TITLE, value: cube-night }]'))).toBeLessThan(1); expect(got('place', sol('place', 'image: nginx:1.27', 'image: httpd:2.4'))).toBeLessThan(1);
    expect(got('pv', sol('pv', 'storage: 1Gi', 'storage: 2Gi'))).toBeLessThan(1); expect(got('logs', ['echo tape > mixer.log', 'echo tape > missing.txt'])).toBeLessThan(1); expect(got('rbac', [...problemOf('rbac')!.solve, 'kubectl create clusterrole n --verb=list --resource=nodes', 'kubectl create clusterrolebinding n --clusterrole=n --serviceaccount=factory:robot'])).toBeLessThan(1);
    expect(got('upgrade', problemOf('upgrade')!.solve.filter((l) => !/drain/.test(l)))).toBeLessThan(1); expect(got('dns', sol('dns', /  - to:[\s\S]*?    ports:/, '  - ports:'))).toBeLessThan(1); expect(got('gateway', sol('gateway', 'rules:\n  - backendRefs', 'rules:\n  - matches: [{ path: { type: PathPrefix, value: /only } }]\n    backendRefs'))).toBeLessThan(1);
  });
  it('part of an answer gets part of the marks, and each domain counts by its weight', () => {
    const half = mark(problemOf('broken-svc')!, answer('broken-svc', ['kubectl set selector svc/mail -n post app=mail']).w); expect(half.share).toBe(0);
    const some = mark(problemOf('nodeport')!, answer('nodeport', ['echo tuner.radio.svc.cluster.local > dns.txt']).w); expect(some.share).toBeCloseTo(1 / 3);
    const wide = mark(problemOf('rbac')!, answer('rbac', [...problemOf('rbac')!.solve, 'kubectl create rolebinding all -n factory --clusterrole=admin --serviceaccount=factory:robot']).w); expect(wide.share).toBe(0.5); expect(wide.rows.find((r) => r.keep)?.ok).toBe(false);
    expect(total([{ id: 'pv', share: 1 }, { id: 'node', share: 0 }]).score).toBe(25); expect(total(PROBLEMS.map((p) => ({ id: p.id, share: 1 }))).score).toBe(100); expect(total([]).score).toBe(0);
  });
});
