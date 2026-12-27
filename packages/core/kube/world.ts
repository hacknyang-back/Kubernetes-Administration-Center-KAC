// The practice cluster: real API objects in memory, an API server that checks them, and time that moves in ticks (1 tick ≈ 1 second).
// Everything is a plain value (so a lesson can be saved) and follows from the seed (so a test can repeat it).
// control.ts holds the controllers and the scheduler, node.ts the kubelet and the containers, net.ts who reaches whom.
import { matchSelector } from '../selector.ts';
import { ipInCidr } from '../netpol.ts';
import { parseQuantity } from '../podstatus.ts';
import { apiVersionOf, kindsOf, nearest, shapeIssues, type KKind } from './schema.ts';
import type { Place } from './sh.ts';

/** One container as its node knows it. */
export type CR = { st: 'wait' | 'run' | 'done'; why?: string; msg?: string; code?: number; at: number; n: number; until: number; started: boolean; ready: boolean; ok: number; bad: number; live: number; env: Record<string, string>; sub: Record<string, string>; files: Record<string, string>; log: string[]; prev: string[] | null; last?: { why: string; code: number; at: number; from: number; msg?: string }; mem: number; cpu: number; pulling?: number; place?: Place };
export type Host = { kubelet: boolean; enabled: boolean; runtime: boolean; files: Record<string, string>; images: string[]; journal: string[]; beat: number; /** installed packages, once they differ from the cluster */ pkg?: { kubeadm: string; kubelet: string }; /** apt-mark hold */ held?: string[] };
export type Did = { t: number; verb: string; kind: string; ns?: string; name: string };
export type World = {
  v: 1; t: number; seed: number; n: number; rv: number; s: Record<string, any[]>; events: any[]; rt: Record<string, Record<string, CR>>; vols: Record<string, Record<string, string>>; hosts: Record<string, Host>;
  /** the terminal: files of the home folder, namespace of the context, the machine it is on */
  files: Record<string, string>; ns: string; at: string; root: boolean; did: Did[]; /** requests that reached each Pod lately, for the CPU numbers */ hits: Record<string, number>; load: Record<string, number>;
  /** names given in the terminal (export, alias) and its folder */ vars: Record<string, string>; cwd: string; charts: Record<string, any>; releases: any[]; version: string;
};
export class ApiErr extends Error { reason: string; constructor(reason: string, message: string) { super(message); this.reason = reason; } }

export const VERSION = 'v1.38.0', BASE = Date.parse('2027-01-04T00:00:00Z'), CP = 'cp-1', HOME = '/home/student';
export const at = (t: number) => new Date(BASE + t * 1000).toISOString().replace('.000', '');
export const secondsOf = (iso?: string) => (iso ? (Date.parse(iso) - BASE) / 1000 : 0);
const ABC = 'bcdfghjklmnpqrstvwxz2456789';
export function rnd(w: World): number { let a = (w.seed * 2654435761 + ++w.n * 40503) | 0; a = Math.imul(a ^ (a >>> 15), 0x2c1b3c6d); a = Math.imul(a ^ (a >>> 12), 0x297a2d39); return ((a ^ (a >>> 15)) >>> 0) / 4294967296; }
export const suffix = (w: World, n = 5) => Array.from({ length: n }, () => ABC[Math.floor(rnd(w) * ABC.length)]).join('');
const hex = (w: World, n: number) => Array.from({ length: n }, () => Math.floor(rnd(w) * 16).toString(16)).join('');
/** Names the template: the same template gives the same name. */
export function hash(o: unknown): string { let h = 2166136261; const s = JSON.stringify(o); for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); let u = h >>> 0, r = ''; for (let i = 0; i < 9; i++) { r += ABC[u % ABC.length]; u = Math.floor(u / ABC.length) || Math.imul(h, i + 7) >>> 0; } return r; }

export const list = (w: World, res: string, ns?: string | null): any[] => { const l = w.s[res] ?? []; return ns ? l.filter((o) => o.metadata.namespace === ns) : l; };
export const get = (w: World, res: string, ns: string | null | undefined, name: string): any => (w.s[res] ?? []).find((o) => o.metadata.name === name && (!ns || !o.metadata.namespace || o.metadata.namespace === ns));
export const owner = (o: any) => (o.metadata.ownerReferences ?? []).find((r: any) => r.controller);
export const ownedBy = (w: World, res: string, o: any) => list(w, res, o.metadata.namespace).filter((x) => owner(x)?.uid === o.metadata.uid);
export const refTo = (o: any) => ({ apiVersion: o.apiVersion, kind: o.kind, name: o.metadata.name, uid: o.metadata.uid, controller: true, blockOwnerDeletion: true });
/** The one other version of a kind that people still write: autoscaling/v1. The API server keeps both as one object. */
export function modern(o: any): any { if (o?.kind !== 'HorizontalPodAutoscaler' || o.apiVersion !== 'autoscaling/v1' || !o.spec) return o; const { targetCPUUtilizationPercentage: n, ...spec } = o.spec; return { ...o, apiVersion: 'autoscaling/v2', spec: { ...spec, ...(n === undefined ? {} : { metrics: [{ type: 'Resource', resource: { name: 'cpu', target: { type: 'Utilization', averageUtilization: n } } }] }) } }; }
export const kindOf = (w: World, o: { apiVersion?: string; kind?: string }) => kindsOf(w.s).find((k) => k.kind === o.kind && apiVersionOf(k) === o.apiVersion);
export const long = (k: KKind) => (k.group ? `${k.resource}.${k.group}` : k.resource);
export const touch = (w: World, o: any) => { o.metadata.resourceVersion = String(++w.rv); };
export const cond = (o: any, type: string) => (o.status?.conditions ?? []).find((c: any) => c.type === type);
export function setCond(w: World, o: any, type: string, status: boolean | string, reason?: string, message?: string) {
  const s = typeof status === 'string' ? status : status ? 'True' : 'False'; o.status ??= {}; const l = (o.status.conditions ??= []), c = l.find((x: any) => x.type === type);
  const next: any = { type, status: s, lastTransitionTime: c?.status === s ? c.lastTransitionTime : at(w.t) }; if (reason) next.reason = reason; if (message) next.message = message;
  if (c) { for (const k of Object.keys(c)) delete c[k]; Object.assign(c, next); } else l.push(next);
}
/** An Event, counted up when the same thing is said again. */
export function say(w: World, type: 'Normal' | 'Warning', reason: string, o: any, message: string, by: string) {
  const same = w.events.find((e) => e.reason === reason && e.message === message && e.involvedObject.uid === o.metadata.uid);
  if (same) { same.count++; same.lastTimestamp = at(w.t); return; }
  w.events.push({ apiVersion: 'v1', kind: 'Event', metadata: { name: `${o.metadata.name}.${hex(w, 16)}`, namespace: o.metadata.namespace ?? 'default', uid: hex(w, 12), creationTimestamp: at(w.t) }, type, reason, message, count: 1, firstTimestamp: at(w.t), lastTimestamp: at(w.t), source: { component: by }, involvedObject: { apiVersion: o.apiVersion, kind: o.kind, name: o.metadata.name, namespace: o.metadata.namespace, uid: o.metadata.uid } });
  if (w.events.length > 400) w.events.splice(0, 100);
}
/** Is a part of the control plane running and ready? */
export const up = (w: World, part: string) => { const p = get(w, 'pods', 'kube-system', `${part}-${CP}`), l: CR[] = Object.values((p && w.rt[p.metadata.uid]) ?? {}); return l.length > 0 && l.every((c) => c.st === 'run' && w.t > c.at + 1); }; // its containers go on without the kubelet
export const apiUp = (w: World) => up(w, 'kube-apiserver') && up(w, 'etcd');

