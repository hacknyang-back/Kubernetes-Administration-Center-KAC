import { Component, useEffect, useLayoutEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import { ShieldAlert, ShieldCheck, GraduationCap, Wrench } from 'lucide-react';
import { AppProvider, useApp } from './lib/state.tsx';
import { post } from './lib/api.ts';
import { clearState } from './lib/progress.ts';
import { CUBE_SMALL, CubeMascot, CubeSay } from './components/Cube.tsx';
import { HnShell } from './lib/hn-react.tsx';
import { CUBE, FAMILIES, labelOf, NAV, placeOf } from './lib/nav.ts';
import { Palette } from './components/Palette.tsx';
import { Guide, guideDone } from './components/Guide.tsx';
import { MapPage } from './pages/MapPage.tsx';
import { Toasts, Modal, Cmd, Loading } from './components/ui.tsx';
// The first screen comes at once; every other page is its own file. The small ones are fetched while the browser is idle, so they also open when KAC
// has gone away; the large ones (lessons, network, graph) come when they are opened.
const later: (() => Promise<unknown>)[] = [];
function named<K extends string>(load: () => Promise<Record<K, any>>, k: K, soon = false): ComponentType<any> {
  let Page: ComponentType<any> | null = null; const get = () => load().then((m) => { Page = m[k]; }); if (soon) later.push(get);
  return function Later(props: any) {
    const [failed, setFailed] = useState(false), [, draw] = useState(0);
    useEffect(() => { if (Page) return; let here = true; get().then(() => here && draw(1), () => here && setFailed(true)); return () => { here = false; }; }, []);
    if (Page) return <Page {...props} />;
    // a browser may remember that a file failed, so the way out is a new start of the page, once KAC answers again
    return <div className="page">{failed ? <div className="alert err" role="alert"><div><div className="ttl">이 화면의 파일을 받지 못했습니다 · Page file not loaded</div><div className="small">KAC 서버에 연결할 수 없거나 KAC가 새 버전으로 바뀌었습니다. KAC를 실행한 터미널을 확인하세요.</div><button className="btn sm" style={{ marginTop: 6 }} onClick={() => fetch('/', { cache: 'no-store' }).then(() => location.reload(), () => {})}>다시 불러오기</button></div></div> : <Loading />}</div>;
  };
}
const Overview = named(() => import('./pages/Overview.tsx'), 'Overview', true);
const ResourceList = named(() => import('./pages/ResourceList.tsx'), 'ResourceList', true);
const ResourceDetail = named(() => import('./pages/ResourceDetail.tsx'), 'ResourceDetail', true);
const Diagnose = named(() => import('./pages/Diagnose.tsx'), 'Diagnose', true);
const Events = named(() => import('./pages/Events.tsx'), 'Events', true);
const Access = named(() => import('./pages/Access.tsx'), 'Access', true);
const Audit = named(() => import('./pages/Audit.tsx'), 'Audit', true);
const SettingsPage = named(() => import('./pages/Settings.tsx'), 'SettingsPage', true);
const Usage = named(() => import('./pages/Usage.tsx'), 'Usage', true);
const ServiceLab = named(() => import('./pages/academy/ServiceLab.tsx'), 'ServiceLab');
const RolloutLab = named(() => import('./pages/academy/RolloutLab.tsx'), 'RolloutLab');
const Resources = named(() => import('./pages/academy/Resources.tsx'), 'Resources');
const Operations = named(() => import('./pages/academy/Operations.tsx'), 'Operations');
const Project = named(() => import('./pages/academy/Project.tsx'), 'Project');
const Basics = named(() => import('./pages/academy/Basics.tsx'), 'Basics');
const Academy = named(() => import('./pages/Academy.tsx'), 'Academy');
const Learn = named(() => import('./pages/Learn.tsx'), 'Learn');
const RepairShop = named(() => import('./pages/Repair.tsx'), 'RepairShop');
const CkaRoom = named(() => import('./pages/Cka.tsx'), 'CkaRoom');
const NetworkPage = named(() => import('./pages/Network.tsx'), 'NetworkPage');
const GraphPage = named(() => import('./pages/GraphPage.tsx'), 'GraphPage');
const Apply = named(() => import('./pages/Apply.tsx'), 'Apply', true);

export type Route = { path: string[]; q: URLSearchParams };
export const go = (h: string) => { location.hash = h; };
/** A cut or mistyped address (`#/%`) is shown as it is; throwing here would leave an empty window, also after a reload. */
const decoded = (x: string) => { try { return decodeURIComponent(x); } catch { return x; } };
function useRoute(): Route {
  const parse = () => { const [p, q] = location.hash.replace(/^#\/?/, '').split('?'); return { path: p ? p.split('/').map(decoded) : [], q: new URLSearchParams(q ?? '') }; };
  const [r, setR] = useState(parse);
  useEffect(() => { const f = () => setR(parse()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return r;
}

// the frame draws again when one of these is a new object: they never are
const BRAND = { name: 'KAC', family: 'HackNyang', href: '#/map', mascot: { src: CUBE_SMALL, alt: '', fit: 'contain' as const } };
const LOOK_PICKER = { system: true };
const useMedia = (query: string) => { const [on, setOn] = useState(() => matchMedia(query).matches); useEffect(() => { const m = matchMedia(query), f = () => setOn(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [query]); return on; };

function Shell() {
  const app = useApp(); const route = useRoute();
  const { session } = app;
  const [modeAsk, setModeAsk] = useState(false); const [finding, setFinding] = useState(false); const [guide, setGuide] = useState(() => !guideDone());
  const search = useMemo(() => ({ label: '바로가기', shortcut: 'k', onOpen: () => setFinding(true) }), []);
  const narrow = useMedia('(max-width: 1180px)'); // the choices of cluster and namespace then stand above the page, not in the bar
  const here = route.path.join('/'), place = placeOf(route.path);
  const [wasUp, setWasUp] = useState(''); useEffect(() => { if (session?.connected) setWasUp(session.config.id ?? ''); }, [session]);
  const down = !!session && !session.connected && wasUp === session.config.id; // it answered before: keep the page and what was typed
  const ghost = !!app.ns && !app.nsRefused && app.namespaces.length > 0 && !app.namespaces.includes(app.ns); // remembered from another cluster, or deleted since
  useEffect(() => { const h = setTimeout(() => later.splice(0).forEach((get) => { get().catch(() => {}); }), 1500); return () => clearTimeout(h); }, []);
  // before the page's own effects: a lesson then replaces it with its own title
  useLayoutEffect(() => {
    const kind = Object.values(FAMILIES).flat().find(([to]) => to === here)?.[1];
    document.title = `${route.path[0] === 'o' ? `${route.path[5]} — ${route.path[3]}` : kind ?? labelOf(place) ?? here} · KAC`;
    document.getElementById('hn-main')?.scrollTo(0, 0);
  }, [here]);

  if (app.authError) return <Gate title="KAC 접속 토큰이 필요합니다"><p>KAC 서버를 시작한 터미널에 출력된 <b>접속 주소(토큰 포함)</b>로 여세요. KAC를 다시 켜면 예전 로그인은 끝납니다.</p><Cmd cmd="npm start   # 또는 npm run sample (샘플 데이터)" /></Gate>;
  if (!session && app.loadError) return <Gate title="KAC 서버에 연결하지 못했습니다"><p>{app.loadError}</p><p><button className="btn" onClick={app.reload}>다시 시도</button></p></Gate>;
  if (!session) return <Gate title="KAC 서버에 연결하는 중…" />;

  const page = (() => {
    const [a, ...rest] = route.path;
    if (here === 'learn/course/pods') return <Basics />;
    if (here === 'learn/course/project') return <Project />;
    if (here === 'learn/course/operations') return <Operations />;
    if (here === 'learn/course/resources') return <Resources />;
    if (here === 'learn/course/rollout') return <RolloutLab />;
    if (here === 'learn/course/routing') return <ServiceLab />;
    if (here === 'learn/academy') return <Academy />;
    if (a === 'learn') return <Learn path={rest} />; // the sandbox works without a cluster
    if (a === 'cka') return <CkaRoom path={rest} />;
    if (a === 'repair') return <RepairShop path={rest} />;
    if (!session.connected && !down && !['settings', 'audit'].includes(a)) return <NotConnected />;
    switch (a ?? 'map') {
      case 'map': return <MapPage q={route.q} />;
      case 'overview': return <Overview />;
      case 'r': return <ResourceList gvr={rest.join('/')} q={route.q} />;
      case 'o': return <ResourceDetail gvr={rest.slice(0, 3).join('/')} ns={rest[3] === '_' ? '' : rest[3]} name={rest[4]} />;
      case 'network': return <NetworkPage q={route.q} />;
      case 'topology': return <MapPage q={route.q} tracing />;
      case 'graph': return <GraphPage q={route.q} />;
      case 'diagnose': return <Diagnose />;
      case 'events': return <Events />;
      case 'usage': return <Usage />;
      case 'access': return <Access />;
      case 'apply': return <Apply q={route.q} />;
      case 'audit': return <Audit />;
      case 'settings': return <SettingsPage />;
      default: return <div className="page"><h1>없는 화면입니다</h1></div>;
    }
  })();

  const scope = <div className="scope">
    {session.config.contexts.length > 0 && (
      <select className="input" aria-label="kubeconfig context" value={session.config.current ?? ''} onChange={async (e) => { const r = await post('/context', { context: e.target.value }).catch((x) => ({ ok: false, error: x.message })); if (!r.ok) app.toast({ kind: 'err', title: '클러스터를 바꾸지 못했습니다 — 지금 연결을 유지합니다 · Cluster not switched', body: r.error }); app.reload(); }}>
        {session.config.contexts.map((c) => <option key={c.name} value={c.name}>⎈ {c.name}</option>)}
      </select>
    )}
    {app.nsRefused ? <NsInput key={session.config.id} /> : <select className="input" aria-label="네임스페이스" value={app.ns} onChange={(e) => app.setNs(e.target.value)}>
      <option value="">모든 네임스페이스</option>
      {app.ns && !app.namespaces.includes(app.ns) && <option value={app.ns}>{app.ns}{app.namespaces.length > 0 && ' (목록에 없음 · not found)'}</option>}
      {app.namespaces.map((n) => <option key={n} value={n}>{n}</option>)}
    </select>}
    <button className={`btn mode ${session.mode === 'admin' ? 'admin' : ''}`} onClick={() => (session.mode === 'admin' ? app.setMode('read') : setModeAsk(true))} title="읽기 전용 / 관리 모드 전환">
      {session.mode === 'admin' ? <><ShieldAlert size={15} />관리 모드</> : <><ShieldCheck size={15} />읽기 전용</>}
    </button>
  </div>;
  const practice = ['learn', 'cka', 'repair'].includes(route.path[0]); // nothing on these pages comes from the connected cluster
  const status = <>
    {session.sample && !practice && <span className="badge h-warn">샘플 데이터</span>}{session.mode === 'admin' && <span className="badge h-warn">관리 모드</span>}
    <span className="ver" title={session.config.server ?? ''}>{practice ? '연습용 화면 · 연결된 클러스터와 상관없음' : session.version?.gitVersion ? `Kubernetes ${session.version.gitVersion}` : '클러스터 미연결'}{session.user && !practice ? ` · ${session.user.username}` : ''}</span><span className="spacer" />
    <button className="linkbtn" onClick={() => setGuide(true)}>길잡이</button>
    <button className="linkbtn" onClick={() => app.setDensity(app.density === 'learn' ? 'ops' : 'learn')} title="설명 밀도: 입문(설명 표시) / 운영(설명 접기)">{app.density === 'learn' ? <><GraduationCap size={14} />설명 끄기</> : <><Wrench size={14} />설명 켜기</>}</button>
  </>;
  const family = place && FAMILIES[place], say = place && place !== 'map' && CUBE[place];

  return (
    <HnShell brand={BRAND} nav={NAV} active={place} navigate={go} lang="ko" search={search} storagePrefix="kac" lookPicker={LOOK_PICKER} actions={narrow ? undefined : scope} status={status}>
      {narrow && scope}
      {app.stale && <div className="banner admin" role="alert"><b>다른 클러스터로 바뀌었습니다 · Cluster changed</b> 다른 탭에서 연결을 바꿔, 이 화면({session.config.current})의 값은 더 갱신되지 않고 작업도 실행되지 않습니다. <button className="btn sm" onClick={app.reload}>다시 불러오기</button></div>}
      {down && <div className="banner admin" role="alert"><b>클러스터가 응답하지 않습니다 · Cluster not responding</b> 화면의 값은 마지막으로 읽은 것입니다. {session.error} <button className="btn sm" onClick={app.reload}>다시 시도</button></div>}
      {ghost && <div className="banner admin" role="status"><b>네임스페이스 {app.ns}이(가) 이 클러스터에 없습니다</b> (namespace not found) 그래서 목록과 진단이 비어 보입니다. <button className="btn sm" onClick={() => app.setNs('')}>모든 네임스페이스 보기</button></div>}
      {session.sample && !practice && <div className="banner sample" role="status"><b>샘플 데이터</b> 실제 클러스터가 아닌 예시 값입니다. <span className="long">KAC 내장 가짜 API 서버(Control Plane 1 + Worker 3)이며 실클러스터 검증이 아닙니다.</span></div>}
      {session.mode === 'admin' && <div className="banner admin" role="status"><ShieldAlert size={15} /><b>관리 모드</b> 변경 작업이 실제 클러스터({session.config.current})에 적용됩니다. 모든 변경은 감사 기록에 남습니다.</div>}
      {family && route.path[0] !== 'o' && <nav className="tabs fam" aria-label={`${labelOf(place)} 안에서`}>{family.map(([to, label]) => <a key={to} href={`#/${to}`} aria-current={here === to ? 'page' : undefined}>{label}</a>)}</nav>}
      {say && route.path[0] !== 'o' && !(place === 'learn' && route.path.length > 1) && <CubeSay text={say} />}
      {/* one screen, one object on one cluster: a new key drops everything the previous screen held */}
      <Boundary key={`${session.config.id}|${here}`} lesson={savedAs(route.path)}>{page}</Boundary>
      {finding && <Palette onClose={() => setFinding(false)} onGuide={() => setGuide(true)} />}
      {guide && session.connected && <Guide onClose={() => setGuide(false)} />}
      {modeAsk && (
        <Modal title="관리 모드로 전환" onClose={() => setModeAsk(false)} footer={<><button className="btn" onClick={() => setModeAsk(false)}>취소</button><button className="btn primary" onClick={async () => { try { await app.setMode('admin'); } catch (e: any) { app.toast({ kind: 'err', title: '관리 모드로 바꾸지 못했습니다 · Admin mode not enabled', body: e.message }); } setModeAsk(false); }}>관리 모드 켜기</button></>}>
          <p>관리 모드에서는 생성·수정·삭제·스케일·drain 같은 <b>변경 작업</b>이 context <b className="mono">{session.config.current}</b> 클러스터에 실제로 적용됩니다.</p>
          <ul className="small"><li>삭제·drain·replicas 0·RBAC·클러스터 범위·kube-system 변경은 이름 입력 확인을 한 번 더 요구합니다.</li><li>모든 변경은 KAC 감사 기록에 남습니다 (Secret 값 제외).</li><li>권한은 kubeconfig 자격 증명의 RBAC를 넘지 않습니다.</li></ul>
        </Modal>
      )}
      <Toasts />
    </HnShell>
  );
}

/** An account limited to its own namespace may not list namespaces: offer the kubeconfig default, and let the name be typed. */
function NsInput() {
  const { ns, setNs, session } = useApp(); const [v, setV] = useState(ns);
  const own = session?.config.contexts.find((c) => c.name === session.config.current)?.namespace; const names = [...new Set([own, ns].filter(Boolean))] as string[];
  return <form onSubmit={(e) => { e.preventDefault(); setNs(v.trim()); }}>
    <input className="input sm mono" aria-label="네임스페이스" list="kac-ns" value={v} onChange={(e) => { setV(e.target.value); if (names.includes(e.target.value)) setNs(e.target.value); }} onBlur={() => setNs(v.trim())} placeholder={own ? `예: ${own}` : '네임스페이스 입력'} title="네임스페이스 목록을 읽을 수 없어 직접 입력합니다 (비우면 전체)" />
    <datalist id="kac-ns">{names.map((n) => <option key={n} value={n} />)}</datalist></form>;
}

/** Under which name an exercise is kept (progress.ts), so that a damaged one can be thrown away alone. */
const savedAs = ([page, a, b]: string[]) => (page === 'learn' && a && !b ? a : page === 'repair' && a ? `repair.${a}` : page === 'cka' && a === 'p' && b ? `cka.${b}` : undefined);

/** A page that throws while drawing must not take the menu with it. */
class Boundary extends Component<{ lesson?: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    const { error } = this.state; const { lesson, children } = this.props; const again = () => this.setState({ error: null });
    if (!error) return children;
    return <div className="page"><div className="alert err" role="alert"><div><div className="ttl">이 화면을 그리지 못했습니다 · This page failed to render</div><div className="mono small">{error.message}</div>
      <div className="row" style={{ marginTop: 8 }}><button className="btn sm" onClick={again}>다시 시도</button><button className="btn sm" onClick={() => location.reload()}>새로고침</button>
        {lesson && <button className="btn sm danger" title="이 실습의 진행 상태만 지웁니다. 완료 표시와 다른 실습은 그대로입니다." onClick={() => { clearState(lesson); again(); }}>이 실습 저장 지우기</button>}</div></div></div></div>;
  }
}

function Gate({ title, children }: { title: string; children?: any }) {
  return <div style={{ display: 'grid', placeItems: 'center', height: '100vh', background: 'var(--navy)', color: '#fff', padding: 20 }}><div style={{ maxWidth: 520, textAlign: 'center' }}><CubeMascot size={120} /><h1 style={{ margin: '12px 0' }}>{title}</h1><div style={{ color: '#C9D2DE', textAlign: 'left' }}>{children}</div></div></div>;
}

function NotConnected() {
  const { session, reload } = useApp();
  return (
    <div className="page"><div className="card" style={{ maxWidth: 760 }}><div className="card-b row" style={{ alignItems: 'flex-start', gap: 20 }}>
      <CubeMascot size={110} />
      <div className="stack" style={{ flex: 1, gap: 8 }}>
        <h1>클러스터에 연결되지 않았습니다</h1>
        <div className="alert err"><div className="mono small">{session?.error ?? '알 수 없는 오류'}</div></div>
        <p><button className="btn" onClick={reload}>다시 시도</button></p>
        <p>KAC는 kubeconfig를 <b>읽기만</b> 합니다(덮어쓰지 않음). 사용할 kubeconfig를 지정해 다시 시작하세요.</p>
        <Cmd cmd="KAC_KUBECONFIG=~/.kube/kac-config npm start" />
        <p className="small muted">kubeconfig: {session?.config.source ?? '없음'} · 실제 클러스터 없이 화면을 보려면 <code>npm run sample</code> (샘플 데이터로 표시됨)</p>
        <p><a className="btn" href="#/learn">클러스터 없이 Cube 배움터에서 실습하기 →</a></p>
      </div>
    </div></div></div>
  );
}

export function App() { return <AppProvider><Shell /></AppProvider>; }
