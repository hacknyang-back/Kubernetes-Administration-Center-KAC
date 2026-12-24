// The first screen: the cluster as a living map with the diagnosis on it. #/topology is the same map with the request trace opened.
// Objects are real (/api/network); the trace is computed from them (/api/trace), never captured.
import { useEffect, useMemo, useState } from 'react';
import { Server, Route, Play, RotateCcw, ExternalLink, Share2, School, Wrench, ListTree } from 'lucide-react';
import { useApp, useFetch, useSlowly } from '../lib/state.tsx';
import { api, post } from '../lib/api.ts';
import { Card, ErrorBox, Loading, Health, Src, SourceLegend, Learn, Unread } from '../components/ui.tsx';
import { ClusterMap, MapLegend } from '../components/ClusterMap.tsx';
import { CubeSay } from '../components/Cube.tsx';
import { mapOfNetwork, placeProblems, sayMap, type MapPod } from '../../../../packages/core/cluster-map.ts';
import { lessonForRule } from '../../../../packages/core/lessons.ts';
import { KINDS } from '../../../../packages/core/kinds.ts';

type NetPod = { name: string; namespace: string; node: string | null; status: string; health: string; role: string; owner: string | null; restarts: number; ips: { value: string[] }; hostNetwork: boolean; ingressIsolated: boolean; egressIsolated: boolean; policies: { value: string[] } };
const ROLE_LABEL: Record<string, string> = { 'control-plane': 'Control Plane 구성 요소', 'node-agent': '노드 에이전트', cni: 'CNI', dns: 'DNS', addon: '애드온', workload: '워크로드' };
const short = (n: string) => n.length > 22 ? n.slice(0, 10) + '…' + n.slice(-9) : n;
const hrefOf = (r: { kind: string; namespace?: string; name: string }) => { const k = KINDS.find((x) => x.kind === r.kind); return k ? `#/o/${k.group || 'core'}/${k.version}/${k.resource}/${r.namespace ?? '_'}/${encodeURIComponent(r.name)}` : null; };

