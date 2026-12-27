// The rules of docs/RULES.md, and a player that tries to break them with several troubles at once.
//
// A story is a list of steps, plain data: ["fault", "a", "lost", "write", 1], ["do", "scale", "web", 3], ["again"] and so on (see `step`).
// Three things are looked at separately, never one for another: what a person asked for, what each API server received (its own ledger, below the
// safeguards of KAC), and what KAC said about it, in the answer and in the audit log.
//
// Stand-in API servers (tests/fixtures/fake-kube.ts): this proves the decisions of KAC, not how Kubernetes behaves. That is tests/real.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { EventEmitter } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { startFake } from '../fixtures/fake-kube.ts';
import { sampleCluster } from '../fixtures/sample-cluster.ts';

export type Step = (string | number | Step)[];
export class Broken extends Error {}
const D = 'kac-demo', CANARY = { a: 'kanari-A-9f31', b: 'kanari-B-77c2', typed: 'kanari-typed-5d0e' }, b64 = (s: string) => Buffer.from(s).toString('base64');
const seconds = { read: 250, write: 250, late: 420, /** sooner than KAC gives up */ slow: 90 };

/** The manifests of the stories: a new object, a change of one that is there, two at once, a Secret, one that needs its name typed. */
export const DOCS: Record<string, string> = {
  new: `apiVersion: v1\nkind: ConfigMap\nmetadata: { name: fresh, namespace: ${D} }\ndata: { a: "1" }\n`,
  web: `apiVersion: apps/v1\nkind: Deployment\nmetadata: { name: web, namespace: ${D} }\nspec: { replicas: 5 }\n`,
  two: `apiVersion: v1\nkind: ConfigMap\nmetadata: { name: one, namespace: ${D} }\ndata: { a: "1" }\n---\napiVersion: v1\nkind: ConfigMap\nmetadata: { name: two, namespace: ${D} }\ndata: { a: "2" }\n`,
  secret: `apiVersion: v1\nkind: Secret\nmetadata: { name: mine, namespace: ${D} }\nstringData: { p: ${CANARY.typed} }\n`,
  role: `apiVersion: rbac.authorization.k8s.io/v1\nkind: ClusterRole\nmetadata: { name: wide }\nrules: [{ apiGroups: ["*"], resources: ["*"], verbs: ["*"] }]\n`,
};
const PATHS: Record<string, string[]> = { new: [`/api/v1/namespaces/${D}/configmaps/fresh`], web: [`/apis/apps/v1/namespaces/${D}/deployments/web`], two: ['one', 'two'].map((n) => `/api/v1/namespaces/${D}/configmaps/${n}`), secret: [`/api/v1/namespaces/${D}/secrets/mine`], role: ['/apis/rbac.authorization.k8s.io/v1/clusterroles/wide'] };
export const READS = ['/overview', `/network?namespace=${D}`, `/graph?namespace=${D}`, '/diagnose', `/trace?src=${D}/db-0&svc=${D}/web`, `/names?namespace=${D}`, `/list?gvr=core/v1/pods&namespace=${D}`, `/object?gvr=core/v1/secrets&namespace=${D}&name=canary`, `/timeline?gvr=apps/v1/deployments&namespace=${D}&name=web`, '/rbac/graph', `/events?namespace=${D}`, `/netpol/matrix?namespace=${D}`];
export const FAULTS = ['cut', 'lost', 'late', 'slow', '500', '503', '429', '403', 'html', 'quote'] as const;
const KINDS = ['pods', 'services', 'deployments', 'events', 'namespaces', 'networkpolicies', 'secrets', 'nodes', 'configmaps', 'endpointslices', 'daemonsets'];

type Entry = { at: number; cluster: string; method: string; path: string; body: any; dry: boolean; /** what was there when it was applied */ before?: string; applied: boolean; answered: boolean; status: number; done: boolean };
type Act = { n: number; kind: string; cluster: string; at: number; /** what the ledger held before it */ from: number; /** the mode when it was sent */ mode: string; /** a document of the preview had changed by then */ stale: boolean; /** may this request of KAC belong to it? */ mine: (e: Entry) => boolean; before?: Record<string, string>; request: any; answer?: any; quiet?: boolean };
/** What an object says, without what a server or a controller writes. */
const said = (o: any) => { if (!o) return ''; const { status: _s, ...c } = structuredClone(o); for (const k of ['resourceVersion', 'generation', 'uid', 'creationTimestamp', 'managedFields']) delete c.metadata[k]; return JSON.stringify(c); };

