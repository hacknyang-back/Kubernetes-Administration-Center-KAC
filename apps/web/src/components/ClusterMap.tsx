// The cluster as a living picture. Pods are cubes (solid = running, outline = not there yet), nodes the floors they stand on, Services the doors above.
// What changes, moves: a new Pod drops in, a Pod that goes fades, a Pod whose state changed sends out one ring. Nothing moves by itself.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { layoutMap, nextInDirection, type GroupAt, type Layout, type MapModel, type MapPod, type MapProblem, type NodeAt, type PodAt, type Tone } from '../../../../packages/core/cluster-map.ts';

const WORD: Record<Tone, string> = { ok: '정상', warn: '주의', err: '오류', info: '진행 중', idle: '끝남·대기', unknown: '미확인' };
const SIGN: Partial<Record<Tone, ReactNode>> = {
  err: <path className="sg" d="M-4-4 4 4M4-4-4 4" />, warn: <path className="sg" d="M0-5.5V1M0 4.6v.4" />, info: <path className="sg" d="M-4.5 0h.1M0 0h.1M4.4 0h.1" />, idle: <path className="sg" d="M-4.5 0-1 3.5 5-3.5" />, unknown: <path className="sg" d="M-2.5-3a2.6 2.6 0 1 1 3.6 2.4C0 0 0 .6 0 1.4M0 4.6v.3" />,
};
export type Trace = { hops: { anchor: string; ok?: boolean }[]; hop: number };
type Props = { model: MapModel; problems?: MapProblem[]; sel?: string | null; onSel?: (id: string | null) => void; dim?: (p: MapPod) => boolean; trace?: Trace | null; showIso?: boolean; label?: string; /** runs one wave of light over the map each time it grows: something was repaired */ wave?: number; children?: ReactNode };

/** Shapes used by every cube; the colour comes from the group that uses them. */
const Shapes = () => <defs>
  <symbol id="kc" viewBox="-16 -16 32 32" overflow="visible"><path d="M0-15 13-7.5v15L0 15-13 7.5v-15z" fill="currentColor" /><path d="M0-15 13-7.5 0 0-13-7.5z" fill="#fff" opacity=".34" /><path d="M13-7.5v15L0 15V0z" fill="#000" opacity=".2" /></symbol>
  <symbol id="kh" viewBox="-16 -16 32 32" overflow="visible"><path d="M0-14 12.2-7v14L0 14-12.2 7v-14zM0 0v14M0 0l12.2-7M0 0-12.2-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeDasharray="3.4 2.6" /></symbol>
  <pattern id="kac-hatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="12" fill="var(--err)" opacity=".14" /></pattern>
</defs>;

const Cube = memo(function Cube({ id, name, tone, status, x, y, r, hollow, iso, dim, on, tab, fresh }: { id: string; name: string; tone: Tone; status: string; x: number; y: number; r: number; hollow: boolean; iso: boolean; dim: boolean; on: boolean; tab: boolean; fresh: boolean }) {
  const [born] = useState(fresh), was = useRef(tone + status), [beat, setBeat] = useState(0);
  useEffect(() => { if (was.current !== tone + status) { was.current = tone + status; setBeat((b) => b + 1); } }, [tone, status]);
  return <g className={`mp t-${tone} ${hollow ? 'hollow' : ''} ${dim ? 'dim' : ''} ${on ? 'on' : ''} ${born ? 'born' : ''}`} data-anchor={id} role="button" tabIndex={tab ? 0 : -1} aria-pressed={on} aria-label={`Pod ${name}, ${WORD[tone]}, ${status}`} style={{ transform: `translate(${x}px,${y}px)` }}>
    {beat > 0 && <circle key={beat} className="ring" r={r + 3} />}
    <g className="body" transform={`scale(${r / 16})`}>
      {on && <circle className="halo" r="21" />}{iso && <circle className="iso" r="19" />}
      <use href={hollow ? '#kh' : '#kc'} x="-16" y="-16" width="32" height="32" />
      {SIGN[tone]}
    </g>
  </g>;
});

