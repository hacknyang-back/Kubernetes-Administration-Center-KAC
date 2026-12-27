// Takes the safeguards of KAC out one by one (in a copy) and asks whether the stories notice. A safeguard that nobody would miss is either not needed or not tested.
//   node tests/stories/guards.ts [name]
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Step } from './story.ts';

const ROOT = resolve(import.meta.dirname, '../..'), API = 'apps/server/routes/api.ts', KUBE = 'apps/server/lib/kube.ts', WATCH = 'apps/server/lib/watch.ts', SNAP = 'apps/server/lib/snapshot.ts', RECORD = 'apps/server/lib/record.ts';
export type Guard = { name: string; rule: string; file: string; from: string; to: string; /** the shortest story that needs it, found by the long run */ story: Step[] };
export const GUARDS: Guard[] = [
  { name: 'a change goes to the cluster of the view', rule: 'R2', file: API, from: "shown !== configInfo().id ? new HttpError(", to: 'false ? new HttpError(', story: [['switch', 'b'], ['mode', 'admin'], ['do', 'scale', 'web', 2]] },
  { name: 'a running job stays on its cluster', rule: 'R2', file: KUBE, from: 'return p === undefined ? live : p;', to: 'return live;', story: [['mode', 'admin'], ['do', 'cordon', 'worker-1'], ['fault', 'a', 'slow', 'read', 30], ['both', ['do', 'drain', 'worker-1'], ['wait', 40, ['then', ['switch', 'b'], ['reload'], ['mode', 'admin']]]]] },
  { name: 'read-only mode', rule: 'R2', file: API, from: "if (getMode() !== 'admin') throw", to: 'if (false) throw', story: [['do', 'scale', 'web', 2]] },
  { name: 'read-only mode after a cluster switch', rule: 'R2', file: API, from: "if (r.ok) { setMode('read');", to: 'if (r.ok) {', story: [['mode', 'admin'], ['switch', 'b'], ['reload'], ['do', 'scale', 'web', 2]] },
  { name: 'the mode is asked again right before sending', rule: 'R2', file: API, from: 'if (clusterIsLive()) mayChange(o); /* a job', to: '/* a job', story: [['mode', 'admin'], ['do', 'cordon', 'worker-1'], ['fault', 'a', 'slow', 'read', 30], ['both', ['do', 'drain', 'worker-1'], ['wait', 60, ['mode', 'read']]]] },
  { name: 'one request is done once', rule: 'R2', file: API, from: "if (arrived.has(id)) throw", to: 'if (false) throw', story: [['mode', 'admin'], ['do', 'restart', 'web'], ['again']] },
  { name: 'the preview still stands, asked before the first write', rule: 'R2', file: API, from: 'if (Object.hasOwn(seen, p.target) && markOf(await now(p.path)) !== seen[p.target]) throw changedSince(p.target);', to: '', story: [['mode', 'admin'], ['preview', 'two'], ['other', 'a', 'two', 1], ['do', 'save', 'two']] },
  { name: 'the preview still stands, asked again right before the write', rule: 'R2', file: API, from: "const held = Object.hasOwn(seen, target); if (held && markOf(current) !== seen[target]) throw changedSince(target, !results.some((x) => x.status === 'saved'));", to: 'const held = false;', story: [['mode', 'admin'], ['preview', 'web'], ['fault', 'a', 'slow', 'deployments', 2], ['both', ['do', 'save', 'web'], ['wait', 130, ['edit', 'a', 'web']]]] },
  { name: 'the API server refuses when it changed in between', rule: 'R2', file: API, from: 'resourceVersion: current.metadata.resourceVersion', to: '', story: [['mode', 'admin'], ['preview', 'web'], ['fault', 'a', 'slow', 'write', 1], ['both', ['do', 'save', 'web'], ['between', ['edit', 'a', 'web']]]] },
  { name: 'the object on the screen is the one that is deleted', rule: 'R2', file: API, from: 'const uid = req.body.uid ?', to: 'const uid = false ?', story: [['mode', 'admin'], ['look', 'web'], ['replace', 'a', 'web'], ['do', 'delete', 'web']] },
  { name: 'an answer that was lost is not a failure', rule: 'R3', file: API, from: "if (e instanceof KubeError && e.status === 0 && e.sent && !o.dryRun) e.message +=", to: 'if (false) e.message +=', story: [['mode', 'admin'], ['fault', 'a', 'lost', 'write', 1], ['do', 'scale', 'web', 2]] },
  { name: 'a change is written down before it starts', rule: 'R3', file: API, from: "const lost = [id ? audit({ id, ...base, result: 'started' }) : null];", to: 'const lost: any[] = [];', story: [['mode', 'admin'], ['do', 'restart', 'web']] },
  { name: 'one of several documents failed: said for each', rule: 'R3', file: API, from: "results.push({ target, status: 'failed',", to: "results.push({ target, status: 'saved',", story: [['mode', 'admin'], ['fault', 'a', '500', 'write', 1], ['do', 'save', 'two']] },
  { name: 'a list that failed is named', rule: 'R1', file: SNAP, from: "errors.push(e); unavailable[k] = e instanceof KubeError ? e.kind : 'error';", to: 's[k] = [];', story: [['forbid', 'a', 'services'], ['read', 3]] },
  { name: 'names that could not be read are named', rule: 'R1', file: API, from: "unavailable[res] = e instanceof KubeError ? e.kind : 'error'; return null;", to: 'return null;', story: [['fault', 'a', '503', 'services', 1], ['read', 5]] },
  { name: 'a page of a proxy is not an empty list', rule: 'R1', file: KUBE, from: "if ((!r.accept || /json/.test(r.accept)) && text &&", to: 'if (!r.accept && text &&', story: [['fault', 'a', 'html', 'services', 1], ['read', 5]] },
  { name: 'a watch that ended is told', rule: 'R1', file: WATCH, from: "send({ type: 'ERROR', message: why, retryMs: pause });", to: 'await sleep(3000);', story: [['mode', 'admin'], ['watch'], ['cut-watch', 1]] },
  { name: 'values of a Secret are masked', rule: 'R4', file: API, from: "if (o?.kind !== 'Secret') return o;", to: 'return o;', story: [['read', 7]] },
  { name: 'what a refusal quotes stays out of the log', rule: 'R4', file: RECORD, from: 'if (secret) return `', to: 'if (secret) return e.message + `', story: [['mode', 'admin'], ['fault', 'a', 'quote', 'write', 1], ['do', 'save', 'secret']] },
];

