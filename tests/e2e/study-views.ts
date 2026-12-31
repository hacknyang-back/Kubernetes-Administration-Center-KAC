import assert from 'node:assert/strict';
import type { Page } from '@playwright/test';
import { order, routeFor, study } from '../../apps/web/src/lib/study.ts';

export async function layouts(p: Page, base: string) {
  const errors: string[] = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.emulateMedia({ reducedMotion: 'reduce' });
  for (const [design, theme, width, height, zoom] of [
    ['ember', 'light', 1366, 768, 1], ['classic', 'dark', 1920, 1080, 1.25],
    ['arena', 'light', 390, 844, 1], ['dense', 'dark', 1366, 768, 1.25],
  ] as const) {
    await p.setViewportSize({ width, height });
    await p.evaluate(({ design, theme }) => { localStorage.setItem('kac.design', design); localStorage.setItem('kac.theme', theme); }, { design, theme });
    await p.goto(base + '/#/learn');
    await p.reload();
    await p.locator('.learn-hero').waitFor();
    await p.evaluate(n => { document.documentElement.style.zoom = String(n); }, zoom);
    const look = await p.evaluate(() => {
      const { skin, design, theme } = document.documentElement.dataset;
      return { design: skin || design, theme, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches };
    });
    assert.equal(look.design, design);
    assert.equal(look.theme, theme);
    assert.equal(look.reduced, true);
    for (const id of order) assert.equal(await p.locator('a[href="' + routeFor(id) + '"]').count(), 1);
    const eager = await p.evaluate(() => performance.getEntriesByType('resource').filter(r =>
      /\/(Academy|Basics|ServiceLab|RolloutLab|Resources|Operations|Project|Study)-[^/]+\.js/.test(r.name)).length);
    assert.equal(eager, 0, '수업에 들어가기 전 추가 수업 코드가 로드됨');
    const checkWidth = async (id: string) => {
      const wide = await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('#hn-main, .academy, .ac-box, .ac-table, .ac-head, .study-predict, .ac-choice, .service-flow, .revision-grid, .ac-path button, .study-page .btn')]
        .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 3).map(el => el.tagName + '.' + el.className));
      assert.deepEqual(wide, [], design + '/' + id + ' 너비 초과 ' + wide.join(', '));
    };
    await checkWidth('hub');
    for (const id of order) {
      await p.goto(base + '/' + routeFor(id));
      await p.getByRole('heading', { name: study[id].question, exact: true }).first().waitFor();
      if (id === 'pods') await p.getByRole('button', { name: '관리되는 쪽만 새 Pod로' }).click();
      if (id === 'routing' || id === 'rollout') {
        const open = p.getByRole('button', { name: id === 'routing' ? '새 조건으로 독립 재평가' : '배포 이력 열기', exact: true });
        await open.focus();
        assert(await open.evaluate(el => el === document.activeElement));
        await p.keyboard.press('Enter');
        await p.getByLabel('명령 입력').waitFor();
      }
      if (id !== 'academy') {
        const links = await p.locator('.study-links a[target="_blank"]').evaluateAll(items => items.map(el => el.getAttribute('href')));
        assert.deepEqual(links, study[id].review.map(k => '#/learn/' + k));
      }
      await checkWidth(id);
      if (width === 390 && id === 'routing') {
        const controls = p.locator('.hn-main > .scope select');
        assert.equal(await controls.count(), 2);
        const clipped = await controls.evaluateAll(async items => {
          await document.fonts.ready;
          return items.flatMap(el => {
            const select = el as HTMLSelectElement;
            const sample = select.cloneNode(false) as HTMLSelectElement;
            sample.append(select.selectedOptions[0].cloneNode(true));
            sample.style.cssText = 'position:absolute;visibility:hidden;width:max-content;max-width:none';
            select.after(sample);
            const required = sample.offsetWidth;
            sample.remove();
            return select.offsetWidth < required ? [[select.getAttribute('aria-label'), select.offsetWidth, required]] : [];
          });
        });
        assert.deepEqual(clipped, [], '모바일에서 선택한 항목의 문구가 잘림 ' + JSON.stringify(clipped));
      }
      if (process.env.E2E_OUT && id === 'routing') await p.screenshot({ path: process.env.E2E_OUT + '/' + design + '-route.png' });
    }
    console.log('PASS 화면', design, look.theme, width, height, zoom, '수업 7개와 복습 링크, 초기 지연 로드, 키보드, 모션 감소');
  }
  assert.deepEqual(errors, []);
}
