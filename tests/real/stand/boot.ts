// Stands in for packages/core/kube/boot.ts, desk.ts and net.ts when the answers of KAC are played on the real cluster (see play.ts).
// `w` is then a photograph of the real cluster in the shape the checks know: the checks are the ones of the product, only what they look at is real.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseAllDocuments } from 'yaml';
import type { Scene } from '../../../packages/core/kube/boot.ts';
import type { World } from '../../../packages/core/kube/world.ts';
import { onlyKind, toPractice, toReal } from '../ground.ts';

export type { Scene };
const HOME = '/home/student', NODE: Record<string, string> = { 'cp-1': 'kac-control-plane', 'worker-1': 'kac-worker', 'worker-2': 'kac-worker2', 'worker-3': 'kac-worker3' };
export const place = { home: '', conf: '', at: 'desk', cwd: '' }; let started = Date.now();
const sh = (file: string, args: string[], o: any = {}) => spawnSync(file, args, { encoding: 'utf8', maxBuffer: 256e6, timeout: 240_000, env: { ...process.env, XDG_CONFIG_HOME: '', XDG_CACHE_HOME: '', XDG_DATA_HOME: '', HOME: place.home, KUBECONFIG: place.conf, KUBE_EDITOR: 'true', PATH: process.env.PATH }, ...o });
const must = (file: string, args: string[], o: any = {}) => { const r = sh(file, args, o); if (r.status) throw new Error(`${file} ${args.join(' ').slice(0, 200)}: ${r.stderr}${r.stdout}`); return r.stdout; };
const json = (...a: string[]) => JSON.parse(must('kubectl', [...a, '-o', 'json']));
const KINDS = ['pods', 'services', 'deployments', 'replicasets', 'statefulsets', 'daemonsets', 'jobs', 'cronjobs', 'configmaps', 'secrets', 'serviceaccounts', 'persistentvolumeclaims', 'persistentvolumes', 'storageclasses', 'nodes', 'namespaces', 'networkpolicies', 'ingresses', 'ingressclasses', 'endpointslices', 'roles', 'rolebindings', 'clusterroles', 'clusterrolebindings', 'horizontalpodautoscalers', 'poddisruptionbudgets', 'resourcequotas', 'limitranges', 'priorityclasses', 'customresourcedefinitions'], MORE = ['gateways', 'httproutes', 'gatewayclasses', 'volumesnapshots', 'volumesnapshotclasses', 'cats'];
const GONE = ['pods', 'deployments', 'statefulsets', 'daemonsets', 'replicasets', 'jobs', 'cronjobs', 'services', 'configmaps', 'secrets', 'serviceaccounts', 'persistentvolumeclaims', 'networkpolicies', 'ingresses', 'horizontalpodautoscalers', 'poddisruptionbudgets', 'resourcequotas', 'limitranges', 'roles', 'rolebindings'], WIDE = ['namespaces', 'persistentvolumes', 'storageclasses', 'clusterroles', 'clusterrolebindings', 'priorityclasses', 'customresourcedefinitions'];

