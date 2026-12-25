import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, Radio } from 'lucide-react';
import { useApp, useFetch } from '../lib/state.tsx';
import { COLUMNS } from '../lib/columns.tsx';
import { ErrorBox, Loading, Empty, age, Learn } from '../components/ui.tsx';
import { KINDS } from '../../../../packages/core/kinds.ts';

const SIBLINGS: Record<string, string[]> = {
  'rbac.authorization.k8s.io/v1/rolebindings': ['rbac.authorization.k8s.io/v1/clusterrolebindings', 'rbac.authorization.k8s.io/v1/roles', 'rbac.authorization.k8s.io/v1/clusterroles'],
  'core/v1/resourcequotas': ['core/v1/limitranges', 'scheduling.k8s.io/v1/priorityclasses', 'policy/v1/poddisruptionbudgets', 'autoscaling/v2/horizontalpodautoscalers'],
  'gateway.networking.k8s.io/v1/gateways': ['gateway.networking.k8s.io/v1/gatewayclasses', 'gateway.networking.k8s.io/v1/httproutes'],
  'networking.k8s.io/v1/ingresses': ['networking.k8s.io/v1/ingressclasses'],
  'storage.k8s.io/v1/storageclasses': ['storage.k8s.io/v1/csidrivers', 'storage.k8s.io/v1/volumeattachments'],
  'core/v1/nodes': ['coordination.k8s.io/v1/leases'],
};
const famOf = (g: string) => Object.entries(SIBLINGS).find(([k, v]) => k === g || v.includes(g));

const ALL = 200, SPARE = 12; // SPARE: rows drawn outside the view · up to here every row is drawn (the browser's own search then finds all of them)
/** The rows inside the box that scrolls, plus a few. The height of the others is kept by one empty row above and one below. */
function useRows(count: number) {
  const box = useRef<HTMLDivElement>(null); const [at, setAt] = useState({ top: 0, view: 800, row: 34 }); const many = count > ALL;
  const read = () => { const b = box.current; if (!b || !many) return; const rows = [...b.querySelectorAll<HTMLElement>('tbody tr:not(.gap)')]; const row = rows.length ? (rows.at(-1)!.getBoundingClientRect().bottom - rows[0].getBoundingClientRect().top) / rows.length : 34;
    // columns only ever grow: they must not jump while other rows come into view
    for (const th of b.querySelectorAll<HTMLElement>('th')) th.style.minWidth = `${Math.max(parseFloat(th.style.minWidth) || 0, Math.floor(th.offsetWidth))}px`;
    setAt((was) => { const next = { top: Math.round(b.scrollTop), view: b.clientHeight, row: Math.abs(row - was.row) > 1 ? row : was.row }; return next.top === was.top && next.view === was.view && next.row === was.row ? was : next; }); };
  useLayoutEffect(read, [count, many]);
  useLayoutEffect(() => { const b = box.current; if (!b || !many) return; const o = new ResizeObserver(read); o.observe(b); return () => o.disconnect(); }, [many]);
  if (!many) return { box, from: 0, to: count, above: 0, below: 0, onScroll: undefined };
  const from = Math.max(0, Math.min(count - 1, Math.floor(at.top / at.row)) - SPARE), to = Math.min(count, from + Math.ceil(at.view / at.row) + 2 * SPARE);
  return { box, from, to, above: Math.round(from * at.row), below: Math.round((count - to) * at.row), onScroll: read };
}

