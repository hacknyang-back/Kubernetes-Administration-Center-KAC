// Flows without a page reload (a reload would hide left-over state) that also need control of the servers:
// moving between objects, two tabs and two clusters. Starts its own fake API servers and KAC — run `npm run build` first.
// Usage: node tests/e2e/flows.ts [shell|objects|clusters|failures|unread|access|live|changes|keyboard|lessons]   (one part; default all. E2E_PORT=8013 to change the port, E2E_DESIGN=ember|classic|arena|dense)
import { chromium, type Page } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startFake } from '../fixtures/fake-kube.ts';

const root = resolve(import.meta.dirname, '../..'); const port = process.env.E2E_PORT || '8013'; const base = `http://127.0.0.1:${port}`;
const data = mkdtempSync(join(tmpdir(), 'kac-flows-')); const kc = join(data, 'kc');
const seen: Record<string, string[]> = { a: [], b: [], edit: [] };
let down = false; let rule: (m: string, p: string) => number | void | Promise<number | void> = () => {};
const fakes: Record<string, Awaited<ReturnType<typeof startFake>>> = {
  a: await startFake(0, { intercept: (m, p) => { seen.a.push(`${m} ${p}`); } }),
  b: await startFake(0, { intercept: (m, p) => { seen.b.push(`${m} ${p}`); } }),
  nopolicy: await startFake(0, { intercept: (_m, p) => (p.endsWith('/networkpolicies') ? 403 : undefined) }),
  noread: await startFake(0, { intercept: (_m, p) => (/\/(pods|endpointslices|replicasets|storageclasses(\/.*)?)$/.test(p) && !p.includes('/pods/') ? 403 : undefined) }),
  noservices: await startFake(0, { intercept: (_m, p) => (p.endsWith('/services') ? 403 : undefined) }),
  edit: await startFake(0, { intercept: (m, p) => { seen.edit.push(`${m} ${p}`); return rule(m, p); } }),
  slowns: await startFake(0, { intercept: async (_m, p) => { if (p !== '/api/v1/namespaces') return undefined; await new Promise((r) => setTimeout(r, 2500)); return 403; } }),
  flaky: await startFake(0, { intercept: () => (down ? 503 : undefined) }),
  // the account of deploy/rbac/kac-admin.yaml: everything inside kac-demo, nothing cluster-wide except discovery and self-reviews
  limited: await startFake(0, { intercept: (_m, p) => (/^\/(api\/v1|apis\/[^/]+\/[^/]+)\/./.test(p) && !p.includes('/namespaces/kac-demo/') && !p.includes('/selfsubject') ? 403 : undefined) }),
};
const each = (f: (name: string, port: number) => string) => Object.entries(fakes).map(([n, k]) => f(n, k.port)).join('\n');
writeFileSync(kc, `apiVersion: v1\nkind: Config\ncurrent-context: a\nusers:\n- name: u\n  user: { token: t }\nclusters:\n${each((n, p) => `- name: ${n}\n  cluster: { server: "http://127.0.0.1:${p}", insecure-skip-tls-verify: true }`)}\ncontexts:\n${each((n) => `- name: ${n}\n  context: { cluster: ${n}, user: u, namespace: kac-demo }`)}\n`);

let kac: ChildProcess;
const up = async () => {
  kac = spawn(process.execPath, [join(root, 'apps/server/main.ts')], { stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, KAC_PORT: port, KAC_DATA_DIR: data, KAC_KUBECONFIG: kc, KAC_LOG: 'silent' } });
  for (let i = 0; i < 100; i++) { if (await fetch(base).then(() => true, () => false)) return; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('KAC did not start');
};
await up(); let fail = 0;
const browser = await chromium.launch({ executablePath: process.env.KAC_CHROMIUM || undefined }); const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' });
await ctx.addInitScript((d) => { localStorage.setItem('kac.guide', 'done'); localStorage.setItem('kac.design', d); }, process.env.E2E_DESIGN || 'ember');
const open = async () => { const p = await ctx.newPage(); p.setDefaultTimeout(8000); await p.goto(`${base}/auth?token=${readFileSync(join(data, 'token'), 'utf8').trim()}`); await p.waitForSelector('.hn-topbar'); return p; };
/** KAC starts again: every login has ended, one new login in any tab lets all tabs go on. */
const back = async () => { await up(); await (await open()).close(); };
const page = await open();
const go = (hash: string, p: Page = page) => p.evaluate((h) => { location.hash = h; }, hash);
const context = (name: string, p: Page = page) => p.getByLabel('kubeconfig context').selectOption(name);
const admin = async (p: Page = page) => { await p.getByTitle('읽기 전용 / 관리 모드 전환').click(); await p.getByRole('button', { name: '관리 모드 켜기' }).click(); await p.getByText('변경 작업이 실제 클러스터').waitFor(); };
const gone = (text: string | RegExp, p: Page = page) => p.getByText(text, { exact: false }).count().then((n) => n === 0);
const check = async (label: string, fn: () => Promise<boolean>) => { const ok = await fn().catch((e) => { console.log(`  (${String(e).split('\n').slice(0, 3).join(' ')})`); return false; }); if (!ok) fail++; console.log(`${ok ? '✓' : '✗'} ${label}`); };
/** Every part starts as it does when it is run alone: KAC restarted (cluster a, read-only) and no remembered namespace. What an earlier part chose must not decide a later one. */
const part = async (name: string) => {
  if (process.argv[2] && process.argv[2] !== name) return false;
  kac.kill(); await new Promise((r) => kac.once('exit', r)); await back(); // a login does not outlive KAC
  await page.evaluate(() => localStorage.removeItem('kac.ns')); await page.goto('about:blank'); await page.goto(base); await page.waitForSelector('.hn-topbar');
  return true;
};
const pod = (n: string) => `#/o/core/v1/pods/kac-demo/${n}`;

