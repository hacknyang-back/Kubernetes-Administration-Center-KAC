// Plays the cases on one ground and writes down what happened.
//   node tests/real/run.ts --ground practice --out /tmp/practice.json [--only '^svc-']
//   node tests/real/run.ts --ground real --out tests/real/answers.json --jobs 6 --part 1/3      (only on GitHub Actions, see up.sh)
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cases } from './cases.ts';
import { plain, practice, real } from './ground.ts';
import type { Case } from './make.ts';

export type Answer = { said: { line: string; rc: number; text: string }[]; seen: unknown; seconds?: number } | { error: string };
export type Answers = { ground: string; kube: string; at?: string; cases: Record<string, Answer> };
export const spaceOf = (c: Case) => c.id.replace(/[^a-z0-9-]/g, '');
export function playCase(c: Case, ground: 'real' | 'practice'): Answer {
  const ns = spaceOf(c), g = ground === 'real' ? real(ns) : practice(ns, c.workers), t0 = Date.now();
  try {
    g.q(`kubectl create namespace ${ns}`); g.q(`kubectl config set-context --current --namespace=${ns}`); if (!g.until(() => g.get('serviceaccounts', 'default') && g.get('configmaps', 'kube-root-ca.crt'), 40)) return { error: 'the namespace did not get its ServiceAccount' };
    const seen = c.play(g); return { said: g.said.map((s) => ({ line: plain(s.line), rc: s.rc, text: plain(s.text) })), seen: seen === undefined ? null : JSON.parse(plain(JSON.stringify(seen))), ...(ground === 'real' ? { seconds: Math.round((Date.now() - t0) / 1000) } : {}) };
  } catch (e) { return { error: plain(String((e as Error)?.message ?? e)).slice(0, 2000) }; } finally { if (ground === 'real') g.q(`kubectl delete namespace ${ns} --wait=${!!c.alone} --timeout=60s`); }
}
const arg = (n: string, d = '') => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ground = arg('ground', 'practice') as 'real' | 'practice', out = arg('out'), only = new RegExp(arg('only', '.')), jobs = +arg('jobs', '1'), list = arg('list'), [part, of] = arg('part', '1/1').split('/').map(Number), todo = list ? (JSON.parse(readFileSync(list, 'utf8')) as string[]).map((id) => cases.find((c) => c.id === id)!) : cases.filter((c, i) => only.test(c.id) && i % of === part - 1), all: Record<string, Answer> = {};
  const play = (l: Case[]) => { for (const c of l) { const a = (all[c.id] = playCase(c, ground)); console.error(`${'error' in a ? 'ERROR' : 'ok   '} ${c.id}${'error' in a ? `: ${a.error}` : a.seconds ? ` ${a.seconds}s` : ''}`); } };
  if (jobs > 1) {
    const dir = mkdtempSync(join(tmpdir(), 'kac-run-')), free = todo.filter((c) => !c.alone), parts = Array.from({ length: jobs }, (_, i) => free.filter((_c, k) => k % jobs === i)).filter((p) => p.length);
    await Promise.all(parts.map((p, i) => new Promise<void>((done, fail) => { const f = join(dir, `${i}`); writeFileSync(`${f}.list`, JSON.stringify(p.map((c) => c.id))); spawn(process.execPath, [fileURLToPath(import.meta.url), '--ground', ground, '--list', `${f}.list`, '--out', `${f}.json`], { stdio: ['ignore', 'inherit', 'inherit'] }).on('exit', (code) => { if (code) fail(new Error(`part ${i} ended with ${code}`)); else { Object.assign(all, JSON.parse(readFileSync(`${f}.json`, 'utf8')).cases); done(); } }); })));
    play(todo.filter((c) => c.alone));
  } else play(todo);
  const kube = ground === 'practice' ? 'v1.38.0' : (await import('node:child_process')).execFileSync('kubectl', ['version', '-o', 'json'], { encoding: 'utf8' }).match(/"serverVersion"[\s\S]*?"gitVersion": "([^"]+)"/)![1];
  const text = JSON.stringify({ ground, kube, ...(ground === 'real' ? { at: new Date().toISOString().slice(0, 10) } : {}), cases: Object.fromEntries(todo.filter((c) => all[c.id]).map((c) => [c.id, all[c.id]])) } satisfies Answers, null, 1); if (out) writeFileSync(out, `${text}\n`); else console.log(text);
}
