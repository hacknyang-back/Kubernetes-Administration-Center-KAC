// Puts the answers of the real cluster next to those of the practice cluster, and counts what differs by kind: state (where Pods may go, who reaches whom, what is left), success or failure of a command, and only the words.
//   node tests/real/compare.ts --real tests/real/answers.json [--practice out.json] [--words] [--only re]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cases } from './cases.ts';
import { playCase, type Answer, type Answers } from './run.ts';

export type Diff = { id: string; what: 'state' | 'outcome' | 'words' | 'not played'; at: string; real: string; practice: string };
/** Keys in any order, lists as they are. */
const flat = (v: any, at = ''): Map<string, string> => { const m = new Map<string, string>(); if (v && typeof v === 'object') { const e = Object.entries(v); if (!e.length) m.set(at, Array.isArray(v) ? '[]' : '{}'); for (const [k, x] of e) for (const [a, b] of flat(x, at ? `${at}.${k}` : k)) m.set(a, b); } else m.set(at, JSON.stringify(v ?? null)); return m; };
export function differences(id: string, real: Answer, mine: Answer): Diff[] {
  if ('error' in real || 'error' in mine) return [{ id, what: 'not played', at: '', real: 'error' in real ? real.error : 'played', practice: 'error' in mine ? mine.error : 'played' }];
  const out: Diff[] = [], a = flat(real.seen), b = flat(mine.seen);
  for (const k of new Set([...a.keys(), ...b.keys()])) if (a.get(k) !== b.get(k) && !/^note\b/.test(k)) out.push({ id, what: 'state', at: k, real: a.get(k) ?? '(nothing)', practice: b.get(k) ?? '(nothing)' });
  for (let i = 0; i < Math.max(real.said.length, mine.said.length); i++) { const r = real.said[i], m = mine.said[i], at = (r ?? m).line.split('\n')[0]; if (!r || !m) out.push({ id, what: 'outcome', at, real: r ? `rc ${r.rc}` : '(not reached)', practice: m ? `rc ${m.rc}` : '(not reached)' }); else if (!r.rc !== !m.rc) out.push({ id, what: 'outcome', at, real: `rc ${r.rc}: ${r.text}`, practice: `rc ${m.rc}: ${m.text}` }); else if (r.text !== m.text || r.rc !== m.rc) out.push({ id, what: 'words', at, real: `rc ${r.rc}: ${r.text}`, practice: `rc ${m.rc}: ${m.text}` }); }
  return out;
}
const arg = (n: string, d = '') => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const real = JSON.parse(readFileSync(arg('real', 'tests/real/answers.json'), 'utf8')) as Answers, saved = arg('practice') ? (JSON.parse(readFileSync(arg('practice'), 'utf8')) as Answers).cases : null, only = new RegExp(arg('only', '.')), words = process.argv.includes('--words'), n: Record<string, Set<string>> = {}; let played = 0;
  for (const c of cases) { const r = real.cases[c.id]; if (!r || !only.test(c.id)) continue; played++; const all = differences(c.id, r, saved ? saved[c.id] : playCase(c, 'practice')); for (const d of all) (n[d.what] ??= new Set()).add(c.id); const show = all.filter((d) => words || d.what !== 'words'); if (show.length) console.log(`\n## ${c.id}\n${show.map((d) => `[${d.what}] ${d.at.slice(0, 200)}\n   real:     ${d.real.slice(0, 700).replaceAll('\n', '\n             ')}\n   practice: ${d.practice.slice(0, 700).replaceAll('\n', '\n             ')}`).join('\n')}`); }
  console.log(`\n${played} cases of ${cases.length} against Kubernetes ${real.kube}: ${['state', 'outcome', 'words', 'not played'].map((k) => `${k} ${n[k]?.size ?? 0}`).join(', ')}`);
}
