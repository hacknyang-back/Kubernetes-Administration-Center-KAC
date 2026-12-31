import assert from 'node:assert/strict';
import type { Page } from '@playwright/test';

export async function units(p: Page, base: string) {
  const errors: string[] = [];
  p.on('pageerror', e => errors.push(e.message));
  const button = (name: string) => p.getByRole('button', { name, exact: true });
  const click = (name: string) => button(name).click();
  const has = (text: string) => p.getByText(text, { exact: false }).first().waitFor();
  const command = async (line: string) => {
    const input = p.getByLabel('명령 입력');
    await input.fill(line);
    await input.press('Enter');
    await p.waitForFunction(() => (document.querySelector('#term-in') as HTMLTextAreaElement)?.value === '');
  };
  const snap = async (name: string) => {
    const main = p.locator('#hn-main');
    assert(await main.evaluate(el => el.scrollWidth <= el.clientWidth + 1), name + ' overflows');
    if (process.env.E2E_OUT) await p.screenshot({ path: process.env.E2E_OUT + '/' + name + '.png' });
  };
  const legacy = () => p.evaluate(() => JSON.stringify(Object.entries(localStorage).filter(([k]) => k.startsWith('kac.learn.')).sort()));
  await p.goto(base + '/#/learn');
  await p.locator('.learn-hero').waitFor();
  const old = await legacy();
  await p.locator('a[href="#/learn/course/pods"]').click();
  await click('실행 중이던 둘 다');
  await has('삭제한 객체를 누가');
  await click('관리되는 쪽만 새 Pod로');
  await p.locator('[data-pod=solo] summary').first().click();
  await has('busybox:1.37');
  await snap('pods');
  await click('현재 상태 확인');
  await has('solo가 아직 있습니다');
  const pod = await p.locator('.managed [data-pod]').first().getAttribute('data-pod');
  for (const line of ['kubectl delete pod solo', 'k delete pod ' + pod,
    'kubectl scale deploy/site --replicas=1', 'kubectl scale deploy site --replicas=3']) {
    await command(line);
    await click('15초');
    await click('현재 상태 확인');
  }
  await has('네 단계 확인');
  assert.equal(await p.locator('.ac-table tbody tr').count(), 5);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(450); // wait for the desktop navigation to collapse
  await snap('pods-result');
  await p.setViewportSize({ width: 1366, height: 768 });
  await p.reload();
  await has('개인 최고 단계 · 연습 성공');
  assert.equal(await p.locator('.ac-table').count(), 0);
  console.log('PASS B1 independent pod, replacement, desired replicas and restore');
  assert.equal(await legacy(), old);
  assert.deepEqual(errors, []);
}
