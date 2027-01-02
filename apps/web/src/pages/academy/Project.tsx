import { Example } from './Teaching.tsx';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { diagnosed, options, projectQueries, replaced, resolved, reviewProject, rubric, startIncident, startProject, type Outage } from '../../../../../packages/core/academy/project.ts';
import { diskCommands } from '../../../../../packages/core/academy/resources.ts';
import { VolumeMap } from './Resources.tsx';
import { Study, Terminal, runAction, type Finish } from './Study.tsx';
import { ServiceEvidence } from '../ServiceEvidence.tsx';

type Snapshot = ReturnType<typeof reviewProject>;
const response = (q: Snapshot['guest']) => q?.code ? 'HTTP ' + q.code : q?.error ?? '미확인';
const fields = (s: Snapshot) => [s.e?.selector.app ?? '없음', s.e?.slices?.ready.length ?? '미확인', s.e?.targetPort ?? '미확인',
  s.source ?? '미설정', response(s.e?.response), response(s.guest), s.disk.uid?.slice(0, 8) ?? '대기'];
function Progress({ now, outage }: { now: Snapshot; outage?: Outage }) {
  const values = fields(now), a = outage && fields(outage.first), b = outage && fields(outage.broken);
  return <table className="ac-table">
    <caption>expo · 브라우저 연습 엔진 · {now.disk.tick}초</caption>
    <thead><tr><th>관찰</th>{outage && <><th>배포 직후</th><th>장애 직후</th></>}<th>현재</th></tr></thead>
    <tbody>{['selector.app', '준비 주소', '대상 포트', '정책 출발지', 'scribe 요청', 'guest 요청', '기록 Pod UID'].map((k, i) =>
      <tr key={k}><th>{k}</th>{a && b && <><td>{a[i]}</td><td>{b[i]}</td></>}<td><b>{values[i]}</b></td></tr>)}</tbody>
  </table>;
}
const prompts = ['첫 1분 · 정상 배포와 장애 두 가지의 관찰 근거', '다음 1분 · 수정 명령과 허용·차단 요청의 차이', '마지막 1분 · Pod 교체와 데이터 보존 조건, 남은 위험'];
function Report({ now, outage }: { now: Snapshot; outage: Outage }) {
  const [notes, write] = useState(prompts.map(() => ''));
  const summary = <p>Deployment catalog Ready 2개 · scribe {response(now.e?.response)} · guest {response(now.guest)} · 같은 PVC와 PV · 회수 정책 {now.disk.policy}</p>;
  return <>
    <section className="ac-box">
      <h2>✓ 종합 실습 복구 완료 · 3분 발표</h2>
      {summary}
      <p>교체 전후 /data/note가 같고 임시 파일은 사라졌습니다. 사본의 이후 5초도 정상입니다. PVC를 해제하면 Delete 정책에 따라 데이터가 사라질 수 있습니다.</p>
      <p>관찰지 한 장에 세 답변을 적어 제출하고 발표하세요. 각 160자까지 입력할 수 있습니다. 비밀값과 개인정보는 적지 마세요. 답변은 저장하지 않으며 강사가 별도로 평가합니다.</p>
      {prompts.map((x, i) => <label key={x}>{x}
        <textarea rows={3} maxLength={160} value={notes[i]} onChange={e => write(notes.map((n, j) => j === i ? e.target.value : n))} /></label>)}
      <button className="btn primary" onClick={() => window.print()}>프로젝트 관찰지 인쇄</button>
    </section>
    {createPortal(<article className="ac-paper project-paper">
      <h1>전시 카탈로그 · 3분 발표 관찰지</h1>
      <p>브라우저 연습 · 실제 환경 미확인 · 발표 평가 별도</p>{summary}
      <Progress now={now} outage={outage} />
      {prompts.map((x, i) => <section key={x}><b>{x}</b><p>{notes[i].replace(/\s+/g, ' ')}</p></section>)}
    </article>, document.body)}
  </>;
}

