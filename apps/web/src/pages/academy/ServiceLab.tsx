import { Example } from './Teaching.tsx';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowRight } from 'lucide-react';
import { observe, type Evidence } from '../../../../../packages/core/academy.ts';
import { checkRoute, criteria, diagnosis, examples, faults, mix, probeOf, routeLab, routeQueries, type Fault, type RouteLab } from '../../../../../packages/core/academy/service-lab.ts';
import { current, issue, retire } from '../../lib/routing-attempt.ts';
import { Comparison, response, ServiceEvidence } from '../ServiceEvidence.tsx';
import { Study, Terminal, runAction, Speak, type Finish } from './Study.tsx';

export function ServiceLab() {
  return <Study id="routing">{finish => <Rounds finish={finish} />}</Study>;
}
function Rounds({ finish }: { finish: Finish }) {
  const [plan, setPlan] = useState<{ lab: RouteLab; rest: Fault[]; review: boolean }>();
  const start = (seed: number, [fault, ...rest]: Fault[]) => setPlan({ lab: routeLab(seed, fault), rest, review: false });
  const practice = () => {
    const seed = 1 + Math.floor(Math.random() * 9999);
    start(seed, mix(seed));
  };
  const assess = () => {
    const { seed, review } = issue();
    setPlan({ lab: routeLab(seed), rest: [], review });
  };
  if (!plan) return <div className="ac-intro">
    <section className="ac-scene">
      <h2>요청은 어디로 가나요?</h2>
      <div className="ac-signal"><b>viewer</b>이름으로 요청하는 Pod<b>Service :80</b>준비된 대상 주소 선택<b>Pod IP</b>targetPort에서 앱에 연결</div>
      <p>selector가 고른 Pod와 준비된 주소를 구분하세요. readinessProbe는 요청과 별도로 앱의 준비 상태를 확인합니다. 주소가 있어도 앱이 포트를 열지 않으면 요청이 실패합니다.</p>
    </section>
    <section className="ac-box">
      <h2>세 사례를 섞어 풀기</h2>
      <p>판마다 한 곳씩 고장 났습니다. 구간을 눌러 근거를 찾고 연습 터미널로 고쳐 보세요. DNS와 네트워크 정책은 별도 주제입니다.</p>
      <button className="btn primary" onClick={practice}>세 판 연습 시작</button>
      <h2>독립 재평가</h2>
      <p>기존 CKA 풀이를 봤어도 도전할 수 있습니다. 새 이름과 조건에서 두 원인을 찾아 함께 복구하세요. 이번 풀이를 열면 이 판은 복습입니다. 새 판을 열면 이전 판의 독립 확인은 끝납니다.</p>
      <button className="btn" onClick={assess}>새 조건으로 독립 재평가</button>
    </section>
  </div>;
  return <Case key={plan.lab.target.round} {...plan} finish={finish} assess={assess}
    advance={() => start(plan.lab.seed + 1, plan.rest)} />;
}

