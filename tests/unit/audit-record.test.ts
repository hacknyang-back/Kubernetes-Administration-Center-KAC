// The audit record holds no secret that somebody typed, and nothing typed into it can make it say something else.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startFake } from '../fixtures/fake-kube.ts';

let app: any, fake: any, TOKEN = '', dir = '', kc = '', store: any, kube: any; const D = 'kac-demo'; const POD = { namespace: D, name: 'web-6d4cf56db6-k7x2p' };
let hook: (m: string, p: string, res: any) => any = () => {};
beforeAll(async () => {
  fake = await startFake(0, { intercept: (m, p, res) => hook(m, p, res) });
  dir = mkdtempSync(join(tmpdir(), 'kac-record-')); kc = join(dir, 'kc');
  writeFileSync(kc, good()); process.env.KAC_DATA_DIR = dir; process.env.KAC_KUBECONFIG = kc;
  store = await import('../../apps/server/lib/store.ts'); TOKEN = store.TOKEN; kube = await import('../../apps/server/lib/kube.ts');
  kube.loadConfig(); app = await (await import('../../apps/server/main.ts')).build();
});
afterAll(async () => { await app.close(); fake.close(); });
beforeEach(() => { hook = () => {}; writeFileSync(kc, good()); kube.loadConfig('a'); store.setMode('admin'); });
const good = (user = '{ token: t }') => `apiVersion: v1\nkind: Config\ncurrent-context: a\nusers: [{ name: u, user: ${user} }]\nclusters: [{ name: a, cluster: { server: "http://127.0.0.1:${fake.port}", insecure-skip-tls-verify: true } }]\ncontexts: [{ name: a, context: { cluster: a, user: u } }]\n`;
const h = () => ({ host: '127.0.0.1:8003', cookie: `kac_token=${TOKEN}`, 'x-kac-request': '1' });
const post = (u: string, payload: any) => app.inject({ method: 'POST', url: '/api' + u, headers: h(), payload });
const admin = () => post('/mode', { mode: 'admin' });
const file = () => readFileSync(join(dir, 'audit.jsonl'), 'utf8'); const lines = () => file().trim().split('\n');
const shown = async () => (await app.inject({ method: 'GET', url: '/api/audit', headers: h() })).json(); const last = async (action: string) => (await shown()).find((e: any) => e.action === action);
const answer = (code: number, body: any, headers = {}) => (m: string, p: string, res: any) => { if (m === 'PATCH') res.writeHead(code, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify(body)); };
const pod = `apiVersion: v1\nkind: Pod\nmetadata: { name: q, namespace: ${D} }\nspec: { containers: [{ name: a, image: b }] }\n`;

