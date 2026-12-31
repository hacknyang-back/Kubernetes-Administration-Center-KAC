// The CKA room: practice one problem at a time, or sit a timed paper. Problems and marking are in core/cka.ts; everything runs in the browser.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ClipboardCheck, Clock, Flag, RotateCcw } from 'lucide-react';
import { DOMAINS, EXAMS, PASS, PROBLEMS, SETTLE, judge, mark, paper, problemOf, startProblem, total, type Domain, type ExamKind, type Mark, type Problem } from '../../../../packages/core/cka.ts';
import { benchAct, benchTick, type Bench as BenchState, type BenchAct } from '../../../../packages/core/kube/bench.ts';
import { LESSON_TITLES } from '../../../../packages/core/lesson-links.ts';
import { clearState, keepBest, loadState, logEv, markDone, readBest, readSaved, savedIds, saveState, writeSaved } from '../lib/progress.ts';
import { revealSolution } from '../lib/academy-record.ts';
import { go } from '../App.tsx';
import { Bench } from '../components/Bench.tsx';
import { Card, Cmd, Health, Refs, Src } from '../components/ui.tsx';

const KEY = (id: string) => `cka.${id}`, EXAM_KEY = (id: string) => `cka.exam.${id}`;
type Exam = { kind: ExamKind; seed: number; ids: string[]; start: number; end: number; cur: string; flags: string[]; marks?: Record<string, Mark>; over?: number };
const LEARN: Record<Domain, string[]> = { storage: ['storage', 'snapshot'], trouble: ['logs', 'node-failure', 'dns'], work: ['rolling-update', 'hpa', 'configmap', 'taints-affinity'], cluster: ['rbac', 'kustomize', 'helm'], net: ['service', 'netpol', 'ingress', 'gateway'] };
const better = (a: string, b: string) => +a > +b, pct = (n: number) => Math.round(n * 100), clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const Say = ({ children }: { children: string }) => <>{children.split(/(`[^`]+`)/).map((x, i) => <Fragment key={i}>{x.startsWith('`') ? <code>{x.slice(1, -1)}</code> : x}</Fragment>)}</>;

export function CkaRoom({ path }: { path: string[] }) {
  if (path[0] === 'exam') return <ExamRoom />;
  const p = path[0] === 'p' ? problemOf(path[1]) : undefined; return p ? <Practice key={p.id} p={p} /> : <Home />;
}

function Home() {
  const best = readBest(), going = new Set(savedIds()), exam = readSaved<Exam | null>('cka.exam', null), live = exam && !exam.marks;
  const areas = (Object.keys(DOMAINS) as Domain[]).map((id) => { const l = PROBLEMS.filter((p) => p.domain === id), tried = l.filter((p) => best[KEY(p.id)] !== undefined); return { id, name: DOMAINS[id][0], weight: DOMAINS[id][1], n: l.length, tried: tried.length, mean: tried.length ? tried.reduce((s, p) => s + +best[KEY(p.id)], 0) / tried.length : null }; });
  const weak = areas.filter((a) => a.mean !== null && a.mean < 100).sort((a, b) => a.mean! - b.mean!)[0];
  const begin = (kind: ExamKind) => {
    if (live && !confirm('보고 있던 시험이 있습니다. 그만두고 새 시험을 시작할까요?')) return; const seed = 1 + Math.floor(Math.random() * 99999), ids = paper(kind, seed), start = Date.now(); for (const id of exam?.ids ?? []) clearState(EXAM_KEY(id)); open.clear();
    writeSaved('cka.exam', { kind, seed, ids, start, end: start + EXAMS[kind].minutes * 60_000, cur: ids[0], flags: [] } satisfies Exam); logEv('cka.exam', 'start', kind); go('#/cka/exam');
  };
  return <div className="page">
    <div className="page-head"><div className="title"><h1>CKA 연습장</h1><p>터미널에서 직접 풀고, 클러스터의 상태로 채점합니다. 모두 브라우저 안의 연습용 클러스터 <Src s="concept" />라 실제 클러스터에는 아무 영향이 없습니다.</p></div></div>
    <div className="cka-top">
      <Card title="처음이라면">
        <p>CKA(Certified Kubernetes Administrator)는 CNCF가 만든 쿠버네티스 관리자 자격시험입니다. 고르는 문제가 아니라, 터미널에서 클러스터를 직접 만지고 고치는 시험입니다.</p>
        <p className="small">명령이 아직 낯설면 <a href="#/learn">배움터</a>와 <a href="#/repair">고장 수리소</a>를 먼저 권합니다. 여기서는 한 문제씩 풀어 본 뒤에 모의시험을 보세요.</p>
        <a className={`btn ${live ? '' : 'primary'}`} href={`#/cka/p/${(PROBLEMS.find((p) => best[KEY(p.id)] === undefined) ?? PROBLEMS[0]).id}`}>한 문제 풀어 보기<ArrowRight /></a>
      </Card>
      <Card title="모의시험">
        {live && <p><a className="btn primary" href="#/cka/exam">보던 시험 이어서 보기</a> <span className="small muted">시간은 화면을 닫아도 흐릅니다.</span></p>}
        <div className="row">{(Object.keys(EXAMS) as ExamKind[]).map((k) => <button key={k} className="btn" onClick={() => begin(k)}><Clock />{EXAMS[k].title} · {EXAMS[k].minutes}분 · {Object.values(EXAMS[k].take).reduce((s, n) => s + n, 0)}문제</button>)}{exam?.marks && <a className="btn" href="#/cka/exam">지난 결과 보기</a>}</div>
        <p className="small muted">볼 때마다 문제가 섞입니다. 합격선은 실제 시험과 같은 {PASS}점입니다. 문제는 모두 KAC가 새로 쓴 것이며 실제 시험 문제가 아닙니다. 여기의 점수가 실제 시험의 합격을 뜻하지는 않습니다.</p>
      </Card>
      <Card title="영역별 실력">
        {areas.map((a) => <Area key={a.id} name={a.name} weight={a.weight} value={a.mean} note={`${a.tried}/${a.n}문제`} />)}
        <p className="small">{weak ? <>가장 약한 영역은 <b>{weak.name}</b>입니다. <Study d={weak.id} /></> : areas.some((a) => a.mean !== null) ? '푼 문제는 모두 만점입니다.' : '문제를 풀면 어디가 약한지 여기에 보입니다.'}</p>
      </Card>
    </div>
    {areas.map((a) => <section key={a.id} className="track"><h2 className="track-h">{a.name} <span className="small muted">{a.weight}%</span></h2><div className="lesson-grid">{PROBLEMS.filter((p) => p.domain === a.id).map((p) => { const b = best[KEY(p.id)]; return <a key={p.id} className="lesson-card" href={`#/cka/p/${p.id}`}>
      <div className="row"><span className="small muted"><Clock size={12} /> {p.minutes}분</span>{b !== undefined ? <Health h={+b === 100 ? 'ok' : +b ? 'warn' : 'err'}>최고 {b}점</Health> : going.has(KEY(p.id)) && <Health h="info">진행 중</Health>}</div><h3>{p.title}</h3></a>; })}</div></section>)}
    <Card title="실제 시험과 다른 점"><ul className="plain small"><li>실제 시험은 2시간 동안 15~20문제를 풀고 {PASS}점 이상이면 합격합니다(2026년 12월에 확인).</li><li>실제 시험은 문제마다 정해진 서버에 ssh로 들어가서 풉니다. 여기서는 문제마다 클러스터가 하나씩 있고 바로 kubectl을 씁니다.</li><li>부분 점수를 어떻게 주는지는 공개되어 있지 않습니다. 여기서는 맞힌 확인 항목의 비율로 줍니다.</li><li>영역의 비율은 CNCF의 공개 커리큘럼을 따랐습니다. 영역 점수를 그 비율로 더합니다.</li><li>연습장이 모르는 명령은 틀렸다고 하지 않고 지원하지 않는다고 알립니다.</li></ul><Refs ids={['cncf-cka', 'cncf-curriculum', 'lf-cka-faq']} /></Card>
  </div>;
}
const Area = ({ name, weight, value, note }: { name: string; weight: number; value: number | null; note: string }) => <div className="area"><span className="area-n">{name} <span className="small muted">{weight}%</span></span><span className="area-bar" role="img" aria-label={`${name} ${value === null ? '아직 풀지 않음' : `${Math.round(value)}점`}`}><i className={value !== null && value < PASS ? 'low' : ''} style={{ width: `${value ?? 0}%` }} /></span><span className="small area-v">{value === null ? '아직' : `${Math.round(value)}점`} · {note}</span></div>;
const Study = ({ d }: { d: Domain }) => <span className="study">{LEARN[d].map((id) => <a key={id} href={`#/learn/${id}`}>{LESSON_TITLES[id]}</a>)}{d === 'trouble' && <a href="#/repair">고장 수리소</a>}</span>;

// ── one problem on its bench
/** The benches of this page's life. The browser's storage may be full; a running exam must not lose an answer to that. */
const open = new Map<string, BenchState>();
function useProblem(key: string, id: string) {
  const [st, setSt] = useState<BenchState>(() => open.get(key) ?? (loadState(key)?.st as BenchState | undefined) ?? startProblem(id)), [playing, setPlaying] = useState(true), [sel, setSel] = useState<string | null>(null), now = useRef(st); now.current = st; open.set(key, st);
  useEffect(() => { if (!playing) return; const h = setInterval(() => setSt(benchTick), 1000); return () => clearInterval(h); }, [playing]);
  useEffect(() => { const keep = () => { if (now.current.typed.length || now.current.edit) saveState(key, { st: now.current, stepIdx: 0, selected: null }); }; keep(); addEventListener('pagehide', keep); return () => { removeEventListener('pagehide', keep); keep(); }; }, [st.log, st.edit]);
  const act = (a: BenchAct) => setSt((s) => benchAct(s, a));
  return { st, again: () => { clearState(key); setSel(null); setSt(startProblem(id)); }, bench: <Bench st={st} onAct={act} playing={playing} onPlay={setPlaying} onTick={() => setSt(benchTick)} selected={sel} onSelect={setSel} chips={[`kubectl get all -n ${problemOf(id)!.ns}`, 'kubectl get events -A --sort-by=.lastTimestamp', 'kubectl get nodes']} tell={false} /> };
}
export const Task = ({ p }: { p: Problem }) => <><p className="small muted">{DOMAINS[p.domain][0]} · 기준 {p.minutes}분{p.ns !== 'default' && <> · Namespace <code>{p.ns}</code></>}</p><ol className="cka-task">{p.task.map((t) => <li key={t}><Say>{t}</Say></li>)}</ol></>;
function Result({ p, m, missing }: { p: Problem; m: Mark; missing: string[] }) {
  return <div className="cka-result"><p><Health h={m.share === 1 ? 'ok' : m.share ? 'warn' : 'err'}>{pct(m.share)}점</Health></p>
    <ul className="cka-rows">{m.rows.filter((r) => !r.keep || !r.ok).map((r) => <li key={r.text}><Health h={r.ok ? 'ok' : 'err'}>{r.ok ? '맞음' : r.keep ? '감점' : '아직'}</Health> <span>{r.text}{!r.ok && r.seen && <span className="small muted cka-seen">지금: {r.seen}</span>}</span></li>)}</ul>
    {missing.length > 0 && <p className="small note">연습장이 지원하지 않은 것: {[...new Set(missing)].slice(0, 6).join(', ')}. 틀린 명령이라는 뜻은 아닙니다. 다른 방법으로 해 보세요.</p>}</div>;
}
export const Solution = ({ p }: { p: Problem }) => <div className="look-back"><h4>왜</h4><p>{p.why}</p><h4>풀이</h4>{p.solve.map((x) => <Cmd key={x} cmd={x.replace('#JOIN', '<앞에서 나온 kubeadm join 명령>')} />)}{p.other && <><h4>다른 풀이</h4>{p.other.map((x) => <Cmd key={x} cmd={x} />)}</>}<Refs ids={p.refs} /></div>;

function Practice({ p }: { p: Problem }) {
  const [failed, setFailed] = useState(false);
  const key = KEY(p.id), { st, again, bench } = useProblem(key, p.id), [m, setM] = useState<Mark | null>(null), [show, setShow] = useState(false), next = PROBLEMS[PROBLEMS.indexOf(p) + 1];
  useEffect(() => { document.title = `${p.title} · CKA 연습장 · KAC`; }, []);
  const check = () => { const r = judge(p, st); setM(r); keepBest(key, String(pct(r.share)), better); logEv(key, r.share === 1 ? 'complete' : 'step', `${pct(r.share)}`); if (r.share === 1) markDone(key); };
  return <div className="page wide">
    <div className="page-head"><div className="title"><a href="#/cka" className="small"><ArrowLeft size={13} /> CKA 연습장</a><h1>{p.title}</h1></div><div className="actions"><button className="btn" onClick={() => { if (confirm('이 문제를 처음부터 다시 풀까요?')) { again(); setM(null); setShow(false); } }}><RotateCcw />처음부터</button>{next && <a className="btn" href={`#/cka/p/${next.id}`}>다음 문제<ArrowRight /></a>}</div></div>
    <div className="lesson-layout"><aside className="lesson-panel" aria-label="문제"><Task p={p} />
      <div className="row"><button className="btn primary" onClick={check}><ClipboardCheck />채점하기</button><button className="btn" aria-expanded={show} onClick={() => { if (!show) setFailed(!revealSolution(p.id)); setShow(!show); }}>{show ? '풀이 접기' : '풀이 보기'}</button></div><p className="small muted">{SETTLE}초 뒤의 클러스터를 미리 보고 채점합니다. 몇 번이든 다시 채점할 수 있습니다.</p>
      <div role="status">{m && <Result p={p} m={m} missing={st.missing} />}</div>{failed && <p role="alert">풀이 열람 기록을 저장하지 못했습니다. 정규 수업에서는 복습으로 진행하세요.</p>}{show && <Solution p={p} />}</aside>{bench}</div>
  </div>;
}

// ── the timed paper
function ExamRoom() {
  const [ex, setEx] = useState<Exam | null>(() => readSaved<Exam | null>('cka.exam', null)), [left, setLeft] = useState(() => (ex ? Math.max(0, (ex.end - Date.now()) / 1000) : 0)), [marking, setMarking] = useState<number | null>(null), busy = useRef(false);
  const put = (n: Exam) => { setEx(n); writeSaved('cka.exam', n); };
  const finish = async () => {
    if (!ex || ex.marks || busy.current) return; busy.current = true; const marks: Record<string, Mark> = {}, over = Date.now();
    for (const [i, id] of ex.ids.entries()) { setMarking(i); await new Promise((r) => setTimeout(r)); const p = problemOf(id)!, b = open.get(EXAM_KEY(id)) ?? (loadState(EXAM_KEY(id))?.st as BenchState | undefined); marks[id] = b ? judge(p, b) : mark(p, startProblem(id).w); keepBest(KEY(id), String(pct(marks[id].share)), better); }
    const { score } = total(ex.ids.map((id) => ({ id, share: marks[id].share }))); keepBest('cka.exam', String(score), better); logEv('cka.exam', 'complete', `${ex.kind} ${score}`); for (const id of ex.ids) clearState(EXAM_KEY(id)); open.clear(); setMarking(null); put({ ...ex, marks, over });
  };
  const done = useRef(finish); done.current = finish;
  useEffect(() => { document.title = '모의시험 · CKA 연습장 · KAC'; if (!ex || ex.marks) return; const f = () => { const s = Math.max(0, (ex.end - Date.now()) / 1000); setLeft(s); if (!s) void done.current(); }; f(); const h = setInterval(f, 1000); return () => clearInterval(h); }, [ex?.end, !!ex?.marks]);
  if (!ex) return <div className="page"><h1>모의시험</h1><p>시작한 시험이 없습니다.</p><a className="btn primary" href="#/cka">CKA 연습장으로</a></div>;
  if (ex.marks) return <Report ex={ex} />;
  if (marking !== null) return <div className="page"><h1>채점하는 중…</h1><p role="status">{marking + 1}/{ex.ids.length}번 문제를 확인하고 있습니다.</p></div>;
  const i = ex.ids.indexOf(ex.cur), p = problemOf(ex.cur)!;
  return <div className="page wide exam">
    <div className="exam-bar"><b className={`exam-clock ${left < 300 ? 'late' : ''}`} role="timer" aria-label="남은 시간"><Clock size={16} /> {clock(left)}</b>
      <nav className="exam-nums" aria-label="문제 고르기">{ex.ids.map((id, k) => { const f = ex.flags.includes(id), t = open.get(EXAM_KEY(id))?.typed.length || savedIds().includes(EXAM_KEY(id)); return <button key={id} className={`${id === ex.cur ? 'cur' : ''} ${t ? 'tried' : ''}`} aria-current={id === ex.cur ? 'true' : undefined} aria-label={`${k + 1}번${t ? ', 풀던 문제' : ''}${f ? ', 다시 볼 문제' : ''}`} onClick={() => put({ ...ex, cur: id })}>{k + 1}{f && <Flag size={10} />}</button>; })}</nav>
      <button className="btn primary" onClick={() => { if (confirm('시험을 끝내고 채점할까요? 끝내면 답을 고칠 수 없습니다.')) void finish(); }}><ClipboardCheck />시험 끝내기</button></div>
    <Question key={ex.cur} p={p} n={i + 1} flagged={ex.flags.includes(p.id)} onFlag={() => put({ ...ex, flags: ex.flags.includes(p.id) ? ex.flags.filter((x) => x !== p.id) : [...ex.flags, p.id] })} next={ex.ids[i + 1] ? () => put({ ...ex, cur: ex.ids[i + 1] }) : undefined} />
  </div>;
}
function Question({ p, n, flagged, onFlag, next }: { p: Problem; n: number; flagged: boolean; onFlag: () => void; next?: () => void }) {
  const { bench, again } = useProblem(EXAM_KEY(p.id), p.id);
  return <div className="lesson-layout"><aside className="lesson-panel" aria-label="문제"><h2>{n}. {p.title}</h2><Task p={p} />
    <div className="row"><button className="btn" aria-pressed={flagged} onClick={onFlag}><Flag />{flagged ? '표시 지우기' : '다시 볼 문제'}</button><button className="btn" onClick={() => { if (confirm('이 문제의 클러스터를 처음으로 되돌릴까요?')) again(); }}><RotateCcw />처음부터</button>{next && <button className="btn primary" onClick={next}>다음<ArrowRight /></button>}</div></aside>{bench}</div>;
}
function Report({ ex }: { ex: Exam }) {
  const [failed, setFailed] = useState(false);
  const t = useMemo(() => total(ex.ids.map((id) => ({ id, share: ex.marks![id].share }))), [ex]), ok = t.score >= PASS, weak = [...t.domains].sort((a, b) => a.share - b.share || b.weight - a.weight)[0], used = Math.min(ex.end, ex.over ?? ex.end) - ex.start;
  return <div className="page">
    <div className="page-head"><div className="title"><a href="#/cka" className="small"><ArrowLeft size={13} /> CKA 연습장</a><h1>{EXAMS[ex.kind].title} 결과</h1></div></div>
    <section className={`heal-card ${ok ? '' : 'short'}`} aria-label="점수"><span className={`big-mark ${ok ? 'm-S' : ''}`}>{t.score}</span><div><h2>{ok ? '합격선을 넘었습니다' : `합격선까지 ${PASS - t.score}점 남았습니다`}</h2><p>합격선 {PASS}점 · 쓴 시간 {clock(used / 1000)} · {ex.ids.length}문제</p>{weak && weak.share < 1 && <p>먼저 볼 영역: <b>{weak.name}</b> <Study d={weak.id} /></p>}</div></section>
    <Card title="영역별 점수">{t.domains.map((d) => <Area key={d.id} name={d.name} weight={d.weight} value={d.share * 100} note={`${d.n}문제`} />)}</Card>
    {failed && <p role="alert">풀이 열람 기록을 저장하지 못했습니다. 정규 수업에서는 복습으로 진행하세요.</p>}
    {ex.ids.map((id, k) => { const p = problemOf(id)!, m = ex.marks![id]; return <details key={id} className="exam-item" onToggle={e => { if (e.currentTarget.open && !revealSolution(id)) setFailed(true); }}><summary><b>{k + 1}. {p.title}</b> <Health h={m.share === 1 ? 'ok' : m.share ? 'warn' : 'err'}>{pct(m.share)}점</Health> <span className="small muted">{DOMAINS[p.domain][0]}</span></summary><Task p={p} /><Result p={p} m={m} missing={[]} /><Solution p={p} /><a className="btn sm" href={`#/cka/p/${id}`}>이 문제만 다시 풀기</a></details>; })}
  </div>;
}
