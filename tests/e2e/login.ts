// The sign-in in a real browser: rows 0-1 to 0-6 of docs/TO_VERIFY.md. Starts sample mode itself, with its own data folder — run `npm run build` first.
// Usage: node tests/e2e/login.ts   (E2E_PORT=8014 to change the port)
import { chromium, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { networkInterfaces, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..'); const port = process.env.E2E_PORT || '8014';
/** `npm run sample`: gives the sign-in address that it prints, as a person would copy it. */
async function sample(host?: string) {
  const { KAC_HOST: _, ...env } = process.env;
  const p = spawn(process.execPath, [join(root, 'scripts/sample.ts')], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...env, KAC_PORT: port, KAC_DATA_DIR: mkdtempSync(join(tmpdir(), 'kac-login-')), ...(host ? { KAC_HOST: host } : {}) } });
  const url = await new Promise<string>((ok, no) => { let out = ''; p.stdout.on('data', (d) => { out += d; const m = /http:\/\/\S+\/auth\?token=\S+/.exec(out); if (m) ok(m[0]); }); p.once('exit', () => no(new Error(`KAC did not start: ${out}`))); });
  return { url, base: new URL(url).origin, stop: () => new Promise((r) => { p.once('exit', r); p.kill(); }) };
}
let fail = 0; const browser = await chromium.launch({ executablePath: process.env.KAC_CHROMIUM || undefined }); 
const context = async () => { const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' }); await c.addInitScript(() => localStorage.setItem('kac.guide', 'done')); return c; }; // the guide for someone new would lie over the page
const check = async (label: string, fn: () => Promise<boolean>) => { const ok = await fn().catch((e) => { console.log(`  (${String(e).split('\n').slice(0, 3).join(' ')})`); return false; }); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${label}`); };
const signedIn = async (p: Page) => { await p.locator('.hn-topbar').waitFor(); await p.locator('.cmap [data-anchor^="node:"]').first().waitFor(); };

let kac = await sample(); const ctx = await context(); ctx.setDefaultTimeout(8000); const page = await ctx.newPage();
const pod = `${kac.base}/#/o/core/v1/pods/kac-demo/web-6d4cf56db6-k7x2p`;
await check('0-1 the printed address signs in; neither the token nor the key stays in the address', async () => {
  await page.goto(kac.url); await signedIn(page); return !/token|k=/.test(page.url()) && new URL(page.url()).origin === kac.base;
});
await check('0-2 a reload and a new tab stay signed in', async () => {
  await page.reload(); await signedIn(page); const tab = await ctx.newPage(); await tab.goto(kac.base); await signedIn(tab); await tab.close(); return true;
});
await check('0-3 the Pod list is live, and a followed log grows', async () => {
  await page.goto(`${kac.base}/#/r/core/v1/pods`); await page.locator('.badge.h-ok', { hasText: '실시간' }).waitFor(); await page.getByRole('link', { name: 'web-6d4cf56db6-k7x2p' }).click();
  await page.getByRole('button', { name: '불러오기' }).click(); const log = page.locator('.logbox'); await log.filter({ hasText: /\d{4}-\d\d-\d\dT/ }).waitFor();
  await page.getByLabel('실시간(-f)').check(); await page.getByRole('button', { name: '불러오기' }).click();
  await log.filter({ hasText: /heartbeat[\s\S]*heartbeat/ }).waitFor(); return true;
});
await check('0-4 without kac.key KAC asks for the token; the printed address signs in again', async () => {
  await page.evaluate(() => localStorage.removeItem('kac.key')); await page.reload(); await page.getByText('KAC 접속 토큰이 필요합니다').waitFor(); if (await page.locator('.hn-topbar').count()) return false;
  await page.goto(kac.url); await signedIn(page); return true;
});
await check('0-6 back to read-only: the port-forward is closed, said, gone from the list, and its link is dead', async () => {
  await page.goto(pod); await page.getByTitle('읽기 전용 / 관리 모드 전환').click(); await page.getByRole('button', { name: '관리 모드 켜기' }).click(); await page.getByText('변경 작업이 실제 클러스터').waitFor();
  await page.getByRole('tab', { name: '포트 포워딩' }).click(); await page.getByRole('button', { name: '포워딩 시작' }).click(); const link = page.locator('.pf-row a'); await link.waitFor(); const href = (await link.getAttribute('href'))!;
  if (!(await (await fetch(href)).text()).includes('hello from web-6d4cf56db6-k7x2p')) return false; // it did work before
  await page.getByTitle('읽기 전용 / 관리 모드 전환').click(); await page.getByText('포트 포워딩 1개를 닫았습니다').waitFor(); await link.waitFor({ state: 'detached' });
  const tab = await ctx.newPage(); const dead = await tab.goto(href).then(() => false, (e) => String(e).includes('ERR_CONNECTION_REFUSED')); await tab.close(); return dead;
});
await kac.stop();

if (Object.values(networkInterfaces()).flat().some((i) => i?.address === '::1')) {
  kac = await sample('::1');
  await check('0-5 KAC_HOST=::1: the printed address and the same address on localhost both sign in', async () => {
    if (kac.base !== `http://[::1]:${port}`) return false;
    for (const url of [kac.url, kac.url.replace('[::1]', 'localhost')]) { const c = await context(); const p = await c.newPage(); await p.goto(url); await signedIn(p); if (/token|k=/.test(p.url())) return false; await c.close(); } // each in a fresh browser
    return true;
  });
  await kac.stop();
} else console.log('- 0-5 NOT RUN: no IPv6 on this computer');

console.log(fail ? `\n${fail} check(s) failed` : '\nsign-in ok'); await browser.close(); process.exit(fail ? 1 : 0);
