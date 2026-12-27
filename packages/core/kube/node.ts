// The kubelet of each node: static Pods, volumes, images, containers one after the other, probes, restarts, and what it reports about its Pods.
import YAML from 'yaml';
import { parseQuantity } from '../podstatus.ts';
import { at, ApiErr, cond, copy, create, CP, drop, get, hash, list, say, secondsOf, setCond, touch, apiUp, sumOf, type CR, type World } from './world.ts';
import { appOf, ctxOf, exec, fullName, inside, listening, planOf, portOf, respond, trim, userOf, type Ctx } from './apps.ts';
import { claimOf, fieldOf, secretText } from './files.ts';
import { compile, start, step, Unsupported } from './sh.ts';
import { nodeIp } from './net.ts';
import { nodeFits, resourcesOf } from './control.ts';

const PULL = 2, BACKOFF = [5, 10, 20, 40]; // real: 10 s, doubled up to 5 minutes
const fresh = (t: number): CR => ({ st: 'wait', why: 'ContainerCreating', at: t, n: 0, until: 0, started: false, ready: false, ok: 0, bad: 0, live: 0, env: {}, sub: {}, files: {}, log: [], prev: null, mem: 0, cpu: 0 });
const parsed = new Map<string, any>(); // the same files are read every second
const yaml = (t: string) => { if (!parsed.has(t)) { if (parsed.size > 60) parsed.clear(); parsed.set(t, YAML.parse(t)); } return copy(parsed.get(t)); };
const mib = (q: any) => parseQuantity(q) / 2 ** 20;
export const all = (pod: any) => [...(pod.spec.initContainers ?? []).map((c: any) => ({ c, init: true, side: c.restartPolicy === 'Always' })), ...pod.spec.containers.map((c: any) => ({ c, init: false, side: false }))];

