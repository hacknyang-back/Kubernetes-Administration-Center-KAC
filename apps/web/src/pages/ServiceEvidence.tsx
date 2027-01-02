import { useState } from 'react';
import { ArrowRight, Boxes, Cable, ListFilter, Radio, Server } from 'lucide-react';
import { finding, type Evidence } from '../../../../packages/core/academy.ts';

const unknown = '이 연습에서는 확인하지 못함';
const pairs = (labels: Record<string, string>) => Object.entries(labels).map(([k, v]) => `${k}=${v}`).join(', ') || '없음';
const listeners = (e: Evidence) => [...new Set(e.pods.flatMap(p => p.ports))].join(', ') || unknown;
export const response = (e: Evidence) => !e.response ? unknown : e.response.code ? `HTTP ${e.response.code}` :
  ({ refused: '연결 거절', timeout: '시간 초과', dns: '이름 해석 실패', reset: '연결 끊김' })[e.response.error!] ?? unknown;

function LabelRows({ e }: { e: Evidence }) {
  return <div className="ac-labels">
    <b>Service 조건</b><b>Pod 라벨</b><b>대조</b>
    {e.pods.flatMap(p => Object.entries(e.selector).map(([k, v]) => {
      const match = p.labels[k] === v;
      return <div className="ac-label-row" key={p.name + '/' + k}>
        <small>{p.name} · {p.phase ?? '?'} · Ready {p.ready ?? '?'}</small>
        <code>{k}={v}</code><code>{k}={p.labels[k] ?? '(키 없음)'}</code>
        <strong className={match ? 'ok' : 'no'}>{match ? '✓ 일치' : '× 불일치'}</strong>
      </div>;
    }))}
  </div>;
}

const path = [
  { title: 'Service 조건', icon: ListFilter, help: 'selector는 Pod를 고르는 조건입니다. Service 이름이 같아도 자동으로 연결되지는 않습니다.' },
  { title: 'Pod 라벨', icon: Boxes, help: '같은 네임스페이스(리소스가 속한 공간)에서 조건의 키와 값이 모두 맞아야 합니다. Running은 실행 단계이고 Ready는 요청을 받을 준비 상태입니다.' },
  { title: 'EndpointSlice', icon: Server, help: 'EndpointSlice는 연결 후보 목록입니다. 여러 목록에 같은 주소가 있으면 한 번만 셉니다. ready가 생략된 항목은 API 규칙에 따라 true로 읽습니다.' },
  { title: '대상 포트', icon: Cable, help: 'port는 요청이 들어오는 Service 입구, targetPort는 Pod로 보낼 목적지입니다. 앱이 실제로 듣는 번호는 연습 엔진의 실행 상태에서 읽습니다. containerPort 선언만으로는 알 수 없습니다.' },
  { title: '요청 결과', icon: Radio, help: '다른 앱의 준비된 Pod에서 Service의 80번 포트로 요청합니다. 연습 엔진이 같은 시점의 사본에서 계산한 응답입니다. 실제 네트워크는 확인하지 않았습니다.' },
];

