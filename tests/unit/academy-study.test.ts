import { afterEach, expect, it, vi } from 'vitest';
import { LESSONS } from '../../packages/core/lessons.ts';
import { LESSON_TITLES } from '../../packages/core/lesson-links.ts';
import { order, previous, routeFor, saveCredit, study, studyKey, studyStatus, validReview } from '../../apps/web/src/lib/study.ts';
afterEach(() => vi.unstubAllGlobals());

it('every course has distinct routes, prerequisites and unique valid reviews', () => {
  expect(order).toEqual(['pods', 'academy', 'routing', 'rollout', 'resources', 'operations', 'project']);
  expect(new Set(order.map(routeFor)).size).toBe(order.length);
  for (const id of order) {
    expect(study[id].prior.trim()).toBeTruthy();
    expect(study[id].review.every(k => LESSON_TITLES[k])).toBe(true);
    expect(validReview(id, LESSONS)).toBe(true);
    expect(validReview(id, LESSONS, [])).toBe(false);
    expect(validReview(id, LESSONS, [...study[id].review, 'bad-link'])).toBe(false);
    expect(validReview(id, LESSONS, [...study[id].review, study[id].review[0]])).toBe(false);
  }
});

it('personal progress cannot promote a different course or replace an unrelated value', () => {
  const db = new Map<string, string>([['kac.learn.save.v4.cka.exam', 'untouched']]);
  vi.stubGlobal('localStorage', { getItem: key => db.get(key) ?? null, setItem: (k, v) => db.set(k, v) });
  saveCredit('routing', 'independent');
  expect(studyStatus('routing')).toBe('독립 확인 통과');
  db.set(studyKey('project'), db.get(studyKey('routing'))!);
  expect(studyStatus('project')).toBe('기록 확인 불가');
  expect(() => saveCredit('project', 'independent')).toThrow();
  saveCredit('project', 'practice');
  expect(previous('project')).toBe('practice');
  expect(db.get('kac.learn.save.v4.cka.exam')).toBe('untouched');
});
