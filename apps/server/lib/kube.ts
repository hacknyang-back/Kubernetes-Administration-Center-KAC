// Kubernetes API transport. All cluster access goes through the API server (no SSH).
// Auth (client certs, tokens, exec plugins) is applied by @kubernetes/client-node's KubeConfig.
// https://kubernetes.io/docs/reference/using-api/api-concepts/
import { KubeConfig } from '@kubernetes/client-node';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

export const FIELD_MANAGER = 'hacknyang-kac';

export class KubeError extends Error {
  status: number; reason: string; kind: string; details?: any; /** the whole request had left when it failed: a change may have been made */ sent?: boolean;
  constructor(status: number, reason: string, message: string, details?: any) {
    super(message);
    this.status = status; this.reason = reason; this.details = details;
    this.kind = classify(status, reason);
  }
}

// Error category shown to the user verbatim (master prompt §0.3).
export function classify(status: number, reason = ''): string {
  if (status === 0) return reason === 'timeout' ? 'timeout' : reason === 'config' || reason === 'no_config' ? 'config' : 'network';
  if (status === 401) return 'unauthenticated';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 405 || status === 406) return 'unsupported';
  if (status === 409) return 'conflict';
  if (status === 410) return 'gone';
  if (status === 422) return 'invalid';
  if (status === 429) return 'throttled';
  if (status >= 500) return 'server_error';
  return 'error';
}

let live: KubeConfig | null = null;
// A request keeps the connection it started with, so a context switch in another tab cannot redirect a running job.
const pinned = new AsyncLocalStorage<KubeConfig | null>();
export const pinCluster = <T>(fn: () => T): T => pinned.run(live, fn);
export function kubeConfig() { const p = pinned.getStore(); return p === undefined ? live : p; }
/** False once the context was switched after this request started. */
export const clusterIsLive = () => kubeConfig() === live;
/** State that belongs to one connection: a late answer from the previous cluster cannot leak into the next one. */
export function perCluster<T>() {
  const m = new WeakMap<KubeConfig, T>();
  return { get: () => { const c = kubeConfig(); return c ? m.get(c) : undefined; }, set: (v: T) => { const c = kubeConfig(); if (c) m.set(c, v); } };
}
let loadError: string | null = null;
let sourcePath: string | null = null;

/** The files kubectl would read: every one named in KUBECONFIG that exists. When none does, the first, so the error names it. */
function kubeconfigFiles(): string[] {
  const env = (process.env.KAC_KUBECONFIG || process.env.KUBECONFIG)?.split(delimiter).filter(Boolean);
  const files = env ?? [join(homedir(), '.kube', 'config')], found = files.filter((f) => existsSync(f));
  return found.length ? found : env?.slice(0, 1) ?? [];
}

/** Load (or reload) kubeconfig. Never writes the file. A failed switch keeps the connection that works. */
export function loadConfig(context?: string) {
  const next = new KubeConfig();
  try {
    const files = kubeconfigFiles();
    let source = 'in-cluster';
    if (files.length) {
      source = files.join(delimiter);
      for (const f of files) { // as in kubectl, the first file that names something decides
        if (!readFileSync(f, 'utf8').trim()) continue; // kubectl skips an empty file
        const one = new KubeConfig(); one.loadFromFile(f);
        for (const c of one.getClusters()) if (!next.getCluster(c.name)) next.addCluster(c);
        for (const u of one.getUsers()) if (!next.getUser(u.name)) next.addUser(u);
        for (const c of one.getContexts()) if (!next.getContextObject(c.name)) next.addContext(c);
        if (!next.getCurrentContext() && one.getCurrentContext()) next.setCurrentContext(one.getCurrentContext());
      }
    }
    else if (process.env.KUBERNETES_SERVICE_HOST) next.loadFromCluster();
    else throw new Error('kubeconfig를 찾을 수 없습니다. KAC_KUBECONFIG 또는 KUBECONFIG를 지정하세요.');
    if (context) next.setCurrentContext(context);
    if (!next.getCurrentCluster()) throw new Error('현재 context에 cluster가 없습니다.');
    live = next; sourcePath = source; loadError = null;
    return { ok: true, error: null };
  } catch (e: any) {
    // the YAML reader shows the lines around the mistake, and a token may stand there: say where it is, not what it says
    const why: string = e?.name === 'YAMLException' ? `kubeconfig YAML 오류 (줄 ${(e.mark?.line ?? 0) + 1}, 칸 ${(e.mark?.column ?? 0) + 1}) · invalid YAML in the kubeconfig` : e.message;
    if (!live) loadError = why;
    return { ok: false, error: why };
  }
}