// ── the frame: map, go-to window, guide, looks
if (await part('shell')) {
await check('the first screen is the living map; the arrow keys walk over it and Enter opens what is there', async () => {
  await go(''); await page.locator('.cmap [data-anchor^="node:"]').first().waitFor(); const at = () => page.evaluate(() => document.activeElement?.getAttribute('data-anchor') ?? '');
  await page.locator('[data-anchor="node:worker-1"]').click(); await page.locator('.card h3', { hasText: 'worker-1' }).waitFor(); await page.locator('[data-anchor="node:worker-1"]').focus(); await page.keyboard.press('ArrowDown'); const pod = await at(); await page.keyboard.press('Enter');
  await page.getByText('Pod IP').first().waitFor(); return pod.startsWith('pod:') && await page.locator('.cmap [tabindex="0"]').count() === 1;
});
await check('a problem of the diagnosis points at its place on the map and offers a lesson', async () => {
  await page.keyboard.press('Escape'); await go('#/map'); await page.locator('.todo button', { hasText: 'CrashLoopBackOff' }).first().click(); await page.getByText('무엇이 문제인가요').waitFor();
  return await page.locator('.mp.on').count() === 1 && await page.getByRole('link', { name: '연습해 보기' }).first().isVisible();
});
await check('Ctrl+K: a few letters lead to an object, a kind and a lesson; Escape gives the page back', async () => {
  const find = async (text: string, want: string) => { await page.keyboard.press('Control+k'); await page.getByRole('combobox', { name: '어디로 갈까요?' }).fill(text); await page.getByRole('option', { name: want }).first().waitFor(); await page.keyboard.press('Enter'); await page.waitForTimeout(400); return page.evaluate(() => location.hash); };
  const a = await find('web-6d4cf56db6-k7x2p', 'web-6d4cf56db6-k7x2p'), b = await find('cronjob', 'CronJob'), c = await find('자가 치유', 'Pod가 죽으면');
  await page.keyboard.press('Control+k'); await page.locator('.palette').waitFor(); await page.keyboard.press('Escape'); await page.locator('.palette').waitFor({ state: 'detached' });
  if (!(a === `${pod('web-6d4cf56db6-k7x2p')}` && b === '#/r/batch/v1/cronjobs' && c === '#/learn/self-healing')) { console.log(a, b, c); return false; } return true;
});
await check('someone new gets the guide once; it ends in the first lesson', async () => {
  const c = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1280, height: 800 } }), p = await c.newPage(); p.setDefaultTimeout(8000); await p.goto(`${base}/auth?token=${readFileSync(join(data, 'token'), 'utf8').trim()}`);
  await p.getByRole('button', { name: '시작', exact: true }).click(); for (let i = 0; i < 3; i++) await p.getByRole('button', { name: '다음' }).click(); await p.getByRole('button', { name: '첫 레슨 시작' }).click(); await p.waitForURL(/self-healing/);
  await p.reload(); await p.waitForSelector('.hn-topbar'); await p.waitForTimeout(600); const again = await p.locator('.guide').count(); await c.close(); return again === 0;
});
await check('four designs and two brightnesses: chosen in the frame, kept after a reload', async () => {
  const p = await open(); for (const [name, d, skin] of [['아레나', 'ember', 'arena'], ['클래식', 'classic', undefined], ['한 화면', 'classic', 'dense'], ['엠버', 'ember', undefined]] as const) {
    await go('#/settings', p); await p.getByRole('button', { name, exact: true }).click(); await p.waitForTimeout(500); const got = await p.evaluate(() => [document.documentElement.dataset.design, document.documentElement.dataset.skin]); if (got[0] !== d || got[1] !== skin) { console.log(name, got); return false; } }
  await p.getByRole('button', { name: '어둡게', exact: true }).click(); const dark = await p.evaluate(() => `${document.documentElement.dataset.theme}${localStorage.getItem('kac.theme')}`); await p.getByRole('button', { name: '밝게', exact: true }).click(); await p.close(); return dark === 'darkdark';
});
await check('a long list draws only what is in sight, keeps its heads and finds any row', async () => {
  const c = fakes.a, p = await open(); const n = 1500; c.touch('configmaps', 'web-config', () => {}); for (let i = 0; i < n; i++) c.add('configmaps', { apiVersion: 'v1', kind: 'ConfigMap', metadata: { name: `many-${String(i).padStart(4, '0')}`, namespace: 'default', uid: `many-${i}`, creationTimestamp: '2026-12-06T07:00:00Z' }, data: {} });
  await p.evaluate(() => localStorage.setItem('kac.ns', 'default')); await p.reload(); await go('#/r/core/v1/configmaps', p); await p.getByRole('link', { name: 'many-0000' }).waitFor(); const rows = () => p.locator('.listbox tbody tr.click').count();
  const first = await rows(), box = p.locator('.listbox'); await box.focus(); await p.keyboard.press('End'); await p.getByRole('link', { name: 'many-1499' }).waitFor(); const head = await p.locator('.listbox th').first().isVisible();
  const last = await rows(); await p.getByLabel('이름 검색').fill('many-07'); await p.getByRole('link', { name: 'many-0777' }).waitFor({ state: 'attached' }); const found = await rows(); c.drop('configmaps', (o: any) => o.metadata.name.startsWith('many-')); await p.evaluate(() => localStorage.setItem('kac.ns', '')); await p.close();
  if (!(first < 80 && last < 80 && head && found === 100)) console.log(first, last, head, found); return first < 80 && last < 80 && head && found === 100;
});
await check('YAML: the kind of the list is offered, and a template does not swallow what was typed', async () => {
  await go('#/r/batch/v1/cronjobs'); await page.getByRole('link', { name: 'YAML로 만들기' }).click(); const box = page.getByLabel('YAML', { exact: true }); await box.waitFor(); const kind = (await box.inputValue()).includes('kind: CronJob');
  await box.fill('mine: 1'); await page.getByLabel('템플릿').selectOption('ConfigMap'); const swapped = (await box.inputValue()).includes('kind: ConfigMap'); await page.getByRole('button', { name: '쓰던 내용으로 되돌리기' }).click(); return kind && swapped && await box.inputValue() === 'mine: 1';
});
}
// ── one screen, one object
if (await part('objects')) {
await admin();
await check('Pod A → Pod B: logs and command output of A are gone', async () => {
  await go(pod('web-6d4cf56db6-k7x2p')); await page.getByRole('button', { name: '실행', exact: true }).click(); await page.getByText('exit 0').waitFor();
  await page.getByRole('button', { name: '불러오기' }).click(); await page.locator('.logbox').waitFor();
  await go(pod('web-6d4cf56db6-m9q4r')); await page.locator('h1', { hasText: 'm9q4r' }).waitFor(); await page.waitForTimeout(500);
  return await gone('exit 0') && !(await page.locator('.logbox').count());
});
await check('ConfigMap being edited → another ConfigMap: the edit box of the first is gone', async () => {
  await go('#/o/core/v1/configmaps/kac-demo/web-config'); await page.getByRole('button', { name: '편집' }).click(); await page.getByLabel('YAML 편집').waitFor();
  await go('#/o/core/v1/configmaps/kube-system/coredns'); await page.locator('h1', { hasText: 'coredns' }).waitFor(); await page.waitForTimeout(500);
  return !(await page.getByLabel('YAML 편집').count());
});
await check('Deployment → its old ReplicaSet: the last action of the Deployment is gone', async () => {
  await go('#/o/apps/v1/deployments/kac-demo/web'); await page.getByRole('button', { name: '삭제…' }).click(); await page.getByRole('button', { name: 'dry-run', exact: true }).click(); await page.getByText('마지막 작업: 삭제 web').waitFor();
  await go('#/o/apps/v1/replicasets/kac-demo/web-5b7f9c8d44'); await page.locator('h1', { hasText: '5b7f9c8d44' }).waitFor(); await page.waitForTimeout(500);
  return await gone('마지막 작업') && !(await page.getByRole('dialog').count());
});
await check('permission check: the answer disappears when the question changes', async () => {
  await go('#/access'); await page.getByRole('button', { name: '확인', exact: true }).click(); const answer = page.locator('.alert .ttl', { hasText: /허용됨|허용되지 않음/ }); await answer.waitFor();
  await page.getByPlaceholder('deployments').fill('secrets'); await page.waitForTimeout(300); return !(await answer.count());
});
await check('traffic trace: the result disappears when another Service is chosen', async () => {
  await go('#/topology?src=kac-demo%2Fweb-6d4cf56db6-k7x2p&svc=kac-demo%2Fweb'); const result = page.getByText('도달 가능 (스펙 기준)'); await result.waitFor();
  await page.getByLabel('대상 Service').selectOption('kube-system/kube-dns'); await page.waitForTimeout(300); return !(await result.count());
});

}
// ── two clusters, two tabs
if (await part('clusters')) {
await check('cluster switch: a Secret value opened on A is gone on B', async () => {
  await go('#/o/core/v1/secrets/kac-demo/db-credentials'); await page.locator('tr', { hasText: 'password' }).getByRole('button', { name: '보기' }).click();
  await page.getByText('s3cr3t-sample').waitFor(); await context('b'); await page.waitForTimeout(1500); return gone('s3cr3t-sample');
});
await check('the typed confirmation names the object and the cluster', async () => {
  await context('b'); await page.waitForTimeout(800); await admin(); await go('#/o/apps/v1/deployments/kac-demo/web'); await page.getByRole('button', { name: '삭제…' }).click(); await page.getByRole('dialog').getByRole('button', { name: '삭제', exact: true }).click();
  const d = page.getByRole('dialog').last(); await d.getByLabel('확인용 이름 입력').waitFor(); const t = await d.innerText();
  await d.getByRole('button', { name: '취소' }).click(); return t.includes('Deployment kac-demo/web') && /클러스터\s*b/.test(t);
});
await check('two tabs: tab 1 still shows A after tab 2 switched to B — it cannot write, and says so', async () => {
  await context('a'); await page.waitForTimeout(800); await admin(); await go('#/o/apps/v1/deployments/kac-demo/api'); await page.locator('h1', { hasText: 'api' }).waitFor();
  const tab2 = await open(); await context('b', tab2); await tab2.waitForTimeout(500); await admin(tab2); seen.a = []; seen.b = [];
  await page.getByRole('button', { name: '삭제…' }).click(); await page.getByRole('button', { name: 'dry-run', exact: true }).click();
  await page.getByText('다른 클러스터로 바뀌었습니다').first().waitFor(); await page.waitForTimeout(500);
  const writes = [...seen.a, ...seen.b].filter((x) => /^(DELETE|PATCH|PUT)/.test(x)); await tab2.close();
  await page.getByRole('dialog').getByRole('button', { name: '취소' }).click(); await page.getByRole('button', { name: '다시 불러오기' }).click();
  await page.waitForTimeout(1000); return !writes.length && await page.getByLabel('kubeconfig context').inputValue() === 'b' && !(await page.getByRole('button', { name: '다시 불러오기' }).count()); // (the toast may still be fading)
});

}
// ── white screens and outages
if (await part('failures')) {
await check('lab: YAML with a mistake is refused with the field name', async () => {
  await go('#/learn/rbac'); await page.getByLabel('RBAC YAML').fill('kind: RoleBinding\nmetadata: { name: x, namespace: dev }\nsubjects: { kind: User, name: a }\n'); await page.locator('section', { hasText: '직접 작성' }).getByRole('button', { name: '적용' }).last().click();
  await page.getByText('적용하지 않음 (not applied) — subjects').waitFor(); return await page.locator('.hn-topbar').count() === 1;
});
await check('a saved lesson that cannot be drawn: the menu stays, and only that save is cleared', async () => {
  await page.waitForTimeout(600); await go('#/overview'); // the lab saves with a delay
  await page.evaluate(() => { const k = 'kac.learn.save.v4.rbac'; const s = JSON.parse(localStorage.getItem(k)!); s.st.rolebindings = [{ metadata: { name: 'x', namespace: 'dev' } }]; localStorage.setItem(k, JSON.stringify(s)); localStorage.setItem('kac.learn.save.v4.hpa', '{"keep":1}'); });
  await go('#/learn/rbac'); await page.getByText('이 화면을 그리지 못했습니다').waitFor(); const menu = await page.locator('.hn-side .hn-nav').isVisible(); await page.getByRole('button', { name: '다시 시도' }).waitFor();
  await page.getByRole('button', { name: '이 실습 저장 지우기' }).click(); await page.getByText('요청 — 허용될까?').waitFor();
  const other = await page.evaluate(() => { const v = localStorage.getItem('kac.learn.save.v4.hpa'); localStorage.removeItem('kac.learn.save.v4.hpa'); return v; }); return menu && other === '{"keep":1}';
});
await check('KAC goes away and comes back: edited text, menu and last values survive, retry works', async () => {
  await go('#/o/core/v1/configmaps/kac-demo/web-config'); await page.getByRole('button', { name: '편집' }).click(); await page.getByLabel('YAML 편집').fill('my: edit');
  await page.waitForFunction(() => performance.getEntriesByType('resource').some((r) => /\/Events-[^/]*\.js$/.test(r.name))); // the files of the other pages come 1.5 s after the start; without them the next page rightly says something else
  kac.kill(); await new Promise((r) => kac.once('exit', r)); await page.getByRole('button', { name: '새로고침' }).click(); await page.getByText('마지막 조회').waitFor();
  const kept = await page.getByLabel('YAML 편집').inputValue() === 'my: edit' && await page.locator('.hn-side .hn-nav').isVisible();
  await go('#/events'); await page.getByText('KAC 서버에 연결할 수 없습니다').waitFor(); 
  // the live channel comes back within two seconds and then reads the page again by itself: held off here, so that the button is what is tried
  await page.route('**/api/watch*', (r) => r.abort()); await back(); await page.getByRole('button', { name: '다시 시도' }).click(); await page.getByText('FailedScheduling').first().waitFor(); await page.unroute('**/api/watch*'); return kept;
});
await check('an object that was deleted is called deleted, its last content stays readable', async () => {
  await go('#/o/core/v1/configmaps/kac-demo/web-config'); await page.locator('h1', { hasText: 'web-config' }).waitFor();
  await fetch(`http://127.0.0.1:${fakes.a.port}/api/v1/namespaces/kac-demo/configmaps/web-config`, { method: 'DELETE' }); await page.getByRole('button', { name: '새로고침' }).click();
  await page.getByText('지워진 객체입니다').waitFor(); return await page.locator('h1', { hasText: 'web-config' }).count() === 1;
});
await check('the first connection fails: reason and retry instead of an endless wait', async () => {
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); await p.route('**/api/session', (r) => r.abort()); await p.goto(base); await p.getByText('KAC 서버에 연결하지 못했습니다').waitFor();
  await p.unroute('**/api/session'); await p.getByRole('button', { name: '다시 시도' }).click(); await p.waitForSelector('.hn-topbar'); await p.close(); return true;
});
}

