import { Example } from './Teaching.tsx';
import { useState } from 'react';
import { failure, incident, rollout, type Stuck } from '../../../../../packages/core/academy/rollout.ts';
import { capacity, disk, diskCommands, startDisk, survived, written, type Disk } from '../../../../../packages/core/academy/resources.ts';
import { Findings, Revisions } from './RolloutLab.tsx';
import { Study, Terminal, runAction, Speak, type Finish } from './Study.tsx';

export function Resources() {
  return <Study id="resources">{finish => <Series finish={finish} />}</Study>;
}
function Series({ finish }: { finish: Finish }) {
  const [step, set] = useState(0);
  if (step === 2) return <Volumes finish={finish} />;
  return <Sizing key={step} id={step ? 'oom' : 'requests'} next={() => set(step + 1)} />;
}
function Sizing({ id, next }: { id: 'requests' | 'oom'; next: () => void }) {
  const [lab] = useState(() => incident(id, 1 + Math.floor(Math.random() * 9000)));
  const [b, set] = useState(lab.bench);
  const [selected, choose] = useState<Stuck>();
  const [message, say] = useState('');
  const [done, complete] = useState(false);
  const now = rollout(b.w, lab.target), { ns, app } = lab.target;
  const cpu = id === 'requests';
  return <>
    <h2>자원 실습 {cpu ? 1 : 2} / 2 · {ns} / {app}</h2>
    <p>스케줄러는 requests를 기준으로 노드의 배치 여유를 계산합니다. CPU 1은 1000m입니다. 컨테이너가 메모리 한도(limits)를 넘기면 종료될 수 있습니다. Pending과 OOMKilled를 구별하세요.</p>
    {now ? <Revisions r={now} /> : <p role="alert">대상이 사라졌습니다. 처음부터 다시 시작하세요.</p>}
    {done ? <section className="ac-box">
      <h2>✓ 자원과 요청 재검사 통과</h2>
      <p>{cpu ? '배치 전에 막혔던 Pod가 노드를 배정받았습니다.' : '지정한 한도 안에서 새 Pod가 준비됐습니다. 이후의 최대 부하에서도 안전하다는 보장은 없습니다.'} 사본의 이후 5초도 정상입니다.</p>
      <button className="btn primary" onClick={next}>{cpu ? '다음 자원 장애' : '저장소 실험으로'}</button>
    </section> : <div className="ac-work">
      <section className="ac-box">
        <Findings lab={lab} selected={selected} choose={choose} />
        <p>실습 기준 · {cpu ? 'CPU 요청을 50m로' : '메모리 요청을 128Mi, 한도를 256Mi로'} 조정하고 같은 이미지와 복제 수를 유지하세요. 15초씩 진행하세요.</p>
        <details className="route-answer"><summary>명령 문법</summary><code>kubectl set resources deploy/{app} --requests={cpu ? 'cpu=50m' : 'memory=128Mi --limits=memory=256Mi'}</code></details>
        <button className="btn primary" disabled={selected !== failure(lab)} onClick={() => {
          if (capacity(lab, b.w)) complete(true);
          else say('선언한 자원, 최신 이력의 Ready 수와 앱 응답을 다시 확인하세요.');
        }}>자원과 배포 검증</button>
        <p role="status">{message}</p>
      </section>
      <Terminal b={b} act={a => { say(''); set(s => runAction(s, a)); }} chips={[...lab.queries.slice(0, 4),
        ...(cpu ? ['kubectl describe node worker-1'] : ['kubectl top pods', 'kubectl get pods -o wide'])]} />
    </div>}
  </>;
}

