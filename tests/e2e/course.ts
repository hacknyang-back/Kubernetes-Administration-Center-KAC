import { examples, faults, routeLab } from '../../packages/core/academy/service-lab.ts';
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

  await p.evaluate(() => localStorage.setItem('kac.academy.solution.broken-svc', '1'));
  await p.goto(base + '/#/learn/course/routing');
  await click('세 판 연습 시작');
  const seed = async () => Number((await p.locator('.ac-tools h2').innerText()).match(/lab-(\d+)/)![1]);
  const submit = () => click('원인과 복구 상태 검증');
  const cases = new Set<string>();
  for (let i = 0; i < 3; i++) {
    await has('섞어 풀기 ' + (i + 1));
    const n = await seed();
    await click('수정 예시 보기');
    const fix = await p.locator('.route-answer pre').innerText();
    const fault = faults.find(f => examples(routeLab(n, f))[0] === fix)!;
    cases.add(fault);
    await click(fault);
    await submit();
    await has('미충족');
    await command(fix);
    await click('15초');
    await click('15초');
    await submit();
    if (i < 2) await click('다음 장애 진단');
  }
  assert.equal(cases.size, 3);
  await has('세 판 연습 성공');
  await click('새 조건으로 독립 재평가');
  const seen = routeLab(await seed());
  await click('해설 열기 · 이 판은 복습');
  await has('이번 판은 복습');
  for (const f of seen.causes) await click(f);
  for (const fix of examples(seen)) await command(fix);
  await click('15초');
  await click('15초');
  await submit();
  await has('복습 완료');
  await has('개인 최고 단계 · 연습 성공');
  await click('새 조건으로 독립 재평가');
  const fresh = routeLab(await seed());
  assert.notDeepEqual(fresh.causes, seen.causes);
  assert.notEqual(fresh.target.app, seen.target.app);
  await snap('routing');
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(450);
  await snap('routing-mobile');
  await p.setViewportSize({ width: 1366, height: 768 });
  for (const f of fresh.causes) await click(f);
  for (const [i, fix] of examples(fresh).entries()) {
    await command(fix);
    await click('15초');
    await click('15초');
    await submit();
    if (!i) await has('미충족');
  }
  await has('새 조건 독립 확인 통과');
  await p.reload();
  await has('개인 최고 단계 · 독립 확인 통과');
  await click('새 조건으로 독립 재평가');
  assert.notEqual(await seed(), fresh.seed);
  assert.equal(await p.evaluate(() => localStorage.getItem('kac.academy.solution.broken-svc')), '1');
  console.log('PASS B2 세 원인, 해설 후 복습, 다른 조건 재평가, 부분 복구 거부, 최고 단계 복원');
  assert.equal(await legacy(), old);
  assert.deepEqual(errors, []);
}
