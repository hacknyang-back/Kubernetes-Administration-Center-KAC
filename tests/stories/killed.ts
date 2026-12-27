// KAC is killed (SIGKILL) in the middle of a change, and started again: rules R2, R3 and R4 of docs/RULES.md.
//   node tests/stories/killed.ts [rounds] [seed]
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startFake } from '../fixtures/fake-kube.ts';
import { dice } from './story.ts';

const ROOT = process.env.KAC_ROOT || resolve(import.meta.dirname, '../..'), D = 'kac-demo', PIN = 'kanari-killed-41c8';
const freePort = () => new Promise<number>((done) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address() as any; s.close(() => done(port)); }); });

export async function killed(rounds: number, seed = 1): Promise<{ broken: string[]; seen: Record<string, number> }> {
  const d = dice(seed), dir = mkdtempSync(join(tmpdir(), 'kac-killed-')), port = await freePort(), host = `127.0.0.1:${port}`, broken: string[] = [], seen: Record<string, number> = { 'never sent': 0, 'made, answer not heard': 0, 'refused or lost': 0, recorded: 0 };
  const ledger: { path: string; applied: boolean }[] = []; let how = 'slow', wait = 0;
  const fake = await startFake(0, { intercept: async (m, p, res) => { if (m !== 'PATCH' && m !== 'POST' && m !== 'DELETE' || /reviews$/.test(p)) return; const e = { path: p, applied: false }; ledger.push(e); if (how === 'before') { await sleep(wait); e.applied = true; } else { e.applied = true; const end = res.end.bind(res); res.end = ((...a: any[]) => { setTimeout(() => end(...a), wait); return res; }) as any; } } });
  const kc = join(dir, 'kc'); writeFileSync(kc, `apiVersion: v1\nkind: Config\ncurrent-context: a\nusers: [{ name: u, user: { token: t } }]\nclusters: [{ name: a, cluster: { server: "http://127.0.0.1:${fake.port}", insecure-skip-tls-verify: true } }]\ncontexts: [{ name: a, context: { cluster: a, user: u } }]\n`);
  let kac: ChildProcess, out = ''; const file = join(dir, 'audit.jsonl');
  const start = async () => { let up = false; kac = spawn(process.execPath, [join(ROOT, 'apps/server/main.ts')], { env: { ...process.env, KAC_PORT: String(port), KAC_DATA_DIR: dir, KAC_KUBECONFIG: kc, KAC_SAMPLE: '', KAC_DEV: '1', KAC_HOST: '' }, stdio: ['ignore', 'pipe', 'pipe'] }); for (const s of [kac.stdout!, kac.stderr!]) s.on('data', (c) => { out += c; if (/접속 주소/.test(String(c))) up = true; }); for (let i = 0; i < 600 && !up; i++) await sleep(50); if (!up) throw new Error(`KAC did not start: ${out.slice(-600)}`); };
  const ask = (token: string, method: string, url: string, body?: any) => fetch(`http://${host}/api${url}`, { method, headers: { cookie: `kac_token=${token}`, 'x-kac-request': '1', ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  try {
    await start();
    for (let i = 0; i < rounds; i++) {
      const no = (m: string) => broken.push(`round ${i} (${what.join(' ')}, ${how} ${wait} ms, killed after ${at} ms): ${m}`), token = readFileSync(join(dir, 'token'), 'utf8').trim(); how = d.one(['before', 'after']); wait = 40 + d.n(200); const at = 5 + d.n(120), what = d.one([['scale'], ['restart'], ['save'], ['drain']]), n = ledger.length, lines = readFileSync(file, { encoding: 'utf8', flag: 'a+' }).split('\n').filter(Boolean).length;
      const made = () => ledger.slice(n); await ask(token, 'POST', '/mode', { mode: 'admin' }); let answer: number | null = null; const gone = new Promise((done) => kac.once('exit', done));
      const sent = (what[0] === 'scale' ? ask(token, 'POST', '/action/scale', { gvr: 'apps/v1/deployments', namespace: D, name: 'web', replicas: 2 + (i % 3) }) : what[0] === 'restart' ? ask(token, 'POST', '/action/restart', { gvr: 'apps/v1/deployments', namespace: D, name: 'web' }) : what[0] === 'save' ? ask(token, 'POST', '/apply', { yaml: `apiVersion: v1\nkind: Secret\nmetadata: { name: k, namespace: ${D} }\nstringData: { p: ${PIN} }\n` }) : ask(token, 'POST', '/drain', { name: 'worker-1', confirm: 'worker-1', opts: { ignoreDaemonSets: true, deleteEmptyDirData: true, force: true } })).then(async (r) => { answer = r.status; if (answer >= 400 && !made().length) no(`the player failed: ${await r.text()}`); }, () => {});
      await sleep(at); if (process.env.KAC_TELL) console.log(what[0], how, wait, at, answer, ledger.length - n); kac!.kill('SIGKILL'); await gone; await sent; if (d.chance(0.3)) appendFileSync(file, '{"at":"2026-'); // the disk kept half of a line
      await start(); const after = ledger.length; await sleep(120); const fresh = readFileSync(join(dir, 'token'), 'utf8').trim() , log = readFileSync(file, 'utf8');
      const own = log.split('\n').filter(Boolean).slice(lines).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }).filter((e) => e.id), ended = own.find((e) => e.result !== 'started');
      if (ledger.length !== after) no('R2 a change was sent again after the start');
      const twice = made().map((e) => e.path).find((p, j, all) => all.indexOf(p) !== j); if (twice) no(`R2 sent twice: ${twice}`);
      if (made().length && !own.some((e) => e.result === 'started')) no('R3 a change left without a record that it started');
      if (ended?.result === 'ok' && !made().some((e) => e.applied)) no('R3 the log says "ok" and nothing was made');
      if (answer === null && ended?.result === 'ok') seen.recorded++; else if (answer !== null) seen.recorded++; else if (!made().length) seen['never sent']++; else if (made().some((e) => e.applied)) seen['made, answer not heard']++; else seen['refused or lost']++;
      if (fresh === token || (await ask(token, 'GET', '/session')).status !== 401) no('R2 the sign-in of the killed KAC still opens the new one');
      const s: any = await (await ask(fresh, 'GET', '/session')).json(); if (s.mode !== 'read') no(`R2 it came back in ${s.mode} mode`);
      const shown: any[] = await (await ask(fresh, 'GET', '/audit')).json(), cut = own.find((e) => e.result === 'started'); if (cut && !ended && !shown.some((e) => e.id === cut.id && e.result === 'started')) no('R3 the page does not show the change that has no end');
      if (log.includes(PIN) || out.includes(PIN)) no('R4 the value of a Secret is in the log or the terminal');
      fake.touch('nodes', 'worker-1', (o) => { delete o.spec.unschedulable; });
    }
  } finally { kac!?.kill('SIGKILL'); fake.close(); rmSync(dir, { recursive: true, force: true }); }
  return { broken, seen };
}
if (import.meta.main) { const r = await killed(+(process.argv[2] ?? 10), +(process.argv[3] ?? 1)); console.log(r.broken.join('\n')); console.log(`${process.argv[2] ?? 10} kills, ${r.broken.length} broke a rule · ${JSON.stringify(r.seen)}`); process.exit(r.broken.length ? 1 : 0); }
