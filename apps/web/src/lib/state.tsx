import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, post, ApiError, clusterParam, showCluster, whenStale } from './api.ts';

export type Session = { connected: boolean; sample: boolean; mode: 'read' | 'admin'; config: { id: string | null; source: string | null; current: string | null; server: string | null; contexts: { name: string; cluster: string; namespace: string | null }[]; error: string | null }; version: any; user: { username: string; groups?: string[] } | null; error: string | null };
type Rule = { verbs: string[]; apiGroups?: string[]; resources?: string[]; resourceNames?: string[] };

type Ctx = {
  session: Session | null; reload: () => Promise<void>; authError: boolean; loadError: string | null; stale: boolean;
  ns: string; setNs: (n: string) => void; namespaces: string[]; nsRefused: boolean; setObjNs: (n: string) => void;
  theme: string; setTheme: (t: string) => void; density: 'learn' | 'ops'; setDensity: (d: 'learn' | 'ops') => void;
  setMode: (m: 'read' | 'admin') => Promise<void>;
  can: (verb: string, group: string, resource: string) => boolean | null; rulesNs: string; rulesIncomplete: boolean;
  toast: (t: Toast) => void; toasts: Toast[];
};
export type Toast = { id?: number; kind: 'ok' | 'err' | 'warn' | 'info'; title: string; body?: string };

const C = createContext<Ctx>(null as any);
export const useApp = () => useContext(C);
const ls = (k: string, d: string) => localStorage.getItem('kac.' + k) ?? d;

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [authError, setAuthError] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [ns, setNsState] = useState(ls('ns', ''));
  const [namespaces, setNamespaces] = useState<string[]>([]); const [nsRefused, setNsRefused] = useState(false);
  const [objNs, setObjNs] = useState(''); // namespace of the object on screen: its buttons are judged there, not in the selected namespace
  const [theme, setThemeState] = useState(ls('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  const [density, setDensityState] = useState<'learn' | 'ops'>(ls('density', 'learn') as any);
  const [rules, setRules] = useState<{ rules: Rule[]; ns: string; incomplete: boolean } | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const tid = useRef(0);

  const toast = useCallback((t: Toast) => {
    const id = ++tid.current; setToasts((x) => [...x, { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), t.kind === 'err' ? 9000 : 5000);
  }, []);
  const reload = useCallback(async () => {
    try { const s = await api<Session>('/session'); showCluster(s.config.id); setStale(false); setSession(s); setAuthError(false); setLoadError(null); }
    catch (e: any) { if (e instanceof ApiError && e.status === 401) setAuthError(true); else setLoadError(e.message); }
  }, []);
  useEffect(() => { whenStale(() => setStale(true)); reload(); }, [reload]);
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('kac.theme', theme); }, [theme]);
  useEffect(() => { document.documentElement.dataset.density = density; localStorage.setItem('kac.density', density); }, [density]);
  useEffect(() => {
    setNamespaces([]); setNsRefused(false);
    if (!session?.connected) return;
    let current = true; // a slow answer must not describe the next cluster
    api('/list?gvr=core/v1/namespaces').then((r) => { if (current) setNamespaces(r.items.map((n: any) => n.metadata.name)); }).catch(() => { if (current) setNsRefused(true); });
    return () => { current = false; };
  }, [session?.connected, session?.config.id]);
  // Permission rules for the selected namespace (SelfSubjectRulesReview).
  useEffect(() => {
    setRules(null); // never judge with the rules of another cluster or namespace
    if (!session?.connected) return;
    let current = true;
    const target = objNs || ns || 'default';
    api(`/permissions?namespace=${encodeURIComponent(target)}`).then((s) => { if (current) setRules({ rules: s.resourceRules ?? [], ns: target, incomplete: !!s.incomplete }); }).catch(() => {});
    return () => { current = false; };
  }, [session?.connected, session?.config.id, ns, objNs]);

  const can = useCallback((verb: string, group: string, resource: string) => {
    if (!rules) return null;
    const [res, sub] = resource.split('/');
    const hit = rules.rules.filter((r) => (r.verbs.includes('*') || r.verbs.includes(verb)) && (r.apiGroups ?? []).some((g) => g === '*' || g === group) && (r.resources ?? []).some((x) => x === '*' || x === resource || (!!sub && (x === `*/${sub}` || x === `${res}/*`))));
    // a rule for certain names only: the server decides
    return hit.some((r) => !r.resourceNames?.length) ? true : rules.incomplete || hit.length ? null : false;
  }, [rules]);

  const value = useMemo<Ctx>(() => ({
    session, reload, authError, loadError, stale, ns, namespaces, nsRefused, setObjNs, theme, density, toast, toasts, can, rulesNs: rules?.ns ?? '', rulesIncomplete: !!rules?.incomplete,
    setNs: (n) => { setNsState(n); localStorage.setItem('kac.ns', n); },
    setTheme: setThemeState, setDensity: setDensityState,
    setMode: async (m) => { const r = await post('/mode', { mode: m }); if (r?.closed) toast({ kind: 'info', title: `포트 포워딩 ${r.closed}개를 닫았습니다 · port-forwards closed`, body: '읽기 전용 모드에서는 포워딩을 열어 두지 않습니다.' }); await reload(); },
  }), [session, reload, authError, loadError, stale, ns, namespaces, nsRefused, theme, density, toast, toasts, can, rules]);
  return <C.Provider value={value}>{children}</C.Provider>;
}