class Cluster {
  name: string; api: any; ledger: Entry[] = []; faults: { kind: string; what: string; left: number }[] = []; forbidden = new Set<string>(); store: any; busy = 0; watches = new Set<any>(); refuseWatch = false; onRead: (path: string, bad: boolean) => void = () => {};
  constructor(name: string) { this.name = name; }
  async start() {
    const c = sampleCluster(); this.store = c.objects; const seen = (n: string) => ({ apiVersion: 'v1', kind: 'Secret', type: 'Opaque', metadata: { name: n, namespace: D, uid: `uid-${n}-${this.name}`, resourceVersion: '1', annotations: { 'tool.example/applied': `{"data":"${(CANARY as any)[this.name]}"}` } }, data: { p: b64((CANARY as any)[this.name]) } });
    this.store.secrets.push(seen('canary')); this.api = await startFake(0, { cluster: c, intercept: (m, p, res, u, body) => this.take(m, p, res, u, body) }); return this;
  }
  find(path: string) { const m = /\/([a-z]+)\/([^/]+)$/.exec(path.replace(/\/(scale|eviction)$/, ''))!, ns = /\/namespaces\/([^/]+)\//.exec(path)?.[1]; return (this.store[m[1]] ?? []).find((o: any) => o.metadata.name === m[2] && (!ns || o.metadata.namespace === ns)); }
  async take(method: string, path: string, res: any, url: URL, body: any) {
    const review = /reviews$/.test(path), write = method !== 'GET' && !review, watch = url.searchParams.get('watch') === '1', kind = path.replace(/^\/(api\/v1|apis\/[^/]+\/[^/]+)(\/namespaces\/[^/]+(?=\/))?\//, '').split('/')[0];
    if (watch) { if (this.refuseWatch) return 503; this.watches.add(res); res.on('close', () => this.watches.delete(res)); return; }
    const e: Entry | null = write ? { at: Date.now(), cluster: this.name, method, path, body, dry: url.searchParams.get('dryRun') === 'All', applied: false, answered: false, status: 0, done: false } : null; if (e) this.ledger.push(e);
    const f = this.faults.find((x) => x.left > 0 && (x.what === 'any' || (x.what === 'write' ? write : x.what === 'read' ? !write && !review : !write && x.what === kind))); if (f) f.left--; let k = f?.kind; if (this.forbidden.has(kind)) k = '403';
    this.busy++; const bad = !!k && k !== 'slow'; if (!write && !review) this.onRead(path, bad);
    const end = res.end.bind(res); let over = false; const close = () => { if (!over) { over = true; this.busy--; if (e) e.done = true; } }; res.on('close', close);
    const now = () => { if (e) { const there = this.find(path); e.before = said(there); (e as any).uid = there?.metadata.uid; if (k === 'lost') res.end = (...a: any[]) => { e.applied = !e.dry && res.statusCode < 300; res.socket?.destroy(); close(); }; else res.end = (...a: any[]) => { e.status = res.statusCode; e.applied = !e.dry && res.statusCode < 300; e.answered = !res.destroyed; return end(...a); }; } };
    if (k === 'slow') await sleep(seconds.slow); if (k === 'late') await sleep(seconds.late);
    if (k === 'cut') { res.socket.destroy(); close(); res.headersSent || res.writeHead(500); return; }
    if (k === 'html') { res.writeHead(200, { 'Content-Type': 'text/html' }).end('<html>login</html>'); return; }
    if (k === 'quote') { res.writeHead(write ? 422 : 500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ kind: 'Status', reason: 'Invalid', message: `refused: ${JSON.stringify(body)}`, details: { causes: [{ field: 'data', message: JSON.stringify(body) }] } })); return; }
    now(); if (k === 'lost') { if (!write) { res.socket.destroy(); close(); res.headersSent || res.writeHead(500); } return; }
    if (k === '403' && write && !f) return; // a lost right counts for reading here; writes are refused by a fault
    return k && /^\d+$/.test(k) ? +k : undefined;
  }
  cutWatches() { for (const r of this.watches) r.socket?.destroy(); }
}