export function configInfo() {
  const kc = kubeConfig();
  const target = kc && [kc.getCurrentContext(), kc.getCurrentCluster()?.server, kc.getCurrentUser()?.name];
  return {
    // which target a view belongs to; the same target keeps its id across switches and KAC restarts
    id: target ? createHash('sha256').update(JSON.stringify(target)).digest('hex').slice(0, 16) : null,
    source: sourcePath,
    error: loadError,
    current: kc?.getCurrentContext() ?? null,
    server: kc?.getCurrentCluster()?.server ?? null,
    // Context names, cluster names and namespaces only — never credentials.
    contexts: (kc?.getContexts() ?? []).map((c) => ({ name: c.name, cluster: c.cluster, namespace: c.namespace ?? null })),
  };
}

export type Req = { method?: string; path: string; query?: Record<string, any>; body?: any; contentType?: string; timeoutMs?: number; accept?: string; signal?: AbortSignal };

// A path is built from names that arrive with the request. `..`, `?` or `#` in one of them would silently point the call at
// another API path (unmasked Secrets, a namespace without its typed confirmation), so such a path is never sent.
// An encoded slash or percent sign counts too: the API server decodes the path before it splits it, and no name may hold either.
const BAD_PATH = /[?#\\\s]|%2f|%25|(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i;
function buildUrl(path: string, query?: Record<string, any>) {
  if (BAD_PATH.test(path)) throw new KubeError(400, 'bad_path', '이름이나 네임스페이스에 쓸 수 없는 문자가 있습니다. (invalid name in the request)');
  const kc = kubeConfig();
  if (!kc) throw new KubeError(0, 'no_config', loadError ?? '클러스터에 연결되지 않았습니다.');
  const server = kc.getCurrentCluster()!.server.replace(/\/$/, '');
  const u = new URL(server + path);
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, String(v));
  return u;
}

/** Longest wait for a login tool (kubeconfig `exec`), which may ask or hang. */
export const LOGIN = { limitMs: 15_000, /** KAC cannot stop a hung tool; only after this long is another one started */ againMs: 300_000 };
const login = perCluster<Promise<any> | null>();
/** Request options with the credentials of the current connection. Requests at the same moment share one call, so one login tool runs, not one per request. */
export function credentials(): Promise<any> {
  const kc = kubeConfig()!; let run = login.get(), timer: NodeJS.Timeout;
  if (!run) {
    const opts: any = { headers: {} }, { get, set } = login, forget = () => { if (get() === mine) set(null); }, giveUp = setTimeout(forget, LOGIN.againMs).unref(); // one that ends late must not clear the run that followed it
    run = kc.applyToHTTPSOptions(opts).then(() => opts, (e: any) => { // a login tool that does not answer in JSON: the parser quotes what it printed, which may be a token
      throw new KubeError(0, 'config', `자격 증명/TLS 설정 오류: ${e instanceof SyntaxError ? '로그인 도구가 JSON이 아닌 답을 출력했습니다 (the login tool did not print JSON)' : e.message}`); }) // e.g. exec plugin failed
      .finally(() => { clearTimeout(giveUp); forget(); });
    const mine = run; login.set(run);
  }
  return Promise.race([
    run,
    new Promise((_, no) => { timer = setTimeout(() => no(new KubeError(0, 'config', `로그인 도구가 ${LOGIN.limitMs / 1000}초 안에 끝나지 않았습니다 (login tool timed out). 터미널에서 ${kc.getCurrentUser()?.exec?.command ?? 'kubeconfig의 exec 명령'}을(를) 직접 실행해 보세요.`)), LOGIN.limitMs); }),
  ]).finally(() => clearTimeout(timer));
}

/** Admission webhooks may take 30 s. A change that is given up earlier may still be made, and would be recorded as failed. */
export const WRITE = { limitMs: 60_000 };
/** Longest silence of the API server while something is read. */
export const READ = { limitMs: 15_000 };
/** Largest answer that is read: one text cannot hold more than 512 MB, and trying would end KAC. */
export const ANSWER = { maxBytes: 256 * 1024 * 1024 };

