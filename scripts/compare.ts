// Old and new, in turn, on the same computer: memory, CPU at rest, time to start, first screen, and the map and the diagnosis with 100, 1,000 and 5,000 Pods.
//   node scripts/compare.ts --old <checkout> --new <checkout> [--rounds 5] [--sizes 100,1000,5000] [--idle 20] [--json out.json]
// Every measurement starts KAC and the browser anew, and the order turns around every round, so that a busy minute does not fall on one side only.
// A difference is called "better" or "worse" only when the ranges between the quartiles do not touch and it is above 25 %. Everything else is "same", and fewer than 4 rounds say nothing.
// The 25 % were measured: v0.7.1 against itself (docs/verification/speed-same.json) differed by up to 23 % with ranges that did not touch.
// Each checkout needs `npm ci && npm run build`. The API server is the fake one: this says nothing about a real network.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, loadavg, tmpdir, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { startFake } from '../tests/fixtures/fake-kube.ts';
import { bigCluster } from '../tests/fixtures/big-cluster.ts';

const arg = (n: string, d = '') => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const sides = { old: resolve(arg('old', '.')), new: resolve(arg('new', '.')) }, rounds = +arg('rounds', '5'), sizes = arg('sizes', '100,1000,5000').split(',').map(Number), idle = +arg('idle', '20'), PORT = 8047;
const NODES: Record<number, number> = { 100: 10, 1000: 40, 5000: 100 }, wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), HZ = +execFileSync('getconf', ['CLK_TCK']).toString();
const cpuMs = (pid: number) => { const f = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' '); return ((+f[11] + +f[12]) / HZ) * 1000; };
const mem = (pid: number, k: string) => Math.round(+new RegExp(`${k}:\\s+(\\d+)`).exec(readFileSync(`/proc/${pid}/status`, 'utf8'))![1] / 102.4) / 10;

const MAP = () => document.querySelectorAll('[data-anchor^="node:"]').length > 0;

