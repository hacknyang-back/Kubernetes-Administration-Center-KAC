import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import { LESSON_TITLES } from '../../../../../packages/core/lesson-links.ts';
import { LESSONS } from '../../../../../packages/core/lessons.ts';
import { benchAct, benchTick, type Bench as State, type BenchAct } from '../../../../../packages/core/kube/bench.ts';
import { Bench } from '../../components/Bench.tsx';
import { order, previous, routeFor, saveCredit, study, studyKey, validReview, type Credit, type Unit } from '../../lib/study.ts';
import { Prediction } from './Teaching.tsx';
import '../academy.css';
import './study.css';

export type Finish = (result: Credit) => void;
export function Study({ id, children }: { id: Unit; children: (finish: Finish) => ReactNode }) {
  const item = study[id], next = order[order.indexOf(id) + 1];
  const [run, restart] = useState(0);
  const [hide, toggle] = useState(false);
  const [status, setStatus] = useState(() => {
    try { return { credit: previous(id), error: '' }; }
    catch { return { credit: null, error: '이전 기록을 읽지 못했습니다. 새 판에서 다시 확인합니다.' }; }
  });
  useEffect(() => { document.title = item.label + ' · Cube 배움터 · KAC'; }, [id]);
  const finish: Finish = credit => {
    try { setStatus({ credit: saveCredit(id, credit), error: '' }); }
    catch { setStatus(old => ({ credit: old.credit === 'independent' ? old.credit : credit,
      error: '저장 실패 · 이번 화면에서만 새 결과를 확인할 수 있습니다.' })); }
  };
  if (!validReview(id, LESSONS) || item.review.some(l => !LESSON_TITLES[l]))
    return <div className="page"><p role="alert">필수 수업 자료를 확인할 수 없어 판정을 보류합니다.</p><a href="#/learn">배움터</a></div>;
  return <div className="page academy study-page" data-hide-examples={hide}>
    <div className="ac-top">
      <a href="#/learn"><ArrowLeft size={14} /> 배움터</a>
      <span>정규 수업 {order.indexOf(id) + 1} / {order.length} · {item.label}</span>
      <button className="btn sm" aria-pressed={hide} onClick={() => toggle(!hide)}>{hide ? '명령 예시 표시' : '명령 예시 가리기'}</button>
      <details><summary>개인 최고 단계 · {status.credit === 'independent' ? '독립 확인 통과' : status.credit ? '연습 성공' : '아직 없음'}</summary>
        <p>이 브라우저에서만 최고 단계가 복원됩니다. 나가면 입력과 판은 사라집니다. 배움터의 ‘모두 초기화’로 함께 지우고, 내보내기에도 들어갑니다. 공식 성적이 아닙니다.</p>
        <button className="btn sm" onClick={() => {
          if (!confirm('이 단원 최고 단계만 지울까요? 풀이 열람 표시는 유지합니다.')) return;
          try { localStorage.removeItem(studyKey(id)); setStatus({ credit: null, error: '' }); restart(n => n + 1); }
          catch { setStatus({ ...status, error: '기록을 지우지 못했습니다.' }); }
        }}>이 단원 성취 초기화</button>
      </details>
    </div>
    {status.error && <p role="alert">{status.error}</p>}
    <div className="ac-head"><h1>{item.question}</h1>
      <button className="btn sm" onClick={() => { if (confirm('현재 판과 입력을 버리고 처음부터 시작할까요?')) restart(n => n + 1); }}><RotateCcw />처음부터</button>
    </div>
    <p className="small muted">브라우저 연습 엔진 · 실제 환경 미확인 · 명령은 아래 연습 터미널에서만 실행하세요.</p>
    <div key={run}><Prediction id={id} />{children(finish)}</div>
    <div className="row study-links">복습 · 다른 연습 환경
      {item.review.map(l => <a href={'#/learn/' + l} target="_blank" rel="noopener" key={l}>{LESSON_TITLES[l]} ↗</a>)}
      {next && <a className="btn" href={routeFor(next)}>다음 수업 · {study[next].label}<ArrowRight /></a>}
    </div>
  </div>;
}

export function Terminal({ b, act, chips }: { b: State; act: (a: BenchAct) => void; chips: string[] }) {
  const [running, play] = useState(false);
  const action = useRef(act);
  action.current = act;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => action.current({ type: 'pass', n: 1 }), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return <Bench st={b} onAct={act} onTick={() => act({ type: 'pass', n: 1 })} playing={running} onPlay={play}
    selected={null} onSelect={() => {}} map={false} tell={false} chips={chips} />;
}
export const runAction = (b: State, a: BenchAct) => a.type === 'pass' && a.n === 1 ? benchTick(b) : benchAct(b, a);

export function Speak({ question }: { question: string }) {
  return <section className="ac-box speak"><h2>30초 설명</h2><p>{question}</p>
    <label>관찰한 값 → 원인 → 최소 수정 → 다시 확인한 값 → 남은 의문
      <textarea rows={3} placeholder="내 말로 정리해 보세요. 이 답변은 저장하거나 자동 채점하지 않습니다." /></label>
  </section>;
}