describe('no secrets in the record', () => {
  it.each([
    ['a value in an option', ['mysql', '-uroot', '-phunter2-A', '-e', 'select 1'], 'hunter2-A'],
    ['a value after an option', ['redis-cli', '-a', 'hunter2-B', 'ping'], 'hunter2-B'],
    ['a path-like value after an option', ['redis-cli', '-a', '/hunter2-C'], 'hunter2-C'],
    ['a value after =', ['tool', '--password=hunter2-D'], 'hunter2-D'],
    ['an environment assignment', ['env', 'PGPASSWORD=hunter2-E', 'psql'], 'hunter2-E'],
    ['a shell line', ['sh', '-c', 'echo hunter2-F | login'], 'hunter2-F'],
    ['a value as the first word', ['hunter2-I', 'x'], 'hunter2-I'],
    ['a value as the program of a known folder', ['/usr/bin/hunter2-J'], 'hunter2-J'],
    ['a value that starts with a slash', ['redis-cli', '/hunter2-K'], 'hunter2-K'],
    ['a value inside a known folder', ['cat', '/etc/hunter2-L/hosts'], 'hunter2-L'],
    ['a value named like a file at the root', ['cat', '/hunter2-M/'], 'hunter2-M'],
    ['a value that looks like an option', ['psql', '--hunter2-n'], 'hunter2-n'],
    ['an option-like value after an option', ['redis-cli', '-a', '--hunter2-o'], 'hunter2-o'],
    ['an assignment in the first word', ['PW=hunter2-G', 'x'], 'hunter2-G'],
  ])('exec: %s', async (_n, command, secret) => { await post('/exec', { ...POD, command }); expect(await last('pod.exec')).toBeTruthy(); expect(file()).not.toContain(secret); });
  it('exec: the program, its option names and plain paths stay readable, with the number of hidden arguments', async () => {
    await post('/exec', { ...POD, command: ['cat', '/etc/resolv.conf'] }); expect((await last('pod.exec')).target).toBe(`Pod ${D}/${POD.name} [web] $ cat /etc/resolv.conf`);
    await post('/exec', { ...POD, command: ['psql', '--user', 'bob', '-v', '--token=abc'] }); expect((await last('pod.exec')).target).toContain('$ psql --user ••• -v --token=••• (값 2개 가림');
  });
  it('exec: an unknown program or place is hidden and counted, the known start of a path stays', async () => {
    await post('/exec', { ...POD, command: ['mytool', '/etc/nginx/site-a', '/usr/local/bin'] }); expect((await last('pod.exec')).target).toContain('$ ••• /etc/nginx/••• /usr/local/bin (값 2개 가림');
    await post('/exec', { ...POD, command: ['/usr/local/bin/python3', '/'] }); expect((await last('pod.exec')).target).toContain('$ /usr/local/bin/python3 /');
  });
  it('exec: a long command cannot push what ran out of the record unnoticed', async () => {
    await post('/exec', { ...POD, command: ['ls', ...Array(60).fill('/tmp'), 'rm'] }); expect((await last('pod.exec')).target).toMatch(/외 \d+개/);
  });
  it('a kubeconfig that cannot be read: where, not what', async () => {
    const jwt = 'eyJhbGciOiJSUzI1NiJ9.hunter2-H'; const before = kube.configInfo().current;
    for (const bad of [`apiVersion: v1\nusers:\n- name: u\n  user:\n    token: ${jwt}\n   client: x\n`, `users: [{ name: u, user: { token: *${jwt.slice(-9)} } }]\n`]) {
      writeFileSync(kc, bad); const r = await post('/context', { context: 'a' }); expect(r.json().ok).toBe(false); expect(r.json().error).toMatch(/kubeconfig.*줄 \d+/); expect(r.body).not.toContain('hunter2-H'); expect(file()).not.toContain('hunter2-H');
    }
    expect(kube.configInfo().current).toBe(before);
  });
  it('what a login tool prints is not recorded', async () => {
    writeFileSync(kc, good(`{ exec: { apiVersion: client.authentication.k8s.io/v1, command: sh, args: ["-c", "echo password hunter2-I is wrong >&2; exit 1"], interactiveMode: Never } }`));
    await post('/context', { context: 'a' }); await admin(); const r = await post('/action/cordon', { name: 'worker-1', on: true }); expect(r.statusCode).toBeGreaterThanOrEqual(400);
    expect(await last('cordon')).toMatchObject({ result: 'error' }); expect(file()).not.toContain('hunter2-I');
  });
  it('a login tool that prints a token instead of JSON: neither recorded nor shown', async () => {
    writeFileSync(kc, good(`{ exec: { apiVersion: client.authentication.k8s.io/v1, command: echo, args: ["hunter2-Q"], interactiveMode: Never } }`));
    await post('/context', { context: 'a' }); await admin(); const r = await post('/action/cordon', { name: 'worker-1', on: true }); expect(r.statusCode).toBe(502); expect(r.json().error).toBe('config');
    expect(r.body).not.toContain('hunter2'); expect(file()).not.toContain('hunter2-Q');
  });
  it('a refused change: the reason and the field, not the value the API server quotes', async () => {
    hook = answer(422, { kind: 'Status', reason: 'Invalid', message: 'Pod "q" is invalid: spec.containers[0].env[0].value: Invalid value: "hunter2-J": must be short', details: { causes: [{ reason: 'FieldValueInvalid', field: 'spec.containers[0].env[0].value', message: 'Invalid value: "hunter2-J"' }, { field: 'metadata.annotations[hunter2-J]' }] } });
    const r = await post('/apply', { yaml: pod }); expect(r.body).toContain('hunter2-J'); // the person who typed it sees why
    const e = await last('apply'); expect(e).toMatchObject({ result: 'error', status: 422 }); expect(e.message).toContain('Invalid'); expect(e.message).toContain('spec.containers[0].env[0].value'); expect(file()).not.toContain('hunter2-J');
  });
  it('a webhook that repeats the object: its name only', async () => {
    hook = answer(400, { kind: 'Status', reason: 'hunter2-K', message: 'admission webhook "policy.example.com" denied the request: env DB_PASSWORD=hunter2-K is not allowed' });
    await post('/apply', { yaml: pod }); expect((await last('apply')).message).toContain('policy.example.com'); expect(file()).not.toContain('hunter2-K');
  });
  it('an answer that is no JSON is not quoted', async () => {
    hook = (m, p, res) => { if (m === 'PATCH') res.writeHead(200, { 'Content-Type': 'application/json' }).end('hunter2-L'); };
    await post('/apply', { yaml: pod }); expect(await last('apply')).toMatchObject({ result: 'error' }); expect(file()).not.toContain('hunter2-L');
  });
  it('warnings about a Secret are counted, not copied', async () => {
    hook = answer(200, { kind: 'Secret', metadata: { name: 's', namespace: D } }, { Warning: '299 - "stringData.pin: hunter2-M looks weak"' });
    const r = await post('/apply', { yaml: `apiVersion: v1\nkind: Secret\nmetadata: { name: s, namespace: ${D} }\nstringData: { pin: hunter2-M }\n` }); expect(r.body).toContain('hunter2-M');
    expect((await last('apply')).warnings.join()).toContain('1'); expect(file()).not.toContain('hunter2-M');
  });
  it('a warning about another kind: known words of the API server are kept, what a webhook wrote is counted', async () => {
    hook = answer(200, { kind: 'Pod', metadata: { name: 'q', namespace: D } }, { Warning: ['299 - "would violate PodSecurity \\"restricted:latest\\": hunter2-N"', '299 - "policy/v1beta1 PodDisruptionBudget is deprecated in v1.21+, unavailable in v1.25+; hunter2-O"', '299 - "env DB_PASSWORD=hunter2-P is a plain value"'] });
    const r = await post('/apply', { yaml: pod }); expect(r.body).toContain('hunter2-P'); // the person who applied it sees all of it
    expect((await last('apply')).warnings).toEqual(['would violate PodSecurity "restricted:latest"', 'policy/v1beta1 PodDisruptionBudget is deprecated in v1.21+, unavailable in v1.25+', '경고 1개 (내용은 기록하지 않음 · warnings not logged)']); expect(file()).not.toMatch(/hunter2-[NOP]/);
  });
});

