// Every resource detail page shares one structure (master prompt §7):
// 상태 요약 → 관계도 → 이벤트 → YAML/Diff → 작업 → kubectl → 개념 → 진단
import { lessonsForKind } from '../../../../packages/core/lesson-links.ts';
import { useEffect, useState } from 'react';
import YAML from 'yaml';
import { RefreshCw, Pencil, Eye, Trash2, Save, Radio, ArrowLeft } from 'lucide-react';
import { useApp, useFetch, useSlowly } from '../lib/state.tsx';
import { seenIn, useRunner } from '../lib/run.tsx';
import { Card, ErrorBox, Loading, Kubectl, Learn, Refs, Health, Diff, ActionButton, Modal, Src, Unread, fmtTime, age, Empty, BusyButton, DocStatus } from '../components/ui.tsx';
import { RelationGraph } from '../components/Graph.tsx';
import { PodSummary, NodeSummary, WorkloadSummary, SecretSummary, ConfigMapSummary, NamespaceSummary, PvcSummary, GenericSummary } from '../components/Summaries.tsx';
import { ServiceNet, PolicySummary } from './Network.tsx';
import { FindingCard } from './Diagnose.tsx';
import { KINDS } from '../../../../packages/core/kinds.ts';
import { nid } from '../../../../packages/core/graph.ts';
import { kubectlFor } from '../../../../packages/core/kubectl.ts';

const SUMMARY: Record<string, any> = { Pod: PodSummary, Node: NodeSummary, Deployment: WorkloadSummary, StatefulSet: WorkloadSummary, DaemonSet: WorkloadSummary, ReplicaSet: WorkloadSummary, Job: WorkloadSummary, CronJob: WorkloadSummary, Secret: SecretSummary, ConfigMap: ConfigMapSummary, Namespace: NamespaceSummary, PersistentVolumeClaim: PvcSummary, Service: ServiceNet, NetworkPolicy: PolicySummary };
const SECTIONS = [['summary', '상태 요약'], ['relations', '관계도'], ['events', '이벤트'], ['yaml', 'YAML / Diff'], ['actions', '작업'], ['kubectl', 'kubectl'], ['concept', '개념'], ['diagnosis', '진단']];

