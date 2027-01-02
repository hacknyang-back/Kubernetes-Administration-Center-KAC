// One browser-only lesson. No global exercise key, exam, timer or server session is created here.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, ClipboardCheck, Printer, RotateCcw } from 'lucide-react';
import { advance, finding, observe, openRound, passed, queries, recheck, validLinks, type Evidence } from '../../../../packages/core/academy.ts';
import { links, variant } from '../../../../packages/core/academy-unit.ts';
import { judge, problemOf, SETTLE, startProblem, type Mark } from '../../../../packages/core/cka.ts';
import { HOLD } from '../../../../packages/core/repair.ts';
import { benchAct, benchTick, type BenchAct } from '../../../../packages/core/kube/bench.ts';
import { Bench } from '../components/Bench.tsx';
import { CubeMascot } from '../components/Cube.tsx';
import { Health } from '../components/ui.tsx';
import { readCourse, remember, resetCourse, revealSolution, solutionSeen, type Earned } from '../lib/academy-record.ts';
import { routeFor, studyStatus } from '../lib/study.ts';
import { Solution, Task } from './Cka.tsx';
import { Comparison, explain, response, ServiceEvidence } from './ServiceEvidence.tsx';
import './academy.css';

const title = 'Pod가 Running인데 왜 Service로 접속할 수 없을까?';
const stages = ['예상', '근거', '수리', '전후 비교', '독립 적용', '30초 설명'];
const savedLabels = { start: '아직 없음', concept: '개념 확인', repair: '연습 복구', independent: '독립 확인 통과' };
const problem = problemOf(variant)!;
// Never repeat the same shop on "다른 판". Only this tab holds live observations.
let generation = 0;
const seedOf = (old: number) => old ? old + 1 + Math.floor(Math.random() * 2400) * 4 : 1 + Math.floor(Math.random() * 9999);
const newBoard = (old = 0) => openRound('selector', seedOf(old), String(++generation));
type Board = ReturnType<typeof newBoard>;
type Outcome = { mark: Mark; independent: boolean };

export function Academy() {
  const [record, setRecord] = useState(readCourse);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { document.title = 'Service 진단 수업 · Cube 배움터 · KAC'; }, []);
  if (!problem || !validLinks()) return <div className="page"><p role="alert">필수 수업 자료를 확인할 수 없습니다. 판정을 보류합니다.</p><a href="#/learn">배움터로 돌아가기</a></div>;
  const reset = () => {
    if (!confirm('수업 성취와 이번 판만 지울까요? 풀이 열람 표시와 기존 배움터 기록은 남습니다.')) return;
    setRecord(resetCourse());
    setAttempt(n => n + 1);
  };
  return <div className="page academy">
    <div className="ac-top"><a href="#/learn"><ArrowLeft size={14} /> 배움터로</a>
      <span>Cube 정규 수업 · 10~15분</span>
      <details><summary>개인 기록 · {savedLabels[record.earned]}</summary>
        <p>이 브라우저에 최고 도달 단계와 풀이 열람 여부만 저장합니다. 재입장하면 단계 표시만 복원하고 새 판에서 시작합니다. 터미널과 작성한 설명은 나가면 사라집니다.</p>
        <p>배움터의 ‘모두 초기화’로 함께 지우고, 내보내기에도 최고 단계가 들어갑니다. 인쇄에는 관찰 요약과 다섯 칸만 담깁니다. 개인 연습용이며 공식 성적이 아닙니다.</p>
        <button className="btn sm" onClick={reset}>수업 성취 초기화</button>
      </details>
    </div>
    {record.error && <p className="alert warn" role="alert">{record.error}</p>}
    <Run key={attempt} save={level => setRecord(remember(record.earned, level))} />
    <details className="ac-more"><summary>기존 레슨과 자유 연습 · 다른 연습 환경</summary>
      <p>새 탭에서 기존 저장본을 엽니다. 수업을 이어 하려면 이 탭으로 돌아오세요. 진행 중인 모의시험의 시간은 계속 흐릅니다.</p>
      <p>여기서는 일반적인 selector 기반 Service의 단일 숫자 포트를 다룹니다. selector가 없거나 종료 중인 주소, publishNotReadyAddresses가 있으면 이 수업의 자동 판정을 보류합니다.</p>
      <div className="row">{Object.entries(links).map(([key, href]) =>
        <a key={key} href={href} target="_blank" rel="noopener" className="btn sm">
          {{ lesson: 'Service 레슨', repair: '수리소 · 선택 조건', port: '수리소 · 포트', readiness: '수리소 · 준비 검사', problem: 'CKA · 닿지 않는 Service' }[key]} ↗
        </a>)}</div>
    </details>
  </div>;
}