/** The map draws itself; what a click means is decided by the page. Give it a stable `model` (useMemo): it is laid out again for every new one. */
export function ClusterMap({ model, problems = [], sel = null, onSel, dim, trace, showIso = false, label = '클러스터 지도', wave = 0, children }: Props) {
  const box = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0), [hover, setHover] = useState<string | null>(null), [cursor, setCursor] = useState<string | null>(null), [opened, setOpened] = useState<string | null>(null);
  useLayoutEffect(() => { const el = box.current!; const read = () => setWidth(el.clientWidth); read(); const ro = new ResizeObserver(read); ro.observe(el); return () => ro.disconnect(); }, []);
  const selNode = sel?.startsWith('node:') ? sel.slice(5) : null; useEffect(() => { if (selNode) setOpened(selNode); }, [selNode]);
  const pin = useMemo(() => [sel, ...(trace?.hops ?? []).map((h) => h.anchor)].filter((a) => a?.startsWith('svc:')).map((a) => a!.slice(4)), [sel, trace?.hops]);
  const lay = useMemo(() => (width ? layoutMap(model, width, { open: opened, pin }) : null), [model, width, opened, pin]);

  // Pods that were here a moment ago fade out where they stood
  const before = useRef<Layout | null>(null), [ghosts, setGhosts] = useState<PodAt[]>([]);
  useEffect(() => {
    const old = before.current; before.current = lay; if (!old || !lay || !old.detail || !lay.detail || old.width !== lay.width) return;
    const now = new Set(model.pods.map((p) => p.id)), gone = [...old.trays, ...old.nodes].flatMap((b) => b.groups).flatMap((g) => g.pods).filter((p) => !now.has(p.pod.id));
    if (!gone.length) return;
    setGhosts(gone); const h = setTimeout(() => setGhosts([]), 700); return () => clearTimeout(h);
  }, [lay]);
  const settled = useRef(false); useEffect(() => { if (lay) settled.current = true; }, [lay]);

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!lay) return <div className="cmap" ref={box} style={{ minHeight: 320 }} />;
  const at = lay.at, bad = new Set(problems.map((p) => p.at)), first = cursor && at.has(cursor) ? cursor : sel && at.has(sel) ? sel : problems.find((p) => p.at && at.has(p.at))?.at ?? at.keys().next().value;
  const idOf = (e: { target: EventTarget }) => { const a = (e.target as Element).closest?.('[data-for],[data-anchor]'); return a?.getAttribute('data-for') ?? a?.getAttribute('data-anchor') ?? null; };
  const key = (e: KeyboardEvent) => {
    const id = idOf(e); if (!id) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSel?.(sel === id ? null : id); }
    else if (e.key === 'Escape' && sel) onSel?.(null);
    else if (e.key.startsWith('Arrow')) { const to = nextInDirection(at, id, e.key); e.preventDefault(); if (to) { setCursor(to); box.current!.querySelector<SVGGElement>(`[data-anchor="${CSS.escape(to)}"]`)?.focus(); } }
  };
  const cube = (p: PodAt) => <Cube key={p.pod.id} id={`pod:${p.pod.id}`} name={p.pod.id} tone={p.pod.tone} status={p.pod.status} x={p.x} y={p.y} r={p.r} hollow={p.pod.hollow} iso={showIso && !!p.pod.isolated} dim={!!dim?.(p.pod)} on={sel === `pod:${p.pod.id}`} tab={first === `pod:${p.pod.id}`} fresh={settled.current && lay.detail} />;
  const group = (g: GroupAt) => <g key={g.key} className={g.system ? 'mg sys' : 'mg'}>
    {g.label && <text className="mg-l" data-for={`pod:${(g.pods.find((p) => p.pod.tone !== 'ok') ?? g.pods[0])?.pod.id}`} x={g.x} y={g.y + 10}>{g.label}</text>}
    {g.note && <text className={`mg-n t-${g.tone}`} x={g.x} y={g.y + g.h - 3}>{g.note}</text>}
    {g.more > 0 && <text className="mg-n" x={g.x + g.w} y={g.y + 14} textAnchor="end">+{g.more}</text>}
    {g.pods.map(cube)}</g>;

  // the doors and Pods that belong together
  const links = sel?.startsWith('svc:') ? model.services.filter((s) => `svc:${s.id}` === sel) : sel?.startsWith('pod:') ? model.services.filter((s) => s.ends.some((e) => `pod:${e.pod}` === sel)) : [];
  const lines = links.flatMap((s) => s.ends.filter((e) => sel!.startsWith('svc:') || `pod:${e.pod}` === sel).map((e) => ({ key: `${s.id}>${e.pod}`, ready: e.ready, a: at.get(`svc:${s.id}`), b: at.get(`pod:${e.pod}`) }))).filter((l) => l.a && l.b).slice(0, 60);
  const drop = (a: { x: number; y: number }, b: { x: number; y: number }) => `M${a.x},${a.y} C${a.x},${a.y + Math.max(30, (b.y - a.y) * 0.45)} ${b.x},${b.y - Math.max(34, (b.y - a.y) * 0.4)} ${b.x},${b.y - 12}`;
  const arc = (ps: { x: number; y: number }[]) => ps.slice(1).map((b, i) => { const a = ps[i], bend = Math.min(60, Math.abs(a.x - b.x) / 4 + 20); return `${i ? '' : `M${a.x},${a.y} `}Q${(a.x + b.x) / 2},${Math.min(a.y, b.y) - bend} ${b.x},${b.y}`; }).join(' ');
  const hops = (trace?.hops ?? []).map((h) => at.get(h.anchor)), all = hops.filter((p) => !!p), done = hops.slice(0, (trace?.hop ?? 0) + 1).filter((p) => !!p), fail = trace?.hops[trace.hop]?.ok === false;
  const tip = hover, spot = tip && at.get(tip), said = tip ? describe(tip, model, problems) : null;

  return (
    <div className="cmap" ref={box}>
      <svg width={lay.width} height={lay.height} role="group" aria-label={`${label}. 화살표 키로 옮겨 다니고 Enter로 고릅니다.`} onClick={(e) => { const id = idOf(e); if (id) { setCursor(id); onSel?.(id === sel ? null : id); } }} onKeyDown={key}
        onPointerOver={(e) => setHover(idOf(e))} onPointerLeave={() => setHover(null)} onFocus={(e) => { const id = idOf(e); if (id && (e.target as Element).matches(':focus-visible')) setHover(id); }} onBlur={() => setHover(null)}>
        <Shapes />
        {lay.services.length > 0 && <text className="band" x={14} y={24}>Service — 요청이 들어오는 문</text>}
        {lay.servicesMore > 0 && <text className="band" x={lay.width - 14} y={24} textAnchor="end">외 {lay.servicesMore}개는 네트워크 화면에</text>}
        {lay.services.map(({ service: s, x, y, w, h }) => {
          const id = `svc:${s.id}`, tone: Tone = s.ready === null ? 'unknown' : s.ready ? 'ok' : s.hasSelector ? 'err' : 'idle';
          return <g key={s.id} className={`msvc t-${tone} ${sel === id ? 'on' : ''} ${s.system ? 'sys' : ''} ${bad.has(id) ? 'bad' : ''}`} data-anchor={id} role="button" tabIndex={first === id ? 0 : -1} aria-pressed={sel === id} aria-label={`Service ${s.id}, ${s.type}, 준비된 Pod ${s.ready ?? '미확인'}/${s.total}`}>
            <rect x={x} y={y} width={w} height={h} /><path className="door" d={`M${x + 12},${y + 25} v-11 a5.5 5.5 0 0 1 11 0 v11 M${x + 9.5},${y + 25} h16`} />
            <text className="nm" x={x + 32} y={y + 21.5}>{s.name.length > 22 ? `${s.name.slice(0, 21)}…` : s.name}</text>
            <text className="ct" x={x + w - 10} y={y + 21.5} textAnchor="end">{s.ready === null ? '?' : s.ready === 0 && s.hasSelector ? '✕ 0' : `${s.ready}/${s.total}`}</text>
          </g>;
        })}
        {lay.trays.map((t) => <g key={t.label} className="mtray"><rect x={t.x} y={t.y} width={t.w} height={t.h} /><text className="band" x={t.x + 12} y={t.y + 20}>{t.label}</text>{t.groups.map(group)}</g>)}
        {lay.nodes.map((n) => <Floor key={n.node.id} n={n} detail={lay.detail} on={sel === `node:${n.node.id}`} bad={bad.has(`node:${n.node.id}`)} tab={first === `node:${n.node.id}`} hot={!!trace?.hops.some((h) => h.anchor === `node:${n.node.id}`)}>{n.groups.map(group)}</Floor>)}
        {ghosts.map((p) => <g key={`gone-${p.pod.id}`} className={`mp gone t-${p.pod.tone}`} style={{ transform: `translate(${p.x}px,${p.y}px)` }} aria-hidden><g transform={`scale(${p.r / 16})`}><use href="#kc" x="-16" y="-16" width="32" height="32" /></g></g>)}
        <g className="mlines" aria-hidden>
          {lines.map((l, i) => { const d = drop(l.a!, l.b!); return <g key={l.key} className={l.ready ? '' : 'nr'}><path d={d} />{l.ready && !still && i < 12 && <circle className="pk" r="4.5"><animateMotion dur="1.1s" begin={`${(i % 4) * 0.12}s`} repeatCount="3" fill="freeze" path={d} /></circle>}</g>; })}
          {all.length > 1 && <path className="tr-all" d={arc(all)} />}
          {done.length > 1 && <path className={`tr-done ${fail ? 'fail' : ''}`} d={arc(done)} />}
          {done.length > 0 && (() => { const b = done[done.length - 1], a = done[Math.max(0, done.length - 2)]; return <circle key={trace!.hop} r="7" className={`pk ${fail ? 'fail' : ''}`} cx={b.x} cy={b.y}>{!still && <><animate attributeName="cx" from={a.x} to={b.x} dur=".8s" fill="freeze" /><animate attributeName="cy" from={a.y} to={b.y} dur=".8s" fill="freeze" /></>}</circle>; })()}
          {wave > 0 && <circle key={wave} className="wave" cx={lay.width / 2} cy={lay.height / 2} r={Math.hypot(lay.width, lay.height) / 2} />}
        </g>
      </svg>
      {spot && said && <div className={`mtip ${spot.y < 90 ? 'below' : ''}`} style={{ left: Math.min(Math.max(spot.x, 120), lay.width - 120), top: spot.y }} aria-hidden><b>{said.title}</b><span>{said.text}</span>{said.problem && <em>{said.problem}</em>}</div>}
      {children}
    </div>
  );
}

