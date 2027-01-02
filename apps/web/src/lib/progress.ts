// 학습 진행 저장 (이 브라우저의 localStorage). 서버나 클러스터로 보내지 않는다.
// shortcut: per-browser only — move to the KAC server (data/) if several students share one KAC.
import { forgetCourses } from './academy-record.ts';
import { order, study, studyStatus } from './study.ts';

const DONE = 'kac.learn.done';           // { [lessonId]: true } — 2차부터 쓰던 형식 유지
const LOG = 'kac.learn.log';             // 학습 기록
const SAVE = (id: string) => `kac.learn.save.v4.${id}`; // 레슨 상태 스냅샷 (엔진 상태 + 단계)

export type LogEv = { id: string; ev: 'start' | 'resume' | 'step' | 'complete' | 'reset' | 'quiz'; at: string; detail?: string };
export type Saved = { st: any; stepIdx: number; selected: string | null; savedAt: string };

const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
/** An older version or a write that was cut short may have left anything there. What has the wrong shape counts as nothing. */
const record = <T extends object>(k: string): T => { const v = read<any>(k, null); return v && typeof v === 'object' && !Array.isArray(v) ? v : ({} as T); };
const write = (k: string, v: any) => {
  const text = JSON.stringify(v); if (text.length > 2e6) return; // it could push out all the others and still not fit
  for (;;) try { localStorage.setItem(k, text); return; } catch { // full: the exercise that was left alone longest makes room. In private mode there is none, and progress just isn't kept
    const old = Object.keys(localStorage).filter((x) => x.startsWith(SAVE('')) && x !== k).map((x) => [read<Saved | null>(x, null)?.savedAt ?? '', x]).sort()[0];
    if (!old) return; localStorage.removeItem(old[1]);
  }
};

export const readDone = () => record<Record<string, boolean>>(DONE);
export const markDone = (id: string) => write(DONE, { ...readDone(), [id]: true });
export const readLog = () => { const l = read<any>(LOG, []); return (Array.isArray(l) ? l : []).filter((e) => typeof e?.id === 'string' && typeof e.ev === 'string' && typeof e.at === 'string') as LogEv[]; };
export function logEv(id: string, ev: LogEv['ev'], detail?: string) {
  const l = readLog(); l.push({ id, ev, at: new Date().toISOString(), detail });
  write(LOG, l.slice(-500));
}
export const loadState = (id: string) => { const s = record<Saved>(SAVE(id)); return s.st && typeof s.st === 'object' ? s : null; };
export const saveState = (id: string, s: Omit<Saved, 'savedAt'>) => write(SAVE(id), { ...s, savedAt: new Date().toISOString() });
export const clearState = (id: string) => { try { localStorage.removeItem(SAVE(id)); } catch {} };

/** Per-lesson summary for the hub: done, last activity, best quiz score. */
export function summary(id: string) {
  const evs = readLog().filter((e) => e.id === id);
  const quiz = evs.filter((e) => e.ev === 'quiz').map((e) => e.detail ?? '');
  return { done: !!readDone()[id], last: evs.at(-1)?.at ?? null, completedAt: evs.filter((e) => e.ev === 'complete').at(-1)?.at ?? null, quiz: quiz.at(-1) ?? null, saved: loadState(id) };
}
/** Best result of an exercise: a grade in the repair shop, points in the CKA room. */
const BEST = 'kac.learn.best';
export const readBest = () => Object.fromEntries(Object.entries(record<Record<string, string>>(BEST)).filter(([, v]) => typeof v === 'string'));
export const keepBest = (id: string, mark: string, better: (now: string, was: string) => boolean) => { const all = readBest(); if (!all[id] || better(mark, all[id])) write(BEST, { ...all, [id]: mark }); };
/** One small record of its own, e.g. the exam that is being sat. */
export const readSaved = <T,>(name: string, d: T): T => read<T>(`kac.learn.${name}`, d);
export const writeSaved = (name: string, v: unknown) => write(`kac.learn.${name}`, v);
/** Which exercises have a saved state. Reading the states themselves would parse megabytes. */
export const savedIds = () => { try { return Object.keys(localStorage).filter((k) => k.startsWith(SAVE(''))).map((k) => k.slice(SAVE('').length)); } catch { return []; } };
/** The regular course keeps only the best level of each lesson: no times and no quiz. */
export const courses = () => order.map((id) => ({ id, title: study[id].label, status: studyStatus(id) }));
export function exportAll() {
  return { app: 'HackNyang KAC Cube 배움터', exportedAt: new Date().toISOString(), done: readDone(), best: readBest(), courses: courses(), log: readLog(), inProgress: savedIds() };
}
export function resetAll() {
  for (const k of Object.keys(localStorage)) if (k.startsWith('kac.learn.')) localStorage.removeItem(k);
  forgetCourses(); // the next student on this PC starts with a clean course as well
}
