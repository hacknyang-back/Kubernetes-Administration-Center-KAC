import { Example } from './Teaching.tsx';
import { useState } from 'react';
import { exercise, restored, topics, topicsInOrder, type Topic } from '../../../../../packages/core/academy/operations.ts';
import { Study, Terminal, Speak, runAction, type Finish } from './Study.tsx';

const limits: Record<Topic, string> = {
  cordon: '점검이 끝난 두 워커만 다시 배치 가능하게 하세요. Pod 수를 줄이지 마세요.',
  rbac: 'watcher의 Role과 RoleBinding만 조정하세요. Pod의 get, list, watch만 필요합니다. 삭제와 Secret 읽기는 계속 거부돼야 합니다.',
  dns: '이름과 IP를 모두 검사합니다. 이 연습판에서만 CoreDNS 설정 또는 복제 수를 복구하세요.',
  netpol: '기존 차단 정책을 유지하고 같은 공간의 요청자 라벨 하나와 목적지 TCP 8080만 허용하세요. 두 번째 출발지는 계속 차단돼야 합니다.',
  ingress: '현재 Ingress의 호스트·경로와 Service 포트를 대조하세요. 관찰 표의 요청은 연습 엔진의 컨트롤러로 보냅니다.',
  gateway: '리스너 준비 여부를 먼저 보고 그다음 경로가 연결된 대상을 확인하세요. 실제 외부 통신은 없습니다.',
};
const prompts: Record<Topic, string> = {
  cordon: 'Ready인 노드에 왜 새 Pod가 배치되지 않았나요? cordon, drain, uncordon의 차이도 설명하세요.',
  rbac: 'ServiceAccount와 Role이 있어도 403이 발생하는 조건은 무엇인가요? 거부돼야 하는 권한은 무엇인가요?',
  dns: '이름으로만 요청이 실패할 때 앱을 바꾸기 전에 무엇을 대조하나요?',
  netpol: '한 요청자의 성공과 다른 요청자의 실패를 왜 함께 확인했나요?',
  ingress: 'Ingress backend에는 왜 컨테이너 포트를 바로 적지 않나요?',
  gateway: 'Gateway가 준비돼도 HTTPRoute가 연결되지 않을 수 있는 이유는 무엇인가요?',
};

export function Operations() {
  return <Study id="operations">{finish => <Modules finish={finish} />}</Study>;
}
function Modules({ finish }: { finish: Finish }) {
  const [done, record] = useState<Topic[]>([]);
  const [active, open] = useState<Topic>('cordon');
  const remaining = topicsInOrder.filter(k => !done.includes(k));
  return <>
    <p>여섯 개의 독립된 연습판입니다. 주제를 바꾸면 입력과 판은 사라집니다. 한 번의 수업에서 여섯 주제를 모두 복구하면 연습 성공을 저장합니다.</p>
    <div className="row" aria-label="운영 주제">{topicsInOrder.map((k, i) =>
      <button className="btn sm" key={k} aria-pressed={active === k} onClick={() => open(k)}>{i + 1}. {topics[k][0]}{done.includes(k) ? ' ✓' : ''}</button>)}</div>
    <Challenge key={active} id={active} next={remaining[0] ? () => open(remaining[0]) : undefined}
      save={() => {
        if (done.includes(active)) return;
        record([...done, active]);
        if (remaining.length === 1) finish('practice');
      }} />
  </>;
}
function Challenge({ id, next, save }: { id: Topic; next?: () => void; save: () => void }) {
  const [lab] = useState(() => exercise(id, 1 + Math.floor(Math.random() * 9999)));
  const [b, set] = useState(lab.bench);
  const [initial] = useState(() => lab.inspect(lab.bench.w));
  const [choice, choose] = useState('');
  const [message, say] = useState('');
  const [passed, complete] = useState(false);
  const choices = lab.seed % 2 ? [lab.reason, lab.other] : [lab.other, lab.reason];
  const verify = () => {
    if (!restored(lab, b.w)) return say('목표와 보존 조건 중 아직 충족하지 못한 값이 있습니다. 전후 표와 변경 범위를 확인하고 시간을 진행해 보세요.');
    complete(true);
    save();
  };
  const now = lab.inspect(b.w);
  return <>
    <div className="ac-box">
      <h2>{topics[id][0]} · {lab.ns}</h2>
      <p>{topics[id][1]}</p>
      <b>{lab.goal}</b>
      <p>{limits[id]}</p>
    </div>
    <table className="ac-table"><caption>연습 엔진에서 대조한 값 · {topics[id][0]}</caption>
      <thead><tr><th>근거</th><th>처음 {lab.bench.w.t}초</th><th>현재 {b.w.t}초</th></tr></thead>
      <tbody>{now.rows.map(([label, value], i) =>
        <tr key={label}><th>{label}</th><td>{initial.rows[i]?.[1]}</td><td>{initial.rows[i]?.[1] === value ? value : <b>↳ {value}</b>}</td></tr>)}</tbody>
    </table>
    {passed ? <>
      <div className="ac-box" role="status"><h2>{next ? '✓ 복구와 보존 조건 통과' : '✓ 여섯 주제 연습 성공'}</h2>
        <p>{lab.explain}</p><p>연습판의 현재 상태와 이후 5초 사본에서 확인했습니다.</p>
        {next && <button className="btn primary" onClick={next}>다음 운영 주제</button>}
      </div>
      <Speak question={prompts[id]} />
    </> : <div className="ac-work">
      <section className="ac-box">
        <h2>처음의 근거와 맞는 원인</h2>
        {choices.map(x => <button className="ac-choice" aria-pressed={choice === x} key={x} onClick={() => choose(x)}>{x}</button>)}
        {choice && <p role="status">{choice === lab.reason ? '근거와 맞습니다. 필요한 범위만 고치고 다시 검사하세요.' : '첫 상태의 성공과 실패를 함께 설명할 수 있는지 확인하세요.'}</p>}
        <details className="route-answer"><summary>연습 전용 수정 예시</summary>
          <p>이 화면 아래의 모의 터미널에서만 실행하세요. 여러 줄은 한 번에 붙여넣습니다.</p>
          {lab.fix.map(line => <Example key={line} line={line} />)}
        </details>
        <button className="btn primary" disabled={choice !== lab.reason} onClick={verify}>복구와 보존 조건 검사</button>
        <p role="status">{message}</p>
      </section>
      <Terminal b={b} act={a => { say(''); set(s => runAction(s, a)); }} chips={lab.read} />
    </div>}
  </>;
}
