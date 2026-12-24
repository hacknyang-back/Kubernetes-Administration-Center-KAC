// Fetch many lists in parallel, resolved through discovery. Lists we cannot read (403, not installed)
// are omitted and reported, so the graph never claims an object is "missing" when it was just unreadable.
import { kget, kreq, KubeError, perCluster } from './kube.ts';
import { discover, resourcePath } from './discovery.ts';
import { normalizeEvent, type KEvent } from '../../../packages/core/events.ts';

export type Snap = { s: Record<string, any[]>; unavailable: Record<string, string>; events: KEvent[] };

/** Find the served version of a resource (by group+plural) via discovery. */
export async function findResource(group: string, resource: string) {
  const d = await discover();
  return d.resources.find((r) => r.group === group && r.resource === resource) ?? null;
}

const GROUP: Record<string, string> = {
  nodes: '', namespaces: '', pods: '', services: '', configmaps: '', secrets: '', serviceaccounts: '', persistentvolumeclaims: '', persistentvolumes: '',
  deployments: 'apps', replicasets: 'apps', statefulsets: 'apps', daemonsets: 'apps', jobs: 'batch', cronjobs: 'batch',
  endpointslices: 'discovery.k8s.io', ingresses: 'networking.k8s.io', ingressclasses: 'networking.k8s.io', networkpolicies: 'networking.k8s.io', servicecidrs: 'networking.k8s.io',
  storageclasses: 'storage.k8s.io', roles: 'rbac.authorization.k8s.io', clusterroles: 'rbac.authorization.k8s.io', rolebindings: 'rbac.authorization.k8s.io', clusterrolebindings: 'rbac.authorization.k8s.io',
  horizontalpodautoscalers: 'autoscaling', poddisruptionbudgets: 'policy', gateways: 'gateway.networking.k8s.io', httproutes: 'gateway.networking.k8s.io', gatewayclasses: 'gateway.networking.k8s.io',
  leases: 'coordination.k8s.io',
};

/** Only the names of these matter for relations. The API server is asked for metadata alone, so no value of a Secret reaches KAC here. */
const NAMES_ONLY = new Set(['secrets', 'configmaps']);
export const METADATA = 'application/json;as=PartialObjectMetadataList;g=meta.k8s.io;v=v1,application/json';

// One page asks several questions at once (the map: network and diagnosis). Lists that are being read at that moment are read once.
const reading = perCluster<Map<string, Promise<any[]>>>();
function readList(path: string, namesOnly: boolean): Promise<any[]> {
  const now = reading.get() ?? new Map<string, Promise<any[]>>(); reading.set(now);
  let p = now.get(path);
  if (!p) { p = kreq({ path, accept: namesOnly ? METADATA : undefined }).then((r) => (r.data.items as any[]).map((x) => (namesOnly ? { ...x, data: undefined, stringData: undefined, binaryData: undefined } : x))).finally(() => now.delete(path)); now.set(path, p); }
  return p;
}

export async function snapshot(keys: string[], ns?: string | null): Promise<Snap> {
  const s: Record<string, any[]> = {}; const unavailable: Record<string, string> = {}; const errors: unknown[] = [];
  const { failed } = await discover();
  await Promise.all(keys.map(async (k) => {
    const r = await findResource(GROUP[k] ?? '', k);
    if (!r) { unavailable[k] = failed.includes(GROUP[k]) ? 'error' : 'not_served'; return; }
    try {
      s[k] = await readList(resourcePath(r, r.namespaced ? ns : null), NAMES_ONLY.has(k));
    } catch (e: any) { errors.push(e); unavailable[k] = e instanceof KubeError ? e.kind : 'error'; }
  }));
  if (errors.length && !Object.keys(s).length) throw errors[0]; // nothing could be read: that is an error, not an empty cluster
  const events = await listEvents(ns, unavailable);
  return { s, unavailable, events };
}

// Events seen while KAC is connected are kept (memory) so diagnosis survives the 1h --event-ttl.
// shortcut: in-memory only, lost on restart; persist to DATA if operators need longer history.
const kept = perCluster<Map<string, KEvent & { retained?: boolean }>>();
/** A refused list throws, or is noted in `unavailable` when the caller can go on without events. */
export async function listEvents(ns?: string | null, unavailable?: Record<string, string>): Promise<(KEvent & { retained?: boolean })[]> {
  let items: any[] = [];
  try { items = (await kget(ns ? `/apis/events.k8s.io/v1/namespaces/${encodeURIComponent(ns)}/events` : '/apis/events.k8s.io/v1/events')).items; }
  catch { try { items = (await kget(ns ? `/api/v1/namespaces/${encodeURIComponent(ns)}/events` : '/api/v1/events')).items; } catch (e: any) { if (!unavailable) throw e; unavailable.events = e instanceof KubeError ? e.kind : 'error'; } }
  const seen = kept.get() ?? new Map<string, KEvent & { retained?: boolean }>(); kept.set(seen);
  const live = new Set<string>();
  for (const e of items) { const n = normalizeEvent(e); live.add(n.uid); seen.set(n.uid, n); }
  if (seen.size > 5000) for (const k of [...seen.keys()].slice(0, seen.size - 5000)) seen.delete(k);
  return [...seen.values()].filter((e) => !ns || e.namespace === ns).map((e) => (live.has(e.uid) ? e : { ...e, retained: true }));
}
