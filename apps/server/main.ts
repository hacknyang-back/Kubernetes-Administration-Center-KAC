// KAC server entry. Host process on the admin VM (outside the cluster), binds 127.0.0.1:8003 by default.
// Access: token URL → HttpOnly SameSite=Strict cookie + a key that signs each request. Host/Origin checked (DNS rebinding / CSRF),
// and state-changing requests must carry the X-KAC-Request header (cannot be sent by cross-site forms).
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, TOKEN } from './lib/store.ts';
import { loadConfig } from './lib/kube.ts';
import { apiRoutes } from './routes/api.ts';
import { allowedHostList, forwardHosts, insteadOfLocalhost, kacAddress } from './lib/address.ts';
import { createHash } from 'node:crypto';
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

export async function build() {
  // the address of a sign-in holds the token: request logs get the path only
  const app = Fastify({ logger: { level: process.env.KAC_LOG || 'warn', serializers: { req: (r) => ({ method: r.method, url: r.url.split('?')[0] }) } }, bodyLimit: BODY });
  const promised = new WeakMap<object, string>(); // request → digest that its content must have

  app.addHook('onRequest', async (req, reply) => {
    const host = req.headers.host ?? '';
    if (!allowedHosts.has(host)) return reply.code(421).send({ error: 'invalid_host', message: `Host '${host}' 허용되지 않음 (KAC_ALLOWED_HOSTS로 추가)` });
    const origin = req.headers.origin;
    if (origin && !allowedHosts.has(origin.replace(/^https?:\/\//, ''))) return reply.code(403).send({ error: 'invalid_origin' });
    // KAC has no service worker. One that another program left here while KAC was off asks for its own file: it gets this, and goes
    if (req.headers['service-worker'] === 'script') return reply.type('text/javascript').header('Cache-Control', 'no-store').send("self.addEventListener('install', () => self.skipWaiting()); self.addEventListener('activate', (e) => e.waitUntil(self.registration.unregister()));");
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
      return reply.code(401).type('text/html').send('<meta charset="utf-8"><p>토큰이 올바르지 않습니다. 서버 콘솔에 출력된 접속 주소를 사용하세요.</p>');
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
    reply.header('Content-Security-Policy', CSP).header('X-Content-Type-Options', 'nosniff').header('X-Frame-Options', 'DENY').header('Referrer-Policy', 'no-referrer');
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
    if (e.code === 'EADDRINUSE') { console.error(`포트 ${PORT}이(가) 이미 사용 중입니다. 다른 포트로 실행하세요: KAC_PORT=8013 npm ${process.env.KAC_SAMPLE === '1' ? 'run sample' : 'start'} (port in use)`); process.exit(1); }
    if (['EADDRNOTAVAIL', 'ENOTFOUND', 'EAFNOSUPPORT'].includes(e.code)) { console.error(`KAC_HOST=${ADDRESS.bind}은(는) 이 컴퓨터의 주소가 아닙니다. (not an address of this computer)`); process.exit(1); }
    throw e;
  }
  if (!process.env.KAC_DEV && !existsSync(join(ROOT, 'dist/web'))) console.warn('⚠ 화면 파일(dist/web)이 없어 브라우저에 아무것도 나오지 않습니다. 먼저 실행하세요: npm run build (web build missing)');
  const built = join(ROOT, 'dist/web/assets');
  if (!process.env.KAC_DEV && existsSync(built) && !readdirSync(built).some((f) => f.endsWith('.js') && readFileSync(join(built, f), 'utf8').includes('X-KAC-Proof'))) console.warn('⚠ 화면 파일이 이 KAC보다 오래돼 로그인할 수 없습니다. 먼저 실행하세요: npm run build (the web build is older than the server)');
  if (!/^(127\.|\[::1\]$)/.test(ADDRESS.host) || ADDRESS.bind !== ADDRESS.host.replace(/^\[(.*)\]$/, '$1')) console.warn(`⚠ KAC가 ${ADDRESS.bind}에 바인딩되었습니다. 접속 가능한 누구나 토큰만 있으면 클러스터를 관리할 수 있습니다.`);
  console.log(`\n  HackNyang KAC — Kubernetes Administration Center${process.env.KAC_SAMPLE === '1' ? '  [샘플 데이터 모드]' : ''}`);
  console.log(`  클러스터: ${r.ok ? '연결 설정 로드됨' : `미연결 — ${r.error}`}`);
  console.log(`  접속 주소 (토큰 포함): http://${process.env.KAC_DEV ? '127.0.0.1:5174' : `${ADDRESS.host}:${PORT}`}/auth?token=${TOKEN}\n`);
}
