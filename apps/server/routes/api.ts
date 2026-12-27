// KAC HTTP API. Reads are open in read-only mode; every write requires admin mode, is audited,
// and high-impact writes require typing the resource name (confirm).
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream';
import { relayWatch } from '../lib/watch.ts';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import YAML from 'yaml';
import { kreq, kget, kstream, KubeError, type KubeResult, type Req, WRITE, loadConfig, configInfo, connected, clusterIsLive, pinCluster, perCluster, FIELD_MANAGER } from '../lib/kube.ts';
import { discover, resourcePath, type ApiResource } from '../lib/discovery.ts';
import { snapshot, listEvents, findResource, METADATA } from '../lib/snapshot.ts';
import { audit, readAudit, getMode, setMode } from '../lib/store.ts';
import { commandShape, failure, ref, warningsKept } from '../lib/record.ts';
import { execOnce, probeScript, parseProbe, startForward, stopForward, stopAllForwards, listForwards } from '../lib/stream.ts';
import { analyzeCluster, detectClusterDomain, detectKubeProxy } from '../../../packages/core/cluster.ts';
import { tracePath } from '../../../packages/core/trace.ts';
import { buildGraph, neighborhood, nid } from '../../../packages/core/graph.ts';
import { buildNetwork, accessPath } from '../../../packages/core/network.ts';
import { canJudge, evaluateTraffic, type Known } from '../../../packages/core/netpol.ts';
import { diagnose } from '../../../packages/core/diagnose.ts';
import { eventsFor } from '../../../packages/core/events.ts';
import { planDrain, evictionBody, rollbackPatch, restartPatch, deploymentHistory, daemonSetPlacement, type DrainOpts } from '../../../packages/core/ops.ts';
import { kubectlFor } from '../../../packages/core/kubectl.ts';
import { lineDiff, stripForDiff } from '../../../packages/core/diff.ts';
import { REFS } from '../../../packages/core/refs.ts';
import { rbacGraph } from '../../../packages/core/rbac.ts';

const SYSTEM_NS = new Set(['kube-system', 'kube-public', 'kube-node-lease']);
const RBAC_KINDS = new Set(['Role', 'ClusterRole', 'RoleBinding', 'ClusterRoleBinding']);
const MASK = (n: number) => `<masked: ${n} bytes>`;

// ── helpers
class HttpError extends Error { statusCode: number; code: string; extra?: object; constructor(s: number, code: string, msg: string, extra?: object) { super(msg); this.statusCode = s; this.code = code; this.extra = extra; } }

/** A name that has to be there. Without one the path of an object is the path of its whole list. */
function need(x: any, what = 'name'): string {
  if (typeof x !== 'string' || !x) throw new HttpError(422, 'invalid', `${what}이(가) 필요합니다. (${what} required)`);
  return x;
}
/** One name inside an API path. */
const seg = (x: any, what?: string) => encodeURIComponent(need(x, what));
/** These fields name something. A list such as ["kube-system"] reads like its text inside a path but is not equal to it in a check. */
const NAMES = ['gvr', 'namespace', 'name', 'container', 'key', 'node', 'focus'];
function namesAreText(...parts: any[]) {
  for (const p of parts) for (const k of NAMES) if (p?.[k] != null && typeof p[k] !== 'string') throw new HttpError(400, 'bad_name', `${k}은(는) 문자열이어야 합니다. (${k} must be text)`);
}

async function gvr(q: any): Promise<ApiResource> {
  const [g, version, resource] = String(q.gvr ?? '').split('/');
  const group = g === 'core' ? '' : g;
  const d = await discover();
  const r = d.resources.find((x) => x.group === group && x.resource === resource && (!version || x.version === version)) ?? d.resources.find((x) => x.group === group && x.resource === resource);
  if (!r && d.failed.includes(group)) throw new HttpError(503, 'discovery_failed', `API 그룹 ${group}의 목록을 읽지 못했습니다 (discovery failed). 설치 여부는 미확인이니 잠시 뒤 다시 시도하세요.`);
  if (!r) throw new HttpError(404, 'not_served', `이 클러스터는 ${q.gvr}를 제공하지 않습니다 (API Discovery 결과에 없음).`);
  return r;
}

/** Annotations of a Secret whose values are names or settings by definition. Any other may hold a copy of the Secret: deploy tools keep the
 *  manifest they applied in an annotation of their own, so a list of the tools known today would miss the next one. */
const PLAIN_NOTES = new Set(['kubernetes.io/service-account.name', 'kubernetes.io/service-account.uid', 'meta.helm.sh/release-name', 'meta.helm.sh/release-namespace', 'helm.sh/resource-policy', 'argocd.argoproj.io/tracking-id',
  'cert-manager.io/certificate-name', 'cert-manager.io/issuer-name', 'cert-manager.io/issuer-kind', 'cert-manager.io/issuer-group', 'cert-manager.io/common-name', 'cert-manager.io/alt-names']);
export function maskSecret(o: any) {
  if (o?.kind !== 'Secret') return o;
  const c = { ...o, data: Object.fromEntries(Object.entries(o.data ?? {}).map(([k, v]) => [k, MASK(Buffer.from(String(v), 'base64').length)])) };
  if (o.stringData) c.stringData = Object.fromEntries(Object.keys(o.stringData).map((k) => [k, MASK(0)]));
  if (c.metadata?.annotations) c.metadata = { ...c.metadata, annotations: Object.fromEntries(Object.entries(c.metadata.annotations).map(([k, v]) => [k, PLAIN_NOTES.has(k) ? v : MASK(Buffer.byteLength(String(v)))])) };
  return c;
}
const maskList = (r: ApiResource, items: any[]) => (r.kind === 'Secret' ? items.map((i) => maskSecret({ ...i, kind: 'Secret' })) : items);

const identity = perCluster<string | null>();
async function whoami() {
  try {
    const r = await kreq({ method: 'POST', path: '/apis/authentication.k8s.io/v1/selfsubjectreviews', body: { apiVersion: 'authentication.k8s.io/v1', kind: 'SelfSubjectReview' } });
    identity.set(r.data.status?.userInfo?.username ?? null);
    return r.data.status?.userInfo ?? null;
  } catch { return null; }
}