// ── lists, answers and servers that are missing or late
if (await part('unread')) {
await check('one refused list: network, topology, trace and diagnosis say what is unknown', async () => {
  await context('nopolicy'); await page.waitForTimeout(800); const notice = page.getByText('networkpolicies(권한 없음 · forbidden)').first();
  const quiet: string[] = [];
  for (const h of ['#/network', '#/topology', '#/diagnose']) { await go('#/audit'); await notice.waitFor({ state: 'detached' }); await go(h); await notice.waitFor(); if (!await page.getByText('일부 확인 못 함').count()) quiet.push(h); }
  await go('#/topology?src=kac-demo%2Fdb-0&svc=kac-demo%2Fweb'); await page.getByText('미확인 (unknown) — 읽지 못한 목록이 있음').waitFor(); if (quiet.length) throw new Error(`not called partial: ${quiet.join(', ')}`); return gone('도달 가능 (스펙 기준)');
});
await check('a refused list is never shown as "none"', async () => {
  await context('noread'); await page.waitForTimeout(800); const none: string[] = []; const never = async (where: string, text: string | RegExp) => { if (!(await gone(text))) none.push(where); };
  await go('#/o/core/v1/services/kac-demo/backend'); await page.getByText('일부 확인 못 함').first().waitFor(); await page.waitForTimeout(1200); await never('service endpoints', '슬라이스 없음'); await never('service finding', '발견된 문제가 없습니다');
  await go('#/o/apps/v1/deployments/kac-demo/web'); await admin(); await page.getByRole('button', { name: '삭제…' }).click(); const box = page.locator('.modal'); await box.getByText('일부 확인 못 함').waitFor(); if (await box.getByText('없음', { exact: true }).count()) none.push('delete dialog'); await box.getByRole('button', { name: '취소' }).click();
  await go('#/o/core/v1/persistentvolumeclaims/kac-demo/data-db-0'); await page.getByText('바인딩').first().waitFor().catch(() => {}); await page.waitForTimeout(800); await never('storage class', '존재하지 않음');
  await context('nopolicy'); await page.waitForTimeout(800); await go('#/topology'); await page.locator('[data-anchor="pod:kac-demo/db-0"]').click(); await page.getByText('Pod IP').first().waitFor(); await never('pod policies', /선택하는 정책 없음/);
  await context('noservices'); await page.waitForTimeout(800); await go('#/network'); await page.getByText('services(권한 없음 · forbidden)').first().waitFor(); await never('services', 'Service가 없습니다');
  if (none.length) throw new Error(`"none" claimed for: ${none.join(', ')}`); return true;
});
await check('deleting a namespace says that everything inside goes too', async () => {
  await context('a'); await page.waitForTimeout(800); await go('#/o/core/v1/namespaces/_/kac-demo'); await admin(); await page.getByRole('button', { name: '삭제…' }).click();
  await page.locator('.modal').getByText('네임스페이스 안의 모든 객체').waitFor(); await page.locator('.modal').getByRole('button', { name: '취소' }).click(); return true;
});
await check('a late namespace answer of the previous cluster is ignored', async () => {
  await context('slowns'); await page.waitForTimeout(600); await context('a'); await page.waitForTimeout(3500); return await page.locator('select[aria-label="네임스페이스"]').count() === 1;
});
await check('the API server goes away while YAML is being typed: text stays, retry works', async () => {
  await context('flaky'); await page.waitForTimeout(800); await go('#/apply'); const area = page.locator('main textarea').first(); await area.fill('kind: Draft'); down = true;
  await page.getByRole('button', { name: /읽기 전용/ }).click(); await page.getByRole('button', { name: '관리 모드 켜기' }).click(); await page.getByText('클러스터가 응답하지 않습니다').waitFor(); const kept = await area.inputValue() === 'kind: Draft';
  down = false; await page.getByRole('banner').or(page.locator('.banner')).getByRole('button', { name: '다시 시도' }).first().click(); await page.getByText('클러스터가 응답하지 않습니다').waitFor({ state: 'detached' }); return kept && await area.inputValue() === 'kind: Draft';
});
await check('a policy verdict belongs to the destination it was asked for', async () => {
  await context('a'); await page.waitForTimeout(800); await go('#/network'); await page.locator('.pod', { hasText: 'db-0' }).first().click(); const dst = page.getByLabel('대상 Pod'); await dst.selectOption({ index: 1 }); await page.getByRole('button', { name: '평가' }).click(); const v = page.locator('main').getByText(/허용|차단/); await page.waitForTimeout(800);
  const before = await v.count(); await dst.selectOption({ index: 2 }); return await v.count() < before;
});
}

