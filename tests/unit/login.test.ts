// What KAC asks of others when it connects: the kubeconfig login tool and the API discovery.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { startFake } from '../fixtures/fake-kube.ts';

let f: any, kube: any, disc: any; const seen: string[] = []; const dir = mkdtempSync(join(tmpdir(), 'kac-login-')); const log = join(dir, 'runs');
const config = (body: string) => { // a kubeconfig whose user is a tool that runs `body`
  const tool = join(dir, 'tool.cjs'), kc = join(dir, 'kc'); writeFileSync(tool, body);
  writeFileSync(kc, `apiVersion: v1\nkind: Config\ncurrent-context: a\nclusters: [{ name: a, cluster: { server: "http://127.0.0.1:${f.port}", insecure-skip-tls-verify: true } }]\ncontexts: [{ name: a, context: { cluster: a, user: u } }]\nusers:\n- name: u\n  user: { exec: { apiVersion: client.authentication.k8s.io/v1, command: ${JSON.stringify(process.execPath)}, args: [${JSON.stringify(tool)}], interactiveMode: Never } }\n`);
  process.env.KAC_KUBECONFIG = kc; expect(kube.loadConfig().ok).toBe(true);
};
beforeAll(async () => { f = await startFake(0, { intercept: (_m, p) => { seen.push(p); return undefined; } }); kube = await import('../../apps/server/lib/kube.ts'); disc = await import('../../apps/server/lib/discovery.ts'); });
afterAll(() => f.close());

describe('login tool of the kubeconfig', () => {
  it('ten requests at once start it once', async () => {
    config(`require('fs').appendFileSync(${JSON.stringify(log)}, 'x'); setTimeout(() => console.log(JSON.stringify({ apiVersion: 'client.authentication.k8s.io/v1', kind: 'ExecCredential', status: { token: 't', expirationTimestamp: new Date(Date.now() + 3600e3).toISOString() } })), 200);`);
    await Promise.all(Array.from({ length: 10 }, () => kube.kget('/api/v1/namespaces'))); expect(existsSync(log) && readFileSync(log, 'utf8')).toBe('x');
  });
  it('one that never ends is an error within the limit, not an endless wait', async () => {
    writeFileSync(log, ''); config(`require('fs').appendFileSync(${JSON.stringify(log)}, 'h'); setTimeout(() => process.exit(1), 3000);`); expect(kube.LOGIN.limitMs).toBeLessThanOrEqual(15_000); kube.LOGIN.limitMs = 500; const t = Date.now();
    await expect(kube.kget('/api/v1/namespaces')).rejects.toMatchObject({ kind: 'config', message: expect.stringContaining('로그인 도구가') }); expect(Date.now() - t).toBeLessThan(2000);
    await expect(kube.kget('/api/v1/namespaces')).rejects.toMatchObject({ kind: 'config' }); expect(readFileSync(log, 'utf8')).toBe('h'); /* the hanging one is waited for, not joined by another */ kube.LOGIN.limitMs = 15_000;
  });
});
it('several pages asking for the kinds at the same time read the list once', async () => {
  config(`console.log(JSON.stringify({ apiVersion: 'client.authentication.k8s.io/v1', kind: 'ExecCredential', status: { token: 't' } }))`); seen.length = 0;
  const all = await Promise.all([disc.discover(), disc.discover(), disc.discover()]); expect(seen.filter((p) => p === '/apis')).toHaveLength(1); expect(all[0]).toBe(all[2]);
  await disc.discover(true); expect(seen.filter((p) => p === '/apis')).toHaveLength(2); // asked for again on purpose
});
describe('first run', () => {
  const file = (name: string, ctx: string, current: string, server = 'https://10.0.0.9:6443', user = 'u') => { const p = join(dir, name); writeFileSync(p, `apiVersion: v1\nkind: Config\ncurrent-context: "${current}"\nclusters: [{ name: ${ctx}-c, cluster: { server: "${server}" } }]\nusers: [{ name: ${user}, user: { token: ${name} } }]\ncontexts: [{ name: ${ctx}, context: { cluster: ${ctx}-c, user: ${user} } }]\n`); return p; };
  const load = (v: string) => { delete process.env.KAC_KUBECONFIG; process.env.KUBECONFIG = v; const r = kube.loadConfig(); return { ...r, ...kube.configInfo() }; };
  it('KUBECONFIG with several files is read like kubectl does: all contexts, the first file wins, a missing file is skipped', () => {
    const one = file('one', 'dev', ''), two = file('two', 'prod', 'prod'), again = file('again', 'dev', 'dev', 'https://10.9.9.9:6443');
    const c = load([one, join(dir, 'nope'), two, again].join(':')); expect(c.ok).toBe(true); expect(c.contexts.map((x: any) => x.name)).toEqual(['dev', 'prod']); expect(c.current).toBe('prod'); expect(c.source).toContain('two');
    expect(kube.loadConfig('dev').ok).toBe(true); expect(kube.configInfo().server).toBe('https://10.0.0.9:6443'); expect(kube.kubeConfig().getCurrentUser().token).toBe('one');
    expect(load(two).contexts).toHaveLength(1); writeFileSync(join(dir, 'empty'), ''); expect(load([join(dir, 'empty'), two].join(':')).ok).toBe(true); expect(load(join(dir, 'nope')).ok).toBe(false);
  });
  it('a taken port in sample mode names the sample command, not the one for a real cluster', () => {
    const run = (env: any) => spawnSync(process.execPath, [resolve(import.meta.dirname, '../../apps/server/main.ts')], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, KAC_DATA_DIR: dir, KAC_PORT: String(f.port), KAC_LOG: 'silent', ...env } }).stderr;
    expect(run({ KAC_SAMPLE: '1' })).toContain('npm run sample'); expect(run({ KAC_SAMPLE: '' })).toContain('npm start');
  }, 30_000);
});