function useVisible() {
  const [v, setV] = useState(document.visibilityState === 'visible');
  useEffect(() => { const h = () => setV(document.visibilityState === 'visible'); h(); document.addEventListener('visibilitychange', h); return () => document.removeEventListener('visibilitychange', h); }, []);
  return v;
}

/** Fetch helper with loading/error state and optional SSE-watch-driven refresh. */
/** `value`, but a new one at most every `ms` (the first at once, the last always): for reads that cost the API server many lists. */
export function useSlowly<T>(value: T, ms = 12_000): T {
  const [shown, setShown] = useState(value); const at = useRef(0);
  useEffect(() => { if (Object.is(value, shown)) return; const h = setTimeout(() => { at.current = Date.now(); setShown(value); }, Math.max(0, at.current + ms - Date.now())); return () => clearTimeout(h); }, [value]);
  return shown;
}

export function useFetch<T = any>(path: string | null, deps: any[] = [], watch?: { gvr: string; namespace?: string }) {
  const [got, setGot] = useState<{ path: string; data: T; at: string } | null>(null);
  const [failed, setFailed] = useState<{ path: string; error: ApiError } | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const [live, setLive] = useState(false); const busy = useRef(false);
  useEffect(() => {
    if (!path) return;
    const ac = new AbortController(); setLoading(true); busy.current = true;
    api<T>(path, { signal: ac.signal }).then((d) => { setGot({ path, data: d, at: new Date().toISOString() }); setFailed(null); }).catch((e) => { if (e.name !== 'AbortError') { e.retry = () => setTick((x) => x + 1); setFailed({ path, error: e }); } }).finally(() => { if (!ac.signal.aborted) { setLoading(false); busy.current = false; } });
    return () => ac.abort();
  }, [path, tick, ...deps]);
  const visible = useVisible(); const synced = useRef('');
  useEffect(() => {
    const key = `${watch?.gvr}|${watch?.namespace}`; const missed = () => { synced.current = key; }; // what the page has may be old by now: the next RESYNC reads again
    if (!watch || !visible) return missed(); // a hidden tab gives its connection back: a browser opens only six per server
    let es: EventSource, soon: any, again: any, since = 0;
    const refresh = () => { if (busy.current) { soon = setTimeout(refresh, 200); return; } since = 0; setTick((x) => x + 1); }; // never cancel a slow answer by asking again
    const changed = () => { since ||= Date.now(); clearTimeout(soon); soon = setTimeout(refresh, Math.max(0, Math.min(400, since + 2000 - Date.now()))); }; // changes that keep coming: every 2 s at the latest
    const connect = () => {
      es = new EventSource(`/api/watch?gvr=${encodeURIComponent(watch.gvr)}${watch.namespace ? `&namespace=${encodeURIComponent(watch.namespace)}` : ''}${clusterParam()}`);
      es.onmessage = (m) => {
        const ev = JSON.parse(m.data);
        if (ev.type === 'ERROR') missed();
        if (ev.type === 'LIVE' || ev.type === 'ERROR') return setLive(ev.type === 'LIVE');
        // shortcut: the first RESYNC comes while the page reads the same list itself; a change between the two shows with the next one
        if (ev.type === 'RESYNC' && synced.current !== key) { synced.current = key; return; }
        changed();
      };
      es.onerror = () => { missed(); setLive(false); if (es.readyState === EventSource.CLOSED) again = setTimeout(connect, 5000); }; // the browser itself retries only a lost connection, not an error answer
    };
    connect();
    return () => { es.close(); clearTimeout(soon); clearTimeout(again); setLive(false); };
  }, [watch?.gvr, watch?.namespace, visible]);
  // an answer belongs to its question: nothing from the previous namespace or object is shown under the new one
  const mine = got && got.path === path ? got : null;
  return { data: mine?.data ?? null, at: mine?.at, error: failed && failed.path === path ? failed.error : null, loading, refresh: () => setTick((x) => x + 1), live };
}