// ── the account of deploy/rbac/kac-admin.yaml
if (await part('access')) {
await check('namespace-only account: overview is "unknown", not broken', async () => {
  await context('limited'); await page.waitForTimeout(800); await go('#/overview'); await page.getByText(/미확인 [1-9]/).first().waitFor();
  return !(await page.locator('td .badge.h-err').count());
});
await check('namespace-only account: picks its namespace and restarts a Deployment', async () => {
  const box = page.getByRole('combobox', { name: '네임스페이스' }); if (await box.getAttribute('placeholder') !== '예: kac-demo') throw new Error('kubeconfig namespace is not offered');
  await go('#/r/apps/v1/deployments'); await box.fill('kac-demo'); await box.press('Enter'); await page.getByRole('link', { name: 'web', exact: true }).click(); await admin();
  await page.getByRole('button', { name: 'rollout restart' }).click(); await page.getByText('rollout restart web 요청됨').waitFor(); return true;
});
await check('namespace-only account: network, topology, trace, matrix and simulation work in its namespace', async () => {
  await go('#/network'); await page.locator('.pod', { hasText: 'db-0' }).first().waitFor(); await page.getByText('네임스페이스 라벨을 읽지 못해').first().waitFor(); if (await page.locator('.np-matrix').count()) throw new Error('a matrix without the labels it needs');
  await go('#/topology?src=kac-demo%2Fdb-0&svc=kac-demo%2Fweb'); await page.locator('[data-anchor="pod:kac-demo/db-0"]').waitFor(); await page.getByText('DNS 질의').first().waitFor();
  await page.reload(); await page.locator('[data-anchor="pod:kac-demo/db-0"]').waitFor(); return true;
});
}

// ── lessons (simulators only)
if (await part('lessons')) {
const show = () => page.getByRole('button', { name: '보여 주기' }).click();
await check('a lesson that cannot move on says why, and one undo frees it', async () => {
  await go('#/learn/self-healing'); await page.getByRole('button', { name: '더 많은 조작' }).click(); await page.getByLabel('이미지').selectOption('nginx:1.28-typo'); await show(); await page.waitForTimeout(6000);
  const hint = page.getByText('아직 이 단계가 끝나지 않았습니다.'); if (await hint.count()) return false;
  for (let k = 0; k < 3; k++) await show();
  await hint.waitFor(); await page.getByText(/이미지 nginx:1.28-typo/).first().waitFor();
  await page.locator('.step-b').getByRole('button', { name: '한 번 되돌리기' }).click(); if (await hint.count()) return false;
  await show(); await page.getByText('Pod 하나 삭제하기').locator('xpath=ancestor::li[contains(@class,"cur")]').waitFor(); return true;
});
await check('a Pod picked in an earlier step: × closes its panel at the first press', async () => {
  const close = page.locator('.card-h', { hasText: 'Pod' }).getByRole('button', { name: '닫기' });
  await page.locator('.pods button').first().click(); await close.waitFor(); await page.waitForTimeout(500);
  await page.reload(); await close.click(); return await close.count() === 0;
});
await check('fast playback is saved: leaving and coming back continues', async () => {
  await go('#/learn/scheduling'); await page.getByLabel('속도').selectOption('400'); await page.getByRole('button', { name: /재생/ }).first().click(); await page.waitForTimeout(5000);
  const t = await page.evaluate(() => JSON.parse(localStorage.getItem('kac.learn.save.v4.scheduling') ?? 'null')?.st.t ?? -1); return t >= 5;
});
await check('storage step 2: "보여 주기" alone finishes the step', async () => {
  await go('#/learn/storage'); await page.waitForTimeout(400); for (let k = 0; k < 3; k++) { await page.getByRole('button', { name: '보여 주기' }).click(); await page.waitForTimeout(500); }
  await page.getByText('3. 동적 프로비저닝').locator('xpath=ancestor::li[contains(@class,"cur")]').waitFor(); return true;
});
await check('leaving right after an action keeps it', async () => {
  await go('#/learn/sandbox'); await page.getByRole('button', { name: /HPA 만들기/ }).waitFor(); const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('kac.learn.save.v4.sandbox') ?? 'null')?.st.hpa ?? null);
  const before = await saved(); await page.evaluate(() => { ([...document.querySelectorAll('button')].find((b) => b.textContent?.startsWith('HPA 만들기')) as HTMLButtonElement).click(); setTimeout(() => location.reload(), 20); }); await page.waitForTimeout(1500); return !before && !!(await saved());
});
await check('"처음부터 다시" in the notice of a resumed lesson asks first', async () => {
  await go('#/learn/sandbox'); await page.getByRole('button', { name: '한 단계' }).first().click(); await page.waitForTimeout(300); await page.reload(); let asked = 0; page.once('dialog', (d) => { asked++; void d.dismiss(); });
  await page.getByRole('button', { name: '처음부터 다시' }).click(); await page.waitForTimeout(400); return asked === 1 && (await page.evaluate(() => JSON.parse(localStorage.getItem('kac.learn.save.v4.sandbox')!).st.t)) > 0;
});
await check('"처음부터" in the toolbar asks first', async () => {
  await go('#/learn/sandbox'); await page.getByRole('button', { name: '한 단계' }).first().click(); await page.waitForTimeout(300); const t = () => page.evaluate(() => JSON.parse(localStorage.getItem('kac.learn.save.v4.sandbox')!).st.t); const was = await t(); let asked = 0;
  page.once('dialog', (d) => { asked++; void d.dismiss(); }); await page.getByRole('button', { name: '처음부터', exact: true }).last().click(); await page.waitForTimeout(400); return asked === 1 && was > 0 && (await t()) === was;
});
await check('quiz options are in another order for each attempt, and the right one is still marked', async () => {
  await go('#/learn/self-healing'); await page.waitForTimeout(500); await page.evaluate(() => { const k = 'kac.learn.save.v4.self-healing'; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)!), stepIdx: 99 })); }); const seen = new Set<string>(); for (let k = 0; k < 5; k++) { await page.reload(); await page.locator('.quiz-o').first().waitFor(); seen.add((await page.locator('.quiz-q').first().locator('.quiz-o').allInnerTexts()).join('|')); }
  await page.locator('.quiz-q').first().locator('.quiz-o').first().click(); return seen.size > 1 && await page.locator('.quiz-q').first().locator('.quiz-o.right').count() === 1;
});
await check('HPA panel prints the calculation it used', async () => {
  await page.evaluate(() => localStorage.removeItem('kac.learn.save.v4.sandbox')); await go('#/learn/sandbox'); await page.reload(); await page.getByRole('button', { name: /HPA 만들기/ }).click(); await page.getByRole('button', { name: '1200', exact: true }).click();
  await page.getByRole('button', { name: /재생/ }).first().click(); await page.getByText(/^desired = ceil\(.*준비 중인/).waitFor(); return true;
});
}