/** The variables that tell a container where the Services of its namespace are. Only those that exist when it starts. */
function linksTo(s: any): Record<string, string> {
  const up = (t: string) => t.toUpperCase().replaceAll('-', '_'), n = up(s.metadata.name), ip = s.spec.clusterIP, ps = s.spec.ports ?? [], o: Record<string, string> = { [`${n}_SERVICE_HOST`]: ip, [`${n}_SERVICE_PORT`]: String(ps[0]?.port) };
  ps.forEach((p: any, i: number) => { const proto = p.protocol ?? 'TCP', url = `${proto.toLowerCase()}://${ip}:${p.port}`, k = `${n}_PORT_${p.port}_${proto}`; if (p.name) o[`${n}_SERVICE_PORT_${up(p.name)}`] = String(p.port); if (!i) o[`${n}_PORT`] = url; Object.assign(o, { [k]: url, [`${k}_PROTO`]: proto.toLowerCase(), [`${k}_PORT`]: String(p.port), [`${k}_ADDR`]: ip }); }); return o;
}
/** $(NAME) as the kubelet reads it: what is not known stays, and $$ is one $. */
export const expand = (t: string, env: Record<string, string>) => t.replace(/\$(\$|\(([^)]*)\))/g, (m, a, n) => (a === '$' ? '$' : env[n] ?? m));
/** The environment that a container gets, or the reason why it cannot be started. */
/** What $(NAME) in command and args may stand for. PATH and HOSTNAME come from the image and the runtime, so the kubelet does not know them. */
const given = (env: Record<string, string>, c: any) => Object.fromEntries(Object.entries(env).filter(([k]) => !['PATH', 'HOSTNAME'].includes(k) || (c.env ?? []).some((e: any) => e.name === k)));
export function envOf(w: World, pod: any, c: any): { env: Record<string, string> } | { why: string } {
  const env: Record<string, string> = { PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', HOSTNAME: pod.spec.hostname ?? pod.metadata.name, KUBERNETES_SERVICE_HOST: '10.96.0.1', KUBERNETES_SERVICE_PORT: '443' }, ns = pod.metadata.namespace, links: Record<string, string> = {};
  for (const s of [...list(w, 'services', 'default').filter((x) => x.metadata.name === 'kubernetes'), ...(pod.spec.enableServiceLinks === false ? [] : list(w, 'services', ns))]) if (s.spec.clusterIP && s.spec.clusterIP !== 'None') Object.assign(links, linksTo(s));
  const read = (kind: 'configmaps' | 'secrets', name: string) => { const o = get(w, kind, ns, name); return o ? (kind === 'secrets' ? secretText(o) : o.data ?? {}) : null; };
  for (const f of c.envFrom ?? []) { const [kind, r] = f.configMapRef ? ['configmaps', f.configMapRef] as const : ['secrets', f.secretRef] as const, d = read(kind, r?.name); if (!d) { if (r?.optional) continue; return { why: `${kind.slice(0, -1)} "${r?.name}" not found` }; } for (const [k, v] of Object.entries(d)) env[(f.prefix ?? '') + k] = String(v); }
  for (const e of c.env ?? []) {
    const v = e.valueFrom; if (!v) { env[e.name] = expand(String(e.value ?? ''), { ...links, ...env }); continue; }
    if (v.fieldRef) { env[e.name] = fieldOf(pod, v.fieldRef.fieldPath, w); continue; } if (v.resourceFieldRef) { const [what, r] = v.resourceFieldRef.resource.split('.'), q = c.resources?.[what]?.[r]; env[e.name] = r === 'cpu' ? String(Math.ceil(parseQuantity(q))) : String(parseQuantity(q)); continue; }
    const [kind, r] = v.configMapKeyRef ? ['configmaps', v.configMapKeyRef] as const : ['secrets', v.secretKeyRef] as const, d = read(kind, r?.name); if (!d) { if (r?.optional) continue; return { why: `${kind.slice(0, -1)} "${r?.name}" not found` }; } if (d[r.key] === undefined) { if (r.optional) continue; return { why: `couldn't find key ${r.key} in ${kind === 'configmaps' ? 'ConfigMap' : 'Secret'} ${ns}/${r.name}` }; } env[e.name] = String(d[r.key]);
  }
  return { env: { ...links, ...env } };
}
/** What keeps the volumes of a Pod from being mounted. */
function volumeTrouble(w: World, pod: any): string | null {
  const ns = pod.metadata.namespace, no = (v: any, t: string) => `MountVolume.SetUp failed for volume "${v.name}" : ${t}`;
  for (const v of pod.spec.volumes ?? []) {
    for (const [kind, name, o] of [['configmap', v.configMap?.name, v.configMap], ['secret', v.secret?.secretName, v.secret], ...(v.projected?.sources ?? []).flatMap((s: any) => [['configmap', s.configMap?.name, s.configMap], ['secret', s.secret?.name, s.secret]])] as const) { if (!name) continue; const x = get(w, `${kind}s`, ns, name); if (!x) { if (o.optional) continue; return no(v, `${kind} "${name}" not found`); } for (const i of o.items ?? []) if (x.data?.[i.key] === undefined && !o.optional) return no(v, `references non-existent ${kind} key: ${i.key}`); }
    if (v.persistentVolumeClaim) { const c = claimOf(w, pod, v), pv = c?.spec.volumeName && get(w, 'persistentvolumes', null, c.spec.volumeName); if (!pv) return no(v, `persistentvolumeclaim "${v.persistentVolumeClaim.claimName}" not found`); const other = pv.spec.accessModes?.[0]; if (['ReadWriteOnce', 'ReadWriteOncePod'].includes(other) && c.spec.accessModes.every((m: string) => m === other) && !pv.spec.hostPath && !pv.spec.local) { const p = list(w, 'pods', ns).find((x) => x !== pod && x.status?.phase === 'Running' && (x.spec.volumes ?? []).some((y: any) => y.persistentVolumeClaim?.claimName === v.persistentVolumeClaim.claimName) && (other === 'ReadWriteOncePod' || x.spec.nodeName !== pod.spec.nodeName)); if (p) return `Multi-Attach error for volume "${pv.metadata.name}" Volume is already used by pod(s) ${p.metadata.name}`; } }
    if (v.hostPath?.type === 'File' && w.hosts[pod.spec.nodeName].files[v.hostPath.path] === undefined) return no(v, `hostPath type check failed: ${v.hostPath.path} is not a file`); if (v.hostPath?.type === 'Directory' && !Object.keys(w.hosts[pod.spec.nodeName].files).some((f) => f.startsWith(`${v.hostPath.path}/`))) return no(v, `hostPath type check failed: ${v.hostPath.path} is not a directory`);
  }
  return null;
}
const put = (cr: CR, text: string) => { cr.log.push(...text.replace(/\n$/, '').split('\n')); trim(cr); };
function ended(w: World, cr: CR, code: number, why?: string) {
  const reason = why ?? (code ? 'Error' : 'Completed'); cr.last = { why: reason, code, at: w.t, from: cr.at }; cr.st = 'done'; cr.why = reason; cr.code = code; cr.ready = cr.started = false; cr.live = cr.ok = cr.bad = 0; delete cr.place;
}
/** Told to stop: a server ends well, a shell that only sleeps has to be killed. */
const stopped = (w: World, c: any, cr: CR) => { const kind = appOf(c.image)?.app.bin && !cr.place; ended(w, cr, kind ? 0 : 137, kind ? 'Completed' : 'Error'); };
/** Waiting for its next try; the pause grows. */
function again(w: World, pod: any, c: any, cr: CR) {
  const pause = BACKOFF[Math.min(cr.n, BACKOFF.length - 1)]; if (w.t - (cr.last?.from ?? 0) > 600) cr.n = 0;
  if (w.t - cr.last!.at < pause) { if (cr.st === 'done' && w.t > cr.last!.at) { cr.st = 'wait'; cr.why = 'CrashLoopBackOff'; cr.msg = `back-off ${pause}s restarting failed container=${c.name} pod=${pod.metadata.name}_${pod.metadata.namespace}(${pod.metadata.uid})`; say(w, 'Warning', 'BackOff', pod, `Back-off restarting failed container ${c.name} in pod ${pod.metadata.name}_${pod.metadata.namespace}(${pod.metadata.uid})`, 'kubelet'); } return; }
  cr.n++; cr.prev = cr.log; cr.log = []; cr.files = {}; cr.sub = {}; launch(w, pod, c, cr);
}
/** Registries that answer. Any other name leads nowhere from the practice cluster. */
const REGISTRIES = /^(docker\.io|quay\.io|ghcr\.io|gcr\.io|registry\.k8s\.io|mcr\.microsoft\.com|public\.ecr\.aws|registry\.kac\.local)$/;
/** Image, settings, user, program: the first that does not work is what the Pod shows. */
function launch(w: World, pod: any, c: any, cr: CR) {
  const host = w.hosts[pod.spec.nodeName], found = appOf(c.image), wait = (why: string, msg: string) => { cr.st = 'wait'; cr.why = why; cr.msg = msg; };
  const repo = c.image.replace(/@.*$/, '').replace(/:[^/:]*$/, ''), path = /[.:]|^localhost\//.test(repo.split('/')[0]) ? repo.split('/').slice(1).join('/') : repo;
  if (/[A-Z]/.test(path) || !path) { const m = `Failed to apply default image tag "${c.image}": couldn't parse image name "${c.image}": invalid reference format${path ? `: repository name (${repo.includes('/') ? path : `library/${path}`}) must be lowercase` : ''}`; if (cr.why !== 'InvalidImageName') say(w, 'Warning', 'InspectFailed', pod, m, 'kubelet'); wait('InvalidImageName', m); say(w, 'Warning', 'Failed', pod, 'Error: InvalidImageName', 'kubelet'); return; }
  if (!host.images.includes(c.image) || (c.imagePullPolicy === 'Always' && cr.pulling === undefined)) {
    if (c.imagePullPolicy === 'Never') { wait('ErrImageNeverPull', `Container image "${c.image}" is not present with pull policy of Never`); say(w, 'Warning', 'ErrImageNeverPull', pod, cr.msg!, 'kubelet'); return; }
    if (cr.until > w.t) return; if (cr.pulling === undefined || cr.why === 'ImagePullBackOff') { cr.pulling = w.t; cr.why = cr.why === 'ImagePullBackOff' ? cr.why : 'ContainerCreating'; say(w, 'Normal', 'Pulling', pod, `Pulling image "${c.image}"`, 'kubelet'); if (cr.why === 'ImagePullBackOff') cr.why = 'ErrImagePull'; return; } if (w.t - cr.pulling < PULL) return;
    if (!found) { const full = fullName(c.image), first = cr.why !== 'ErrImagePull', host = full.split('/')[0], lost = !REGISTRIES.test(host); cr.msg = `failed to pull and unpack image "${full}": failed to resolve reference "${full}": ${lost ? `failed to do request: Head "https://${host}/v2/${full.slice(host.length + 1).replace(/:([^:]*)$/, '/manifests/$1')}": dial tcp: lookup ${host}: no such host` : `${full}: not found`}`; say(w, 'Warning', 'Failed', pod, `Failed to pull image "${c.image}": rpc error: code = ${lost ? 'Unknown' : 'NotFound'} desc = ${cr.msg}`, 'kubelet'); say(w, 'Warning', 'Failed', pod, 'Error: ErrImagePull', 'kubelet'); if (first) { cr.why = 'ErrImagePull'; cr.pulling = w.t - PULL + 1; } else { cr.why = 'ImagePullBackOff'; cr.msg = `Back-off pulling image "${c.image}": ErrImagePull: ${cr.msg}`; cr.until = w.t + 15; say(w, 'Normal', 'BackOff', pod, `Back-off pulling image "${c.image}"`, 'kubelet'); say(w, 'Warning', 'Failed', pod, 'Error: ImagePullBackOff', 'kubelet'); } return; }
    if (!host.images.includes(c.image)) host.images.push(c.image); say(w, 'Normal', 'Pulled', pod, `Successfully pulled image "${c.image}" in ${PULL}s`, 'kubelet');
  } else if (cr.pulling === undefined) { cr.pulling = 0; say(w, 'Normal', 'Pulled', pod, `Container image "${c.image}" already present on machine`, 'kubelet'); }
  if (!found) return wait('ErrImagePull', 'image is not in the practice registry');
  const e = envOf(w, pod, c); if ('why' in e) { wait('CreateContainerConfigError', e.why); say(w, 'Warning', 'Failed', pod, `Error: ${e.why}`, 'kubelet'); return; }
  const x: Ctx = { w, pod, c, cr, tag: found.tag }; if ((c.securityContext?.runAsNonRoot ?? pod.spec.securityContext?.runAsNonRoot) && userOf(x) === 0) { const m = `container has runAsNonRoot and image will run as root (pod: "${pod.metadata.name}_${pod.metadata.namespace}(${pod.metadata.uid})", container: ${c.name})`; wait('CreateContainerConfigError', m); say(w, 'Warning', 'Failed', pod, `Error: ${m}`, 'kubelet'); return; }
  cr.env = e.env; const plan = planOf(c, found.app, given(e.env, c)); say(w, 'Normal', 'Created', pod, `Created container: ${c.name}`, 'kubelet'); cr.at = w.t; cr.mem = found.app.mem ?? 1; delete cr.msg;
  if ('missing' in plan) { const m = `failed to create containerd task: failed to create shim task: OCI runtime create failed: runc create failed: unable to start container process: error during container init: exec: "${plan.missing}": executable file not found in $PATH`; say(w, 'Warning', 'Failed', pod, `Error: ${m}`, 'kubelet'); ended(w, cr, 128, 'StartError'); cr.last!.msg = m; return; }
  for (const m of c.volumeMounts ?? []) if (m.subPath) { const v = pod.spec.volumes.find((y: any) => y.name === m.name); if (v?.configMap || v?.secret) inside(x).read(m.mountPath); }
  cr.st = 'run'; delete cr.why; cr.started = !c.startupProbe; cr.ready = false; say(w, 'Normal', 'Started', pod, `Started container ${c.name}`, 'kubelet');
  if ('script' in plan) cr.place = start(); else if ('done' in plan) cr.place = { ...start(), ip: 0, vars: { '#end': '1' } };
}
/** etcd that starts on a restored folder brings the objects of that snapshot back. */
function restored(w: World, pod: any) {
  const dir = (pod.spec.volumes ?? []).find((v: any) => v.name === 'etcd-data')?.hostPath?.path, id = /^etcd-snapshot:(-?\d+):/.exec(w.hosts[pod.spec.nodeName].files[`${dir}/member/snap/db`] ?? '')?.[1], was = id && w.vols[`etcd:${id}`]?.s;
  if (was && w.vars['#etcd'] !== `${dir}:${id}`) { w.vars['#etcd'] = `${dir}:${id}`; w.s = JSON.parse(was); }
}
/** One second in the life of a running container. */
function live(w: World, pod: any, c: any, cr: CR) {
  const app = appOf(c.image)!.app, x = ctxOf(w, pod, c)!, plan = planOf(c, app, given(cr.env ?? {}, c)), age = w.t - cr.at; w.hits[pod.metadata.uid] ??= 0;
  if (cr.place) {
    if (cr.place.vars['#end']) return ended(w, cr, 0); if (!cr.place.hang && cr.place.wake <= w.t && 'script' in plan) {
      try { const steps = compile(plan.script), e = inside(x); for (let n = 0; n < 40; n++) { const r = step(steps, cr.place, e); if (r.out) put(cr, r.out); if (r.done) return ended(w, cr, r.exit ?? 0); if (r.hang) break; if (r.sleep) { cr.place.wake = w.t + r.sleep; break; } if (n === 39) cr.place.wake = w.t + 1; } }
      catch (e) { if (!(e instanceof Unsupported)) throw e; put(cr, `[연습장] 이 스크립트를 흉내 내지 못합니다: ${e.message}`); return ended(w, cr, 2); }
    }
    if (cr.place.hang && !cr.place.vars['#serve'] && 'script' in plan) { const f = /tail\s+(?:-n\s*\S+\s+)?-[fF]\s+(?:-n\s*\S+\s+)?(\S+)/.exec(plan.script)?.[1]?.replace(/'/g, ''), t = f && inside(x).read(f); if (t) { const seen = +(cr.place.vars['#seen'] ?? 0), l = t.trimEnd().split('\n'); const from = l.length < seen ? 0 : Math.max(seen, cr.log.length ? 0 : l.length - 10); if (l.length > from) put(cr, l.slice(from).join('\n')); cr.place.vars['#seen'] = String(l.length); } }
  } else { const wait = app.slow?.(x.tag) ?? 0, port = app.port; if (age === Math.max(1, wait)) { const no = app.needs?.(x); if (!no && app.name === 'etcd') restored(w, pod); if (no) { put(cr, no); return ended(w, cr, 1); } put(cr, (app.hello ?? []).map((l) => (port ? l.replace(`:${port}`, `:${portOf(x)}`) : l)).join('\n')); } }
  const words = [...(c.command ?? []), ...(c.args ?? [])], vm = words[words.indexOf('--vm-bytes') + 1]; if (words.includes('--vm-bytes')) cr.mem = parseInt(vm) * (/g/i.test(vm) ? 1024 : 1); else cr.mem += app.leak?.(x.tag) ?? 0;
  const limit = c.resources?.limits?.memory; if (limit !== undefined && cr.mem > mib(limit)) { say(w, 'Warning', 'OOMKilling', get(w, 'nodes', null, pod.spec.nodeName), `Memory cgroup out of memory: Killed process (${c.name})`, 'kernel-monitor'); return ended(w, cr, 137, 'OOMKilled'); }
  const cap = parseQuantity(c.resources?.limits?.cpu) * 1000 || Infinity; cr.cpu = Math.min(cap, words.includes('--cpu') ? 1000 * (parseInt(words[words.indexOf('--cpu') + 1]) || 1) : 1 + (w.hits[pod.metadata.uid] ?? 0) * 30 + (w.load[`${pod.metadata.namespace}/${pod.metadata.labels?.app}`] ?? 0) / Math.max(1, list(w, 'pods', pod.metadata.namespace).filter((p) => p.metadata.labels?.app === pod.metadata.labels?.app && cond(p, 'Ready')?.status === 'True').length));
  // probes: startup first, then readiness and liveness
  const probe = (p: any, kind: string): boolean | null => {
    const since = age - (p.initialDelaySeconds ?? 0); if (since < 1 || (since - 1) % (p.periodSeconds ?? 10)) return null; const ip = pod.status?.podIP, port = (q: any) => (typeof q === 'number' ? q : (c.ports ?? []).find((y: any) => y.name === q)?.containerPort ?? +q); let bad: string | null = null;
    if (p.httpGet) { const n = port(p.httpGet.port), path = p.httpGet.path ?? '/', url = `http://${ip}:${n}${path}`; if (!listening(w, pod, n)) bad = `Get "${url}": dial tcp ${ip}:${n}: connect: connection refused`; else { const r = respond(w, pod, n, path), code = r?.code ?? 0; if (r) cr.log.pop(); if (code >= 400 || !r) bad = r ? `HTTP probe failed with statuscode: ${code}` : `Get "${url}": EOF`; } }
    else if (p.tcpSocket) { const n = port(p.tcpSocket.port); if (!listening(w, pod, n)) bad = `dial tcp ${ip}:${n}: connect: connection refused`; } else if (p.exec) { const r = exec(x, p.exec.command ?? []); if (r.rc) bad = r.out.trim() || `command failed with exit code ${r.rc}`; }
    if (bad) say(w, 'Warning', 'Unhealthy', pod, `${kind} probe failed: ${bad}`, 'kubelet'); return !bad;
  };
  const restart = (kind: string) => { say(w, 'Normal', 'Killing', pod, `Container ${c.name} failed ${kind} probe, will be restarted`, 'kubelet'); ended(w, cr, app.bin && !cr.place ? 0 : 137, app.bin && !cr.place ? 'Completed' : 'Error'); };
  if (c.startupProbe && !cr.started) { const r = probe(c.startupProbe, 'Startup'); if (r) cr.started = true; else if (r === false && ++cr.live >= (c.startupProbe.failureThreshold ?? 3)) return restart('startup'); if (!cr.started) return; cr.live = 0; }
  if (!c.readinessProbe) cr.ready = true; else { const r = probe(c.readinessProbe, 'Readiness'); if (r) { cr.bad = 0; if (++cr.ok >= (c.readinessProbe.successThreshold ?? 1)) cr.ready = true; } else if (r === false) { cr.ok = 0; if (++cr.bad >= (c.readinessProbe.failureThreshold ?? 3)) cr.ready = false; } }
  if (c.livenessProbe) { const r = probe(c.livenessProbe, 'Liveness'); if (r) cr.live = 0; else if (r === false && ++cr.live >= (c.livenessProbe.failureThreshold ?? 3)) return restart('liveness'); }
}
/** What kubectl shows of the containers. */
function report(w: World, pod: any) {
  const rt = w.rt[pod.metadata.uid] ?? {}, st = copy(pod.status ?? {}), had = JSON.stringify(st); const one = ({ c }: any) => { const cr = rt[c.name] ?? { ...fresh(w.t), why: 'PodInitializing' }; const term = (l: any) => ({ terminated: { exitCode: l.code, reason: l.why, startedAt: at(l.from), finishedAt: at(l.at), ...(l.msg ? { message: l.msg } : {}) } });
    return { name: c.name, image: c.image, ready: (pod.spec.initContainers ?? []).includes(c) && c.restartPolicy !== 'Always' ? cr.st === 'done' && cr.code === 0 : cr.ready, started: cr.st === 'run' && cr.started, restartCount: cr.n, state: cr.st === 'run' ? { running: { startedAt: at(cr.at) } } : cr.st === 'done' ? term(cr.last) : { waiting: { reason: cr.why, ...(cr.msg ? { message: cr.msg } : {}) } }, ...(cr.last && cr.st !== 'done' ? { lastState: term(cr.last) } : { lastState: {} }), ...(cr.st === 'run' ? { containerID: `containerd://${hash([pod.metadata.uid, c.name, cr.n])}` } : {}) }; };
  const l = all(pod), inits = l.filter((y) => y.init), apps = l.filter((y) => !y.init); if (inits.length) st.initContainerStatuses = inits.map(one); st.containerStatuses = apps.map(one);
  const ini = inits.every(({ c, side }) => (side ? (rt[c.name]?.started && rt[c.name]?.st === 'run') || apps.some((a) => rt[a.c.name]?.last || rt[a.c.name]?.st === 'run') : rt[c.name]?.st === 'done' && rt[c.name].code === 0)); const crs = apps.map(({ c }) => rt[c.name]), policy = pod.spec.restartPolicy;
  const over = ini && crs.every((r) => r?.st === 'done') && (policy === 'Never' || (policy === 'OnFailure' && crs.every((r) => r!.code === 0))), badInit = policy === 'Never' && inits.some(({ c, side }) => !side && rt[c.name]?.st === 'done' && rt[c.name].code !== 0);
  st.phase = badInit ? 'Failed' : over ? (crs.every((r) => r!.code === 0) ? 'Succeeded' : 'Failed') : ini && crs.some((r) => r && (r.st === 'run' || r.n > 0 || r.st === 'done' || r.last)) ? 'Running' : 'Pending';
  const ready = ini && !['Succeeded', 'Failed'].includes(st.phase) && crs.every((r) => r?.ready) && inits.every(({ c, side }) => !side || rt[c.name]?.ready), done = st.phase === 'Succeeded', names = apps.filter(({ c }) => !rt[c.name]?.ready).map(({ c }) => c.name).join(' '); const o = { ...pod, status: st };
  setCond(w, o, 'PodReadyToStartContainers', !!st.podIP); setCond(w, o, 'Initialized', ini, ini ? (done ? 'PodCompleted' : undefined) : 'ContainersNotInitialized', ini ? undefined : `containers with incomplete status: [${inits.filter(({ c, side }) => !side && !(rt[c.name]?.st === 'done' && rt[c.name].code === 0)).map(({ c }) => c.name).join(' ')}]`);
  for (const t of ['Ready', 'ContainersReady']) setCond(w, o, t, !!ready, ready ? undefined : done ? 'PodCompleted' : 'ContainersNotReady', ready || done ? undefined : `containers with unready status: [${names}]`); st.startTime ??= at(w.t);
  if (JSON.stringify(st) !== had) { pod.status = st; touch(w, pod); }
}
/** The kubelet looks once more before it takes a Pod: one that names its node (`nodeName`) never met the scheduler. Null when it is welcome. */
function refused(w: World, node: any, pod: any): { reason: string; message: string } | null {
  if (pod.metadata.annotations?.['kubernetes.io/config.source'] === 'file') return null; const no = (reason: string, t: string) => ({ reason, message: `Pod was rejected: ${t}` }), here = list(w, 'pods').filter((p) => p !== pod && p.spec.nodeName === node.metadata.name && !['Succeeded', 'Failed'].includes(p.status?.phase) && Object.keys(w.rt[p.metadata.uid] ?? {}).length), short = (r: string, need: number, used: number, has: number) => no(`OutOf${r}`, `Node didn't have enough resource: ${r}, requested: ${need}, used: ${used}, capacity: ${has}`), most = +(node.status.allocatable.pods ?? Infinity);
  if (here.length + 1 > most) return short('pods', 1, here.length, most);
  for (const r of resourcesOf(pod.spec)) { if (node.status.allocatable[r] === undefined) continue; const k = r === 'cpu' ? 1000 : 1, sum = (p: any) => Math.round(sumOf(p.spec, 'requests', r) * k), need = sum(pod), used = here.reduce((s, p) => s + sum(p), 0), has = Math.round(parseQuantity(node.status.allocatable[r]) * k); if (need > 0 && need > has - used) return short(r, need, used, has); }
  if (!nodeFits(pod.spec, node)) return no('NodeAffinity', "Predicate NodeAffinity failed: node(s) didn't match Pod's node affinity/selector"); return null;
}
function podIp(w: World, node: any): string { const net = node.spec.podCIDR.split('.').slice(0, 3).join('.'), used = new Set(list(w, 'pods').map((p) => p.status?.podIP)); for (let i = 0; i < 250; i++) { const k = `ip:${node.metadata.name}`; w.hits[k] = ((w.hits[k] ?? 9) + 1) % 250; const ip = `${net}.${w.hits[k] + 2}`; if (!used.has(ip)) return ip; } return `${net}.254`; }
function podOn(w: World, node: any, pod: any) {
  const uid = pod.metadata.uid, rt = (w.rt[uid] ??= {}), l = all(pod);
  if (pod.metadata.deletionTimestamp) {
    const began = secondsOf(pod.metadata.deletionTimestamp) - (pod.metadata.deletionGracePeriodSeconds ?? 30), pre = Math.max(0, ...l.map(({ c }) => c.lifecycle?.preStop?.sleep?.seconds ?? (/sleep (\d+)/.exec((c.lifecycle?.preStop?.exec?.command ?? []).join(' '))?.[1] ?? 0)).map(Number)), slow = l.some(({ c }) => rt[c.name]?.st === 'run' && rt[c.name].place && !rt[c.name].place!.vars['#serve']);
    if (w.t - began >= Math.min(pod.metadata.deletionGracePeriodSeconds ?? 30, pre + (slow ? 5 : 2))) return drop(w, 'pods', pod); for (const { c } of l) if (rt[c.name]?.st === 'run') rt[c.name].ready = pre > w.t - began; return report(w, pod);
  }
  if (['Succeeded', 'Failed'].includes(pod.status?.phase)) return;
  if (pod.spec.activeDeadlineSeconds && pod.status?.startTime && w.t - secondsOf(pod.status.startTime) > pod.spec.activeDeadlineSeconds) { for (const { c } of l) if (rt[c.name]?.st === 'run') stopped(w, c, rt[c.name]); report(w, pod); for (const t of ['Ready', 'ContainersReady']) setCond(w, pod, t, false, 'PodFailed'); pod.status.phase = 'Failed'; pod.status.reason = 'DeadlineExceeded'; pod.status.message = 'Pod was active on the node longer than the specified deadline'; touch(w, pod); return; }
  if (!pod.status?.podIP) {
    const no = Object.keys(rt).length ? null : refused(w, node, pod); if (no) { pod.status = { ...pod.status, phase: 'Failed', ...no, startTime: at(w.t) }; say(w, 'Warning', no.reason, pod, no.message.replace('Pod was rejected: ', ''), 'kubelet'); touch(w, pod); return; }
    for (const { c } of l) rt[c.name] ??= { ...fresh(w.t), why: pod.spec.initContainers?.length ? 'PodInitializing' : 'ContainerCreating' }; const v = volumeTrouble(w, pod); if (v) { say(w, 'Warning', v.startsWith('Multi') ? 'FailedAttachVolume' : 'FailedMount', pod, v, v.startsWith('Multi') ? 'attachdetach-controller' : 'kubelet'); return report(w, pod); }
    if (pod.spec.hostNetwork) pod.status.podIP = nodeIp(w, node.metadata.name); else { const cni = list(w, 'pods', 'kube-system').some((p) => p.metadata.labels?.['k8s-app'] === 'calico-node' && p.spec.nodeName === node.metadata.name && cond(p, 'Ready')?.status === 'True'); if (!cni) { say(w, 'Warning', 'FailedCreatePodSandBox', pod, 'Failed to create pod sandbox: rpc error: code = Unknown desc = failed to setup network for sandbox: plugin type="calico" failed (add): stat /var/lib/calico/nodename: no such file or directory: check that the calico/node container is running and has mounted /var/lib/calico/', 'kubelet'); return report(w, pod); } pod.status.podIP = podIp(w, node); }
    pod.status.podIPs = [{ ip: pod.status.podIP }]; pod.status.hostIP = nodeIp(w, node.metadata.name); touch(w, pod);
  }
  let open = true;
  for (const { c, init, side } of l) {
    const cr = (rt[c.name] ??= fresh(w.t)), policy = side ? 'Always' : init && pod.spec.restartPolicy === 'Always' ? 'OnFailure' : pod.spec.restartPolicy;
    if (cr.st === 'run') live(w, pod, c, cr); else if (open && cr.st === 'wait' && !cr.last) launch(w, pod, c, cr);
    else if (open && cr.last && !(init && !side && cr.st === 'done' && cr.code === 0) && (policy === 'Always' || (policy === 'OnFailure' && cr.last.code !== 0))) again(w, pod, c, cr);
    if (init && !(side ? cr.st === 'run' && cr.started : cr.st === 'done' && cr.code === 0)) open = false;
  }
  const main = l.filter((y) => !y.init).map(({ c }) => rt[c.name]); if (open && pod.spec.restartPolicy !== 'Always' && main.every((r) => r?.st === 'done' && (pod.spec.restartPolicy === 'Never' || r.code === 0))) for (const { c, side } of l) if (side && rt[c.name]?.st === 'run') stopped(w, c, rt[c.name]); // the work is done, so its helpers go
  report(w, pod);
}
/** Files in the manifest folder become Pods without the scheduler. The API server only gets a mirror of them. */
function staticPods(w: World, name: string) {
  const h = w.hosts[name], dir = /staticPodPath:\s*(\S+)/.exec(h.files['/var/lib/kubelet/config.yaml'] ?? '')?.[1]?.replace(/\/$/, ''); const want = new Map<string, any>();
  if (dir) for (const [p, text] of Object.entries(h.files)) if (p.startsWith(`${dir}/`) && /\.ya?ml$/.test(p) && !p.slice(dir.length + 1).includes('/')) { try { const o = yaml(text); if (o?.kind !== 'Pod' || !o.metadata?.name || !o.spec?.containers?.length) throw new Error('no Pod in the file'); want.set(`${o.metadata.name}-${name}`, { ...o, metadata: { ...o.metadata, name: `${o.metadata.name}-${name}`, namespace: o.metadata.namespace ?? 'default', annotations: { ...o.metadata.annotations, 'kubernetes.io/config.hash': hash(text), 'kubernetes.io/config.mirror': hash(text), 'kubernetes.io/config.source': 'file' }, ownerReferences: [{ apiVersion: 'v1', kind: 'Node', name, uid: name, controller: true }] }, spec: { ...o.spec, nodeName: name, priorityClassName: undefined } }); } catch (e: any) { note(h, w, `E kubelet: "Could not process manifest file" err="${p}: couldn't parse as pod(${String(e.message).split('\n')[0]}), please check config file"`); } }
  for (const p of list(w, 'pods').filter((x) => x.metadata.annotations?.['kubernetes.io/config.source'] === 'file' && x.spec.nodeName === name)) { const n = want.get(p.metadata.name); if (!n || n.metadata.annotations['kubernetes.io/config.hash'] !== p.metadata.annotations['kubernetes.io/config.hash']) drop(w, 'pods', p); else want.delete(p.metadata.name); }
  for (const o of want.values()) { delete o.spec.priorityClassName; try { create(w, o, { by: 'kubelet' }); } catch (e) { if (!(e instanceof ApiErr)) throw e; note(h, w, `E kubelet: "Failed creating a mirror pod" err="${e.message.split('\n')[0]}"`); } }
}
export const note = (h: { journal: string[] }, w: World, line: string) => { const t = at(w.t).slice(11, 19); if (h.journal.at(-1)?.slice(9) !== line) h.journal.push(`${t} ${line}`); if (h.journal.length > 60) h.journal.splice(0, 20); };
/** Why the kubelet of a machine cannot run, or null. */
export function kubeletTrouble(w: World, name: string): string | null {
  const h = w.hosts[name], c = h.files['/var/lib/kubelet/config.yaml']; if (c === undefined) return 'failed to load kubelet config file, path: /var/lib/kubelet/config.yaml, error: open /var/lib/kubelet/config.yaml: no such file or directory'; let o: any; try { o = yaml(c); } catch { return 'failed to load kubelet config file, path: /var/lib/kubelet/config.yaml, error: failed to decode'; }
  const ca = o?.authentication?.x509?.clientCAFile; if (ca && h.files[ca] === undefined) return `failed to construct kubelet dependencies: unable to load client CA file ${ca}: open ${ca}: no such file or directory`; if (h.files['/etc/kubernetes/kubelet.conf'] === undefined) return 'unable to load bootstrap kubeconfig: stat /etc/kubernetes/bootstrap-kubelet.conf: no such file or directory'; return null;
}
export function kubelets(w: World) {
  for (const node of [...list(w, 'nodes')]) {
    const name = node.metadata.name, h = w.hosts[name]; if (!h) continue; const bad = h.kubelet ? kubeletTrouble(w, name) : null; if (bad) note(h, w, `E kubelet: "command failed" err="${bad}"`); if (!h.kubelet || bad) continue;
    if (!h.runtime) { note(h, w, 'E kubelet: "Container runtime network not ready" / "Skipping pod synchronization" err="container runtime is down"'); if (apiUp(w)) { h.beat = w.t; setCond(w, node, 'Ready', false, 'KubeletNotReady', 'container runtime is down'); } continue; }
    staticPods(w, name); if (apiUp(w)) { h.beat = w.t; if (cond(node, 'Ready')?.status !== 'True') { setCond(w, node, 'Ready', true, 'KubeletReady', 'kubelet is posting ready status'); touch(w, node); say(w, 'Normal', 'NodeReady', node, `Node ${name} status is now: NodeReady`, 'kubelet'); } } else note(h, w, `E kubelet: "Unable to register node with API server" err="Post https://${nodeIp(w, CP)}:6443/api/v1/nodes: dial tcp ${nodeIp(w, CP)}:6443: connect: connection refused"`);
    for (const p of [...list(w, 'pods')]) if (p.spec.nodeName === name) podOn(w, node, p);
  }
}