describe('the record says what happened', () => {
  it('a context name must be text; control and direction characters are written out and long text is cut', async () => {
    const n = lines().length; for (const context of [{ a: 1 }, ['x'], 5]) expect((await post('/context', { context })).statusCode).toBe(400); expect(lines()).toHaveLength(n);
    await post('/context', { context: 'prod\u202eko\u0085\u2028\u0007 x' }); let e = await last('context.switch'); expect(e.target).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u); expect(e.target).toContain('\\u{202e}');
    await post('/context', { context: 'A'.repeat(200_000) }); e = await last('context.switch'); expect(e.target.length).toBeLessThan(1000); expect(lines().at(-1)!.length).toBeLessThan(3000);
  });
  it('stopping a port-forward that is not open records nothing', async () => {
    const n = lines().length; expect((await post('/portforward/stop', { id: 'Pod kube-system/etcd:2379 → stopped by admin' })).json().ok).toBe(false); expect(lines()).toHaveLength(n);
  });
  it('rollback: a revision that is no number is refused, and the record names the revision that was used', async () => {
    for (const revision of ['abc', -1, 1.5, {}]) expect((await post('/action/rollback', { namespace: D, name: 'web', revision, dryRun: true })).statusCode).toBe(422);
    const r = (await post('/action/rollback', { namespace: D, name: 'web', dryRun: true })).json(); expect(r.revision).toBeGreaterThan(0); expect((await last('rollback')).message).toContain(`rev ${r.revision}`);
  });
  it('a namespace sent along with a cluster-wide object is not shown as its place', async () => {
    await post('/action/scale', { gvr: 'core/v1/nodes', namespace: 'dev', name: 'worker-1', replicas: 1, confirm: 'worker-1' }); expect((await last('scale')).target).toBe('Node worker-1 → 1');
  });
  it('a name that looks like more text is quoted', async () => {
    await post('/action/cordon', { name: 'worker-9 → ok (dry-run)', on: true }); expect((await last('cordon')).target).toBe('Node "worker-9 → ok (dry-run)"');
  });
  it('a key that the Secret does not have is not recorded as shown', async () => {
    const n = lines().length; for (const key of ['toString', 'constructor', '__proto__']) expect((await post('/secret/reveal', { namespace: D, name: 'db-credentials', key })).statusCode).toBe(404); expect(lines()).toHaveLength(n);
  });
  it('exec: the exit code is part of the record', async () => { await post('/exec', { ...POD, command: ['nosuchcmd'] }); expect((await last('pod.exec')).message).toContain('127'); });
  it('lines of another shape, from an older version or a damaged file, do not break the page', async () => {
    appendFileSync(join(dir, 'audit.jsonl'), ['null', '5', '"x"', '[1]', '{"at":"2026-01-01T00:00:00Z","action":"old","target":{"a":1},"result":{"b":2},"message":["m"],"context":{"c":3},"warnings":"w"}', `{"at":"2026-01-01T00:00:00Z","action":"old2","target":"x\\u202ey","result":"ok"}`].join('\n') + '\n');
    const all = await shown(); expect(all[0].message).toContain('4줄'); for (const e of all) { for (const k of ['at', 'action', 'target', 'result', 'message', 'identity', 'context']) expect(['string', 'undefined', 'object']).toContain(e[k] === null ? 'object' : typeof e[k] === 'object' ? 'bad' : typeof e[k]); expect(e.warnings === undefined || (Array.isArray(e.warnings) && e.warnings.every((w: any) => typeof w === 'string'))).toBe(true); }
    expect(all.find((e: any) => e.action === 'old').result).toBe('error'); expect(all.find((e: any) => e.action === 'old2').target).toBe('x\\u{202e}y');
  });
});

it('request logs (KAC_LOG=info) hold the path of a sign-in, not its token', async () => {
  const port: number = await new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as any).port; s.close(() => res(p)); }); });
  const own = mkdtempSync(join(tmpdir(), 'kac-log-')); const kac = spawn(process.execPath, [resolve(import.meta.dirname, '../../apps/server/main.ts')], { env: { ...process.env, KAC_LOG: 'info', KAC_PORT: String(port), KAC_DATA_DIR: own, KAC_KUBECONFIG: kc } }); let out = '';
  try {
    kac.stdout.on('data', (c) => (out += c)); const until = async (what: RegExp) => { for (let i = 0; i < 200 && !what.test(out); i++) await new Promise((r) => setTimeout(r, 50)); expect(out).toMatch(what); };
    await until(/token=[a-f0-9]{48}/); const token = /token=([a-f0-9]{48})/.exec(out)![1]; expect((await fetch(`http://127.0.0.1:${port}/auth?token=${token}`, { redirect: 'manual' })).status).toBe(302); await until(/request completed/);
    const logged = out.split('\n').filter((l) => l.startsWith('{')).join('\n'); expect(logged).toContain('"/auth"'); expect(logged).not.toContain(token);
  } finally { kac.kill(); }
}, 20_000);
