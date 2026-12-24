// The images that the practice registry has, and how each program behaves: when it starts, what it needs, what it answers, how much memory it takes.
import type { CR, World } from './world.ts';
import { http, lookup, tcp } from './net.ts';
import { collect, compile, start, step, type Env, type Result } from './sh.ts';
import { mountAt, readFile, writeFile } from './files.ts';

export type App = {
  name: string; repo: string; tags: string[]; /** runs as this user when nothing else is said */ user?: number; mem?: number; /** MiB per tick */ leak?: (tag: string) => number; /** ticks until it listens */ slow?: (tag: string) => number;
  bin?: string; port?: number; tcp?: boolean; shell?: boolean; hello?: string[];
  /** checked when it starts; the text is its last word */
  needs?: (x: Ctx) => string | null; http?: (x: Ctx, path: string) => { code: number; body: string }; portOf?: (x: Ctx) => number; ongoing?: (x: Ctx) => string | null;
};
export type Ctx = { w: World; pod: any; c: any; cr: CR; tag: string };
const NGINX = '<!DOCTYPE html>\n<html>\n<head><title>Welcome to nginx!</title></head>\n<body><h1>Welcome to nginx!</h1></body>\n</html>\n';
const html = (x: Ctx, root: string, def: string) => (path: string) => { const f = readFile(x, `${root}${path === '/' ? '/index.html' : path}`); if (f !== null) return { code: 200, body: f }; const over = mountAt(x, `${root}/`); return path === '/' && !over ? { code: 200, body: def } : { code: path === '/' ? 403 : 404, body: `<html><title>${path === '/' ? '403 Forbidden' : '404 Not Found'}</title></html>\n` }; };
/** A program that needs its database: says why it cannot start, in the words of a Go program. */
function database(x: Ctx, who: string): string | null {
  const e = x.cr.env; for (const k of ['DB_HOST', 'DB_PASSWORD']) if (e.DB_HOST !== undefined || e.DB_REQUIRED === 'true') if (!e[k]) return `panic: required environment variable ${k} is not set`;
  if (!e.DB_HOST) return null; const port = +(e.DB_PORT ?? 5432), r = tcp(x.w, { pod: x.pod }, e.DB_HOST, port), at = `${e.DB_HOST}:${port}`;
  if (!r.ok) return r.err === 'dns' ? `${who}: cannot connect to database: dial tcp: lookup ${e.DB_HOST} on 10.96.0.10:53: ${r.slow ? 'read udp: i/o timeout' : 'no such host'}` : `${who}: cannot connect to database: dial tcp ${at}: ${r.err === 'refused' ? 'connect: connection refused' : 'i/o timeout'}`;
  const db: CR[] = Object.values((r.pod && x.w.rt[r.pod.metadata.uid]) ?? {}), want = db.find((c) => c.env.POSTGRES_PASSWORD !== undefined)?.env.POSTGRES_PASSWORD; return want !== undefined && want !== e.DB_PASSWORD ? `${who}: cannot connect to database: FATAL: password authentication failed for user "${e.DB_USER ?? 'postgres'}" (SQLSTATE 28P01)` : null;
}
const flag = (x: Ctx, name: string) => [...(x.c.command ?? []), ...(x.c.args ?? [])].find((a: string) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const hostFile = (x: Ctx, path: string) => x.w.hosts[x.pod.spec.nodeName]?.files[path] !== undefined;
const part = (name: string, port: number, needs: App['needs']): App => ({ name, repo: `registry.k8s.io/${name}`, tags: ['v1.37.4', 'v1.38.0', 'v1.38.1'], mem: 60, bin: name, port, needs, hello: [`Starting ${name}`] });
const conf = (x: Ctx) => { const f = flag(x, 'kubeconfig'); return f && !hostFile(x, f) ? `E command failed err="stat ${f}: no such file or directory"` : null; };
export const APPS: App[] = [
  { name: 'nginx', repo: 'nginx', tags: ['1.26', '1.27', '1.28', '1.29', 'stable', 'latest', '1.27-alpine', '1.28-alpine', '1.29-alpine'], mem: 8, bin: 'nginx', port: 80, shell: true, hello: ['/docker-entrypoint.sh: Configuration complete; ready for start up', 'nginx: start worker processes'], http: (x, p) => html(x, '/usr/share/nginx/html', NGINX)(p),
    portOf: (x) => { const m = /listen\s+(\d+)/.exec(readFile(x, '/etc/nginx/conf.d/default.conf') ?? ''); return m ? +m[1] : 80; }, needs: (x) => { const f = readFile(x, '/etc/nginx/conf.d/default.conf'); const bad = f && /^\s*(?!listen|server|location|root|index|return|proxy_pass|proxy_set_header|error_page|access_log|error_log|default_type|add_header|#|\}|$)([a-z_]+)/m.exec(f); return bad ? `nginx: [emerg] unknown directive "${bad[1]}" in /etc/nginx/conf.d/default.conf:${f!.slice(0, bad.index).split('\n').length}` : f && (f.match(/\{/g) ?? []).length !== (f.match(/\}/g) ?? []).length ? 'nginx: [emerg] unexpected end of file, expecting "}" in /etc/nginx/conf.d/default.conf' : null; } },
  { name: 'nginx-unprivileged', repo: 'nginxinc/nginx-unprivileged', tags: ['1.27', '1.28', '1.29'], user: 101, mem: 8, bin: 'nginx', port: 8080, shell: true, hello: ['nginx: start worker processes'], http: (x, p) => html(x, '/usr/share/nginx/html', NGINX)(p) },
  { name: 'httpd', repo: 'httpd', tags: ['2.4', 'latest', '2.4-alpine'], mem: 10, bin: 'httpd-foreground', port: 80, shell: true, hello: ["AH00094: Command line: 'httpd -D FOREGROUND'"], http: (x, p) => html(x, '/usr/local/apache2/htdocs', '<html><body><h1>It works!</h1></body></html>\n')(p) },
  { name: 'busybox', repo: 'busybox', tags: ['1.36', '1.37', 'latest', 'stable'], mem: 1, shell: true },
  { name: 'alpine', repo: 'alpine', tags: ['3.21', '3.22', '3.23', 'latest'], mem: 1, shell: true },
  { name: 'curl', repo: 'curlimages/curl', tags: ['8.12.1', '8.17.0', 'latest'], user: 100, mem: 2, shell: true },
  { name: 'redis', repo: 'redis', tags: ['7', '7.4', '8', '8-alpine', '7-alpine', 'latest'], mem: 12, bin: 'redis-server', port: 6379, tcp: true, shell: true, hello: ['* Ready to accept connections tcp'] },
  { name: 'postgres', repo: 'postgres', tags: ['16', '17', '18', '17-alpine', 'latest'], mem: 45, bin: 'postgres', port: 5432, tcp: true, shell: true, slow: () => 2, hello: ['LOG:  database system is ready to accept connections'], needs: (x) => (x.cr.env.POSTGRES_PASSWORD || x.cr.env.POSTGRES_HOST_AUTH_METHOD === 'trust' ? null : 'Error: Database is uninitialized and superuser password is not specified.\n       You must specify POSTGRES_PASSWORD to a non-empty value for the superuser.') },
  { name: 'stress', repo: 'polinux/stress', tags: ['1.0.4', 'latest'], mem: 1, bin: 'stress', shell: true, hello: ['stress: info: [1] dispatching hogs'] },
  // programs of the exercises. They exist only here.
  { name: 'shop-web', repo: 'registry.kac.local/shop-web', tags: ['1.0', '1.1', '2.0'], user: 1000, mem: 40, bin: '/app/shop-web', port: 8080, shell: true, hello: ['shop-web: listening on :8080'], http: (x, p) => (p === '/healthz' ? { code: 200, body: 'ok\n' } : p === '/' ? page(x, 'shop-web') : { code: 404, body: 'not found\n' }) },
  { name: 'shop-api', repo: 'registry.kac.local/shop-api', tags: ['1.4', '1.5', '1.6-leak', '1.7-slow'], user: 1000, mem: 90, leak: (t) => (t.includes('leak') ? 9 : 0), slow: (t) => (t.includes('slow') ? 25 : 3), bin: '/app/shop-api', port: 8080, shell: true, hello: ['shop-api: listening on :8080'],
    portOf: (x) => +(/^port:\s*(\d+)/m.exec(readFile(x, x.cr.env.CONFIG_FILE ?? '') ?? '')?.[1] ?? x.cr.env.PORT ?? 8080), needs: (x) => { const f = x.cr.env.CONFIG_FILE; if (f) { const t = readFile(x, f); if (t === null) return `shop-api: open ${f}: no such file or directory`; const bad = t.split('\n').findIndex((l) => l.trim() && !/^\s*(#|[\w.-]+:(\s|$)|- )/.test(l)); if (bad >= 0) return `shop-api: ${f}: yaml: line ${bad + 1}: could not find expected ':'`; } return database(x, 'shop-api'); }, http: (x, p) => (['/healthz', '/ready'].includes(p) ? { code: 200, body: 'ok\n' } : p === '/' || p.startsWith('/api') ? page(x, 'shop-api') : { code: 404, body: 'not found\n' }) },
  { name: 'shop-worker', repo: 'registry.kac.local/shop-worker', tags: ['1.0', '1.1'], user: 1000, mem: 30, bin: '/app/shop-worker', shell: true, hello: ['shop-worker: waiting for orders'], needs: (x) => { const h = x.cr.env.REDIS_HOST; if (!h) return null; const r = tcp(x.w, { pod: x.pod }, h, 6379); return r.ok ? null : `shop-worker: cannot reach queue: dial tcp ${r.err === 'dns' ? `lookup ${h}: ${r.slow ? 'i/o timeout' : 'no such host'}` : `${h}:6379: ${r.err === 'refused' ? 'connect: connection refused' : 'i/o timeout'}`}`; } },
  { name: 'pod-watcher', repo: 'registry.kac.local/pod-watcher', tags: ['1.0'], user: 1000, mem: 20, bin: '/app/pod-watcher', port: 8080, shell: true, hello: ['pod-watcher: watching pods'], needs: (x) => { const t = readFile(x, `${TOKEN_DIR}/token`); if (!t) return `pod-watcher: open ${TOKEN_DIR}/token: no such file or directory`; const r = http(x.w, { pod: x.pod }, `https://10.96.0.1/api/v1/namespaces/${x.pod.metadata.namespace}/pods`, { auth: `Bearer ${t}` }); return r.ok ? null : `pod-watcher: failed to list pods: ${r.code === 403 ? JSON.parse(r.body).message : r.text}`; }, http: () => ({ code: 200, body: 'ok\n' }) },
  // the cluster's own parts
  { name: 'fluent-bit', repo: 'fluent/fluent-bit', tags: ['3.2', '4.0', '4.2'], mem: 15, bin: 'fluent-bit', port: 2020, hello: ['[engine] started'] }, { name: 'node-exporter', repo: 'prom/node-exporter', tags: ['v1.8.2', 'v1.9.1', 'v1.10.2'], user: 65534, mem: 12, bin: 'node_exporter', port: 9100, hello: ['Listening on address=[::]:9100'], http: (_x, p) => (p === '/metrics' ? { code: 200, body: '# HELP node_load1 1m load average.\nnode_load1 0.21\n' } : { code: 200, body: 'Node Exporter\n' }) },
  { name: 'traefik', repo: 'traefik', tags: ['v3.5', 'v3.6'], user: 65532, mem: 50, bin: 'traefik', port: 8000, hello: ['Configuration loaded without file.'] }, { name: 'metrics-server', repo: 'registry.k8s.io/metrics-server/metrics-server', tags: ['v0.8.0'], user: 1000, mem: 30, bin: '/metrics-server', port: 10250, hello: ['Serving securely on [::]:10250'] },
  { name: 'csi', repo: 'registry.kac.local/csi-driver', tags: ['1.0'], mem: 20, bin: '/csi', hello: ['csi.kac.local: ready'] }, { name: 'calico', repo: 'quay.io/calico/node', tags: ['v3.31.0'], mem: 90, bin: 'start_runit', hello: ['Calico node started successfully'] }, { name: 'pause', repo: 'registry.k8s.io/pause', tags: ['3.10', '3.10.1'], mem: 1, bin: '/pause' },
  { name: 'kube-proxy', repo: 'registry.k8s.io/kube-proxy', tags: ['v1.37.4', 'v1.38.0', 'v1.38.1'], mem: 25, bin: '/usr/local/bin/kube-proxy', hello: ['Using iptables Proxier'], needs: (x) => { const p = flag(x, 'config'), t = p ? readFile(x, p) : ''; return t === null ? `E "command failed" err="failed complete: open ${p}: no such file or directory"` : null; } },
  { name: 'coredns', repo: 'registry.k8s.io/coredns/coredns', tags: ['v1.12.4', 'v1.13.1'], mem: 18, bin: '/coredns', port: 53, hello: ['.:53', 'CoreDNS-1.13.1'], needs: (x) => { const t = readFile(x, '/etc/coredns/Corefile'); if (t === null) return 'open /etc/coredns/Corefile: no such file or directory'; const i = t.split('\n').findIndex((l) => /^\s{4}[a-z]/.test(l) && !/^\s{4}(errors|health|ready|kubernetes|prometheus|forward|cache|loop|reload|loadbalance|log|hosts|rewrite)\b/.test(l)); return i >= 0 ? `/etc/coredns/Corefile:${i + 1} - Error during parsing: Unknown directive '${t.split('\n')[i].trim().split(/\s/)[0]}'` : null; }, http: (_x, p) => ({ code: p === '/health' || p === '/ready' ? 200 : 404, body: 'OK' }) },
  part('kube-apiserver', 6443, (x) => { const u = flag(x, 'etcd-servers'); if (u && u !== 'https://127.0.0.1:2379') return `W grpc: addrConn.createTransport failed to connect to {Addr: "${u.replace(/^https?:\/\//, '')}"}: connection refused\nE "command failed" err="context deadline exceeded"`; for (const f of ['client-ca-file', 'tls-cert-file', 'etcd-cafile']) { const p = flag(x, f); if (p && !hostFile(x, p)) return `E "command failed" err="open ${p}: no such file or directory"`; } return null; }),
  part('kube-controller-manager', 10257, conf), part('kube-scheduler', 10259, conf),
  { ...part('etcd', 2379, (x) => { const d = (x.pod.spec.volumes ?? []).find((v: any) => v.name === 'etcd-data')?.hostPath?.path; return d && !Object.keys(x.w.hosts[x.pod.spec.nodeName].files).some((f) => f.startsWith(`${d}/member/`)) ? `{"level":"fatal","msg":"discovery failed","error":"${d}/member: no such file or directory"}` : null; }), tags: ['3.6.5-0', '3.6.6-0'] },
];
const page = (x: Ctx, name: string) => ({ code: 200, body: `${name} ${x.tag}${x.cr.env.GREETING ? ` · ${x.cr.env.GREETING}` : ''} (${x.pod.metadata.name})\n` });
export const TOKEN_DIR = '/var/run/secrets/kubernetes.io/serviceaccount';
/** Name and tag of an image reference, and its program if the practice registry has it. */
export function appOf(image: string | undefined): { app: App; tag: string } | null { const m = /^(?:docker\.io\/)?(?:library\/)?(.+?)(?::([\w.-]+))?(?:@sha256:[a-f0-9]+)?$/.exec(image ?? ''); if (!m) return null; const app = APPS.find((a) => a.repo === m[1]), tag = m[2] ?? 'latest'; return app?.tags.includes(tag) ? { app, tag } : null; }
export const fullName = (image: string) => { const [first] = image.split('/'), ref = /:[^/]+$/.test(image) ? image : `${image}:latest`; return /[.:]/.test(first) && image.includes('/') ? ref : `docker.io/${image.includes('/') ? '' : 'library/'}${ref}`; };

/** The words that the container is started with. */
export type Plan = { serve: true } | { script: string } | { missing: string } | { done: true };
const q = (a: string[]) => a.map((x) => `'${x.replaceAll("'", `'\\''`)}'`).join(' ');
const SHELLS = ['sh', '/bin/sh', 'bash', '/bin/bash', 'ash', '/bin/ash'], TOOLS = ['sleep', 'echo', 'cat', 'ls', 'env', 'printenv', 'date', 'wget', 'curl', 'nslookup', 'nc', 'tail', 'true', 'false', 'id', 'hostname', 'touch', 'printf', 'grep', 'head', 'test', 'whoami'];
export function planOf(c: any, app: App): Plan {
  const own = c.command?.length ? c.command : [], args = c.args ?? []; let argv: string[] = [...own, ...args];
  if (!own.length && app.bin && !(app.shell && (SHELLS.includes(args[0]) || TOOLS.includes(args[0])))) return { serve: true };
  if (!argv.length) return { done: true }; const name = argv[0].split('/').pop()!; if (app.bin && (argv[0] === app.bin || name === app.bin.split('/').pop())) return { serve: true };
  if (!app.shell) return { missing: argv[0] }; if (SHELLS.includes(argv[0])) { const i = argv.findIndex((a) => /^-[a-z]*c$/.test(a)); return i > 0 ? { script: argv[i + 1] ?? '' } : { done: true }; }
  return TOOLS.includes(name) ? { script: q([name, ...argv.slice(1)]) } : { missing: argv[0] };
}
const appIn = (c: any) => appOf(c.image);
export const ctxOf = (w: World, pod: any, c: any): Ctx | null => { const cr = w.rt[pod.metadata.uid]?.[c.name], a = appIn(c); return cr && a ? { w, pod, c, cr, tag: a.tag } : null; };
const serves = (x: Ctx) => x.cr.st === 'run' && (!x.cr.place || x.cr.place.vars['#serve'] === '1') && !!appIn(x.c)!.app.port && x.w.t - x.cr.at >= (appIn(x.c)!.app.slow?.(x.tag) ?? 0);
export const portOf = (x: Ctx) => appIn(x.c)!.app.portOf?.(x) ?? appIn(x.c)!.app.port!;
const each = (pod: any) => [...(pod.spec.initContainers ?? []), ...(pod.spec.containers ?? [])];
export const listening = (w: World, pod: any, port: number) => each(pod).some((c) => { const x = ctxOf(w, pod, c); return !!x && serves(x) && portOf(x) === port; });
export function respond(w: World, pod: any, port: number, path: string): { code: number; body: string } | null { for (const c of each(pod)) { const x = ctxOf(w, pod, c); if (x && serves(x) && portOf(x) === port) { const a = appIn(c)!.app; if (a.tcp) return null; const r = a.http?.(x, path.split('?')[0]) ?? { code: 200, body: 'ok\n' }; if (a.name.startsWith('nginx') || a.name.startsWith('shop')) x.cr.log.push(`${x.pod.status.podIP} - "GET ${path} HTTP/1.1" ${r.code}`); trim(x.cr); return r; } } return null; }
export const trim = (cr: CR) => { if (cr.log.length > 120) cr.log.splice(0, cr.log.length - 120); };

/** What a command typed or scripted inside a container does. */
export function inside(x: Ctx): Env {
  const { w, pod, cr } = x, from = { pod }, app = appIn(x.c)!.app; const e: Env = { env: cr.env, read: (p) => readFile(x, p), write: (p, t, add) => writeFile(x, p, t, add), notFound: (n) => `sh: ${n}: not found\n`, run: (a, stdin) => run(a, stdin) };
  const run = (a: string[], _in: string | null): Result | null => {
    const name = a[0].split('/').pop()!, plain = a.slice(1).filter((y) => !y.startsWith('-'));
    if (SHELLS.includes(a[0])) { const i = a.findIndex((y) => /^-[a-z]*c$/.test(y)); return i > 0 ? { rc: 0, out: collect(a[i + 1], e) } : { rc: 0, out: '' }; }
    if (app.bin && (name === app.bin.split('/').pop()) && app.port) { if (cr.place) cr.place.vars['#serve'] = '1'; return { rc: 0, hang: true, out: (app.hello ?? []).join('\n') + '\n' }; }
    switch (name) {
      case 'env': case 'printenv': if (plain[0]) return e.env[plain[0]] === undefined ? { rc: 1 } : { rc: 0, out: `${e.env[plain[0]]}\n` }; return { rc: 0, out: Object.entries(e.env).map(([k, v]) => `${k}=${v}\n`).join('') };
      case 'date': return { rc: 0, out: `${new Date(Date.parse('2027-01-04T00:00:00Z') + w.t * 1000).toUTCString()}\n` };
      case 'hostname': return { rc: 0, out: `${pod.spec.hostname ?? pod.metadata.name}\n` };
      case 'id': case 'whoami': { const u = userOf(x); return { rc: 0, out: name === 'id' ? `uid=${u} gid=${x.c.securityContext?.runAsGroup ?? pod.spec.securityContext?.runAsGroup ?? 0}${pod.spec.securityContext?.fsGroup ? ` groups=${pod.spec.securityContext.fsGroup}` : ''}\n` : u ? `whoami: unknown uid ${u}\n` : 'root\n' }; }
      case 'ls': { const p = (plain[0] ?? '/').replace(/\/$/, '') || '/', names = listFiles(x, p); return names ? { rc: 0, out: names.map((n) => `${n}\n`).join('') } : { rc: 1, err: `ls: ${p}: No such file or directory\n` }; }
      case 'touch': { const m = plain[0] && writeFile(x, plain[0], '', true); return m ? { rc: 1, err: m } : { rc: 0 }; } case 'mkdir': return { rc: 0 };
      case 'rm': { const k = plain[0] && readFile(x, plain[0]) !== null; if (k) { const m = writeFile(x, plain[0], null, false); return m ? { rc: 1, err: m } : { rc: 0 }; } return a.includes('-f') || a.includes('-rf') ? { rc: 0 } : { rc: 1, err: `rm: can't remove '${plain[0]}': No such file or directory\n` }; }
      case 'ps': return { rc: 0, out: `PID   USER     COMMAND\n    1 ${userOf(x)}        ${(x.c.command ?? [app.bin ?? 'sh']).join(' ')}\n` };
      case 'nslookup': { const h = plain[0], r = h ? lookup(w, from, h) : null; if (!r) return { rc: 1, err: 'Usage: nslookup HOST\n' }; const top = 'Server:\t\t10.96.0.10\nAddress:\t10.96.0.10:53\n\n'; return 'err' in r ? r.err === 'timeout' ? { rc: 1, out: ';; connection timed out; no servers could be reached\n' } : { rc: 1, out: `${top}** server can't find ${h}: NXDOMAIN\n` } : { rc: 0, out: top + (r.cname ? `${r.name}\tcanonical name = ${r.cname}\n` : '') + r.ips.map((ip) => `Name:\t${r.cname ?? r.name}\nAddress: ${ip}\n`).join('') }; }
      case 'nc': { const [h, p] = plain.filter((y) => !/^\d$/.test(y) || +y > 9), r = tcp(w, from, h, +p); return r.ok ? { rc: 0, out: a.some((y) => /^-\w*v/.test(y)) ? `${h} (${h}:${p}) open\n` : '' } : { rc: 1, err: `nc: ${r.err === 'dns' ? `bad address '${h}'` : `${h}:${p}: ${r.err === 'refused' ? 'Connection refused' : 'Operation timed out'}`}\n` }; }
      case 'curl': case 'wget': return fetchLike(a, (u, o) => http(w, from, u, o), (p, t) => writeFile(x, p, t, false));
      case 'stress': return { rc: 0, hang: true }; case 'nginx': case 'kubectl': case 'ip': case 'ping': case 'ping6': case 'dig': case 'apk': case 'apt': case 'apt-get': case 'vi': case 'sed': case 'awk': case 'python': case 'ss': case 'netstat': case 'mount': case 'df': case 'su': case 'kill': case 'chmod': case 'chown':
        return { rc: 127, err: `[연습장] 컨테이너 안의 ${name}은(는) 흉내 내지 않습니다. 틀린 명령이라는 뜻은 아닙니다.\n` };
    }
    return null;
  };
  return e;
}
/** curl and wget, for containers, machines and the desk. */
export function fetchLike(a: string[], ask: (url: string, o: { host?: string; auth?: string }) => ReturnType<typeof http>, save: (path: string, text: string) => string | null = () => null): Result {
  const wget = a[0].endsWith('wget'); let url = '', host: string | undefined, auth: string | undefined, out: string | undefined, fmt: string | undefined, silent = false, head = false, fail = false;
  for (let i = 1; i < a.length; i++) { const x = a[i]; if (x === '-H' || x === '--header') { const [k, ...v] = a[++i].split(':'); if (/^host$/i.test(k)) host = v.join(':').trim(); if (/^authorization$/i.test(k)) auth = v.join(':').trim(); } else if (x.startsWith('--header=')) { const [k, ...v] = x.slice(9).split(':'); if (/^host$/i.test(k)) host = v.join(':').trim(); } else if (x === '-o' || x === '-O' && a[i + 1] === '-') out = a[++i]; else if (/^-[a-zA-Z]*O-$/.test(x)) out = '-'; else if (x === '-w') fmt = a[++i]; else if (['-m', '--max-time', '--connect-timeout', '-T', '--cacert', '-X', '-A', '--resolve', '--retry', '--timeout'].includes(x)) { const v = a[++i]; if (x === '--resolve') { const p = v.split(':'); host = p[0]; url = `${p[2]}:${p[1]}`; } } else if (x.startsWith('-')) { if (!x.startsWith('--') && !wget) { silent ||= x.includes('s'); head ||= x.includes('I'); fail ||= x.includes('f'); if (/o$/.test(x)) out = a[++i]; if (/m$/.test(x)) i++; } if (x === '--fail') fail = true; if (x === '--head') head = true; } else if (host && url) { const m = /^(?:https?:\/\/)?[^/]+(\/.*)?$/.exec(x); url += m?.[1] ?? '/'; } else url = x; }
  if (!url) return { rc: 2, err: `${a[0]}: 주소가 필요합니다\n` }; const r = ask(url, { host, auth }), to = out && out !== '-' ? out : null; const body = (t: string) => { if (to && to !== '/dev/null') { const e = save(to, t); if (e) return e; } return to ? '' : t; };
  if (wget) return r.ok ? { rc: 0, out: out === '-' || to ? body(r.body) : '', err: out === '-' ? '' : `saving to 'index.html'\n` } : { rc: 1, err: r.err === 'dns' ? `wget: bad address '${/^(?:https?:\/\/)?([^/]+)/.exec(url)?.[1]}'\n` : r.err === 'timeout' ? 'wget: download timed out\n' : r.err ? `wget: can't connect to remote host (${r.ip}): Connection refused\n` : `wget: server returned error: HTTP/1.1 ${r.code} ${CODE[r.code] ?? ''}\n` };
  if (r.err) return { rc: r.err === 'dns' ? 6 : r.err === 'timeout' ? 28 : 7, err: silent && !a.some((x) => /^-\w*S/.test(x)) ? '' : `curl: (${r.err === 'dns' ? 6 : r.err === 'timeout' ? 28 : r.err === 'reset' ? 52 : 7}) ${r.text}\n`, out: fmt ? '000' : '' };
  if (fail && r.code >= 400) return { rc: 22, err: `curl: (22) The requested URL returned error: ${r.code}\n` }; return { rc: 0, out: (head ? `HTTP/1.1 ${r.code} ${CODE[r.code] ?? ''}\n` : body(r.body)) + (fmt ? fmt.replace(/%\{(http_code|response_code)\}/g, String(r.code)).replace(/\\n/g, '\n') : '') };
}
const CODE: Record<number, string> = { 200: 'OK', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable' };
export const userOf = (x: Ctx): number => x.c.securityContext?.runAsUser ?? x.pod.spec.securityContext?.runAsUser ?? appIn(x.c)!.app.user ?? 0;
/** What `ls` shows: the files known below a folder, one level deep. */
export function listFiles(x: Ctx, dir: string): string[] | null { const at = dir === '/' ? '/' : `${dir}/`, names = new Set<string>(); let folder = dir === '/'; const add = (p: string) => { if (p.startsWith(at)) { names.add(p.slice(at.length).split('/')[0]); folder = true; } }; Object.keys(x.cr.files).forEach(add); for (const m of x.c.volumeMounts ?? []) { if (`${m.mountPath}/`.startsWith(at) && m.mountPath !== dir) add(`${m.mountPath}/`); } const v = mountAt(x, at); if (v) { folder = true; for (const f of Object.keys(v.files())) { const p = `${v.path.replace(/\/$/, '')}/${f}`; add(p); } } if (dir === '/') for (const n of ['bin', 'dev', 'etc', 'home', 'proc', 'root', 'sys', 'tmp', 'usr', 'var']) names.add(n); return folder || ['/tmp', '/etc', '/var', '/usr', '/home', '/root'].includes(dir) ? [...names].filter(Boolean).sort() : null; }
/** One command from outside: kubectl exec, or an exec probe. */
export function exec(x: Ctx, argv: string[]): { rc: number; out: string } {
  const e = inside(x); const i = SHELLS.includes(argv[0]) ? argv.findIndex((a) => /^-[a-z]*c$/.test(a)) : -1, src = i > 0 ? argv[i + 1] : q(argv); const at = start(), steps = compile(src); let out = ''; for (let n = 0; n < 300; n++) { const r = step(steps, at, e); out += r.out; if (r.done) return { rc: r.exit ?? 0, out }; if (r.hang) return { rc: 0, out: `${out}(연습장: 계속 도는 명령이라 여기서 멈췄습니다)\n` }; } return { rc: at.rc, out: `${out}(연습장: 반복을 멈췄습니다)\n` };
}
