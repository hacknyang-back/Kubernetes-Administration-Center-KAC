// Marks the marking of the CKA room: right answers it does not take, and wrong ones that it takes, are counted apart.   node tests/oracle/grader.ts [only this problem] [--json out.json]
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mark, PROBLEMS, problemOf, startProblem, type Mark } from '../../packages/core/cka.ts';
import { benchAct, benchTick, type Bench } from '../../packages/core/kube/bench.ts';
import { TRIES, type Try } from './answers-cka.ts';

export function play(id: string, lines: string[]): Bench {
  let b = startProblem(id); const said = () => b.log.map((l) => l.text).join('\n'); for (const l of lines) b = benchAct(b, { type: 'cmd', line: l.replace('#JOIN', () => /kubeadm join .*/.exec(said())?.[0] ?? 'false') });
  for (let i = 0; i < Math.max(problemOf(id)!.wait ?? 15, 30); i++) b = benchTick(b); return b;
}
export const taken = (m: Mark) => m.share === 1 && m.rows.every((r) => r.ok);
export function judge(t: Try): { ok: boolean; mark: Mark; b: Bench } { const b = play(t.id, t.lines), m = mark(problemOf(t.id)!, b.w); return { ok: taken(m) === t.right, mark: m, b }; }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), at = args.indexOf('--json'), out = at < 0 ? '' : args.splice(at, 2)[1], only = args[0], n = { right: 0, 'right but refused': 0, wrong: 0, 'wrong but taken': 0, untouched: 0, 'untouched but paid': 0 }, bad: { id: string; what: string; right: boolean; rows: string[] }[] = [];
  for (const p of PROBLEMS) {
    if (only && p.id !== only) continue; n.untouched++; if (mark(p, play(p.id, []).w).share) { n['untouched but paid']++; bad.push({ id: p.id, what: 'nothing done', right: false, rows: [] }); }
    for (const t of [p.solve, p.other].filter((x) => !!x).map((lines, i): Try => ({ id: p.id, right: true, what: i ? 'the second model answer' : 'the model answer', lines })).concat(TRIES.filter((x) => x.id === p.id))) {
      const j = judge(t); n[t.right ? 'right' : 'wrong']++; if (j.ok) continue; n[t.right ? 'right but refused' : 'wrong but taken']++; const rows = j.mark.rows.filter((r) => !r.ok).map((r) => `${r.text} (${r.seen})`); bad.push({ id: t.id, what: t.what, right: t.right, rows });
      console.log(`${t.right ? 'RIGHT BUT REFUSED' : 'WRONG BUT TAKEN'}  ${t.id}: ${t.what}${rows.length ? `\n    ${rows.join('\n    ')}` : ''}${only ? `\n${j.b.log.map((l) => l.text).join('\n').slice(-1500)}` : ''}`);
    }
  }
  console.log(JSON.stringify(n)); if (out) writeFileSync(out, `${JSON.stringify({ counts: n, bad }, null, 1)}\n`); process.exitCode = bad.length ? 1 : 0;
}
