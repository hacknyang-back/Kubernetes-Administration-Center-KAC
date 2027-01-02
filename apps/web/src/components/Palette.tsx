// Ctrl+K: type a word, go there. Screens, kinds, lessons, the objects of this cluster, and a few switches.
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.ts';
import { useApp } from '../lib/state.tsx';
import { HN } from '../lib/hn-react.tsx';
import { NAV, FAMILIES } from '../lib/nav.ts';
import { order, routeFor, study } from '../lib/study.ts';
import { KINDS } from '../../../../packages/core/kinds.ts';

type Entry = { group: string; label: string; note?: string; words: string; run: () => void };
const to = (href: string) => () => { location.hash = href; };
const LOOK: Record<string, string> = { ember: '엠버', classic: '클래식', arena: '아레나', dense: '한 화면' };

/** The better match first: the whole label, its start, a word's start, anywhere. 0 = no match. Every word typed must be found. */
export function score(e: Pick<Entry, 'label' | 'words'>, query: string): number {
  const q = query.toLowerCase().split(/\s+/).filter(Boolean), l = e.label.toLowerCase(), w = `${l} ${e.words.toLowerCase()}`;
  if (!q.every((x) => w.includes(x))) return 0;
  return l === q.join(' ') ? 4 : l.startsWith(q[0]) ? 3 : q.some((x) => new RegExp(`(^|[^\\p{L}\\p{N}])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(w)) ? 2 : 1;
}

export function Palette({ onClose, onGuide }: { onClose: () => void; onGuide: () => void }) {
  const app = useApp(); const dlg = useRef<HTMLDialogElement>(null), list = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState(''), [at, setAt] = useState(0), [names, setNames] = useState<[gvr: string, ns: string, name: string][]>([]), [lessons, setLessons] = useState<Entry[]>([]), [unread, setUnread] = useState<string[]>([]);
  useEffect(() => { const d = dlg.current!; d.showModal(); return () => d.close(); }, []);
  useEffect(() => {
    const ac = new AbortController();
    if (app.session?.connected) api(`/names${app.ns ? `?namespace=${encodeURIComponent(app.ns)}` : ''}`, { signal: ac.signal }).then((r) => { setNames(r.names); setUnread([...Object.keys(r.unavailable), ...(r.partly.length ? [`${app.ns} 밖의 ${r.partly.join(', ')}`] : [])]); }).catch((e) => { if (e.name !== 'AbortError') setUnread(['이 클러스터의 모든 이름']); }); // without them the rest still works
    import('../../../../packages/core/lessons.ts').then((m) => { if (!ac.signal.aborted) setLessons(m.LESSONS.map((l) => ({ group: '레슨', label: l.title, note: `${l.level} · ${l.minutes}분`, words: `${l.id} ${l.summary} ${l.concepts?.join(' ') ?? ''} 배우기 레슨`, run: to(`#/learn/${l.id}`) }))); });
    return () => ac.abort();
  }, []);
  const fixed = useMemo<Entry[]>(() => [
    ...NAV.flatMap((s) => s.items!.map((i) => ({ group: '화면', label: i.label, note: s.label, words: `${i.id} ${s.label}`, run: to(i.href!) }))),
    ...Object.values(FAMILIES).flat().filter(([h]) => h.startsWith('r/')).map(([h, label]) => { const kd = KINDS.find((k) => h.endsWith(`/${k.version}/${k.resource}`)); return { group: '리소스 종류', label, note: '목록', words: `${kd?.kind ?? ''} ${h} 목록`, run: to(`#/${h}`) }; }),
    ...order.map((id) => ({ group: '정규 수업', label: study[id].label, note: `${study[id].minutes}분`, words: `${id} ${study[id].question} 배우기 배움터 수업 course`, run: to(routeFor(id)) })),
    { group: '바꾸기', label: '3분 길잡이 다시 보기', words: 'guide tour 처음 도움말', run: onGuide },
    { group: '바꾸기', label: '밝은 화면 / 어두운 화면 바꾸기', words: 'theme dark light 테마', run: () => HN.toggleTheme() },
    ...HN.getDesigns().map((d) => ({ group: '바꾸기', label: `디자인: ${LOOK[d] ?? d}`, words: `design look ${d} 화면 모양`, run: () => { HN.setDesign(d); } })),
  ], []);
  const objects = useMemo<Entry[]>(() => names.map(([gvr, ns, name]) => ({ group: '이 클러스터', label: name, note: `${KINDS.find((k) => gvr.endsWith(`/${k.version}/${k.resource}`))?.kind ?? gvr}${ns ? ` · ${ns}` : ''}`, words: `${gvr} ${ns}`, run: to(`#/o/${gvr}/${ns || '_'}/${encodeURIComponent(name)}`) })), [names]);
  const shown = useMemo(() => {
    const all = [...fixed, ...lessons, ...objects];
    if (!q.trim()) return all.filter((e) => e.group === '화면');
    return all.map((e) => [score(e, q.trim()), e] as const).filter(([s]) => s).sort((a, b) => b[0] - a[0]).slice(0, 40).map(([, e]) => e);
  }, [q, fixed, lessons, objects]);
  useEffect(() => { list.current?.querySelector(`#pal-${at}`)?.scrollIntoView({ block: 'nearest' }); }, [at, shown]);
  const pick = (e?: Entry) => { if (!e) return; onClose(); e.run(); };
  return (
    <dialog ref={dlg} className="palette" aria-label="바로가기" onClose={(e) => { if (e.target === e.currentTarget && !e.currentTarget.open) onClose(); }} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pal">
        <input autoFocus role="combobox" aria-expanded aria-controls="pal-list" aria-activedescendant={shown.length ? `pal-${at}` : undefined} aria-label="어디로 갈까요?" placeholder="어디로 갈까요? 예: 진단, pod, web, 롤링 업데이트" value={q}
          onChange={(e) => { setQ(e.target.value); setAt(0); }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return; // Enter that ends a Korean syllable is not a choice
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((i) => (shown.length ? (i + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length : 0)); }
            else if (e.key === 'Enter') { e.preventDefault(); pick(shown[at]); }
          }} />
        <div id="pal-list" role="listbox" aria-label="갈 수 있는 곳" ref={list}>
          {shown.map((e, i) => <div key={`${e.group}${e.label}${e.note}${i}`} id={`pal-${i}`} role="option" aria-selected={i === at} className="pal-i" onMouseMove={() => setAt(i)} onClick={() => pick(e)}><span className="g">{e.group}</span><b>{e.label}</b><small>{e.note}</small></div>)}
          {!shown.length && <p className="muted">찾은 것이 없어요. 다른 말로 찾아보세요. 영어 이름(pod, service)도 됩니다.</p>}
        </div>
        <div className="pal-f small muted"><kbd>↑</kbd><kbd>↓</kbd> 고르기 <kbd>Enter</kbd> 가기 <kbd>Esc</kbd> 닫기{unread.length > 0 && <span role="status"> · 읽지 못해 빠진 것(확인 못 함): {unread.join(', ')}</span>}</div>
      </div>
    </dialog>
  );
}