let first: { wide: Record<string, Set<string>>; nodes: any[]; dns: string; /** what the add-ons put into the namespace "default" (the CSI driver lives there) */ own: Set<string> } | null = null;
const mine = (o: any) => o.metadata.namespace === 'default' && [o, ...(o.metadata.ownerReferences ?? [])].some((x: any) => first!.own.has(`${x.kind}/${x.metadata?.name ?? x.name}`));
/** What the cluster looked like before the first answer, so that each one starts from the same place. */
function photograph() {
  if (first) return; onlyKind(); place.conf = join(mkdtempSync(join(tmpdir(), 'kac-play-')), 'config'); writeFileSync(place.conf, execFileSync('kubectl', ['config', 'view', '--raw', '--minify'], { encoding: 'utf8' }), { mode: 0o600 });
  const strip = (o: any) => ({ apiVersion: o.apiVersion, kind: o.kind, metadata: { name: o.metadata.name, namespace: o.metadata.namespace, labels: o.metadata.labels }, ...(o.data ? { data: o.data } : { spec: o.spec }) });
  first = { own: new Set(json('get', GONE.join(','), '-n', 'default').items.filter((o: any) => !['kubernetes', 'default', 'kube-root-ca.crt'].includes(o.metadata.name)).map((o: any) => `${o.kind}/${o.metadata.name}`)), wide: Object.fromEntries(WIDE.map((k) => [k, new Set<string>(json('get', k).items.map((o: any) => o.metadata.name))])), nodes: json('get', 'nodes').items, dns: JSON.stringify({ apiVersion: 'v1', kind: 'List', items: [strip(json('get', 'cm', 'coredns', '-n', 'kube-system')), strip(json('get', 'deploy', 'coredns', '-n', 'kube-system'))] }) };
  for (const n of Object.values(NODE)) sh('docker', ['exec', n, 'sh', '-c', 'mkdir -p /root/kac && cp -a /var/lib/kubelet/config.yaml /root/kac/ && if [ -d /etc/kubernetes/manifests ]; then cp -a /etc/kubernetes/manifests /root/kac/; fi']);
}
const running = (n: string) => sh('docker', ['exec', NODE[n], 'systemctl', 'is-active', 'kubelet']).stdout.trim() === 'active';
export function clean() {
  photograph(); place.at = 'desk'; place.cwd = '';
  for (const [n, d] of Object.entries(NODE)) sh('docker', ['exec', d, 'sh', '-c', `for f in /etc/kubernetes/manifests/*; do [ -e "$f" ] && [ ! -e "/root/kac/manifests/$(basename "$f")" ] && rm -f "$f"; done; for f in config.yaml; do cmp -s /root/kac/$f /var/lib/kubelet/$f || { cp -a /root/kac/$f /var/lib/kubelet/$f; systemctl restart kubelet; }; done; for f in /root/kac/manifests/*; do [ -e "$f" ] && { cmp -s "$f" "/etc/kubernetes/manifests/$(basename "$f")" || cp -a "$f" /etc/kubernetes/manifests/; }; done; ${n === 'worker-3' ? '' : 'systemctl is-active -q kubelet || systemctl enable --now kubelet'}`]);
  for (let i = 0; i < 60 && sh('kubectl', ['get', '--raw', '/readyz']).status; i++) sh('sleep', ['2']);
  for (const r of JSON.parse(sh('helm', ['list', '-A', '-o', 'json']).stdout || '[]')) sh('helm', ['uninstall', r.name, '-n', r.namespace]);
  for (const p of json('get', 'pods', '-n', 'default').items) if (!mine(p)) sh('kubectl', ['delete', 'pod', p.metadata.name, '-n', 'default', '--force', '--grace-period=0']);
  for (const k of WIDE) for (const o of json('get', k).items) if (!first!.wide[k].has(o.metadata.name) && !/^pvc-/.test(o.metadata.name)) { if (k === 'namespaces') sh('kubectl', ['delete', 'pods', '--all', '-n', o.metadata.name, '--force', '--grace-period=0']); sh('kubectl', ['delete', k, o.metadata.name, '--timeout=90s']); }
  for (const k of [...GONE, ...(first!.wide.customresourcedefinitions.has('gateways.gateway.networking.k8s.io') ? ['gateways', 'httproutes'] : []), ...(first!.wide.customresourcedefinitions.has('volumesnapshots.snapshot.storage.k8s.io') ? ['volumesnapshots'] : [])]) for (const o of json('get', k, '-n', 'default').items) if (!mine(o) && !['kubernetes', 'default', 'kube-root-ca.crt'].includes(o.metadata.name)) sh('kubectl', ['delete', k, o.metadata.name, '-n', 'default', '--timeout=90s']);
  sh('kubectl', ['replace', '-f', '-'], { input: first!.dns }); sh('kubectl', ['delete', 'events', '--all', '-n', 'default', '--timeout=90s']);
  for (const n of json('get', 'nodes').items) { const was = first!.nodes.find((x) => x.metadata.name === n.metadata.name); if (!was) continue; const labels: any = { ...was.metadata.labels }; for (const k of Object.keys(n.metadata.labels)) if (!(k in labels)) labels[k] = null; sh('kubectl', ['patch', 'node', n.metadata.name, '--type=merge', '-p', JSON.stringify({ metadata: { labels }, spec: { unschedulable: null, taints: was.spec.taints ?? null } })]); }
}
/** The third worker is only there for the scenes that ask for three. */
function workers(want: number) {
  const have = json('get', 'nodes').items.map((n: any) => n.metadata.name), third = NODE['worker-3']; if (sh('docker', ['inspect', third]).status) { if (want > 2) throw new Error('NOT RUN: this cluster has two workers'); return; }
  if (want > 2 && !have.includes(third)) { must('docker', ['exec', third, 'systemctl', 'start', 'kubelet']); for (let i = 0; i < 60 && sh('kubectl', ['wait', '--for=condition=Ready', `node/${third}`, '--timeout=5s']).status; i++) sh('sleep', ['2']); sh('kubectl', ['label', 'node', third, 'topology.kubernetes.io/zone=zone-a', '--overwrite']); }
  if (want <= 2 && have.includes(third)) { must('docker', ['exec', third, 'systemctl', 'stop', 'kubelet']); must('kubectl', ['delete', 'node', third]); sh('sleep', ['5']); }
}
const paths = (d: string, at = ''): string[] => readdirSync(join(d, at), { withFileTypes: true }).flatMap((e) => (e.name.startsWith('.') ? [] : e.isDirectory() ? paths(d, join(at, e.name)) : [join(at, e.name)]));