/** One start of KAC with a cluster of `pods` Pods. */
async function once(root: string, pods: number, rest: boolean) {
  const data = mkdtempSync(join(tmpdir(), 'kac-compare-')), fake = await startFake(0, pods ? { cluster: bigCluster(NODES[pods] ?? 100, pods) } : {}), kc = join(data, 'kc'), out: Record<string, number> = {};
  writeFileSync(kc, `apiVersion: v1\nkind: Config\nclusters: [{name: s, cluster: {server: "http://127.0.0.1:${fake.port}", insecure-skip-tls-verify: true}}]\nusers: [{name: u, user: {token: t}}]\ncontexts: [{name: big, context: {cluster: s, user: u}}]\ncurrent-context: big\n`);
  const t0 = performance.now(), kac = spawn(process.execPath, [join(root, 'apps/server/main.ts')], { cwd: root, env: { ...process.env, KAC_PORT: String(PORT), KAC_DATA_DIR: data, KAC_KUBECONFIG: kc, KUBECONFIG: '', KAC_LOG: 'silent' }, stdio: ['ignore', 'pipe', 'inherit'] });
  let log = '', browser: any; kac.stdout.on('data', (d) => (log += d));
  try {
    while (!/auth\?token=\w+\s/.test(log)) { if (kac.exitCode !== null) throw new Error('KAC did not start'); await wait(5); }
    out['start ms'] = performance.now() - t0; const pid = kac.pid!, token = /token=(\w+)/.exec(log)![1];
    if (rest) { await wait(1500); out['memory after start MB'] = mem(pid, 'VmRSS'); await wait(12_000); /* the start itself is not rest */ const c = cpuMs(pid); await wait(idle * 1000); out['CPU at rest ms per minute, nobody looks'] = ((cpuMs(pid) - c) * 60) / idle; }
    browser = await chromium.launch({ executablePath: process.env.KAC_CHROMIUM || undefined }); const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' }), page = await ctx.newPage();
    await ctx.addInitScript(() => localStorage.setItem('kac.guide', 'done')); const ready = (f: () => boolean) => page.waitForFunction(f, null, { timeout: 90_000, polling: 'raf' }), t1 = performance.now();
    await page.goto(`http://127.0.0.1:${PORT}/auth?token=${token}`); await ready(MAP); out['first screen (map) ms'] = performance.now() - t1;
    if (rest) { await wait(2500); const c = cpuMs(pid); await wait(idle * 1000); out['CPU at rest ms per minute, map open'] = ((cpuMs(pid) - c) * 60) / idle; }
    const go = async (name: string, hash: string, f: () => boolean) => { await page.evaluate(() => { location.hash = '#/settings'; }); await wait(600); const t = performance.now(); await page.evaluate((h: string) => { location.hash = h; }, hash); await ready(f); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); out[name] = performance.now() - t; };
    await go('map ms', '#/topology', MAP);
    await go('diagnosis ms', '#/diagnose', () => /오류 \d+건/.test(document.querySelector('main')?.textContent ?? ''));
    for (const [n, u] of [['answer /api/diagnose ms', '/api/diagnose'], ['answer /api/network ms', '/api/network'], ['answer Pod list ms', '/api/list?gvr=core/v1/pods']]) { const l: number[] = []; for (let i = 0; i < 3; i++) { const t = performance.now(), r = await fetch(`http://127.0.0.1:${PORT}${u}`, { headers: { cookie: `kac_token=${token}` } }); await r.arrayBuffer(); if (!r.ok) throw new Error(`${u}: ${r.status}`); l.push(performance.now() - t); } out[n] = l.sort((a, b) => a - b)[1]; }
    out['most memory of the server MB'] = mem(pid, 'VmHWM'); return out;
  } finally { await browser?.close(); kac.kill(); await new Promise((r) => (kac.exitCode === null && kac.signalCode === null ? kac.once('exit', r) : r(0))); fake.close(); rmSync(data, { recursive: true, force: true }); }
}
const values: Record<string, Record<string, number[]>> = {}, note = (side: string, size: string, o: Record<string, number>) => { for (const [k, v] of Object.entries(o)) ((values[`${size} | ${k}`] ??= { old: [], new: [] })[side] ??= []).push(v); };
const load: number[] = [];
for (let r = 0; r < rounds; r++) for (const pods of [0, ...sizes]) for (const side of (r % 2 ? ['new', 'old'] : ['old', 'new']) as ('old' | 'new')[]) { load.push(loadavg()[0]); note(side, pods ? `${pods} Pods` : 'sample', await once(sides[side], pods, !pods)); console.error(`round ${r + 1}/${rounds} ${pods || 'sample'} ${side}`); }
const at = (l: number[], q: number) => { const s = [...l].sort((a, b) => a - b), i = (s.length - 1) * q; return s[Math.floor(i)] + (s[Math.ceil(i)] - s[Math.floor(i)]) * (i % 1); }, n = (x: number) => (x >= 100 ? Math.round(x) : Math.round(x * 10) / 10);
const rows = Object.entries(values).map(([k, v]) => { const [o, w] = [v.old, v.new].map((l) => ({ median: n(at(l, 0.5)), q1: n(at(l, 0.25)), q3: n(at(l, 0.75)), all: l.map(n) })), d = o.median ? (w.median - o.median) / o.median : 0; return { what: k, old: o, new: w, change: `${d > 0 ? '+' : ''}${Math.round(d * 100)}%`, verdict: rounds < 4 ? 'too few rounds' : Math.abs(d) <= 0.25 || (w.q1 <= o.q3 && o.q1 <= w.q3) ? 'same' : d < 0 ? 'better' : 'worse' }; });
const commit = (d: string) => execFileSync('git', ['-C', d, 'describe', '--tags', '--always', '--dirty']).toString().trim();
const result = { date: new Date().toISOString(), old: commit(sides.old), new: commit(sides.new), node: process.version, cpus: cpus().length, cpu: cpus()[0].model, memoryGB: Math.round(totalmem() / 2 ** 30), rounds, load1: { median: n(at(load, 0.5)), max: n(Math.max(...load)) }, rows };
console.log(`| | ${result.old} | ${result.new} | |\n|---|---|---|---|\n${rows.map((r) => `| ${r.what.replace('|', '·')} | ${r.old.median} (${r.old.q1}–${r.old.q3}) | ${r.new.median} (${r.new.q1}–${r.new.q3}) | ${r.change} ${r.verdict} |`).join('\n')}`);
if (arg('json')) writeFileSync(arg('json'), `${JSON.stringify(result, null, 1)}\n`); process.exit(0);