type Outcome = { result: 'ok' | 'partial' | 'error'; message?: string };
/** Sends a change. The mode is asked again right before, because everything read until then took time in which read-only mode may have come back. */
type Send = (r: Req) => Promise<KubeResult>;
type MutateOpts = { action: string; target: string; dryRun?: boolean; confirmNeeded?: string | null; confirm?: string; /** `send` is the only way to write from here */ fn: (send: Send) => Promise<any>; /** how a call that did not throw really ended */ outcome?: (r: any) => Outcome };
function mayChange(o: Pick<MutateOpts, 'target' | 'dryRun' | 'confirmNeeded' | 'confirm'>) {
  if (o.dryRun) return;
  if (getMode() !== 'admin') throw new HttpError(403, 'read_only', '읽기 전용 모드입니다. 상단에서 관리 모드로 전환한 뒤 다시 시도하세요.');
  if (o.confirmNeeded && o.confirm !== o.confirmNeeded) throw new HttpError(428, 'confirm_required', `영향이 큰 작업입니다. 확인을 위해 "${o.confirmNeeded}"를 정확히 입력하세요.`, { target: o.target, context: configInfo().current });
}
async function mutate(o: MutateOpts) {
  mayChange(o);
  if (identity.get() === undefined) { await whoami(); mayChange(o); } // e.g. right after a cluster switch · read-only mode may have come back meanwhile
  const base = { action: o.action, target: o.target, dryRun: !!o.dryRun, identity: identity.get(), context: configInfo().current };
  const id = o.dryRun ? undefined : randomUUID().slice(0, 8);
  const secret = o.target.startsWith('Secret ');
  const lost = [id ? audit({ id, ...base, result: 'started' }) : null];
  const send: Send = (r) => { if (clusterIsLive()) mayChange(o); /* a job that runs while another cluster is chosen ends on its own one */ return kreq({ timeoutMs: WRITE.limitMs, ...r }).catch((e) => {
    if (e instanceof KubeError && e.status === 0 && e.sent && !o.dryRun) e.message += ' · 요청은 이미 전달돼 적용됐을 수 있습니다. 객체를 다시 읽어 확인하세요. (result unknown, it may have been applied)';
    throw e; }); };
  let r: any;
  try { r = await o.fn(send); }
  catch (e: any) { audit({ id, ...base, result: 'error', status: e.status ?? e.statusCode, message: failure(e, secret) }); throw e; }
  lost.push(audit({ id, ...base, ...(o.outcome?.(r) ?? { result: 'ok' }), warnings: warningsKept(r?.warnings, secret) }));
  const why = lost.find(Boolean);
  return why ? { ...r, warnings: [...(r?.warnings ?? []), `KAC: 작업은 실행됐지만 감사 기록을 쓰지 못했습니다 (audit log not written): ${why}`] } : r;
}

/** Closes every port-forward and records each, as if it had been stopped by hand. */
export function closeForwards(why: string) {
  const open = listForwards(); stopAllForwards();
  for (const f of open) audit({ action: 'pod.portforward.stop', target: f.id, result: 'ok', message: why, identity: identity.get(), context: configInfo().current });
  return open.length;
}

const impactConfirm = (r: ApiResource, ns: string | null | undefined, name: string, always = false) =>
  always || !r.namespaced || SYSTEM_NS.has(ns ?? '') || RBAC_KINDS.has(r.kind) ? name : null;

const SNAP_ALL = ['nodes', 'namespaces', 'pods', 'deployments', 'replicasets', 'statefulsets', 'daemonsets', 'jobs', 'cronjobs', 'services', 'endpointslices', 'ingresses', 'gateways', 'httproutes',
  'persistentvolumeclaims', 'persistentvolumes', 'storageclasses', 'configmaps', 'secrets', 'serviceaccounts', 'roles', 'clusterroles', 'rolebindings', 'clusterrolebindings', 'horizontalpodautoscalers', 'poddisruptionbudgets', 'networkpolicies'];

const cniCache = perCluster<{ name: string | null; policy: string }>();

/** Labels of these namespaces, or null when they cannot be read. */
const nsLabelsOf = async (names: string[]): Promise<Record<string, Record<string, string>> | null> => {
  try { return Object.fromEntries((await Promise.all([...new Set(names)].map((n) => kget(`/api/v1/namespaces/${encodeURIComponent(n)}`)))).map((n: any) => [n.metadata.name, n.metadata.labels ?? {}])); }
  catch (e: any) { if (e?.status !== 403) throw e; return null; }
};
/** Policies only ever apply to Pods of their own namespace, so the namespaces of the two Pods are enough. */
async function policiesOf(names: string[]) {
  const [lists, labels] = await Promise.all([Promise.all([...new Set(names)].map((n) => kget(`/apis/networking.k8s.io/v1/namespaces/${encodeURIComponent(n)}/networkpolicies`))), nsLabelsOf(names)]);
  const nps = lists.flatMap((l: any) => l.items);
  if (!canJudge(nps, labels)) throw new HttpError(403, 'forbidden', '네임스페이스 라벨을 읽지 못해 namespaceSelector가 있는 정책을 판정할 수 없습니다 (namespaces 조회 권한 필요 · cannot judge without them).');
  return { nps, nsLabels: labels ?? {} };
}

/** What stood in the cluster when a preview was made, as a mark that tells nothing about it (a Secret may be behind it). A change that was confirmed
 *  against one state is not carried out on another. Fields that the server and the controllers write (status, resourceVersion …) do not count. */
const MARK = randomBytes(32);
const markOf = (o: any) => createHmac('sha256', MARK).update(o ? JSON.stringify(stripForDiff(o)) : 'none').digest('hex').slice(0, 32);
const changedSince = (target: string, none = true) => new HttpError(409, 'changed_since', `미리 본 뒤에 ${target}이(가) 클러스터에서 바뀌었습니다. ${none ? '아무것도 보내지 않았습니다' : '이 문서는 보내지 않았습니다'}. 서버 검증을 다시 하고 달라진 내용을 확인하세요. (changed since the preview, ${none ? 'nothing sent' : 'this document was not sent'})`);
/** Changes that arrived. A browser or a proxy may deliver one request again when a connection breaks; what a person asked for once happens once. */
const arrived = new Set<string>();

/** Settings of the cluster itself (CoreDNS, kube-proxy). Other ConfigMaps are never read with their content. */
const systemConfig = (): Promise<any[] | null> => kget('/api/v1/namespaces/kube-system/configmaps').then((r) => r.items, () => null);

async function readDrain(name: string, opts: DrainOpts) {
  const [pods, pdbs, sets] = await Promise.all([kget('/api/v1/pods', { fieldSelector: `spec.nodeName=${name}` }), kget('/apis/policy/v1/poddisruptionbudgets'), kreq({ path: '/apis/apps/v1/daemonsets', accept: METADATA }).then((r) => new Set<string>(r.data.items.map((d: any) => `${d.metadata.namespace}/${d.metadata.name}`)), () => null)]);
  return planDrain(name, pods.items, pdbs.items, opts, sets);
}

/** Answers that stay open: they were allowed by a sign-in, and end when all sign-ins do. */
const open = new Set<FastifyReply['raw']>();
const endsWithSignIn = (reply: FastifyReply) => { open.add(reply.raw); reply.raw.on('close', () => open.delete(reply.raw)); };
export const closeAnswers = () => { for (const r of open) r.destroy(); };
const drainOutcome = ({ results }: any): Outcome => {
  const done = results.filter((x: any) => x.result === 'evicted').length, all = results.length;
  return done === all ? { result: 'ok' } : done ? { result: 'partial', message: `일부만 축출 요청됨 (${done}/${all}) · partly evicted` } : { result: 'error', message: `하나도 축출하지 못함 (0/${all}) — 노드는 cordon된 상태입니다 · nothing evicted` };
};
/** The container runtime repeats the command in its message, so only what KAC says itself is recorded. */
const execOutcome = (r: any): Outcome => (r.exitCode === null ? { result: 'error', message: ['Timeout', 'Closed'].includes(r.status) ? r.message : '명령을 시작하지 못했거나 종료 코드를 받지 못했습니다 (no exit code)' } : { result: 'ok', message: `exit code ${r.exitCode}` });
/** A paused Deployment accepts these changes, but nothing rolls out until it is resumed; kubectl refuses them too. */
const refusePaused = (dep: any, what: string) => { if (dep.spec?.paused) throw new HttpError(409, 'paused', `이 Deployment는 일시 중지(paused) 상태라 ${what} 요청을 보내도 아무것도 바뀌지 않습니다. 먼저 kubectl rollout resume deployment/${dep.metadata.name} -n ${dep.metadata.namespace}`); };