// ── what the API server fills in
/** A limit without a request is also the request, but only in a Pod: a template keeps what was written. */
const podDefaults = (sp: any, pod = false) => {
  if (!sp || typeof sp !== 'object') return; sp.restartPolicy ??= 'Always'; sp.dnsPolicy ??= 'ClusterFirst'; sp.terminationGracePeriodSeconds ??= 30; sp.schedulerName ??= 'default-scheduler'; sp.securityContext ??= {}; if (sp.serviceAccount && !sp.serviceAccountName) sp.serviceAccountName = sp.serviceAccount;
  for (const c of [...(sp.initContainers ?? []), ...(sp.containers ?? [])]) {
    if (c.image) c.imagePullPolicy ??= !/:[^/]+$/.test(c.image) || c.image.endsWith(':latest') ? 'Always' : 'IfNotPresent';
    c.terminationMessagePath ??= '/dev/termination-log'; c.terminationMessagePolicy ??= 'File'; c.resources ??= {}; if (pod) for (const [k, v] of Object.entries(c.resources.limits ?? {})) if (c.resources.requests?.[k] === undefined) (c.resources.requests ??= {})[k] = v;
    for (const p of c.ports ?? []) p.protocol ??= 'TCP';
    for (const p of [c.livenessProbe, c.readinessProbe, c.startupProbe]) if (p) { p.periodSeconds ??= 10; p.timeoutSeconds ??= 1; p.successThreshold ??= 1; p.failureThreshold ??= 3; if (p.httpGet) { p.httpGet.path ??= '/'; p.httpGet.scheme ??= 'HTTP'; } }
  }
  for (const v of sp.volumes ?? []) { if (v.configMap) v.configMap.defaultMode ??= 420; if (v.secret) v.secret.defaultMode ??= 420; if (Object.keys(v).length === 1) v.emptyDir = {}; }
};
export const b64 = (t: string) => btoa(String.fromCharCode(...new TextEncoder().encode(t)));
export const unb64 = (t: string) => { try { return new TextDecoder().decode(Uint8Array.from(atob(t), (c) => c.charCodeAt(0))); } catch { return ''; } };
function fill(w: World, o: any) {
  const s = o.spec;
  switch (o.kind) {
    case 'Pod': podDefaults(s, true); break;
    case 'Deployment': s.replicas ??= 1; s.strategy ??= {}; s.strategy.type ??= 'RollingUpdate'; if (s.strategy.type === 'RollingUpdate') { s.strategy.rollingUpdate ??= {}; s.strategy.rollingUpdate.maxSurge ??= '25%'; s.strategy.rollingUpdate.maxUnavailable ??= '25%'; } s.revisionHistoryLimit ??= 10; s.progressDeadlineSeconds ??= 600; podDefaults(s.template?.spec); break;
    case 'StatefulSet': s.replicas ??= 1; s.podManagementPolicy ??= 'OrderedReady'; s.updateStrategy ??= { type: 'RollingUpdate', rollingUpdate: { partition: 0 } }; s.revisionHistoryLimit ??= 10; podDefaults(s.template?.spec); for (const t of s.volumeClaimTemplates ?? []) { t.apiVersion ??= 'v1'; t.kind ??= 'PersistentVolumeClaim'; } break;
    case 'DaemonSet': s.updateStrategy ??= { type: 'RollingUpdate', rollingUpdate: { maxSurge: 0, maxUnavailable: 1 } }; s.revisionHistoryLimit ??= 10; podDefaults(s.template?.spec); break;
    case 'ReplicaSet': s.replicas ??= 1; podDefaults(s.template?.spec); break;
    case 'Job': case 'CronJob': { const j = o.kind === 'Job' ? s : s.jobTemplate?.spec; if (o.kind === 'CronJob') { s.concurrencyPolicy ??= 'Allow'; s.suspend ??= false; s.successfulJobsHistoryLimit ??= 3; s.failedJobsHistoryLimit ??= 1; } if (j) { j.backoffLimit ??= 6; if (o.kind === 'Job') { j.parallelism ??= 1; j.completions ??= 1; j.completionMode ??= 'NonIndexed'; } if (j.template?.spec) { const r = j.template.spec.restartPolicy; podDefaults(j.template.spec); if (!r) delete j.template.spec.restartPolicy; } } break; }
    case 'Service': {
      s.type ??= 'ClusterIP'; for (const p of s.ports ?? []) { p.protocol ??= 'TCP'; p.targetPort ??= p.port; } if (s.type === 'ExternalName') break; s.sessionAffinity ??= 'None'; s.internalTrafficPolicy ??= 'Cluster';
      if (!s.clusterIP) s.clusterIP = freeIp(w); s.clusterIPs = [s.clusterIP]; s.ipFamilies ??= ['IPv4']; s.ipFamilyPolicy ??= 'SingleStack';
      if (s.type !== 'ClusterIP') { s.externalTrafficPolicy ??= 'Cluster'; for (const p of s.ports ?? []) if (!p.nodePort) { const used = new Set(list(w, 'services').flatMap((x) => (x.spec.ports ?? []).map((q: any) => q.nodePort))); do p.nodePort = 30000 + Math.floor(rnd(w) * 2768); while (used.has(p.nodePort)); } } else for (const p of s.ports ?? []) delete p.nodePort; break;
    }
    case 'PersistentVolumeClaim': s.volumeMode ??= 'Filesystem'; if (s.storageClassName === undefined) { const d = list(w, 'storageclasses').find((c) => c.metadata.annotations?.['storageclass.kubernetes.io/is-default-class'] === 'true'); if (d) s.storageClassName = d.metadata.name; } break;
    case 'PersistentVolume': s.volumeMode ??= 'Filesystem'; s.persistentVolumeReclaimPolicy ??= 'Retain'; break;
    case 'StorageClass': o.reclaimPolicy ??= 'Delete'; o.volumeBindingMode ??= 'Immediate'; break;
    case 'NetworkPolicy': s.podSelector ??= {}; s.policyTypes ??= ['Ingress', ...(s.egress?.length ? ['Egress'] : [])]; for (const r of [...(s.ingress ?? []), ...(s.egress ?? [])]) for (const p of r.ports ?? []) p.protocol ??= 'TCP'; break;
    case 'HorizontalPodAutoscaler': s.minReplicas ??= 1; if (!s.metrics?.length) s.metrics = [{ type: 'Resource', resource: { name: 'cpu', target: { type: 'Utilization', averageUtilization: 80 } } }]; break;
    case 'Secret': o.type ??= 'Opaque'; if (o.stringData) { o.data = { ...o.data, ...Object.fromEntries(Object.entries(o.stringData).map(([k, v]) => [k, b64(String(v))])) }; delete o.stringData; } break;
    case 'Namespace': (o.metadata.labels ??= {})['kubernetes.io/metadata.name'] = o.metadata.name; o.spec ??= { finalizers: ['kubernetes'] }; o.status ??= { phase: 'Active' }; break;
    case 'RoleBinding': case 'ClusterRoleBinding': o.roleRef.apiGroup ??= 'rbac.authorization.k8s.io'; for (const x of o.subjects ?? []) if (x.kind !== 'ServiceAccount') x.apiGroup ??= 'rbac.authorization.k8s.io'; break;
    case 'LimitRange': for (const l of s.limits ?? []) if (l.type === 'Container') { if (l.max || l.default) l.default = { ...l.max, ...l.default }; if (l.default || l.min || l.defaultRequest) l.defaultRequest = { ...l.min, ...l.default, ...l.defaultRequest }; } break;
    case 'PriorityClass': o.preemptionPolicy ??= 'PreemptLowerPriority'; break;
  }
}
function freeIp(w: World) { const used = new Set(list(w, 'services').map((s) => s.spec.clusterIP)); let ip; do ip = `10.96.${Math.floor(rnd(w) * 250) + 1}.${Math.floor(rnd(w) * 250) + 2}`; while (used.has(ip)); return ip; }

