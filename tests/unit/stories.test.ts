// docs/RULES.md: the short run. The long one is `node tests/stories/run.ts --minutes 40`, `guards.ts` and `killed.ts 60`.
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { GUARDS, without } from '../stories/guards.ts';
import { killed } from '../stories/killed.ts';

const ROOT = resolve(import.meta.dirname, '../..'), run = (...a: string[]) => { const r = spawnSync(process.execPath, [join(ROOT, 'tests/stories/run.ts'), ...a], { encoding: 'utf8', timeout: 100_000 }); return `${r.stdout}${r.stderr}`; };

describe('the rules hold with several troubles at once', () => {
  it('150 stories that nobody wrote', () => { const out = run('--count', '150', '--from', '70001'); expect(out).toMatch(/150 stories, 0 broke a rule/); }, 110_000);
  it('the shortest stories that once broke a rule', () => { const saved = JSON.parse(readFileSync(join(ROOT, 'tests/stories/broken.json'), 'utf8')); expect(saved.length).toBeGreaterThan(5); const out = run('--replay', join(ROOT, 'tests/stories/broken.json')); expect(out).toContain(`${saved.length} stories, 0 broke a rule`); }, 60_000);
  it('KAC is killed in the middle of a change', async () => { const r = await killed(5, 3); expect(r.broken).toEqual([]); expect(r.seen['made, answer not heard']).toBeGreaterThan(0); }, 60_000);
});
describe('every safeguard is missed when it is taken out', () => {
  it.each(GUARDS.map((g) => [g.name, g] as const))('%s', { timeout: 40_000 }, async (_n, g) => { expect(await without(g)).toMatch(new RegExp(`^${g.rule} `)); });
});
describe('what is practised does not reach a real cluster (R5)', () => {
  it('the practice cluster knows no way out: it imports nothing of the server, of the network or of the screens', () => {
    const files = (d: string): string[] => readdirSync(join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${d}/${e.name}`) : [`${d}/${e.name}`])), core = files('packages/core').filter((f) => f.endsWith('.ts')); expect(core.length).toBeGreaterThan(40);
    for (const f of core) { const t = readFileSync(join(ROOT, f), 'utf8'); for (const [, a, b, c] of t.matchAll(/^(?:import|export)\b[^;]*?\bfrom '([^']+)'|\bimport\('([^']+)'\)|^import '([^']+)'/gm)) { const from = a ?? b ?? c; expect(from, f).toMatch(/^(\.\.?\/|yaml$)/); expect(join(f, '..', from), f).toMatch(/^packages\/core\/|yaml$/); } expect(t.replace(/\/\/.*|'[^'\n]*'|`[^`]*`/g, ''), f).not.toMatch(/\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/); }
  });
});