async function open(r: Req): Promise<http.IncomingMessage> {
  const u = buildUrl(r.path, r.query);
  const opts: any = { method: r.method ?? 'GET', signal: r.signal, headers: { Accept: r.accept ?? 'application/json', 'User-Agent': 'hacknyang-kac/0.7' } };
  const { headers, ...auth } = await credentials(); Object.assign(opts, auth); Object.assign(opts.headers, headers);
  if (u.protocol === 'http:') delete opts.agent; // plain-http servers (local test fixtures only)
  let payload: string | undefined;
  if (r.body !== undefined) {
    payload = typeof r.body === 'string' ? r.body : JSON.stringify(r.body);
    opts.headers['Content-Type'] = r.contentType ?? 'application/json';
    opts.headers['Content-Length'] = Buffer.byteLength(payload);
  }
  const mod = u.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(u, opts, resolve); let sent = false; req.once('finish', () => { sent = true; });
    const limit = r.timeoutMs ?? READ.limitMs;
    req.setTimeout(limit, () => req.destroy(new KubeError(0, 'timeout', `API 서버 응답 시간 초과 (${limit}ms)`)));
    req.on('error', (e: any) => reject(Object.assign(e instanceof KubeError ? e : new KubeError(0, 'network', `API 서버 연결 실패: ${e.code ?? ''} ${e.message}`), { sent })));
    if (payload) req.write(payload);
    req.end();
  });
}

function readAll(res: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let size = 0; const fail = (e: any) => reject(e instanceof KubeError ? e : Object.assign(new KubeError(0, 'network', `API 서버 연결이 답 도중에 끊김: ${e.code ?? ''} ${e.message}`), { sent: true }));
    res.on('data', (c) => { chunks.push(c); if ((size += c.length) > ANSWER.maxBytes) { chunks.length = 0; res.destroy(new KubeError(0, 'too_large', `API 서버의 답이 ${Math.round(ANSWER.maxBytes / 1048576)}MB보다 큽니다. 네임스페이스를 골라 다시 보세요. (answer too large, choose a namespace)`)); } });
    res.on('end', () => { try { resolve(Buffer.concat(chunks).toString('utf8')); } catch (e) { fail(e); } });
    res.on('error', fail);
  });
}

/** Plain text is cut short, except the list of checks of /readyz: the failed one may be the last line. */
function toError(status: number, text: string): KubeError {
  let s: any = null;
  try { s = JSON.parse(text); } catch {}
  return new KubeError(status, s?.reason ?? 'error', s?.message ?? (text.slice(0, text.startsWith('[') ? 20_000 : 300) || `HTTP ${status}`), s?.details);
}

export type KubeResult<T = any> = { data: T; warnings: string[] };

/** JSON request. Returns body + API server Warning headers (e.g. Pod Security Admission). */
export async function kreq<T = any>(r: Req): Promise<KubeResult<T>> {
  const res = await open(r);
  const text = await readAll(res);
  const status = res.statusCode ?? 0;
  if (status < 200 || status >= 300) throw toError(status, text);
  if ((!r.accept || /json/.test(r.accept)) && text && !/json/.test(res.headers['content-type'] ?? '')) throw new KubeError(502, 'error', 'API 서버가 JSON이 아닌 답을 보냈습니다 (not JSON — 중간의 프록시나 로그인 화면일 수 있습니다).');
  return { data: (text && /json/.test(res.headers['content-type'] ?? '') ? JSON.parse(text) : text) as T, warnings: parseWarnings(res.headers.warning) };
}

export const kget = async <T = any>(path: string, query?: Record<string, any>) => (await kreq<T>({ path, query })).data;

/** Streaming request (logs, watch). Caller owns the response stream. */
export async function kstream(r: Req): Promise<http.IncomingMessage> {
  const res = await open({ ...r, timeoutMs: r.timeoutMs ?? 0 });
  const status = res.statusCode ?? 0;
  if (status < 200 || status >= 300) throw toError(status, await readAll(res));
  return res;
}

// RFC 7234 warning header: 299 - "text"
export function parseWarnings(h: string | string[] | undefined): string[] {
  const all = Array.isArray(h) ? h : h ? [h] : [];
  return all.flatMap((v) => [...v.matchAll(/\d{3}\s+\S+\s+"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\"/g, '"')));
}

export function connected() { return !!kubeConfig(); }
