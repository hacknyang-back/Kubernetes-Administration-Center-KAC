import type { World } from '../../../packages/core/kube/world.ts';
import { toPractice } from '../ground.ts';
import { NODE, place, refresh, sh, swap } from './boot.ts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Outcome = { out: string; rc: number; edit?: undefined; clear?: boolean; missing: string[] };
export const prompt = () => 'student@desk:~$ ';
/** One entry of the terminal, on the real cluster: `ssh worker-1` goes into the kind node of that name, where nobody needs sudo. */
export function enter(w: World, line: string): Outcome {
  const go = /^\s*ssh (\S+)\s*$/.exec(line); if (go) { w.at = go[1]; return { out: '', rc: 0, missing: [] }; } if (/^\s*exit\s*$/.test(line)) { w.at = 'desk'; return { out: '', rc: 0, missing: [] }; }
  const text = swap(line), node = NODE[w.at];
  // a kind node is a container: some checks that kubeadm makes of a machine cannot pass there
  const r = node ? sh('docker', ['exec', '-i', node, 'bash', '-c', `sudo() { "$@"; }; kubeadm() { if [ "$1" = join ]; then command kubeadm "$@" --ignore-preflight-errors=all; else command kubeadm "$@"; fi; }\n${text}`], { input: '' }) : sh('bash', ['-c', `cd "$HOME"; ${text}`], { cwd: place.home, input: '' });
  for (const m of line.matchAll(/kubectl (?:-n \S+ )?(delete|drain|cordon|uncordon) (\w+)(?:[ /](\S+))?/g)) w.did.push(['delete'].includes(m[1]) ? { t: w.t, verb: m[1], kind: { pod: 'Pod', pods: 'Pod' }[m[2]] ?? m[2], ns: w.ns, name: m[3] ?? '' } : { t: w.t, verb: m[1], kind: 'Node', name: m[2] } as any);
  return { out: toPractice(`${r.stdout}${r.stderr}`), rc: r.status ?? 124, missing: [] };
}
export function save(w: World, path: string, text: string) { const p = path.replace('/home/student/', ''); writeFileSync(join(place.home, p), text); refresh(w); return { ok: true, text: '' }; }
