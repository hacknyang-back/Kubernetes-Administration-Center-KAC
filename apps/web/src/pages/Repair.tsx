// The repair shop: a broken shop, a student, a map that comes back to life. Rules and cases are in core/repair.ts; everything runs in the browser.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Clock, Dices, HeartPulse, Lightbulb, RotateCcw, Shuffle, Stethoscope } from 'lucide-react';
import { CASES, HOLD, caseOf, grade, look, namesOf, roundOf, startRepair, type Case, type Repair } from '../../../../packages/core/repair.ts';
import { benchAct, benchTick, type BenchAct } from '../../../../packages/core/kube/bench.ts';
import { LESSON_TITLES } from '../../../../packages/core/lesson-links.ts';
import { clearState, keepBest, loadState, logEv, markDone, readBest, savedIds, saveState } from '../lib/progress.ts';
import { Bench, ToTerminal } from '../components/Bench.tsx';
import { CubeSay } from '../components/Cube.tsx';
import { Cmd, Health, Src } from '../components/ui.tsx';

const LEVEL = { 1: '쉬움', 2: '보통', 3: '어려움' } as const, KEY = (id: string) => `repair.${id}`, MARKS = 'SABC';
const newSeed = (not = 0) => { for (;;) { const s = 1 + Math.floor(Math.random() * 9999); if (s % 4 !== not % 4) return s; } }; // another place each time: the names come from the seed

export function RepairShop({ path }: { path: string[] }) { const c = caseOf(path[0]); return c ? <Player key={c.id} c={c} /> : <Board />; }

function Board() {
  const best = readBest(), going = new Set(savedIds()), healed = CASES.filter((c) => best[KEY(c.id)]).length;
  return <div className="page">
    <div className="page-head"><div className="title"><h1>고장 수리소</h1><p>망가진 클러스터를 진찰하고 고칩니다. 모두 브라우저 안의 연습용 클러스터 <Src s="concept" />라 실제 클러스터에는 아무 영향이 없습니다. 같은 사건도 할 때마다 이름과 원인이 조금씩 바뀝니다.</p></div>
      <div className="actions"><span className="badge outline">고친 사건 {healed}/{CASES.length}</span><a className="btn primary" href={`#/repair/${(CASES.find((c) => !best[KEY(c.id)]) ?? CASES[0]).id}`}><Stethoscope />다음 환자 보기</a></div></div>
    {([1, 2, 3] as const).map((lv) => <section key={lv} className="track"><h2 className="track-h">{LEVEL[lv]}</h2><div className="lesson-grid">{CASES.filter((c) => c.level === lv).map((c) => { const b = best[KEY(c.id)]; return <a key={c.id} className="lesson-card case-card" href={`#/repair/${c.id}`}>
      <div className="row"><span className="badge outline">사건 {String(CASES.indexOf(c) + 1).padStart(2, '0')}</span><span className="small muted"><Clock size={12} /> 기준 {c.minutes}분</span>{b ? <span className={`mark m-${b}`} aria-label={`최고 등급 ${b}`}>{b}</span> : going.has(KEY(c.id)) && <Health h="info">진행 중</Health>}</div>
      <h3>{c.title}</h3><p className="small mono">{c.sign}</p></a>; })}</div></section>)}
  </div>;
}

