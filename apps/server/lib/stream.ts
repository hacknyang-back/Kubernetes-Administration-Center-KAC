// pods/exec (one-shot, no TTY) and pods/portforward over the Kubernetes WebSocket channel protocol.
// https://kubernetes.io/docs/reference/kubectl/generated/kubectl_exec/  ·  …/kubectl_port-forward/
import net from 'node:net';
import { Writable, Transform } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import { Exec, PortForward } from '@kubernetes/client-node';
import { WebSocketHandler } from '@kubernetes/client-node/dist/web-socket-handler.js';
import WebSocket from 'ws';
import { clusterIsLive, credentials, kubeConfig } from './kube.ts';
import { forwardHosts, kacAddress } from './address.ts';

export type ExecResult = { stdout: string; stderr: string; exitCode: number | null; status: string; message?: string; truncated: boolean; ms: number };
const CAP = 64 * 1024;

/** The library throws inside its message listener on a frame it does not expect; there nobody could catch it and KAC would end. */
const guarded = (kc: any, limitMs: number, made?: (ws: any) => void) => new (WebSocketHandler as any)(kc, (uri: string, protocols: string[], opts: any) => {
  const ws: any = new WebSocket(uri, protocols, { ...opts, handshakeTimeout: limitMs, maxPayload: 16 << 20 }); made?.(ws);
  Object.defineProperty(ws, 'onmessage', { set: (f: any) => ws.addEventListener('message', (e: any) => { try { f(e); } catch { ws.terminate(); } }) });
  return ws;
}, { stdin: { pause() {} }, stdout: { end() {} }, stderr: { end() {} } });

/** Run a command in a container and collect its output (capped, with a timeout). */
export async function execOnce(ns: string, pod: string, container: string, command: string[], timeoutMs = 15000): Promise<ExecResult> {
  const kc = kubeConfig(); if (!kc) throw new Error('클러스터에 연결되어 있지 않습니다');
  const t0 = Date.now(); let out = '', err = '', truncated = false;
  const sink = (add: (s: string) => void) => { const dec = new StringDecoder('utf8'); return new Writable({ write(c, _e, cb) { add(dec.write(c)); cb(); } }).on('error', () => {}); }; // a character may be split over two frames
  const take = (s: string, cur: string) => { if (cur.length + s.length > CAP) { truncated = true; return cur + s.slice(0, Math.max(0, CAP - cur.length)); } return cur + s; };
  return new Promise<ExecResult>((resolve, reject) => {
    let done = false; let ws: any;
    const finish = (r: Omit<ExecResult, 'stdout' | 'stderr' | 'truncated' | 'ms'>) => { if (done) return; done = true; clearTimeout(timer); try { ws?.close(); } catch {} resolve({ ...r, stdout: out, stderr: err, truncated, ms: Date.now() - t0 }); };
    const timer = setTimeout(() => finish({ exitCode: null, status: 'Timeout', message: `${timeoutMs / 1000}초 안에 끝나지 않아 연결을 닫았습니다` }), timeoutMs);
    // the library offers no way to cancel a connection that is still being opened, so its WebSocket gets the same limit
    const limited = Object.assign(Object.create(kc), { applyToHTTPSOptions: async (o: any) => { Object.assign(o, await credentials(), { handshakeTimeout: timeoutMs }); } });
    new Exec(limited, guarded(limited, timeoutMs)).exec(ns, pod, container, command, sink((s) => (out = take(s, out))), sink((s) => (err = take(s, err))), null, false, (st: any) => {
      // the status channel carries a metav1.Status: Success, or Failure with reason NonZeroExitCode + causes[ExitCode]
      const code = st?.status === 'Success' ? 0 : Number([st?.details?.causes].flat().find((c: any) => c?.reason === 'ExitCode')?.message ?? NaN);
      finish({ exitCode: Number.isNaN(code) ? null : code, status: st?.status ?? 'Unknown', message: st?.message });
    }).then((w) => { ws = w; if (done) return w.close(); w.on('close', () => setTimeout(() => finish({ exitCode: null, status: 'Closed', message: '상태 응답 없이 연결이 닫혔습니다' }), 50)); },
      (e: any) => { if (!done) { done = true; clearTimeout(timer); reject(Object.assign(new Error(wsError(e)), { status: e?.statusCode ?? 502 })); } });
  });
}
const wsError = (e: any) => String(e?.message ?? e).replace(/^Unexpected server response: 403.*/, 'pods/exec 권한이 없습니다 (403)').slice(0, 300);