function Run({ save }: { save: (level: Earned) => void }) {
  const [stage, setStage] = useState(0), heading = useRef<HTMLHeadingElement>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [before, setBefore] = useState<Evidence | null>(null), [after, setAfter] = useState<Evidence | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [review, setReview] = useState(false);
  const [exposureError, setExposureError] = useState(false);
  const [hidden, setHidden] = useState(false);
  const start = () => {
    const fresh = newBoard(board?.st.seed);
    setBoard(fresh);
    setBefore(observe(fresh.st.w, fresh.target));
    setAfter(null);
    setOutcome(null);
    setHidden(false);
    setStage(1);
  };
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    document.getElementById('hn-main')?.scrollTo(0, 0);
  }, [stage, board]);
  return <>
    <div className="ac-head">
      <h1 ref={heading} tabIndex={-1}>{title}</h1>
      {stage > 0 && <div className="row">
        <button className="btn sm" aria-pressed={hidden} onClick={() => setHidden(!hidden)}>{hidden ? '수업 다시 보이기' : '발표용 가리기'}</button>
        <button className="btn sm" onClick={() => { if (confirm('다른 판에서 시작할까요? 지금의 관찰값과 입력은 지워집니다.')) start(); }}><RotateCcw />다른 판</button>
      </div>}
    </div>
    <ol className="ac-steps" aria-label="수업 순서">{stages.map((s, i) =>
      <li key={s} aria-current={stage === i ? 'step' : undefined}>{i + 1} {s}</li>)}</ol>
    {hidden && <div className="ac-box">각자 예상한 원인과 확인할 값을 한 가지씩 말해 보세요.</div>}
    <div hidden={hidden}>
      {stage === 0 && <Predict start={start} />}
      {stage === 1 && before && <Inspect key={before.round} e={before} next={() => { save('concept'); setStage(2); }} />}
      {stage === 1 && !before && <p role="alert">관찰 자료를 읽을 수 없습니다. 다른 판을 열어 주세요.</p>}
      {stage === 2 && board && before && <Workshop board={board} before={before} next={e => { setAfter(e); save('repair'); setStage(3); }} />}
      {stage === 3 && before && after && <Review before={before} after={after} next={seen => {
        if (seen) setExposureError(!revealSolution(variant));
        setReview(seen); setStage(4);
      }} />}
      {exposureError && <p role="alert">풀이 열람 표시를 저장하지 못했습니다. 다음에도 복습을 선택하세요.</p>}
      {stage === 4 && after && <Challenge review={review} next={result => { setOutcome(result); setStage(5); }}
        earn={() => save('independent')} />}
      {stage === 5 && before && after && outcome && <Sheet before={before} after={after} outcome={outcome} />}
    </div>
  </>;
}

function Predict({ start }: { start: () => void }) {
  const [choice, choose] = useState<number>();
  const answers = [
    ['Running이니 Pod부터 재시작한다', 'Running은 Pod의 실행 단계입니다. 다시 시작하면 지금의 증거가 사라질 수 있어요. 먼저 연결 대상을 찾아봅시다.'],
    ['Service가 어떤 Pod를 고르는지 본다', '좋은 출발입니다. 선택 조건과 Pod의 이름표를 같은 공간에서 비교해 보세요.'],
    ['앱의 포트가 틀렸다고 판단한다', '포트도 원인일 수 있어요. 먼저 그 포트로 보낼 대상이 하나라도 있는지 살펴봅시다.'],
  ];
  return <div className="ac-intro">
    <div className="ac-scene">
      <CubeMascot size={100} />
      <div><b>큐브의 장애 접수</b><p>가게의 한 앱에서 다른 앱으로 보낸 요청이 실패했습니다.</p></div>
      <div className="ac-signal"><span>Pod</span><b>Running</b><span>Service</span><b>접속 실패</b><span>원인</span><b>아직 모름</b></div>
      <small>브라우저 안의 연습 상황 · 운영 연결 없음</small>
    </div>
    <section className="ac-box">
      <h2>Running만 확인했다. 다음에 무엇을 확인해야 할까?</h2>
      <p>먼저 예상해 보세요. 이 선택에는 점수가 없습니다.</p>
      {answers.map(([label], i) => <button key={label} className="ac-choice" aria-pressed={choice === i} onClick={() => choose(i)}>
        <b>{String.fromCharCode(65 + i)}</b> {label}</button>)}
      {choice !== undefined && <p role="status">{answers[choice][1]}</p>}
      <button className="btn primary" disabled={choice === undefined} onClick={start}>근거 보기 <ArrowRight /></button>
    </section>
  </div>;
}

