// The marking of the CKA room, marked: other right answers have to be taken, and answers that only look right must not be. Every try is written in tests/oracle/answers-cka.ts, from the text of the task alone.
import { describe, expect, it } from 'vitest';
import { PROBLEMS } from '../../packages/core/cka.ts';
import { TRIES } from '../oracle/answers-cka.ts';
import { judge } from '../oracle/grader.ts';

describe('the marking takes what is right and refuses what is not', () => {
  for (const p of PROBLEMS) it(p.id, { timeout: 60_000 }, () => {
    const l = TRIES.filter((t) => t.id === p.id); expect(l.some((t) => t.right) && l.some((t) => !t.right)).toBe(true);
    expect(l.filter((t) => !judge(t).ok).map((t) => `${t.right ? 'right but refused' : 'wrong but taken'}: ${t.what}`)).toEqual([]);
  });
});