export function ResourceList({ gvr, q }: { gvr: string; q: URLSearchParams }) {
  const app = useApp();
  const [g, v, res] = gvr.split('/');
  const kd = KINDS.find((k) => (k.group || 'core') === g && k.resource === res);
  const [filter, setFilter] = useState('');
  const [sel, setSel] = useState(q.get('l') ?? '');
  const ns = kd?.namespaced === false ? '' : app.ns;
  const path = `/list?gvr=${encodeURIComponent(gvr)}${ns ? `&namespace=${encodeURIComponent(ns)}` : ''}${sel ? `&labelSelector=${encodeURIComponent(sel)}` : ''}`;
  const { data, error, loading, live } = useFetch<any>(path, [], { gvr, namespace: ns || undefined });
  const fam = famOf(gvr);
  const sorted = useMemo(() => { const by = new Intl.Collator().compare; return [...(data?.items ?? [])].sort((a: any, b: any) => by(a.metadata.namespace ?? '', b.metadata.namespace ?? '') || by(a.metadata.name, b.metadata.name)); }, [data]);
  const text = useDeferredValue(filter); // typing stays quick, the list follows
  const items = useMemo(() => (text ? sorted.filter((o: any) => o.metadata.name.includes(text)) : sorted), [sorted, text]);
  const win = useRows(items.length);
  const known = kd?.kind ?? data?.resource?.kind ?? '', cols = Object.hasOwn(COLUMNS, known) ? COLUMNS[known] : [];
  const kind = kd?.kind ?? data?.resource?.kind ?? res;
  const namespaced = data?.resource?.namespaced ?? kd?.namespaced ?? true;

  return (
    <div className="page">
      <div className="page-head">
        <div className="title"><h1>{kind} <span className="small muted mono">{gvr.replace(/^core\//, '')}</span></h1>{kd && <p>{kd.ko} — {kd.concept}</p>}</div>
        <div className="actions">
          <span className={`badge ${live ? 'h-ok' : 'outline'}`} title="watch(resourceVersion) 기반 실시간 갱신"><Radio />{live ? '실시간' : '정지'}</span>
          <a className="btn primary" href={`#/apply?kind=${kind}&gvr=${encodeURIComponent(gvr)}`}><Plus />YAML로 만들기</a>
        </div>
      </div>
      {fam && <div className="tabs">{[fam[0], ...fam[1]].map((x) => <button key={x} className={x === gvr ? 'on' : ''} onClick={() => (location.hash = '#/r/' + x)}>{KINDS.find((k) => `${k.group || 'core'}/${k.version}/${k.resource}` === x)?.kind ?? x}</button>)}</div>}
      <div className="row" style={{ marginBottom: 10 }}>
        <div className="row" style={{ gap: 4 }}><Search size={15} className="muted" /><input className="input" placeholder="이름 검색" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="이름 검색" /></div>
        <input className="input mono" style={{ width: 260 }} placeholder="라벨 셀렉터 (예: app=web,tier!=db)" defaultValue={sel} onKeyDown={(e) => e.key === 'Enter' && setSel((e.target as HTMLInputElement).value)} aria-label="라벨 셀렉터" />
        <span className="small muted">{namespaced ? (ns ? `네임스페이스 ${ns}` : '모든 네임스페이스') : '클러스터 범위 리소스'} · {items.length}개</span>
      </div>
      {error?.code === 'not_served' ? (
        <div className="card"><Empty title={`${kind}: 이 클러스터에 설치되어 있지 않음`}>{error.message}</Empty>
          {kd && <div className="card-b"><Learn refs={kd.refs}>{kd.concept}</Learn></div>}</div>
      ) : <ErrorBox error={error} what={`${kind} 목록`} />}
      {loading && !data && <Loading />}
      {data && !items.length && <div className="card"><Empty title={`${kind}이(가) 없습니다`}>{ns ? `네임스페이스 ${ns}` : '전체'}{sel ? ` · 셀렉터 ${sel}` : ''}</Empty></div>}
      {items.length > 0 && (
        <div className="card listbox" ref={win.box} onScroll={win.onScroll} tabIndex={0} role="region" aria-label={`${kind} 목록`}>
          <table className="t" aria-rowcount={items.length + 1}><thead><tr><th>이름</th>{namespaced && !ns && <th>네임스페이스</th>}{cols.map((c) => <th key={c.h}>{c.h}</th>)}<th>생성</th></tr></thead>
            <tbody>{win.above > 0 && <tr className="gap" aria-hidden style={{ height: win.above }} />}{items.slice(win.from, win.to).map((o: any, i) => (
              <tr key={o.metadata.uid ?? o.metadata.name} aria-rowindex={win.from + i + 2} className="click" onClick={() => (location.hash = `#/o/${gvr}/${o.metadata.namespace ?? '_'}/${encodeURIComponent(o.metadata.name)}`)}>
                <td className="mono" style={{ fontWeight: 600 }}><a href={`#/o/${gvr}/${o.metadata.namespace ?? '_'}/${encodeURIComponent(o.metadata.name)}`} onClick={(e) => e.stopPropagation()}>{o.metadata.name}</a></td>
                {namespaced && !ns && <td className="mono small">{o.metadata.namespace}</td>}
                {cols.map((c) => <td key={c.h} className={c.mono ? 'mono small' : ''}>{c.f(o)}</td>)}
                <td className="small muted nowrap">{age(o.metadata.creationTimestamp)}</td>
              </tr>
            ))}{win.below > 0 && <tr className="gap" aria-hidden style={{ height: win.below }} />}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
