// The sign-in: the cookie is not the access token, it ends on the server too, and alone it opens nothing.
import { it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let app: any, TOKEN = ''; const host = '127.0.0.1:8003';
beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kac-session-')); process.env.KAC_DATA_DIR = dir; process.env.KAC_KUBECONFIG = join(dir, 'none');
  TOKEN = (await import('../../apps/server/lib/store.ts')).TOKEN; app = await (await import('../../apps/server/main.ts')).build();
});
afterAll(() => app.close());
const signIn = async () => { const h = (await app.inject({ url: `/auth?token=${TOKEN}`, headers: { host } })).headers; return { set: h['set-cookie'] as string, cookie: (h['set-cookie'] as string).split(';')[0], key: String(h.location).replace('/#k=', '') }; };
const status = async (cookie: string, key?: string, url = '/api/audit') => (await app.inject({ url, headers: { host, cookie, ...(key === undefined ? {} : { 'x-kac-key': key }) } })).statusCode;

it('neither the cookie nor the key holds the token or can be turned into a new sign-in', async () => {
  const s = await signIn(); expect(s.set).toMatch(/HttpOnly; SameSite=Strict; Path=\/; Max-Age=43200$/); expect(await status(s.cookie, s.key)).toBe(200);
  for (const x of [s.cookie.split('=')[1], s.key]) { expect(x).not.toContain(TOKEN); expect((await app.inject({ url: `/auth?token=${x}`, headers: { host } })).statusCode).toBe(401); }
});
it("the cookie alone, which every port of KAC's address receives, opens nothing", async () => {
  const s = await signIn(); for (const key of [undefined, '', 'x', s.key.replace(/.$/, (c) => (c === '0' ? '1' : '0'))]) expect(await status(s.cookie, key)).toBe(401);
  expect(await status('', s.key)).toBe(401); // nor does the key
  expect(await status(s.cookie, undefined, `/api/audit?key=${s.key}`)).toBe(200); // EventSource cannot send a header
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
it('the page takes the key out of the address, keeps it for its own origin and sends it with every request', async () => {
  const kept: Record<string, string> = {}; const g = globalThis as any; const old = { localStorage: g.localStorage, fetch: g.fetch }; const sent: any[] = []; const past: string[] = [];
  Object.defineProperty(g, 'localStorage', { configurable: true, value: { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; } } }); g.fetch = async (u: string, o: any) => { sent.push([u, o.headers]); return new Response('{}'); };
  try {
    const { takeKey } = await import('../../apps/web/src/lib/key.ts'); const { api, clusterParam } = await import('../../apps/web/src/lib/api.ts'); const { key } = await signIn();
    const history = { replaceState: (_s: any, _t: string, u: string) => { past.push(u); } } as any;
    takeKey({ hash: '#/overview' }, history); expect(past).toEqual([]); takeKey({ hash: `#k=${key}` }, history); expect(past).toEqual(['/']); expect(Object.values(kept)).toEqual([key]);
    await api('/audit'); expect(sent[0][1]['X-KAC-Key']).toBe(key); expect(clusterParam()).toBe(`&key=${key}`);
  } finally { g.fetch = old.fetch; Object.defineProperty(g, 'localStorage', { configurable: true, value: old.localStorage }); }
});
