// The practice bench: the cluster, what the terminal showed, the file that is open. Lessons, the repair shop and the CKA exercises all run on this one state.
import { createWorld, second, type Scene } from './boot.ts';
import { enter, prompt, save } from './desk.ts';
import type { Doc } from './sh.ts';
import { copy, type World } from './world.ts';

export type Line = { k: 'in' | 'out' | 'note'; text: string; at?: string };
export type Bench = { w: World; log: Line[]; edit: Doc | null; /** commands typed, newest last */ typed: string[]; missing: string[] };
export type BenchAct = { type: 'cmd'; line: string } | { type: 'save'; path: string; text: string } | { type: 'close' } | { type: 'open'; path: string } | { type: 'pass'; n: number };
const KEEP = 200, LONG = 12_000; // shortcut: the terminal remembers 200 entries of 12,000 characters, raise it if a lesson prints more

export const createBench = (p: { scene?: Scene } = {}, w?: World): Bench => ({ w: w ?? createWorld(p.scene), log: [], edit: null, typed: [], missing: [] });
/** What the practice cluster cannot digest changes nothing: a mistake there must not take the page away. */
export function benchAct(prev: Bench, a: BenchAct): Bench {
  try { return act(prev, a); } catch (e) { return { ...prev, log: [...prev.log, ...(a.type === 'cmd' ? [{ k: 'in' as const, text: a.line.slice(0, LONG), at: prompt(prev.w) }] : []), { k: 'note' as const, text: `[연습장] 처리하지 못했습니다. 아무것도 바꾸지 않았습니다. (${String((e as Error)?.message ?? e).slice(0, 200)})\n` }].slice(-KEEP), ...(a.type === 'cmd' ? { typed: [...prev.typed, a.line.slice(0, LONG)].slice(-KEEP) } : {}) }; }
}
function act(prev: Bench, a: BenchAct): Bench {
  const b: Bench = { ...prev, w: copy(prev.w) }, add = (...l: Line[]) => { b.log = [...b.log, ...l.filter((x) => x.text || x.k === 'in')].slice(-KEEP); };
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
export const benchTick = (prev: Bench): Bench => {
  const w = copy(prev.w); try { second(w); return { ...prev, w }; }
  catch (e) { const text = `[연습장] 시간이 멈췄습니다. 마지막에 만든 것을 지우거나 처음부터 다시 해 주세요. (${String((e as Error)?.message ?? e).slice(0, 200)})\n`; return prev.log.at(-1)?.text === text ? prev : { ...prev, log: [...prev.log, { k: 'note' as const, text }].slice(-KEEP) }; }
};

/** Where the practice cluster is simpler than a real one: shown next to the lessons and in the repair shop. */
export const BENCH_SIMPLIFICATIONS: { topic: string; sim: string; real: string }[] = [
  { topic: '시간', sim: '1초가 한 걸음이고, 컨트롤러가 걸음마다 차례로 한 번씩 일합니다', real: '컨트롤러는 watch로 받은 변화에 각자 반응하며 순서가 정해져 있지 않습니다' },
  { topic: 'CrashLoopBackOff 대기', sim: '5 → 10 → 20 → 40초', real: '10초부터 두 배씩, 기본 최대 5분' },
  { topic: 'CrashLoopBackOff가 보이는 때', sim: '기다리는 동안 STATUS가 늘 CrashLoopBackOff입니다', real: '처음 1~2분은 Error나 Completed로 보이는 때가 많습니다. RESTARTS가 늘고 있으면 같은 문제입니다. Error인 동안 방금 끝난 컨테이너의 로그는 --previous 없이 읽습니다' },
  { topic: '노드 장애', sim: '약 12초 뒤 NotReady, 그 뒤 30초에 축출', real: 'node-monitor-grace-period 뒤 NotReady, 기본 toleration 300초 뒤 축출' },
  { topic: '이미지 받기', sim: '연습장이 아는 이미지만 있고 2초면 받습니다', real: '레지스트리, 크기, 네트워크에 따라 다릅니다' },
  { topic: 'HPA 축소', sim: '부하가 줄고 약 20초 뒤', real: 'scaleDown 안정화 기간 기본 300초' },
  { topic: 'Helm 릴리스', sim: '연습장이 따로 기억합니다', real: '릴리스마다 Namespace의 Secret(sh.helm.release.v1.…)에 저장합니다' },
  { topic: '숫자와 단위', sim: '적은 글자 그대로 저장합니다', real: 'API Server가 고쳐 저장합니다. 2048Mi는 2Gi로, 0.1은 100m으로 보입니다' },
  { topic: 'Gateway의 포트', sim: 'listener에 적은 80번을 그대로 받습니다', real: '컨트롤러마다 다릅니다. Traefik을 Helm으로 깔면 listener의 포트가 Traefik의 entryPoint 포트(기본 8000)와 같아야 합니다' },
  { topic: 'LoadBalancer 주소', sim: 'type: LoadBalancer인 Service에 바로 외부 주소를 줍니다', real: '클라우드나 MetalLB 같은 것이 주소를 줍니다. 없으면 EXTERNAL-IP가 <pending>에 머뭅니다' },
  { topic: 'CoreDNS가 하나도 없을 때', sim: '모든 앱이 시간 초과를 말합니다', real: '프로그램에 따라 연결 거절(connection refused)이라고 말하기도 합니다' },
  { topic: 'ServiceAccount 토큰', sim: '토큰 모양의 글자입니다', real: '서명된 JWT이고 만료 시각과 audience가 있습니다' },
  { topic: '명령', sim: 'kubectl, helm, kustomize, 셸의 자주 쓰는 부분만 됩니다. 없는 것은 "지원하지 않습니다"라고 알립니다', real: '모든 하위 명령과 옵션을 쓸 수 있습니다' },
];