export function ResourceDetail({ gvr, ns, name }: { gvr: string; ns: string; name: string }) {
  const app = useApp(); const run = useRunner();
  const [g, , res] = gvr.split('/'); const group = g === 'core' ? '' : g;
  const kd = KINDS.find((k) => k.group === group && k.resource === res);
  const q = `/object?gvr=${encodeURIComponent(gvr)}${ns ? `&namespace=${encodeURIComponent(ns)}` : ''}&name=${encodeURIComponent(name)}`;
  const { data, at, error, loading, refresh, live } = useFetch<any>(q, [], { gvr, namespace: ns || undefined });
  const o = data?.object; const kind = data?.resource?.kind ?? kd?.kind ?? res;
  const id = nid(kind, ns || undefined, name);
  const rv = useSlowly<string | undefined>(o?.metadata.resourceVersion); // both read every list of the namespace: only once the object is there, then not for every change of it
  const graph = useFetch<any>(rv ? `/graph?${ns ? `namespace=${encodeURIComponent(ns)}&` : ''}focus=${encodeURIComponent(id)}&depth=2` : null, [rv]);
  const diag = useFetch<any>(rv ? `/diagnose${ns ? `?namespace=${encodeURIComponent(ns)}` : ''}` : null, [rv]);
  const [again, setAgain] = useState(0); const refreshAll = () => { refresh(); graph.refresh(); diag.refresh(); setAgain((n) => n + 1); }; // asked for by the user: not slowed down
  const findings = (diag.data?.findings ?? []).filter((f: any) => f.resource.kind === kind && f.resource.name === name && (f.resource.namespace ?? '') === ns);
  const Summary = Object.hasOwn(SUMMARY, kind) ? SUMMARY[kind] : GenericSummary;
  const [del, setDel] = useState(false);
  useEffect(() => { app.setObjNs(ns); return () => app.setObjNs(''); }, [ns]);

  if (error && !o) return <div className="page"><a href={`#/r/${gvr}`} className="row small"><ArrowLeft size={14} />목록</a><ErrorBox error={error} what={`${kind} ${name}`} /></div>;
  if (!o) return loading ? <div className="page"><Loading /></div> : null;
  const sysNs = ['kube-system', 'kube-public', 'kube-node-lease'].includes(ns);

  return (
    <div className="page">
      <a href={`#/r/${gvr}`} className="row small" style={{ marginBottom: 6 }}><ArrowLeft size={14} />{kind} 목록</a>
      <div className="page-head">
        <div className="title"><h1 className="row">{kind} <span className="mono">{name}</span></h1>
          <p className="row">{ns && <span className="chip">ns: {ns}</span>}<span className="small">생성 {age(o.metadata.creationTimestamp)} 전 · resourceVersion {o.metadata.resourceVersion}</span>{o.metadata.ownerReferences?.map((r: any) => <span key={r.uid} className="chip">owner: {r.kind}/{r.name}</span>)}{sysNs && <span className="badge h-warn">시스템 네임스페이스</span>}</p></div>
        <div className="actions"><span className={`badge ${live ? 'h-ok' : 'outline'}`}><Radio />{live ? '실시간' : '정지'}</span><button className="btn" onClick={refreshAll}><RefreshCw />새로고침</button></div>
      </div>
      {error && (error.code === 'not_found'
        ? <div className="alert warn" role="alert"><div><div className="ttl">지워진 객체입니다 · Deleted</div><div className="small">아래는 {fmtTime(at)}에 마지막으로 읽은 내용입니다. 같은 이름으로 다시 만들어졌을 수 있으니 새로고침해 보세요.</div></div></div>
        : <><ErrorBox error={error} what="다시 읽지 못했습니다" /><div className="small muted">아래는 이전 값입니다 · 마지막 조회 {fmtTime(at)}</div></>)}
      <nav className="secnav" aria-label="섹션">{SECTIONS.map(([k, l], i) => <a key={k} href={`#/o/${gvr}/${ns || '_'}/${name}`} onClick={(e) => { e.preventDefault(); document.getElementById('sec-' + k)?.scrollIntoView({ behavior: 'smooth' }); }}>{i + 1}. {l}{k === 'diagnosis' && findings.length ? ` (${findings.length})` : ''}</a>)}</nav>

      <div className="stack">
        <Sec k="summary" n={1} title="상태 요약"><Card><Summary o={{ ...o, kind }} gvr={gvr} run={run} refresh={refreshAll} />
          <Labels o={o} /></Card></Sec>

        <Sec k="relations" n={2} title="관계도"><Card actions={<a className="btn sm" href={`#/graph?focus=${encodeURIComponent(id)}${ns ? `&ns=${ns}` : ''}`}>관계도에서 더 탐색</a>}>
          <ErrorBox error={graph.error} />{graph.data ? <RelationGraph nodes={graph.data.nodes} edges={graph.data.edges} focus={id} onOpen={openNode} /> : <Loading />}
          <Unread lists={graph.data?.unavailable} />
        </Card></Sec>

        <Sec k="events" n={3} title="이벤트"><Card>
          {data.events.length ? <table className="t"><thead><tr><th>시각</th><th>유형</th><th>reason</th><th>메시지</th><th>보고</th></tr></thead><tbody>
            {data.events.map((e: any) => <tr key={e.uid}><td className="small nowrap">{fmtTime(e.last)}{e.retained && <span className="badge outline" title="API 서버에서는 만료되었지만 KAC가 연결 중 보관한 이벤트">KAC 보관</span>}</td><td><Health h={e.type === 'Warning' ? 'warn' : 'info'}>{e.type}</Health></td><td className="mono small">{e.reason}{e.count > 1 ? ` ×${e.count}` : ''}</td><td className="small">{e.message}</td><td className="small muted">{e.source}</td></tr>)}
          </tbody></table> : data.eventsUnread ? <Unread lists={{ events: data.eventsUnread }} /> : <div className="small muted">이 객체에 대한 이벤트가 없습니다. kube-apiserver의 기본 <code>--event-ttl</code>은 1시간이라, 오래된 근거는 사라졌을 수 있습니다.</div>}
          {['Deployment', 'StatefulSet', 'DaemonSet', 'Job', 'CronJob'].includes(kind) && <Timeline gvr={gvr} ns={ns} name={name} rv={rv} again={again} />}
        </Card></Sec>

        <Sec k="yaml" n={4} title="YAML / Diff"><YamlSection o={o} kind={kind} gvr={gvr} ns={ns} run={run} onApplied={refreshAll} /></Sec>

        <Sec k="actions" n={5} title="작업"><Card>
          <div className="row">
            <ActionButton verb="delete" group={group} resource={res} className="btn danger" dryRunOk onClick={() => setDel(true)}><Trash2 />삭제…</ActionButton>
            <span className="small muted">종류별 작업(스케일·재시작·롤백·cordon·drain·로그)은 “상태 요약”에 있습니다. 현재: {app.session?.mode === 'admin' ? '관리 모드' : '읽기 전용 모드'}{app.can('patch', group, res) === false ? ' · 이 리소스 수정 권한 없음' : ''}</span>
          </div>
          {run.resultPanel && <div style={{ marginTop: 10 }}>{run.resultPanel}</div>}
        </Card></Sec>

        <Sec k="kubectl" n={6} title="동등한 kubectl 명령"><Card><Kubectl k={data.kubectl} title="조회" /><div style={{ marginTop: 8 }}><Kubectl k={kubectlFor('delete', { kind, name, namespace: ns })} title="삭제" /></div></Card></Sec>

        <Sec k="concept" n={7} title="개념 설명"><Card>
          {kd ? <><p>{kd.ko} — {kd.concept}</p><Refs ids={kd.refs} />
            {lessonsForKind(kd.kind).length > 0 && <div className="row" style={{ marginTop: 8 }}><span className="small muted">직접 해 보기:</span>{lessonsForKind(kd.kind).map((l) => <a key={l.id} className="btn sm" href={`#/learn/${l.id}`}>{l.title}</a>)}</div>}</> : <p className="muted">이 리소스 종류(CRD 등)는 KAC에 설명이 등록되어 있지 않습니다. <code>kubectl explain {res}</code>로 스키마를 확인하세요.</p>}
          <div className="small muted" style={{ marginTop: 6 }}>설명은 상단의 “입문/운영” 전환으로 화면 곳곳에서 접거나 펼칠 수 있습니다.</div>
        </Card></Sec>

        <Sec k="diagnosis" n={8} title="진단 결과"><div className="stack">
          <ErrorBox error={diag.error} />
          <Unread lists={diag.data?.unavailable} />
          {diag.data && !findings.length && !Object.keys(diag.data.unavailable ?? {}).length && <Card><Empty title="이 리소스에 대해 발견된 문제가 없습니다">진단 규칙은 관찰된 조건·이벤트·필드를 근거로만 판단합니다.</Empty></Card>}
          {findings.map((f: any, i: number) => <FindingCard key={i} f={f} />)}
        </div></Sec>
      </div>
      {del && <DeleteModal kind={kind} gvr={gvr} ns={ns} name={name} uid={o.metadata.uid} run={run} onClose={() => setDel(false)} />}
      {run.modal}
    </div>
  );
}