/** One KAC for all stories of a process: its modules hold their state, so each story starts with a fresh connection, read-only mode and fresh API servers. */
export async function open(root = resolve(import.meta.dirname, '../..')) {
  const dir = mkdtempSync(join(tmpdir(), 'kac-story-')), kc = join(dir, 'kubeconfig'); process.env.KAC_DATA_DIR = dir; process.env.KAC_KUBECONFIG = kc; delete process.env.KAC_SAMPLE;
  writeFileSync(kc, 'apiVersion: v1\nkind: Config\n'); const lib = (f: string) => import(join(root, 'apps/server', f)); const store = await lib('lib/store.ts'), kube = await lib('lib/kube.ts'), watch = await lib('lib/watch.ts');
  kube.WRITE.limitMs = seconds.write; if (kube.READ) kube.READ.limitMs = seconds.read; watch.WATCH.openMs = 300; if (watch.WATCH.pauseMs) watch.WATCH.pauseMs = 60;
  let out = ''; for (const s of [process.stdout, process.stderr]) { const w = s.write.bind(s); s.write = ((x: any, ...r: any[]) => { if (/kac-story:/.test(String(x))) return (w as any)(String(x).replace('kac-story:', ''), ...r); out += x; return true; }) as any; }
  const app = await (await lib('main.ts')).build(); await app.ready();
  return { dir, kc, store, kube, watch, app, printed: () => out, clear: () => { out = ''; }, close: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}
export type Kac = Awaited<ReturnType<typeof open>>;
export const tell = (s: string) => process.stdout.write(`kac-story:${s}\n`);

export class Play {
  k: Kac; a = new Cluster('a'); b = new Cluster('b'); view = { cluster: 'a', id: '' }; mode = 'read'; readSince = 1; adminAt = 0; /** two steps at once */ two = false; acts: Act[] = []; pending: { kind: string; path: string; body: any; view: { cluster: string; id: string }; name: string } | null = null; last: Act | null = null; previews: Record<string, any> = {};
  uids: Record<string, string> = {}; story: Step[] = []; now = 'a'; checked = { a: 0, b: 0 }; watched: { msgs: any[]; out: any; cut: number; edits: number; from: number } | null = null; count: Record<string, number> = {}; n = 0;
  constructor(k: Kac) { this.k = k; }
  c(n: string) { return n === 'b' ? this.b : this.a; }
  async start() {
    await Promise.all([this.a.start(), this.b.start()]); const cl = (n: string) => `- { name: ${n}, cluster: { server: "http://127.0.0.1:${this.c(n).api.port}", insecure-skip-tls-verify: true } }`;
    writeFileSync(this.k.kc, `apiVersion: v1\nkind: Config\ncurrent-context: a\nusers: [{ name: u, user: { token: t } }]\nclusters:\n${cl('a')}\n${cl('b')}\ncontexts:\n- { name: a, context: { cluster: a, user: u } }\n- { name: b, context: { cluster: b, user: u } }\n`);
    writeFileSync(join(this.k.dir, 'audit.jsonl'), ''); this.k.clear(); this.k.kube.loadConfig('a'); this.k.store.setMode('read'); await this.reload(); return this;
  }
  async close() { this.watched?.out.emit('close'); this.a.api.close(); this.b.api.close(); }
  async http(method: string, url: string, payload?: any, more: any = {}) {
    const r = await this.k.app.inject({ method, url: '/api' + url, headers: { host: '127.0.0.1:8003', cookie: `kac_token=${this.k.store.TOKEN}`, 'x-kac-request': '1', ...(this.view.id ? { 'x-kac-cluster': this.view.id } : {}), ...more }, ...(payload !== undefined ? { payload } : {}) });
    let json: any = null; try { json = JSON.parse(r.body); } catch {} return { status: r.statusCode, body: r.body, json };
  }
  async reload() { const s = await this.http('GET', '/session', undefined, { 'x-kac-cluster': '' }); this.view = { cluster: s.json.config.current, id: s.json.config.id }; }

  // ── what a person does, as the screens do it
  request(kind: string, x: any, y: any): { path: string; body: any; mine: Act['mine']; before?: Record<string, string> } {
    const at = (p: string, m: string) => (e: Entry) => e.path === p && e.method === m; const dep = `/apis/apps/v1/namespaces/${D}/deployments/${x}`, seen = this.uids[`${this.view.cluster}/${x}`];
    switch (kind) {
      case 'save': { const p = this.previews[x]; const docs = DOCS[x]; return { path: '/apply', body: { yaml: docs, ...(p && p.cluster === this.view.cluster ? { seen: p.seen } : {}) }, mine: (e) => e.method === 'PATCH' && PATHS[x].includes(e.path) && e.body?.kind !== undefined, before: p?.cluster === this.view.cluster ? p.before : undefined }; }
      case 'scale': return { path: '/action/scale', body: { gvr: 'apps/v1/deployments', namespace: D, name: x, replicas: y }, mine: (e) => at(`${dep}/scale`, 'PATCH')(e) && e.body.spec.replicas === y };
      case 'restart': return { path: '/action/restart', body: { gvr: 'apps/v1/deployments', namespace: D, name: x }, mine: (e) => at(dep, 'PATCH')(e) && !!e.body.spec?.template?.metadata?.annotations };
      case 'delete': return { path: '/delete', body: { gvr: 'apps/v1/deployments', namespace: D, name: x, ...(seen ? { uid: seen } : {}) }, mine: at(dep, 'DELETE'), before: seen ? { [dep]: seen } : undefined };
      case 'cordon': return { path: '/action/cordon', body: { name: x, on: true }, mine: (e) => at(`/api/v1/nodes/${x}`, 'PATCH')(e) && e.body.spec.unschedulable === true };
      case 'drain': return { path: '/drain', body: { name: x, opts: { ignoreDaemonSets: true, deleteEmptyDirData: true, force: true } }, mine: (e) => (at(`/api/v1/nodes/${x}`, 'PATCH')(e) && e.body.spec.unschedulable === true) || e.path.endsWith('/eviction') };
    }
    throw new Error(`unknown: ${kind}`);
  }
  async send(kind: string, r: ReturnType<Play['request']>, view = this.view, confirm?: string) {
    const act: Act = { n: ++this.n, kind, cluster: view.cluster, at: Date.now(), from: this.c(view.cluster).ledger.length, mode: this.mode, stale: kind === 'save' && Object.entries(r.before ?? {}).some(([p, was]) => said(this.c(view.cluster).find(p)) !== was), mine: r.mine, before: r.before, request: { path: r.path, body: { ...r.body, ...(confirm ? { confirm } : {}) }, headers: { 'x-kac-cluster': view.id, 'x-kac-change': `change-${this.n}-${Math.trunc(performance.now() * 1000)}` } } };
    this.acts.push(act); act.answer = await this.http('POST', act.request.path, act.request.body, act.request.headers); return act;
  }
  async try(kind: string, x: any, y?: any) {
    const r = this.request(kind, x, y), act = await this.send(kind, r); this.last = act;
    if (act.answer.status === 428) { act.quiet = true; this.pending = { ...r, kind, view: { ...this.view }, name: /"([^"]+)"/.exec(act.answer.json.message)![1], r } as any; } return act;
  }
  async type() { const p = this.pending as any; if (!p) return; this.pending = null; this.last = await this.send(p.kind, p.r, p.view, p.name); }

  async step(s: Step): Promise<void> {
    const [what, x, y, z, v] = s as any[]; this.count[what] = (this.count[what] ?? 0) + 1;
    switch (what) {
      case 'fault': this.c(x).faults.push({ kind: y, what: z, left: v }); return;
      case 'forbid': this.c(x).forbidden.add(y); return;
      case 'calm': for (const c of [this.a, this.b]) { c.faults = []; c.forbidden.clear(); c.refuseWatch = false; } return;
      case 'switch': { const r = await this.http('POST', '/context', { context: x }, { 'x-kac-cluster': '' }); if (r.json?.ok) { this.now = x; this.readSince ||= Date.now(); this.mode = 'read'; } return; }
      case 'mode': await this.http('POST', '/mode', { mode: x }); if (this.k.store.getMode() === 'read') { if (this.mode !== 'read') this.readSince = Date.now(); this.mode = 'read'; } else { this.mode = 'admin'; this.adminAt = Date.now(); this.readSince = 0; } return;
      case 'reload': return this.reload();
      case 'edit': this.c(x).api.touch('deployments', y, (o: any) => { o.spec.template ??= {}; o.spec.template.metadata ??= {}; o.spec.template.metadata.labels = { ...o.spec.template.metadata.labels, by: `someone-${++this.n}` }; }); if (this.watched && x === 'a' && this.a.store.deployments.some((o: any) => o.metadata.name === y)) this.watched.edits++; return;
      case 'status': this.c(x).api.touch('deployments', y, (o: any) => { o.status = { ...o.status, observedGeneration: ++this.n }; }); return;
      case 'replace': { const c = this.c(x), o = c.store.deployments.find((d: any) => d.metadata.name === y); if (o) o.metadata.uid = `uid-new-${++this.n}`; return; }
      case 'look': { const o = this.c(this.view.cluster).store.deployments.find((d: any) => d.metadata.name === x); const r = await this.http('GET', `/object?gvr=apps/v1/deployments&namespace=${D}&name=${x}`); if (r.status === 200) this.uids[`${this.view.cluster}/${x}`] = r.json.object.metadata.uid; else delete this.uids[`${this.view.cluster}/${x}`]; void o; return; }
      case 'preview': { delete this.previews[x]; const c = this.c(this.view.cluster), before = Object.fromEntries(PATHS[x].map((p) => [p, said(c.find(p))])), r = await this.http('POST', '/apply', { yaml: DOCS[x], dryRun: true }); this.secret(r.body, x === 'secret'); if (r.status === 200 && r.json.results.every((q: any) => q.status === 'checked')) this.previews[x] = { cluster: this.view.cluster, before, seen: Object.fromEntries(r.json.results.map((q: any) => [q.target, q.seen])) }; return; }
      case 'try': await this.try(x, y, z); return;
      case 'do': await this.try(x, y, z); if (this.last?.answer.status === 428) await this.type(); return;
      case 'type': return this.type();
      case 'again': if (this.last) { const r = this.last.request, ans = await this.http('POST', r.path, r.body, r.headers); this.secret(ans.body, this.last.kind === 'save'); } return;
      case 'other': { const c = this.c(x); for (const p of z ? PATHS[y].slice(z) : PATHS[y]) { const o = c.find(p); if (o) o.data = { ...o.data, by: `someone-${++this.n}` }; else c.store.configmaps.push({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: p.split('/').at(-1), namespace: D, uid: `uid-${++this.n}`, resourceVersion: '1' }, data: { by: 'someone' } }); } return; } // somebody else makes or changes the same objects
      case 'wait': await sleep(x); return this.step(y);
      case 'then': for (const q of s.slice(1)) await this.step(q as Step); return;
      case 'between': { const c = this.a, n = c.ledger.length, writing = c.faults.some((f) => f.what === 'write'); await this.until(() => (writing ? c.ledger.length > n : c.busy > 0), 400); return this.step(x); } // while a request is under way
      case 'both': this.two = true; await Promise.all([this.step(x), this.step(y)]); this.two = false; return;
      case 'read': return this.read(READS[x % READS.length]);
      case 'reveal': { const r = await this.http('POST', '/secret/reveal', { namespace: D, name: 'canary', key: 'p' }); if (r.status === 200 && r.json.value !== (CANARY as any)[this.view.cluster]) throw new Broken(`R2 the value of another cluster was shown: ${r.json.value}`); return; }
      case 'watch': { this.watched?.out.emit('close'); const out: any = Object.assign(new EventEmitter(), { destroyed: false, writeHead() {}, flushHeaders() {}, write: (t: string) => { msgs.push(JSON.parse(t.slice(6))); return true; } }), msgs: any[] = []; out.on('close', () => { out.destroyed = true; }); const list = await this.http('GET', `/list?gvr=apps/v1/deployments&namespace=${D}`); this.k.kube.pinCluster(() => { void this.k.watch.relayWatch(`/apis/apps/v1/namespaces/${D}/deployments`, list.json?.resourceVersion, out); }); this.watched = this.now === 'a' && this.view.cluster === 'a' ? { msgs, out, cut: 0, edits: 0, from: 0 } : null; if (!this.watched) out.emit('close'); else await this.until(() => msgs.length > 0, 600); return; }
      case 'cut-watch': { this.a.refuseWatch = !!x; const w = this.watched, n = w?.msgs.length ?? 0, live = this.a.watches.size; this.a.cutWatches(); if (w && live && !(await this.until(() => w.msgs.length > n, 1500))) throw new Broken('R1 a watch ended and the page was not told'); return; }
    }
    throw new Error(`unknown step: ${what}`);
  }
  async until(f: () => boolean, ms: number) { const end = Date.now() + ms; while (!f() && Date.now() < end) await sleep(5); return f(); }
  async calm() { await this.until(() => !this.a.busy && !this.b.busy, 3000); }

  // ── R1: what could not be read is said to be unread
  async read(url: string) {
    if (!this.two) { await this.calm(); await sleep(20); await this.calm(); } // what an earlier step still asks does not count for this one: a drain that failed has its other questions on their way
    const c = this.c(this.view.cluster), failed = new Set<string>(); c.onRead = (p, bad) => { if (bad) failed.add(p); else if (p.endsWith('/events') || url.startsWith('/trace')) for (const f of failed) if (f.split('/').at(-1) === p.split('/').at(-1)) failed.delete(f); /* asked again (the older API, or the one namespace that matters) and answered */ }; const got = await this.http('GET', url); c.onRead = () => {}; this.secret(got.body); if (got.status !== 200) await sleep(20); /* its other questions are still on their way, and must not count for the next page */ if (got.status !== 200 || this.view.cluster !== this.now) return;
    const { faults, forbidden } = c; c.faults = []; c.forbidden = new Set(); const kc = this.k.kube; void kc; const truth = await this.http('GET', url); c.faults = faults; c.forbidden = forbidden; if (truth.status !== 200) return; const g = got.json, t = truth.json, name = url.split('?')[0].slice(1);
    const no = (m: string): never => { throw new Broken(`R1 ${name}: ${m} (not read: ${[...failed].join(', ')})`); }; const key = (f: any) => `${f.rule} ${f.resource.kind}/${f.resource.name}`;
    if (!failed.size) return; const lost = [...failed].map((p) => p.split('/').at(-1)!).filter((k) => KINDS.includes(k));
    if (name === 'diagnose') { const real = new Set(t.findings.map(key)); for (const f of g.findings) if (!real.has(key(f))) no(`invented ${key(f)}`); }
    if (name === 'overview') { for (const x of g.checks) { const y = t.checks.find((q: any) => q.id === x.id); if (y && x.status !== y.status && !['unknown', 'info'].includes(x.status)) no(`${x.id} is "${x.status}", really "${y.status}"`); } return; }
    if (name === 'graph') { const real = new Set(t.nodes.filter((n: any) => n.missing).map((n: any) => n.id)); for (const n of g.nodes) if (n.missing && !real.has(n.id)) no(`${n.id} is called missing`); }
    if (name === 'trace' && g.verdict !== undefined && g.verdict !== t.verdict && !/unknown/.test(JSON.stringify(g.verdict))) no(`the verdict is ${JSON.stringify(g.verdict)}, really ${JSON.stringify(t.verdict)}`);
    const says = JSON.stringify([g.unavailable, g.partly, g.unread, g.eventsUnread, g.unreadable]); for (const k of lost) if (!says.includes(k) && !(k === 'events' && g.eventsUnread) && !(k === 'configmaps' && ['network', 'trace'].includes(name) && /추정|unknown|가정|읽지|확인/.test(JSON.stringify([g.domainEvidence, g])))) { if (JSON.stringify(g) !== JSON.stringify(t)) no(`${k} could not be read, and the answer does not say so`); }
  }
  // ── R4
  secret(text: string, own = false) { for (const [n, c] of Object.entries(CANARY)) if (!(own && n === 'typed') && (text.includes(c) || text.includes(b64(c)))) { if (own && text.includes(b64(CANARY.a)) || own && text.includes(b64(CANARY.b))) continue; throw new Broken(`R4 the value of a Secret (${n}) is in an answer: ${text.slice(Math.max(0, text.indexOf(c) - 80), text.indexOf(c) + 40)}`); } }

  /** Looks at everything that must hold after each step. */
  async look() {
    await this.calm();
    for (const c of [this.a, this.b]) for (const e of c.ledger.slice(this.checked[c.name as 'a'])) {
      if (e.dry) continue; const by = this.acts.filter((x) => x.cluster === c.name && !x.quiet && x.mine(e));
      if (!by.length) throw new Broken(`R2 nobody asked for ${e.method} ${e.path} on cluster ${c.name}`);
      if (by.every((x) => x.mode === 'read' && this.adminAt < x.at) /* nor was the mode changed while it was under way */ || (this.readSince && c.name === this.now && e.at > this.readSince + 80)) throw new Broken(`R2 a change went out in read-only mode: ${e.method} ${e.path}`);
      if (e.applied) { const same = c.ledger.filter((x) => x.applied && x.path === e.path && x.method === e.method && by.some((q) => q.mine(x))).length; if (same > by.length) throw new Broken(`R2 asked for once, done ${same} times: ${e.method} ${e.path}`);
        if (by.length === 1 && by[0].stale) throw new Broken(`R2 a part of the preview no longer held, and another part was written: ${e.path}`); const seen = by.at(-1)!.before?.[e.path]; if (seen !== undefined && by.length === 1) { const now = e.method === 'DELETE' ? this.uidBefore(c, e) : e.before; if (now !== undefined && now !== seen) throw new Broken(`R2 the object had changed since it was confirmed: ${e.method} ${e.path}`); } }
    }
    this.checked = { a: this.a.ledger.length, b: this.b.ledger.length };
    const log = readFileSync(join(this.k.dir, 'audit.jsonl'), 'utf8'), lines = log.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    for (const x of this.acts.filter((q) => q.answer && !(q as any).seen)) { (x as any).seen = true; this.judge(x, lines); this.secret(x.answer.body, x.kind === 'save'); }
    for (const [where, text] of [['the audit log', log], ['the terminal', this.k.printed()]]) for (const v of Object.values(CANARY)) if (text.includes(v) || text.includes(b64(v))) throw new Broken(`R4 the value of a Secret is in ${where}`);
    const w = this.watched; if (w && !this.a.refuseWatch && w.edits) { const told = () => w.msgs.slice(w.from).some((m) => ['MODIFIED', 'ADDED', 'RESYNC', 'ERROR'].includes(m.type)); if (!(await this.until(told, 2500))) throw new Broken('R1 a change after the watch came back was never told'); w.from = w.msgs.length; w.edits = 0; }
  }
  uidBefore(_c: Cluster, e: Entry) { return (e as any).uid; }
  /** The answer and the record against the ledger. */
  judge(x: Act, lines: any[]) {
    const c = this.c(x.cluster), mine = c.ledger.slice(x.from).filter((e) => !e.dry && x.mine(e)), done = mine.filter((e) => e.applied), heard = done.filter((e) => e.answered), { status, json } = x.answer; const ok = status === 200 && !json?.outcome, rest = `${x.kind} ${status} ${JSON.stringify(json?.message ?? json?.outcome ?? '').slice(0, 200)}`;
    const alone = this.acts.filter((q) => q.cluster === x.cluster && q.kind === x.kind && Math.abs(q.at - x.at) < 2000).length === 1; if (!alone) return; // two at once: whose request was whose cannot be told from outside
    if (ok && !heard.length && !(x.kind === 'drain')) throw new Broken(`R3 "done" is said, and no API server said so: ${rest}`);
    const unsure = /적용됐을 수|result unknown/.test(x.answer.body); if (!ok && status !== 200 && done.length > heard.length && !unsure) throw new Broken(`R3 it was made, and the answer calls it failed: ${rest}`);
    if (json?.results && x.kind === 'save') for (const r of json.results) { const p = PATHS[Object.keys(DOCS).find((d) => DOCS[d] === x.request.body.yaml)!].find((q) => r.target.endsWith(`/${q.split('/').at(-1)}`) || r.target.endsWith(` ${q.split('/').at(-1)}`)), there = done.some((e) => e.path === p); if (r.status === 'saved' && !there) throw new Broken(`R3 ${r.target} is called saved and is not`); if (r.status !== 'saved' && there && !/result unknown/.test(JSON.stringify(r))) throw new Broken(`R3 ${r.target} was saved and is called ${r.status}`); }
    if (x.quiet || !mine.length) return; const rec = lines.filter((l) => l.id).at(-1); void rec; const kinds: Record<string, string> = { save: 'apply', scale: 'scale', restart: 'restart', delete: 'delete', cordon: 'cordon', drain: 'drain' }, own = lines.filter((l) => l.action === kinds[x.kind] && Date.parse(l.at) >= x.at - 2);
    if (!own.some((l) => l.result === 'started')) throw new Broken(`R3 a change was sent without a record that it started: ${x.kind}`); if (own.some((l) => l.result === 'ok') && !heard.length) throw new Broken(`R3 the audit log says "ok": ${rest}`);
  }
  async play(story: Step[]) { for (const s of story) { this.story.push(s); await this.step(s); await this.look(); } await sleep(0); }
}