/** TCP/HTTP reachability from inside a pod, using whatever tool its image has. Never installs anything. */
export function probeScript(host: string, port: number) {
  if (!/^[a-zA-Z0-9:][a-zA-Z0-9.\-:]*$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('host 또는 port 형식이 잘못되었습니다');
  // try nc → bash /dev/tcp → wget → curl; print one marker line the server parses
  return ['sh', '-c', [
    `H='${host}'; P=${port}`,
    `if command -v nc >/dev/null 2>&1; then nc -z -w 3 "$H" "$P" >/dev/null 2>&1 && echo KAC_PROBE=open:nc || echo KAC_PROBE=closed:nc; exit 0; fi`,
    `if command -v bash >/dev/null 2>&1; then timeout 3 bash -c "</dev/tcp/$H/$P" >/dev/null 2>&1 && echo KAC_PROBE=open:bash || echo KAC_PROBE=closed:bash; exit 0; fi`,
    `if command -v wget >/dev/null 2>&1; then wget -T 3 -q -O /dev/null "http://$H:$P/" >/dev/null 2>&1; r=$?; [ $r -eq 0 ] || [ $r -eq 8 ] && echo KAC_PROBE=open:wget || echo KAC_PROBE=closed:wget; exit 0; fi`,
    `if command -v curl >/dev/null 2>&1; then curl -s -o /dev/null -m 3 "http://$H:$P/"; r=$?; [ $r -eq 0 ] || [ $r -eq 52 ] && echo KAC_PROBE=open:curl || echo KAC_PROBE=closed:curl; exit 0; fi`,
    `echo KAC_PROBE=notool`,
  ].join('\n')];
}
export function parseProbe(r: ExecResult) {
  const m = /KAC_PROBE=(open|closed|notool)(?::(\w+))?/.exec(r.stdout);
  if (!m) return { result: 'exec-failed' as const, tool: null, detail: (r.stderr || r.message || r.status).slice(0, 300) };
  return { result: m[1] === 'notool' ? ('no-tool' as const) : (m[1] as 'open' | 'closed'), tool: m[2] ?? null, detail: m[1] === 'notool' ? '컨테이너 이미지에 nc/bash/wget/curl이 없어 검사할 수 없습니다 (distroless 등)' : '' };
}

// ── port-forward: a loopback listener; every TCP connection opens its own WebSocket stream (like kubectl)
// Never on an address that KAC itself is opened on: cookies ignore ports, so a Pod's page that moves itself to <KAC's address>:<port>
// would be sent KAC's cookie. main.ts knows KAC's addresses (KAC_HOST, KAC_ALLOWED_HOSTS) and says which ones are left.
let forwardTo = forwardHosts(kacAddress('127.0.0.1'), []);
export const forwardOn = (hosts: string[]) => { forwardTo = hosts; };
export type Forward = { id: string; namespace: string; pod: string; port: number; /** as written in an address: 127.0.0.2, 127.0.0.3 or [::1] */ localHost: string; localPort: number; started: string; connections: number };
const forwards = new Map<string, { f: Forward; server: net.Server; socks: Set<net.Socket> }>();
export const listForwards = () => [...forwards.values()].map((x) => x.f);
let closedAll = 0; // how often every forward was closed: one that was still being opened then must not stay
const opening = new Map<string, Promise<Forward>>();
/** Two requests for the same port share one listener: the second one would replace the first in the list, and nothing could close that one again. */
export function startForward(namespace: string, pod: string, port: number): Promise<Forward> {
  const id = `${namespace}/${pod}:${port}`, open = forwards.get(id); if (open) return Promise.resolve(open.f);
  const same = opening.get(id); if (same) return same;
  const p = openForward(id, namespace, pod, port).finally(() => opening.delete(id)); opening.set(id, p); return p;
}
async function openForward(id: string, namespace: string, pod: string, port: number): Promise<Forward> {
  const kc = kubeConfig(); if (!kc) throw new Error('클러스터에 연결되어 있지 않습니다');
  if (forwards.size + opening.size >= 10) throw new Error('동시에 열 수 있는 port-forward는 10개까지입니다');
  const before = closedAll;
  const socks = new Set<net.Socket>();
  const server = net.createServer((sock) => {
    socks.add(sock); sock.on('close', () => socks.delete(sock));
    const f = forwards.get(id)?.f; if (f) f.connections++;
    let up: any; const HIGH = 1 << 20; // whoever sends faster than the other side reads has to wait; otherwise what is under way fills the memory of KAC
    const input = new Transform({ transform(c, _e, cb) { const go = () => (up && up.readyState === 1 && up.bufferedAmount > HIGH ? setTimeout(go, 20) : cb(null, c)); go(); } }); sock.pipe(input);
    const pf = new PortForward(kc, true, guarded(kc, 15000, (ws) => {
      up = ws; const gone = () => { if (ws.readyState === 0) ws.terminate(); }; if (sock.destroyed) setImmediate(gone); else sock.on('close', gone);
      let waiting = false; ws.on('message', () => { if (sock.writableNeedDrain && !waiting && !sock.destroyed) { waiting = true; ws.pause(); sock.once('drain', () => { waiting = false; ws.resume(); }); } });
    }));
    pf.portForward(namespace, pod, [port], sock, null, input).then((ws: any) => {
      if (sock.destroyed) { ws.close?.(); return; }
      ws.on?.('close', () => sock.end()); sock.on('close', () => { const bye = () => { try { ws.resume?.(); ws.close?.(); } catch {} }; if (input.writableEnded && !input.readableEnded) input.once('end', bye); else bye(); }); // what waited for a slow Pod still goes there
    }, () => sock.destroy());
    sock.on('error', () => {});
  });
  let bound = '';
  for (const h of forwardTo) {
    const failed = await new Promise<any>((res) => { const no = (e: any) => res(e); server.once('error', no); server.listen(0, h, () => { server.off('error', no); res(null); }); });
    if (!failed) { bound = h; break; }
    if (failed.code !== 'EADDRNOTAVAIL' && failed.code !== 'EAFNOSUPPORT') throw failed;
  }
  if (!bound) throw new Error(`포워딩에 쓸 루프백 주소가 이 컴퓨터에 없습니다 (${forwardTo.join(', ')}). KAC가 쓰는 주소에는 열지 않습니다. (no loopback address besides KAC's own)`);
  if (!clusterIsLive()) { server.close(); throw new Error('클러스터가 바뀌어 포트를 열지 않았습니다 (cluster changed, port not opened)'); } // stopAllForwards() already ran
  if (closedAll !== before) { server.close(); throw new Error('그 사이 모든 포워딩이 닫혀 포트를 열지 않았습니다 (all port-forwards were closed meanwhile)'); }
  const f: Forward = { id, namespace, pod, port, localHost: bound.includes(':') ? `[${bound}]` : bound, localPort: (server.address() as net.AddressInfo).port, started: new Date().toISOString(), connections: 0 };
  forwards.set(id, { f, server, socks });
  return f;
}
export function stopForward(id: string) { const x = forwards.get(id); if (!x) return false; x.server.close(); for (const s of x.socks) s.destroy(); forwards.delete(id); return true; }
export function stopAllForwards() { closedAll++; for (const id of [...forwards.keys()]) stopForward(id); }
