import { examples, faults, routeLab } from '../../packages/core/academy/service-lab.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { order, routeFor, study } from '../../apps/web/src/lib/study.ts';

export async function units(p: Page, base: string) {
  const errors: string[] = [];
  p.on('pageerror', e => errors.push(e.message));
  const writes: string[] = [];
  p.on('request', r => {
    if (new URL(r.url()).pathname.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(r.method())) writes.push(r.method());
  });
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
  console.log('PASS B1 독립 Pod와 관리 Pod, 선언 변경 및 복원');

  await p.evaluate(() => localStorage.setItem('kac.academy.solution.broken-svc', '1'));
  await p.goto(base + '/#/learn/course/routing');
  await click('확실하다');
  await has('앱이 듣는 번호가 같은지도');
  await click('아직 모른다');
  await p.evaluate(() => {
    // Capture exactly what the copy button requests without writing the host clipboard.
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text: string) => { document.body.dataset.copied = text; },
    } });
  });
  await click('세 판 연습 시작');
  const seed = async () => Number((await p.locator('.ac-tools h2').innerText()).match(/lab-(\d+)/)![1]);
  const submit = () => click('원인과 복구 상태 검증');
  const cases = new Set<string>();
  for (let i = 0; i < 3; i++) {
    await has('섞어 풀기 ' + (i + 1));
    const n = await seed();
    await click('수정 예시 보기');
    const fix = await p.locator('.route-answer pre').innerText();
    await click('연습 명령 복사');
    assert.equal(await p.evaluate(() => document.body.dataset.copied), fix);
    assert.equal(await p.getByLabel('명령 입력').inputValue(), '');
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
  await click('명령 예시 가리기');
  assert.equal(await p.locator('.route-answer pre:visible').count(), 0);
  await click('명령 예시 표시');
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
  // Solve the unseen case from the displayed evidence alone, using both YAML editors.
  const app = (await p.locator('.ac-caption b:visible').innerText()).split(' / ')[1];
  const [target, port] = (await p.locator('.service-flow b').nth(3).innerText()).split(' → ').map(Number);
  const output = p.locator('.bterm pre.out').last();
  await command('kubectl get svc ' + app + ' -o yaml');
  assert.equal(Number((await output.innerText()).match(/targetPort: (\d+)/)?.[1]), target);
  await command('kubectl logs deploy/' + app);
  assert.equal(Number((await output.innerText()).match(/listening on :(\d+)/)?.[1]), port);
  const checkAddresses = async () => {
    await command('kubectl get endpointslices -l kubernetes.io/service-name=' + app + ' -o yaml');
    const yaml = await output.innerText();
    assert.match(yaml, /kind: EndpointSlice/);
    const ready = (yaml.match(/ready: true/g) ?? []).length;
    assert.equal(parseInt(await p.locator('.service-flow b').nth(2).innerText(), 10), ready);
  };
  await checkAddresses();
  const path = (await p.getByText(/두 라벨을 모두 선택하고/).locator('code').innerText()).trim();
  await p.locator('.ac-evidence:visible .ac-path button').first().click();
  const badLabel = p.locator('.ac-evidence:visible .ac-label-row').filter({ hasText: '불일치' }).first();
  const selector = !!await badLabel.count();
  const pair = selector ? (await badLabel.locator('code').nth(1).innerText()).split('=') : [];
  await click(selector ? 'selector' : 'targetPort');
  await click('readiness');
  for (const [i, kind] of ['svc', 'deploy'].entries()) {
    await command('kubectl edit ' + kind + ' ' + app);
    const editor = p.locator('.bench-ed');
    const text = await editor.inputValue();
    const changed = i === 0 ?
      (selector ? text.replace(pair[0] + ': old', pair[0] + ': ' + pair[1]) : text.replace(/targetPort: \d+/, 'targetPort: ' + port)) :
      text.replace(/path: \/\w+/, 'path: ' + path).replace(/port: \d+/, 'port: ' + port);
    assert.notEqual(changed, text);
    await editor.fill(changed);
    await editor.press('Control+s');
    await editor.waitFor({ state: 'detached' });
    await click('15초');
    await click('15초');
    await checkAddresses();
    await submit();
    if (!i) await has('미충족');
  }
  await has('새 조건 독립 확인 통과');
  await has('준비 검사 전후');
  await p.reload();
  await has('개인 최고 단계 · 독립 확인 통과');
  await click('새 조건으로 독립 재평가');
  assert.notEqual(await seed(), fresh.seed);
  assert.equal(await p.evaluate(() => localStorage.getItem('kac.academy.solution.broken-svc')), '1');
  const opened = p.waitForEvent('popup');
  await p.evaluate(() => { window.open(location.href, '_blank'); });
  const other = await opened;
  try {
    await other.getByRole('button', { name: '새 조건으로 독립 재평가', exact: true }).click();
    await other.getByText(/독립 재평가 진행 중/).waitFor();
    await p.locator('.ac-tools h2').filter({ hasText: '이번 판은 복습' }).waitFor();
  } finally { await other.close(); }
  await p.goto(base + '/#/learn');
  await p.locator('a[href="#/learn/course/routing"]').getByText('이 브라우저의 최고 단계 · 독립 확인 통과').waitFor();
  await p.goBack();
  await has('개인 최고 단계 · 독립 확인 통과');
  assert.equal(await p.locator('.service-flow').count(), 0);
  await p.evaluate(() => localStorage.setItem('kac.academy.routing.attempt.v1', 'bad'));
  await click('새 조건으로 독립 재평가');
  await has('이번 판은 복습');
  await has('출제 번호를 읽거나 저장하지 못했습니다');
  console.log('PASS B2 세 원인, 해설 후 복습, 다른 조건 재평가, 부분 복구 거부, 최고 단계 복원');

  await p.goto(base + '/#/learn/course/rollout');
  await click('배포 이력 열기');
  for (let n = 1; n <= 3; n++) {
    const title = await p.getByRole('heading', { name: '사건 ' + n + ' / 3' }).innerText();
    const app = title.split(' / ').at(-1);
    const state = await p.locator('.revision-grid .active').first().innerText();
    await click('메모리 한도 초과');
    assert(await button('배포와 요청 재검사').isDisabled());
    await click(state.includes('배치 전') ? '배치할 CPU 부족' : state.includes('ImagePull') ? '이미지 가져오기 실패' : '앱에 필요한 설정 누락');
    await click('배포와 요청 재검사');
    await has('이전 ReplicaSet이 새 이력');
    if (n === 1) await snap('rollout');
    await command('kubectl rollout undo deploy/' + app);
    await click('15초');
    await click('배포와 요청 재검사');
    await has('정상 템플릿 복원');
    if (n < 3) await click('다음 배포 조사');
  }
  await has('세 배포 복구 성공');
  console.log('PASS B3 HTTP 성공 중 배포 실패, 원인 세 가지, 롤백과 이력 검증');

  await p.goto(base + '/#/learn/course/resources');
  for (const [n, sizing] of ['--requests=cpu=50m', '--requests=memory=128Mi --limits=memory=256Mi'].entries()) {
    const title = await p.getByRole('heading', { name: '자원 실습 ' + (n + 1) }).innerText();
    const app = title.split(' / ').at(-1);
    await click(n ? '메모리 한도 초과' : '배치할 CPU 부족');
    await command('kubectl set resources deploy/' + app + ' ' + sizing);
    await click('15초');
    await click('15초');
    await click('자원과 배포 검증');
    await click(n ? '저장소 실험으로' : '다음 자원 장애');
  }
  const writer = await p.locator('[data-writer]').getAttribute('data-writer');
  for (const dir of ['data', 'scratch']) await command("k exec " + writer + " -- sh -c 'echo cube > /" + dir + "/note'");
  await click('파일 기록 확인');
  await click('같은 이름이면 반드시 보존된다');
  assert(await button('교체 후 검증').isDisabled());
  await click('회수 정책과 백업을 먼저 확인한다');
  await command('k delete pod ' + writer);
  await click('15초');
  await click('교체 후 검증');
  await has('교체 후 파일 검증 완료');
  await snap('volumes');
  console.log('PASS B4 CPU 배치와 OOM, PVC와 emptyDir 교체 비교');

  await p.goto(base + '/#/learn/course/operations');
  for (let i = 0; i < 6; i++) {
    await has('처음의 근거와 맞는 원인');
    await p.locator('.ac-choice').first().click();
    if (await button('복구와 보존 조건 검사').isDisabled()) await p.locator('.ac-choice').last().click();
    await click('복구와 보존 조건 검사');
    await has('아직 충족하지 못한 값');
    await p.getByText('연습 전용 수정 예시').click();
    for (const line of await p.locator('.route-answer pre').allTextContents()) await command(line);
    await click('15초');
    await click('15초');
    await click('15초');
    await click('복구와 보존 조건 검사');
    if (i < 5) await click('다음 운영 주제');
  }
  await has('여섯 주제 연습 성공');
  await snap('operations');
  console.log('PASS B5 여섯 운영 주제, 수정 전 거부와 복구 후 검증');

  await p.goto(base + '/#/learn/course/project');
  await click('배포 확인 후 장애 시작');
  await has('같은 내용의 두 파일');
  await command('kubectl apply -f catalog.yaml');
  await command('k scale deploy/catalog --replicas=2');
  for (const dir of ['data', 'scratch']) await command("k exec deploy/scribe -- sh -c 'echo expo > /" + dir + "/note'");
  await click('15초');
  await click('배포 확인 후 장애 시작');
  await has('신고 · scribe');
  await p.getByText('연습용 수정 예시', { exact: true }).click();
  const repair = await p.locator('.route-answer pre').allTextContents();
  await click('배포 이미지');
  await click('정책의 출발지');
  await click('두 원인과 접근 검증');
  await has('장애 직후 표에서 정상과 달라진');
  await click('배포 이미지');
  await click(repair[0].includes('selector') ? 'Service 선택 조건' : 'Service 대상 포트');
  assert.equal(await p.getByText(/장애 직후 표에서 정상과 달라진/).count(), 0);
  await command(repair[0]);
  await click('15초');
  await click('두 원인과 접근 검증');
  await has('미충족');
  await command(repair[1]);
  await click('15초');
  await click('두 원인과 접근 검증');
  await click('Delete 정책에서는 원본도 잃을 수 있다');
  const scribe = await p.locator('[data-writer]').getAttribute('data-writer');
  await command('k delete pod ' + scribe);
  await click('15초');
  await click('보존 확인과 발표 준비');
  await has('종합 실습 복구 완료');
  await snap('project');
  for (const area of await p.locator('.ac-box textarea').all()) await area.fill('관찰한 근거와 수정 그리고 남은 위험 '.repeat(10).slice(0, 160));
  const report = await p.pdf({ format: 'A4', path: process.env.E2E_OUT ? process.env.E2E_OUT + '/project.pdf' : undefined });
  assert.equal((report.toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length, 1);
  console.log('PASS B6 배포, 혼합 장애, 접근 통제, 기록 보존, 최대 길이 관찰지 A4 한 장');
  await p.goto(base + '/#/learn');
  await p.locator('.learn-hero').waitFor();
  for (const id of ['pods', 'routing', 'rollout', 'resources', 'operations', 'project']) {
    const card = p.locator('a[href="#/learn/course/' + id + '"]');
    assert((await card.innerText()).includes(id === 'routing' ? '독립 확인 통과' : '연습 성공'), id);
  }
  await p.goto(base + '/#/learn/course/project');
  await has('개인 최고 단계 · 연습 성공');
  assert.equal(await p.locator('.ac-paper, .ac-box textarea').count(), 0);
  await p.locator('.ac-top summary').click();
  p.once('dialog', dialog => dialog.accept());
  await click('이 단원 성취 초기화');
  await has('개인 최고 단계 · 아직 없음');
  assert.equal(await p.evaluate(() => localStorage.getItem('kac.academy.course.v1.project')), null);
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('kac.academy.course.v1.routing')!).credit), 'independent');
  console.log('PASS B 과정 6개 기록, 다른 탭 재출제, B6 재입장과 개별 초기화');
  assert.equal(await legacy(), old);
  assert.deepEqual(writes, [], '연습 중 관리 API 변경 요청');
  assert.deepEqual(errors, []);
}