const Sec = ({ k, n, title, children }: any) => <section className="sec" id={'sec-' + k}><h2><span className="n">{n}</span>{title}</h2>{children}</section>;

function openNode(n: any) {
  const kd = KINDS.find((k) => k.kind === n.kind);
  if (kd) location.hash = `#/o/${kd.group || 'core'}/${kd.version}/${kd.resource}/${n.namespace ?? '_'}/${encodeURIComponent(n.name)}`;
}

function Labels({ o }: { o: any }) {
  const L = o.metadata.labels ?? {}, A = Object.fromEntries(Object.entries(o.metadata.annotations ?? {}).filter(([k]) => k !== 'kubectl.kubernetes.io/last-applied-configuration'));
  return (
    <div className="grid g2" style={{ marginTop: 12 }}>
      <div><div className="small muted">Labels</div><div className="chips">{Object.entries(L).map(([k, v]) => <span key={k} className="chip">{k}={String(v)}</span>)}{!Object.keys(L).length && <span className="small muted">없음</span>}</div></div>
      <div><div className="small muted">Annotations</div><div className="chips">{Object.entries(A).map(([k, v]) => <span key={k} className="chip" title={String(v)}>{k}={String(v).slice(0, 40)}</span>)}{!Object.keys(A).length && <span className="small muted">없음</span>}</div></div>
    </div>
  );
}

