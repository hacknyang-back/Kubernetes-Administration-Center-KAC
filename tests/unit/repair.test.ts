// Every case of the repair shop, in several rounds: it is broken when the student arrives, the reference repair heals it, and nothing in that repair counts as needless.
import { describe, expect, it } from 'vitest';
import { CASES, grade, look, roundOf, spare, startRepair, works, type Repair } from '../../packages/core/repair.ts';
import { benchAct, benchTick } from '../../packages/core/kube/bench.ts';
import { LESSON_TITLES } from '../../packages/core/lesson-links.ts';
import { shellMissing } from './shell-missing.ts';

const act = (st: Repair, line: string): Repair => look({ ...st, ...benchAct(st, { type: 'cmd', line }) } as Repair, st.w);
const wait = (st: Repair, n: number): Repair => { for (let i = 0; i < n && st.healed === null; i++) st = look({ ...st, ...benchTick(st) } as Repair, st.w); return st; };
describe('the repair shop', () => {
  for (const c of CASES) it(`${c.id}: broken, then healed by its own repair, in four rounds`, { timeout: 60_000 }, () => {
    const seen = new Set(Array.from({ length: 12 }, (_, i) => { const r = roundOf(c.id, i + 1); return JSON.stringify([r.cause, r.fix, r.find]); })); expect(seen.size, 'rounds that differ').toBeGreaterThanOrEqual(4);
    for (const seed of [1, 2, 3, 4]) {
      const r = roundOf(c.id, seed); let st = startRepair(c.id, seed);
      expect(works(st.w, c.id, seed), `round ${seed}: broken at the start`).toBe(false); st = wait(st, 40); expect(st.healed, `round ${seed}: does not heal by itself`).toBeNull();
      expect(r.others).not.toContain(r.cause); for (const l of [...r.fix, ...r.find]) expect(shellMissing(st.w, l), l).toEqual([]);
      for (const l of r.fix) st = act(st, l); st = wait(st, 120); expect(st.healed, `round ${seed}: healed`).not.toBeNull(); expect(spare(st)).toEqual([]);
      st = { ...st, guesses: [r.cause] }; expect(['S', 'A'], JSON.stringify(grade(st))).toContain(grade(st).mark);
    }
    expect(LESSON_TITLES[c.lesson!]).toBeTruthy();
  });
  it('taking everything away is no repair, and needless changes and hints cost the grade', () => {
    let st = startRepair('netpol', 1); st = wait(act(st, 'kubectl delete networkpolicy --all'), 30); expect(st.healed).toBeNull();
    st = startRepair('image', 1); st = act(st, 'kubectl label node worker-1 a=b'); for (const l of roundOf('image', 1).fix) st = act(st, l); st = wait(st, 60); expect(spare(st)).toEqual(['Node worker-1']); expect(grade({ ...st, hints: 3 }).mark).toBe('C');
  });
});