function Floor({ n, detail, on, bad, tab, hot, children }: { n: NodeAt; detail: boolean; on: boolean; bad: boolean; tab: boolean; hot: boolean; children: ReactNode }) {
  const { node, x, y, w, h } = n, total = n.count || 1, full = detail || n.groups.some((g) => g.key !== 'bad'); let sx = x + 12;
  const state = node.ready ? (node.cordoned ? 'Ready · 새 Pod 안 받음' : 'Ready') : 'NotReady';
  const name = node.id.length > Math.floor((w - 40) / 7.6) ? `${node.id.slice(0, Math.floor((w - 48) / 7.6))}…` : node.id;
  return <g className={`mnode ${node.ready ? '' : 'down'} ${node.cordoned ? 'cordoned' : ''} ${on ? 'on' : ''} ${hot ? 'hot' : ''} ${node.cp ? 'cp' : ''}`}>
    <rect className="floor" x={x} y={y} width={w} height={h} />{!node.ready && <rect className="hatch" x={x} y={y} width={w} height={h} fill="url(#kac-hatch)" />}
    <g className="nh" data-anchor={`node:${node.id}`} role="button" tabIndex={tab ? 0 : -1} aria-pressed={on} aria-label={`노드 ${node.id}, ${state}, Pod ${n.count}개${n.bad ? `, 문제 ${n.bad}개` : ''}`}>
      <rect className="hit" x={x} y={y} width={w} height={full ? 44 : h} />
      <text className="nn" x={x + 12} y={y + 21}>{name}</text>
      <text className={`ns ${node.ready ? 't-ok' : 't-err'}`} x={x + 12} y={y + 36}>{node.ready ? '●' : '✕'} {state}{node.cp ? ' · 컨트롤 플레인' : ''}</text>
      <text className={`nc ${bad ? 't-err' : ''}`} x={x + w - 12} y={y + 21} textAnchor="end">{n.bad ? `! ${n.bad}` : ''}</text>
    </g>
    {!full && <g className="bar"><text className="mg-n" x={x + 12} y={y + 56}>Pod {n.count}</text>{n.tones.map(([t, k]) => { const bw = ((w - 24) * k) / total, r = <rect key={t} className={`t-${t}`} x={sx} y={y + 62} width={Math.max(2, bw - 1)} height="6" />; sx += bw; return r; })}</g>}
    {children}
  </g>;
}

