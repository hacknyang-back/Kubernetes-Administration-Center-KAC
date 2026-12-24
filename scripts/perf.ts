// Measures KAC the same way for any checkout: size of the first load, a large cluster, and a long sitting.
//   node scripts/perf.ts [size|scale|soak|all] [--root <checkout>] [--rounds 2000] [--out result.json]
// Needs `npm run build` in that checkout and a Chromium (KAC_CHROMIUM=path uses an installed one). The API server is the fake one: no real cluster.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium, type CDPSession, type Page } from '@playwright/test';
import { startFake } from '../tests/fixtures/fake-kube.ts';
import { bigCluster } from '../tests/fixtures/big-cluster.ts';

const arg = (n: string, d: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const what = /^(size|scale|soak)$/.test(process.argv[2] ?? '') ? process.argv[2] : 'all'; const root = resolve(arg('root', join(import.meta.dirname, '..'))), rounds = +arg('rounds', '2000'), PORT = +(process.env.PERF_PORT || 8043);
const result: any = { commit: execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD']).toString().trim(), node: process.version }; const kb = (n: number) => Math.round(n / 100) / 10, mb = (n: number) => Math.round(n / 104857.6) / 10;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function setup(cluster?: any) {
  const data = mkdtempSync(join(tmpdir(), 'kac-perf-')); const fake = await startFake(0, { cluster }); const kc = join(data, 'kc');
  writeFileSync(kc, `apiVersion: v1\nkind: Config\nclusters: [{name: s, cluster: {server: "http://127.0.0.1:${fake.port}", insecure-skip-tls-verify: true}}]\nusers: [{name: u, user: {token: t}}]\ncontexts: [{name: big, context: {cluster: s, user: u}}]\ncurrent-context: big\n`);
  // SIGUSR2 prints the heap after a collection; nothing of KAC is changed for it
  const kac = spawn(process.execPath, ['--expose-gc', '--import', 'data:text/javascript,process.on("SIGUSR2",()=>{gc();gc();console.log("HEAP "+process.memoryUsage().heapUsed)})', join(root, 'apps/server/main.ts')], { env: { ...process.env, KAC_PORT: String(PORT), KAC_DATA_DIR: data, KAC_KUBECONFIG: kc, KUBECONFIG: '', KAC_SAMPLE: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  let log = ''; kac.stdout.on('data', (d) => (log += d)); while (!/auth\?token=/.test(log)) { if (kac.exitCode !== null) throw new Error('KAC did not start'); await wait(50); }
  const browser = await chromium.launch({ executablePath: process.env.KAC_CHROMIUM || undefined, args: ['--js-flags=--expose-gc'] }); const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' });
  await ctx.addInitScript(() => { localStorage.setItem('kac.guide', 'done'); (window as any).long = []; new PerformanceObserver((l) => (window as any).long.push(...l.getEntries().map((e) => e.duration))).observe({ entryTypes: ['longtask'] }); });
  const page = await ctx.newPage(); const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  const token = /token=(\w+)/.exec(log)![1]; await page.goto(`http://127.0.0.1:${PORT}/auth?token=${token}`); await page.waitForSelector('.header, .hn-topbar'); const cdp = await ctx.newCDPSession(page); await cdp.send('Performance.enable');
  return { page, cdp, errors, fake, token, pid: kac.pid!,
    heap: async () => { log = ''; kac.kill('SIGUSR2'); while (!/HEAP \d+/.test(log)) await wait(20); return +/HEAP (\d+)/.exec(log)![1]; },
    end: async () => { await browser.close(); kac.kill(); fake.close(); await wait(300); rmSync(data, { recursive: true, force: true }); } };
}
const counts = async (cdp: CDPSession) => { await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage'); const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); return { heapMB: mb(m.JSHeapUsedSize), nodes: m.Nodes, listeners: m.JSEventListeners, documents: m.Documents }; };
const sockets = (pid: number) => readdirSync(`/proc/${pid}/fd`).length; const rss = (pid: number) => +/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))![1] * 1024;

function size() {
  const dir = join(root, 'dist/web/assets'), html = readFileSync(join(root, 'dist/web/index.html'), 'utf8'), gz = (f: string) => gzipSync(readFileSync(f)).length;
  const first = [...html.matchAll(/(?:src|href)="\/assets\/([^"]+)"/g)].map((m) => m[1]);
  result.size = { mainJsGzipKB: kb(first.filter((f) => f.endsWith('.js')).reduce((n, f) => n + gz(join(dir, f)), 0)), cssGzipKB: kb(first.filter((f) => f.endsWith('.css')).reduce((n, f) => n + gz(join(dir, f)), 0)), allJsGzipKB: kb(readdirSync(dir).filter((f) => f.endsWith('.js')).reduce((n, f) => n + gz(join(dir, f)), 0)) };
}

/** Opens an address and waits until `ready` holds and two frames were drawn. */
async function open(page: Page, hash: string, ready: () => boolean, limit = 90_000) {
  await page.evaluate(() => { location.hash = '#/settings'; }); await wait(700); await page.evaluate(() => { (window as any).long = []; });
  const t0 = Date.now(); let ok = true; await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForFunction(ready, null, { timeout: limit, polling: 50 }).catch(() => { ok = false; }); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))).catch(() => {});
  const ms = Date.now() - t0; await wait(400); if (!ok) await page.screenshot({ path: join(tmpdir(), "perf-failed.png") }); const long: number[] = await page.evaluate(() => (window as any).long);
  return { ok, ms, longestTaskMs: Math.round(Math.max(0, ...long)), blockedMs: Math.round(long.reduce((n, x) => n + Math.max(0, x - 50), 0)), elements: await page.evaluate(() => document.querySelectorAll('*').length) };
}
async function scale() {
  const { page, cdp, errors, pid, heap, token, end } = await setup(bigCluster(100, 5000)); const out: any = result.scale = { nodes: 100, pods: 5000 };
  try {
    const ns = async (n: string) => { await page.evaluate((x) => localStorage.setItem('kac.ns', x), n); await page.reload(); await page.waitForSelector('.header, .hn-topbar'); };
    await ns('');
    out.list = await open(page, '#/r/core/v1/pods', () => /· 5,?000개/.test(document.querySelector('main')?.textContent ?? '') && !!document.querySelector('main tbody tr'));
    // one letter in the search box: until the next frame is on the screen
    out.listTypeMs = await page.evaluate(async () => { const i = document.querySelector<HTMLInputElement>('input[aria-label="이름 검색"]')!; const t = performance.now(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, 'app-1'); i.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); return Math.round(performance.now() - t); });
    out.map = await open(page, '#/topology', () => document.querySelectorAll('[data-anchor^="node:"]').length >= 100 || (document.querySelectorAll('[data-anchor^="node:"]').length >= 1 && /노드 100/.test(document.querySelector('main')?.textContent ?? '')));
    out.network = await open(page, '#/network', () => document.querySelectorAll('main .pod, main .nodecols > *').length > 3);
    out.diagnose = await open(page, '#/diagnose', () => /오류 \d+건/.test(document.querySelector('main')?.textContent ?? ''));
    out.page = await counts(cdp); await ns('team-3');
    out.graphOfNamespace500 = await open(page, '#/graph', () => /노드 \d{2,}|외 \d+/.test(document.querySelector('main')?.textContent ?? '') && !!document.querySelector('main svg'));
    out.answers = {}; const get = async (x: string) => { const t = performance.now(); const r = await fetch(`http://127.0.0.1:${PORT}${x}`, { headers: { cookie: `kac_token=${token}` } }); const b = await r.arrayBuffer(); return { ms: Math.round(performance.now() - t), kB: Math.round(b.byteLength / 1024), status: r.status }; };
    for (const u of ['/api/list?gvr=core/v1/pods', '/api/network', '/api/diagnose', '/api/graph?namespace=team-3']) out.answers[u] = await get(u);
    out.server = { heapMB: mb(await heap()), rssMB: mb(rss(pid)) }; out.pageErrors = errors.length;
  } finally { await end(); }
}
async function soak() {
  const { page, cdp, errors, pid, heap, fake, end } = await setup(); const out: any = result.soak = { rounds };
  const routes = ['#/overview', '#/r/core/v1/pods', '#/topology', '#/o/apps/v1/deployments/kac-demo/web', '#/network', '#/diagnose', '#/graph', '#/events', '#/learn', '#/learn/self-healing', '#/o/core/v1/pods/kac-demo/db-0', '#/settings', '#/learn/netpol', '#/audit', '#/r/core/v1/services', '#/apply', '#/access'];
  const walk = (n: number, from = 0) => page.evaluate(async ([rs, k, at]) => { for (let i = 0; i < (k as number); i++) { location.hash = (rs as string[])[((at as number) + i) % (rs as string[]).length]; await new Promise((r) => setTimeout(r, 40 + (i % 7) * 30)); } location.hash = '#/settings'; await new Promise((r) => setTimeout(r, 1500)); }, [routes, n, from] as any);
  let busy = true; const churn = (async () => { for (let i = 0; busy; i++) { fake.touch('pods', 'web-6d4cf56db6-k7x2p', (o) => { o.metadata.annotations = { n: String(i) }; }); await wait(300); } })(); // the cluster lives while the page is open
  try {
    await walk(routes.length * 6); const snap = async () => ({ page: await counts(cdp), server: { heapMB: mb(await heap()), rssMB: mb(rss(pid)), openFiles: sockets(pid) } });
    out.warm = await snap(); out.marks = []; const step = Math.ceil(rounds / 4);
    for (let i = 0; i < 4; i++) { await walk(step, i * 3); out.marks.push({ after: step * (i + 1), ...(await snap()) }); console.error(JSON.stringify(out.marks.at(-1))); }
    out.pageErrors = errors.length;
  } finally { busy = false; await churn; await end(); }
}
if (what === 'size' || what === 'all') size(); if (what === 'scale' || what === 'all') await scale(); if (what === 'soak' || what === 'all') await soak();
const text = JSON.stringify(result, null, 1); if (arg('out', '')) writeFileSync(arg('out', ''), text); console.log(text); process.exit(0);