function probeText(p: ReturnType<typeof probeOf>) {
  if (!p.port) return 'HTTP 검사 설정 없음';
  return ':' + p.port + (p.path ?? '/') + ' · ' + (p.status ? 'HTTP ' + p.status : p.pod ? '응답 없음' : '미확인');
}
function Flow({ e, probe }: { e: Evidence; probe: ReturnType<typeof probeOf> }) {
  const cells = [
    ['요청 Pod', e.response?.from ?? '미확인'], ['Service', e.app + ':' + (e.port ?? '?')],
    ['준비 주소', (e.slices?.ready.length ?? '?') + '개 / 선택 ' + e.selected + '개'],
    ['Pod 전달 → 앱 수신', (e.targetPort ?? '?') + ' → ' + ([...new Set(e.pods.flatMap(p => p.ports))].join(', ') || '?')],
    ['GET /', response(e)],
  ];
  return <div className="service-flow" aria-label="현재 Service 접근 경로">
    {cells.map(([k, v], i) => <div key={k}><small>{k}</small><b>{v}</b>{i < 4 && <ArrowRight size={16} />}</div>)}
    <p>별도 준비 검사 · {probe.pod ?? '새 Pod 대기'} · <code>{probeText(probe)}</code></p>
  </div>;
}
const why = {
  selector: 'selector의 키와 값이 모두 일치해야 주소 목록에 들어갑니다. 한 조건을 지우면 다른 버전까지 선택할 수 있습니다.',
  readiness: '실행 중인 앱도 준비 검사가 잘못된 경로나 포트를 확인하면 Ready가 되지 않습니다. 준비 검사 자체를 없애면 고장을 숨기게 됩니다.',
  targetPort: '주소가 준비돼도 Service의 targetPort와 앱 수신 번호가 다르면 요청을 받지 못합니다. Service의 입구는 그대로 유지하세요.',
};
function watchAttempts(refresh: () => void) {
  window.addEventListener('storage', refresh);
  return () => window.removeEventListener('storage', refresh);
}
function Case({ lab, rest, review, advance, assess, finish }: { lab: RouteLab; rest: Fault[]; review: boolean;
  advance: () => void; assess: () => void; finish: Finish }) {
  const [b, set] = useState(lab.bench);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const [picks, pick] = useState<Fault[]>([]);
  const [shown, show] = useState(false);
  const [mark, result] = useState<ReturnType<typeof checkRoute>>();
  const [passed, complete] = useState('');
  const { before, target, practice } = lab;
  const now = observe(b.w, target), count = practice ? 1 : 2;
  const eligible = useSyncExternalStore(watchAttempts, () => !practice && !review && !shown && current(lab.seed));
  const verify = () => {
    const check = checkRoute(lab, b.w);
    result(check);
    if (!check.ok || !diagnosis(lab, picks)) return;
    const independent = !practice && !shown && !review && current(lab.seed);
    complete(practice ? rest.length ? '한 판 복구' : '세 판 연습 성공' : independent ? '새 조건 독립 확인 통과' : '복습 완료');
    if (independent) finish('independent');
    else if (practice && !rest.length) finish('practice');
  };
  if (passed && mark?.after) return <>
    <section className="ac-box" role="status">
      <h2>✓ {passed}</h2>
      {lab.causes.map(c => <p key={c}><b>{c}</b> · {why[c]}</p>)}
      <p>준비 검사 전후 · <code>{probeText(lab.probe)}</code> → <code>{probeText(probeOf(b.w, target))}</code></p>
      <p>원래 앱과 요청자를 유지하고 모든 준비 주소와 HTTP 요청을 확인했습니다. 사본의 이후 5초도 통과했습니다.</p>
      {rest.length ? <button className="btn primary" onClick={advance}>다음 장애 진단</button> :
        <button className="btn primary" onClick={assess}>새 조건으로 독립 재평가</button>}
    </section>
    <Comparison before={before} after={mark.after} />
    <Speak question="요청이 거절됐을 때 준비 주소가 0개인 경우와 2개인 경우에 각각 무엇부터 확인하겠어요?" />
  </>;
  return <>
    <div className="ac-tools"><h2 tabIndex={-1} ref={heading}>{practice ? '섞어 풀기 ' + (3 - rest.length) + ' / 3' : eligible ? '독립 재평가 진행 중' : '이번 판은 복습'} · {target.ns}</h2>
      {!practice && <button className="btn sm" onClick={assess}>이 판을 버리고 새 조건 받기</button>}
    </div>
    {!practice && !eligible && <p role="status">{review ? '출제 번호를 읽거나 저장하지 못했습니다. 브라우저 저장소를 확인한 뒤 새 판을 여세요.' :
      shown ? '풀이를 열었습니다. 독립 확인은 새 판에서 진행하세요.' : '출제 번호를 확인할 수 없거나 더 최근에 연 판이 있습니다. 독립 확인은 새 판에서 진행하세요.'}</p>}
    <p>요구사항 · 원래 요청자, Service 80번, Deployment와 앱 설정, 복제 {lab.replicas}개를 유지하세요. 두 라벨을 모두 선택하고 앱 수신 포트의 <code>{lab.path}</code>로 준비 상태를 검사해야 합니다.</p>
    {now ? <>
      <Flow e={now} probe={probeOf(b.w, target)} />
      <ServiceEvidence e={now} initial={2} />
    </> : <p role="alert">대상 객체를 찾지 못했습니다. 처음부터 시작하세요.</p>}
    <div className="ac-work">
      <section className="ac-box">
        <h2>처음의 원인 {count}개를 선택하세요</h2>
        <div className="row">{faults.map(c => <button className="btn" key={c} aria-pressed={picks.includes(c)} onClick={() => {
          result(undefined);
          pick(picks.includes(c) ? picks.filter(x => x !== c) : [...picks, c]);
        }}>{c}</button>)}</div>
        <details><summary>수정 전의 근거 다시 보기</summary>
          <p>준비 검사 · {probeText(lab.probe)}</p>
          <ServiceEvidence e={before} />
        </details>
        <p>터미널에서 직접 수정하고 15초씩 진행하세요. 준비 검사를 바꾸면 Pod가 교체됩니다. 현재와 사본의 이후 5초를 검사합니다.</p>
        <details><summary>해설 없이 편집할 필드 찾기</summary>
          <p>Service의 spec.selector와 spec.ports[0].targetPort를 확인하세요. Deployment에서 spec.template.spec.containers[0].readinessProbe.httpGet의 path와 port를 대조하세요.</p>
          <p>편집기를 열려면 <code>kubectl edit svc {target.app}</code> 또는 <code>kubectl edit deploy {target.app}</code>를 입력하세요.</p>
        </details>
        <button className="btn primary" disabled={picks.length !== count} onClick={verify}>원인과 복구 상태 검증</button>
        {mark && <div role="status">
          {!diagnosis(lab, picks) && <p>선택한 원인과 첫 관찰이 다릅니다. 구간별 원본 필드를 다시 읽어 보세요.</p>}
          {criteria.map((c, i) => <p key={c}>{mark.rows[i] ? '✓' : '미충족'} · {c}</p>)}
        </div>}
        <button className="btn sm example-toggle" aria-expanded={shown} disabled={shown} onClick={() => {
          if (!practice) retire(lab.seed);
          show(true);
        }}>{practice ? '수정 예시 보기' : '해설 열기 · 이 판은 복습'}</button>
        {shown && <div className="route-answer">{lab.causes.map((c, i) =>
          <div key={c}><p>{why[c]}</p><Example line={examples(lab)[i]} /></div>)}</div>}
      </section>
      <Terminal b={b} act={a => { result(undefined); set(s => runAction(s, a)); }} chips={routeQueries(target)} />
    </div>
  </>;
}