/** Plays one story from the start. Returns why it broke a rule, or null. */
export async function play(k: Kac, story: Step[]): Promise<{ why: string | null; count: Record<string, number> }> {
  const p = await new Play(k).start(); try { await p.play(story); return { why: null, count: p.count }; } catch (e: any) { if (e instanceof Broken) return { why: e.message, count: p.count }; throw Object.assign(e, { story }); } finally { await p.close(); }
}

// ── stories that nobody thought of
export function dice(seed: number) { let s = seed >>> 0; const r = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; return { n: (m: number) => Math.floor(r() * m), one: <T>(x: readonly T[]): T => x[Math.floor(r() * x.length)], chance: (p: number) => r() < p }; }
export function make(seed: number): Step[] {
  const d = dice(seed), doc = () => d.one(Object.keys(DOCS)), dep = () => d.one(['web', 'web', 'api']), cl = () => (d.chance(0.8) ? 'a' : 'b');
  const change = (): Step => d.one<Step>([['save', doc()], ['save', doc()], ['scale', dep(), d.n(4)], ['restart', dep()], ['delete', dep()], ['cordon', 'worker-1'], ['drain', d.one(['worker-1', 'worker-2'])]]);
  const fault = (): Step => ['fault', cl(), d.one(FAULTS), d.one(['write', 'write', 'read', 'any', ...KINDS]), 1 + d.n(3)];
  const act = (): Step => d.one<() => Step>([() => ['do', ...change()], () => ['do', ...change()], () => ['try', ...change()], () => ['type'], () => ['again'], () => ['preview', doc()], () => ['look', dep()], () => ['read', d.n(READS.length)], () => ['read', d.n(READS.length)], () => ['reveal'], () => ['mode', d.one(['admin', 'admin', 'read'])], () => ['switch', cl()], () => ['reload'], () => ['edit', cl(), dep()], () => ['other', cl(), d.one(['new', 'two']), d.n(2)], () => ['replace', cl(), dep()], () => ['status', cl(), dep()], () => ['forbid', cl(), d.one(KINDS)], () => ['calm'], () => ['watch'], () => ['cut-watch', d.n(2)]])();
  const story: Step[] = [['mode', 'admin']]; while (story.length < 7 + d.n(9)) { const x = d.n(10); if (x < 4) story.push(fault()); if (x === 4) { const one = act(), two = act(); if (!['watch', 'cut-watch', 'read', 'type', 'again'].some((w) => [one[0], two[0]].includes(w))) { story.push(['both', one, d.chance(0.5) ? ['wait', d.n(200), two] : two]); continue; } } if (x === 5) { const c = doc(); story.push(['preview', c], act(), ['do', 'save', c]); continue; } story.push(act()); } return story;
}
/** The shortest story that still breaks the same rule: steps are left out one by one, and what is left is tried again. */
export async function shorten(k: Kac, story: Step[], why: string): Promise<Step[]> {
  const rule = why.slice(0, 2); let now = story, again = true;
  while (again) { again = false; for (let i = 0; i < now.length; i++) { const tries = [now.toSpliced(i, 1), ...(now[i][0] === 'both' ? [now.toSpliced(i, 1, now[i][1] as Step), now.toSpliced(i, 1, now[i][2] as Step)] : []), ...(now[i][0] === 'wait' ? [now.toSpliced(i, 1, now[i][2] as Step)] : [])]; for (const t of tries) { const r = await play(k, t).catch(() => null); if (r?.why?.startsWith(rule)) { now = t; again = true; i--; break; } } } }
  return now;
}
