// Separate from progress.ts: a full store must never evict an older lesson or an exam.
import { rule, source, unit, variant } from '../../../../packages/core/academy-unit.ts';

export const recordKey = 'kac.academy.service.v1';
const seenKey = 'kac.academy.solution.' + variant;
export type Earned = 'start' | 'concept' | 'repair' | 'independent';
const levels: Earned[] = ['start', 'concept', 'repair', 'independent'];
const entry = (earned: Earned) => ({ unit, variant, source, rule, earned });
let seenHere = false;

export function readCourse() {
  try {
    const raw = localStorage.getItem(recordKey);
    if (raw === null) return { earned: 'start' as Earned, error: '' };
    const value = JSON.parse(raw);
    if (levels.includes(value?.earned) && JSON.stringify(entry(value.earned)) === raw)
      return { earned: value.earned as Earned, error: '' };
  } catch { /* unavailable or damaged */ }
  return { earned: 'start' as Earned, error: '저장 기록을 읽지 못해 이전 성취를 확인할 수 없습니다.' };
}
export function remember(current: Earned, next: Earned) {
  const earned = [current, next, readCourse().earned].reduce((a, b) => levels.indexOf(a) > levels.indexOf(b) ? a : b);
  try {
    localStorage.setItem(recordKey, JSON.stringify(entry(earned)));
    return { earned, error: '' };
  } catch { return { earned, error: '저장 실패 · 이 화면에서만 진행합니다. 나가면 새 결과가 사라집니다.' }; }
}
export function resetCourse() {
  try { localStorage.removeItem(recordKey); return { earned: 'start' as Earned, error: '' }; }
  catch { return { ...readCourse(), error: '기록을 지우지 못했습니다.' }; }
}
export function solutionSeen() {
  try { return seenHere || localStorage.getItem(seenKey) !== null; }
  catch { return true; } // uncertain exposure: allow practice only
}
export function revealSolution(id: string) {
  if (id !== variant) return true;
  seenHere = true;
  try { localStorage.setItem(seenKey, '1'); return true; }
  catch { return false; }
}