export function VolumeMap({ value: r }: { value: Disk }) {
  const file = (v: string | null) => !r.bound ? '미확인' : v == null ? '파일 없음' : v.slice(0, 72) || '빈 파일';
  return <section className="ac-box" aria-label="볼륨 연결">
    <h2>Pod <span data-writer={r.pod}>{r.pod ?? '대기'}</span> · UID {r.uid?.slice(0, 8) ?? '미확인'}</h2>
    <div className="revision-grid">
      <article className="active">
        <b>/data → PVC {r.claim} · {r.phase ?? '미확인'} → PV</b>
        <p>{r.volume ?? '미연결'}</p>
        <p>PV 회수 정책 · {r.policy ?? '미확인'}</p>
        <p>note · <code>{file(r.note)}</code></p>
      </article>
      <article>
        <b>/scratch → emptyDir</b>
        <p>Pod가 유지되는 동안 쓰는 임시 공간</p>
        <p>note · <code>{file(r.temp)}</code></p>
      </article>
    </div>
  </section>;
}
function Volumes({ finish }: { finish: Finish }) {
  const [b, set] = useState(startDisk);
  const [initial] = useState(() => disk(b.w));
  const [saved, record] = useState<Disk>();
  const [message, say] = useState('');
  const [answer, choose] = useState(-1);
  const [done, complete] = useState(false);
  const now = disk(b.w);
  const verify = () => {
    if (!saved) {
      if (!written(initial, now)) return say('처음의 Pod와 볼륨을 유지하고 두 파일에 똑같은 내용을 쓰세요.');
      say('');
      record(now);
    } else {
      if (!survived(saved, now)) return say('새 UID, 원래의 PVC·PV와 파일 내용, 임시 파일 유무를 확인하세요.');
      complete(true);
      finish('practice');
    }
  };
  return <>
    <p>저장소 요청인 PVC와 실제 볼륨을 나타내는 PV가 Bound로 연결됐는지 확인하세요. 같은 볼륨을 새 Pod가 다시 마운트하면 기존 파일을 읽을 수 있습니다. PVC를 삭제하지 마세요.</p>
    <VolumeMap value={now} />
    {done && saved ? <>
      <section className="ac-box" role="status">
        <h2>✓ 교체 후 파일 검증 완료</h2>
        <p>Pod UID {saved.uid?.slice(0, 8)} → {now.uid?.slice(0, 8)} · 같은 PVC와 PV에서 note를 다시 읽었습니다. 새 emptyDir에는 note가 없습니다.</p>
        <p>이번 PV의 회수 정책은 {now.policy}입니다. Delete를 지원하는 드라이버에서는 PVC 삭제 후 실제 저장소까지 삭제될 수 있습니다. Retain도 백업을 대신하지 않습니다.</p>
      </section>
      <Speak question="배치 전 장애와 실행 중 종료를 무엇으로 구별했나요? Pod 교체와 PVC 삭제는 데이터에 어떤 차이를 만들까요?" />
    </> : <div className="ac-work">
      <section className="ac-box">
        <h2>{saved ? '2 · Pod만 교체' : '1 · 두 경로에 쓰기'}</h2>
        {saved ? <>
          <p>{saved.pod}만 삭제하고 15초를 진행하세요. 원래 파일을 새 Pod에서 읽어 보세요. PVC까지 지운다면 어떤가요?</p>
          {['같은 이름이면 반드시 보존된다', '회수 정책과 백업을 먼저 확인한다'].map((x, i) =>
            <button className="btn" key={x} aria-pressed={answer === i} onClick={() => choose(i)}>{x}</button>)}
          {answer === 0 && <p>PV의 persistentVolumeReclaimPolicy와 연결된 볼륨의 UID를 읽어 보세요.</p>}
          <details className="route-answer"><summary>삭제 문법</summary><code>kubectl delete pod {saved.pod}</code></details>
        </> : <>
          <p>/data/note와 /scratch/note에 같은 연습 문구를 쓰세요. 개인정보는 입력하지 마세요.</p>
          <details className="route-answer"><summary>쓰기 문법</summary>{['data', 'scratch'].map(dir =>
            <Example key={dir} line={`kubectl exec ${now.pod} -- sh -c 'echo cube > /${dir}/note'`} />)}</details>
        </>}
        <button className="btn primary" disabled={!!saved && answer !== 1} onClick={verify}>{saved ? '교체 후 검증' : '파일 기록 확인'}</button>
        <p role="status">{message}</p>
      </section>
      <Terminal b={b} act={a => { say(''); set(s => runAction(s, a)); }} chips={diskCommands(now)} />
    </div>}
  </>;
}
