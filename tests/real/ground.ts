// The two grounds a case is played on: the practice cluster of KAC, and a real cluster (kind) behind kubectl. The case does not know which one it is on.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorld, second } from '../../packages/core/kube/boot.ts';
import { at } from '../../packages/core/kube/world.ts';
import { enter } from '../../packages/core/kube/desk.ts';

export type Said = { line: string; rc: number; text: string };
export type Ground = { now: () => string;
  real: boolean; said: Said[]; /** one line of a shell; what it said is kept for the comparison */ k: (line: string) => Said; /** the same, not kept */ q: (line: string) => Said;
  list: (what: string, ns?: string) => any[]; get: (what: string, name: string, ns?: string) => any; ns: string; pass: (seconds: number) => void; /** waits until it is true */ until: (f: () => unknown, max?: number) => boolean; /** waits until the answer stays the same */ still: <T>(f: () => T, o?: { least?: number; calm?: number; max?: number }) => T;
};

/** Decided before the first comparison: what differs between any two clusters and says nothing about their behaviour. */
export const IGNORED: [string, RegExp, string][] = [
  ['random ends of names', /-[a-z0-9]{7,10}-[a-z0-9]{5}\b/g, '-<random>'], ['the hash of a ReplicaSet', /(?<=(?:replicaset(?:\.apps)?[/ ]"?|ReplicaSet "?|replicasets\.apps "?)[a-z0-9.-]*?)-[a-z0-9]{8,10}\b/g, '-<hash>'], ['addresses', /\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '<ip>'], ['times', /\b\d{4}-\d\d-\d\dT[\d:.]+Z\b/g, '<time>'], ['how long it took', /\b(?:\d+h)?(?:\d+m)?\d+(?:\.\d+)?m?s\b/g, '<span>'], ['what else is on the node', /(?<=requested: \d+, )used: \d+/g, 'used: <n>'],
  ['notes that only the practice cluster adds', /^\s*(?:\[연습장\].*|(?: {9}).*)$/gm, ''],
];
const NODES: [string, string][] = [['cp-1', 'kac-control-plane'], ['worker-1', 'kac-worker'], ['worker-2', 'kac-worker2'], ['worker-3', 'kac-worker3']];
/** Node names of the practice cluster, in the words of kind and back. The longer name goes first. */
export const toReal = (t: string) => NODES.reduceRight((s, [a, b]) => s.replace(new RegExp(`(?<![\\w-])${a}(?![\\w])`, 'g'), b), t), toPractice = (t: string) => NODES.reduceRight((s, [a, b]) => s.replaceAll(b, a), t);
export const plain = (t: string) => IGNORED.reduce((s, [, re, to]) => s.replace(re, to), toPractice(t)).split('\n').map((l) => l.trimEnd()).filter(Boolean).join('\n');

export function practice(ns: string, workers = 2): Ground {
  const w = createWorld({ workers, seed: 7, settle: 20 }); w.cwd = '/home/student'; const run = (line: string): Said => { const r = enter(w, line); if (r.missing.length) return { line, rc: r.rc, text: `UNSUPPORTED ${r.missing.join(', ')}\n${r.out}` }; second(w); return { line, rc: r.rc, text: r.out }; };
  return common(ns, false, run, (what, n) => structuredClone(((what === 'events' ? w.events : w.s[what]) ?? []).filter((o: any) => n === undefined || o.metadata.namespace === n)), (n) => { for (let i = 0; i < n; i++) second(w); }, 1, () => at(w.t));
}
/** Only the cluster that up.sh has just made on a GitHub machine. Anything else is somebody's. */
export function onlyKind() { const at = spawnSync('kubectl', ['config', 'current-context'], { encoding: 'utf8' }).stdout?.trim() ?? 'no kubectl'; if (process.env.GITHUB_ACTIONS !== 'true' || at !== 'kind-kac') throw new Error(`refusing: the real ground is only the kind cluster of GitHub Actions, and this is "${at}"`); }
export function real(ns: string): Ground {
  onlyKind();
  const dir = mkdtempSync(join(tmpdir(), 'kac-real-')), conf = join(dir, 'config'); writeFileSync(conf, execFileSync('kubectl', ['config', 'view', '--raw', '--minify'], { encoding: 'utf8' }), { mode: 0o600 });
  const env = { ...process.env, KUBECONFIG: conf, HOME: dir, KUBE_EDITOR: 'true' };
  const run = (line: string): Said => { const r = spawnSync('bash', ['-c', toReal(line)], { cwd: dir, env, encoding: 'utf8', timeout: 240_000, maxBuffer: 64e6, input: '' }); return { line, rc: r.status ?? 124, text: `${r.stdout}${r.stderr}` }; };
  const list = (what: string, n?: string) => { const r = spawnSync('kubectl', ['get', what, ...(n === undefined ? ['-A'] : ['-n', n]), '-o', 'json'], { env, encoding: 'utf8', maxBuffer: 256e6, timeout: 60_000 }); if (r.status) { if (/doesn't have a resource type|NotFound/.test(r.stderr)) return []; throw new Error(`kubectl get ${what}: ${r.stderr}`); } return JSON.parse(toPractice(r.stdout)).items; };
  return common(ns, true, run, list, (n) => { execFileSync('sleep', [String(n)]); }, 1.5);
}
const CLUSTER = new Set(['nodes', 'persistentvolumes', 'storageclasses', 'priorityclasses', 'clusterroles', 'clusterrolebindings', 'namespaces', 'customresourcedefinitions']);
function common(ns: string, isReal: boolean, run: (l: string) => Said, list: (what: string, ns?: string) => any[], pass: (n: number) => void, beat: number, now: () => string = () => new Date().toISOString()): Ground {
  const g: Ground = {
    now, real: isReal, said: [], ns, k: (line) => { const s = run(line); g.said.push(s); return s; }, q: run, pass, list: (what, n = ns) => list(what, CLUSTER.has(what) || n === '*' ? undefined : n), get: (what, name, n) => g.list(what, n).find((o) => o.metadata.name === name),
    until: (f, max = 60) => { for (let t = 0; t <= max; t += beat) { if (f()) return true; pass(beat); } return false; },
    still: (f, { least = 6, calm = 5, max = 90 } = {}) => { pass(least); let was = f(), text = JSON.stringify(was), same = 0; for (let t = 0; t < max && same < calm; t += beat) { pass(beat); const now = f(), n = JSON.stringify(now); same = n === text ? same + beat : 0; was = now; text = n; } return was; },
  };
  return g;
}
