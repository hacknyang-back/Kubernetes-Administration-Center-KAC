// The practice bench: the cluster, what the terminal showed, the file that is open. Lessons, the repair shop and the CKA exercises all run on this one state.
import { createWorld, second, type Scene } from './boot.ts';
import { enter, prompt, save } from './desk.ts';
import type { Doc } from './sh.ts';
import type { World } from './world.ts';

export type Line = { k: 'in' | 'out' | 'note'; text: string; at?: string };
export type Bench = { w: World; log: Line[]; edit: Doc | null; /** commands typed, newest last */ typed: string[]; missing: string[] };
export type BenchAct = { type: 'cmd'; line: string } | { type: 'save'; path: string; text: string } | { type: 'close' } | { type: 'open'; path: string } | { type: 'pass'; n: number };
const KEEP = 200, LONG = 12_000; // shortcut: the terminal remembers 200 entries of 12,000 characters, raise it if a lesson prints more

export const createBench = (p: { scene?: Scene } = {}, w?: World): Bench => ({ w: w ?? createWorld(p.scene), log: [], edit: null, typed: [], missing: [] });
export function benchAct(prev: Bench, a: BenchAct): Bench {
  const b: Bench = { ...prev, w: structuredClone(prev.w) }, add = (...l: Line[]) => { b.log = [...b.log, ...l.filter((x) => x.text || x.k === 'in')].slice(-KEEP); };
  if (a.type === 'cmd') {
    const at = prompt(b.w), r = enter(b.w, a.line); b.typed = [...b.typed, a.line].slice(-KEEP); b.missing = [...b.missing, ...r.missing].slice(-KEEP);
    if (r.clear) b.log = []; else add({ k: 'in', text: a.line, at }, { k: 'out', text: r.out.length > LONG ? `${r.out.slice(0, LONG)}\n[연습장] 출력이 길어 여기까지만 보입니다.\n` : r.out });
    if (r.edit) b.edit = r.edit; second(b.w);
  } else if (a.type === 'save') { const r = save(b.w, a.path, a.text); add({ k: r.ok ? 'out' : 'note', text: r.text || `"${a.path}" 저장했습니다.\n` }); b.edit = r.ok ? null : { path: a.path, text: a.text }; second(b.w); }
  else if (a.type === 'open') b.edit = { path: a.path, text: b.w.files[a.path] ?? '' };
  else if (a.type === 'close') b.edit = null;
  else for (let i = 0; i < a.n; i++) second(b.w);
  return b;
}
export const benchTick = (prev: Bench): Bench => { const w = structuredClone(prev.w); second(w); return { ...prev, w }; };

/** Where the practice cluster is simpler than a real one: shown next to the lessons and in the repair shop. */
export const BENCH_SIMPLIFICATIONS: { topic: string; sim: string; real: string }[] = [
  { topic: '시간', sim: '1초가 한 걸음이고, 컨트롤러가 걸음마다 차례로 한 번씩 일합니다', real: '컨트롤러는 watch로 받은 변화에 각자 반응하며 순서가 정해져 있지 않습니다' },
  { topic: 'CrashLoopBackOff 대기', sim: '5 → 10 → 20 → 40초', real: '10초부터 두 배씩, 기본 최대 5분' },
  { topic: '노드 장애', sim: '약 12초 뒤 NotReady, 그 뒤 30초에 축출', real: 'node-monitor-grace-period 뒤 NotReady, 기본 toleration 300초 뒤 축출' },
  { topic: '이미지 받기', sim: '연습장이 아는 이미지만 있고 2초면 받습니다', real: '레지스트리, 크기, 네트워크에 따라 다릅니다' },
  { topic: 'HPA 축소', sim: '부하가 줄고 약 20초 뒤', real: 'scaleDown 안정화 기간 기본 300초' },
  { topic: 'Helm 릴리스', sim: '연습장이 따로 기억합니다', real: '릴리스마다 Namespace의 Secret(sh.helm.release.v1.…)에 저장합니다' },
  { topic: 'ServiceAccount 토큰', sim: '토큰 모양의 글자입니다', real: '서명된 JWT이고 만료 시각과 audience가 있습니다' },
  { topic: '명령', sim: 'kubectl, helm, kustomize, 셸의 자주 쓰는 부분만 됩니다. 없는 것은 "지원하지 않습니다"라고 알립니다', real: '모든 하위 명령과 옵션을 쓸 수 있습니다' },
];
