// Who reaches whom in the practice cluster: names (CoreDNS), Service addresses (kube-proxy), Pod addresses, NetworkPolicy, Ingress and Gateway.
// Policies are judged by the same code that KAC uses for a real cluster (netpol.ts).
import { evaluateTraffic } from '../netpol.ts';
import { authorize, saIdentity } from '../rbac.ts';
import { kindsOf } from './schema.ts';
import { get, list, up, type World } from './world.ts';
import { appOf, listening, respond } from './apps.ts';

export type From = { pod: any } | { node: string } | { outside: true };
export type Answer = { ok: boolean; code: number; body: string; err?: 'dns' | 'refused' | 'timeout' | 'reset'; text: string; ip?: string; pod?: any };
export const nodeIp = (w: World, name: string) => (get(w, 'nodes', null, name)?.status?.addresses ?? []).find((a: any) => a.type === 'InternalIP')?.address as string | undefined;
const ready = (p: any) => (p.status?.conditions ?? []).some((c: any) => c.type === 'Ready' && c.status === 'True');
const nsLabels = (w: World) => Object.fromEntries(list(w, 'namespaces').map((n) => [n.metadata.name, n.metadata.labels ?? {}]));
export const slicesOf = (w: World, svc: any) => list(w, 'endpointslices', svc.metadata.namespace).filter((e) => e.metadata.labels?.['kubernetes.io/service-name'] === svc.metadata.name);

