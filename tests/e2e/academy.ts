// Local sample only. Start our own process and never print the login URL or the server's output.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium, type Page } from '@playwright/test';
import { shared, units } from './course.ts';
import { layouts } from './study-views.ts';
import { links } from '../../packages/core/academy-unit.ts';
import { recordKey } from '../../apps/web/src/lib/academy-record.ts';
import { problemOf } from '../../packages/core/cka.ts';
import { roundOf } from '../../packages/core/repair.ts';

const host = '127.0.0.1';
const socket = createServer().listen(0, host);
await once(socket, 'listening');
const address = socket.address();
assert(address && typeof address !== 'string');
const { port } = address;
socket.close();
await once(socket, 'close');
const base = `http://${host}:${port}`;
const data = mkdtempSync(join(tmpdir(), 'kac-academy-'));
const server = spawn(process.execPath, ['scripts/sample.ts'], {
  env: { ...process.env, KAC_DATA_DIR: data, KAC_HOST: host, KAC_PORT: String(port), KAC_CONTEXT: '', FAKE_PORT: '0', KAC_DEV: '' },
  stdio: ['ignore', 'pipe', 'ignore'],
});
const exited = once(server, 'exit');
let started = false;
server.stdout.on('data', buf => { if (String(buf).includes('/auth?token=')) started = true; });
const problem = problemOf('broken-svc')!;
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const command = async (p: Page, line: string) => {
  const input = p.getByLabel('명령 입력');
  await input.fill(line);
  await input.press('Enter');
  await p.waitForFunction(() => (document.querySelector('#term-in') as HTMLTextAreaElement)?.value === '');
};
async function legacy(p: Page) {
  const go = (hash: string) => p.goto(base + '/' + hash);
  const saved = (k: string) => p.evaluate(key => JSON.parse(localStorage.getItem('kac.learn.' + key) ?? 'null'), k);
  await go('#/learn/service');
  await button(p, '보여 주기').waitFor();
  for (let i = 1; i <= 3; i++) {
    await button(p, '보여 주기').click();
    await p.waitForFunction(n => document.querySelectorAll('.steps li.done').length === n, i);
  }
  await p.locator('.quiz').waitFor();
  assert.equal((await saved('done')).service, true);
  assert(!(await saved('log')).some(e => e.ev === 'quiz'));
  for (const q of await p.locator('.quiz-q').all()) await q.locator('button').first().click();
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('kac.learn.log')!).some(e => e.ev === 'quiz'));
  await go('#/repair/selector');
  await p.getByLabel('명령 입력').waitFor();
  const key = 'save.v4.repair.selector';
  const { seed } = (await saved(key)).st;
  assert(!(await saved('best'))?.['repair.selector']);
  await command(p, roundOf('selector', seed).fix[0]);
  assert.equal((await saved(key)).st.healed, null);
  await p.locator('.heal-card').waitFor();
  assert((await saved('best'))['repair.selector']);
  assert((await saved('done'))['repair.selector']);
  await go('#/cka/p/broken-svc');
  for (const line of problem.solve) await command(p, line);
  assert.equal((await saved('best'))['cka.broken-svc'], undefined);
  await button(p, '채점하기').click();
  await p.locator('.cka-result').waitFor();
  assert.equal((await saved('best'))['cka.broken-svc'], '100');
  assert.equal((await saved('done'))['cka.broken-svc'], true);
  assert.equal(await saved('cka.exam'), null);
  console.log('PASS legacy lesson + quiz, repair + HOLD, CKA + mark');
}