// ── the practice bench: terminal, editor, map
if (await part('cka')) {
const type = async (t: string) => { await page.getByLabel('명령 입력').fill(t); await page.keyboard.press('Enter'); };
await check('a CKA problem: marked by the cluster, part marks, what is there instead, and full marks', async () => {
  await go('#/cka/p/nodeport'); await page.getByRole('button', { name: '채점하기' }).click(); await page.locator('.cka-result', { hasText: '0점' }).getByText('Service tuner가 없습니다').waitFor();
  await type('echo tuner.radio.svc.cluster.local > dns.txt'); await page.getByRole('button', { name: '채점하기' }).click(); await page.locator('.cka-result', { hasText: '33점' }).waitFor();
  await type('kubectl expose deploy tuner -n radio --type=NodePort --port=8080 --target-port=80'); await type(`kubectl patch svc tuner -n radio --type=json -p '[{"op":"replace","path":"/spec/ports/0/nodePort","value":30080}]'`); await type('kubectl get pods -n radio -o custom-columns=IP:.status.podIP --no-headers > ips.txt');
  await page.getByRole('button', { name: '채점하기' }).click(); await page.locator('.cka-result', { hasText: '100점' }).waitFor(); await go('#/cka'); await page.locator('.lesson-card', { hasText: '밖에 문을 내고' }).getByText('최고 100점').waitFor(); return true;
});
await check('a command the bench does not know is called unsupported, not wrong', async () => {
  await go('#/cka/p/crd'); await type('kubectl debug node/worker-1 -it --image=busybox:1.37'); await page.getByRole('button', { name: '채점하기' }).click(); await page.locator('.cka-result').getByText('연습장이 지원하지 않은 것').waitFor(); return true;
});
await check('a timed paper: answers survive a change of problem and a reload, the end marks it by domain', async () => {
  await go('#/cka'); await page.getByRole('button', { name: /짧은 모의시험/ }).click(); await page.getByRole('timer').waitFor(); if (await page.locator('.exam-nums button').count() !== 7) throw new Error('7 problems expected');
  if (await page.getByRole('button', { name: /채점하기|풀이/ }).count()) throw new Error('answers can be seen during the exam');
  await type('echo mine > mine.txt'); await page.getByRole('button', { name: '다시 볼 문제' }).click(); await page.getByRole('button', { name: /^3번/ }).click(); await page.getByRole('heading', { name: /^3\. / }).waitFor(); await page.getByRole('button', { name: '1번, 풀던 문제, 다시 볼 문제' }).click(); await type('cat mine.txt'); await page.locator('.bterm pre.out', { hasText: /^mine$/ }).waitFor();
  await page.reload(); await page.getByRole('timer').waitFor(); await page.locator('.bterm pre.out', { hasText: /^mine$/ }).waitFor(); page.once('dialog', (d) => d.accept()); await page.getByRole('button', { name: '시험 끝내기' }).click(); await page.getByRole('heading', { name: '짧은 모의시험 결과' }).waitFor({ timeout: 40000 }); return await page.locator('.area').count() === 5 && await page.locator('.exam-item').count() === 7;
});
await check('when the time is over the paper is marked by itself', async () => {
  await go('#/cka'); await page.getByRole('button', { name: /짧은 모의시험/ }).click(); await page.getByRole('timer').waitFor(); await page.evaluate(() => { const e = JSON.parse(localStorage.getItem('kac.learn.cka.exam')!); e.end = Date.now() - 1000; localStorage.setItem('kac.learn.cka.exam', JSON.stringify(e)); }); await page.reload(); await page.getByRole('heading', { name: '짧은 모의시험 결과' }).waitFor({ timeout: 40000 }); return true;
});
}
if (await part('repair')) {
const type = async (t: string) => { await page.getByLabel('명령 입력').fill(t); await page.keyboard.press('Enter'); };
await check('the repair shop: a guess, a repair, a grade, and the look back', async () => {
  await go('#/repair'); await page.locator('.case-card').first().waitFor(); if (await page.locator('.case-card').count() !== 20) throw new Error('20 cases expected'); await page.locator('.case-card', { hasText: '점검은 끝났는데' }).click(); await page.locator('.cmap [data-anchor^="node:"]').first().waitFor();
  if (await page.getByText('되돌아보기', { exact: true }).count() > 1) throw new Error('the answer is shown before the repair'); if (await page.locator('.guess button').first().isEnabled()) throw new Error('a guess is taken before anything was looked at'); await type('kubectl get nodes');
  await page.locator('.guess').getByRole('button', { name: 'nodeSelector가 틀렸다' }).click(); await page.getByText('증거와 맞지 않습니다').waitFor(); await page.locator('.guess').getByRole('button', { name: '노드가 cordon된 채로 남아 있다' }).click();
  await type('kubectl uncordon worker-1 worker-2'); await page.locator('.heal-card .big-mark').waitFor({ timeout: 40000 }); await page.getByRole('heading', { name: '다시 안 생기게 하려면' }).waitFor(); await page.waitForTimeout(900); return await page.locator('.heal-card').evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight / 2; });
});
await check('a case is kept over a reload, another round has other names, the board keeps the best grade', async () => {
  await page.reload(); await page.locator('.heal-card').waitFor(); const was = await page.locator('.page-head code').first().innerText(); await page.getByRole('button', { name: '다른 판으로 한 번 더' }).click(); await page.locator('.guess').waitFor();
  if (await page.locator('.page-head code').first().innerText() === was) throw new Error('the same place again'); await page.getByRole('button', { name: /힌트 보기/ }).click(); await page.getByText('힌트 1', { exact: true }).waitFor(); await go('#/repair'); return await page.locator('.case-card', { hasText: '점검은 끝났는데' }).locator('.mark').innerText() === 'S';
});
}
if (await part('bench')) {
const posts: string[] = []; const note = (r: any) => { if (r.method() !== 'GET' && /\/api\//.test(r.url())) posts.push(`${r.method()} ${r.url()}`); }; page.on('request', note);
await check('a value with a typo is named, not accepted; starting again leaves the clock running', async () => {
  await go('#/learn/configmap'); await page.getByLabel('명령 입력').fill('kubectl create configmap hello --from-literal=GREETING=anyeong'); await page.keyboard.press('Enter'); await page.locator('.near', { hasText: 'anyeong' }).waitFor(); if (await page.locator('.steps li.done').count()) throw new Error('the step was accepted');
  page.once('dialog', (d) => d.accept()); await page.getByRole('button', { name: '처음부터' }).first().click(); await page.locator('.near').waitFor({ state: 'detached' }); return await page.getByText('시간이 멈춰 있어요').count() === 0;
});
const type = async (t: string) => { await page.getByLabel('명령 입력').fill(t); await page.keyboard.press('Enter'); };
await check('terminal: what is typed changes the cluster, the map and the step', async () => {
  await go('#/learn/configmap'); await type('kubectl create configmap hello --from-literal=GREETING=annyeong'); await page.getByText('configmap/hello created').waitFor(); await page.getByText('2. 두 가지 방법으로').locator('xpath=ancestor::li[contains(@class,"cur")]').waitFor();
  await type('k apply -f hello.yaml'); await page.locator('.cmap [data-anchor^="pod:default/hello-"]').first().waitFor(); await page.getByText('3. 앱이 받은 값 보기').locator('xpath=ancestor::li[contains(@class,"cur")]').waitFor({ timeout: 20000 }); return true;
});
await check('a Pod on the map shows what kubectl would say about it', async () => {
  await page.locator('.cmap [data-anchor^="pod:default/hello-"]').first().click(); await page.locator('.bench-out', { hasText: 'Service Account' }).waitFor(); await page.getByRole('tab', { name: '로그' }).click(); await page.locator('.bench-out', { hasText: 'env=annyeong' }).waitFor(); return true;
});
await check('a here-document takes several lines, ↑ brings the last command back', async () => {
  const box = page.getByLabel('명령 입력'); await box.click(); await page.keyboard.type("cat <<EOF > a.txt"); await page.keyboard.press('Enter'); await page.keyboard.type('cube'); await page.keyboard.press('Enter'); await page.keyboard.type('EOF'); await page.keyboard.press('Enter');
  await type('cat a.txt'); await page.locator('.bterm pre.out', { hasText: /^cube$/ }).waitFor(); await box.press('ArrowUp'); return await box.inputValue() === 'cat a.txt';
});
await check('a file is opened, changed, saved and applied', async () => {
  await page.locator('.cmap [aria-pressed="true"]').first().click(); await page.getByRole('button', { name: /hello\.yaml/ }).click(); const ed = page.locator('.bench-ed'); await ed.fill((await ed.inputValue()).replace('replicas: 1', 'replicas: 2')); await ed.press('Control+s'); await ed.waitFor({ state: 'detached' });
  await type('k apply -f hello.yaml'); await page.getByText('deployment.apps/hello configured').waitFor(); await page.locator('.cmap [data-anchor^="pod:default/hello-"]').nth(1).waitFor(); return true;
});
await check('what the bench does not build says so', async () => { await type('kubectl port-forward deploy/hello 8080:80'); await page.getByText('틀린 명령이라는 뜻은 아닙니다').waitFor(); return true; });
await check('leaving and coming back keeps the cluster and the terminal', async () => { await go('#/learn'); await go('#/learn/configmap'); await page.locator('.cmap [data-anchor^="pod:default/hello-"]').nth(1).waitFor(); return await page.getByText('configmap/hello created').count() === 1; });
await check('presentation mode: only the lesson, large; Esc ends it', async () => {
  await page.getByRole('button', { name: '발표 모드' }).click(); await page.locator('.hn-topbar').waitFor({ state: 'hidden' }); const big = await page.evaluate(() => getComputedStyle(document.querySelector('.page')!).zoom); const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  await page.keyboard.press('Escape'); await page.locator('.hn-topbar').waitFor(); return +big > 1.2 && over <= 0;
});
await check('progress is exported as a table', async () => { await go('#/learn'); const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /CSV/ }).click()]); const text = (await import('node:fs')).readFileSync((await d.path())!, 'utf8'); return d.suggestedFilename().endsWith('.csv') && text.split('\r\n').length > 30 && text.includes('ConfigMap'); });
await check('nothing of all that left the browser: what is practised does not reach the server or a cluster', async () => { page.off('request', note); if (posts.length) throw new Error(posts.slice(0, 3).join(', ')); return true; });
}

