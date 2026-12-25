// KAC server entry. Host process on the admin VM (outside the cluster), binds 127.0.0.1:8003 by default.
// Access: token URL → HttpOnly SameSite=Strict cookie + a key that signs each request. Host/Origin checked (DNS rebinding / CSRF),
// and state-changing requests must carry the X-KAC-Request header (cannot be sent by cross-site forms).
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { audit, renewToken, ROOT, saveToken, setMode, TOKEN } from './lib/store.ts';
import { loadConfig } from './lib/kube.ts';
import { apiRoutes, closeAnswers, closeForwards } from './routes/api.ts';
import { allowedHostList, alsoHeld, forwardHosts, insteadOfLocalhost, kacAddress } from './lib/address.ts';
import { createHash } from 'node:crypto';
import net from 'node:net';
import { Readable } from 'node:stream';
import { newSession, pageKey, provenBody, safeEq, SESSION_SECONDS, validSession } from './lib/session.ts';
import { forwardOn } from './lib/stream.ts';

const BODY = 5 * 1024 * 1024;
const PORT = +(process.env.KAC_PORT || 8003);
const ADDRESS = (() => { try { return kacAddress(); } catch (e: any) { if (!import.meta.main) throw e; console.error(e.message); process.exit(1); } })();
const allowedHosts = allowedHostList(ADDRESS, PORT);
// styles: the map and the charts place things with style attributes
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const LOCALHOST = /^localhost(:|$)/;
forwardOn(forwardHosts(ADDRESS, allowedHosts));

const signInAddress = () => `http://${process.env.KAC_DEV ? '127.0.0.1:5174' : `${ADDRESS.host}:${PORT}`}/auth?token=${TOKEN}`;

/** Answers on one more address. Returns null, or the code of the error. */
export const listenAlso = (app: FastifyInstance, host: string, port: number) => new Promise<string | null>((done) => {
  const more = net.createServer((socket) => { app.server.emit('connection', socket); });
  more.once('error', (e: any) => done(e.code ?? 'error')); app.server.once('close', () => more.close());
  more.listen({ port, host, ipv6Only: true }, () => done(null));
});

/** A program that had this address while KAC was off left a worker in the browser. It sees each address that is opened here before KAC does,
 *  the one of the sign-in too. The browser asks for its script soon after, and then all it may have learned ends. */
let ended = 0, told = 0, again: NodeJS.Timeout | undefined, times = 0;
/** At once, and then every ten seconds at most: anybody who can connect can ask for this. The last one asked for always follows. */
export const RENEW = { everyMs: 10_000, /** one line in the audit log for all of this time */ tellMs: 60_000 };
function endSignIns() {
  times++; if (again) return;
  const wait = ended + RENEW.everyMs - Date.now(); if (wait > 0) { again = setTimeout(() => { again = undefined; times--; endSignIns(); }, wait); again.unref(); return; }
  ended = Date.now(); const lost = renewToken(); setMode('read'); closeForwards('login.renewed'); closeAnswers();
  if (ended - told >= RENEW.tellMs) { told = ended; audit({ action: 'login.renewed', target: 'kac', result: 'ok', message: `다른 프로그램이 이 주소에 남긴 서비스 워커를 지우고 모든 로그인을 끝냄 (foreign service worker${times > 1 ? `, ${times}번 요청됨` : ''})` }); times = 0; }
  console.warn(`\n  ⚠ KAC가 꺼진 사이 이 주소를 쓴 다른 프로그램이 브라우저에 서비스 워커를 남겼습니다. 지우게 했고, 새어 나갔을 수 있는 로그인을 모두 끝냈습니다.\n  새 접속 주소 (토큰 포함): ${signInAddress()}\n`);
  if (lost) console.warn(`⚠ 토큰 파일을 쓰지 못했습니다 (token file not written): ${lost}`);
}