function Inspect({ e, next }: { e: Evidence; next: () => void }) {
  const [guess, setGuess] = useState('');
  const correct = guess === finding(e);
  return <>
    <ServiceEvidence e={e} />
    <section className="ac-box">
      <h2>요청이 처음 막힌 곳은 어디인가요?</h2>
      <div className="row">{[['selection', '선택 조건 불일치'], ['readiness', 'Pod 준비 실패'], ['port', '대상 포트 불일치']].map(([value, label]) =>
        <button key={value} className="btn" aria-pressed={value === guess} onClick={() => setGuess(value)}>{label}</button>)}</div>
      {guess && <p role="status">{correct ? '맞습니다. ' + explain(e) :
        guess === 'readiness' ? 'Pod의 Ready 값과 선택된 수를 구분해 보세요. 준비된 Pod라도 조건과 다르면 대상이 되지 않습니다.' :
        '대상 포트와 수신 번호를 비교하세요. 두 값이 같다면 그 전에 어떤 Pod가 선택됐는지 보세요.'}</p>}
      {correct && <button className="btn primary" onClick={next}>같은 판에서 수리하기 <ArrowRight /></button>}
    </section>
  </>;
}

function Workshop({ board, before, next }: { board: Board; before: Evidence; next: (e: Evidence) => void }) {
  const [st, setSt] = useState(board.st), [playing, play] = useState(true);
  const [message, setMessage] = useState('');
  const tick = () => setSt(s => advance(s));
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [playing]);
  const act = (a: BenchAct) => { setMessage(''); setSt(s => advance(s, a)); };
  const check = () => {
    const after = recheck(before, board.target, st);
    if (after) return next(after);
    const now = observe(st.w, board.target);
    setMessage(now?.uid !== before.uid || now.deployment !== before.deployment ? '대상 객체가 없어졌거나 교체됐습니다. 다른 판에서 다시 관찰하세요.' :
      st.calm > 0 && st.calm < HOLD ? '응답이 돌아왔습니다. 회복 시간이 다 차면 다시 검사하세요.' :
      now.response?.ok ? '요청은 성공했지만 전체 복구를 확인하지 못했습니다. 원래 Pod가 응답했는지와 다른 앱의 준비 상태도 확인하세요.' : explain(now));
  };
  return <div className="ac-work">
    <section className="ac-box">
      <h2>{before.ns} / {before.app} · 연습 터미널</h2>
      <p>명령을 고른 뒤 Enter로 조회하세요. SELECTOR와 LABELS의 같은 키를 대조하고 Service를 고쳐 보세요.</p>
      <details><summary>출력에서 찾을 값</summary>
        <p>Service의 SELECTOR → 같은 공간 Pod의 LABELS → EndpointSlice의 addresses와 conditions.ready → Service의 TargetPort와 앱 로그의 listening 순으로 읽으세요. 바꾼 뒤에도 같은 명령으로 비교할 수 있습니다.</p>
      </details>
      <details><summary>처음 관찰한 근거</summary><ServiceEvidence e={before} /></details>
      <details><summary>수정 문법 힌트</summary><p>꺾쇠 부분에 관찰한 값을 직접 넣으세요.</p>
        <code>kubectl set selector svc/&lt;이름&gt; -n &lt;공간&gt; &lt;키&gt;=&lt;값&gt;</code></details>
      <p>연습 엔진 · 가게 전체 연속 정상 <b>{Math.min(st.calm, HOLD)} / {HOLD}초</b></p>
      <button className="btn primary" onClick={check}><ClipboardCheck />응답 재검사</button>
      <p role="status">{message || (st.healed !== null ? '회복 기준을 채웠습니다. 같은 요청을 다시 검사하세요.' : '수정 후 시간이 흐르도록 두세요.')}</p>
    </section>
    <Bench st={st} map={false} tell={false} onAct={act} playing={playing} onPlay={play} onTick={tick}
      selected={null} onSelect={() => {}} chips={queries(board.target)} />
  </div>;
}