export function MapPage({ q, tracing = false }: { q: URLSearchParams; tracing?: boolean }) {
  const app = useApp();
  const only = app.nsRefused && app.ns ? app.ns : ''; // an account of one namespace
  const { data, error, loading, at: readAt } = useFetch<any>(only ? `/network?namespace=${encodeURIComponent(only)}` : '/network', [], { gvr: 'core/v1/pods', namespace: only || undefined });
  const checked = useSlowly(readAt); // the rules read many lists: not again for every Pod that moves
  const { data: diag } = useFetch<any>(readAt ? `/diagnose${only ? `?namespace=${encodeURIComponent(only)}` : ''}` : null, [checked]);
  const [sel, setSel] = useState<string | null>(q.get('sel'));
  const [problems, setProblems] = useState(false); const [showSystem, setShowSystem] = useState(true); const [showIso, setShowIso] = useState(false);
  const [src, setSrc] = useState(q.get('src') ?? ''); const [svc, setSvc] = useState(q.get('svc') ?? '');
  const [ans, setAns] = useState<{ q: string; trace?: any; err?: any } | null>(null); const [hop, setHop] = useState(0);
  const { trace = null, err: terr = null } = ans?.q === `${src}>${svc}` ? ans : {}; // a result belongs to the Pod and Service it was computed for

  const pods: NetPod[] = data?.pods ?? [];
  const whole = useMemo(() => (data ? mapOfNetwork(data) : null), [data]);
  const model = useMemo(() => (whole && !showSystem ? { ...whole, pods: whole.pods.filter((p) => !p.system), services: whole.services.filter((s) => !s.system) } : whole), [whole, showSystem]);
  const found = useMemo(() => (whole ? placeProblems(whole, diag?.findings ?? []) : []), [whole, diag]);
  const todo = found.filter((p) => p.finding.severity !== 'info' && (!app.ns || p.finding.resource.namespace === app.ns || !p.finding.resource.namespace));
  const dim = (p: MapPod) => (!!app.ns && p.ns !== app.ns) || (problems && p.tone === 'ok');

  // trace playback
  useEffect(() => { if (!trace) return; setHop(0); const h = setInterval(() => setHop((i) => { if (i + 1 < trace.hops.length) return i + 1; clearInterval(h); return i; }), 1300); return () => clearInterval(h); }, [trace]);
  const runTrace = async (endpoint?: string) => {
    const q = `${src}>${svc}`; setAns((a) => (a?.trace ? a : null));
    try { const t = await api(`/trace?src=${encodeURIComponent(src)}&svc=${encodeURIComponent(svc)}${endpoint ? `&endpoint=${encodeURIComponent(endpoint)}` : ''}`); if (t.error) throw new Error(t.error); setAns({ q, trace: t }); }
    catch (err) { setAns({ q, err }); }
  };
  useEffect(() => { if (data && q.get('src') && q.get('svc')) runTrace(); }, [!!data]);

  const key = sel?.slice(sel.indexOf(':') + 1);
  const selSvc = sel?.startsWith('svc:') ? data?.services.find((s: any) => `${s.namespace}/${s.name}` === key) : null;
  const selPod = sel?.startsWith('pod:') ? pods.find((p) => `${p.namespace}/${p.name}` === key) : null;
  const selNode = sel?.startsWith('node:') ? data?.nodes.find((n: any) => n.name === key) : null;
  const here = found.filter((p) => sel && (p.at === sel || (selPod && p.finding.resource.kind !== 'Pod' && p.finding.resource.namespace === selPod.namespace && whole!.pods.find((x) => x.id === key)?.app === p.finding.resource.name)));

  return (
    <div className="page wide">
      <div className="page-head map-head"><div className="title"><h1>{tracing ? '요청 따라가기' : '클러스터 지도'}</h1>{tracing && <p>Pod에서 Service로 보낸 요청이 어디를 거치는지, 실제 객체로 계산해 지도 위에 그립니다.</p>}</div>{whole && !tracing && <CubeSay {...sayMap(whole)} />}</div>
      <ErrorBox error={error} what="네트워크 정보" />{loading && !data && <Loading />}
      {data && model && <>
        <Unread lists={data.unavailable} />
        <div className="topo-layout">
          <div className="topo">
            <div className="topo-bar">
              <MapLegend iso={showIso} />
              <span className="grow" />
              <label className="check"><input type="checkbox" checked={problems} onChange={(e) => setProblems(e.target.checked)} />문제만 또렷하게</label>
              <label className="check"><input type="checkbox" checked={showIso} onChange={(e) => setShowIso(e.target.checked)} />NetworkPolicy 표시</label>
              <label className="check"><input type="checkbox" checked={showSystem} onChange={(e) => setShowSystem(e.target.checked)} />시스템 Pod 표시</label>
            </div>
            <ClusterMap model={model} problems={todo} sel={sel} onSel={setSel} dim={dim} showIso={showIso} trace={trace ? { hops: trace.hops, hop } : null} />
            {app.ns && <p className="small muted" style={{ margin: 0 }}>네임스페이스 <b>{app.ns}</b> 밖의 Pod는 흐리게 그렸습니다.</p>}
          </div>

          <div className="stack">
            {tracing && <Card title={<div className="row"><Route size={16} /><h3>트래픽 따라가기</h3><Src s="derived" /></div>}>
              <label className="f small">출발 Pod<select className="input mono" value={src} onChange={(e) => setSrc(e.target.value)}><option value="">선택…</option>{pods.filter((p) => p.ips.value.length).map((p) => <option key={p.namespace + p.name} value={`${p.namespace}/${p.name}`}>{p.namespace}/{p.name}</option>)}</select></label>
              <label className="f small">대상 Service<select className="input mono" value={svc} onChange={(e) => setSvc(e.target.value)}><option value="">선택…</option>{(data.services ?? []).map((s: any) => <option key={s.namespace + s.name} value={`${s.namespace}/${s.name}`}>{s.namespace}/{s.name}</option>)}</select></label>
              <div className="row" style={{ marginTop: 6 }}><button className="btn primary sm" disabled={!src || !svc} onClick={() => runTrace()}><Play />따라가기</button>{trace && <button className="btn sm" onClick={() => setHop(0)}><RotateCcw />다시</button>}</div>
              <ErrorBox error={terr} what="경로 계산" />
              {trace && <>
                <div className={`alert ${trace.result === 'ok' ? 'ok' : 'warn'}`} style={{ marginTop: 8 }}><div className="small"><b>{({ ok: '도달 가능 (스펙 기준)', 'no-endpoints': 'Ready 엔드포인트 없음', 'policy-denied': 'NetworkPolicy가 차단', 'dns-blocked': 'DNS 질의가 차단됨', 'external-name': '외부 이름(CNAME)', 'not-found': '대상 없음', unknown: Object.keys(data.unavailable ?? {}).length ? '미확인 (unknown) — 읽지 못한 목록이 있음' : '미확인 (unknown) — 확인하지 못한 단계가 있음' } as any)[trace.result]}</b></div></div>
                <ol className="hops">{trace.hops.map((h: any, i: number) => <li key={h.id} className={`${i === hop ? 'cur' : ''} ${i > hop ? 'future' : ''} ${h.ok === false ? 'bad' : ''}`} onClick={() => setHop(i)}><div className="row"><b>{i + 1}. {h.title}</b><Src s={h.source} /></div><div className="small">{h.detail}</div></li>)}</ol>
                {trace.endpoints?.length > 1 && <div className="small">다른 엔드포인트로: {trace.endpoints.filter((e: any) => e.ready).map((e: any) => <button key={e.pod} className={`chip ${e.pod === trace.chosen ? 'on' : ''}`} onClick={() => runTrace(e.pod)}>{short(e.pod)}{e.sameNode ? ' (같은 노드)' : ''}{e.verdict && !e.verdict.allowed ? ' ⛔' : ''}</button>)}</div>}
                <div className="small muted" style={{ marginTop: 6 }}>패킷 캡처가 아니라 실제 객체(EndpointSlice, NetworkPolicy, kube-proxy 설정)로 계산한 경로입니다. CNI가 NetworkPolicy를 적용하지 않으면 차단되지 않을 수 있습니다.</div>
                {trace.port?.protocol === 'TCP' && <Measure key={`${src}>${svc}`} src={src} svc={svc} port={trace.port.port} predicted={trace.result} />}
              </>}
            </Card>}
            {here.length > 0 && <Card className="fix" title={<div className="row"><Wrench size={16} /><h3>무엇이 문제인가요</h3></div>}>{here.slice(0, 3).map((p, i) => <Problem key={i} f={p.finding} />)}</Card>}
            {selPod && <Card title={<div className="row"><h3 className="mono">{short(selPod.name)}</h3><Health h={selPod.health}>{selPod.status}</Health></div>}>
              <div className="kv"><dt>네임스페이스</dt><dd>{selPod.namespace}</dd><dt>역할</dt><dd>{ROLE_LABEL[selPod.role]} <Src s="derived" title="라벨·이름으로 분류" /></dd><dt>노드</dt><dd className="mono">{selPod.node ?? '—'}</dd><dt>Pod IP</dt><dd className="mono">{selPod.ips.value.join(', ') || '—'}{selPod.hostNetwork ? ' (hostNetwork)' : ''}</dd><dt>소유자</dt><dd className="mono small">{selPod.owner ?? '없음'}</dd><dt>재시작</dt><dd>{selPod.restarts}</dd><dt>NetworkPolicy</dt><dd className="small">{(selPod.policies as any).source === 'unknown' ? '미확인 (unknown) — 정책 목록을 읽지 못함' : selPod.policies.value.join(', ') || '선택하는 정책 없음 (모든 트래픽 허용)'}</dd></div>
              <div className="row" style={{ marginTop: 8 }}>
                <a className="btn sm" href={`#/o/core/v1/pods/${selPod.namespace}/${selPod.name}`}><ExternalLink />상세</a>
                <a className="btn sm" href={`#/graph?focus=${encodeURIComponent(`Pod/${selPod.namespace}/${selPod.name}`)}`}><Share2 />관계도</a>
                {tracing ? <button className="btn sm" onClick={() => setSrc(`${selPod.namespace}/${selPod.name}`)}><Route />여기서 출발</button> : <a className="btn sm" href={`#/topology?src=${encodeURIComponent(`${selPod.namespace}/${selPod.name}`)}`}><Route />여기서 요청 보내기</a>}
              </div>
            </Card>}
            {selSvc && <Card title={<div className="row"><h3 className="mono">{selSvc.name}</h3><span className="small">{selSvc.type}</span></div>}>
              <div className="kv"><dt>ClusterIP</dt><dd className="mono">{selSvc.clusterIPs.value.join(', ') || 'None (Headless)'}</dd><dt>포트</dt><dd className="mono small">{selSvc.ports.map((p: any) => `${p.port}→${p.targetPort}${p.nodePort ? ` (NodePort ${p.nodePort})` : ''}/${p.protocol}`).join(', ')}</dd><dt>DNS</dt><dd className="mono small">{selSvc.dns.value}</dd><dt>selector</dt><dd className="mono small">{selSvc.selector ? Object.entries(selSvc.selector).map(([k, v]) => `${k}=${v}`).join(',') : '없음 (수동 EndpointSlice)'}</dd></div>
              <p className="small">그림의 선: 실선 = ready 엔드포인트, 점선 = not ready <Src s="observed" /></p>
              <div className="row"><a className="btn sm" href={`#/o/core/v1/services/${selSvc.namespace}/${selSvc.name}`}><ExternalLink />상세</a>{tracing ? <button className="btn sm" onClick={() => setSvc(`${selSvc.namespace}/${selSvc.name}`)}><Route />목적지로</button> : <a className="btn sm" href={`#/topology?svc=${encodeURIComponent(`${selSvc.namespace}/${selSvc.name}`)}`}><Route />여기로 요청 보내기</a>}</div>
            </Card>}
            {selNode && <Card title={<div className="row"><Server size={16} /><h3 className="mono">{selNode.name}</h3><Health h={selNode.ready ? 'ok' : 'err'}>{selNode.ready ? 'Ready' : 'NotReady'}</Health></div>}>
              <div className="kv"><dt>역할</dt><dd>{selNode.roles.join(', ') || '역할 라벨 없음'}</dd><dt>새 Pod</dt><dd>{selNode.unschedulable ? '받지 않음 (cordon)' : '받음'}</dd><dt>주소</dt><dd className="mono">{selNode.internalIP.value.join(', ') || '—'}</dd><dt>Pod CIDR</dt><dd className="mono">{selNode.podCIDRs.value.join(', ') || '미확인'}</dd><dt>Pod</dt><dd>{selNode.podCount}개</dd></div>
              <p className="small" style={{ marginTop: 8 }}><b>kubelet</b>은 Pod가 아니라 노드의 프로세스라 지도에 큐브로 나오지 않습니다. Ready 상태로 간접 확인합니다. <Src s="derived" /></p>
              <a className="btn sm" href={`#/o/core/v1/nodes/_/${encodeURIComponent(selNode.name)}`}><ExternalLink />상세</a>
            </Card>}
            {!sel && !tracing && <Card className="fix" title={<div className="row"><Wrench size={16} /><h3>지금 고칠 것 {todo.length ? <span className="badge h-err">{todo.length}</span> : null}</h3></div>}>
              {!diag ? <p className="muted small">진단 규칙을 돌리는 중…</p> : !todo.length ? <p>발견된 문제가 없습니다{Object.keys(diag.unavailable ?? {}).length ? ' (일부 목록은 읽지 못했습니다)' : ''}. 배움터에서 일부러 고장을 내 볼까요?</p>
                : <ul className="todo">{todo.slice(0, 8).map((p, i) => <li key={i}><button onClick={() => (p.at ? setSel(p.at) : (location.hash = hrefOf(p.finding.resource) ?? '#/diagnose'))}><Health h={p.finding.severity}>{p.finding.severity === 'err' ? '오류' : '주의'}</Health><span><b>{p.finding.title}</b><small className="mono">{p.finding.resource.kind} {p.finding.resource.name}</small></span></button></li>)}</ul>}
              <div className="row" style={{ marginTop: 8 }}>{todo.length > 0 && <a className="btn sm" href="#/diagnose"><ListTree />근거까지 모두 보기</a>}<a className="btn sm" href="#/learn"><School />배움터</a></div>
            </Card>}
            <Learn refs={['k8s-arch', 'k8s-components', 'k8s-virtual-ips', 'k8s-network-plugins']}>Control Plane 구성 요소(API Server, etcd, Scheduler, Controller Manager)는 kubeadm에서 static Pod로 보이지만 관리형 클러스터에서는 보이지 않을 수 있습니다. Service는 실제 장치가 아니라 노드마다 깔린 <b>규칙</b>이라, 문으로 그렸습니다. {data.serviceCIDRs?.length ? <>Service 주소 범위는 <code>{data.serviceCIDRs.join(', ')}</code>입니다 <Src s="observed" />.</> : 'Service 주소 범위(CIDR)는 미확인입니다.'}</Learn>
            <SourceLegend />
          </div>
        </div>
      </>}
    </div>
  );
}

