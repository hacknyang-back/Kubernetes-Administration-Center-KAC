// KAC_HOST: the address that KAC prints, the Host names it answers, where localhost is sent and where port-forwards open must agree.
import { makeProof } from '../../packages/core/proof.ts';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startFake } from '../fixtures/fake-kube.ts';

let fake: any, kc = ''; const running: ChildProcess[] = [];
const v6 = Object.values(networkInterfaces()).flat().some((x) => x?.address === '::1');
beforeAll(async () => {
  fake = await startFake(0); kc = join(mkdtempSync(join(tmpdir(), 'kac-host-')), 'kc');
  writeFileSync(kc, `apiVersion: v1\nkind: Config\ncurrent-context: a\nusers: [{ name: u, user: { token: t } }]\nclusters: [{ name: a, cluster: { server: "http://127.0.0.1:${fake.port}", insecure-skip-tls-verify: true } }]\ncontexts: [{ name: a, context: { cluster: a, user: u } }]\n`);
});
afterAll(() => { for (const p of running) p.kill(); fake.close(); });

const freePort = () => new Promise<number>((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as any).port; s.close(() => res(p)); }); });
/** A real KAC process; `link` is the sign-in address that it prints. */
async function start(KAC_HOST: string, more: Record<string, string> = {}) {
  const port = await freePort(); let out = '';
  const kac = spawn(process.execPath, [resolve(import.meta.dirname, '../../apps/server/main.ts')], { env: { ...process.env, KAC_HOST, KAC_PORT: String(port), KAC_ALLOWED_HOSTS: '', KAC_DATA_DIR: mkdtempSync(join(tmpdir(), 'kac-host-')), KAC_KUBECONFIG: kc, ...more } }); running.push(kac);
  const ended = new Promise<number | null>((r) => kac.on('exit', r)); kac.stdout.on('data', (c) => (out += c)); kac.stderr.on('data', (c) => (out += c));
  for (let i = 0; i < 200 && !/auth\?token=/.test(out) && kac.exitCode === null; i++) await new Promise((r) => setTimeout(r, 50));
  return { port, ended, out: () => out, link: /http:\/\/\S+\/auth\?token=[a-f0-9]+/.exec(out)?.[0] ?? '' };
}
type Signed = { cookie: string; key: string };
/** Like a browser: the Host header is the host of the address. `connect` goes to another address with the same header. */
const ask = (url: string, o: { as?: Signed; body?: any; connect?: string } = {}) => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((res, rej) => {
  const u = new URL(url); const r = http.request({ host: o.connect ?? u.hostname.replace(/[[\]]/g, ''), port: u.port, path: u.pathname + u.search, method: o.body ? 'POST' : 'GET', agent: false, headers: { host: u.host, 'x-kac-request': '1', 'content-type': 'application/json', ...(o.as ? { cookie: o.as.cookie, 'x-kac-proof': makeProof(o.as.key, Date.now(), o.body ? 'POST' : 'GET', u.host, u.pathname + u.search, o.body ? JSON.stringify(o.body) : '') } : {}) } }, (rs) => { let b = ''; rs.on('data', (c) => (b += c)); rs.on('end', () => res({ status: rs.statusCode!, headers: rs.headers, body: b })); });
  r.on('error', rej); r.end(o.body ? JSON.stringify(o.body) : undefined);
});
const signIn = async (link: string): Promise<Signed> => { const r = await ask(link); expect(r.status).toBe(302); expect(r.headers.location).toMatch(/^\/#k=/); return { cookie: r.headers['set-cookie']![0].split(';')[0], key: r.headers.location!.slice(4).split('.')[0] }; };

describe('the printed address works', () => {
  it.each(['127.0.0.1', 'localhost', '127.0.0.2', '0.0.0.0', ...(v6 ? ['::1', '[::1]', '0:0:0:0:0:0:0:1'] : [])])('KAC_HOST=%s', async (host) => {
    const k = await start(host); expect(k.link, k.out()).not.toBe(''); const as = await signIn(k.link);
    expect((await ask(new URL('/api/audit', k.link).href, { as })).status).toBe(200);
  }, 20_000);
  it.runIf(v6)('KAC_HOST=::1: a sign-in on localhost arrives at [::1], not at an address where KAC does not listen', async () => {
    const k = await start('::1'); const r = await ask(k.link.replace('[::1]', 'localhost'), { connect: '::1' });
    expect(r.status).toBe(302); expect(r.headers.location).toBe(k.link); await signIn(r.headers.location!);
  }, 20_000);
  it('KAC_HOST=::1 without a socket (also on computers without IPv6): both names lead to one sign-in', async () => {
    vi.resetModules(); const old = { ...process.env }; Object.assign(process.env, { KAC_HOST: '::1', KAC_PORT: '8003', KAC_DATA_DIR: mkdtempSync(join(tmpdir(), 'kac-host-')), KAC_KUBECONFIG: kc, KAC_ALLOWED_HOSTS: '' });
    try {
      const { TOKEN } = await import('../../apps/server/lib/store.ts'); const app = await (await import('../../apps/server/main.ts')).build(); const auth = (host: string) => app.inject({ url: `/auth?token=${TOKEN}`, headers: { host } });
      const r = await auth('localhost:8003'); expect(r.statusCode).toBe(302); expect(r.headers.location).toBe(`http://[::1]:8003/auth?token=${TOKEN}`);
      const s = await auth('[::1]:8003'); expect(s.statusCode).toBe(302); expect(s.headers.location).toMatch(/^\/#k=/);
      expect((await app.inject({ url: '/api/audit', headers: { host: '[::1]:8003', origin: 'http://[::1]:8003', cookie: String(s.headers['set-cookie']).split(';')[0], 'x-kac-proof': makeProof(String(s.headers.location).slice(4).split('.')[0], Date.now(), 'GET', '[::1]:8003', '/api/audit') } })).statusCode).toBe(200); await app.close();
    } finally { process.env = old; vi.resetModules(); }
  });
  it('the token is not printed for an address that KAC does not own', async () => {
    const k = await start('127.0.0.2'); expect(new URL(k.link).hostname).toBe('127.0.0.2'); // another program may listen on 127.0.0.1
  }, 20_000);
  it.runIf(!v6)('KAC_HOST=::1 on a computer without IPv6: says so and ends', async () => { const k = await start('::1'); expect(await k.ended).toBe(1); expect(k.out()).toContain('KAC_HOST=::1'); expect(k.out()).not.toContain('token='); }, 20_000);
  it.each(['a b', '127.0.0.1:8003', 'http://127.0.0.1', '203.0.113.7'])('KAC_HOST=%s: says what is wrong and ends', async (host) => {
    const k = await start(host); expect(await k.ended).toBe(1); expect(k.out()).toContain('KAC_HOST'); expect(k.out()).not.toContain('token=');
  }, 20_000);
});

describe('while KAC is off another program may answer on its address', () => {
  it('nothing that a page, the last sign-in address or a script sends there opens KAC once it is back; the new address and the token file do', async () => {
    const KAC_DATA_DIR = mkdtempSync(join(tmpdir(), 'kac-off-')), KAC_PORT = String(await freePort()), file = () => readFileSync(join(KAC_DATA_DIR, 'token'), 'utf8'); const at = (p: string) => `http://127.0.0.1:${KAC_PORT}${p}`;
    let k = await start('127.0.0.1', { KAC_DATA_DIR, KAC_PORT }); const first = k.link, as = await signIn(first), script = { cookie: `kac_token=${file()}` }; const raw = (path: string, headers: any) => new Promise<number>((ok, no) => http.get(at(path), { agent: false, headers }, (r) => { r.resume(); ok(r.statusCode!); }).on('error', no));
    expect(await raw('/api/audit', script)).toBe(200); running.at(-1)!.kill(); await k.ended;
    const heard: any[] = []; const other = http.createServer((q, s) => { heard.push({ url: q.url, headers: { cookie: q.headers.cookie ?? '', 'x-kac-proof': q.headers['x-kac-proof'] ?? '' } }); s.end(); }); await new Promise<void>((r) => other.listen(+KAC_PORT, '127.0.0.1', r));
    await ask(at('/api/audit'), { as }); await ask(first); await raw('/api/audit', script); expect(heard).toHaveLength(3); await new Promise((r) => other.close(r));
    k = await start('127.0.0.1', { KAC_DATA_DIR, KAC_PORT }); expect(k.link).not.toBe(first); for (const h of heard) expect(await raw(h.url, h.headers), h.url).toBe(401);
    await signIn(k.link); expect(await raw('/api/audit', { cookie: `kac_token=${file()}` })).toBe(200);
  }, 30_000);
  it('a second KAC that finds the port taken leaves the token file of the first alone', async () => {
    const KAC_DATA_DIR = mkdtempSync(join(tmpdir(), 'kac-two-')), KAC_PORT = String(await freePort()); await start('127.0.0.1', { KAC_DATA_DIR, KAC_PORT }); const token = readFileSync(join(KAC_DATA_DIR, 'token'), 'utf8');
    const two = await start('127.0.0.1', { KAC_DATA_DIR, KAC_PORT }); expect(await two.ended).toBe(1); expect(two.out()).not.toContain('token='); expect(readFileSync(join(KAC_DATA_DIR, 'token'), 'utf8')).toBe(token);
  }, 30_000);
  it('KAC takes the other address that localhost may lead to, answers there like on its own, and says so when it is taken', async () => {
    const { alsoHeld, kacAddress } = await import('../../apps/server/lib/address.ts'); expect(['127.0.0.1', 'localhost', '0.0.0.0', '::1', '127.0.0.2', '192.168.0.10'].map((h) => alsoHeld(kacAddress(h)))).toEqual([['::1'], ['::1'], ['::1'], ['127.0.0.1'], [], []]);
    process.env.KAC_DATA_DIR = mkdtempSync(join(tmpdir(), 'kac-also-')); vi.resetModules(); const { build, listenAlso } = await import('../../apps/server/main.ts'); const app = await build(); const port = await freePort(); await app.listen({ port, host: '127.0.0.1' });
    expect(await listenAlso(app as any, '127.0.0.4', port)).toBe(null); expect((await ask(`http://localhost:8003/auth?token=x`.replace('8003', String(port)), { connect: '127.0.0.4' })).status).toBe(421); // the same rules: this app was built for port 8003
    expect(await listenAlso(app as any, '127.0.0.4', port)).toBe('EADDRINUSE'); await app.close(); const s = net.createServer(); await new Promise<void>((r) => s.listen(port, '127.0.0.4', r)); s.close(); // given back with KAC
  }, 20_000);
  it.runIf(v6)('with IPv6: localhost at ::1 is KAC, too', async () => { const k = await start('127.0.0.1'); const r = await ask(k.link.replace('127.0.0.1', 'localhost'), { connect: '::1' }); expect(r.status).toBe(302); expect(r.headers.location).toBe(k.link); }, 20_000);
});

describe("a port-forward never opens on an address that has KAC's cookie", () => {
  const POD = { namespace: 'kac-demo', name: 'db-0', port: 5432 };
  const forward = async (k: { link: string }) => { const as = await signIn(k.link); const at = (p: string) => new URL(p, k.link).href; await ask(at('/api/mode'), { as, body: { mode: 'admin' } }); return JSON.parse((await ask(at('/api/portforward'), { as, body: POD })).body); };
  it('KAC_HOST=127.0.0.2', async () => { const k = await start('127.0.0.2'); const f = await forward(k); expect(f.localPort).toBeGreaterThan(0); expect(f.localHost).not.toBe('127.0.0.2'); }, 20_000);
  it('KAC_HOST=0.0.0.0 with KAC_ALLOWED_HOSTS=127.0.0.2:<port>', async () => {
    const port = String(await freePort()); const k = await start('0.0.0.0', { KAC_PORT: port, KAC_ALLOWED_HOSTS: ` 127.0.0.2:${port}` }); const f = await forward(k); expect(f.localPort).toBeGreaterThan(0); expect(['127.0.0.1', '127.0.0.2']).not.toContain(f.localHost);
  }, 20_000);
  it('KAC_ALLOWED_HOSTS: a browser sends the short spelling; localhost of a tunnel or of the dev server stays on 127.0.0.1', async () => {
    const { allowedHostList, insteadOfLocalhost, kacAddress } = await import('../../apps/server/lib/address.ts'); const v6 = kacAddress('::1');
    const all = allowedHostList(kacAddress('127.0.0.1'), 8003, 'KAC.Example:8443, [0:0:0:0:0:0:0:1]:9000,kac.lan', false); for (const h of ['kac.example:8443', '[::1]:9000', 'kac.lan']) expect(all).toContain(h); expect(all).not.toContain('kac.example');
    expect(insteadOfLocalhost(v6, 8003, 'localhost:8003')).toBe('[::1]:8003'); expect(insteadOfLocalhost(v6, 8003, 'localhost:5174')).toBe('127.0.0.1:5174'); expect(allowedHostList(v6, 8003, '', true)).toContain('127.0.0.1:5174');
  });
  it('every spelling of an own address is left out', async () => {
    const { allowedHostList, forwardHosts, kacAddress } = await import('../../apps/server/lib/address.ts');
    const left = (host: string, extra = '') => { const a = kacAddress(host); return forwardHosts(a, allowedHostList(a, 8003, extra, false)); };
    expect(left('127.0.0.1')).toEqual(['127.0.0.2', '127.0.0.3', '::1']);
    for (const h of ['::1', '[::1]', '0:0:0:0:0:0:0:1']) expect(left(h)).toEqual(['127.0.0.2', '127.0.0.3']);
    expect(left('127.0.0.1', '[::1]:9000, 127.0.0.2')).toEqual(['127.0.0.3']);
  });
});