export function Project() {
  return <Study id="project">{finish => <Lab finish={finish} />}</Study>;
}
const stages = ['전시 서비스 배포', '두 원인 복구', '기록 보존 확인', '3분 발표'];
const checks = ['원래 배포·준비 주소·포트', 'scribe 요청 성공', '정책 유지와 guest 차단', '기록과 볼륨 보존'];
function Lab({ finish }: { finish: Finish }) {
  const [project] = useState(() => startProject(1 + Math.floor(Math.random() * 10000)));
  const [b, set] = useState(project.bench);
  const [outage, remember] = useState<Outage>();
  const [step, advance] = useState(0);
  const [picks, select] = useState<number[]>([]);
  const [message, say] = useState('');
  const [policy, choose] = useState(-1);
  const now = reviewProject(b.w);
  const verify = () => {
    const gone = replaced(project, now, outage, step === 2);
    if (gone.length) return say(gone.join('와 ') + '가 처음 것이 아닙니다. 이 판에서는 이어서 확인할 수 없습니다. 위의 ‘처음부터’를 눌러 다시 시작하세요.');
    if (!outage) {
      const failed = startIncident(project, b);
      if (!failed) return say('catalog 복제 2개, Service, 두 요청과 같은 내용의 두 파일이 준비됐는지 확인하세요. 작업 공간은 expo입니다.');
      set(failed.b);
      remember(failed);
    } else {
      if (!diagnosed(outage, picks)) return say('장애 직후 표에서 정상과 달라진 선택 조건, 포트와 정책을 확인하세요.');
      if (!resolved(outage, b.w, step === 2)) {
        const rows = rubric(outage, now, step === 2);
        const todo = checks.filter((_, i) => !rows[i]);
        return say(todo.length ? '미충족 · ' + todo.join(' / ') : '사본의 이후 5초까지 안정된 상태를 확인하세요.');
      }
      if (step === 2) finish('practice');
    }
    say('');
    advance(step + 1);
  };
  const commands = !outage ? ['cat catalog.yaml', 'kubectl get deploy,pods,svc -n expo -o wide', ...diskCommands(now.disk)] :
    step === 1 ? projectQueries : diskCommands(now.disk);
  return <>
    <h2>{step + 1} / 4 · {stages[step]}</h2>
    <p>전시 서비스를 배포하고 장애 신고를 처리하세요. 기록 담당 scribe는 카탈로그를 읽어야 합니다. 최종 상태에서 guest는 접근할 수 없어야 합니다. 제출물은 전후 관찰지와 3분 발표입니다.</p>
    <Progress now={now} outage={outage} />
    {step === 3 && outage ? <Report now={now} outage={outage} /> : <>
      {step === 1 && now.e ? <details><summary>현재 요청 경로와 원본 필드</summary><ServiceEvidence e={now.e} /></details> :
        <VolumeMap value={now.disk} />}
      <div className="ac-work">
        <section className="ac-box">
          {step === 0 ? <>
            <h2>배포 전 점검 · expo</h2>
            <p>catalog.yaml에 Deployment와 Service가 있습니다. 파일을 읽고 적용한 뒤 복제 수를 2로 늘리세요. scribe의 /data/note와 /scratch/note에 같은 문구를 기록하세요.</p>
            <p>초기에는 두 요청자 모두 접근 가능합니다. 정상 상태를 확인하면 연습판에 두 장애가 발생합니다.</p>
            <details className="route-answer"><summary>배포와 기록 예시</summary>
              {['kubectl apply -f catalog.yaml', 'kubectl scale deploy/catalog --replicas=2',
                ...['data', 'scratch'].map(d => `kubectl exec deploy/scribe -- sh -c 'echo expo > /${d}/note'`)].map(l => <Example key={l} line={l} />)}</details>
          </> : step === 1 && outage ? <>
            <h2>신고 · scribe가 목록을 읽지 못합니다</h2>
            <p>장애 직후의 두 원인을 고르고 Service와 readers 정책을 복구하세요. 정책은 scribe의 TCP 8080만 허용해야 합니다. Deployment와 기록 Pod는 유지하세요.</p>
            <div className="row">{options.map((x, i) => <button className="btn sm" key={x} aria-pressed={picks.includes(i)}
              onClick={() => { say(''); select(picks.includes(i) ? picks.filter(p => p !== i) : [...picks, i]); }}>{x}</button>)}</div>
            <details className="route-answer"><summary>연습용 수정 예시</summary>{outage.examples.map(x => <Example key={x} line={x} />)}</details>
          </> : <>
            <h2>scribe Pod만 교체</h2>
            <p>기록 Pod만 지우고 다시 준비되면 두 파일과 접근 정책을 확인하세요. PVC와 PV를 유지하세요. PVC까지 삭제해도 자료가 보존될까요?</p>
            {['이름이 같으면 유지된다', 'Delete 정책에서는 원본도 잃을 수 있다'].map((x, i) =>
              <button className="btn" key={x} aria-pressed={policy === i} onClick={() => choose(i)}>{x}</button>)}
            {policy === 0 && <p>회수 정책과 백업 여부가 중요합니다. 이름만으로 데이터 생존을 예측할 수 없습니다.</p>}
          </>}
          <button className="btn primary" disabled={(step === 1 && picks.length !== 2) || (step === 2 && policy !== 1)} onClick={verify}>
            {['배포 확인 후 장애 시작', '두 원인과 접근 검증', '보존 확인과 발표 준비'][step]}</button>
          <p role="status">{message}</p>
        </section>
        <Terminal key={step} b={b} act={a => { say(''); set(s => runAction(s, a)); }} chips={commands} />
      </div>
    </>}
  </>;
}