async function course(p: Page, mode: 'first' | 'seen' | 'live') {
  const review = mode !== 'first';
  if (mode === 'seen') await p.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [], writes: string[] = [];
  p.on('pageerror', e => errors.push(e.message));
  const snap = async (name: string) => {
    if (process.env.E2E_OUT) await p.screenshot({ path: join(process.env.E2E_OUT, mode + '-' + name + '.png') });
    const overflow = await p.evaluate(() => {
      const main = document.querySelector('#hn-main')!;
      return Math.max(main.scrollWidth - main.clientWidth, document.body.scrollWidth - innerWidth);
    });
    assert(overflow <= 1, name + ': overflow ' + overflow);
  };
  const go = (hash: string) => p.goto(base + '/' + hash);
  const click = (name: string) => button(p, name).click();
  const text = (s: string) => p.getByText(s, { exact: false }).first().waitFor();
  const store = () => p.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith('kac.learn.'))));
  if (mode === 'seen') {
    await go('#/cka/p/broken-svc');
    await click('풀이 보기');
    await p.locator('.look-back').waitFor();
  }
  if (mode === 'first') {
    await go('#/map');
    await text('지금 고칠 것');
    await p.locator('.banner.sample').waitFor();
    await go('#/overview');
    await text('준비 상태 점검');
    await go('#/r/core/v1/nodes');
    await text('worker-1');
    assert.equal(await p.locator('.banner.admin').count(), 0);
    console.log('PASS sample map, overview and nodes');
  }
  await go('#/learn');
  await p.locator('a[href="#/learn/academy"]').waitFor();
  assert(!await p.evaluate(() => performance.getEntriesByType('resource').some(r => r.name.includes('/Academy-'))));
  const old = await store();
  await p.locator('a[href="#/learn/academy"]').focus();
  await p.keyboard.press('Enter');
  await text('Running만 확인했다');
  await snap('intro');
  await p.keyboard.press('Tab');
  assert(await p.locator('.ac-choice').first().evaluate(e => e === document.activeElement && e.matches(':focus-visible')));
  await p.locator('.ac-choice').first().click();
  await text('증거가 사라질');
  await click('근거 보기');
  await p.locator('.ac-path').waitFor();
  await snap('evidence');
  const selector = await p.locator('.ac-label-row code').nth(1).textContent();
  const [ns, app] = (await p.locator('.ac-caption b').innerText()).split(' / ');
  await p.locator('.ac-read summary').click();
  await text('spec.selector');
  for (const field of ['metadata.labels', 'endpoints', 'listening', 'from']) {
    await click('다음 구간');
    await p.locator('.ac-read summary').click();
    assert((await p.locator('.ac-read pre').innerText()).includes(field));
    assert.equal(await p.locator('.ac-path [aria-pressed=true]').count(), 1);
  }
  await click('Pod 준비 실패');
  await text('Ready 값과');
  await click('선택 조건 불일치');
  await click('같은 판에서 수리하기');
  p.on('request', r => { if (r.method() !== 'GET' && new URL(r.url()).pathname.startsWith('/api/')) writes.push(r.method()); });
  await click('시간 멈추기');
  await snap('workshop');
  for (const chip of await p.locator('.bterm-c button').all()) {
    await chip.click();
    await p.keyboard.press('Enter');
  }
  await command(p, `kubectl set selector svc/${app} -n ${ns} app=wrong`);
  await click('응답 재검사');
  await text('선택된 Pod가 없습니다');
  await command(p, `kubectl set selector svc/${app} -n ${ns} ${selector}`);
  await click('응답 재검사');
  await text('회복 시간이 다 차면');
  await click('15초');
  await click('응답 재검사');
  await text('전후 비교 ·');
  await text('HTTP 200');
  await snap('comparison');
  await click('포트 사례');
  await text('앱 수신 번호를 비교하세요');
  await click('준비 실패 사례');
  await text('준비된 주소가 없습니다');
  await click(mode === 'seen' ? '풀이를 본 적 있음 · 복습' : '풀이를 본 적 없음 · 독립 적용');
  await text(problem.title);
  assert.equal(await p.locator('.look-back').count(), 0);
  if (mode === 'live') {
    await click('풀이 보기 · 복습으로 전환');
    await p.locator('.look-back').waitFor();
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await p.locator('.look-back button[aria-label="명령 복사"]').first().click();
    await p.waitForFunction(line => navigator.clipboard.readText().then(t => t === line), problem.solve[0]);
    await click('문제 초기화');
    assert.equal(await p.locator('.look-back').count(), 0);
  }
  await click('채점하기');
  await text('미충족');
  await command(p, problem.solve[1]);
  await click('채점하기');
  await text('미충족');
  await snap('partial');
  await command(p, problem.solve[2]);
  await click('채점하기');
  await text('100점');
  await click('결과표와 30초 설명');
  await text('내 말로 정리하기');
  const expected = review ? '복습 · 독립 확인 대기' : '독립 확인 통과';
  await p.locator('.ac-result').getByText(expected, { exact: false }).waitFor();
  const notes = p.locator('.ac-box textarea');
  assert.equal(await notes.count(), 5);
  for (const note of await notes.all()) await note.fill('관찰한 값과 다시 확인한 결과를 정리합니다. '.repeat(5).slice(0, 100));
  await snap('report');
  assert.equal(await p.locator('a[href="#/learn/course/routing"]').count(), 1);
  const pdf = await p.pdf({ format: 'A4', path: process.env.E2E_OUT ? join(process.env.E2E_OUT, 'sheet.pdf') : undefined });
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, 1);
  const kept = await store();
  assert.equal(Object.keys(kept).length, Object.keys(old).length);
  for (const key of Object.keys(old)) assert(kept[key] === old[key], 'legacy key changed: ' + key);
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  await p.reload();
  await text('Running만 확인했다');
  await text('개인 기록 · ' + (review ? '연습 복구' : '독립 확인 통과'));
  assert.equal(await p.locator('.ac-result').count(), 0);
  if (mode === 'first') {
    await p.locator('.ac-choice').first().click();
    await click('근거 보기');
    await click('Pod 준비 실패');
    await text('개인 기록 · 독립 확인 통과');
  }
  console.log('PASS K10', mode, expected, 'A4 1 page, no legacy writes');
}