function describe(id: string, m: MapModel, problems: MapProblem[]): { title: string; text: string; problem?: string } | null {
  const [kind, key] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)], problem = problems.find((p) => p.at === id)?.finding.title;
  if (kind === 'pod') { const p = m.pods.find((x) => x.id === key); return p ? { title: p.name, text: `${p.ns} · ${p.status}`, problem } : null; }
  if (kind === 'svc') { const s = m.services.find((x) => x.id === key); return s ? { title: s.name, text: `${s.ns} · ${s.type} · 준비된 Pod ${s.ready ?? '미확인'}/${s.total}`, problem } : null; }
  const n = m.nodes.find((x) => x.id === key); return n ? { title: n.id, text: `${n.cp ? '컨트롤 플레인' : '워커 노드'} · ${n.ready ? 'Ready' : 'NotReady'}`, problem } : null;
}

export function MapLegend({ iso }: { iso?: boolean }) {
  const one = (tone: Tone, text: string, hollow = false) => <span><svg className={`mp t-${tone}`} width="20" height="20" viewBox="-16 -16 32 32" aria-hidden><use href={hollow ? '#kh' : '#kc'} x="-16" y="-16" width="32" height="32" />{SIGN[tone]}</svg>{text}</span>;
  return <div className="legend maplegend" aria-label="큐브 모양의 뜻">{one('ok', '잘 돌아감')}{one('warn', '주의')}{one('err', '오류')}{one('info', '시작하는 중', true)}{one('idle', '일을 마침')}{iso && <span><i className="isoring" />NetworkPolicy가 지킴</span>}</div>;
}
