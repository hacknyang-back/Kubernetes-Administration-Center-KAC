import { afterEach, expect, it, vi } from 'vitest';
import { LESSONS } from '../../packages/core/lessons.ts';
import { LESSON_TITLES } from '../../packages/core/lesson-links.ts';
import { readCourse, recordKey, remember } from '../../apps/web/src/lib/academy-record.ts';
import { revealSolution, solutionSeen } from '../../apps/web/src/lib/academy-record.ts';
import { courses, exportAll, markDone, readDone, resetAll } from '../../apps/web/src/lib/progress.ts';
import { order, previous, routeFor, saveCredit, study, studyKey, studyStatus, validReview } from '../../apps/web/src/lib/study.ts';
afterEach(() => vi.unstubAllGlobals());

it('a failed read before saving cannot demote a higher result from another tab', () => {
  const db = new Map<string, string>();
  let blocked = false;
  vi.stubGlobal('localStorage', {
    getItem(key: string) { if (blocked) throw Error('read failed'); return db.get(key) ?? null; },
    setItem: (key: string, value: string) => db.set(key, value),
  });
  remember('start', 'independent');
  saveCredit('routing', 'independent');
  const before = new Map(db);
  blocked = true;
  expect(remember('start', 'concept')).toMatchObject({ earned: 'concept', error: expect.stringContaining('저장 실패') });
  expect(() => saveCredit('routing', 'practice')).toThrow();
  blocked = false;
  expect(db.get(recordKey)).toBe(before.get(recordKey));
  expect(readCourse().earned).toBe('independent');
  expect(previous('routing')).toBe('independent');
});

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

it('the reset clears the old and the new lessons and the opened solutions, and leaves the settings', () => {
  const store: Record<string, string> = { 'kac.ns': 'shop', 'hn.design': 'arena' };
  const method = (name: string, value: unknown) => Object.defineProperty(store, name, { value }); // not listed by Object.keys, as in a browser
  method('getItem', (k: string) => store[k] ?? null);
  method('setItem', (k: string, v: string) => { store[k] = v; });
  method('removeItem', (k: string) => { delete store[k]; });
  vi.stubGlobal('localStorage', store);
  markDone('service');
  remember('start', 'repair');
  saveCredit('routing', 'independent');
  store['kac.academy.routing.attempt.v1'] = '-12345';
  expect(revealSolution('broken-svc')).toBe(true);
  expect(solutionSeen()).toBe(true);
  const saved = Object.fromEntries(exportAll().courses.map(c => [c.id, c.status]));
  expect(Object.keys(saved)).toEqual(order);
  expect(saved).toMatchObject({ academy: '연습 복구', routing: '독립 확인 통과', pods: '' });
  resetAll();
  expect(Object.keys(store).sort()).toEqual(['hn.design', 'kac.ns']);
  expect(readDone()).toEqual({});
  expect(solutionSeen()).toBe(false);
  expect(courses().every(c => !c.status)).toBe(true);
});
