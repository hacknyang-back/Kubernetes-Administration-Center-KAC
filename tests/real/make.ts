// Short ways to write the objects of the cases.
import type { Ground } from './ground.ts';

export type Case = { id: string; area: string; /** touches things that belong to the whole cluster: nothing else may run beside it */ alone?: boolean; workers?: number; play: (g: Ground) => unknown };
export const cases: Case[] = [];
export const add = (area: string, id: string, play: Case['play'], more: Partial<Case> = {}) => { if (cases.some((c) => c.id === `${area}-${id}`)) throw new Error(`two cases are called ${area}-${id}`); cases.push({ id: `${area}-${id}`, area, play, ...more }); };

export const SLEEP = { image: 'busybox:1.37', command: ['sleep', '1d'] };
export const pod = (name: string, spec: any = {}, labels: any = { app: name }) => { const { containers, ...rest } = spec; return { apiVersion: 'v1', kind: 'Pod', metadata: { name, labels }, spec: { terminationGracePeriodSeconds: 0, ...rest, containers: containers ?? [{ name: 'c', ...SLEEP }] } }; };
export const box = (more: any = {}, name = 'c') => [{ name, ...SLEEP, ...more }];
export const dep = (name: string, replicas: number, spec: any = {}, more: any = {}) => ({ apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name }, spec: { replicas, selector: { matchLabels: { app: name } }, ...more, template: { metadata: { labels: { app: name }, ...more.template?.metadata }, spec: { terminationGracePeriodSeconds: 0, ...spec, containers: spec.containers ?? [{ name: 'c', ...SLEEP }] } } } });
export const svc = (name: string, ports: any[], more: any = {}) => ({ apiVersion: 'v1', kind: 'Service', metadata: { name }, spec: { selector: { app: name }, ports, ...more } });
export const web = (more: any = {}) => [{ name: 'web', image: 'registry.kac.local/shop-web:1.1', ports: [{ name: 'http', containerPort: 8080 }], ...more }];
export const file = (...o: any[]) => `<<'EOF'\n${o.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n---\n')}\nEOF`;
export const apply = (g: Ground, ...o: any[]) => g.k(`kubectl apply -f - ${file(...o)}`);
export const quiet = (g: Ground, ...o: any[]) => { const s = g.q(`kubectl apply -f - ${file(...o)}`); if (s.rc) throw new Error(`the ground refused what the case needs: ${s.text}`); };

export const cond = (o: any, type: string) => (o?.status?.conditions ?? []).find((c: any) => c.type === type);
export const isReady = (p: any) => !!p && !p.metadata.deletionTimestamp && cond(p, 'Ready')?.status === 'True';
export const alive = (g: Ground, app?: string) => g.list('pods').filter((p) => !p.metadata.deletionTimestamp && (!app || p.metadata.labels?.app === app));
export const ready = (g: Ground, n: number, app?: string, max = 90) => g.until(() => alive(g, app).filter(isReady).length === n, max);
/** What became of a Pod: the words that kubectl get pods is made of. */
export const fate = (p: any) => (p ? { phase: p.status?.phase, ready: cond(p, 'Ready')?.status ?? null, init: (p.status?.initContainerStatuses ?? []).map(state), box: (p.status?.containerStatuses ?? []).map(state) } : null);
const state = (c: any) => { const s = c.state ?? {}; return `${c.name}: ${s.running ? 'running' : s.waiting ? s.waiting.reason : s.terminated ? `${s.terminated.reason} ${s.terminated.exitCode}` : '?'}${c.lastState?.terminated ? ` after ${c.lastState.terminated.reason} ${c.lastState.terminated.exitCode}` : ''}${c.ready ? ' ready' : ''}`; };

export const NODES = ['cp-1', 'worker-1', 'worker-2'];
const onNode = (p: any, node: string) => { const o = structuredClone(p), a = ((o.spec.affinity ??= {}).nodeAffinity ??= {}), r = (a.requiredDuringSchedulingIgnoredDuringExecution ??= { nodeSelectorTerms: [{}] }); for (const t of r.nodeSelectorTerms) t.matchFields = [...(t.matchFields ?? []), { key: 'metadata.name', operator: 'In', values: [node] }]; return o; };
const placed = (g: Ground, name: string) => { g.until(() => { const c = cond(g.get('pods', name), 'PodScheduled'); return c && (c.status === 'True' || c.message); }, 20); const p = g.get('pods', name); return { node: p?.spec.nodeName ?? null, why: cond(p, 'PodScheduled')?.message ?? null }; };
const gone = (g: Ground, name: string) => { g.q(`kubectl delete pod ${name} --force --grace-period=0`); g.until(() => !g.get('pods', name), 30); };
/** Asks the scheduler about every node in turn, by a Pod that may only go there. Then once about the Pod as it is, for the words of the refusal. */
export function mayGo(g: Ground, p: any): unknown {
  const to: string[] = []; for (const n of NODES) { quiet(g, onNode(p, n)); if (placed(g, p.metadata.name).node) to.push(n); gone(g, p.metadata.name); }
  if (to.length) return { to }; quiet(g, p); const { why } = placed(g, p.metadata.name); gone(g, p.metadata.name); return { to, why };
}
/** What a request from inside a Pod meets. */
export function ask(g: Ground, from: string, url: string, box = ''): string {
  const s = g.q(`kubectl exec ${from}${box ? ` -c ${box}` : ''} -- wget -qO- -T 3 ${url}`), t = s.text;
  return s.rc === 0 ? `ok: ${t.replace(/ \(.*\)/, '').trim().split('\n')[0]}` : /bad address|resolve/.test(t) ? 'no such name' : /refused/.test(t) ? 'refused' : /timed out|timeout/.test(t) ? 'timeout' : /HTTP\/1\.\d (\d+)/.exec(t)?.[1] ?? /server returned error: HTTP\/\S+ (\d+)/.exec(t)?.[1] ?? `? ${t.trim().slice(0, 80)}`;
}
/** The same question until the answer stays the same: rules of the network need a moment. */
export const steady = (g: Ground, f: () => string): string => g.still(f, { least: 2, calm: 4, max: 40 });
export const events = (g: Ground, reason: RegExp) => [...new Set(g.list('events').filter((e) => reason.test(e.reason)).map((e) => `${e.type} ${e.reason}: ${e.message.trim()}`))].sort();
