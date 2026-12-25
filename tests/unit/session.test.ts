// The sign-in: the cookie is not the access token, it ends on the server too, and alone it opens nothing.
import { it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import net from 'node:net';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { digest, hmac, makeProof } from '../../packages/core/proof.ts';

let app: any, store: any, RENEW: any, TOKEN = ''; const host = '127.0.0.1:8003';
beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kac-session-')); process.env.KAC_DATA_DIR = dir; process.env.KAC_KUBECONFIG = join(dir, 'none');
  store = await import('../../apps/server/lib/store.ts'); TOKEN = store.TOKEN; const main = await import('../../apps/server/main.ts'); RENEW = main.RENEW; app = await main.build();
});
afterAll(() => app.close());
const signIn = async () => { const h = (await app.inject({ url: `/auth?token=${TOKEN}`, headers: { host } })).headers; return { set: h['set-cookie'] as string, cookie: (h['set-cookie'] as string).split(';')[0], key: String(h.location).replace('/#k=', '').split('.')[0] }; };
const status = async (cookie: string, key?: string, url = '/api/audit') => (await app.inject({ url, headers: { host, cookie, ...(key === undefined ? {} : { 'x-kac-proof': makeProof(key, Date.now(), 'GET', host, url) }) } })).statusCode;

it('neither the cookie nor the key holds the token or can be turned into a new sign-in', async () => {
  const s = await signIn(); expect(s.set).toMatch(/HttpOnly; SameSite=Strict; Path=\/; Max-Age=43200$/); expect(await status(s.cookie, s.key)).toBe(200);
  for (const x of [s.cookie.split('=')[1], s.key]) { expect(x).not.toContain(TOKEN); expect((await app.inject({ url: `/auth?token=${x}`, headers: { host } })).statusCode).toBe(401); }
});
it("the cookie alone, which every port of KAC's address receives, opens nothing", async () => {
  const s = await signIn(); for (const key of [undefined, '', 'x', s.key.replace(/.$/, (c) => (c === '0' ? '1' : '0'))]) expect(await status(s.cookie, key)).toBe(401);
  expect(await status('', s.key)).toBe(401); // nor does the key
  expect(await status(s.cookie, undefined, `/api/audit?proof=${makeProof(s.key, Date.now(), 'GET', host, '/api/audit')}`)).toBe(200); // EventSource cannot send a header
  expect(await status(s.cookie, (await signIn()).key)).toBe(401); // nor the key of another sign-in
  for (const h of [{ 'x-kac-key': s.key }, { 'x-kac-proof': s.key }]) expect((await app.inject({ url: '/api/audit', headers: { host, cookie: s.cookie, ...h } })).statusCode).toBe(401); // the key itself is no proof
});
it('a cookie of the same name from another program on this address does not lock the user out', async () => {
  const s = await signIn(); for (const other of ['abc', '1.2.3', 'f'.repeat(48)]) { expect(await status(`kac_token=${other}; ${s.cookie}`, s.key)).toBe(200); expect(await status(`kac_token=${other}`, s.key)).toBe(401); }
});
it('it ends after 12 hours on the server, not only in the browser', async () => {
  const s = await signIn(); const now = Date.now;
  try { Date.now = () => now() + 11.9 * 3600_000; expect(await status(s.cookie, s.key)).toBe(200); Date.now = () => now() + 12.1 * 3600_000; expect(await status(s.cookie, s.key)).toBe(401); } finally { Date.now = now; }
});
it('a changed end time, another signature or another token is refused', async () => {
  const { newSession, validSession } = await import('../../apps/server/lib/session.ts'); const { key } = await signIn();
  const [end, id, sig] = newSession(TOKEN).split('.');
  for (const bad of [`${+end + 9999}.${id}.${sig}`, `${end}.${'0'.repeat(16)}.${sig}`, `${end}.${id}.${'0'.repeat(64)}`, `${end}.${id}`, `${end}.${id}.${sig}.1`, '', '..']) expect(await status(`kac_token=${bad}`, key)).toBe(401);
  expect(validSession('b'.repeat(48), `${end}.${id}.${sig}`)).toBe(false);
});
it('a login ends when KAC stops: what was gathered on the address meanwhile is worth nothing', async () => {
  const one = await import('../../apps/server/lib/session.ts'); vi.resetModules(); const again = await import('../../apps/server/lib/session.ts');
  const s = one.newSession(TOKEN); expect(one.validSession(TOKEN, s)).toBe(true); expect(again.validSession(TOKEN, s)).toBe(false); expect(again.pageKey(TOKEN, s)).not.toBe(one.pageKey(TOKEN, s));
});
it('own SHA-256 and HMAC agree with node on every length and on text that is not ASCII', () => {
  for (let n = 0; n < 200; n++) { const t = randomBytes(n).toString('latin1') + '가🙂', k = randomBytes(n % 90).toString('hex'); expect(digest(t)).toBe(createHash('sha256').update(t).digest('hex')); expect(hmac(k, t)).toBe(createHmac('sha256', k).update(t).digest('hex')); }
});
it('what a program on the address of a stopped KAC hears opens nothing else: one request, one address, two minutes', async () => {
  const s = await signIn(), at = Date.now(); const send = async (method: string, url: string, proof: string, payload?: string, h = host) => (await app.inject({ method, url, payload, headers: { host: h, cookie: s.cookie, 'x-kac-proof': proof, 'x-kac-request': '1', 'content-type': 'application/json' } })).statusCode;
  const heard = makeProof(s.key, at, 'GET', host, '/api/audit'); expect(heard).not.toContain(s.key); expect(await send('GET', '/api/audit', heard)).toBe(200);
  expect(await send('GET', '/api/session', heard)).toBe(401); expect(await send('GET', '/api/audit?x=1', heard)).toBe(401); expect(await send('POST', '/api/mode', heard, '{"mode":"admin"}')).toBe(401);
  expect(await send('GET', '/api/audit', makeProof(s.key, at, 'GET', '127.0.0.1:8013', '/api/audit'))).toBe(401); // passed on from another port
  for (const off of [-121_000, 121_000]) expect(await send('GET', '/api/audit', makeProof(s.key, at + off, 'GET', host, '/api/audit'))).toBe(401);
  const read = makeProof(s.key, at, 'POST', host, '/api/mode', '{"mode":"read"}'); expect(await send('POST', '/api/mode', read, '{"mode":"admin"}')).toBe(401); expect(await send('POST', '/api/mode', read)).toBe(401); // the content is signed too
  expect((await app.inject({ url: '/api/session', headers: { host, cookie: `kac_token=${TOKEN}` } })).json().mode).toBe('read'); expect(await send('POST', '/api/mode', read, '{"mode":"read"}')).toBe(200);
});
it('a browser that still holds the access token as its cookie has to sign in again; a script may use it', async () => {
  const get = async (h: object) => (await app.inject({ url: '/api/audit', headers: { host, cookie: `kac_token=${TOKEN}`, ...h } })).statusCode; expect(await get({})).toBe(200); expect(await get({ 'sec-fetch-site': 'same-origin' })).toBe(401);
});
it('the page takes the key out of the address, keeps it for its own origin and never sends it', async () => {
  const kept: Record<string, string> = {}; const g = globalThis as any; const old = { localStorage: g.localStorage, fetch: g.fetch, location: g.location }; g.location = { host }; const sent: any[] = []; const past: string[] = [];
  Object.defineProperty(g, 'localStorage', { configurable: true, value: { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; } } }); g.fetch = async (u: string, o: any) => { sent.push([u, o.headers]); return new Response('{}'); };
  try {
    const { signed, takeKey } = await import('../../apps/web/src/lib/key.ts'); const { api, clusterParam } = await import('../../apps/web/src/lib/api.ts'); const { key } = await signIn();
    const history = { replaceState: (_s: any, _t: string, u: string) => { past.push(u); } } as any;
    await takeKey({ hash: '#/overview' }, history); expect(past).toEqual([]); await takeKey({ hash: `#k=${key}.${Date.now() + 3600_000}` }, history); expect(past).toEqual(['/']); expect(Object.values(kept)[0]).toMatch(new RegExp(`^${key}\\.\\d+$`));
    const made = `#k=${'0'.repeat(64)}.${Date.now()}`, before = { ...kept }; const answer = g.fetch; // a web site leads here with a made-up key: the user stays signed in
    g.fetch = async () => new Response('{}', { status: 401 }); await takeKey({ hash: made }, history); expect(kept).toEqual(before); expect(past).toEqual(['/', '/']);
    g.fetch = async () => new Response('{}'); const again = (await signIn()).key; await takeKey({ hash: `#k=${again}.${Date.now()}` }, history); expect(Object.values(kept)[0]).toContain(again); // a real sign-in replaces the key of the last one
    Object.assign(kept, before); g.fetch = answer;
    await api('/audit'); const proof = sent[0][1]['X-KAC-Proof']; expect(JSON.stringify(sent)).not.toContain(key); expect(+proof.split('.')[0]).toBeGreaterThan(Date.now() + 3500_000); // KAC's clock, learned at the sign-in
    expect(proof).toBe(makeProof(key, +proof.split('.')[0], 'GET', host, '/api/audit')); expect(clusterParam()).toBe(''); expect(signed('/api/watch?gvr=a')).toMatch(/^\/api\/watch\?gvr=a&proof=\d{13}\.[a-f0-9]{64}\.[a-f0-9]{64}$/); expect(signed('/api/watch?gvr=a')).not.toContain(key);
  } finally { g.fetch = old.fetch; g.location = old.location; Object.defineProperty(g, 'localStorage', { configurable: true, value: old.localStorage }); }
});

