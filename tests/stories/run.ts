// Plays stories against the rules (docs/RULES.md). The short run is in `npm test`; this is the long one, before a release:
//   node tests/stories/run.ts --minutes 40 [--from 1] [--out broken.json]     node tests/stories/run.ts --count 200     node tests/stories/run.ts --replay tests/stories/broken.json
import { readFileSync, writeFileSync } from 'node:fs';
import { make, open, play, shorten, tell, type Step } from './story.ts';

const arg = (n: string, d = '') => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const k = await open(process.env.KAC_ROOT || undefined), end = Date.now() + (+arg('minutes', '0') || 1e6) * 60_000, max = +arg('count', '0') || Infinity, from = +arg('from', '1'), found: { seed?: number; why: string; story: Step[] }[] = [], count: Record<string, number> = {}; let n = 0;
if (arg('replay')) for (const x of JSON.parse(readFileSync(arg('replay'), 'utf8'))) { const r = await play(k, x.story as Step[]); n++; tell(`${r.why ? `BROKEN ${r.why}` : 'holds'}  (${x.why})`); if (r.why) found.push({ why: r.why, story: x.story }); }
else for (let seed = from; n < max && Date.now() < end; seed++, n++) {
  const story = make(seed); let r; try { r = await play(k, story); } catch (e: any) { tell(`seed ${seed}: the player failed: ${e.stack}\n${JSON.stringify(story)}`); process.exitCode = 2; break; } for (const [w, c] of Object.entries(r.count)) count[w] = (count[w] ?? 0) + (c as number);
  if (r.why) { const short = arg('raw') ? story : await shorten(k, story, r.why), why = (await play(k, short)).why ?? r.why; found.push({ seed, why, story: short }); tell(`seed ${seed}: ${why}\n   ${JSON.stringify(short)}`); if (arg('out')) writeFileSync(arg('out'), JSON.stringify(found, null, 1)); if (found.length >= +arg('stop', '20')) { n++; break; } }
}
tell(`${n} stories, ${found.length} broke a rule · steps: ${Object.entries(count).sort((a, b) => b[1] - a[1]).map(([w, c]) => `${w} ${c}`).join(', ')}`);
await k.close(); process.exit(process.exitCode || (found.length ? 1 : 0));
