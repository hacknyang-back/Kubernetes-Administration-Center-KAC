import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { advance, finding, observe, openRound, passed, queries, readSlices, recheck, validLinks, type Target } from '../../packages/core/academy.ts';
import { links, variant } from '../../packages/core/academy-unit.ts';
import { CASES, HOLD, look, roundOf, works } from '../../packages/core/repair.ts';
import { PATH, LESSONS } from '../../packages/core/lessons.ts';
import { LESSON_TITLES } from '../../packages/core/lesson-links.ts';
import { PROBLEMS, judge, problemOf, startProblem } from '../../packages/core/cka.ts';
import { benchAct } from '../../packages/core/kube/bench.ts';
import { copy, get, list } from '../../packages/core/kube/world.ts';
import { enter } from '../../packages/core/kube/desk.ts';
import { buildNetwork } from '../../packages/core/network.ts';

const cmd = (line: string) => ({ type: 'cmd' as const, line });
const wait = (n: number) => ({ type: 'pass' as const, n });
const post = { round: 'test', app: 'mail', client: 'client', ns: 'post' };
const p = problemOf(variant)!;
const apply = (lines: string[]) => lines.reduce((b, line) => benchAct(b, cmd(line)), startProblem(variant));
const getRound = (seed = 4, round = 'first') => openRound('selector', seed, round);
const fix = (t: Target) => cmd(`kubectl set selector svc/${t.app} app=${t.app} -n ${t.ns}`);