/** The zone that CoreDNS answers for, or null when its Corefile has no kubernetes plugin. */
export function dnsZone(w: World): string | null { const m = /^\s*kubernetes\s+(\S+)/m.exec(get(w, 'configmaps', 'kube-system', 'coredns')?.data?.Corefile ?? ''); return m?.[1] ?? null; }
function dnsServer(w: World, from: From): 'ok' | 'timeout' {
  const svc = get(w, 'services', 'kube-system', 'kube-dns'); if (!svc) return 'timeout';
  for (const e of slicesOf(w, svc).flatMap((s) => s.endpoints ?? [])) { if (e.conditions?.ready === false) continue; const p = get(w, 'pods', 'kube-system', e.targetRef?.name); if (p && ready(p) && (!('pod' in from) || evaluateTraffic(list(w, 'networkpolicies'), nsLabels(w), from.pod, p, 53, 'UDP').allowed)) return proxied(w, from) ? 'ok' : 'timeout'; }
  return 'timeout';
}
const proxied = (w: World, from: From) => { const node = 'pod' in from ? from.pod.spec.nodeName : 'node' in from ? from.node : null; return !node || list(w, 'pods', 'kube-system').some((p) => p.metadata.labels?.['k8s-app'] === 'kube-proxy' && p.spec.nodeName === node && ready(p)); };
const OUTSIDE: Record<string, string> = { 'kubernetes.io': '15.197.167.90', 'example.com': '23.192.228.80' };
export type Lookup = { name: string; ips: string[]; cname?: string } | { err: 'dns' | 'timeout' };
/** How a program finds an address: its /etc/hosts comes before any DNS. A Pod called web that asks for http://web reaches itself, not the Service. */
function address(w: World, from: From, host: string): Lookup {
  const me = 'pod' in from ? from.pod : null, own = me?.spec.hostname ?? me?.metadata.name; if (me && !me.spec.hostNetwork && me.status?.podIP && (host === own || (me.spec.subdomain && host === `${own}.${me.spec.subdomain}.${me.metadata.namespace}.svc.cluster.local`))) return { name: host, ips: [me.status.podIP] };
  return lookup(w, from, host);
}
/** nslookup asks DNS only: the search list of the Pod is tried in order, as its /etc/resolv.conf says. */
export function lookup(w: World, from: From, host: string, deep = 0): Lookup {
  if ('outside' in from || 'node' in from) { const n = get(w, 'nodes', null, host); return n ? { name: host, ips: [nodeIp(w, host)!] } : OUTSIDE[host] ? { name: host, ips: [OUTSIDE[host]] } : { err: 'dns' }; }
  if (dnsServer(w, from) !== 'ok') return { err: 'timeout' }; const zone = dnsZone(w), ns = from.pod.metadata.namespace, h = host.replace(/\.$/, '');
  for (const name of host.endsWith('.') ? [h] : [`${h}.${ns}.svc.cluster.local`, `${h}.svc.cluster.local`, `${h}.cluster.local`, h]) {
    if (OUTSIDE[name]) return { name, ips: [OUTSIDE[name]] }; if (!zone || !name.endsWith(`.svc.${zone}`)) continue;
    const p = name.slice(0, -`.svc.${zone}`.length).split('.'), svc = p.length === 2 ? get(w, 'services', p[1], p[0]) : p.length === 3 ? get(w, 'services', p[2], p[1]) : null; if (!svc) continue;
    if (p.length === 2) { if (svc.spec.type === 'ExternalName') return { name, ips: OUTSIDE[svc.spec.externalName] ? [OUTSIDE[svc.spec.externalName]] : [], cname: svc.spec.externalName, ...(OUTSIDE[svc.spec.externalName] || deep > 4 ? {} : (() => { const r = lookup(w, from, `${svc.spec.externalName.replace(/\.$/, '')}.`, deep + 1); return 'err' in r ? {} : { ips: r.ips }; })()) }; if (svc.spec.clusterIP !== 'None') return { name, ips: [svc.spec.clusterIP] }; const ips = slicesOf(w, svc).flatMap((s) => (s.endpoints ?? []).filter((e: any) => e.conditions?.ready !== false).flatMap((e: any) => e.addresses)); if (ips.length) return { name, ips }; continue; }
    const pod = list(w, 'pods', p[2]).find((x) => x.spec.hostname === p[0] && x.spec.subdomain === p[1] && x.status?.podIP); if (pod && svc.spec.clusterIP === 'None') return { name, ips: [pod.status.podIP] };
  }
  return { err: 'dns' };
}
type End = { pod: any; port: number } | { err: 'refused' | 'timeout' } | { api: true };
const fake = (ip: string) => ({ metadata: { namespace: '\u0000outside', labels: {} }, spec: {}, status: { podIP: ip } });
/** Outside addresses have no Pod: only ipBlock peers can name them. */
const ipOnly = (l: any[]) => l.map((p) => ({ ...p, spec: { ...p.spec, ...Object.fromEntries(['ingress', 'egress'].map((d) => [d, (p.spec[d] ?? []).map((r: any) => { const k = d === 'ingress' ? 'from' : 'to'; return r[k]?.length ? { ...r, [k]: [...r[k].filter((x: any) => x.ipBlock), { ipBlock: { cidr: '255.255.255.255/32' } }] } : r; })])) } }));
/** The API server is on a node, not in a Pod: an egress policy can only let a Pod reach it by its address. */
const api = (w: World, from: From): End => ('pod' in from && !from.pod.spec.hostNetwork && !evaluateTraffic(ipOnly(list(w, 'networkpolicies')), nsLabels(w), from.pod, fake(nodeIp(w, 'cp-1') ?? ''), 6443).allowed ? { err: 'timeout' } : up(w, 'kube-apiserver') ? { api: true } : { err: 'refused' });
function toPod(w: World, from: From, pod: any, port: number, proto = 'TCP'): End {
  const all = list(w, 'networkpolicies'), v = 'pod' in from ? (from.pod === pod ? true : evaluateTraffic(all, nsLabels(w), from.pod, pod, port, proto).allowed) : 'outside' in from ? evaluateTraffic(ipOnly(all), nsLabels(w), fake('203.0.113.9'), pod, port, proto).allowed : true;
  if (!v || !get(w, 'nodes', null, pod.spec.nodeName) || !w.hosts[pod.spec.nodeName]?.runtime) return { err: 'timeout' }; return listening(w, pod, port) ? { pod, port } : { err: 'refused' };
}
/** Endpoints that kube-proxy on this node would use for a port: ready ones, else those that are ending but still answer. `elsewhere`: only other nodes have one, and the Service says Local. */
function usable(w: World, from: From, svc: any, sp: any): { to: { ip: string; port: number; pod?: string }[]; elsewhere: boolean } {
  const all = slicesOf(w, svc).flatMap((s) => { const port = (s.ports ?? []).find((p: any) => (p.name ?? '') === (sp.name ?? '') && (p.protocol ?? 'TCP') === (sp.protocol ?? 'TCP'))?.port; return port === undefined ? [] : (s.endpoints ?? []).map((e: any) => ({ ip: e.addresses[0], port, pod: e.targetRef?.uid, node: e.nodeName, ready: e.conditions?.ready !== false, ending: !!e.conditions?.terminating && e.conditions?.serving !== false })); }), pick = (l: typeof all) => (l.some((e) => e.ready) ? l.filter((e) => e.ready) : l.filter((e) => e.ending));
  const node = 'pod' in from ? from.pod.spec.nodeName : 'node' in from ? from.node : null, near = node && svc.spec.internalTrafficPolicy === 'Local' ? all.filter((e) => e.node === node) : all, to = pick(near); return { to, elsewhere: !to.length && pick(all).length > 0 };
}
function toService(w: World, from: From, svc: any, sp: any): End {
  if (!proxied(w, from)) return { err: 'timeout' }; if (svc.metadata.namespace === 'default' && svc.metadata.name === 'kubernetes') return api(w, from);
  const { to, elsewhere } = usable(w, from, svc, sp); if (!to.length) return { err: elsewhere ? 'timeout' : 'refused' };
  const e = to[(w.hits[`rr:${svc.metadata.uid}`] = (w.hits[`rr:${svc.metadata.uid}`] ?? -1) + 1) % to.length], pod = list(w, 'pods').find((p) => (e.pod ? p.metadata.uid === e.pod : p.status?.podIP === e.ip)); return pod ? toPod(w, from, pod, e.port, sp.protocol) : { err: 'timeout' };
}
export function connect(w: World, from: From, ip: string, port: number, proto = 'TCP'): End {
  for (const s of list(w, 'services')) {
    const front = s.spec.clusterIP === ip || (s.spec.externalIPs ?? []).includes(ip) || (s.status?.loadBalancer?.ingress ?? []).some((x: any) => x.ip === ip); if (!front || (s.spec.clusterIP === ip && 'outside' in from)) continue;
    const sp = (s.spec.ports ?? []).find((p: any) => p.port === port && (p.protocol ?? 'TCP') === proto); return sp ? toService(w, from, s, sp) : { err: 'timeout' };
  }
  const gw = list(w, 'gateways').find((g) => (g.status?.addresses ?? []).some((a: any) => a.value === ip)); if (gw) { const t = list(w, 'pods').find((p) => ready(p) && appOf(p.spec.containers[0].image)?.app.name === 'traefik'); return t && gw.spec.listeners.some((l: any) => l.port === port) ? { pod: t, port: 8000 } : { err: 'refused' }; }
  const node = list(w, 'nodes').find((n) => nodeIp(w, n.metadata.name) === ip); if (node) { if (port === 6443) return node.metadata.name === 'cp-1' ? api(w, from) : { err: 'refused' }; for (const s of list(w, 'services')) { const sp = (s.spec.ports ?? []).find((p: any) => p.nodePort === port && (p.protocol ?? 'TCP') === proto); if (sp) return toService(w, from, s, sp); } const p = list(w, 'pods').find((x) => x.spec.hostNetwork && x.spec.nodeName === node.metadata.name && listening(w, x, port)); return p ? { pod: p, port } : { err: 'refused' }; }
  const pod = list(w, 'pods').find((p) => p.status?.podIP === ip && !p.spec.hostNetwork); if (pod) return 'outside' in from ? { err: 'timeout' } : toPod(w, from, pod, port); return { err: 'timeout' };
}
const WHY = { refused: 'Connection refused', timeout: 'Connection timed out', reset: 'Connection reset by peer', dns: 'Could not resolve host' };
/** GET, as curl or wget would do it. */
export function http(w: World, from: From, url: string, opt: { host?: string; auth?: string } = {}): Answer {
  const m = /^(?:(https?):\/\/)?(\[[^\]]+\]|[^/:?]+)(?::(\d+))?([/?].*)?$/.exec(url); if (!m) return { ok: false, code: 0, body: '', err: 'dns', text: `잘못된 주소: ${url}` }; const [, scheme = 'http', host, p, path = '/'] = m, port = +(p ?? (scheme === 'https' ? 443 : 80));
  let ip = host; if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) { if ((host === 'localhost') && 'pod' in from) ip = from.pod.status.podIP; else { const r = address(w, from, host); if ('err' in r || !r.ips.length) return { ok: false, code: 0, body: '', err: 'dns', text: 'err' in r && r.err === 'timeout' ? `Resolving timed out: ${host}` : `Could not resolve host: ${host}` }; ip = r.ips[w.t % r.ips.length]; } } else if (host === '127.0.0.1' && 'pod' in from) ip = from.pod.status.podIP;
  if (Object.values(OUTSIDE).includes(ip)) { const v = 'pod' in from ? evaluateTraffic(ipOnly(list(w, 'networkpolicies')), nsLabels(w), from.pod, fake(ip), port).allowed : true; return v ? { ok: true, code: 200, body: `<html><title>${host}</title></html>\n`, text: '', ip } : { ok: false, code: 0, body: '', err: 'timeout', text: `Failed to connect to ${host} port ${port}: ${WHY.timeout}`, ip }; }
  const e = connect(w, from, ip, port); if ('err' in e) return { ok: false, code: 0, body: '', err: e.err, text: `Failed to connect to ${host} port ${port}: ${WHY[e.err]}`, ip };
  if ('api' in e) return { ...apiAnswer(w, path, opt.auth), ip }; w.hits[e.pod.metadata.uid] = (w.hits[e.pod.metadata.uid] ?? 0) + 1;
  if (appOf(e.pod.spec.containers[0].image)?.app.name === 'traefik') return { ...route(w, e.pod, opt.host ?? host, path.split('?')[0], ip), ip };
  const r = respond(w, e.pod, e.port, path); return r ? { ok: r.code < 400, code: r.code, body: r.body, text: '', ip, pod: e.pod } : { ok: false, code: 0, body: '', err: 'reset', text: `Empty reply from server`, ip, pod: e.pod };
}
/** Is a TCP port open? For databases and `nc -z`. */
export function tcp(w: World, from: From, host: string, port: number): { ok: boolean; err?: 'dns' | 'refused' | 'timeout'; pod?: any; slow?: boolean } {
  let ip = host; if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) { const r = address(w, from, host); if ('err' in r || !r.ips.length) return { ok: false, err: 'dns', slow: 'err' in r && r.err === 'timeout' }; ip = r.ips[0]; }
  const e = connect(w, from, ip, port); return 'err' in e ? { ok: false, err: e.err } : { ok: true, pod: 'pod' in e ? e.pod : undefined };
}
// ── the Ingress controller and the Gateway: both are the traefik Pod
const hostFits = (rule: string | undefined, host: string) => !rule || rule === host || (rule.startsWith('*.') && host.endsWith(rule.slice(1)) && !host.slice(0, -rule.length + 1).includes('.'));
const pathFits = (type: string, p: string, path: string) => (type === 'Exact' ? path === p : path === p || `${path}/`.startsWith(`${p.replace(/\/+$/, '')}/`));
function route(w: World, me: any, host: string, path: string, ip: string): Answer {
  const no = (code: number, body: string): Answer => ({ ok: false, code, body, text: '' }); const found: { ns: string; svc: string; port: number | string; len: number; exact: boolean }[] = [];
  const gw = list(w, 'gateways').find((g) => (g.status?.addresses ?? []).some((a: any) => a.value === ip));
  if (gw) { for (const r of list(w, 'httproutes')) if ((r.status?.parents ?? []).some((p: any) => p.parentRef.name === gw.metadata.name && (p.parentRef.namespace ?? r.metadata.namespace) === gw.metadata.namespace && p.conditions.some((c: any) => c.type === 'Accepted' && c.status === 'True')) && (!r.spec.hostnames?.length || r.spec.hostnames.some((h: string) => hostFits(h, host)))) for (const x of r.spec.rules ?? []) for (const m of x.matches ?? [{}]) { if (m.headers?.length || m.queryParams?.length || (m.method && m.method !== 'GET')) continue; const p = m.path?.value ?? '/'; if (pathFits(m.path?.type === 'Exact' ? 'Exact' : 'Prefix', p, path)) { const b = weighted(w, x.backendRefs ?? []); if (b) found.push({ ns: b.namespace ?? r.metadata.namespace, svc: b.name, port: b.port, len: p.length, exact: m.path?.type === 'Exact' }); } } }
  else for (const i of list(w, 'ingresses')) { const c = get(w, 'ingressclasses', null, i.spec.ingressClassName ?? ''); if (c?.spec?.controller !== 'traefik.io/ingress-controller') continue; for (const r of i.spec.rules ?? []) if (hostFits(r.host, host)) for (const p of r.http?.paths ?? []) if (pathFits(p.pathType, p.path ?? '/', path)) found.push({ ns: i.metadata.namespace, svc: p.backend.service?.name, port: p.backend.service?.port?.number ?? p.backend.service?.port?.name, len: (p.path ?? '/').length, exact: p.pathType === 'Exact' }); }
  const hit = found.sort((a, b) => b.len - a.len || +b.exact - +a.exact)[0]; if (!hit) return no(404, '404 page not found\n'); const svc = get(w, 'services', hit.ns, hit.svc), sp = (svc?.spec.ports ?? []).find((p: any) => p.port === hit.port || p.name === hit.port); if (!svc || !sp) return gw ? no(500, 'Internal Server Error\n') : no(404, '404 page not found\n');
  if (!slicesOf(w, svc).some((s) => (s.endpoints ?? []).some((e: any) => e.conditions?.ready !== false))) return no(503, 'no available server\n'); const e = toService(w, { pod: me }, svc, sp); if ('err' in e || 'api' in e) return no(502, 'Bad Gateway\n');
  w.hits[e.pod.metadata.uid] = (w.hits[e.pod.metadata.uid] ?? 0) + 1; const r = respond(w, e.pod, e.port, path); return r ? { ok: r.code < 400, code: r.code, body: r.body, text: '', pod: e.pod } : no(502, 'Bad Gateway\n');
}
/** Weights as a fixed turn: 90 and 10 give nine of ten to the first. */
function weighted(w: World, refs: any[]) { const sum = refs.reduce((n, r) => n + (r.weight ?? 1), 0); if (!sum) return null; const k = `wt:${refs.map((r) => r.name).join()}`; const g = 100 % sum === 0 || sum % 10 === 0 ? sum / 10 >= 1 ? sum / 10 : 1 : 1; let n = ((w.hits[k] = (w.hits[k] ?? -1) + 1) * g) % sum; for (const r of refs) { n -= r.weight ?? 1; if (n < 0) return r; } return refs[0]; }