function Timeline({ gvr, ns, name, rv, again }: { gvr: string; ns: string; name: string; rv?: string; again: number }) {
  const { data } = useFetch<any>(rv ? `/timeline?gvr=${encodeURIComponent(gvr)}&namespace=${ns}&name=${name}` : null, [rv, again]);
  const unread = Object.keys(data?.unavailable ?? {}).length > 0; if (!data || (!data.events.length && !unread)) return null;
  const MEAN: Record<string, string> = { ScalingReplicaSet: 'Deployment 컨트롤러가 ReplicaSet의 replicas를 조정', SuccessfulCreate: 'ReplicaSet/Job 컨트롤러가 Pod 객체를 생성', Scheduled: '스케줄러가 노드를 선택(바인딩)', Pulling: 'kubelet이 이미지 다운로드 시작', Pulled: '이미지 준비 완료', Created: '컨테이너 생성', Started: '컨테이너 시작 — readiness 통과 후 Ready', Killing: '컨테이너 종료', FailedScheduling: '배치할 노드 없음', BackOff: '재시도 대기(back-off)', Failed: '실패' };
  return (
    <div style={{ marginTop: 14 }}>
      <div className="small muted" style={{ marginBottom: 4 }}>실제로 일어난 일 — 이 객체와 하위 객체(ReplicaSet·Pod 등)의 이벤트를 시간순으로 <Src s="observed" /></div>
      <Unread lists={data.unavailable} />
      {data.events.map((e: any) => <div key={e.uid} className="ev tl"><span className="tg small muted nowrap">{fmtTime(e.last)}</span><span className="chip">{e.kind}/{e.name}</span><span><b className="mono small">{e.reason}</b> {e.message}{Object.hasOwn(MEAN, e.reason) && <span className="small learn-only" style={{ color: 'var(--accent-text)' }}> — {MEAN[e.reason]}</span>}</span></div>)}
    </div>
  );
}

function YamlSection({ o, kind, gvr, ns, run, onApplied }: any) {
  const clean = () => { const c = structuredClone(o); delete c.metadata.managedFields; delete c.status; c.apiVersion = o.apiVersion ?? (gvr.startsWith('core/') ? 'v1' : gvr.split('/').slice(0, 2).join('/')); c.kind = kind; return c; };
  const [edit, setEdit] = useState(false); const [text, setText] = useState(''); const [preview, setPreview] = useState<any>(null); const [parseErr, setParseErr] = useState('');
  const start = () => { const c = clean(); delete c.metadata.resourceVersion; delete c.metadata.uid; delete c.metadata.creationTimestamp; delete c.metadata.generation;
    const note = 'kubectl.kubernetes.io/last-applied-configuration'; if (kind === 'Secret' && c.metadata.annotations?.[note]) delete c.metadata.annotations[note]; // masked, and kubectl's own: leaving it out does not change it
    setText(YAML.stringify(c)); setEdit(true); setPreview(null); };
  const validate = () => { try { YAML.parseAllDocuments(text).forEach((d) => { if (d.errors.length) throw d.errors[0]; }); setParseErr(''); return true; } catch (e: any) { setParseErr(e.message); return false; } };
  return (
    <Card actions={!edit ? <ActionButton verb="patch" group={gvr.split('/')[0] === 'core' ? '' : gvr.split('/')[0]} resource={gvr.split('/')[2]} dryRunOk className="btn sm" onClick={start}><Pencil />편집</ActionButton> : null}>
      {!edit ? <pre className="code" style={{ maxHeight: 480 }}>{YAML.stringify(clean())}</pre> : (
        <div className="stack" style={{ gap: 8 }}>
          <textarea className="input" rows={22} value={text} onChange={(e) => { setText(e.target.value); setPreview(null); }} spellCheck={false} aria-label="YAML 편집" />
          {parseErr && <div className="alert err"><div className="mono small">YAML 문법 오류: {parseErr}</div></div>}
          <div className="row">
            <BusyButton className="btn" onClick={async () => { if (!validate()) return; const r = await run.exec('/apply', { yaml: text, dryRun: true, namespace: ns }, 'Server-Side Apply'); if (r.data) setPreview(r.data); }}><Eye />서버 검증 + Diff (dry-run)</BusyButton>
            <ActionButton verb="patch" group={gvr.split('/')[0] === 'core' ? '' : gvr.split('/')[0]} resource={gvr.split('/')[2]} className="btn primary" onClick={async () => { if (!validate()) return; const r = await run.exec('/apply', { yaml: text, namespace: ns, seen: seenIn(preview) }, 'Server-Side Apply'); if (r.ok) { setEdit(false); onApplied(); } else if (r.data) setPreview(r.data); else if (r.error?.code === 'changed_since') setPreview(null); }}><Save />적용 (SSA)</ActionButton>
            <button className="btn" onClick={() => setEdit(false)}>취소</button>
            <span className="small muted">field manager: <code>hacknyang-kac</code> · 다른 관리자와 필드 충돌 시 409로 표시됩니다</span>
          </div>
          {preview?.results?.map((r: any) => <div key={r.target}><div className="small muted">{r.target} <DocStatus r={r} />{r.status === 'checked' && ' — dry-run 결과와 현재 객체 비교'}</div>{r.error && <ErrorBox error={r.error} />}{r.diff && <Diff lines={r.diff} />}{r.warnings?.length > 0 && <div className="alert warn" style={{ marginTop: 6 }}><div>{r.warnings.map((w: string) => <div key={w} className="small mono">{w}</div>)}</div></div>}</div>)}
          <Learn refs={['k8s-ssa', 'k8s-dry-run']}>“서버 검증”은 API Server의 <b>dry-run(dryRun=All)</b>으로 스키마·admission(Pod Security 등)을 실제와 같이 검사하지만 저장하지 않습니다. 적용은 <b>Server-Side Apply</b>로 필드 소유권을 관리합니다.</Learn>
        </div>
      )}
    </Card>
  );
}