// ── "실시간" is what the connection really is
if (await part('live')) {
const api = (method: string, path: string, body?: any) => fetch(`http://127.0.0.1:${fakes.a.port}${path}`, { method, headers: { 'content-type': 'application/merge-patch+json' }, body: body && JSON.stringify(body) });
const row = (n: string, p: Page = page) => p.locator('table').getByRole('link', { name: n, exact: true }); const badge = (t: string, p: Page = page) => p.locator('.badge', { hasText: t }).first();
const pods = '#/r/core/v1/pods'; const POD = '/api/v1/namespaces/kac-demo/pods/';
await check('KAC restarts while a list is open: a row deleted meanwhile disappears within 5 seconds', async () => {
  await go(pods); await row('mem-hog').waitFor(); await badge('실시간').waitFor();
  kac.kill(); await new Promise((r) => kac.once('exit', r)); await badge('정지').waitFor(); await api('DELETE', POD + 'mem-hog'); await back();
  await row('mem-hog').waitFor({ state: 'detached', timeout: 5000 }); await badge('실시간').waitFor(); return true;
});
await check('changes that never pause: the list is still read again every 2 seconds', async () => {
  const lists = () => seen.a.filter((x) => x === 'GET /api/v1/pods').length; await page.waitForTimeout(600); const before = lists();
  for (let i = 0; i < 20; i++) { await api('PATCH', POD + 'db-0', { metadata: { labels: { n: String(i) } } }); await page.waitForTimeout(250); }
  const n = lists() - before; if (n < 2 || n > 4) console.log(`  (${n} reads)`); return n >= 2 && n <= 4;
});
await check('a detail page asks the API server at most 60 times, and at most 100 times for 10 changes in 10 seconds', async () => {
  await go('#/audit'); await page.waitForTimeout(800); let from = seen.a.length; const n = () => seen.a.length - from; await go('#/o/apps/v1/deployments/kac-demo/web'); await page.waitForTimeout(3000); const open = n(); from = seen.a.length;
  for (let i = 0; i < 10; i++) { await api('PATCH', '/apis/apps/v1/namespaces/kac-demo/deployments/web', { metadata: { labels: { n: String(i) } } }); await page.waitForTimeout(1000); }
  const changes = n(); if (open > 60 || changes > 100) console.log(`  (open ${open}, 10 changes ${changes})`); return open <= 60 && changes <= 100;
});
await check('graph search: typing a name asks once, after the last letter; Enter asks at once', async () => {
  const first = page.waitForResponse((r) => r.url().includes('/api/graph')); await go('#/graph?ns=kac-demo'); const box = page.getByPlaceholder('예: Deployment/kac-demo/web'); await box.waitFor(); await first; await page.waitForTimeout(800); // the page's own first question is not counted
  let asks = 0; const count = (r: any) => { if (r.url().includes('/api/graph')) asks++; }; page.on('request', count);
  await box.pressSequentially('Deployment/kac-demo/web', { delay: 60 }); const typing = asks; await page.waitForTimeout(900); const after = asks; await box.press('End'); await box.press('Backspace'); await box.press('Enter'); await page.waitForTimeout(100); const enter = asks; page.off('request', count);
  if (typing || after !== 1 || enter !== 2) console.log(`  (${typing}, ${after}, ${enter})`); return typing === 0 && after === 1 && enter === 2;
});
await check('a tab opened in the background, and a list that failed first: up to date once they say "실시간"', async () => {
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); await p.addInitScript(() => { let v = 'hidden'; Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v }); (window as any).show = () => { v = 'visible'; document.dispatchEvent(new Event('visibilitychange')); }; });
  await p.goto(`${base}/${pods}`); await row('locked', p).waitFor(); await api('DELETE', POD + 'locked'); await p.waitForTimeout(500); await p.evaluate(() => (window as any).show()); await row('locked', p).waitFor({ state: 'detached' }); await p.close();
  await context('flaky'); await page.waitForTimeout(800); await go('#/audit'); down = true; await go(pods); await page.locator('.alert.err').first().waitFor(); down = false; await row('db-0').waitFor({ timeout: 12_000 }); await context('a'); await page.waitForTimeout(800); return true;
});
await check('KAC itself is off: the hint names KAC, not the cluster', async () => {
  await go('#/audit'); await page.waitForTimeout(500); kac.kill(); await new Promise((r) => kac.once('exit', r)); await go('#/events'); await page.getByText('KAC를 실행한 터미널을 확인하세요').waitFor(); const wrong = await page.getByText('VPN').count(); await back(); return wrong === 0;
});
await check('a remembered namespace that this cluster does not have is said on every page, one click shows all', async () => {
  await page.evaluate(() => localStorage.setItem('kac.ns', 'team-old')); await page.reload(); await go('#/diagnose'); const note = page.getByRole('status').filter({ hasText: 'team-old' }); await note.waitFor(); await note.getByRole('button').click();
  await note.waitFor({ state: 'detached' }); return (await page.getByLabel('네임스페이스').inputValue()) === '';
});
await check('hidden tabs give their connection back: a seventh tab still opens, and a tab shown again is up to date', async () => {
  const show = (p: Page, v: string) => p.evaluate((x) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, v);
  const tabs: Page[] = []; for (let i = 0; i < 6; i++) { const p = await open(); await go(pods, p); await badge('실시간', p).waitFor(); await show(p, 'hidden'); tabs.push(p); }
  await api('DELETE', POD + 'config-missing'); const last = await open(); await go(pods, last); await row('db-0', last).waitFor(); await badge('실시간', last).waitFor();
  await show(tabs[0], 'visible'); await row('config-missing', tabs[0]).waitFor({ state: 'detached' }); await badge('실시간', tabs[0]).waitFor(); for (const p of [...tabs, last]) await p.close(); return true;
});
}