function Review({ before, after, next }: { before: Evidence; after: Evidence; next: (seen: boolean) => void }) {
  const seen = solutionSeen();
  const [extra, setExtra] = useState<Evidence | null>(null);
  const compare = (id: 'port' | 'readiness') => {
    const r = openRound(id, 4, String(++generation));
    setExtra(observe(r.st.w, r.target));
  };
  return <>
    <div className="ac-work">
      <div className="ac-box"><Comparison before={before} after={after} /></div>
      <section className="ac-box">
        <h2>✓ 연습 복구 확인</h2>
        <p>Service가 조건에 맞는 Pod를 고르면 컨트롤러가 주소 목록을 갱신합니다. 준비된 주소와 요청 응답을 각각 확인했습니다.</p>
        <p>다른 판도 비교해 보세요. 연결 거절이라는 증상만으로 원인을 정할 수 있을까요?</p>
        <div className="row"><button className="btn sm" onClick={() => compare('port')}>포트 사례</button><button className="btn sm" onClick={() => compare('readiness')}>준비 실패 사례</button></div>
        <h3>다음은 다른 연습 환경 · CKA 한 문제</h3>
        <p>모의시험은 시작하지 않습니다. 예전 버전과 다른 기기에서 본 풀이는 알 수 없습니다.</p>
        {seen ? <p>풀이를 열었거나 기록 확인이 어려워 복습만 가능합니다. <a href={routeFor('routing')}>새 조건으로 독립 재평가 받기</a></p> :
          <button className="btn primary" onClick={() => next(solutionSeen())}>풀이를 본 적 없음 · 독립 적용</button>}
        <button className="btn" onClick={() => next(true)}>풀이를 본 적 있음 · 복습</button>
      </section>
    </div>
    {extra && <section className="ac-box"><h2>별도의 비교 사례</h2><p>{explain(extra)}</p><ServiceEvidence key={extra.round} e={extra} initial={finding(extra) === 'port' ? 3 : 2} /></section>}
  </>;
}

function Results({ outcome }: { outcome: Outcome }) {
  const { mark, independent } = outcome;
  const success = passed(problem, mark);
  return <section className="ac-result" role="status">
    <h3>{independent ? success ? '독립 확인 통과' : '독립 확인 미완료' : '복습 · 독립 확인 대기'} · 연습 엔진 {Math.round(mark.share * 100)}점</h3>
    {mark.rows.map(row => <p key={row.text}>
      <Health h={row.ok ? 'ok' : 'err'}>{row.ok ? '충족' : row.keep ? '보존 실패' : '미충족'}</Health> {row.text}
      {!row.ok && row.seen && <span className="small"> · 현재 {row.seen}</span>}
      {!row.ok && <span> · {row.keep ? '새 판에서 보존할 대상을 먼저 확인하세요.' : '선택된 주소가 생겼는지 확인한 뒤 대상 포트와 앱의 수신 번호를 대조하세요.'}</span>}
    </p>)}
  </section>;
}