/** One finding beside the map: what, why, and where to go next. */
function Problem({ f }: { f: any }) {
  const lesson = lessonForRule(f.rule, `${f.summary} ${f.evidence.map((e: any) => e.text ?? '').join(' ')}`), href = hrefOf(f.resource);
  return <div className="problem"><div className="row"><Health h={f.severity}>{{ err: '오류', warn: '주의', info: '정보' }[f.severity as 'err']}</Health><b>{f.title}</b></div><p className="small">{f.summary}</p>
    {f.evidence[0] && <p className="small mono ev1">{f.evidence[0].text}</p>}
    <div className="row">{href && <a className="btn sm" href={href}><ExternalLink />{f.resource.kind} 열기</a>}<a className="btn sm" href="#/diagnose"><ListTree />근거 모두</a>{lesson && <a className="btn sm" href={`#/learn/${lesson.id}`}><School />연습해 보기</a>}</div></div>;
}

/** Spec-based prediction next to an actual TCP attempt from the source pod (pods/exec, admin mode). */
function Measure({ src, svc, port, predicted }: { src: string; svc: string; port: number; predicted: string }) {
  const app = useApp(); const [r, setR] = useState<any>(null); const [err, setErr] = useState<any>(null); const [busy, setBusy] = useState(false);
  const [ns, name] = src.split('/'); const [sns, sname] = svc.split('/');
  const run = async () => { setBusy(true); setErr(null); try { setR(await post('/netcheck', { src: { namespace: ns, name }, host: `${sname}.${sns}.svc.cluster.local`, port })); } catch (e) { setErr(e); } setBusy(false); };
  const agree = r && ((r.result === 'open') === (predicted === 'ok'));
  return (
    <div className="measure">
      <div className="row"><button className="btn sm" disabled={busy || app.session?.mode !== 'admin'} onClick={run} title={app.session?.mode !== 'admin' ? '관리 모드에서 사용할 수 있습니다 (Pod 안에서 명령 실행)' : ''}>{busy ? '측정 중…' : '실제로 연결해 보기'}</button><Src s="observed" /><span className="small muted">{app.session?.mode === 'admin' ? `${name} 안에서 ${sname}:${port}로 TCP 연결 시도` : '관리 모드 필요'}</span></div>
      <ErrorBox error={err} what="연결 검사" />
      {r && <div className={`alert ${r.result === 'open' ? 'ok' : r.result === 'closed' ? 'err' : 'warn'}`}><div className="small">
        <b>{({ open: '실측: 연결됨', closed: '실측: 연결 실패', 'no-tool': '실측 불가: 검사 도구 없음', 'exec-failed': '실측 불가: 실행 실패' } as any)[r.result]}</b> ({r.tool ?? '—'}, {r.ms}ms)
        {(r.result === 'open' || r.result === 'closed') && <div>{predicted === 'unknown' ? '예측이 미확인이라 비교하지 않습니다.' : agree ? '스펙 기준 예측과 일치합니다.' : '스펙 기준 예측과 다릅니다 — CNI가 정책을 적용하지 않거나(예측보다 열림), 대상이 포트에서 듣지 않거나 노드·CNI 문제(예측보다 닫힘)일 수 있습니다.'}</div>}
        {r.detail && <div className="muted">{r.detail}</div>}
      </div></div>}
    </div>
  );
}