const CHILDREN = ['pods', 'replicasets', 'jobs', 'endpointslices']; // kinds that controllers create and the garbage collector removes
function DeleteModal({ kind, gvr, ns, name, uid, run, onClose }: any) {
  const [checked, setChecked] = useState<any>(null);
  const graph = useFetch<any>(`/graph?${ns ? `namespace=${encodeURIComponent(ns)}&` : ''}focus=${encodeURIComponent(nid(kind, ns || undefined, name))}&depth=3`);
  const owned = graph.data ? (() => { const root = nid(kind, ns || undefined, name); const ids = new Set([root]); let grew = true; while (grew) { grew = false; for (const e of graph.data.edges) if ((e.rel === 'controls' || e.rel === 'owns') && ids.has(e.from) && !ids.has(e.to)) { ids.add(e.to); grew = true; } } ids.delete(root); return graph.data.nodes.filter((n: any) => ids.has(n.id)); })() : null;
  return (
    <Modal title={`${kind} ${name} 삭제`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>취소</button>
      <BusyButton className="btn" onClick={async () => { const r = await run.exec('/delete', { gvr, namespace: ns, name, uid, dryRun: true }, `삭제 ${name}`); setChecked(r.ok); }}><Eye />dry-run</BusyButton>
      <BusyButton className="btn danger solid" onClick={async () => { const r = await run.exec('/delete', { gvr, namespace: ns, name, uid }, `삭제 ${name}`); if (r.ok) { onClose(); location.hash = `#/r/${gvr}`; } }}><Trash2 />삭제</BusyButton></>}>
      <p>삭제는 되돌릴 수 없습니다. propagationPolicy=<b>Background</b>로 하위 객체(ownerReferences)도 가비지 컬렉터가 정리합니다.</p>
      <div className="small muted">함께 삭제될 하위 객체 <Src s="derived" /></div>
      {kind === 'Namespace' ? <div className="alert warn"><div className="small"><b>네임스페이스 안의 모든 객체</b>(Pod, Service, ConfigMap, Secret, PVC 등)가 함께 삭제됩니다.</div></div>
        : kind === 'CustomResourceDefinition' ? <div className="alert warn"><div className="small"><b>이 종류로 만든 모든 객체</b>가 함께 삭제됩니다.</div></div>
        : graph.error ? <ErrorBox error={graph.error} what="하위 객체 조회" /> : !owned ? <Loading /> : <>
          {owned.length > 0 && <div className="chips">{owned.map((n: any) => <span key={n.id} className="chip">{n.kind}/{n.name}</span>)}</div>}
          {CHILDREN.some((k) => graph.data.unavailable?.[k]) ? <Unread lists={Object.fromEntries(CHILDREN.filter((k) => graph.data.unavailable?.[k]).map((k) => [k, graph.data.unavailable[k]]))} /> : !owned.length && <div className="small">없음</div>}</>}
      {checked === true && <div className="alert ok" style={{ marginTop: 8 }}><div>dry-run 통과 — API 서버가 삭제 요청을 수락합니다(저장 안 됨).</div></div>}
      <div style={{ marginTop: 8 }}><Kubectl k={kubectlFor('delete', { kind, name, namespace: ns })} /></div>
    </Modal>
  );
}
