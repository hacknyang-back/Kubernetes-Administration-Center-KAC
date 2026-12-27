// How long one diagnosis takes, without the network: old and new in turn, each in a process of its own, on the same lists.
//   node scripts/diagnose-speed.ts --old <checkout> --new <checkout> [--rounds 10] [--sizes 1000,5000]
// Prints the median and the quartiles, and whether both found the same.
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

const arg = (n: string, d = '') => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
if (arg('one')) {
  const { bigCluster } = await import('../tests/fixtures/big-cluster.ts'), { normalizeEvent } = await import('../packages/core/events.ts'), { diagnose } = await import(join(resolve(arg('one')), 'packages/core/diagnose.ts')), c: any = bigCluster(+arg('pods') >= 5000 ? 100 : 20, +arg('pods')).objects, s = Object.fromEntries(Object.entries(c).filter(([k, v]) => k !== 'events' && Array.isArray(v))), events = (c.events ?? []).map(normalizeEvent), l: number[] = [];
  let found: any[] = []; for (let i = 0; i < 9; i++) { const t = performance.now(); found = diagnose({ s: Object.fromEntries(Object.entries(s).map(([k, v]) => [k, [...(v as any[])]])), events, cni: { name: null, policy: 'unknown' }, now: Date.parse('2026-12-27T00:00:00Z') }); l.push(performance.now() - t); }
  console.log(JSON.stringify({ first: l[0], later: l.slice(1).sort((a, b) => a - b)[4], found: found.map((f) => `${f.rule} ${f.resource.kind}/${f.resource.namespace}/${f.resource.name}`).sort() })); process.exit(0);
}
const rounds = +arg('rounds', '10'), at = (l: number[], q: number) => { const s = [...l].sort((a, b) => a - b), i = (s.length - 1) * q; return Math.round((s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i % 1)) * 10) / 10; };
for (const pods of arg('sizes', '1000,5000').split(',')) {
  const got: Record<string, { first: number[]; later: number[]; found: Set<string> }> = { old: { first: [], later: [], found: new Set() }, new: { first: [], later: [], found: new Set() } };
  for (let r = 0; r < rounds; r++) for (const side of r % 2 ? ['new', 'old'] : ['old', 'new']) { const p = spawnSync(process.execPath, [import.meta.filename, '--one', arg(side), '--pods', pods], { encoding: 'utf8', maxBuffer: 2 ** 28 }); const o = JSON.parse(p.stdout); got[side].first.push(o.first); got[side].later.push(o.later); got[side].found.add(JSON.stringify(o.found)); }
  for (const k of ['first', 'later'] as const) console.log(`${pods} Pods, ${k}: old ${at(got.old[k], 0.5)} ms (${at(got.old[k], 0.25)}–${at(got.old[k], 0.75)}) · new ${at(got.new[k], 0.5)} ms (${at(got.new[k], 0.25)}–${at(got.new[k], 0.75)})`);
  console.log(`  findings: ${[...got.old.found][0] === [...got.new.found][0] ? `the same (${JSON.parse([...got.new.found][0]).length})` : `old ${JSON.parse([...got.old.found][0]).length}, new ${JSON.parse([...got.new.found][0]).length}`}`);
}