/** The API server as a Pod sees it: who are you (token), and does RBAC allow it. */
function apiAnswer(w: World, path: string, auth?: string): Answer {
  const json = (code: number, o: any): Answer => ({ ok: code < 400, code, body: `${JSON.stringify(o, null, 2)}\n`, text: '' }); const m = /^Bearer kac\.([^.]+)\.([^.]+)\./.exec(auth ?? ''), id = m ? saIdentity(m[1], m[2]) : { user: 'system:anonymous', groups: ['system:unauthenticated'] };
  if (['/healthz', '/livez', '/readyz', '/version'].includes(path)) return { ok: true, code: 200, body: path === '/version' ? `{"gitVersion":"${w.version}"}\n` : 'ok', text: '' }; if (auth && !m) return json(401, { kind: 'Status', status: 'Failure', message: 'Unauthorized', reason: 'Unauthorized', code: 401 });
  const p = /^\/(?:api\/v1|apis\/([^/]+)\/[^/]+)(?:\/namespaces\/([^/]+))?\/([a-z]+)(?:\/([^/?]+))?/.exec(path); if (!p) return json(403, { kind: 'Status', status: 'Failure', message: `forbidden: User "${id.user}" cannot get path "${path}"`, reason: 'Forbidden', code: 403 });
  const [, group = '', namespace, resource, name] = p, verb = name ? 'get' : 'list'; const ok = authorize({ roles: list(w, 'roles'), clusterroles: list(w, 'clusterroles'), rolebindings: list(w, 'rolebindings'), clusterrolebindings: list(w, 'clusterrolebindings') }, { ...id, verb, group, resource, namespace, name }).allowed;
  if (!ok) return json(403, { kind: 'Status', status: 'Failure', message: `${resource}${group ? `.${group}` : ''}${name ? ` "${name}"` : ''} is forbidden: User "${id.user}" cannot ${verb} resource "${resource}" in API group "${group}"${namespace ? ` in the namespace "${namespace}"` : ' at the cluster scope'}`, reason: 'Forbidden', code: 403 });
  const k = kindsOf(w.s).find((x) => x.resource === resource && x.group === group); if (!k) return json(404, { kind: 'Status', status: 'Failure', message: 'the server could not find the requested resource', code: 404 }); if (name) { const o = get(w, resource, namespace, name); return o ? json(200, o) : json(404, { kind: 'Status', status: 'Failure', message: `${resource} "${name}" not found`, code: 404 }); }
  return json(200, { kind: `${k.kind}List`, apiVersion: 'v1', items: list(w, resource, namespace).map((o) => ({ metadata: { name: o.metadata.name, namespace: o.metadata.namespace } })) });
}
