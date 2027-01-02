// Separate from progress.ts: a full store must never evict an older lesson or an exam.
import { rule, source, unit, variant } from '../../../../packages/core/academy-unit.ts';

export const recordKey = 'kac.academy.service.v1';
const seenKey = 'kac.academy.solution.' + variant;
export type Earned = 'start' | 'concept' | 'repair' | 'independent';
const levels: Earned[] = ['start', 'concept', 'repair', 'independent'];
const entry = (earned: Earned) => ({ unit, variant, source, rule, earned });
let seenHere = false;

function parseCourse(raw: string | null) {
  try {
    if (raw === null) return { earned: 'start' as Earned, error: '' };
    const value = JSON.parse(raw);
    if (levels.includes(value?.earned) && JSON.stringify(entry(value.earned)) === raw)
      return { earned: value.earned as Earned, error: '' };
  } catch { /* damaged */ }
  return { earned: 'start' as Earned, error: '저장 기록을 읽지 못해 이전 성취를 확인할 수 없습니다.' };
}
export function readCourse() {
  try { return parseCourse(localStorage.getItem(recordKey)); }
  catch { return { earned: 'start' as Earned, error: '저장소에 접근할 수 없어 이전 성취를 확인할 수 없습니다.' }; }
}
export function remember(current: Earned, next: Earned) {
  const higher = (a: Earned, b: Earned) => levels.indexOf(a) > levels.indexOf(b) ? a : b;
  let earned = higher(current, next);
  try {
    earned = higher(earned, parseCourse(localStorage.getItem(recordKey)).earned);
    localStorage.setItem(recordKey, JSON.stringify(entry(earned)));
    return { earned, error: '' };
  } catch { return { earned, error: '저장 실패 · 이 화면에서만 진행합니다. 나가면 새 결과가 사라집니다.' }; }
}
export function resetCourse() {
  try { localStorage.removeItem(recordKey); return { earned: 'start' as Earned, error: '' }; }
  catch { return { ...readCourse(), error: '기록을 지우지 못했습니다.' }; }
}
/** Everything the regular course keeps in this browser: results, the case number and which solutions were opened. */
export const courseKeys = () => { try { return Object.keys(localStorage).filter(k => k.startsWith('kac.academy.')); } catch { return []; } };
export function forgetCourses() {
  for (const k of courseKeys()) localStorage.removeItem(k);
  seenHere = false;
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