export async function build() {
  // the address of a sign-in holds the token: request logs get the path only
  const app = Fastify({ logger: { level: process.env.KAC_LOG || 'warn', serializers: { req: (r) => ({ method: r.method, url: r.url.split('?')[0] }) } }, bodyLimit: BODY, requestTimeout: 30_000 /* to receive a request; answers may take as long as they need */ });
  const promised = new WeakMap<object, string>(); // request → digest that its content must have

  app.addHook('onRequest', async (req, reply) => {
    reply.header('Content-Security-Policy', CSP).header('X-Content-Type-Options', 'nosniff').header('X-Frame-Options', 'DENY').header('Referrer-Policy', 'no-referrer'); // first, so that refusals have them too
    if (/^\/(api|auth)/.test(req.url)) reply.header('Cache-Control', 'no-store'); // data of the cluster, and the key of a sign-in
    const host = req.headers.host ?? '';
    if (!allowedHosts.has(host)) return reply.code(421).send({ error: 'invalid_host', message: `Host '${host}' 허용되지 않음 (KAC_ALLOWED_HOSTS로 추가)` });
    const origin = req.headers.origin;
    if (origin && !allowedHosts.has(origin.replace(/^https?:\/\//, ''))) return reply.code(403).send({ error: 'invalid_origin' });
    // KAC has no service worker. One that another program left here while KAC was off asks for its own file: it gets this, and goes
    if (req.headers['service-worker'] === 'script') { endSignIns(); return reply.type('text/javascript').header('Cache-Control', 'no-store').send("self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', (e) => e.waitUntil(self.registration.unregister()));"); }
    if (req.url.startsWith('/auth')) {
      // Cookies ignore ports, so KAC lives on one loopback name and port-forward links use another: a Pod's page never gets the cookie.
      if (LOCALHOST.test(host)) return reply.header('Set-Cookie', 'kac_token=; Path=/; Max-Age=0').redirect(`http://${insteadOfLocalhost(ADDRESS, PORT, host)}${req.url}`);
      const t = new URL(req.url, 'http://x').searchParams.get('token') ?? '';
      if (safeEq(t, TOKEN)) {
        const session = newSession(TOKEN);
        reply.header('Clear-Site-Data', '"cache"'); // pages that another program served on this address while KAC was off. Not "storage": learning progress is there
        reply.header('Set-Cookie', `kac_token=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_SECONDS}`);
        return reply.redirect(`/#k=${pageKey(TOKEN, session)}.${Date.now()}`); // the time: a page on another computer may have another clock
      }
      return reply.code(401).type('text/html').send('<meta charset="utf-8"><p>쓸 수 없는 접속 주소입니다. 접속 주소는 <b>KAC를 켤 때마다 새로</b> 만들어집니다. KAC를 실행한 터미널에 나온 주소를 여세요.<br>(This sign-in address has ended. Open the one that KAC printed in its terminal.)</p>');
    }
    // Decide by the matched route, not the address text: the router accepts several spellings of one address.
    if ((req.routeOptions.url ?? '').startsWith('/api/')) {
      // all of them: another program on this address can set a cookie of the same name, and must not be able to lock KAC's out
      const cookies = [...(req.headers.cookie ?? '').matchAll(/(?:^|;\s*)kac_token=([a-f0-9.]+)/g)].slice(0, 20).map((m) => m[1]);
      // The token itself is accepted from scripts: whoever has it can sign in anyway. Not from a browser, which would send it to every port of this address.
      const script = !req.headers['sec-fetch-site'] && cookies.some((c) => safeEq(c, TOKEN));
      const [, url, inUrl] = /^(.*?)(?:[?&]proof=([\w.]+))?$/.exec(req.url)!, proof = String(req.headers['x-kac-proof'] ?? inUrl ?? ''); // EventSource cannot send a header
      const body = cookies.filter((c) => validSession(TOKEN, c)).map((c) => provenBody(pageKey(TOKEN, c), proof, req.method, host, url)).find(Boolean);
      if (body) promised.set(req, body);
      if (!script && !body) return reply.code(401).send({ error: 'unauthorized', message: 'KAC에 로그인해야 합니다. KAC를 다시 켰거나 12시간이 지나면 로그인이 끝납니다. KAC를 실행한 터미널에 나온 접속 주소를 새 탭에서 여세요. 그러면 이 탭도 이어서 쓸 수 있습니다.' });
      if (req.method !== 'GET' && req.headers['x-kac-request'] !== '1') return reply.code(403).send({ error: 'csrf', message: 'X-KAC-Request 헤더 없음' });
    }
    if (!req.routeOptions.url && !['GET', 'HEAD'].includes(req.method)) return reply.code(404).header('Connection', 'close').send({ error: 'not_found' }); // before its content is read: nobody signed in for it
  });

  // the content of a signed request is the one that was signed
  app.addHook('preParsing', async (req, _reply, payload) => {
    const want = promised.get(req); if (!want || req.method === 'GET') return payload;
    const got: Buffer[] = []; let size = 0; for await (const c of payload) { got.push(c as Buffer); if ((size += (c as Buffer).length) > BODY) throw Object.assign(new Error('요청이 너무 큽니다 (request too large)'), { statusCode: 413 }); }
    const all = Buffer.concat(got); if (!safeEq(createHash('sha256').update(all).digest('hex'), want)) throw Object.assign(new Error('요청 내용이 서명과 다릅니다 (content does not match its proof)'), { statusCode: 401 });
    return Readable.from(all.length ? [all] : []);
  });
  await app.register(apiRoutes, { prefix: '/api' });

  const dist = join(ROOT, 'dist/web');
  if (existsSync(dist)) {
    await app.register(fastifyStatic, { root: dist });
    app.setNotFoundHandler((req, reply) => (/^\/(api|assets\/|hn\/)/.test(req.url) ? reply.code(404).send({ error: 'not_found' }) : reply.sendFile('index.html')));
  }
  return app;
}

if (import.meta.main) {
  if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65535) { console.error('KAC_PORT는 1024~65535 정수여야 합니다.'); process.exit(1); }
  const r = loadConfig(process.env.KAC_CONTEXT);
  const app = await build();
  try { await app.listen({ port: PORT, host: ADDRESS.bind }); }
  catch (e: any) {
    if (e.code === 'EADDRINUSE') { console.error(`포트 ${PORT}이(가) 이미 사용 중입니다. 다른 포트로 실행하세요: ${process.env.KAC_SAMPLE === '1' ? 'KAC_PORT=8013 npm run sample' : 'KAC_PORT=8013 KAC_DATA_DIR=./data-8013 npm start — 데이터 폴더도 나누어야 토큰 파일이 섞이지 않습니다'} (port in use)`); process.exit(1); }
    if (['EADDRNOTAVAIL', 'ENOTFOUND', 'EAFNOSUPPORT'].includes(e.code)) { console.error(`KAC_HOST=${ADDRESS.bind}은(는) 이 컴퓨터의 주소가 아닙니다. (not an address of this computer)`); process.exit(1); }
    throw e;
  }
  const unsaved = saveToken(); if (unsaved) console.warn(`⚠ 토큰 파일을 쓰지 못해 스크립트는 접속할 수 없습니다. 화면은 쓸 수 있습니다. (token file not written: ${unsaved})`);
  for (const host of alsoHeld(ADDRESS)) if (await listenAlso(app, host, PORT) === 'EADDRINUSE') console.warn(`⚠ 다른 프로그램이 ${host}의 포트 ${PORT}을(를) 쓰고 있습니다. localhost로 열면 KAC가 아니라 그 프로그램이 나올 수 있으니 아래 주소 그대로 여세요. (another program answers on ${host}:${PORT})`);
  if (!process.env.KAC_DEV && !existsSync(join(ROOT, 'dist/web'))) console.warn('⚠ 화면 파일(dist/web)이 없어 브라우저에 아무것도 나오지 않습니다. 먼저 실행하세요: npm run build (web build missing)');
  const built = join(ROOT, 'dist/web/assets');
  if (!process.env.KAC_DEV && existsSync(built) && !readdirSync(built).some((f) => f.endsWith('.js') && readFileSync(join(built, f), 'utf8').includes('X-KAC-Proof'))) console.warn('⚠ 화면 파일이 이 KAC보다 오래돼 로그인할 수 없습니다. 먼저 실행하세요: npm run build (the web build is older than the server)');
  if (!/^(127\.|\[::1\]$)/.test(ADDRESS.host) || ADDRESS.bind !== ADDRESS.host.replace(/^\[(.*)\]$/, '$1')) console.warn(`⚠ KAC가 ${ADDRESS.bind}에 바인딩되었습니다. 접속 가능한 누구나 토큰만 있으면 클러스터를 관리할 수 있습니다.`);
  console.log(`\n  HackNyang KAC — Kubernetes Administration Center${process.env.KAC_SAMPLE === '1' ? '  [샘플 데이터 모드]' : ''}`);
  console.log(`  클러스터: ${r.ok ? '연결 설정 로드됨' : `미연결 — ${r.error}`}`);
  console.log(`  접속 주소 (토큰 포함): ${signInAddress()}\n`);
}