function Challenge({ review, earn, next }: { review: boolean; earn: () => void; next: (result: Outcome) => void }) {
  const [st, setSt] = useState(() => startProblem(variant));
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [shown, show] = useState(false), [failed, setFailed] = useState(false);
  const [playing, play] = useState(false);
  const [seen, setSeen] = useState(() => review || solutionSeen());
  const tick = () => { setOutcome(null); setSt(benchTick); };
  useEffect(() => {
    if (!playing) return;
    const h = setInterval(tick, 1000);
    return () => clearInterval(h);
  }, [playing]);
  const act = (a: BenchAct) => { setOutcome(null); setSt(s => benchAct(s, a)); };
  const grade = () => {
    play(false);
    const mark = judge(problem, st), independent = !seen && !solutionSeen();
    if (!independent) setSeen(true);
    setOutcome({ mark, independent });
    if (independent && passed(problem, mark)) earn();
  };
  const reveal = () => {
    if (!shown) {
      setFailed(!revealSolution(variant));
      setOutcome(null);
      setSeen(true);
    }
    show(!shown);
  };
  return <div className="ac-work">
    <section className="ac-box">
      <h2>{seen ? '복습' : '독립 적용'} · {problem.title}</h2>
      <Task p={problem} />
      <p>다른 연습 환경입니다. 조건이 여러 개면 일부만 맞아도 될까요? 주소, 준비 상태, 앱 수신 번호를 대조하세요. 사본을 {SETTLE}초 진행해 채점합니다.</p>
      <div className="row">
        <button className="btn primary" onClick={grade}>채점하기</button>
        <button className="btn sm" onClick={() => { setSt(startProblem(variant)); setOutcome(null); play(false); show(false); }}>문제 초기화</button>
      </div>
      {outcome && <><Results outcome={outcome} />
        <button className="btn primary" onClick={() => next(outcome)}>결과표와 30초 설명 <ArrowRight /></button></>}
      <p className="small">풀이를 먼저 보면 이 문제는 이후에도 복습입니다. 새 조건의 재평가는 다음 수업에서 진행합니다.</p>
      {seen && <a href={routeFor('routing')}>새 조건으로 독립 재평가 받기</a>}
      <button className="btn sm" aria-expanded={shown} onClick={reveal}>{shown ? '풀이 접기' : '풀이 보기 · 복습으로 전환'}</button>
      {failed && <p role="alert">열람 기록 저장 실패 · 다음에도 복습을 선택하세요.</p>}
      {shown && <Solution p={problem} />}
    </section>
    <Bench st={st} onAct={act} onTick={tick} playing={playing} onPlay={value => { setOutcome(null); play(value); }}
      selected={null} onSelect={() => {}} map={false} tell={false}
      chips={queries({ app: 'mail', ns: problem.ns })} />
  </div>;
}

const prompts = ['관찰한 두 값', '처음 의심한 원인과 제외한 원인', '최소 수정', '재검증', '남은 불확실성'];
function Sheet({ before, after, outcome }: { before: Evidence; after: Evidence; outcome: Outcome }) {
  const [notes, write] = useState(prompts.map(() => ''));
  const summary = <p>{before.ns} / {before.app} · 선택 {before.selected} → {after.selected}개 · 준비 주소 {before.slices?.ready.length} → {after.slices?.ready.length}개 · {response(before)} → {response(after)}</p>;
  return <>
    <div className="ac-work">
      <section className="ac-box">
        <h2>결과표 · 이 브라우저의 개인 연습</h2>
        <p>개념 확인 ✓ · 연습 복구 ✓</p>
        {summary}
        <Results outcome={outcome} />
        <p>실제 환경 미확인 · 강사 평가 별도</p>
        <h3>다음 질문</h3>
        <p>주소가 생겼는데도 연결이 거절된다면, 어떤 두 번호를 확인하겠어요?</p>
        <p>설명지를 먼저 인쇄한 뒤 다음 수업에서 두 장애를 함께 진단하세요.</p>
        <a href={routeFor('routing')}>Service 경로 · 새 조건으로 독립 재평가 받기</a>
        {studyStatus('routing') && <p>별도 재평가 수업의 개인 기록 · {studyStatus('routing')}</p>}
        <button className="btn primary" onClick={() => window.print()}><Printer />한 장 인쇄</button>
      </section>
      <section className="ac-box">
        <h2>30초 설명 · 내 말로 정리하기</h2>
        <p>각 100자까지 · 자동 채점이나 저장을 하지 않습니다. 개인정보와 비밀값은 적지 마세요.</p>
        {prompts.map((text, i) => <label key={text}>{i + 1}. {text}
          <textarea rows={2} maxLength={100} value={notes[i]} onChange={e => write(notes.map((v, k) => k === i ? e.target.value : v))} /></label>)}
      </section>
    </div>
    {createPortal(<article className="ac-paper">
      <h1>Cube 배움터 · Service 관찰지</h1><h2>{title}</h2>
      <p>브라우저 연습 · {before.tick}초와 {after.tick}초 비교</p>{summary}
      {prompts.map((text, i) => <section key={text}><h3>{i + 1}. {text}</h3><p>{notes[i].replace(/\s+/g, ' ')}</p></section>)}
      <small>30초 동안 내 말로 설명해 보세요. 실제 환경은 확인하지 않았습니다.</small>
    </article>, document.body)}
  </>;
}
