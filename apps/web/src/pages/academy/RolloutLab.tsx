import { useState } from 'react';
import { failure, incident, rolledBack, rollout, type Incident, type Rollout, type Stuck } from '../../../../../packages/core/academy/rollout.ts';
import { Study, Terminal, runAction, Speak, type Finish } from './Study.tsx';

const reasons = {
  image: ['이미지 가져오기 실패', '노드를 배정받았지만 이미지를 가져오지 못했습니다. 이 판에서는 태그가 잘못됐습니다. 실제로는 레지스트리 접근과 인증도 확인합니다.'],
  env: ['앱에 필요한 설정 누락', '프로세스가 시작된 뒤 종료됐습니다. 이전 컨테이너의 로그와 두 버전의 환경 변수 이름을 대조하세요.'],
  requests: ['배치할 CPU 부족', '가용 CPU가 요청량보다 작은 노드에는 배치할 수 없습니다. 앱이 시작하기 전이라 컨테이너 로그가 없습니다.'],
  oom: ['메모리 한도 초과', '종료 사유 OOMKilled와 메모리 한도를 함께 확인하세요. 종료 코드 하나로 원인을 확정할 수 없습니다.'],
};
export function Revisions({ r }: { r: Rollout }) {
  return <section className="ac-box revisions">
    <h2>배포 이력 · {r.tick}초 · 선언 {r.desired} / 새 버전 {r.updated} / 전체 Ready {r.ready}</h2>
    <p>Service 요청 · {r.response?.ok ? 'HTTP ' + r.response.code + ' → ' + r.response.to : '성공 미확인'}</p>
    <div className="revision-grid">{r.sets.map(s => <article key={s.id} className={s === r.current ? 'active' : ''}>
      <b>이력 {s.rev} · {s === r.current ? '현재 선언' : '이전 선언'} · Ready {s.ready}/{s.target}</b>
      <p>{s.name} · {s.image}</p>
      <p>CPU 요청 {s.cpu ?? '미설정'} · 메모리 요청 {s.request ?? '미설정'} / 한도 {s.memory ?? '미설정'}</p>
      <p>환경 변수 이름 · {s.keys.join(', ') || '없음'}</p>
      {s.pods.map(p => <div key={p.name} className="revision-pod">
        <b>{p.ready ? '✓ Ready' : p.reason ?? '대기'}</b> · {p.node ?? '배치 전'} · {p.phase}
        <br />{p.name} · 재시작 {p.restarts}회 {p.last && '· 종료 ' + p.last + ' (' + p.code + ')'}
        {p.warning && <p>{p.warning}</p>}
      </div>)}
    </article>)}</div>
  </section>;
}
export function RolloutLab() {
  return <Study id="rollout">{finish => <Series finish={finish} />}</Study>;
}
function Series({ finish }: { finish: Finish }) {
  const [seed] = useState(() => 1 + Math.floor(Math.random() * 9000));
  const [n, set] = useState(-1);
  const order: Stuck[] = ['image', 'env', 'requests'];
  if (n < 0) return <div className="ac-intro">
    <section className="ac-scene"><h2>롤링 업데이트</h2>
      <p>Deployment의 Pod 템플릿을 바꾸면 새 ReplicaSet이 생깁니다. 새 Pod가 준비되는 동안 이전 Pod를 남길 수 있습니다.</p>
      <div className="ac-signal"><b>maxSurge</b>추가로 만들 수 있는 수<b>maxUnavailable</b>사용 불가를 허용하는 수</div>
      <p>한동안 Pod가 목표보다 많을 수 있습니다. 이전 버전이 응답해도 업데이트 진행은 멈출 수 있습니다.</p>
    </section>
    <section className="ac-box"><h2>중단된 배포 세 건을 진단하세요</h2>
      <p>노드를 받았나요? 이미지를 받았나요? 시작 후 앱이 종료됐나요? Pending에는 배치 대기와 이미지 준비가 모두 포함될 수 있습니다.</p>
      <p>이번 목표는 직전의 정상 템플릿으로 돌아가는 것입니다. 롤백은 외부 데이터나 별도 ConfigMap의 내용을 되돌리지 않습니다.</p>
      <button className="btn primary" onClick={() => set(0)}>배포 이력 열기</button>
    </section></div>;
  return <Case key={n} id={order[(seed + n) % order.length]} seed={seed + n} step={n + 1} next={() => set(n + 1)} finish={finish} />;
}