async function histories(p: Page) {
  await legacy(p);
  await p.goto(base + '/#/repair/port');
  await command(p, 'kubectl get svc');
  await p.goto(base + '/#/cka');
  await p.getByRole('button', { name: /짧은 모의시험/ }).click();
  await p.getByRole('timer').waitFor();
  await command(p, 'echo saved > exam.txt');
  await button(p, '다시 볼 문제').click();
  const end = await p.evaluate(() => JSON.parse(localStorage.getItem('kac.learn.cka.exam')!).end);
  await course(p, 'live');
  const snapshot = () => p.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => k.startsWith('kac.learn.')).sort()));
  const baseline = await snapshot();
  await p.goto(base + '/#/learn/course/routing');
  await button(p, '새 조건으로 독립 재평가').click();
  await command(p, 'kubectl get svc');
  await button(p, '해설 열기 · 이 판은 복습').click();
  await button(p, '이 판을 버리고 새 조건 받기').click();
  await command(p, 'kubectl get pods');
  assert.equal(await snapshot() === baseline, true, '재평가 중 기존 저장값 변경');
  await p.goto(base + '/#/cka/exam');
  await p.getByRole('timer').waitFor();
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('kac.learn.cka.exam')!).end), end);
  await command(p, 'cat exam.txt');
  await p.locator('.bterm pre.out', { hasText: /^saved$/ }).waitFor();
  console.log('PASS K08 ongoing exam and prior work');
}