// ── what a change says about itself
if (await part('changes')) {
await context('edit'); await page.waitForTimeout(800); await admin(); const sent = (re: RegExp) => seen.edit.filter((x) => re.test(x)).length;
const apply = async (yaml: string) => { await go('#/apply'); await page.getByLabel('YAML', { exact: true }).fill(yaml); await page.getByRole('button', { name: '적용', exact: true }).click(); };
await check('two fast clicks on restart send one request, and the message says "requested"', async () => {
  rule = async (m, p) => { if (m === 'PATCH' && p.endsWith('/deployments/web')) await new Promise((r) => setTimeout(r, 600)); };
  await go('#/o/apps/v1/deployments/kac-demo/web'); const b = page.getByRole('button', { name: 'rollout restart' }); await b.waitFor(); await page.waitForTimeout(500);
  await b.evaluate((x: HTMLButtonElement) => { x.click(); setTimeout(() => x.click(), 50); }); await page.waitForTimeout(200); const off = await b.isDisabled(); await page.getByText('rollout restart web 요청됨').waitFor(); rule = () => {}; return off && sent(/^PATCH .*\/deployments\/web$/) === 1;
});
await check('a drain that is partly refused does not say "done"', async () => {
  let n = 0; rule = (_m, p) => (p.endsWith('/eviction') && n++ === 0 ? 429 : undefined); await go('#/o/core/v1/nodes/_/worker-1'); await page.getByRole('button', { name: /^drain/ }).click();
  const box = page.locator('.modal').first(); for (const l of [/emptyDir/, /--force/]) await box.getByLabel(l).check(); await box.getByRole('button', { name: /drain 실행/ }).click(); await page.locator('.modal').last().getByRole('textbox').fill('worker-1'); await page.getByRole('button', { name: '실행', exact: true }).click();
  await page.locator('.toast-wrap').getByText(/일부만 축출/).waitFor(); await box.getByText('PDB 거부(429)').waitFor(); rule = () => {}; await box.getByRole('button', { name: '닫기' }).last().click(); return true;
});
await check('kube-system command: cancelling the confirmation frees the button', async () => {
  await go('#/r/core/v1/pods'); await page.getByRole('link', { name: /^coredns-/ }).first().click(); await page.getByRole('button', { name: '실행', exact: true }).click(); await page.getByRole('button', { name: '확인하고 실행' }).waitFor();
  await page.locator('.podtools').getByRole('button', { name: '취소' }).click(); return await page.getByRole('button', { name: '실행', exact: true }).isEnabled();
});
await check("KAC's own read-only account is applied with one confirmation", async () => {
  await apply(readFileSync(join(root, 'deploy/rbac/kac-readonly.yaml'), 'utf8')); await page.locator('.modal').getByRole('textbox').fill('kac-system, hacknyang-kac-viewer'); await page.getByRole('button', { name: '실행', exact: true }).click();
  await page.getByText('적용됨').nth(3).waitFor(); return true;
});
await check('three documents, the second refused: saved, failed and not tried are shown, the text stays', async () => {
  rule = (m, p) => (m === 'PATCH' && p.endsWith('/two') ? 422 : undefined); await apply(['one', 'two', 'three'].map((n) => `apiVersion: v1\nkind: ConfigMap\nmetadata: { name: ${n}, namespace: kac-demo }\n`).join('---\n'));
  for (const t of ['적용됨', '실패 · failed', '시도 안 함 · not tried']) await page.locator('.card').getByText(t, { exact: true }).first().waitFor(); rule = () => {}; return (await page.getByLabel('YAML', { exact: true }).inputValue()).includes('three');
});
await check('the object changed after the preview: nothing is sent, the old preview goes, a new one can be applied', async () => {
  const yaml = 'apiVersion: apps/v1\nkind: Deployment\nmetadata: { name: web, namespace: kac-demo }\nspec: { replicas: 5 }\n', look = page.getByRole('button', { name: '서버 검증 + Diff' }), put = page.getByRole('button', { name: '적용', exact: true }), url = `http://127.0.0.1:${fakes.edit.port}/apis/apps/v1/namespaces/kac-demo/deployments/web`;
  await go('#/apply'); await page.getByLabel('YAML', { exact: true }).fill(yaml); await look.click(); await page.locator('.diff .add').first().waitFor(); await fetch(url, { method: 'PATCH', headers: { 'content-type': 'application/merge-patch+json' }, body: '{"spec":{"replicas":9}}' }); const n = sent(/^PATCH .*\/deployments\/web$/);
  await put.click(); await page.locator('.toast-wrap').getByText(/클러스터에서 바뀌었습니다/).waitFor(); await page.getByText('서버 검증 결과가 여기에 표시됩니다.').waitFor(); if (sent(/^PATCH .*\/deployments\/web$/) !== n) throw new Error('it was sent');
  await look.click(); await page.locator('.diff .del, .diff .rm').first().waitFor(); await put.click(); await page.locator('.card').getByText('적용됨', { exact: true }).first().waitFor(); return (await (await fetch(url)).json() as any).spec.replicas === 5;
});
await check('a confirmation belongs to the cluster it was asked for: elsewhere it is refused, and it goes with the page', async () => {
  const other = await open(), box = page.locator('.modal').last(), ask = async () => { await go('#/o/apps/v1/deployments/kac-demo/api'); await page.getByRole('button', { name: '삭제…' }).click(); await page.locator('.modal').getByRole('button', { name: '삭제', exact: true }).click(); await box.getByRole('textbox').fill('api'); };
  const turn = async (name: string) => { const said = other.waitForResponse((r) => r.url().endsWith('/api/context')); await context(name, other); await said; if (name === 'a') await admin(other); }, n = seen.edit.length, m = seen.a.length;
  await ask(); await turn('a'); await box.getByRole('button', { name: '실행', exact: true }).click(); await page.locator('.toast-wrap').getByText('다른 클러스터로 바뀌었습니다. 다시 불러오세요.').waitFor();
  await turn('edit'); await page.reload(); await page.waitForSelector('.hn-topbar'); await admin(); await ask(); await turn('a');
  await page.getByRole('button', { name: '새로고침' }).first().evaluate((b) => (b as HTMLButtonElement).click()); await page.getByRole('button', { name: /다시 불러오기/ }).evaluate((b) => (b as HTMLButtonElement).click()); await box.waitFor({ state: 'detached' });
  const sentTo = [...seen.edit.slice(n), ...seen.a.slice(m)].filter((x) => x.startsWith('DELETE')); await turn('edit'); await other.close(); await page.reload(); await page.waitForSelector('.hn-topbar'); await admin(); if (sentTo.length) throw new Error(sentTo.join()); return true;
});
await check('audit page: a cut line is reported, an unfinished change is visible', async () => {
  appendFileSync(join(data, 'audit.jsonl'), '{"at":"2026-01-01T00:00:00Z","id":"x1","action":"drain","target":"Node cut-node","result":"started"}\n{"at":"2026'); await go('#/audit');
  await page.getByText('1줄을 건너뛰었습니다').waitFor(); await page.locator('tr', { hasText: 'cut-node' }).getByText('끝 기록 없음').waitFor(); await page.locator('tr', { hasText: 'Node worker-1' }).getByText('일부').first().waitFor(); return true;
});
}