describe('Cube · Service', () => {
  it('K01 observes a copy, then verifies a real reply on the same board after HOLD', () => {
    const { st, target } = getRound();
    const snapshot = JSON.stringify(st), before = observe(st.w, target)!;
    expect(JSON.stringify(st)).toBe(snapshot);
    const changed = advance(st, fix(target));
    expect(changed.calm).toBe(1);
    const almost = advance(changed, wait(HOLD - 2));
    expect(recheck(before, target, almost)).toBeNull();
    const done = advance(almost);
    const after = recheck(before, target, done)!;
    expect(after.tick - before.tick).toBe(HOLD);
    expect(works(copy(done.w), done.id, done.seed)).toBe(true);
    const net = buildNetwork(done.w.s).services.find(s => s.namespace === target.ns && s.name === target.app)!;
    expect(after.slices!.ready.length).toBe(net.readyCount.value);
    expect(after.slices!.ready.length).toBe(2);
    expect(after.response).toMatchObject({ ok: true, code: 200 });
    expect(before.slices!.ready).toEqual([]);
    expect(JSON.stringify(st)).toBe(snapshot);
    expect(JSON.stringify(after)).not.toMatch(/cube-pass|password|token|secret|typed|log":/i);
  });

  it('K02 Running and Ready, with zero matches and one empty Slice', () => {
    const { st, target } = getRound(), before = observe(st.w, target)!;
    expect(before.selected).toBe(0);
    expect(before.pods.map(p => [p.phase, p.ready])).toEqual([['Running', 'True'], ['Running', 'True']]);
    expect(before.slices?.names).toHaveLength(1);
    expect(before.slices?.entries).toBe(0);
    expect(finding(before)).toBe('selection');
    expect(before.response?.ok).toBe(false);
  });
  it('K02 only a full match in the same namespace qualifies', () => {
    const { w } = startProblem(variant);
    const other = copy(list(w, 'pods', post.ns).find(p => p.metadata.labels.app === post.app));
    other.metadata.namespace = 'other';
    other.metadata.labels.tier = 'backend';
    w.s.pods.push(other);
    const e = observe(w, post)!;
    expect(e.selector).toEqual({ app: 'mail', tier: 'backend' });
    expect(e.pods[0].labels.app).toBe('mail');
    expect(e.pods[0].matches).toBe(false);
    expect(e.elsewhere).toBe(1);
    expect(e.selected).toBe(0);
  });
  it('K03 unready candidates are selected, but cannot receive a request', () => {
    const { st, target } = openRound('readiness', 4, 'r'), e = observe(st.w, target)!;
    expect(e).toMatchObject({ desired: 2, readyPods: 0, selected: 2, slices: { entries: 2, ready: [] } });
    expect(finding(e)).toBe('readiness');
    expect(e.response?.ok).toBe(false);
  });
  it('K04 a bad port leaves ready addresses, not a working app', () => {
    const { st, target } = openRound('port', 4, 'p'), e = observe(st.w, target)!;
    expect(e.selected).toBe(2);
    expect(e.slices?.ready).toHaveLength(2);
    expect(e.pods[0].ports).not.toContain(e.targetPort);
    expect(e.response).toMatchObject({ ok: false, error: 'refused' });
    expect(finding(e)).toBe('port');
  });
  it('K03/K04 combines Slices, distinguishes missing, empty and omitted ready', () => {
    const slice = (name: string, ready?: boolean) => ({
      metadata: { name }, endpoints: [{ addresses: [name], conditions: ready === undefined ? {} : { ready } }],
    });
    expect(readSlices(undefined)).toBeNull();
    expect(readSlices([])).toMatchObject({ names: [], entries: 0, ready: [] });
    expect(readSlices([slice('one'), slice('one', true), slice('two', false), slice('three', true)]))
      .toMatchObject({ entries: 4, ready: ['one', 'three'] });
    expect(readSlices([{ metadata: { name: 'bad' }, endpoints: [{ addresses: [] }] }])).toBeNull();
    const { st, target } = getRound();
    delete st.w.s.endpointslices;
    expect(observe(st.w, target)?.slices).toBeNull();
    expect(finding(observe(st.w, target))).toBe('unknown');
  });
  it('K03 excludes exceptional routing from automatic judgements', () => {
    const { st, target } = getRound();
    const svc = get(st.w, 'services', target.ns, target.app);
    svc.spec.publishNotReadyAddresses = true;
    expect(finding(observe(st.w, target))).toBe('unknown');
    delete svc.spec.publishNotReadyAddresses;
    delete svc.spec.selector;
    expect(finding(observe(st.w, target))).toBe('unknown');
    const done = apply(p.solve);
    const slice = list(done.w, 'endpointslices', post.ns).find(s => s.metadata.labels['kubernetes.io/service-name'] === post.app);
    slice.endpoints[0].conditions.terminating = true;
    expect(finding(observe(done.w, post))).toBe('unknown');
  });

  const [, selector, port] = p.solve;
  it.each([
    ['untouched', [], false, true],
    ['selector only', [selector], false, true],
    ['port only', [port], false, true],
    ['both', [selector, port], true, true],
    ['reversed', [port, selector.replace('kubectl', 'k')], true, true],
    ['deployment changed', [selector, port, 'kubectl scale deploy/mail -n post --replicas=3'], true, false],
  ] as const)('K05/K06 %s', (_, lines, request, kept) => {
    const b = apply([...lines]), snapshot = JSON.stringify(b);
    const result = judge(p, b);
    expect(result.rows.map(r => r.ok)).toEqual([request, kept]);
    expect(result.share).toBe(Number(request && kept));
    expect(passed(p, result)).toBe(request && kept);
    expect(JSON.stringify(b)).toBe(snapshot);
  });
  it('K05 empty, incomplete and duplicate checks cannot pass', () => {
    const m = judge(p, apply(p.solve));
    for (const rows of [[], m.rows.slice(1), [m.rows[0], m.rows[0]]]) expect(passed(p, { ...m, rows })).toBe(false);
  });
  it('K06 four names, a different notation and all advertised query flags work', () => {
    const ns = new Set<string>();
    for (const seed of [1, 2, 3, 4]) {
      const { st, target } = getRound(seed);
      ns.add(target.ns);
      const before = observe(st.w, target)!;
      for (const [i, line] of queries(target).entries()) {
        const result = enter(copy(st.w), line);
        expect(result.missing).toEqual([]);
        expect(result.out).toContain(['SELECTOR', 'LABELS', 'endpoints:', 'TargetPort:', 'listening'][i]);
      }
      const alt = cmd(`k patch svc ${target.app} -n ${target.ns} -p '{"spec":{"selector":{"app":"${target.app}"}}}'`);
      const after = recheck(before, target, advance(advance(st, alt), wait(HOLD)))!;
      expect(after.response?.ok).toBe(true);
    }
    expect(ns.size).toBe(4);
    for (const line of queries(post)) expect(enter(startProblem(variant).w, line).missing).toEqual([]);
  });
  it('K07 duplicate ticks, regression, a different board and replaced objects discard stale results', () => {
    const { st, target } = getRound(), before = observe(st.w, target)!;
    let changed = advance(st, fix(target));
    for (let i = 0; i < HOLD; i++) changed = { ...changed, ...look(advance(changed, { type: 'close' }), st.w) };
    expect(changed.calm).toBe(1);
    const ok = advance(changed, wait(HOLD));
    expect(recheck(before, target, ok)).toBeTruthy();
    const broken = advance(ok, cmd(roundOf(st.id, st.seed).harm[0]));
    expect(broken.calm).toBe(0);
    expect(recheck(before, target, broken)).toBeNull();
    expect(recheck(before, getRound(4, 'next').target, ok)).toBeNull();
    expect(recheck(before, target, { ...ok, round: 'other' })).toBeNull();
    expect(recheck(before, target, st)).toBeNull();
    for (const key of ['uid', 'deployment', 'round', 'app', 'ns', 'client'])
      expect(recheck({ ...before, [key]: 'wrong' }, target, ok)).toBeNull();
    expect(recheck({ ...before, tick: ok.w.t }, target, ok)).toBeNull();
  });
});

describe('K09 links', () => {
  const catalog = [
    ...LESSONS.map(l => '#/learn/' + l.id), ...CASES.map(c => '#/repair/' + c.id), ...PROBLEMS.map(p => '#/cka/p/' + p.id),
  ];
  it('checks the 74 links against the actual chapter, case and problem records', () => {
    expect([PATH.length, LESSONS.length, CASES.length, PROBLEMS.length]).toEqual([7, 32, 20, 22]);
    expect(new Set(catalog).size).toBe(74);
    expect(PATH.flatMap(c => c.ids)).toEqual(LESSONS.map(l => l.id));
    for (const lesson of LESSONS) expect(LESSON_TITLES[lesson.id]).toBe(lesson.title);
    for (const c of CASES) expect(catalog).toContain('#/learn/' + c.lesson);
    const doc = readFileSync(new URL('../../docs/education/CURRICULUM.md', import.meta.url), 'utf8');
    const paths = doc.split('\n').filter(line => line.includes('| `#/')).flatMap(line => {
      const [, , prefix, ids] = line.split('|');
      return ids.trim().split(' ').map(id => (prefix.trim() + id).replaceAll('`', ''));
    });
    expect(paths.sort()).toEqual(catalog.sort());
    expect(validLinks()).toBe(true);
  });
  it('rejects a deliberately broken link and empty, duplicate or missing units', () => {
    const urls = Object.values(links);
    for (const invalid of [[], urls.slice(1), [...urls.slice(1), urls[1]], [...urls.slice(1), '#/learn/service-missing']])
      expect(validLinks(invalid)).toBe(false);
  });
});