// ── what the API server refuses
const LABEL = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/, SUBDOMAIN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/, VALUE = /^(([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9])?$/;
const SAY_NAME = "a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters, '-' or '.', and must start and end with an alphanumeric character (e.g. 'example.com', regex used for validation is '[a-z0-9]([-a-z0-9]*[a-z0-9])?(\\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*')";
const QUALIFIED = /^([a-z0-9]([-a-z0-9.]*[a-z0-9])?\/)?([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9]$/, SAY_KEY = "name part must consist of alphanumeric characters, '-', '_' or '.', and must start and end with an alphanumeric character (e.g. 'MyName',  or 'my.name',  or '123-abc', regex used for validation is '([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9]')";
const VOLUME_TYPES = ['emptyDir', 'configMap', 'secret', 'persistentVolumeClaim', 'hostPath', 'projected', 'downwardAPI', 'nfs', 'csi', 'ephemeral', 'image'];
export const cronOk = (s: string) => { const f = s.trim().split(/\s+/); return /^@(hourly|daily|weekly|monthly|yearly)$/.test(s) || (f.length === 5 && f.every((x, i) => x.split(',').every((y) => { const m = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/.exec(y); const [lo, hi] = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]][i]; return !!m && (m[1] === '*' || (+m[1] >= lo && +m[1] <= hi)) && (!m[2] || +m[2] <= hi) && m[3] !== '0'; }))); };
function podProblems(sp: any, p: string, out: string[]) {
  const names = new Set<string>(), vols = new Set((sp.volumes ?? []).map((v: any) => v.name));
  for (const k of Object.keys(sp.nodeSelector ?? {})) if (!QUALIFIED.test(k)) out.push(`${p}.nodeSelector: Invalid value: "${k}": ${SAY_KEY}`); const seen = new Set<string>();
  for (const [i, v] of (sp.volumes ?? []).entries()) { if (seen.has(v.name)) out.push(`${p}.volumes[${i}].name: Duplicate value: "${v.name}"`); seen.add(v.name); const t = VOLUME_TYPES.filter((k) => v[k]); if (t.length > 1) out.push(`${p}.volumes[${i}].${t[1]}: Forbidden: may not specify more than 1 volume type`); if (v.configMap && !v.configMap.name) out.push(`${p}.volumes[${i}].configMap.name: Required value`); if (v.secret && !v.secret.secretName) out.push(`${p}.volumes[${i}].secret.secretName: Required value`); }
  for (const kind of ['initContainers', 'containers']) for (const [i, c] of (sp[kind] ?? []).entries()) {
    const at = `${p}.${kind}[${i}]`;
    if (names.has(c.name)) out.push(`${at}.name: Duplicate value: "${c.name}"`); names.add(c.name); if (!LABEL.test(c.name ?? '')) out.push(`${at}.name: Invalid value: "${c.name}": a lowercase RFC 1123 label must consist of lower case alphanumeric characters or '-', and must start and end with an alphanumeric character`);
    if (!c.image) out.push(`${at}.image: Required value`);
    for (const [j, m] of (c.volumeMounts ?? []).entries()) if (!vols.has(m.name)) out.push(`${at}.volumeMounts[${j}].name: Not found: "${m.name}"`);
    for (const what of ['requests', 'limits']) for (const [r, q] of Object.entries(c.resources?.[what] ?? {})) if (/^-/.test(String(q)) && parseQuantity(String(q).slice(1)) > 0) out.push(`${at}.resources.${what}[${r}]: Invalid value: "${q}": must be greater than or equal to 0`);
    for (const r of new Set([...Object.keys(c.resources?.requests ?? {}), ...Object.keys(c.resources?.limits ?? {})])) { const q = c.resources?.requests?.[r], l = c.resources?.limits?.[r]; if (q !== undefined && l !== undefined && parseQuantity(q) > parseQuantity(l)) out.push(`${at}.resources.requests: Invalid value: "${q}": must be less than or equal to ${r} limit of ${l}`); }
    for (const [j, x] of (c.ports ?? []).entries()) { if (!(x.containerPort > 0 && x.containerPort < 65536)) out.push(`${at}.ports[${j}].containerPort: Invalid value: ${x.containerPort}: must be between 1 and 65535, inclusive`); if (x.name && !/^[a-z0-9-]{1,15}$/.test(x.name)) out.push(`${at}.ports[${j}].name: Invalid value: "${x.name}": must be no more than 15 characters`); }
    for (const k of ['livenessProbe', 'readinessProbe', 'startupProbe']) { const b = c[k]; if (!b) continue; const n = ['httpGet', 'tcpSocket', 'exec', 'grpc'].filter((x) => b[x]).length; if (!n) out.push(`${at}.${k}: Required value: must specify a handler type`); if (n > 1) out.push(`${at}.${k}: Forbidden: may not specify more than 1 handler type`); if (k !== 'readinessProbe' && b.successThreshold !== undefined && b.successThreshold !== 1) out.push(`${at}.${k}.successThreshold: Invalid value: ${b.successThreshold}: must be 1`); if (kind === 'initContainers' && c.restartPolicy !== 'Always') out.push(`${at}.${k}: Forbidden: may not be set for init containers without restartPolicy=Always`); }
    for (const [j, e] of (c.env ?? []).entries()) if (e.value && e.valueFrom) out.push(`${at}.env[${j}].valueFrom: Invalid value: "": may not be specified when \`value\` is not empty`);
  }
  for (const [i, t] of (sp.tolerations ?? []).entries()) { if (!t.key && t.operator !== 'Exists') out.push(`${p}.tolerations[${i}].operator: Invalid value: "${t.operator ?? ''}": operator must be Exists when \`key\` is empty, which means "match all values and all keys"`); if (t.operator === 'Exists' && t.value) out.push(`${p}.tolerations[${i}].operator: Invalid value: "${t.value}": value must be empty when \`operator\` is 'Exists'`); }
  for (const [i, t] of (sp.topologySpreadConstraints ?? []).entries()) if (!(t.maxSkew > 0)) out.push(`${p}.topologySpreadConstraints[${i}].maxSkew: Invalid value: ${t.maxSkew}: must be greater than zero`);
}
/** An address block as the API server wants it: a mask, and no bits behind it. */
const cidrOk = (c: any) => { const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)\/(\d+)$/.exec(String(c)); if (!m) return /^[0-9a-f:]+\/\d+$/i.test(String(c)) && String(c).includes(':'); const l = +m[5], n = m.slice(1, 5).map(Number); return l <= 32 && n.every((x) => x < 256) && (n.reduce((a, x) => a * 256 + x, 0) % 2 ** (32 - l)) === 0; };
function problems(w: World, o: any, k: KKind): string[] {
  const out: string[] = [], s = o.spec, dns = ['roles', 'clusterroles', 'rolebindings', 'clusterrolebindings'].includes(k.resource) || k.crd;
  if (!dns && !(k.resource === 'services' ? LABEL : SUBDOMAIN).test(o.metadata.name)) out.push(k.resource === 'services' ? `metadata.name: Invalid value: "${o.metadata.name}": a DNS-1035 label must consist of lower case alphanumeric characters or '-', start with an alphabetic character, and end with an alphanumeric character` : `metadata.name: Invalid value: "${o.metadata.name}": ${SAY_NAME}`);
  for (const [n, v] of Object.entries(o.metadata.labels ?? {})) if (!VALUE.test(String(v)) || String(v).length > 63) out.push(`metadata.labels: Invalid value: "${v}": a valid label must be an empty string or consist of alphanumeric characters, '-', '_' or '.', and must start and end with an alphanumeric character`); else if (!n) out.push('metadata.labels: Invalid value: "": name part must be non-empty'); else if (!QUALIFIED.test(n)) out.push(`metadata.labels: Invalid value: "${n}": ${SAY_KEY}`);
  if (o.metadata.name.length > 253) out.push(`metadata.name: Invalid value: "${o.metadata.name}": must be no more than 253 characters`); if (o.kind === 'Namespace' && o.metadata.name.includes('.')) out.push(`metadata.name: Invalid value: "${o.metadata.name}": must not contain dots`);
  const tmpl = () => { const l = s.template.metadata?.labels ?? {}; if (!s.selector?.matchLabels && !s.selector?.matchExpressions) out.push(`spec.selector: Invalid value: {}: empty selector is invalid for ${o.kind.toLowerCase()}`); else if (!matchSelector(s.selector, l)) out.push(`spec.template.metadata.labels: Invalid value: ${JSON.stringify(l)}: \`selector\` does not match template \`labels\``); podProblems(s.volumeClaimTemplates ? { ...s.template.spec, volumes: [...(s.template.spec?.volumes ?? []), ...s.volumeClaimTemplates.map((t: any) => ({ name: t.metadata?.name, claim: true }))] } : s.template.spec ?? {}, 'spec.template.spec', out); if (s.template.spec?.restartPolicy !== 'Always') out.push(`spec.template.spec.restartPolicy: Unsupported value: "${s.template.spec?.restartPolicy}": supported values: "Always"`); if (s.replicas < 0) out.push(`spec.replicas: Invalid value: ${s.replicas}: must be greater than or equal to 0`); };
  const job = (j: any, p: string) => { if (!j) return; podProblems(j.template?.spec ?? {}, `${p}.template.spec`, out); const r = j.template?.spec?.restartPolicy; if (!r || r === 'Always') out.push(`${p}.template.spec.restartPolicy: ${r ? `Unsupported value: "${r}"` : 'Required value'}: ${r ? 'supported values' : 'valid values'}: "OnFailure", "Never"`); };
  switch (o.kind) {
    case 'Pod': if (!s) out.push('spec: Required value'); else podProblems(s, 'spec', out); break;
    case 'Deployment': { tmpl(); if (s.progressDeadlineSeconds <= (s.minReadySeconds ?? 0)) out.push(`spec.progressDeadlineSeconds: Invalid value: ${s.progressDeadlineSeconds}: must be greater than minReadySeconds`); const r = s.strategy?.rollingUpdate; if (r && String(r.maxSurge).replace('%', '') === '0' && String(r.maxUnavailable).replace('%', '') === '0') out.push('spec.strategy.rollingUpdate.maxUnavailable: Invalid value: 0: may not be 0 when `maxSurge` is 0'); if (s.strategy?.type === 'Recreate' && r) out.push("spec.strategy.rollingUpdate: Forbidden: may not be specified when strategy `type` is 'Recreate'"); break; }
    case 'ReplicaSet': case 'StatefulSet': case 'DaemonSet': tmpl(); break;
    case 'Job': job(s, 'spec'); break;
    case 'CronJob': if (!cronOk(s.schedule)) out.push(`spec.schedule: Invalid value: "${s.schedule}": expected exactly 5 fields, found ${s.schedule.trim().split(/\s+/).length}: [${s.schedule}]`); job(s.jobTemplate?.spec, 'spec.jobTemplate.spec'); break;
    case 'Service': { const ps = s.ports ?? []; if (!ps.length && s.clusterIP !== 'None' && s.type !== 'ExternalName') out.push('spec.ports: Required value'); if (s.type === 'ExternalName' && !s.externalName) out.push('spec.externalName: Required value'); const names = new Set<string>(); ps.forEach((p: any, i: number) => { const range = (v: any, f: string) => { if (typeof v === 'number' && !(v > 0 && v < 65536)) out.push(`spec.ports[${i}].${f}: Invalid value: ${v}: must be between 1 and 65535, inclusive`); }; range(p.port, 'port'); range(p.targetPort, 'targetPort'); if (typeof p.targetPort === 'string' && !/^[a-z0-9-]+$/.test(p.targetPort)) out.push(`spec.ports[${i}].targetPort: Invalid value: "${p.targetPort}": must contain only alpha-numeric characters (a-z, 0-9), and hyphens (-)`); if (p.name && names.has(p.name)) out.push(`spec.ports[${i}].name: Duplicate value: "${p.name}"`); names.add(p.name); if (ps.length > 1 && !p.name) out.push(`spec.ports[${i}].name: Required value`); if (p.nodePort && (p.nodePort < 30000 || p.nodePort > 32767)) out.push(`spec.ports[${i}].nodePort: Invalid value: ${p.nodePort}: provided port is not in the valid range. The range of valid ports is 30000-32767`); const other = p.nodePort && list(w, 'services').find((x) => x.metadata.uid !== o.metadata.uid && (x.spec.ports ?? []).some((q: any) => q.nodePort === p.nodePort)); if (other) out.push(`spec.ports[${i}].nodePort: Invalid value: ${p.nodePort}: provided port is already allocated`); }); if (s.type !== 'ExternalName' && s.clusterIP && s.clusterIP !== 'None') { if (!/^10\.(9[6-9]|10\d|11[01])\./.test(s.clusterIP)) out.push(`spec.clusterIPs: Invalid value: ["${s.clusterIP}"]: failed to allocate IP ${s.clusterIP}: the provided network does not match the current range`); else if (list(w, 'services').some((x) => x.metadata.uid !== o.metadata.uid && x.spec.clusterIP === s.clusterIP)) out.push(`spec.clusterIPs: Invalid value: ["${s.clusterIP}"]: failed to allocate IP ${s.clusterIP}: provided IP is already allocated`); } break; }
    case 'PersistentVolumeClaim': if (!s?.accessModes?.length) out.push('spec.accessModes: Required value: at least 1 access mode is required'); if (!s?.resources?.requests?.storage) out.push('spec.resources[storage]: Required value'); else if (!(parseQuantity(s.resources.requests.storage) > 0)) out.push(`spec.resources[storage]: Invalid value: "${s.resources.requests.storage}": must be greater than zero`); break;
    case 'PersistentVolume': if (!s?.capacity?.storage) out.push('spec.capacity: Required value'); if (!s?.accessModes?.length) out.push('spec.accessModes: Required value'); if (!['hostPath', 'local', 'nfs', 'csi'].some((x) => s?.[x])) out.push('spec: Required value: must specify a volume type'); if (s?.local && !s.nodeAffinity) out.push('spec.nodeAffinity: Required value: Local volume requires node affinity'); break;
    case 'HorizontalPodAutoscaler': if (s.maxReplicas < s.minReplicas) out.push(`spec.maxReplicas: Invalid value: ${s.maxReplicas}: must be greater than or equal to \`minReplicas\``); break;
    case 'PodDisruptionBudget': if (s?.minAvailable !== undefined && s?.maxUnavailable !== undefined) out.push('spec: Invalid value: minAvailable and maxUnavailable cannot be both set'); break;
    case 'Role': case 'ClusterRole': (o.rules ?? []).forEach((r: any, i: number) => { if (r.nonResourceURLs?.length && o.kind === 'Role') out.push(`rules[${i}].nonResourceURLs: Invalid value: ${JSON.stringify(r.nonResourceURLs)}: namespaced rules cannot apply to non-resource URLs`); if (!r.nonResourceURLs && !r.apiGroups?.length) out.push(`rules[${i}].apiGroups: Required value: resource rules must supply at least one api group`); if (!r.nonResourceURLs && !r.resources?.length) out.push(`rules[${i}].resources: Required value: resource rules must supply at least one resource`); }); break;
    case 'RoleBinding': case 'ClusterRoleBinding': if (o.kind === 'ClusterRoleBinding' && o.roleRef?.kind === 'Role') out.push('roleRef.kind: Unsupported value: "Role": supported values: "ClusterRole"'); (o.subjects ?? []).forEach((x: any, i: number) => { if (x.kind === 'ServiceAccount' && !x.namespace && o.kind === 'ClusterRoleBinding') out.push(`subjects[${i}].namespace: Required value`); }); break;
    case 'Ingress': if (!s?.rules?.length && !s?.defaultBackend) out.push('spec: Invalid value: null: either `defaultBackend` or `rules` must be specified'); (s?.rules ?? []).forEach((r: any, i: number) => (r.http?.paths ?? []).forEach((p: any, j: number) => { const at = `spec.rules[${i}].http.paths[${j}]`; if (p.path && !p.path.startsWith('/')) out.push(`${at}.path: Invalid value: "${p.path}": must be an absolute path`); if (p.backend?.service && !p.backend.service.port?.number && !p.backend.service.port?.name) out.push(`${at}.backend: Required value: port name or number is required`); })); break;
    case 'NetworkPolicy': for (const d of ['ingress', 'egress']) (s[d] ?? []).forEach((r: any, i: number) => {
      (r[d === 'ingress' ? 'from' : 'to'] ?? []).forEach((p: any, j: number) => {
        const at = `spec.${d}[${i}].${d === 'ingress' ? 'from' : 'to'}[${j}]`, b = p.ipBlock; if (!p.podSelector && !p.namespaceSelector && !b) out.push(`${at}: Required value: must specify a peer`); if (!b) return;
        if (p.podSelector || p.namespaceSelector) out.push(`${at}: Forbidden: may not specify both ipBlock and another peer`); if (!cidrOk(b.cidr)) { out.push(`${at}.ipBlock.cidr: Invalid value: "${b.cidr}": must be a valid CIDR value, (e.g. 10.9.8.0/24 or 2001:db8::/64)`); return; }
        (b.except ?? []).forEach((e: string, n: number) => { if (!cidrOk(e)) out.push(`${at}.ipBlock.except[${n}]: Invalid value: "${e}": must be a valid CIDR value, (e.g. 10.9.8.0/24 or 2001:db8::/64)`); else if (!ipInCidr(e.split('/')[0], b.cidr) || +e.split('/')[1] <= +b.cidr.split('/')[1]) out.push(`${at}.ipBlock.except[${n}]: Invalid value: "${e}": must be a strict subset of \`cidr\``); });
      });
      (r.ports ?? []).forEach((p: any, j: number) => { if (p.endPort === undefined) return; const at = `spec.${d}[${i}].ports[${j}].endPort`; if (p.port === undefined) out.push(`${at}: Invalid value: ${p.endPort}: must be used with \`port\``); else if (typeof p.port === 'string') out.push(`${at}: Invalid value: ${p.endPort}: may not be specified when \`port\` is non-numeric`); else if (p.endPort < p.port) out.push(`${at}: Invalid value: ${p.endPort}: must be greater than or equal to \`port\``); });
    }); break;
    case 'LimitRange': (s.limits ?? []).forEach((l: any, i: number) => { const at = `spec.limits[${i}]`, n = (v: any) => parseQuantity(v); for (const r of new Set(['min', 'max', 'default', 'defaultRequest'].flatMap((k) => Object.keys(l[k] ?? {})))) {
      const min = l.min?.[r], max = l.max?.[r], req = l.defaultRequest?.[r], def = l.default?.[r]; if (min !== undefined && max !== undefined && n(min) > n(max)) out.push(`${at}.min[${r}]: Invalid value: "${min}": min value ${min} is greater than max value ${max}`);
      if (req !== undefined && min !== undefined && n(min) > n(req)) out.push(`${at}.defaultRequest[${r}]: Invalid value: "${req}": min value ${min} is greater than default request value ${req}`); if (req !== undefined && max !== undefined && n(req) > n(max)) out.push(`${at}.defaultRequest[${r}]: Invalid value: "${req}": default request value ${req} is greater than max value ${max}`); if (req !== undefined && def !== undefined && n(req) > n(def)) out.push(`${at}.defaultRequest[${r}]: Invalid value: "${req}": default request value ${req} is greater than default limit value ${def}`);
      if (def !== undefined && min !== undefined && n(min) > n(def)) out.push(`${at}.default[${r}]: Invalid value: "${min}": min value ${min} is greater than default value ${def}`); if (def !== undefined && max !== undefined && n(def) > n(max)) out.push(`${at}.default[${r}]: Invalid value: "${max}": default value ${def} is greater than max value ${max}`);
    } }); break;
    case 'Secret': for (const [n, v] of Object.entries(o.data ?? {})) if (!/^[A-Za-z0-9+/\s]*={0,2}$/.test(String(v)) || String(v).replace(/\s/g, '').length % 4) out.push(`data[${n}]: Invalid value: illegal base64 data`); break;
    case 'CustomResourceDefinition': if (o.metadata.name !== `${s.names.plural}.${s.group}`) out.push(`metadata.name: Invalid value: "${o.metadata.name}": must be spec.names.plural+"."+spec.group`); break;
    case 'GatewayClass': break;
  }
  return out;
}
export const invalid = (o: any, p: string[]) => new ApiErr('Invalid', `The ${o.kind} "${o.metadata.name}" is invalid: ${p.length > 1 ? `\n${p.map((x) => `* ${x}`).join('\n')}` : p[0]}`);
/** The shape of the object: a field nobody knows, a number where a text belongs, something missing. */
function shape(o: any) {
  const all = shapeIssues(o), type = all.find((i) => i.kind === 'type'), unknown = all.filter((i) => i.kind === 'unknown');
  if (type) throw new ApiErr('BadRequest', `${o.kind} in version "${o.apiVersion.split('/').pop()}" cannot be handled as a ${o.kind}: ${type.text}`);
  if (unknown.length) { const hint = unknown.map((i) => nearest(o.kind, i.path)).find(Boolean); throw new ApiErr('BadRequest', `${o.kind} in version "${o.apiVersion.split('/').pop()}" cannot be handled as a ${o.kind}: strict decoding error: ${unknown.map((i) => i.text).join(', ')}${hint ? `\n(연습장 도움말: 혹시 "${hint}"를 쓰려던 것인가요?)` : ''}`); }
  const rest = all.filter((i) => i.kind !== 'type' && i.kind !== 'unknown'); if (rest.length) throw invalid(o, rest.map((i) => `${i.path}: ${i.text}`));
}