// ── keyboard only
if (await part('keyboard')) {
const key = async (k: string, n = 1, p: Page = page) => { for (let i = 0; i < n; i++) await p.keyboard.press(k); };
const inside = (sel: string, p: Page = page) => p.evaluate((s) => { const e = document.activeElement; return !!e?.closest(s); }, sel); const at = (sel: string, p: Page = page) => p.evaluate((s) => !!document.activeElement?.matches(s), sel);
await check('dialog: Enter opens it with the focus inside and a name, Tab stays in it, Escape closes it and the focus goes back', async () => {
  const b = page.getByTitle('읽기 전용 / 관리 모드 전환'); await b.focus(); await key('Enter'); await page.getByRole('dialog', { name: '관리 모드로 전환' }).waitFor(); if (!(await inside('dialog'))) return false;
  for (let i = 0; i < 8; i++) { await key('Tab'); if (!(await inside('dialog')) && !(await at('body'))) return false; }
  await key('Escape'); await page.getByRole('dialog').waitFor({ state: 'detached' }); return await at('[title="읽기 전용 / 관리 모드 전환"]');
});
await check('typed-name dialog over another dialog: starts in the field, Escape cancels only it, messages stay on top', async () => {
  await admin(); await go('#/o/apps/v1/deployments/kac-demo/web'); await page.getByRole('button', { name: '삭제…' }).click(); const del = page.getByRole('dialog', { name: 'Deployment web 삭제' }); await del.waitFor();
  await del.getByRole('button', { name: 'dry-run' }).click(); await page.locator('.toast-wrap:popover-open').getByText('dry-run').waitFor();
  await del.getByRole('button', { name: '삭제', exact: true }).focus(); await key('Enter'); await page.getByLabel('확인용 이름 입력').waitFor(); if (!(await at('[aria-label="확인용 이름 입력"]'))) return false;
  await key('Escape'); await page.getByLabel('확인용 이름 입력').waitFor({ state: 'detached' }); await page.waitForTimeout(200); return await del.isVisible() && (await page.evaluate(() => document.activeElement?.textContent)) === '삭제';
});
await check('dialog: a press on its own edge or scrollbar keeps it, a press outside closes it, an older message is lifted above it', async () => {
  await page.keyboard.press('Escape'); await page.waitForFunction(() => !document.querySelector('.toast-wrap .alert'), null, { timeout: 15_000 }); // a message of the check before, ending just now, would use up the one event listened for below
  await page.getByRole('button', { name: '미리보기' }).first().click(); await page.locator('.toast-wrap .alert').first().waitFor(); await page.evaluate(() => { const t = document.querySelector('.toast-wrap')!; t.addEventListener('toggle', () => { (window as any).raised = !!document.querySelector('dialog:modal') && t.matches(':popover-open'); }, { once: true }); }); // the popover opened last is on top
  await page.getByRole('button', { name: '삭제…' }).click(); const d = page.locator('dialog'); await d.waitFor(); await page.waitForTimeout(200); if (!(await page.evaluate(() => (window as any).raised))) return false;
  const inside = async (dx: number) => d.evaluate((e, x) => { const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: r.right + x, clientY: r.top + 40 })); }, dx); await inside(-4); await page.waitForTimeout(200); if (await d.count() !== 1) return false; await inside(30); await d.waitFor({ state: 'detached' }); await page.getByRole('button', { name: '삭제…' }).click(); return true;
});
await check('a button keeps the focus while its action runs', async () => {
  await page.keyboard.press('Escape'); const b = page.getByRole('button', { name: '미리보기' }).first(); await b.focus(); await key('Enter'); await page.waitForTimeout(1200); return page.evaluate(() => document.activeElement?.textContent === '미리보기');
});
await check('network page: a Pod opens its panel with the keyboard', async () => {
  await go('#/network'); await page.locator('.pod').first().waitFor(); await page.locator('.pod', { hasText: 'db-0' }).first().focus(); await key('Enter'); await page.getByLabel('대상 Pod').waitFor(); return true;
});
await check('every page has its own title', async () => {
  const t = new Set<string>(); const all = ['#/overview', '#/r/core/v1/pods', '#/o/apps/v1/deployments/kac-demo/web', '#/network', '#/learn', '#/learn/self-healing', '#/learn/scheduling', '#/audit'];
  for (const h of all) { await go(h); await page.waitForTimeout(500); t.add(await page.title()); } if (t.size !== all.length) console.log([...t]); return t.size === all.length;
});
await check('phone: links of the closed menu are not Tab stops, Escape closes the open one', async () => {
  const p = await open(); await p.setViewportSize({ width: 390, height: 800 }); await p.waitForTimeout(400); for (let i = 0; i < 15; i++) { await key('Tab', 1, p); if (await inside('.hn-side .hn-nav', p)) return false; }
  const b = p.getByRole('button', { name: '메뉴 열기' }); await b.focus(); await key('Enter', 1, p); await p.locator('.hn-side .hn-nsec-l a').first().waitFor(); await p.waitForTimeout(300); await key('Escape', 1, p); await b.waitFor(); await p.waitForTimeout(400); if (!(await at('.hn-menu-btn', p))) return false; const hidden = await p.locator('.hn-side .hn-nsec-l a').first().isHidden(); await p.close(); return hidden;
});
await check('reduced motion: the dot of the request flow stands still', async () => {
  const p = await open(); const dots = async () => { await go('#/audit', p); await go('#/learn/flow/service', p); await p.waitForTimeout(500); if (!(await p.locator('.packet').count())) { await go((await p.evaluate(() => { location.hash = '#/learn'; return ''; })) || '#/learn', p); await p.locator('a[href^="#/learn/flow/"]').first().click(); } await p.locator('.packet').first().waitFor({ state: 'attached' }); return p.locator('.packet animateMotion').count(); };
  const moves = await dots(); await p.emulateMedia({ reducedMotion: 'reduce' }); const still = await dots(); await p.close(); return moves === 1 && still === 0;
});
}

console.log(fail ? `\n${fail} flow(s) failed` : '\nall flows passed');
await browser.close(); kac!.kill(); Object.values(fakes).forEach((f) => f.close()); process.exit(fail ? 1 : 0);