/** Plays the story of a safeguard on a copy of KAC without it, in a process of its own. Returns what broke, or null when nobody noticed. */
export async function without(g: Guard): Promise<string | null> {
  const root = mkdtempSync(join(tmpdir(), 'kac-guard-')); try {
    for (const d of ['apps/server', 'packages', 'package.json']) cpSync(join(ROOT, d), join(root, d), { recursive: true }); symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'));
    const file = join(root, g.file), text = readFileSync(file, 'utf8'); if (text.split(g.from).length !== 2) throw new Error(`the safeguard "${g.name}" is not where this list says: ${g.file}`); writeFileSync(file, text.replace(g.from, () => g.to));
    const story = join(root, 'story.json'); writeFileSync(story, JSON.stringify([{ why: g.rule, story: g.story }]));
    const out = await new Promise<string>((done) => { const p = spawn(process.execPath, [join(ROOT, 'tests/stories/run.ts'), '--replay', story], { env: { ...process.env, KAC_ROOT: root }, stdio: ['ignore', 'pipe', 'pipe'] }); let t = ''; p.stdout.on('data', (c) => { t += c; }); p.stderr.on('data', (c) => { t += c; }); p.on('close', () => done(t)); });
    return new RegExp(`BROKEN (${g.rule} .*)`).exec(out)?.[1] ?? (/holds/.test(out) ? null : `?? ${out.slice(0, 800)}`);
  } finally { rmSync(root, { recursive: true, force: true }); }
}
if (import.meta.main) { let bad = 0; for (const g of GUARDS.filter((x) => !process.argv[2] || x.name.includes(process.argv[2]))) { const r = await without(g); if (!r || r.startsWith('??')) bad++; console.log(`${r ? (r.startsWith('??') ? 'ERROR   ' : 'noticed ') : 'NOBODY NOTICED'} ${g.name}: ${r ?? ''}`); } process.exit(bad ? 1 : 0); }