export function Findings({ lab, choose, selected }: { lab: Incident; choose: (x: Stuck) => void; selected?: Stuck }) {
  return <>
    <h3>처음 실패한 지점</h3>
    <div className="row">{(Object.keys(reasons) as Stuck[]).map(k =>
      <button key={k} className="btn sm" aria-pressed={k === selected} onClick={() => choose(k)}>{reasons[k][0]}</button>)}</div>
    {selected && <p role="status">{failure(lab) === selected ? reasons[selected][1] :
      '첫 Pod의 노드 배정과 종료 사유를 다시 비교하세요. 앱이 시작한 뒤에만 이전 로그가 있을 수 있습니다.'}</p>}
    {lab.line && <details><summary>최초 실패 컨테이너의 이전 로그</summary><code>{lab.line}</code></details>}
  </>;
}
function Case({ id, seed, step, next, finish }: { id: Stuck; seed: number; step: number; next: () => void; finish: Finish }) {
  const [lab] = useState(() => incident(id, seed));
  const [b, set] = useState(lab.bench);
  const [selected, choose] = useState<Stuck>();
  const [error, say] = useState('');
  const [done, complete] = useState(false);
  const { ns, app } = lab.target;
  const r = rollout(b.w, lab.target);
  const verify = () => {
    if (!rolledBack(lab, b.w)) return say('이전 ReplicaSet이 새 이력으로 돌아왔는지, 새 버전과 Ready 수가 목표와 같은지 확인하세요.');
    complete(true);
    if (step === 3) finish('practice');
  };
  return <>
    <h2>사건 {step} / 3 · {ns} / {app}</h2>
    {r ? <Revisions r={r} /> : <p role="alert">Deployment가 사라졌습니다. 처음부터 다시 시작하세요.</p>}
    <details><summary>처음 멈췄던 배포 보기</summary><Revisions r={lab.initial} /></details>
    {done && r ? <>
      <section className="ac-box" role="status">
        <h2>✓ 정상 템플릿 복원 · 이력 {lab.initial.rev} → {r.rev}</h2>
        <p>{lab.prior.name}이 다시 목표를 맡았습니다. 배포와 서비스가 현재와 사본의 이후 5초 동안 정상입니다.</p>
        {step < 3 ? <button className="btn primary" onClick={next}>다음 배포 조사</button> : <b>세 배포 복구 성공</b>}
      </section>
      <Speak question="롤백 전에도 HTTP 응답이 왔습니다. 배포 완료는 무엇으로 확인하나요?" />
    </> : <div className="ac-work">
      <section className="ac-box">
        <Findings lab={lab} selected={selected} choose={choose} />
        <p>정상 이력 {lab.prior.rev}의 템플릿으로 복원하세요. 이전 Pod와 새 Pod를 비교하고, 되돌린 뒤 15초 진행해 rollout status를 확인하세요. 미완료 시 연습 시간이 최대 60초 진행됩니다.</p>
        <details className="route-answer"><summary>롤백 문법</summary><code>kubectl rollout undo deploy/{app} --to-revision={lab.prior.rev}</code></details>
        <button className="btn primary" disabled={selected !== failure(lab)} onClick={verify}>배포와 요청 재검사</button>
        <p role="status">{error}</p>
      </section>
      <Terminal b={b} act={a => { say(''); set(s => runAction(s, a)); }} chips={lab.queries} />
    </div>}
  </>;
}
