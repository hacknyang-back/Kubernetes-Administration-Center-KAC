import { useState } from 'react';
import { Boxes, Container, Layers } from 'lucide-react';
import { basicQueries, inspectStep, inventory, startBasics, tasks, type Inventory } from '../../../../../packages/core/academy/basics.ts';
import { Study, Terminal, runAction, Speak, type Finish } from './Study.tsx';

export function Basics() {
  return <Study id="pods">{finish => <Lab finish={finish} />}</Study>;
}

function Pod({ p, fresh }: { p: NonNullable<Inventory['solo']>; fresh?: boolean }) {
  return <details className="pod" data-pod={p.name}>
    <summary>{p.name} · {p.ready ? '✓ Ready' : p.phase ?? '대기'} {fresh && ' · 새 UID'}</summary>
    <p>이름표 app={p.label} · IP {p.ip ?? '배정 전'}</p>
    <p>소유자 {p.owner ?? '없음'} · UID <code>{p.uid}</code></p>
    {p.boxes.map(c => <p key={c.name}><Container size={15} /> {c.name} · {c.image} · {c.ready ? '준비됨' : '대기'}</p>)}
  </details>;
}
function Tree({ i, first }: { i: Inventory; first: Inventory }) {
  return <section className="ownership" aria-label="연습판의 소유 관계">
    <div className="managed">
      <b><Layers size={16} /> studio / Deployment site</b>
      <p>선언 <b>{i.target ?? '?'}</b> · 관리 중 <b>{i.managed.length}</b> · Ready <b>{i.ready}</b> · app=site 라벨 일치 {i.matching}</p>
      {i.sets.map(rs => <div className="tree-child" key={rs.uid}>
        <b>↳ ReplicaSet {rs.name} · 목표 {rs.target}</b>
        {i.managed.filter(p => p.owner === rs.name).map(p =>
          <Pod p={p} key={p.uid} fresh={!first.managed.some(old => old.uid === p.uid)} />)}
      </div>)}
    </div>
    <div><b><Boxes size={16} /> studio / 독립 Pod</b>
      {i.solo ? <Pod p={i.solo} /> : <p>solo 없음 · 대체할 관리자가 없습니다.</p>}
      <hr /><b>archive / 같은 이름</b>{i.archive ? <Pod p={i.archive} /> : <p>solo 없음</p>}
    </div>
  </section>;
}
const hints = ['kubectl delete pod solo -n studio', 'kubectl delete pod <현재 관리 Pod 이름> -n studio',
  'kubectl scale deployment/site --replicas=<목표 수> -n studio'];
const reasons = ['독립 Pod는 복제 수를 유지할 객체가 없습니다. 다른 공간의 같은 이름은 그대로입니다.',
  'ReplicaSet은 부족한 수를 채웠습니다. UID가 다르면 새 Pod입니다. 컨테이너만 재시작할 때는 Pod의 UID가 유지됩니다.',
  '선언을 줄였으므로 컨트롤러가 새 목표를 따릅니다. 이번에는 선언 수를 늘려 복구하세요.',
  '실제 관리 수와 준비된 수가 새 목표에 도달했습니다. 준비 수가 곧바로 증가하는 것은 아닙니다.'];

function Lab({ finish }: { finish: Finish }) {
  const [guess, choose] = useState(-1);
  const [b, set] = useState(startBasics);
  const [history, remember] = useState(() => [inventory(b.w)]);
  const [message, say] = useState('');
  const step = history.length - 1, i = inventory(b.w), first = history[0];
  const verify = () => {
    const error = inspectStep(first, history[step], i, step);
    if (error) return say(error);
    say('');
    remember([...history, i]);
    if (step === tasks.length - 1) finish('practice');
  };
  if (guess !== 1) return <section className="ac-box">
    <h2>컨테이너 두 개를 담은 Pod와 복제본 두 개는 같을까요?</h2>
    <p>컨테이너는 앱을 실행합니다. 함께 배치하고 IP와 포트 공간을 공유할 컨테이너는 한 Pod로 묶습니다. 같은 웹 앱을 따로 늘릴 때는 Pod 수를 바꿉니다.</p>
    <h3>독립 Pod와 Deployment가 관리하는 Pod를 각각 하나씩 삭제하면 무엇이 돌아올까요?</h3>
    {['실행 중이던 둘 다', '관리되는 쪽만 새 Pod로', '이름표가 있는 쪽은 전부'].map((a, n) =>
      <button key={a} className="ac-choice" aria-pressed={guess === n} onClick={() => choose(n)}>{a}</button>)}
    {guess >= 0 && <p role="status">삭제한 객체를 누가 다시 만들까요? 라벨은 선택 기준입니다. 원하는 수를 계속 맞추는 관리자가 있는지 찾아보세요.</p>}
  </section>;
  return <>
    <p>Namespace는 이름이 속한 공간이고 Label은 선택할 때 쓰는 이름표입니다. Deployment는 배포를 관리하고 ReplicaSet은 Pod 수를 맞춥니다. Pod를 열어 소유자와 고유 번호(UID)를 비교하세요.</p>
    <Tree i={i} first={first} />
    {step < tasks.length && <div className="ac-work">
      <section className="ac-box">
        <h2>{step + 1} / {tasks.length} · {['독립 Pod 삭제', '관리 Pod 삭제', '선언 수 줄이기', '새 목표로 복구'][step]}</h2>
        {step > 0 && <p>✓ {reasons[step - 1]}</p>}
        <b>{tasks[step]}</b>
        <p>조회 명령을 고른 뒤 Enter를 누르세요. 필요하면 15초를 진행해 준비될 때까지 기다리세요.</p>
        <details key={step} className="route-answer"><summary>명령 문법 힌트</summary><code>{hints[Math.min(step, 2)]}</code></details>
        <button className="btn primary" onClick={verify}>현재 상태 확인</button>
        <p role="status">{message}</p>
      </section>
      <Terminal b={b} act={a => { say(''); set(s => runAction(s, a)); }} chips={basicQueries(i, step)} />
    </div>}
    {step === tasks.length && <div className="ac-box" role="status"><h2>✓ 연습 성공 · 네 단계 확인</h2><p>{reasons[3]}</p></div>}
    <table className="ac-table"><caption>연습 엔진 관찰 · 종료 중인 Pod는 관리 수에서 제외</caption>
      <thead><tr>{['시각', '독립 Pod', '선언', '관리 중', 'Ready', '관리 Pod UID 앞 6자'].map(h => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{history.map(r => <tr key={r.tick}><td>{r.tick}초</td><td>{r.solo ? '있음' : '없음'}</td>
        <td>{r.target}</td><td>{r.managed.length}</td><td>{r.ready}</td><td>{r.managed.map(p => p.uid.slice(0, 6)).join(' · ')}</td></tr>)}</tbody></table>
    {step === tasks.length && <Speak question="관리 Pod 하나를 지우는 것과 replicas를 1로 바꾸는 것은 왜 다른가요? UID와 준비 수를 들어 설명해 보세요." />}
  </>;
}