// ── admission: Pods are changed or refused by the rules of their namespace
/** What a Pod asks for: containers and sidecars add up; another init container counts alone, with the sidecars started before it. Same as resourcehelper.PodRequests. */
export const sumOf = (sp: any, what: 'requests' | 'limits', r: string) => {
  const q = (c: any) => parseQuantity(c.resources?.[what]?.[r]); let run = (sp.containers ?? []).reduce((n: number, c: any) => n + q(c), 0), side = 0, peak = 0;
  for (const c of sp.initContainers ?? []) if (c.restartPolicy === 'Always') { side += q(c); run += q(c); } else peak = Math.max(peak, side + q(c));
  return Math.max(run, peak) + parseQuantity(sp.overhead?.[r]);
};
export const amount = (n: number, r: string) => { if (!/memory|storage/.test(r)) return Number.isInteger(+n.toFixed(6)) ? String(+n.toFixed(6)) : `${Math.round(n * 1000)}m`; for (const [u, f] of [['Gi', 2 ** 30], ['Mi', 2 ** 20], ['Ki', 1024]] as const) if (n >= f && n % f === 0) return `${n / f}${u}`; return String(Math.round(n)); };
const QUOTA_POD: Record<string, ['requests' | 'limits', string]> = { cpu: ['requests', 'cpu'], memory: ['requests', 'memory'], 'requests.cpu': ['requests', 'cpu'], 'requests.memory': ['requests', 'memory'], 'limits.cpu': ['limits', 'cpu'], 'limits.memory': ['limits', 'memory'] };
const dead = (p: any) => ['Succeeded', 'Failed'].includes(p.status?.phase);
/** Does a quota with scopes count this Pod? */
const inScope = (q: any, p: any) => [...(q.spec?.scopes ?? []).map((scopeName: string) => ({ scopeName, operator: 'Exists' })), ...(q.spec?.scopeSelector?.matchExpressions ?? [])].every((e: any) => { const has = p.spec.priorityClassName, v = e.values ?? [], best = (p.status?.qosClass ?? qosOf(p.spec)) === 'BestEffort'; switch (e.scopeName) { case 'BestEffort': return best; case 'NotBestEffort': return !best; case 'Terminating': return p.spec.activeDeadlineSeconds !== undefined; case 'NotTerminating': return p.spec.activeDeadlineSeconds === undefined; case 'PriorityClass': return e.operator === 'In' ? v.includes(has) : e.operator === 'NotIn' ? !v.includes(has) : e.operator === 'DoesNotExist' ? !has : !!has; default: return true; } });
export function quotaUsed(w: World, ns: string, key: string, by: any = {}): number {
  const pods = list(w, 'pods', ns).filter((p) => !dead(p) && inScope(by, p)); if (key === 'pods' || key === 'count/pods') return pods.length; const q = QUOTA_POD[key]; if (q) return pods.reduce((n, p) => n + sumOf(p.spec, q[0], q[1]), 0);
  if (key === 'requests.storage') return list(w, 'persistentvolumeclaims', ns).reduce((n, c) => n + parseQuantity(c.spec.resources?.requests?.storage), 0);
  if (key === 'services.nodeports') return list(w, 'services', ns).reduce((n, s) => n + nodePorts(s), 0); if (key === 'services.loadbalancers') return list(w, 'services', ns).filter((s) => s.spec.type === 'LoadBalancer').length; return list(w, key.replace(/^count\//, '').split('.')[0], ns).length;
}
const nodePorts = (s: any) => (['NodePort', 'LoadBalancer'].includes(s.spec.type) ? (s.spec.ports ?? []).length : 0);
function quota(w: World, o: any, k: KKind) {
  const ns = o.metadata.namespace;
  for (const q of list(w, 'resourcequotas', ns)) {
    const asked: [string, number][] = [], must: string[] = []; if (k.resource === 'pods' && !inScope(q, o)) continue;
    for (const key of Object.keys(q.spec?.hard ?? {})) {
      if (k.resource === 'pods') { const p = QUOTA_POD[key]; if (p) { const miss = o.spec.containers.filter((c: any) => c.resources?.[p[0]]?.[p[1]] === undefined); if (miss.length) must.push(`${key} for: ${miss.map((c: any) => c.name).join(',')}`); else asked.push([key, sumOf(o.spec, p[0], p[1])]); } else if (key === 'pods' || key === 'count/pods') asked.push([key, 1]); }
      else if (k.resource === 'persistentvolumeclaims' && key === 'requests.storage') asked.push([key, parseQuantity(o.spec.resources?.requests?.storage)]);
      else if (k.resource === 'services' && key === 'services.nodeports') asked.push([key, nodePorts(o)]); else if (k.resource === 'services' && key === 'services.loadbalancers') asked.push([key, +(o.spec.type === 'LoadBalancer')]);
      else if (key === k.resource || key === `count/${long(k)}`) asked.push([key, 1]);
    }
    if (must.length) throw new ApiErr('Forbidden', `${long(k)} "${o.metadata.name}" is forbidden: failed quota: ${q.metadata.name}: must specify ${must.join('; ')}`);
    const over = asked.filter(([key, n]) => n > 0 && quotaUsed(w, ns, key, q) + n > parseQuantity(q.spec.hard[key]) + 1e-9), f = (x: (key: string, n: number) => string) => over.map(([key, n]) => `${key}=${x(key, n)}`).join(',');
    if (over.length) throw new ApiErr('Forbidden', `${long(k)} "${o.metadata.name}" is forbidden: exceeded quota: ${q.metadata.name}, requested: ${f((key, n) => amount(n, key))}, used: ${f((key) => amount(quotaUsed(w, ns, key, q), key))}, limited: ${f((key) => String(q.spec.hard[key]))}`);
  }
}
/** What a Pod does that its level does not allow (Pod Security Standards; the controls that the practice cluster knows). */
export function podSecurity(level: string, sp: any): string[] {
  if (level === 'privileged' || !level) return []; const all = [...(sp.initContainers ?? []), ...(sp.containers ?? [])], out: string[] = [], psc = sp.securityContext ?? {}; const names = (f: (c: any) => boolean) => all.filter(f).map((c) => `"${c.name}"`), many = (l: string[]) => `container${l.length > 1 ? 's' : ''} ${l.join(', ')}`;
  const host = ['hostNetwork', 'hostPID', 'hostIPC'].filter((x) => sp[x]); if (host.length) out.push(`host namespaces (${host.map((x) => `${x}=true`).join(', ')})`);
  const hp = (sp.volumes ?? []).filter((v: any) => v.hostPath).map((v: any) => `"${v.name}"`); if (hp.length) out.push(`hostPath volumes (volume${hp.length > 1 ? 's' : ''} ${hp.join(', ')})`);
  const pr = names((c) => c.securityContext?.privileged); if (pr.length) out.push(`privileged (${many(pr)} must not set securityContext.privileged=true)`);
  const ports = names((c) => (c.ports ?? []).some((p: any) => p.hostPort)); if (ports.length) out.push(`hostPort (${many(ports)} uses hostPort)`);
  const OK = level === 'restricted' ? ['NET_BIND_SERVICE'] : ['AUDIT_WRITE', 'CHOWN', 'DAC_OVERRIDE', 'FOWNER', 'FSETID', 'KILL', 'MKNOD', 'NET_BIND_SERVICE', 'SETFCAP', 'SETGID', 'SETPCAP', 'SETUID', 'SYS_CHROOT'];
  if (level === 'baseline') { const add = names((c) => (c.securityContext?.capabilities?.add ?? []).some((x: string) => !OK.includes(x))); if (add.length) out.push(`non-default capabilities (${many(add)} must not include ${all.flatMap((c) => c.securityContext?.capabilities?.add ?? []).filter((x: string) => !OK.includes(x)).map((x: string) => `"${x}"`).join(', ')} in securityContext.capabilities.add)`); return out; }
  const esc = names((c) => c.securityContext?.allowPrivilegeEscalation !== false); if (esc.length) out.push(`allowPrivilegeEscalation != false (${many(esc)} must set securityContext.allowPrivilegeEscalation=false)`);
  const cap = names((c) => !(c.securityContext?.capabilities?.drop ?? []).includes('ALL') || (c.securityContext?.capabilities?.add ?? []).some((x: string) => !OK.includes(x))); if (cap.length) out.push(`unrestricted capabilities (${many(cap)} must set securityContext.capabilities.drop=["ALL"])`);
  const root = names((c) => (c.securityContext?.runAsNonRoot ?? psc.runAsNonRoot) !== true); if (root.length) out.push(`runAsNonRoot != true (pod or ${many(root)} must set securityContext.runAsNonRoot=true)`);
  const zero = names((c) => (c.securityContext?.runAsUser ?? psc.runAsUser) === 0); if (zero.length) out.push(`runAsUser=0 (pod or ${many(zero)} must not set runAsUser=0)`);
  const sec = names((c) => !['RuntimeDefault', 'Localhost'].includes(c.securityContext?.seccompProfile?.type ?? psc.seccompProfile?.type)); if (sec.length) out.push(`seccompProfile (pod or ${many(sec)} must set securityContext.seccompProfile.type to "RuntimeDefault" or "Localhost")`);
  return out;
}
/** Every container with equal requests and limits for CPU and memory is Guaranteed, none with any is BestEffort. Init containers count too. */
function qosOf(sp: any): string {
  const l = [...(sp.initContainers ?? []), ...sp.containers], of = (c: any, x: string, r: string) => c.resources?.[x]?.[r]; if (!l.some((c) => ['requests', 'limits'].some((x) => ['cpu', 'memory'].some((r) => parseQuantity(of(c, x, r)) > 0)))) return 'BestEffort';
  return l.every((c) => ['cpu', 'memory'].every((r) => of(c, 'limits', r) !== undefined && parseQuantity(of(c, 'requests', r) ?? of(c, 'limits', r)) === parseQuantity(of(c, 'limits', r)))) ? 'Guaranteed' : 'Burstable';
}
function admitPod(w: World, o: any, k: KKind) {
  const sp = o.spec, ns = o.metadata.namespace, bad = (t: string) => new ApiErr('Forbidden', `pods "${o.metadata.name}" is forbidden: ${t}`);
  sp.serviceAccountName ??= 'default'; if (!get(w, 'serviceaccounts', ns, sp.serviceAccountName)) throw bad(`error looking up service account ${ns}/${sp.serviceAccountName}: serviceaccount "${sp.serviceAccountName}" not found`);
  const pc = sp.priorityClassName ? get(w, 'priorityclasses', null, sp.priorityClassName) : list(w, 'priorityclasses').find((c) => c.globalDefault); if (sp.priorityClassName && !pc) throw bad(`no PriorityClass with name ${sp.priorityClassName} was found`); sp.priority = pc?.value ?? 0; sp.preemptionPolicy = pc?.preemptionPolicy ?? 'PreemptLowerPriority'; if (pc) sp.priorityClassName = pc.metadata.name;
  const ranges = list(w, 'limitranges', ns).flatMap((lr) => (lr.spec?.limits ?? []).filter((l: any) => l.type === 'Container')), each = [...(sp.initContainers ?? []), ...sp.containers];
  for (const l of ranges) for (const c of each) for (const [what, from] of [['limits', l.default], ['requests', l.defaultRequest]] as const) for (const [r, v] of Object.entries(from ?? {})) if (c.resources?.[what]?.[r] === undefined && !(what === 'requests' && c.resources?.limits?.[r] !== undefined && c.resources.requests?.[r] !== undefined)) ((c.resources ??= {})[what] ??= {})[r] = v;
  const after: string[] = []; podProblems(sp, 'spec', after); if (after.length) throw invalid(o, after); // the defaults may not fit what was written
  for (const l of ranges) for (const c of each) {
    for (const [r, v] of Object.entries(l.max ?? {})) if (parseQuantity(c.resources?.limits?.[r]) > parseQuantity(v as string)) throw bad(`maximum ${r} usage per Container is ${v}, but limit is ${c.resources.limits[r]}`);
    for (const [r, v] of Object.entries(l.min ?? {})) if (parseQuantity(c.resources?.requests?.[r]) < parseQuantity(v as string)) throw bad(`minimum ${r} usage per Container is ${v}, but request is ${c.resources?.requests?.[r] ?? 0}`);
    for (const [r, v] of Object.entries(l.maxLimitRequestRatio ?? {})) { const q = parseQuantity(c.resources?.requests?.[r]), m = parseQuantity(c.resources?.limits?.[r]); if (!q || !m) throw bad(`${r} max limit to request ratio per Container is ${v}, but no ${m ? 'request' : 'limit'} is specified or ${m ? 'request' : 'limit'} is 0`); if (m / q > parseQuantity(v as string)) throw bad(`${r} max limit to request ratio per Container is ${v}, but provided ratio is ${(m / q).toFixed(6)}`); }
  }
  sp.tolerations ??= []; for (const key of ['node.kubernetes.io/not-ready', 'node.kubernetes.io/unreachable']) if (!sp.tolerations.some((t: any) => (t.key === key || (!t.key && t.operator === 'Exists')) && (!t.effect || t.effect === 'NoExecute'))) sp.tolerations.push({ key, operator: 'Exists', effect: 'NoExecute', tolerationSeconds: 300 });
  const lab = get(w, 'namespaces', null, ns)?.metadata.labels ?? {}, no = podSecurity(lab['pod-security.kubernetes.io/enforce'], sp); if (no.length) throw bad(`violates PodSecurity "${lab['pod-security.kubernetes.io/enforce']}:latest": ${no.join(', ')}`);
  o.status = { phase: 'Pending', qosClass: qosOf(sp) };
  quota(w, o, k);
}

// ── create, change, delete
export type By = { by?: string; ns?: string; dry?: boolean };
/** A warning the API server sends along, e.g. for a Deployment whose Pods the namespace will refuse. */
export function warnings(w: World, o: any): string[] {
  const sp = o.kind === 'Pod' ? o.spec : o.spec?.jobTemplate?.spec?.template?.spec ?? o.spec?.template?.spec; if (!sp || !o.metadata.namespace) return []; const lab = get(w, 'namespaces', null, o.metadata.namespace)?.metadata.labels ?? {};
  const level = lab['pod-security.kubernetes.io/warn'] ?? lab['pod-security.kubernetes.io/enforce'], no = podSecurity(level, sp); return no.length ? [`would violate PodSecurity "${level}:latest": ${no.join(', ')}`] : [];
}
const NEEDS_SPEC = ['Pod', 'Deployment', 'ReplicaSet', 'StatefulSet', 'DaemonSet', 'Job', 'CronJob'];
/** More would make the page slow, not the lesson better. */
const MOST_PODS = 200;
export function create(w: World, input: any, opt: By = {}): any {
  const o = structuredClone(input); if (!o?.kind || !o.apiVersion) throw new ApiErr('BadRequest', `error validating data: [${[!o?.apiVersion && 'apiVersion not set', !o?.kind && 'kind not set'].filter(Boolean).join(', ')}]`);
  const k = kindOf(w, o); if (!k) throw new ApiErr('NoMatch', `no matches for kind "${o.kind}" in version "${o.apiVersion}"`);
  o.metadata ??= {}; if (k.namespaced) o.metadata.namespace ??= opt.ns ?? 'default'; else delete o.metadata.namespace;
  shape(o); if (!o.metadata.name && o.metadata.generateName) o.metadata.name = o.metadata.generateName + suffix(w); if (!o.metadata.name) throw new ApiErr('Invalid', `The ${o.kind} "" is invalid: metadata.name: Required value: name or generateName is required`);
  if (k.namespaced) { const n = get(w, 'namespaces', null, o.metadata.namespace); if (!n) throw new ApiErr('NotFound', `namespaces "${o.metadata.namespace}" not found`); if (n.status?.phase === 'Terminating') throw new ApiErr('Forbidden', `${long(k)} "${o.metadata.name}" is forbidden: unable to create new content in namespace ${o.metadata.namespace} because it is being terminated`); }
  if (get(w, k.resource, o.metadata.namespace, o.metadata.name)) throw new ApiErr('AlreadyExists', `${long(k)} "${o.metadata.name}" already exists`);
  if (o.kind !== 'Node' && o.kind !== 'CustomResourceDefinition') delete o.status; if (NEEDS_SPEC.includes(o.kind) && !(o.spec && typeof o.spec === 'object')) throw invalid(o, ['spec: Required value']); if (o.kind === 'Pod' && (w.s.pods ?? []).length >= MOST_PODS) throw new ApiErr('Forbidden', `pods "${o.metadata.name}" is forbidden: [연습장] Pod는 ${MOST_PODS}개까지만 만듭니다`); fill(w, o); const bad = problems(w, o, k); if (bad.length) throw invalid(o, bad);
  if (k.resource === 'pods') admitPod(w, o, k); else if (k.namespaced) quota(w, o, k);
  if (opt.dry) return o;
  o.metadata.uid = `${hex(w, 8)}-${hex(w, 4)}-4${hex(w, 3)}-a${hex(w, 3)}-${hex(w, 12)}`; o.metadata.creationTimestamp = at(w.t); if (o.spec) o.metadata.generation = 1; touch(w, o); (w.s[k.resource] ??= []).push(o);
  if (o.kind === 'Namespace') { for (const x of [{ apiVersion: 'v1', kind: 'ServiceAccount', metadata: { name: 'default', namespace: o.metadata.name } }, { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: 'kube-root-ca.crt', namespace: o.metadata.name }, data: { 'ca.crt': '-----BEGIN CERTIFICATE-----\n(연습장)\n-----END CERTIFICATE-----\n' } }]) create(w, x, { by: 'ctl' }); }
  if (o.kind === 'PersistentVolumeClaim') { o.metadata.finalizers = ['kubernetes.io/pvc-protection']; o.status = { phase: 'Pending' }; } if (o.kind === 'PersistentVolume') { o.metadata.finalizers = ['kubernetes.io/pv-protection']; o.status = { phase: 'Available' }; }
  if (o.kind === 'CustomResourceDefinition') { setCond(w, o, 'NamesAccepted', true, 'NoConflicts'); setCond(w, o, 'Established', true, 'InitialNamesAccepted'); }
  return o;
}
/** A copy of plain values. The practice cluster is nothing else, and structuredClone costs about three times as much for it. */
export function copy<T>(x: T): T { if (typeof x !== 'object' || x === null) return x; if (Array.isArray(x)) { const l = new Array(x.length); for (let i = 0; i < x.length; i++) l[i] = copy(x[i]); return l as T; } const o: any = {}; for (const k in x) o[k] = copy(x[k]); return o; }
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const sorted = (x: any): any => (Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x);
const FROZEN: Record<string, [string, (o: any) => unknown][]> = {
  Deployment: [['spec.selector', (o) => o.spec.selector]], ReplicaSet: [['spec.selector', (o) => o.spec.selector]], DaemonSet: [['spec.selector', (o) => o.spec.selector]], Job: [['spec.template', (o) => o.spec.template], ['spec.completions', (o) => o.spec.completions]], Service: [['spec.clusterIPs[0]', (o) => (o.spec.type === 'ExternalName' ? undefined : o.spec.clusterIP)]],
  StorageClass: [['provisioner', (o) => o.provisioner], ['parameters', (o) => o.parameters], ['reclaimPolicy', (o) => o.reclaimPolicy], ['volumeBindingMode', (o) => o.volumeBindingMode]], PriorityClass: [['value', (o) => o.value]],
};
/** Puts `next` in the place of `old`. Returns whether anything changed. */
export function change(w: World, old: any, input: any, opt: By = {}): boolean {
  const next = structuredClone(input), k = kindOf(w, old)!; if (next.metadata.name !== old.metadata.name) throw new ApiErr('BadRequest', `the name of the object (${next.metadata.name}) does not match the name on the URL (${old.metadata.name})`);
  shape(next); for (const f of ['uid', 'creationTimestamp', 'resourceVersion', 'generation', 'namespace', 'deletionTimestamp', 'ownerReferences', 'finalizers']) if (old.metadata[f] !== undefined && (next.metadata[f] === undefined || !['ownerReferences', 'finalizers'].includes(f))) next.metadata[f] = old.metadata[f];
  if (old.status !== undefined && opt.by !== 'ctl') next.status = structuredClone(old.status); if (next.kind === 'Service' && next.spec.type !== 'ExternalName' && !next.spec.clusterIP) next.spec.clusterIP = old.spec.clusterIP;
  if (next.kind === 'Pod') for (const f of ['priority', 'priorityClassName', 'preemptionPolicy', 'serviceAccountName', 'nodeName']) if (next.spec[f] === undefined && old.spec[f] !== undefined) next.spec[f] = old.spec[f];
  fill(w, next); if (same(old, next)) return false;
  const bad: string[] = [];
  for (const [path, f] of FROZEN[old.kind] ?? []) if (!same(f(old), f(next))) bad.push(`${path}: Invalid value: ${JSON.stringify(f(next))}: field is immutable`);
  if (/RoleBinding$/.test(old.kind) && !same(old.roleRef, next.roleRef)) bad.push(`roleRef: Invalid value: ${JSON.stringify(next.roleRef)}: cannot change roleRef`);
  if (['ConfigMap', 'Secret'].includes(old.kind) && old.immutable && (!same(old.data, next.data) || !next.immutable)) bad.push('data: Forbidden: field is immutable when `immutable` is set');
  if (old.kind === 'Secret' && old.type !== next.type) bad.push('type: Invalid value: null: field is immutable');
  if (old.kind === 'Pod') { const strip = (o: any) => { const s = structuredClone(o.spec); for (const c of [...s.containers, ...(s.initContainers ?? [])]) delete c.image; delete s.tolerations; delete s.activeDeadlineSeconds; delete s.schedulingGates; return s; }, gates = (o: any) => (o.spec.schedulingGates ?? []).map((g: any) => g.name); if (!same(strip(old), strip(next)) || gates(next).some((g: string) => !gates(old).includes(g))) bad.push('spec: Forbidden: pod updates may not change fields other than `spec.containers[*].image`,`spec.initContainers[*].image`,`spec.activeDeadlineSeconds`,`spec.tolerations` (only additions to existing tolerations),`spec.terminationGracePeriodSeconds` (allow it to be set to 1 if it was previously negative),`spec.schedulingGates` (only deletions of existing scheduling gates),`spec.nodeSelector` (only additions, and only while the pod has scheduling gates),`spec.affinity.nodeAffinity` (only while the pod has scheduling gates)'); }
  if (old.kind === 'StatefulSet') { const strip = (o: any) => { const { replicas: _r, template: _t, updateStrategy: _u, minReadySeconds: _m, persistentVolumeClaimRetentionPolicy: _p, revisionHistoryLimit: _h, ordinals: _o, ...s } = o.spec; return s; }; if (!same(strip(old), strip(next))) bad.push("spec: Forbidden: updates to statefulset spec for fields other than 'replicas', 'ordinals', 'template', 'updateStrategy', 'revisionHistoryLimit', 'persistentVolumeClaimRetentionPolicy' and 'minReadySeconds' are forbidden"); }
  if (old.kind === 'PersistentVolumeClaim') {
    const [a, b] = [old, next].map((o) => parseQuantity(o.spec.resources?.requests?.storage)), strip = (o: any) => { const { resources: _r, volumeName, ...s } = o.spec; return { ...s, volumeName: old.spec.volumeName ? volumeName : undefined }; };
    if (!same(strip(old), strip(next))) bad.push('spec: Forbidden: spec is immutable after creation except resources.requests and volumeAttributesClassName for bound claims'); else if (b < a) bad.push(`spec.resources.requests.storage: Forbidden: field can not be less than status.capacity`);
    else if (b > a && !get(w, 'storageclasses', null, old.spec.storageClassName ?? '')?.allowVolumeExpansion) throw new ApiErr('Forbidden', `persistentvolumeclaims "${old.metadata.name}" is forbidden: only dynamically provisioned pvc can be resized and the storageclass that provisions the pvc must support resize`);
  }
  bad.push(...problems(w, next, k)); if (bad.length) throw invalid(next, bad); if (opt.dry) return true;
  if (!same(old.spec, next.spec)) next.metadata.generation = (old.metadata.generation ?? 1) + 1; touch(w, next); for (const f of Object.keys(old)) delete old[f]; Object.assign(old, next); return true;
}
/** Really gone, with everything that it owned. */
export function drop(w: World, res: string, o: any, orphan = false) {
  w.s[res] = (w.s[res] ?? []).filter((x) => x !== o); if (res === 'pods') delete w.rt[o.metadata.uid];
  if (orphan) { for (const l of Object.values(w.s)) for (const x of l) if (owner(x)?.uid === o.metadata.uid) delete x.metadata.ownerReferences; return; }
  for (const [r, l] of Object.entries(w.s)) for (const x of [...l]) if ((x.metadata.ownerReferences ?? []).some((q: any) => q.uid === o.metadata.uid)) remove(w, r, x);
  if (res === 'namespaces') for (const [r, l] of Object.entries(w.s)) for (const x of [...l]) if (x.metadata.namespace === o.metadata.name) drop(w, r, x);
  if (res === 'customresourcedefinitions') delete w.s[o.spec.names.plural];
}
export function remove(w: World, res: string, o: any, opt: { grace?: number; orphan?: boolean } = {}) {
  if (res === 'pods') {
    const grace = opt.grace ?? o.spec.terminationGracePeriodSeconds ?? 30; if (!o.spec.nodeName || grace === 0 || (dead(o) && opt.grace === undefined)) return drop(w, res, o);
    if (o.metadata.deletionTimestamp) return; o.metadata.deletionGracePeriodSeconds = grace; o.metadata.deletionTimestamp = at(w.t + grace); touch(w, o); say(w, 'Normal', 'Killing', o, `Stopping container ${o.spec.containers[0].name}`, 'kubelet'); return;
  }
  if (res === 'namespaces' || o.metadata.finalizers?.length) { if (!o.metadata.deletionTimestamp) { o.metadata.deletionTimestamp = at(w.t); touch(w, o); } if (res === 'namespaces') { o.status = { phase: 'Terminating' }; for (const [r, l] of Object.entries(w.s)) for (const x of [...l]) if (x.metadata.namespace === o.metadata.name) remove(w, r, x); } return; }
  drop(w, res, o, opt.orphan);
}
export const sameValue = same;