function Player({ c }: { c: Case }) {
  const key = KEY(c.id), [kept] = useState(() => loadState(key)?.st as Repair | undefined), [st, setSt] = useState<Repair>(() => kept ?? startRepair(c.id, newSeed())), [playing, setPlaying] = useState(true), [sel, setSel] = useState<string | null>(null), [wave, setWave] = useState(0);
  const r = useMemo(() => roundOf(st.id, st.seed), [st.id, st.seed]), n = namesOf(st.seed), done = st.healed !== null, options = useMemo(() => [r.cause, ...r.others].map((o, i) => ({ o, k: (st.seed * (i + 3) * 7919) % 101 })).sort((a, b) => a.k - b.k).map((x) => x.o), [r]);
  const now = useRef(st); now.current = st; const guessed = st.guesses.includes(r.cause);
  useEffect(() => { document.title = `${c.title} · 고장 수리소 · KAC`; logEv(key, kept ? 'resume' : 'start'); }, []);
  useEffect(() => { if (!playing) return; const h = setInterval(() => setSt((s) => look({ ...s, ...benchTick(s) }, s.w)), 1000); return () => clearInterval(h); }, [playing]);
  useEffect(() => { const keep = () => saveState(key, { st: now.current, stepIdx: 0, selected: null }); keep(); addEventListener('pagehide', keep); return () => { removeEventListener('pagehide', keep); keep(); }; }, [st.log, st.edit, st.hints, st.guesses, st.healed]);
  // healed now, not when a healed case is opened again
  const was = useRef(done), result = useRef<HTMLElement>(null); useEffect(() => { if (done && !was.current) { const g = grade(st); setWave((x) => x + 1); markDone(key); keepBest(key, g.mark, (a, b) => MARKS.indexOf(a) < MARKS.indexOf(b)); logEv(key, 'complete', g.mark);
    result.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } was.current = done; }, [done]); // the grade and the map coming alive are above the terminal
  const act = (a: BenchAct) => setSt((s) => look({ ...s, ...benchAct(s, a) }, s.w));
  const again = (seed: number) => { clearState(key); setSel(null); setPlaying(true); setSt(startRepair(c.id, seed)); };
  const next = CASES[CASES.indexOf(c) + 1], g = done ? grade(st) : null, typed = st.typed.length > 0;
  const stage = done ? 5 : st.calm > 0 ? 4 : guessed ? 3 : typed || sel ? 1 : 0;
  return <div className="page wide">
    <div className="page-head"><div className="title"><a href="#/repair" className="small"><ArrowLeft size={13} /> 고장 수리소</a><h1>{c.title}</h1><p>{n.place} · Namespace <code>{n.ns}</code> · 연습용 클러스터 <Src s="concept" /></p></div>
      <div className="actions"><button className="btn" onClick={() => { if (done || confirm('이 사건을 같은 판으로 처음부터 다시 할까요?')) again(st.seed); }}><RotateCcw />처음부터</button><button className="btn" onClick={() => { if (done || confirm('다른 이름과 원인의 판으로 바꿀까요? 지금 판은 지워집니다.')) again(newSeed(st.seed)); }}><Shuffle />다른 판</button></div></div>
    <ol className="stages" aria-label="진행">{['증상', '조사', '가설', '수리', '확인', '되돌아보기'].map((s, i) => <li key={s} className={i < stage || done ? 'done' : i === stage ? 'cur' : ''} aria-current={i === stage ? 'step' : undefined}>{s}</li>)}</ol>
    {g && <section ref={result} className={`heal-card m-${g.mark}`} aria-label="결과" role="status"><span className="big-mark" aria-label={`등급 ${g.mark}`}>{g.mark}</span><div><h2><HeartPulse /> {n.place}, 다시 살아났습니다!</h2><ul>{g.lines.map((l) => <li key={l.text}><Health h={l.ok ? 'ok' : 'idle'}>{l.ok ? '좋음' : '아쉬움'}</Health> {l.text}</li>)}</ul></div>
      <div className="actions"><button className="btn" onClick={() => again(newSeed(st.seed))}><Dices />다른 판으로 한 번 더</button>{next && <a className="btn primary" href={`#/repair/${next.id}`}>다음 사건: {next.title}</a>}</div></section>}
    <div className="lesson-layout">
      <aside className="lesson-panel" aria-label="사건 기록">
        {done ? <div className="look-back"><h3>되돌아보기</h3><p><b>원인</b> {r.cause}</p><p>{r.why}</p>
          <h4>실무에서는 어떤 명령으로 찾나</h4>{r.find.map((x) => <Cmd key={x} cmd={x} />)}<h4>고치는 방법 하나</h4>{r.fix.map((x) => <Cmd key={x} cmd={x} />)}<h4>다시 안 생기게 하려면</h4><ul>{r.prevent.map((x) => <li key={x}>{x}</li>)}</ul>
          {c.lesson && <a className="btn sm" href={`#/learn/${c.lesson}`}>배움터에서 익히기: {LESSON_TITLES[c.lesson]}</a>}</div> : <>
          <CubeSay mood={st.calm ? 'happy' : 'alert'} text={r.story} />
          <div className="task goal"><b>할 일</b> {r.goal}</div>{st.calm > 0 && <p className="small" role="status">좋아졌습니다! {HOLD}초 동안 그대로인지 보고 있어요…</p>}
          <fieldset className="guess"><legend><b>가설</b> <span className="small muted">{typed || sel || st.guesses.length ? '원인이 무엇일까요? 고른 뒤 고쳐 보세요.' : '먼저 명령을 하나 치거나 지도를 눌러 살펴보세요.'}</span></legend>{options.map((o) => { const no = st.guesses.includes(o) && o !== r.cause, yes = guessed && o === r.cause; return <button key={o} className={`quiz-o ${yes ? 'right' : no ? 'wrong' : ''}`} disabled={guessed || no || !(typed || sel || st.guesses.length)} aria-pressed={yes || no} onClick={() => setSt((s) => ({ ...s, guesses: [...s.guesses, o] }))}>{o}</button>; })}
            {st.guesses.length > 0 && <p className="small" role="status">{guessed ? '맞습니다. 이제 고쳐 보세요.' : <>증거와 맞지 않습니다. 이 명령의 결과를 다시 보세요: <code>{r.find[0]}</code></>}</p>}</fieldset>
          <ToTerminal /><div className="hints">{r.hints.slice(0, st.hints).map((h, i) => <p key={h} className="small"><b>힌트 {i + 1}</b> {h}</p>)}{st.hints < 3 && <button className="btn sm" onClick={() => setSt((s) => ({ ...s, hints: s.hints + 1 }))}><Lightbulb />힌트 보기 ({st.hints}/3) · 등급이 내려갑니다</button>}</div></>}
      </aside>
      <Bench st={st} onAct={act} playing={playing} onPlay={setPlaying} onTick={() => setSt((s) => look({ ...s, ...benchTick(s) }, s.w))} selected={sel} onSelect={setSel} chips={['kubectl get pods', 'kubectl get events --sort-by=.lastTimestamp', 'kubectl get svc,endpointslices', 'kubectl get nodes']} tell={done} wave={wave} />
    </div>
  </div>;
}