export function refresh(w: World) {
  const have = [...KINDS, ...MORE.filter((k) => w.s.customresourcedefinitions?.some((c) => c.metadata.name.startsWith(`${k}.`)))], text = sh('kubectl', ['get', have.join(','), '-A', '-o', 'json']); if (text.status && !text.stdout) return; // the API server may be down on purpose
  const s: Record<string, any[]> = Object.fromEntries(have.map((k) => [k, []])), by = new Map<string, string>(); for (const k of have) by.set(k, k); let all: any[]; try { all = JSON.parse(toPractice(text.stdout).replaceAll('hostpath.csi.k8s.io', 'csi.kac.local')).items; } catch { return; }
  const plural = (o: any) => { const x = o.kind.toLowerCase(); return have.find((k) => k === `${x}s` || k === `${x}es` || k === x.replace(/y$/, 'ies')); }; for (const o of all) { const k = plural(o); if (k && !mine(o)) s[k].push(o); }
  w.s = s; w.t = Math.round((Date.now() - started) / 1000); w.events = (JSON.parse(toPractice(sh('kubectl', ['get', 'events', '-A', '-o', 'json']).stdout || '{"items":[]}')).items) as any;
  w.files = Object.fromEntries(paths(place.home).map((f) => [`${HOME}/${f}`, toPractice(readFileSync(join(place.home, f), 'utf8'))])); // what the student wrote down has the names of kind's nodes
  w.vars['#helm'] = JSON.stringify(Object.fromEntries((JSON.parse(sh('helm', ['repo', 'list', '-o', 'json']).stdout || '[]') as any[]).map((r) => [r.name, r.url])));
  w.releases = (JSON.parse(sh('helm', ['list', '-A', '-a', '-o', 'json']).stdout || '[]') as any[]).flatMap((r) => (JSON.parse(sh('helm', ['history', r.name, '-n', r.namespace, '-o', 'json']).stdout || '[]') as any[]).map((h) => ({ ...r, ...h, ns: r.namespace, rev: +h.revision, chart: String(h.chart).replace(/-\d[\w.+-]*$/, ''), manifest: toPractice(sh('helm', ['get', 'manifest', r.name, '-n', r.namespace, '--revision', String(h.revision)]).stdout) }))); // one entry for each revision, as the practice cluster keeps them
  for (const n of ['cp-1', 'worker-1', 'worker-2']) w.hosts[n] = { ...w.hosts[n], kubelet: running(n), enabled: sh('docker', ['exec', NODE[n], 'systemctl', 'is-enabled', 'kubelet']).stdout.trim() === 'enabled' };
  w.vols = {}; for (const p of s.pods) for (const v of p.spec.volumes ?? []) { const claim = v.persistentVolumeClaim && s.persistentvolumeclaims.find((c) => c.metadata.namespace === p.metadata.namespace && c.metadata.name === v.persistentVolumeClaim.claimName), m = p.spec.containers[0].volumeMounts?.find((x: any) => x.name === v.name); if (claim?.spec.volumeName && m && p.status.containerStatuses?.[0]?.state?.running) w.vols[`p:${claim.spec.volumeName}`] = Object.fromEntries(sh('kubectl', ['exec', '-n', p.metadata.namespace, p.metadata.name, '--', 'ls', m.mountPath]).stdout.split('\n').filter(Boolean).map((f) => [`/${f}`, ''])) as any; }
}
export const pause = (n: number) => { sh('sleep', [String(n)]); };
export function second(w: World) { pause(1); refresh(w); }
export function pass(w: World, n: number) { pause(n); refresh(w); }
export function putDocs(_w: World, text: string, ns?: string) { // an object that names its own namespace goes there, as in the practice cluster
  for (const own of [false, true]) { const part = parseAllDocuments(swap(text)).map((d) => d.toJS()).filter((o) => o && !!o.metadata?.namespace === own).map((o) => JSON.stringify(o)).join('\n---\n'); if (part) must('kubectl', ['apply', ...(ns && !own ? ['-n', ns] : []), '-f', '-'], { input: part }); }
}
/** Names that belong to the practice cluster, in the words of this one. */
export const swap = (t: string) => { let o = toReal(t).replaceAll('csi.kac.local', 'hostpath.csi.k8s.io').replaceAll('https://charts.kac.local/stable', 'http://127.0.0.1:8879').replaceAll('registry.k8s.io/kube-scheduler:v1.83.0', 'registry.k8s.io/kube-scheduler:v1.83.0'); for (const n of first?.nodes ?? []) { const i = Object.values(NODE).indexOf(n.metadata.name), ip = n.status.addresses.find((a: any) => a.type === 'InternalIP')?.address; if (i >= 0 && ip) o = o.replaceAll(`192.168.56.${10 + i}`, ip); } return o; };
export function createWorld(o: Scene = {}): World {
  const ns = o.ns ?? 'default', w = { v: 1, t: 0, seed: o.seed ?? 1, n: 0, rv: 0, s: {}, events: [], rt: {}, vols: {}, hosts: {}, files: {}, ns, at: 'desk', root: false, did: [], hits: {}, load: {}, vars: {}, cwd: HOME, charts: {}, releases: [], version: 'v1.38.0' } as unknown as World;
  clean(); workers(o.workers ?? 2); for (const what of first!.own.has('StatefulSet/csi-hostpathplugin') ? ['sts/csi-hostpathplugin -n default', 'deploy/metrics-server -n kube-system'] : []) sh('kubectl', ['rollout', 'status', ...what.split(' '), '--timeout=180s']); if (place.home) rmSync(place.home, { recursive: true, force: true }); place.home = mkdtempSync(join(tmpdir(), 'kac-home-')); started = Date.now();
  if (o.charts && Object.keys(o.charts).length) charts(o.charts);
  for (const [f, t] of Object.entries(o.files ?? {})) { const p = join(place.home, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); }
  must('kubectl', ['config', 'set-context', '--current', `--namespace=${ns}`]); refresh(w); if (o.setup) { for (const d of o.setup.split(/\n---\n/)) if (/"?kind"?: ?"?Namespace"?/.test(d)) putDocs(w, d); putDocs(w, o.setup, ns); }
  settle(w, 120); if (o.then) { o.then(w); pass(w, (o.after ?? 0) + 5); const off = Object.entries(NODE).filter(([n]) => n !== 'worker-3' && !running(n)).map(([, d]) => d); if (off.length) { sh('kubectl', ['wait', '--for=condition=Ready=Unknown', ...off.map((n) => `node/${n}`), '--timeout=120s']); refresh(w); } } if (o.settle && o.settle > 20) pass(w, o.settle); return w;
}
/** Until every Pod is ready or has shown that it will not be. */
function settle(w: World, max: number) { let calm = 0, was = ''; for (let i = 0; i < max && calm < 4; i += 3) { pause(2); refresh(w); const now = JSON.stringify(w.s.pods.map((p) => [p.metadata.name, p.status.phase, p.status.containerStatuses?.map((c: any) => [c.ready, c.state?.waiting?.reason])])), ready = w.s.pods.every((p) => p.status.phase === 'Succeeded' || p.status.containerStatuses?.every((c: any) => c.ready)); calm = now === was ? calm + (ready ? 2 : 0.4) : 0; was = now; } }
let server = false;
function charts(all: Record<string, any>) {
  const d = '/tmp/kac-charts'; mkdirSync(d, { recursive: true }); for (const f of readdirSync(d)) rmSync(join(d, f), { recursive: true, force: true });
  for (const versions of Object.values(all)) for (const c of versions as any[]) { const src = join(mkdtempSync(join(tmpdir(), 'kac-chart-')), c.name); for (const [f, t] of Object.entries(c.files as Record<string, string>)) { const p = join(src, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); } must('helm', ['package', src, '-d', d]); }
  must('helm', ['repo', 'index', d, '--url', 'http://127.0.0.1:8879']); if (!server) { server = true; sh('bash', ['-c', `cd ${d} && (nohup python3 -m http.server 8879 --bind 127.0.0.1 > /dev/null 2>&1 &)`]); pause(1); }
}
export { must, NODE, sh, existsSync };