/** An answer that is written piece by piece, with the headers that every answer gets (main.ts). */
const directly = (reply: FastifyReply) => { reply.raw.setHeaders(new Map(Object.entries(reply.getHeaders()).map(([k, v]) => [k, String(v)]))); return reply.raw; };

export async function apiRoutes(app: FastifyInstance) {
  app.setErrorHandler((err: any, req, reply) => {
    if (reply.raw.headersSent) { reply.raw.destroy(); return; } // half of a log is out already: the browser has to see that it broke off, not a second answer
    if (err instanceof KubeError) return reply.code(err.status >= 400 ? err.status : 502).type('application/json; charset=utf-8').send({ error: err.kind, k8sStatus: err.status, reason: err.reason, message: err.message, details: err.details });
    const status = err.statusCode ?? 500;
    // a mistake of KAC itself: where it happened goes to the terminal, without the message, which may quote what was typed
    if (status >= 500 && !(err instanceof HttpError)) console.error(`KAC: 내부 오류 ${req.method} ${req.routeOptions.url} — ${err.name}\n${String(err.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).slice(0, 4).join('\n')}`);
    // the type is said again: a log that broke off had already called itself text
    reply.code(status).type('application/json; charset=utf-8').send({ error: err.code ?? 'error', message: err.message, ...err.extra });
  });
  app.addHook('preHandler', (req: any, _reply, done) => { try { namesAreText(req.query, req.body, req.body?.src, req.body?.dst); done(); } catch (e: any) { done(e); } });
  // The view says which cluster it shows (query for EventSource, which cannot send headers); the whole request then stays on it.
  app.addHook('preHandler', (req: any, _reply, done) => pinCluster(() => {
    const shown = req.headers['x-kac-cluster'] ?? req.query?.cluster;
    const picksCluster = ['/api/session', '/api/context'].includes(req.routeOptions.url);
    done(shown && !picksCluster && shown !== configInfo().id ? new HttpError(409, 'context_changed', '다른 클러스터로 바뀌었습니다. 다시 불러오세요. (cluster changed, reload)') : undefined);
  }));

  app.addHook('preHandler', async (req: any) => {
    const id = req.headers['x-kac-change']; if (req.method !== 'POST' || typeof id !== 'string') return;
    if (arrived.has(id)) throw new HttpError(409, 'already_sent', '이미 받은 요청이 한 번 더 도착해 다시 실행하지 않았습니다. 결과는 감사 기록과 객체에서 확인하세요. (delivered twice, done once)');
    arrived.add(id); if (arrived.size > 10_000) arrived.delete(arrived.values().next().value!);
  });

  // ── session / connection
  app.get('/session', async () => {
    const info = configInfo();
    let version = null, user = null, error = info.error;
    if (connected()) {
      try { version = await kget('/version'); user = await whoami(); } catch (e: any) { error = `${e.kind ?? 'error'}: ${e.message}`; }
    }
    return { connected: connected() && !!version, sample: process.env.KAC_SAMPLE === '1', mode: getMode(), config: info, version, user, error };
  });
  app.post('/context', async (req: any) => {
    const context = req.body?.context ?? undefined;
    if (context !== undefined && typeof context !== 'string') throw new HttpError(400, 'bad_context', 'context는 문자열이어야 합니다 (context must be text)');
    const r = loadConfig(context);
    if (r.ok) { setMode('read'); closeForwards('context.switch'); }
    audit({ action: 'context.switch', target: context || '(default)', result: r.ok ? 'ok' : 'error', message: r.error ?? undefined });
    return r;
  });
  app.post('/mode', async (req: any) => {
    const m = req.body?.mode === 'admin' ? 'admin' : 'read';
    setMode(m); const closed = m === 'read' ? closeForwards('mode.read') : 0; // forwards belong to admin mode
    audit({ action: 'mode.' + m, target: 'kac', result: 'ok', identity: identity.get(), context: configInfo().current });
    return { mode: m, closed };
  });

  app.get('/refs', async () => REFS);
  app.get('/audit', async () => readAudit());
  app.get('/discovery', async (req: any) => discover(req.query.force === '1'));

  // ── cluster overview & readiness checks (read-only)
  app.get('/overview', async () => {
    const d = await discover();
    const has = (g: string, res: string) => d.resources.some((r) => r.group === g && r.resource === res);
    const opt = async (p: string) => { try { return (await kget(p)).items; } catch { return null; } };
    const [version, readyz, nodes, daemonsets, deployments, configmaps, pods, services, leases, storageclasses, ingressclasses, gatewayclasses, servicecidrs, namespaces] = await Promise.all([
      kget('/version'), kreq({ path: '/readyz', query: { verbose: 1 }, accept: 'text/plain' }).then((r) => String(r.data)).catch((e) => e.status === 500 ? String(e.message) : null),
      opt('/api/v1/nodes'), opt('/apis/apps/v1/daemonsets'), opt('/apis/apps/v1/namespaces/kube-system/deployments'), opt('/api/v1/namespaces/kube-system/configmaps'),
      opt('/api/v1/namespaces/kube-system/pods'), opt('/api/v1/namespaces/kube-system/services'), opt('/apis/coordination.k8s.io/v1/namespaces/kube-system/leases'),
      opt('/apis/storage.k8s.io/v1/storageclasses'), opt('/apis/networking.k8s.io/v1/ingressclasses'),
      has('gateway.networking.k8s.io', 'gatewayclasses') ? opt(resourcePath((await findResource('gateway.networking.k8s.io', 'gatewayclasses'))!)) : Promise.resolve(null),
      has('networking.k8s.io', 'servicecidrs') ? opt('/apis/networking.k8s.io/v1/servicecidrs') : Promise.resolve(null), opt('/api/v1/namespaces'),
    ]);
    const mg = d.groups.find((g) => g.name === 'metrics.k8s.io');
    let metricsOk: boolean | null = null;
    if (mg) { try { await kget(`/apis/metrics.k8s.io/${mg.versions.includes('v1') ? 'v1' : mg.preferred}/nodes`); metricsOk = true; } catch (e: any) { metricsOk = e.kind === 'forbidden' ? null : false; } }
    const a = analyzeCluster({ version, nodes, daemonsets, deployments, configmaps, pods, services, leases, groups: d.groups, storageclasses, ingressclasses, gatewayclasses, servicecidrs, readyz, metricsOk });
    cniCache.set({ name: a.cni.name, policy: a.cni.policy });
    return { ...a, counts: { nodes: nodes?.length ?? null, namespaces: namespaces?.length ?? null, apiGroups: d.groups.length, resources: d.resources.length }, namespaces: (namespaces ?? []).map((n: any) => ({ name: n.metadata.name, labels: n.metadata.labels ?? {} })), unreadable: { nodes: nodes === null, daemonsets: daemonsets === null } };
  });

  // ── generic read
  app.get('/list', async (req: any) => {
    const r = await gvr(req.query);
    const list = await kget(resourcePath(r, r.namespaced ? req.query.namespace : null), { labelSelector: req.query.labelSelector, fieldSelector: req.query.fieldSelector, limit: req.query.limit });
    for (const o of list.items ?? []) delete o.metadata?.managedFields; // half of a Pod's size, and no list shows it
    return { resource: r, resourceVersion: list.metadata?.resourceVersion, items: maskList(r, list.items ?? []), continue: list.metadata?.continue ?? null };
  });
  app.get('/object', async (req: any) => {
    const r = await gvr(req.query);
    const got = await kget(resourcePath(r, req.query.namespace, need(req.query.name)));
    // what is masked depends on the kind, so an answer of another kind (a list, another object) is not shown under this name
    if (got?.kind && got.kind !== r.kind) throw new HttpError(502, 'wrong_kind', `${r.kind}을(를) 요청했는데 API 서버가 ${got.kind}을(를) 보냈습니다. (unexpected kind)`);
    const obj = maskSecret({ ...got, kind: r.kind });
    const unread: Record<string, string> = {};
    const events = eventsFor(await listEvents(r.namespaced ? req.query.namespace : null, unread), r.kind, obj);
    return { resource: r, object: obj, events, eventsUnread: unread.events, kubectl: kubectlFor('get', { kind: r.kind, name: req.query.name, namespace: req.query.namespace }) };
  });
  // Revealing a Secret value is an explicit, audited action; the value itself is never logged.
  app.post('/secret/reveal', async (req: any) => {
    const { namespace, name, key } = req.body ?? {};
    const s = await kget(`/api/v1/namespaces/${seg(namespace, 'namespace')}/secrets/${seg(name)}`); need(key, 'key');
    if (!Object.hasOwn(s.data ?? {}, key)) throw new HttpError(404, 'not_found', `키 ${key}가 없습니다.`);
    if (identity.get() === undefined) await whoami();
    const lost = audit({ action: 'secret.reveal', target: `${ref('Secret', namespace, name)} key=${JSON.stringify(key).slice(1, -1)}`, result: 'ok', identity: identity.get(), context: configInfo().current });
    if (lost) throw new HttpError(500, 'audit_failed', `감사 기록을 쓸 수 없어 값을 보여 주지 않았습니다 (audit log not writable): ${lost}`);
    return { value: Buffer.from(s.data[key], 'base64').toString('utf8') };
  });

  app.get('/events', async (req: any) => {
    const ev = await listEvents(req.query.namespace || null);
    return ev.sort((a, b) => String(b.last).localeCompare(String(a.last))).slice(0, 1000);
  });

  // "What actually happened": events of the object and everything it owns, in time order.
  app.get('/timeline', async (req: any) => {
    const r = await gvr(req.query);
    const snap = await snapshot(['pods', 'replicasets', 'deployments', 'statefulsets', 'daemonsets', 'jobs', 'cronjobs'], req.query.namespace);
    const g = buildGraph(snap.s);
    const root = nid(r.kind, r.namespaced ? req.query.namespace : undefined, req.query.name);
    const ids = new Set([root]); let grew = true;
    while (grew) { grew = false; for (const e of g.edges) if ((e.rel === 'controls' || e.rel === 'owns') && ids.has(e.from) && !ids.has(e.to)) { ids.add(e.to); grew = true; } }
    const objs = g.nodes.filter((n) => ids.has(n.id));
    const evs = objs.flatMap((o) => eventsFor(snap.events, o.kind, { metadata: { name: o.name, namespace: o.namespace } }));
    return { objects: objs, events: evs.sort((a, b) => String(a.last).localeCompare(String(b.last))), unavailable: snap.unavailable };
  });

  // Names only, for the "go to" window. The API server sends metadata alone, so thousands of Pods stay small.
  app.get('/names', async (req: any) => {
    const kinds = ['nodes', 'deployments.apps', 'statefulsets.apps', 'daemonsets.apps', 'pods', 'services', 'configmaps', 'persistentvolumeclaims', 'cronjobs.batch', 'jobs.batch', 'ingresses.networking.k8s.io'];
    const unavailable: Record<string, string> = {}, partly: string[] = [], { failed } = await discover();
    const lists = await Promise.all(kinds.map(async (k) => {
      const [res, ...g] = k.split('.'); const r = await findResource(g.join('.'), res); if (!r) { if (failed.includes(g.join('.'))) unavailable[res] = 'error'; return []; }
      const read = (ns: string | null) => kreq({ path: resourcePath(r, r.namespaced ? ns : null), accept: METADATA });
      const got = await read(null).catch(async (e) => { if (e?.status !== 403 || !r.namespaced || !req.query.namespace) throw e; const own = await read(String(req.query.namespace)); partly.push(res); return own; }).catch((e) => { unavailable[res] = e instanceof KubeError ? e.kind : 'error'; return null; });
      return ((got?.data?.items ?? []) as any[]).map((o) => [`${r.group || 'core'}/${r.version}/${r.resource}`, o.metadata.namespace ?? '', o.metadata.name]);
    }));
    return { names: lists.flat(), unavailable, /** read in the chosen namespace only: this account may not see the others */ partly };
  });

  // ── relations / network / diagnosis
  app.get('/graph', async (req: any) => {
    const snap = await snapshot(SNAP_ALL, req.query.namespace || null);
    const g = buildGraph(snap.s, req.query.namespace);
    const out = req.query.focus ? neighborhood(g, req.query.focus, Math.min(+req.query.depth || 2, 5)) : g;
    return { ...out, unavailable: snap.unavailable, truncated: false };
  });
  app.get('/network', async (req: any) => {
    const snap = await snapshot(['nodes', 'pods', 'services', 'endpointslices', 'networkpolicies', 'namespaces'], req.query.namespace || null);
    const domain = detectClusterDomain(await systemConfig() ?? []);
    let serviceCIDRs: string[] | null = null;
    try { serviceCIDRs = (await kget('/apis/networking.k8s.io/v1/servicecidrs')).items.flatMap((c: any) => c.spec?.cidrs ?? []); } catch {}
    const net = buildNetwork(snap.s, { clusterDomain: domain.domain, serviceCIDRs });
    return { ...net, domainEvidence: domain.evidence, cni: cniCache.get() ?? null, paths: Object.fromEntries(net.services.map((s) => [`${s.namespace}/${s.name}`, accessPath(s)])), unavailable: snap.unavailable };
  });
  // Pod → Service request path from real objects (DNS, DNAT, CNI, NetworkPolicy). Explanation, not a capture.
  app.get('/trace', async (req: any) => {
    const [sns, sname] = String(req.query.src ?? '').split('/'); const [tns, tname] = String(req.query.svc ?? '').split('/');
    if (!sname || !tname) return { error: 'src=<ns>/<pod>, svc=<ns>/<service> 필요' };
    const keys = ['pods', 'services', 'endpointslices', 'networkpolicies']; const wide = [...keys, 'namespaces', 'nodes', 'daemonsets'];
    let snap = await snapshot(wide, null).catch((e) => { if (sns !== tns || e?.status !== 403) throw e; return null; });
    // an account limited to one namespace can still follow traffic inside it; kube-proxy and the domain (kube-system) stay unknown
    if (!snap || (sns === tns && keys.some((k) => snap!.unavailable[k] === 'forbidden'))) { const own = await snapshot(keys, sns), rest = Object.keys(snap?.s ?? {}).filter((k) => !keys.includes(k)); snap = { ...own, s: { ...own.s, ...Object.fromEntries(rest.map((k) => [k, snap!.s[k]])) }, unavailable: { ...Object.fromEntries(Object.entries(snap?.unavailable ?? {}).filter(([k]) => !keys.includes(k))), ...own.unavailable } }; }
    const nsLabels = snap.s.namespaces ? Object.fromEntries(snap.s.namespaces.map((n: any) => [n.metadata.name, n.metadata.labels ?? {}])) : await nsLabelsOf([sns, tns, ...(snap.s.pods?.some((p: any) => p.metadata.namespace === 'kube-system') ? ['kube-system'] : [])]); // CoreDNS lives there
    const system = await systemConfig() ?? [], kp = detectKubeProxy(snap.s.daemonsets ?? null, system);
    const ctx = { domain: detectClusterDomain(system).domain, proxyMode: kp.mode, proxyPresent: kp.present, cni: cniCache.get()?.name ?? null, nsLabels };
    return { ...tracePath(snap.s, { namespace: sns, name: sname }, { namespace: tns, name: tname }, ctx, { port: req.query.port ? +req.query.port : undefined, endpoint: req.query.endpoint || undefined }), unavailable: snap.unavailable };
  });
  app.post('/netpol/simulate', async (req: any) => {
    const { src, dst, port, protocol } = req.body ?? {};
    const [a, b, { nps, nsLabels }] = await Promise.all([kget(`/api/v1/namespaces/${seg(src.namespace)}/pods/${seg(src.name)}`), kget(`/api/v1/namespaces/${seg(dst.namespace)}/pods/${seg(dst.name)}`), policiesOf([src.namespace, dst.namespace])]);
    return { verdict: evaluateTraffic(nps, nsLabels, a, b, port ? +port : undefined, protocol || 'TCP'), enforcement: cniCache.get() ?? null };
  });
  // derived connectivity between the pods of one namespace (port-agnostic: "any port allowed?")
  app.get('/netpol/matrix', async (req: any) => {
    const ns = String(req.query.namespace || 'default');
    const [pods, { nps, nsLabels }] = await Promise.all([kget(`/api/v1/namespaces/${encodeURIComponent(ns)}/pods`), policiesOf([ns])]);
    const list = pods.items.filter((p: any) => p.status?.podIP && !p.spec?.hostNetwork).slice(0, 30); // shortcut: 30×30 cap keeps the table readable; add paging if asked
    const known: Known = { of: new Map(), peers: new Map() };
    return { namespace: ns, pods: list.map((p: any) => p.metadata.name), truncated: pods.items.length > list.length, policies: nps.map((x: any) => x.metadata.name),
      cells: list.map((a: any) => list.map((b: any) => (a === b ? null : evaluateTraffic(nps, nsLabels, a, b, undefined, 'TCP', known).allowed))), enforcement: cniCache.get() ?? null };
  });
  app.get('/rbac/graph', async (req: any) => {
    const ns = req.query.namespace ? String(req.query.namespace) : null;
    const get = (path: string) => kget(path).then((r: any) => r.items, (e: any) => { unavailable.push(path.split('/').at(-1)!); if (e?.status !== 403) throw e; return null; });
    const unavailable: string[] = [];
    const base = '/apis/rbac.authorization.k8s.io/v1';
    const [roles, clusterroles, rolebindings, clusterrolebindings] = await Promise.all([get(ns ? `${base}/namespaces/${encodeURIComponent(ns)}/roles` : `${base}/roles`), get(`${base}/clusterroles`), get(ns ? `${base}/namespaces/${encodeURIComponent(ns)}/rolebindings` : `${base}/rolebindings`), get(`${base}/clusterrolebindings`)]);
    return { ...rbacGraph({ roles, clusterroles, rolebindings, clusterrolebindings }, ns), unavailable };
  });
  app.get('/diagnose', async (req: any) => {
    const snap = await snapshot(['nodes', 'pods', 'deployments', 'statefulsets', 'daemonsets', 'jobs', 'services', 'endpointslices', 'persistentvolumeclaims', 'storageclasses', 'configmaps', 'secrets', 'networkpolicies'], req.query.namespace || null);
    return { findings: diagnose({ s: snap.s, events: snap.events, eventsUnread: !!snap.unavailable.events, cni: cniCache.get(), now: Date.now() }), unavailable: snap.unavailable, eventCount: snap.events.length, retainedEvents: snap.events.filter((e: any) => e.retained).length };
  });

  // ── permissions
  app.get('/permissions', async (req: any) => {
    const r = await kreq({ method: 'POST', path: '/apis/authorization.k8s.io/v1/selfsubjectrulesreviews', body: { apiVersion: 'authorization.k8s.io/v1', kind: 'SelfSubjectRulesReview', spec: { namespace: req.query.namespace || 'default' } } });
    return r.data.status;
  });
  app.post('/access-review', async (req: any) => {
    const { user, groups, verb, group, resource, namespace, name, subresource } = req.body ?? {};
    const attrs = { verb, group: group ?? '', resource, namespace: namespace || undefined, name: name || undefined, subresource: subresource || undefined };
    const r = user
      ? await kreq({ method: 'POST', path: '/apis/authorization.k8s.io/v1/subjectaccessreviews', body: { apiVersion: 'authorization.k8s.io/v1', kind: 'SubjectAccessReview', spec: { user, groups: groups ?? [], resourceAttributes: attrs } } })
      : await kreq({ method: 'POST', path: '/apis/authorization.k8s.io/v1/selfsubjectaccessreviews', body: { apiVersion: 'authorization.k8s.io/v1', kind: 'SelfSubjectAccessReview', spec: { resourceAttributes: attrs } } });
    return r.data.status;
  });

  // ── writes
  app.post('/apply', async (req: any) => {
    const { yaml, dryRun, force } = req.body ?? {}; const seen: Record<string, unknown> = !dryRun && req.body?.seen && typeof req.body.seen === 'object' ? req.body.seen : {};
    const docs = YAML.parseAllDocuments(String(yaml ?? ''));
    const errs = docs.flatMap((d) => d.errors.map((e) => e.message));
    if (errs.length) throw new HttpError(422, 'yaml_invalid', `YAML 오류: ${errs.join('; ')}`);
    // kubectl reads 0400 (file modes) as octal, YAML 1.2 as four hundred
    for (const d of docs) YAML.visit(d, { Scalar: (_k, n) => { if (typeof n.value === 'number' && n.type === 'PLAIN' && /^0[0-7]+$/.test(n.source ?? '')) n.value = parseInt(n.source!, 8); } });
    const objs = docs.map((d) => d.toJS()).filter(Boolean);
    if (!objs.length) throw new HttpError(422, 'yaml_empty', '적용할 문서가 없습니다.');
    const d = await discover();
    // check every document first: nothing is written when one of them cannot be sent, and all names are asked for at once
    const plan = objs.map((o) => {
      if (!o.apiVersion || !o.kind || !o.metadata?.name) throw new HttpError(422, 'invalid', 'apiVersion, kind, metadata.name이 필요합니다.');
      if (typeof o.metadata.name !== 'string' || (o.metadata.namespace != null && typeof o.metadata.namespace !== 'string')) throw new HttpError(422, 'invalid', 'metadata.name과 metadata.namespace는 문자열이어야 합니다. 숫자로 된 이름은 따옴표로 감싸세요. (must be text)');
      const [g, v] = o.apiVersion.includes('/') ? o.apiVersion.split('/') : ['', o.apiVersion];
      const r = d.resources.find((x) => x.group === g && x.kind === o.kind && x.version === v) ?? d.resources.find((x) => x.group === g && x.kind === o.kind);
      if (!r && d.failed.includes(g)) throw new HttpError(503, 'discovery_failed', `API 그룹 ${g}의 목록을 읽지 못했습니다 (discovery failed). 잠시 뒤 다시 시도하세요.`);
      if (!r) throw new HttpError(404, 'not_served', `${o.apiVersion} ${o.kind}를 이 클러스터가 제공하지 않습니다.`);
      if (o.kind === 'Secret' && JSON.stringify([o.data, o.stringData, o.metadata.annotations]).includes('<masked')) throw new HttpError(422, 'masked_secret', '마스킹된 Secret 값(<masked…>)이 포함되어 있습니다. 실제 값을 입력하거나 그 줄을 지우세요 (data, stringData, annotations). KAC로 적용했던 줄을 지우면 그 값은 클러스터에서도 지워지니 먼저 dry-run의 diff를 보세요. (a removed line that KAC applied is removed from the cluster too)');
      const ns = r.namespaced ? (o.metadata.namespace ?? req.body.namespace ?? 'default') : null;
      if (ns) o.metadata.namespace = ns;
      return { o, r, ns, path: resourcePath(r, ns, o.metadata.name), target: ref(o.kind, ns, o.metadata.name), name: impactConfirm(r, ns, o.metadata.name, o.spec?.replicas === 0) };
    });
    const risky = plan.filter((p) => p.name);
    mayChange({ dryRun, target: (risky.length ? risky : plan).map((p) => p.target).join(', '), confirmNeeded: [...new Set(risky.map((p) => p.name))].join(', ') || null, confirm: req.body.confirm });
    const now = async (path: string) => { try { return await kget(path); } catch (e: any) { if (e.status !== 404) throw e; return null; } };
    // all of them before the first write: half of a preview that no longer holds is not carried out either
    await Promise.all(plan.map(async (p) => { if (Object.hasOwn(seen, p.target) && markOf(await now(p.path)) !== seen[p.target]) throw changedSince(p.target); }));
    const results: any[] = []; let stopped = false;
    for (const { o, r, ns, path, target } of plan) {
      if (stopped) { results.push({ target, status: 'skipped' }); continue; }
      try {
        const res: any = await mutate({ action: dryRun ? 'apply.dry-run' : 'apply', target, dryRun, fn: async (send) => {
          const patch = (x: any) => send({ method: 'PATCH', path, body: JSON.stringify(x), contentType: 'application/apply-patch+yaml', query: { fieldManager: FIELD_MANAGER, force: force ? 'true' : undefined, dryRun: dryRun ? 'All' : undefined } });
          let current: any, out: KubeResult;
          for (let tries = 1; ; tries++) {
            current = await now(path); const held = Object.hasOwn(seen, target); if (held && markOf(current) !== seen[target]) throw changedSince(target, !results.some((x) => x.status === 'saved'));
            // with the version that was compared, the API server itself refuses when something changes in between. A controller that only wrote a status is not a reason to stop: look again
            try { out = await patch(held && current ? { ...o, metadata: { ...o.metadata, resourceVersion: current.metadata.resourceVersion } } : o); break; }
            catch (e: any) { if (!(held && current && tries < 5 && e.status === 409 && /object has been modified/.test(e.message))) throw e; }
          }
          if (!dryRun && Object.hasOwn(seen, target)) seen[target] = markOf(out.data); // the same object may come again in this file: this change is not somebody else's
          const before = current ? YAML.stringify(stripForDiff(maskSecret({ ...current, kind: r.kind }))) : '';
          const after = YAML.stringify(stripForDiff(maskSecret({ ...out.data, kind: r.kind })));
          return { target, status: dryRun ? 'checked' : 'saved', ...(dryRun ? { seen: markOf(current) } : {}), created: !current, diff: lineDiff(before, after), warnings: out.warnings, object: maskSecret({ ...out.data, kind: r.kind }) };
        } });
        results.push({ ...res, kubectl: kubectlFor(dryRun ? 'dry-run' : 'apply', { kind: r.kind, name: o.metadata.name, namespace: ns }) });
      } catch (e: any) {
        if (plan.length === 1) throw e;
        results.push({ target, status: 'failed', error: { code: e.kind ?? e.code ?? 'error', k8sStatus: e.status, message: e.message } }); stopped = !dryRun; // later documents may need this one
      }
    }
    const n = (s: string) => results.filter((x) => x.status === s).length;
    if (n('failed')) return { dryRun: !!dryRun, results, outcome: { result: n('saved') || n('checked') ? 'partial' : 'error', message: dryRun ? `통과 ${n('checked')} · 실패 ${n('failed')} (passed · failed)` : `저장됨 ${n('saved')} · 실패 ${n('failed')} · 시도 안 함 ${n('skipped')} (saved · failed · not tried)` } };
    return { dryRun: !!dryRun, results };
  });

  app.post('/delete', async (req: any) => {
    const r = await gvr(req.body); const { namespace, name, dryRun, confirm } = req.body;
    if (!name || (r.namespaced && !namespace)) throw new HttpError(422, 'invalid', '지울 객체의 이름(네임스페이스에 속하면 네임스페이스도)이 필요합니다. (name required)');
    const uid = req.body.uid ? { kind: 'DeleteOptions', apiVersion: 'v1', preconditions: { uid: String(req.body.uid) } } : undefined; // the object on the screen, not another one that took its name
    const target = ref(r.kind, r.namespaced && namespace, name);
    const out = await mutate({ action: 'delete', target, dryRun, confirmNeeded: name, confirm, fn: (send) => send({ method: 'DELETE', path: resourcePath(r, namespace, name), query: { dryRun: dryRun ? 'All' : undefined, propagationPolicy: 'Background' }, body: uid }).catch((e) => { if (uid && e.status === 409 && /UID in precondition/.test(e.message)) throw new HttpError(409, 'changed_since', `화면에서 본 ${target}은(는) 이미 없고, 같은 이름으로 새로 만들어진 것이 있습니다. 지우지 않았습니다. 새로고침해서 확인하세요. (another object has this name now, nothing deleted)`); throw e; }) });
    return { accepted: out.data?.kind !== 'Status', /* the object itself = it still has to end */ warnings: out.warnings, kubectl: kubectlFor('delete', { kind: r.kind, name, namespace }) };
  });

  app.post('/action/scale', async (req: any) => {
    const r = await gvr(req.body); const { namespace, name, replicas, dryRun, confirm } = req.body;
    need(name); if (!Number.isInteger(replicas) || replicas < 0) throw new HttpError(422, 'invalid', 'replicas는 0 이상의 정수여야 합니다.');
    const out = await mutate({ action: 'scale', target: `${ref(r.kind, r.namespaced && namespace, name)} → ${replicas}`, dryRun, confirmNeeded: replicas === 0 ? name : impactConfirm(r, namespace, name), confirm,
      fn: (send) => send({ method: 'PATCH', path: resourcePath(r, namespace, name) + '/scale', body: { spec: { replicas } }, contentType: 'application/merge-patch+json', query: { fieldManager: FIELD_MANAGER, dryRun: dryRun ? 'All' : undefined } }) });
    return { accepted: true, warnings: out.warnings, kubectl: kubectlFor('scale', { kind: r.kind, name, namespace, replicas }) };
  });
  app.post('/action/restart', async (req: any) => {
    const r = await gvr(req.body); const { namespace, name, dryRun, confirm } = req.body;
    need(name); if (!['Deployment', 'StatefulSet', 'DaemonSet'].includes(r.kind)) throw new HttpError(422, 'unsupported', `${r.kind}는 rollout restart를 지원하지 않습니다.`);
    const out = await mutate({ action: 'restart', target: ref(r.kind, r.namespaced && namespace, name), dryRun, confirmNeeded: impactConfirm(r, namespace, name), confirm,
      fn: async (send) => { if (r.kind === 'Deployment') refusePaused(await kget(resourcePath(r, namespace, name)), '재시작'); return send({ method: 'PATCH', path: resourcePath(r, namespace, name), body: restartPatch(), contentType: 'application/strategic-merge-patch+json', query: { fieldManager: FIELD_MANAGER, dryRun: dryRun ? 'All' : undefined } }); } });
    return { accepted: true, warnings: out.warnings, kubectl: kubectlFor('restart', { kind: r.kind, name, namespace }) };
  });
  app.get('/history', async (req: any) => {
    const { namespace, name } = req.query;
    const [dep, rss] = await Promise.all([kget(`/apis/apps/v1/namespaces/${seg(namespace)}/deployments/${seg(name)}`), kget(`/apis/apps/v1/namespaces/${seg(namespace)}/replicasets`)]);
    return { revisionHistoryLimit: dep.spec?.revisionHistoryLimit ?? 10, current: +(dep.metadata.annotations?.['deployment.kubernetes.io/revision'] ?? 0), history: deploymentHistory(dep, rss.items).map(({ rs, ...h }) => h) };
  });
  app.post('/action/rollback', async (req: any) => {
    const { namespace, name, revision, dryRun, confirm } = req.body; need(namespace, 'namespace'); need(name);
    if (revision && !(Number.isInteger(revision) && revision > 0)) throw new HttpError(422, 'invalid', 'revision은 1 이상의 정수여야 합니다. (revision must be a positive integer)');
    const out = await mutate({ action: 'rollback', target: `${ref('Deployment', namespace, name)}${revision ? ` → rev ${revision}` : ''}`, dryRun, outcome: (r) => ({ result: 'ok', message: `rev ${r.revision}` }), confirmNeeded: SYSTEM_NS.has(namespace) ? name : null, confirm, fn: async (send) => {
      const [dep, rss] = await Promise.all([kget(`/apis/apps/v1/namespaces/${seg(namespace)}/deployments/${seg(name)}`), kget(`/apis/apps/v1/namespaces/${seg(namespace)}/replicasets`)]);
      refusePaused(dep, '되돌리기');
      const p = rollbackPatch(dep, rss.items, revision || undefined);
      const res = await send({ method: 'PATCH', path: `/apis/apps/v1/namespaces/${seg(namespace)}/deployments/${seg(name)}`, body: p.patch, contentType: 'application/json-patch+json', query: { fieldManager: FIELD_MANAGER, dryRun: dryRun ? 'All' : undefined } });
      return { ...res, revision: p.revision };
    } });
    return { accepted: true, revision: out.revision, warnings: out.warnings, kubectl: kubectlFor('rollback', { kind: 'Deployment', name, namespace, revision }) };
  });

  app.post('/action/cordon', async (req: any) => {
    const { name, on, dryRun } = req.body; need(name);
    const out = await mutate({ action: on ? 'cordon' : 'uncordon', target: ref('Node', null, name), dryRun,
      fn: (send) => send({ method: 'PATCH', path: `/api/v1/nodes/${seg(name)}`, body: { spec: { unschedulable: on ? true : null } }, contentType: 'application/merge-patch+json', query: { fieldManager: FIELD_MANAGER, dryRun: dryRun ? 'All' : undefined } }) });
    return { warnings: out.warnings, kubectl: kubectlFor(on ? 'cordon' : 'uncordon', { kind: 'Node', name }) };
  });
  app.post('/drain/plan', async (req: any) => {
    const { name, opts } = req.body; need(name);
    return { ...await readDrain(name, opts), kubectl: kubectlFor('drain', { kind: 'Node', name, opts }) };
  });
  app.post('/drain', async (req: any) => {
    const { name, opts, confirm } = req.body; need(name);
    const made = await mutate({ action: 'drain', target: ref('Node', null, name), confirmNeeded: name, confirm, outcome: drainOutcome, fn: async (send) => {
      const read = () => readDrain(name, opts);
      const refuse = (n: number, more = '') => { throw new HttpError(409, 'drain_blocked', `진행할 수 없는 Pod ${n}개가 있습니다. 미리보기에서 옵션을 확인하세요.${more}`); };
      const before = await read(); if (before.blocked) refuse(before.blocked);
      await send({ method: 'PATCH', path: `/api/v1/nodes/${seg(name)}`, body: { spec: { unschedulable: true } }, contentType: 'application/merge-patch+json', query: { fieldManager: FIELD_MANAGER } });
      const cordoned = ' 노드는 이미 cordon되었습니다. (node already cordoned)';
      const plan = await read().catch((e) => { e.message += cordoned; e.note = cordoned; throw e; }); if (plan.blocked) refuse(plan.blocked, cordoned); // a Pod may have been placed until the cordon
      const results: any[] = [];
      for (const it of plan.items.filter((i) => i.action === 'evict')) {
        try { await send({ method: 'POST', path: `/api/v1/namespaces/${seg(it.namespace)}/pods/${seg(it.name)}/eviction`, body: evictionBody(it.namespace, it.name) }); results.push({ ...it, result: 'evicted' }); }
        catch (e: any) { results.push(e.status === 404 ? { ...it, result: 'evicted', message: '이미 없는 Pod (already gone)' } : { ...it, result: e.status === 429 ? 'pdb_blocked' : 'error', message: e.message }); }
      }
      return { cordoned: true, results, warnings: [], accepted: true };
    } });
    const outcome = drainOutcome(made); return outcome.result === 'ok' ? made : { ...made, outcome };
  });
  app.get('/daemonset-placement', async (req: any) => {
    const { namespace, name } = req.query;
    const [ds, nodes, pods] = await Promise.all([kget(`/apis/apps/v1/namespaces/${seg(namespace)}/daemonsets/${seg(name)}`), kget('/api/v1/nodes'), kget(`/api/v1/namespaces/${seg(namespace)}/pods`)]);
    return daemonSetPlacement(ds, nodes.items, pods.items);
  });

  // ── logs (streamed). https://kubernetes.io/docs/reference/kubernetes-api/workload-resources/pod-v1/#get-read-log-of-the-specified-pod
  // ── exec / connectivity / port-forward (admin mode, audited; output is never written to the audit log)
  const runnablePod = async (ns: string, name: string, container?: string) => {
    if (!ns || !name) throw new HttpError(400, 'bad_request', 'namespace와 name이 필요합니다');
    const pod = await kget(`/api/v1/namespaces/${encodeURIComponent(ns)}/pods/${encodeURIComponent(name)}`);
    if (pod.status?.phase !== 'Running') throw new HttpError(409, 'not_running', `Pod가 Running이 아닙니다 (현재 ${pod.status?.phase}). 실행 중인 컨테이너에서만 명령을 실행할 수 있습니다.`);
    const names = (pod.spec?.containers ?? []).map((c: any) => c.name);
    const c = container || names[0];
    if (!names.includes(c)) throw new HttpError(400, 'bad_container', `컨테이너 ${c}가 없습니다 (있는 것: ${names.join(', ')})`);
    return c;
  };
  app.post('/exec', async (req: any) => {
    const { namespace, name, container, command, confirm } = req.body ?? {};
    if (!Array.isArray(command) || !command.length || command.some((x: any) => typeof x !== 'string') || command.join(' ').length > 2000) throw new HttpError(400, 'bad_command', 'command는 문자열 배열이어야 합니다 (최대 2000자)');
    const c = await runnablePod(namespace, name, container);
    return mutate({ action: 'pod.exec', target: `${ref('Pod', namespace, name)} [${c}] $ ${commandShape(command)}`, confirmNeeded: namespace === 'kube-system' ? name : null, confirm,
      outcome: execOutcome, fn: async () => ({ container: c, ...(await execOnce(namespace, name, c, command)) }) });
  });
  app.post('/netcheck', async (req: any) => {
    const { src, host, port } = req.body ?? {};
    const c = await runnablePod(src?.namespace, src?.name, src?.container);
    let script: string[]; try { script = probeScript(String(host ?? ''), Number(port)); } catch (e: any) { throw new HttpError(400, 'bad_target', e.message); }
    return mutate({ action: 'pod.netcheck', target: `${ref('Pod', src.namespace, src.name)} → ${host}:${Number(port)}`, confirmNeeded: src.namespace === 'kube-system' ? src.name : null, confirm: req.body?.confirm,
      outcome: (r) => (r.result === 'exec-failed' ? { result: 'error', message: '검사 명령을 실행하지 못함 (probe did not run)' } : { result: 'ok', message: r.result }),
      fn: async () => { const r = await execOnce(src.namespace, src.name, c, script, 12000); return { container: c, host, port: Number(port), ms: r.ms, ...parseProbe(r) }; } });
  });
  app.get('/portforwards', async () => ({ forwards: listForwards() }));
  app.post('/portforward', async (req: any) => {
    const { namespace, name, port } = req.body ?? {};
    const p = Number(port); if (!Number.isInteger(p) || p < 1 || p > 65535) throw new HttpError(400, 'bad_port', '포트는 1–65535 정수여야 합니다');
    await runnablePod(namespace, name);
    return mutate({ action: 'pod.portforward', target: `${ref('Pod', namespace, name)}:${p} → loopback`, confirmNeeded: namespace === 'kube-system' ? name : null, confirm: req.body?.confirm, fn: () => startForward(namespace, name, p) });
  });
  app.post('/portforward/stop', async (req: any) => {
    const id = String(req.body?.id ?? ''), ok = stopForward(id);
    if (ok) audit({ action: 'pod.portforward.stop', target: id, result: 'ok', identity: identity.get(), context: configInfo().current });
    return { ok };
  });
  app.get('/logs', async (req: any, reply: FastifyReply) => {
    const { namespace, name, container, previous, follow, tailLines } = req.query;
    const left = new AbortController(); reply.raw.on('close', () => left.abort()); // the tab may close before the API server answers
    endsWithSignIn(reply); // before asking: an answer that comes after all sign-ins ended must not open
    const up = await kstream({ signal: left.signal, path: `/api/v1/namespaces/${seg(namespace, 'namespace')}/pods/${seg(name)}/log`, query: { container, previous: previous === '1' ? 'true' : undefined, follow: follow === '1' ? 'true' : undefined, tailLines: tailLines || 500, timestamps: 'true' }, accept: '*/*' });
    directly(reply).writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    pipeline(up, reply.raw, () => {}); // also ends the answer when the API connection dies
    return reply;
  });
  // Node log query (kubelet /logs, Stable in v1.36; needs enableSystemLogHandler + enableSystemLogQuery).
  app.get('/node-logs', async (req: any) => {
    const { node, query, tailLines, pattern } = req.query;
    try {
      const r = await kreq({ path: `/api/v1/nodes/${seg(node, 'node')}/proxy/logs/`, query: { query: query || 'kubelet', tailLines: tailLines || 300, pattern }, accept: '*/*', timeoutMs: 20000 });
      return { ok: true, text: String(r.data), kubectl: kubectlFor('node-logs', { kind: 'Node', name: node, opts: { query } }) };
    } catch (e: any) {
      return { ok: false, error: e.kind ?? 'error', status: e.status, message: e.message, kubectl: kubectlFor('node-logs', { kind: 'Node', name: node, opts: { query } }),
        hint: e.status === 403 ? '노드 proxy(nodes/proxy) 권한이 없습니다.' : 'kubelet 설정에서 enableSystemLogHandler: true 와 enableSystemLogQuery: true (v1.36 미만은 NodeLogQuery 기능 게이트도)가 필요합니다.' };
    }
  });

  // ── metrics (metrics.k8s.io v1 → v1beta1)
  app.get('/metrics', async (req: any) => {
    const d = await discover(); const g = d.groups.find((x) => x.name === 'metrics.k8s.io');
    if (!g) return { available: false, reason: 'metrics.k8s.io API 미설치 (metrics-server 등 구현체 필요)' };
    const v = g.versions.includes('v1') ? 'v1' : g.preferred;
    try {
      const [nodes, pods] = await Promise.all([kget(`/apis/metrics.k8s.io/${v}/nodes`), kget(req.query.namespace ? `/apis/metrics.k8s.io/${v}/namespaces/${seg(req.query.namespace)}/pods` : `/apis/metrics.k8s.io/${v}/pods`)]);
      return { available: true, version: v, nodes: nodes.items, pods: pods.items };
    } catch (e: any) { if (e.status === 403) throw e; return { available: false, version: v, reason: `metrics.k8s.io/${v} 응답 실패: ${e.message}` }; }
  });

  app.get('/watch', async (req: any, reply: FastifyReply) => {
    endsWithSignIn(reply);
    const r = await gvr(req.query);
    relayWatch(resourcePath(r, r.namespaced ? req.query.namespace || null : null), req.query.resourceVersion, directly(reply));
    return reply;
  });
}
