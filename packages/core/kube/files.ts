// The files a container sees: its own layer, and volumes over it. ConfigMap and Secret volumes follow the object (at once here; up to about a minute in a real cluster),
// except where one file is mounted with subPath — that stays as it was when the container started, as in a real cluster.
import { get, unb64, type World } from './world.ts';
import { TOKEN_DIR, type Ctx } from './apps.ts';

type Mounted = { path: string; files: () => Record<string, string>; put: ((rel: string, text: string | null, add: boolean) => void) | null };
export const claimOf = (w: World, pod: any, v: any) => get(w, 'persistentvolumeclaims', pod.metadata.namespace, v.persistentVolumeClaim.claimName);
const pick = (all: Record<string, string>, items?: { key: string; path: string }[]) => (items ? Object.fromEntries(items.filter((i) => all[i.key] !== undefined).map((i) => [i.path, all[i.key]])) : all);
export const secretText = (s: any): Record<string, string> => Object.fromEntries(Object.entries(s?.data ?? {}).map(([k, v]) => [k, unb64(String(v))]));
export const tokenOf = (w: World, ns: string, sa: string) => `kac.${ns}.${sa}.${(get(w, 'serviceaccounts', ns, sa)?.metadata.uid ?? '').slice(0, 8)}`;
export const tokenMounted = (w: World, pod: any) => pod.spec.automountServiceAccountToken ?? get(w, 'serviceaccounts', pod.metadata.namespace, pod.spec.serviceAccountName)?.automountServiceAccountToken ?? true;
function volume(w: World, pod: any, v: any): { files: () => Record<string, string>; put: Mounted['put'] } | null {
  const ns = pod.metadata.namespace, store = (id: string) => ({ files: () => w.vols[id] ?? {}, put: (rel: string, t: string | null, add: boolean) => { const f = (w.vols[id] ??= {}); if (t === null) delete f[rel]; else f[rel] = ((add ? f[rel] ?? '' : '') + t).slice(-8000); } });
  if (v.emptyDir) return store(`e:${pod.metadata.uid}/${v.name}`); if (v.persistentVolumeClaim) { const c = claimOf(w, pod, v); return c?.spec.volumeName ? store(`p:${c.spec.volumeName}`) : null; }
  if (v.configMap) return { files: () => pick(get(w, 'configmaps', ns, v.configMap.name)?.data ?? {}, v.configMap.items), put: null }; if (v.secret) return { files: () => pick(secretText(get(w, 'secrets', ns, v.secret.secretName)), v.secret.items), put: null };
  if (v.hostPath) { const at = `${v.hostPath.path.replace(/\/$/, '')}/`, h = w.hosts[pod.spec.nodeName]; return { files: () => Object.fromEntries(Object.entries(h?.files ?? {}).filter(([p]) => p.startsWith(at)).map(([p, t]) => [p.slice(at.length), t])), put: (rel, t, add) => { if (!h) return; if (t === null) delete h.files[at + rel]; else h.files[at + rel] = (add ? h.files[at + rel] ?? '' : '') + t; } }; }
  if (v.projected) return { files: () => Object.assign({}, ...(v.projected.sources ?? []).map((s: any) => (s.configMap ? pick(get(w, 'configmaps', ns, s.configMap.name)?.data ?? {}, s.configMap.items) : s.secret ? pick(secretText(get(w, 'secrets', ns, s.secret.name)), s.secret.items) : s.serviceAccountToken ? { [s.serviceAccountToken.path]: tokenOf(w, ns, pod.spec.serviceAccountName) } : s.downwardAPI ? down(pod, s.downwardAPI.items) : {}))), put: null };
  if (v.downwardAPI) return { files: () => down(pod, v.downwardAPI.items), put: null }; return store(`e:${pod.metadata.uid}/${v.name}`);
}
export const fieldOf = (pod: any, path: string, w?: World): string => { const m = /^metadata\.(labels|annotations)\['(.+)'\]$/.exec(path); if (m) return pod.metadata[m[1]]?.[m[2]] ?? ''; if (/^metadata\.(labels|annotations)$/.test(path)) return Object.entries(pod.metadata[path.slice(9)] ?? {}).map(([k, v]) => `${k}="${v}"`).join('\n'); if (path === 'status.hostIP') return (w && (get(w, 'nodes', null, pod.spec.nodeName)?.status?.addresses?.[0]?.address)) || ''; return String(path.split('.').reduce((o: any, k) => o?.[k], pod) ?? ''); };
const down = (pod: any, items: any[] = []) => Object.fromEntries(items.map((i) => [i.path, i.fieldRef ? fieldOf(pod, i.fieldRef.fieldPath) : '']));
/** The deepest volume over a path. */
export function mountAt(x: Ctx, path: string): (Mounted & { sub?: string; ro: boolean }) | null {
  let best: (Mounted & { sub?: string; ro: boolean }) | null = null;
  for (const m of x.c.volumeMounts ?? []) { const p = m.mountPath.replace(/\/$/, ''); if ((path === p || path.startsWith(`${p}/`)) && (!best || p.length > best.path.length)) { const v = (x.pod.spec.volumes ?? []).find((y: any) => y.name === m.name), f = v && volume(x.w, x.pod, v); if (f) best = { path: p, ...f, sub: m.subPath, ro: !!m.readOnly }; } }
  if (!best && path.startsWith(TOKEN_DIR) && tokenMounted(x.w, x.pod)) { const ns = x.pod.metadata.namespace; return { path: TOKEN_DIR, ro: true, put: null, files: () => ({ token: tokenOf(x.w, ns, x.pod.spec.serviceAccountName), namespace: ns, 'ca.crt': get(x.w, 'configmaps', ns, 'kube-root-ca.crt')?.data?.['ca.crt'] ?? '' }) }; }
  return best;
}
export function readFile(x: Ctx, path: string): string | null {
  const m = mountAt(x, path); if (m) { if (m.sub !== undefined) { const id = `${m.path}|${path}`; if (x.cr.sub[id] !== undefined) return x.cr.sub[id]; const rel = [m.sub, path.slice(m.path.length + 1)].filter(Boolean).join('/'); const t = m.files()[rel] ?? null; if (t !== null && !m.put) x.cr.sub[id] = t; return t; } return m.files()[path.slice(m.path.length + 1)] ?? null; }
  if (x.cr.files[path] !== undefined) return x.cr.files[path];
  if (path === '/etc/resolv.conf') return `search ${x.pod.metadata.namespace}.svc.cluster.local svc.cluster.local cluster.local\nnameserver 10.96.0.10\noptions ndots:5\n`; if (path === '/etc/hostname') return `${x.pod.metadata.name}\n`; if (path === '/etc/hosts') return `127.0.0.1\tlocalhost\n${x.pod.status?.podIP ?? ''}\t${x.pod.metadata.name}\n`; return null;
}
export function writeFile(x: Ctx, path: string, text: string | null, add: boolean): string | null {
  if (path === '/dev/null') return null; const no = (t: string) => `sh: can't create ${path}: ${t}\n`, m = mountAt(x, path); if (m) { if (!m.put || m.ro) return no('Read-only file system'); m.put([m.sub, path.slice(m.path.length + 1)].filter(Boolean).join('/'), text && text.slice(-8000), add); return null; }
  if (x.c.securityContext?.readOnlyRootFilesystem) return no('Read-only file system'); if (text === null) delete x.cr.files[path]; else x.cr.files[path] = ((add ? x.cr.files[path] ?? '' : '') + text).slice(-8000); return null;
}
