import type { World } from '../../../packages/core/kube/world.ts';
import { NODE, sh, swap } from './boot.ts';

type From = { pod: any } | { node: string } | { outside: true };
const run = (from: From, cmd: string[]) => ('pod' in from ? sh('kubectl', ['exec', '-n', from.pod.metadata.namespace, from.pod.metadata.name, '--', ...cmd]) : 'node' in from ? sh('docker', ['exec', NODE[from.node], ...cmd]) : sh(cmd[0], cmd.slice(1)));
const why = (t: string) => (/bad address|resolve|not known/.test(t) ? 'dns' : /refused/.test(t) ? 'refused' : 'timeout');
/** The same questions as packages/core/kube/net.ts, asked for real from inside the Pod. */
export function http(_w: World, from: From, url: string) {
  const u = swap(url), r = 'pod' in from ? run(from, ['wget', '-qO-', '-T', '3', u]) : run(from, ['curl', '-sS', '-f', '-m', '3', u]);
  return r.status === 0 ? { ok: true, code: 200, text: r.stdout, body: r.stdout } : { ok: false, err: why(r.stderr), text: r.stderr, body: '' };
}
export function tcp(_w: World, from: From, host: string, port: number) { const r = run(from, ['nc', '-z', '-w', '3', swap(host), String(port)]); return r.status === 0 ? { ok: true } : { ok: false, err: why(r.stderr || (r.status === 1 && !r.stderr ? 'timed out' : '')) }; }