export function ServiceEvidence({ e, initial = 0 }: { e: Evidence; initial?: number }) {
  const [active, setActive] = useState(initial);
  const s = e.slices;
  const values = [pairs(e.selector), `선택 ${e.selected}개`, s ? `준비 주소 ${s.ready.length}개` : '조회 불가',
    `${e.port ?? '?'} → ${e.targetPort ?? '?'}`, response(e)];
  const raw = [
    { 'spec.selector': e.selector },
    e.pods.map(p => ({ name: p.name, 'metadata.labels': p.labels, phase: p.phase, Ready: p.ready, podIP: p.ip })),
    s?.raw, { 'spec.ports[0]': { port: e.port, targetPort: e.targetPort }, listening: e.pods.map(p => ({ name: p.name, ports: p.ports })) },
    e.response,
  ];
  return <section aria-label="요청 경로" className="ac-evidence">
    <div className="ac-caption"><b>{e.ns} / {e.app}</b> · 연습 엔진 관찰 · {e.tick}초 시점</div>
    <div className="ac-path">{path.map(({ icon: Icon, title }, i) =>
      <button key={title} aria-pressed={active === i} onClick={() => setActive(i)}>
        <span><Icon size={15} /> {i + 1}. {title}</span><b>{values[i]}</b>
      </button>)}</div>
    <div className="ac-read">
      <h3>{path[active].title} · {values[active]}</h3>
      <p>{path[active].help}</p>
      {active <= 1 && <>
        <LabelRows e={e} />
        <p className="small">Deployment(배포 관리 객체)가 원하는 Pod {e.desired}개 · 해당 Pod 중 Ready {e.readyPods}개 · 다른 공간에서 조건과 일치해 제외한 Pod {e.elsewhere}개</p>
      </>}
      {active === 2 && (s ? <>
        <p>Slice {s.names.length}개 · 엔드포인트 {s.entries}개 · 준비된 주소 {s.ready.length}개</p>
        {s.raw.map(slice => <div key={slice.name}><code>{slice.name}</code>
          {slice.endpoints.length === 0 && ' · 목록이 비었습니다.'}
          {slice.endpoints.map((ep, i) => <p key={i}>{ep.addresses.join(', ')} · ready={String(ep.conditions.ready ?? '생략 → true')}</p>)}</div>)}
        {!s.names.length && '조회 성공 · 해당 Service의 Slice가 없습니다.'}
      </> : <p>Slice 조회 불가 · 주소 수를 알 수 없습니다.</p>)}
      {active === 3 && <p>port <b>{e.port}</b> → targetPort <b>{e.targetPort}</b> · 앱 수신 <b>{listeners(e)}</b></p>}
      {active === 4 && <p><code>{e.response?.from ?? '?'} → GET http://{e.app}/</code> · <b>{response(e)}</b></p>}
      {!e.supported && <p>일반적인 selector 기반 단일 포트 사례의 범위를 벗어났습니다. 자동 판정을 보류합니다.</p>}
      <div className="ac-tools">
        <details key={active}><summary>같은 시점의 원본 필드 보기</summary><pre>{JSON.stringify(raw[active], null, 2) ?? unknown}</pre></details>
        {active < 4 && <button className="btn sm" onClick={() => setActive(active + 1)}>다음 구간 <ArrowRight /></button>}
      </div>
    </div>
  </section>;
}

export function Comparison({ before, after }: { before: Evidence; after: Evidence }) {
  const [show, setShow] = useState<'before' | 'after' | null>(null);
  const rows = (e: Evidence) => [
    pairs(e.selector), e.pods.map(p => pairs(Object.fromEntries(Object.entries(p.labels)
      .filter(([k]) => k !== 'pod-template-hash' || k in e.selector)))).join(' · '), e.selected, `${e.readyPods} / ${e.desired}`,
    e.slices?.entries, e.slices?.ready.length, `${e.port} → ${e.targetPort} / ${listeners(e)}`, response(e),
  ];
  const a = rows(before), b = rows(after);
  return <section>
    <h2>같은 판의 전후 비교 · {before.ns} / {before.app}</h2>
    <table className="ac-table"><thead><tr><th>연습 엔진</th><th>관찰 {before.tick}초</th><th>재검사 {after.tick}초</th></tr></thead>
      <tbody>{['선택 조건', 'Pod 라벨', '선택된 Pod', 'Ready / 희망 수', '엔드포인트', '준비 주소', '입구 → 대상 / 수신', '요청'].map((k, i) =>
        <tr key={k}><th>{k}</th><td>{a[i]}</td><td>{a[i] === b[i] ? b[i] : <b>↳ {b[i]}</b>}</td></tr>)}</tbody></table>
    <div className="row">{(['before', 'after'] as const).map((which, i) =>
      <button key={which} className="btn sm" aria-pressed={show === which} onClick={() => setShow(show === which ? null : which)}>{i ? '재검사' : '관찰'} 근거</button>)}</div>
    {show && <ServiceEvidence key={show} e={show === 'before' ? before : after} />}
  </section>;
}

const explanations = {
  selection: '선택된 Pod가 없습니다. 같은 공간의 Pod 라벨과 selector의 값을 나란히 읽어 보세요.',
  readiness: '조건은 맞지만 준비된 주소가 없습니다. Pod의 Ready 조건과 준비 검사(readinessProbe)를 확인하세요.',
  port: '준비된 주소가 있어도 요청이 거절됩니다. targetPort와 앱 수신 번호를 비교하세요.',
  responded: '이 요청은 응답을 받았습니다. 모든 경로가 정상이라는 뜻은 아닙니다.',
  unknown: '이 자료만으로 원인을 좁힐 수 없습니다. Service와 Pod, 주소 목록을 다시 확인하세요.',
};
export const explain = (e: Evidence | null) => explanations[finding(e)];