/** One PC, many students: find every lesson, take the record along, then leave nothing for the next one. */
export async function shared(p: Page, base: string) {
  const card = p.locator('a[href="#/learn/course/pods"]'), reset = p.getByRole('button', { name: '모두 초기화' });
  for (const id of order) {
    await p.goto(base + '/#/map');
    await p.keyboard.press('Control+k');
    await p.getByRole('combobox', { name: '어디로 갈까요?' }).fill(study[id].label);
    await p.getByRole('option').filter({ hasText: '정규 수업' }).filter({ hasText: study[id].label }).first().click();
    await p.waitForFunction(hash => location.hash === hash, routeFor(id));
  }
  await p.goto(base + '/#/learn');
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^kac\.(learn|academy)\./.test(k)) localStorage.removeItem(k); });
  await p.reload();
  await card.waitFor();
  assert(await reset.isDisabled());
  await p.evaluate(() => {
    localStorage.setItem('kac.academy.course.v1.pods', JSON.stringify({ unit: 'pods', source: 'kube/bench', rule: 1, credit: 'practice' }));
    localStorage.setItem('kac.academy.solution.broken-svc', '1');
  });
  await p.reload();
  await card.getByText('연습 성공').waitFor(); // only a new lesson was done: the record can be taken along and cleared all the same
  const file = async (name: string) => {
    const [d] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name }).click()]);
    return readFileSync(await d.path(), 'utf8');
  };
  assert.deepEqual(JSON.parse(await file('기록 내보내기 (JSON)')).courses.map((c: any) => c.status), ['연습 성공', '', '', '', '', '', '']);
  const table = await file('표로 내보내기 (CSV)');
  assert(table.includes('"Pod와 소유 관계","정규 수업","연습 성공"') && order.every(id => table.includes(`"${study[id].label}","정규 수업"`)));
  let asked = '';
  p.once('dialog', d => { asked = d.message(); void d.dismiss(); });
  await reset.click();
  assert(/정규 수업 일곱 개/.test(asked) && /풀이를 열어 본 표시/.test(asked), asked);
  assert(await p.evaluate(() => localStorage.getItem('kac.academy.course.v1.pods')));
  p.once('dialog', d => void d.accept());
  await reset.click();
  await card.getByText('연습 성공').waitFor({ state: 'detached' });
  assert.deepEqual(await p.evaluate(() => Object.keys(localStorage).filter(k => /^kac\.(learn|academy)\./.test(k))), []);
  assert(await reset.isDisabled());
  console.log('PASS 바로가기 7개, 내보내기, 모두 초기화');
}
