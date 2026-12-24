// KAC server entry. Host process on the admin VM (outside the cluster), binds 127.0.0.1:8003 by default.
// Access: one-time token URL → HttpOnly SameSite=Strict cookie. Host/Origin checked (DNS rebinding / CSRF),
// and state-changing requests must carry the X-KAC-Request header (cannot be sent by cross-site forms).
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, TOKEN } from './lib/store.ts';
import { loadConfig } from './lib/kube.ts';
import { apiRoutes } from './routes/api.ts';
import { allowedHostList, forwardHosts, insteadOfLocalhost, kacAddress } from './lib/address.ts';
import { newSession, pageKey, safeEq, SESSION_SECONDS, validSession } from './lib/session.ts';
import { forwardOn } from './lib/stream.ts';

const PORT = +(process.env.KAC_PORT || 8003);
const ADDRESS = (() => { try { return kacAddress(); } catch (e: any) { if (!import.meta.main) throw e; console.error(e.message); process.exit(1); } })();
const allowedHosts = allowedHostList(ADDRESS, PORT);
const LOCALHOST = /^localhost(:|$)/;
forwardOn(forwardHosts(ADDRESS, allowedHosts));

export async function build() {
  // the address of a sign-in holds the token: request logs get the path only
  const app = Fastify({ logger: { level: process.env.KAC_LOG || 'warn', serializers: { req: (r) => ({ method: r.method, url: r.url.split('?')[0] }) } }, bodyLimit: 5 * 1024 * 1024 });

  app.addHook('onRequest', async (req, reply) => {
    const host = req.headers.host ?? '';
    if (!allowedHosts.has(host)) return reply.code(421).send({ error: 'invalid_host', message: `Host '${host}' 허용되지 않음 (KAC_ALLOWED_HOSTS로 추가)` });
    const origin = req.headers.origin;
    if (origin && !allowedHosts.has(origin.replace(/^https?:\/\//, ''))) return reply.code(403).send({ error: 'invalid_origin' });
    if (req.url.startsWith('/auth')) {
      // Cookies ignore ports, so KAC lives on one loopback name and port-forward links use another: a Pod's page never gets the cookie.
      if (LOCALHOST.test(host)) return reply.header('Set-Cookie', 'kac_token=; Path=/; Max-Age=0').redirect(`http://${insteadOfLocalhost(ADDRESS, PORT, host)}${req.url}`);
      const t = new URL(req.url, 'http://x').searchParams.get('token') ?? '';
      if (safeEq(t, TOKEN)) {
        reply.header('Set-Cookie', `kac_token=${newSession(TOKEN)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_SECONDS}`);
        return reply.redirect(`/#k=${pageKey(TOKEN)}`);
      }
      return reply.code(401).type('text/html').send('<meta charset="utf-8"><p>토큰이 올바르지 않습니다. 서버 콘솔에 출력된 접속 주소를 사용하세요.</p>');
    }
    // Decide by the matched route, not the address text: the router accepts several spellings of one address.
    if ((req.routeOptions.url ?? '').startsWith('/api/')) {
      // all of them: another program on this address can set a cookie of the same name, and must not be able to lock KAC's out
      const cookies = [...(req.headers.cookie ?? '').matchAll(/(?:^|;\s*)kac_token=([a-f0-9.]+)/g)].slice(0, 20).map((m) => m[1]);
      // the token itself is accepted too: whoever has it can sign in anyway (scripts, and browsers that signed in before the cookie changed)
      const key = String(req.headers['x-kac-key'] ?? (req.query as any)?.key ?? '');
      if (!cookies.some((c) => (validSession(TOKEN, c) && safeEq(key, pageKey(TOKEN))) || safeEq(c, TOKEN))) return reply.code(401).send({ error: 'unauthorized', message: 'KAC 접속 토큰이 필요합니다. 서버 콘솔에 출력된 접속 주소로 여세요.' });
      if (req.method !== 'GET' && req.headers['x-kac-request'] !== '1') return reply.code(403).send({ error: 'csrf', message: 'X-KAC-Request 헤더 없음' });
    }
    reply.header('X-Frame-Options', 'DENY').header('Referrer-Policy', 'no-referrer');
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
  if (!process.env.KAC_DEV && existsSync(built) && !readdirSync(built).some((f) => f.endsWith('.js') && readFileSync(join(built, f), 'utf8').includes('X-KAC-Key'))) console.warn('⚠ 화면 파일이 이 KAC보다 오래돼 로그인할 수 없습니다. 먼저 실행하세요: npm run build (the web build is older than the server)');
  if (!/^(127\.|\[::1\]$)/.test(ADDRESS.host) || ADDRESS.bind !== ADDRESS.host.replace(/^\[(.*)\]$/, '$1')) console.warn(`⚠ KAC가 ${ADDRESS.bind}에 바인딩되었습니다. 접속 가능한 누구나 토큰만 있으면 클러스터를 관리할 수 있습니다.`);
  console.log(`\n  HackNyang KAC — Kubernetes Administration Center${process.env.KAC_SAMPLE === '1' ? '  [샘플 데이터 모드]' : ''}`);
  console.log(`  클러스터: ${r.ok ? '연결 설정 로드됨' : `미연결 — ${r.error}`}`);
  console.log(`  접속 주소 (토큰 포함): http://${process.env.KAC_DEV ? '127.0.0.1:5174' : `${ADDRESS.host}:${PORT}`}/auth?token=${TOKEN}\n`);
}