it('what another program left on this address does not stay: cached pages, a worker, scripts from elsewhere', async () => {
  const get = (url: string, more = {}) => app.inject({ url, headers: { host, ...more } });
  expect((await get(`/auth?token=${TOKEN}`)).headers['clear-site-data']).toBe('"cache"'); // not "storage": learning progress is kept there
  expect(app.server.requestTimeout).toBeGreaterThan(0);
  const worker = await get('/sw.js', { 'service-worker': 'script' }); expect(worker.headers['content-type']).toContain('javascript'); expect(worker.body).toContain('unregister()'); expect(worker.body).not.toContain('fetch');
  const csp = String((await get('/')).headers['content-security-policy']); expect(csp).toContain("script-src 'self';"); expect(csp).toContain("connect-src 'self'"); expect(csp).not.toMatch(/script-src[^;]*unsafe/);
});

it('a worker that another program left saw the sign-in first: its visit ends every sign-in, the address and the token at once', async () => {
  Object.assign(RENEW, { everyMs: 0, tellMs: 0 }); // the test before this one already asked
  TOKEN = store.TOKEN; const s = await signIn(), old = TOKEN; expect(await status(s.cookie, s.key)).toBe(200); store.setMode('admin'); const said = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try { await app.inject({ url: '/any.js', headers: { host, 'service-worker': 'script' } }); expect(said.mock.calls.join()).toContain(`/auth?token=${store.TOKEN}`); } finally { said.mockRestore(); }
  expect(store.TOKEN).not.toBe(old); expect(store.getMode()).toBe('read'); expect(await status(s.cookie, s.key)).toBe(401); expect((await app.inject({ url: `/auth?token=${old}`, headers: { host } })).statusCode).toBe(401); expect(await status(`kac_token=${old}`)).toBe(401);
  TOKEN = store.TOKEN; const n = await signIn(); expect(await status(n.cookie, n.key)).toBe(200); expect(store.readAudit()[0].action).toBe('login.renewed');
});
it('asking for that over and over neither wears the sign-ins out faster nor fills the audit log, and the last one asked for still counts', async () => {
  Object.assign(RENEW, { everyMs: 400, tellMs: 60_000 }); const said = vi.spyOn(console, 'warn').mockImplementation(() => {}), ask = () => app.inject({ url: '/any.js', headers: { host, 'service-worker': 'script' } }), lines = () => store.readAudit().filter((e: any) => e.action === 'login.renewed').length;
  try {
    await new Promise((r) => setTimeout(r, 450)); const was = lines(), first = store.TOKEN; await ask(); const second = store.TOKEN; expect(second).not.toBe(first); for (let i = 0; i < 50; i++) await ask(); expect(store.TOKEN).toBe(second); expect(lines()).toBe(was);
    await vi.waitFor(() => expect(store.TOKEN).not.toBe(second), 2000); expect(said.mock.calls.length).toBe(2); expect(said.mock.calls.join()).toContain(`/auth?token=${store.TOKEN}`); const third = store.TOKEN; await new Promise((r) => setTimeout(r, 500)); expect(store.TOKEN).toBe(third);
  } finally { said.mockRestore(); TOKEN = store.TOKEN; }
});
it('every kind of answer has the protecting headers, refusals too, and nothing of the cluster or the sign-in is stored by the browser', async () => {
  const s = await signIn(); const proof = (url: string) => ({ cookie: s.cookie, 'x-kac-proof': makeProof(s.key, Date.now(), 'GET', host, url) });
  const table: [string, object, number][] = [[`/auth?token=${TOKEN}`, {}, 302], ['/auth?token=x', {}, 401], ['/api/audit', {}, 401], ['/api/audit', proof('/api/audit'), 200], ['/api/audit', { ...proof('/api/audit'), origin: 'http://evil.example' }, 403], ['/api/audit', { host: 'evil.example' }, 421]];
  for (const [url, headers, code] of table) { const r = await app.inject({ url, headers: { host, ...headers } }); expect(r.statusCode, url).toBe(code); expect(r.headers['content-security-policy'], url).toContain("default-src 'none'"); expect(r.headers).toMatchObject({ 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store' }); }
});
it('content for an address that KAC does not have is refused before it is read', async () => {
  await app.listen({ port: 0, host: '127.0.0.1' }); const { port } = app.server.address(); const started = Date.now();
  const said = await new Promise<string>((done) => { let got = ''; const c = net.connect(port, '127.0.0.1', () => c.write(`POST /zz HTTP/1.1\r\nHost: ${host}\r\nContent-Type: application/json\r\nContent-Length: 5000000\r\n\r\n{"a":`)); c.on('data', (x) => (got += x)); c.on('close', () => done(got)); });
  expect(said).toMatch(/^HTTP\/1\.1 404/); expect(Date.now() - started).toBeLessThan(2000);
});