async function resilience(p: Page) {
  const back = () => p.locator('a[href="#/learn/academy"]').click();
  const evidence = async () => {
    await p.locator('.ac-choice').first().click();
    await button(p, '근거 보기').click();
    await p.locator('.ac-caption').waitFor();
  };
  await p.goto(base + '/#/learn');
  await p.evaluate(k => localStorage.setItem(k, '{incomplete'), recordKey);
  await back();
  await p.getByText(/저장 기록을 읽지/).waitFor();
  await evidence();
  await button(p, '발표용 가리기').click();
  assert(!await p.locator('.ac-evidence').isVisible());
  await button(p, '수업 다시 보이기').click();
  const first = await p.locator('.ac-caption b').innerText();
  p.once('dialog', dialog => dialog.accept());
  await button(p, '다른 판').click();
  await p.waitForFunction(was => document.querySelector('.ac-caption b')?.textContent !== was, first);
  await p.goBack();
  await p.locator('.learn-hero').waitFor();
  await p.goForward();
  await p.locator('.ac-choice').first().waitFor();
  assert.equal(await p.locator('.ac-caption').count(), 0);
  await evidence();
  await p.evaluate(k => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === k) throw new DOMException('full', 'QuotaExceededError');
      return write.call(this, key, value);
    };
  }, recordKey);
  await button(p, '선택 조건 불일치').click();
  await button(p, '같은 판에서 수리하기').click();
  await p.getByText(/저장 실패/).waitFor();
  await command(p, 'kubectl get svc');
  await p.reload();
  await p.getByText(/저장 기록을 읽지/).waitFor();
  await p.locator('.ac-top summary').click();
  p.once('dialog', dialog => dialog.accept());
  await button(p, '수업 성취 초기화').click();
  await p.waitForFunction(k => localStorage.getItem(k) === null, recordKey);
  await p.locator('.ac-more summary').click();
  for (const href of Object.values(links)) {
    const popup = p.waitForEvent('popup');
    await p.locator('.ac-more a[href="' + href + '"]').click();
    const other = await popup;
    await other.locator(href.startsWith('#/learn') ? '.steps' : href.startsWith('#/repair') ? '.guess' : '.cka-task').waitFor();
    assert.equal(new URL(other.url()).hash, href);
    await other.close();
    assert.equal(new URL(p.url()).hash, '#/learn/academy');
  }
  assert.equal(await p.evaluate(k => localStorage.getItem(k), recordKey), null);
  console.log('PASS K07 damaged record, restart, history, full storage, reset and K09 five links');
}


try {
  for (let i = 0; !started && server.exitCode === null && i < 200; i++) await sleep(100);
  assert(started, 'sample did not start');
  if (process.platform === 'linux') {
    const sockets = execFileSync('ss', ['-Hltn', 'sport = :' + port], { encoding: 'utf8' }).trim().split('\n');
    const local = sockets.map(s => s.split(/\s+/)[3]);
    assert(local.includes(host + ':' + port) && local.every(a => [host + ':' + port, '[::1]:' + port].includes(a)));
    console.log('PASS sample loopback only', local.length);
  }
  const browser = await chromium.launch({ executablePath: process.env.KAC_CHROMIUM || undefined });
  try {
    console.log('Chromium', browser.version(), 'sample', base);
    const page = async (theme = 'light') => {
      const p = await browser.newPage({ viewport: { width: 1366, height: 768 }, locale: 'ko-KR' });
      p.setDefaultTimeout(10000);
      await p.addInitScript(t => { localStorage.setItem('kac.guide', 'done'); localStorage.setItem('kac.theme', localStorage.getItem('kac.theme') || t); }, theme);
      const token = readFileSync(join(data, 'token'), 'utf8').trim();
      await p.goto(base + '/auth?token=' + token).catch(() => { throw Error('sample login failed'); });
      await p.waitForSelector('.hn-topbar');
      return p;
    };
    if (!process.env.KAC_VIEWS_ONLY) await units(await page(), base);
    if (!process.env.KAC_VIEWS_ONLY) await shared(await page(), base);
    if (!process.env.KAC_COURSE_ONLY) await layouts(await page(), base);
    if (!process.env.KAC_COURSE_ONLY && !process.env.KAC_VIEWS_ONLY) {
      await course(await page(), 'first');
      await course(await page(), 'seen');
      await histories(await page('dark'));
      await resilience(await page());
    }
  } finally { await browser.close(); }
} finally {
  server.kill();
  await exited;
  rmSync(data, { recursive: true, force: true });
}
