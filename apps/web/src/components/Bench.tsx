// The practice bench: map, terminal, editor and a close look at what was clicked. Everything happens in the browser; no cluster is involved.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Play, Pause, SkipForward, FileText, FilePlus2, Save, X, CornerDownLeft, Terminal as TermIcon } from 'lucide-react';
import { buildNetwork } from '../../../../packages/core/network.ts';
import { normalizeEvent } from '../../../../packages/core/events.ts';
import { diagnose } from '../../../../packages/core/diagnose.ts';
import { mapOfNetwork, placeProblems } from '../../../../packages/core/cluster-map.ts';
import type { Bench as BenchState, BenchAct } from '../../../../packages/core/kube/bench.ts';
import { enter, prompt, unfinished } from '../../../../packages/core/kube/desk.ts';
import { at, copy, HOME, type World } from '../../../../packages/core/kube/world.ts';
import { ClusterMap, MapLegend } from './ClusterMap.tsx';
import { Card } from './ui.tsx';

type Props = { st: BenchState; onAct: (a: BenchAct) => void; playing: boolean; onPlay: (p: boolean) => void; onTick: () => void; selected: string | null; onSelect: (id: string | null) => void; /** commands offered as buttons */ chips?: string[]; /** show what the diagnosis finds on the map; off where finding it is the exercise */ tell?: boolean; wave?: number; map?: boolean };

/** What a command would answer now, without touching the cluster of the exercise. */
const peek = (w: World, line: string) => { const c = copy(w); c.at = 'desk'; c.root = false; c.cwd = HOME; try { return enter(c, line).out; } catch { return '[연습장] 이 객체는 자세히 보여 주지 못합니다. 터미널의 kubectl get … -o yaml로 보세요.'; } }; // drawn with the page: a throw here would take the whole page away

export function Bench({ st, onAct, playing, onPlay, onTick, selected, onSelect, chips = [], tell = true, wave = 0, map = true }: Props) {
  const [system, setSystem] = useState(false), w = st.w;
  const whole = useMemo(() => mapOfNetwork(buildNetwork(w.s)), [w]);
  const model = useMemo(() => (system ? whole : { ...whole, pods: whole.pods.filter((p) => !p.system), services: whole.services.filter((s) => !s.system) }), [whole, system]);
  const problems = useMemo(() => (tell ? placeProblems(whole, diagnose({ s: w.s, events: w.events.map(normalizeEvent), now: Date.parse(at(w.t)) })).filter((p) => p.finding.severity !== 'info') : []), [whole, tell]);
  return <div className="bench">
    <div className="sbx-bar">
      <button className="btn sm primary" data-coach="play" onClick={() => onPlay(!playing)}>{playing ? <><Pause />시간 멈추기</> : <><Play />시간 흐르게</>}</button>
      <button className="btn sm" onClick={onTick} disabled={playing}><SkipForward />1초</button><button className="btn sm" onClick={() => onAct({ type: 'pass', n: 15 })}><SkipForward />15초</button>
      <span className="tick mono small" aria-label="지난 시간">{Math.floor(w.t / 60)}분 {w.t % 60}초</span>{!playing && <span className="badge h-warn">시간이 멈춰 있어요</span>}<span className="grow" />
      {map && <label className="check"><input type="checkbox" checked={system} onChange={(e) => setSystem(e.target.checked)} />시스템 Pod 표시</label>}
    </div>
    {map && <><ClusterMap model={model} problems={problems} sel={selected} onSel={onSelect} label="연습용 클러스터 지도" wave={wave} /><MapLegend /></>}
    <div className="bench-main"><Terminal st={st} onAct={onAct} chips={chips} />{st.edit ? <Editor key={st.edit.path} doc={st.edit} onAct={onAct} /> : <Side map={map} w={w} selected={selected} onAct={onAct} />}</div>
  </div>;
}

/** On a narrow screen the terminal is far below the task. */
export const ToTerminal = () => <button className="btn sm to-term" onClick={() => { const i = document.getElementById('term-in'); i?.scrollIntoView({ block: 'center' }); i?.focus({ preventScroll: true }); }}><TermIcon />터미널로 가기</button>;

function Terminal({ st, onAct, chips }: { st: BenchState; onAct: (a: BenchAct) => void; chips: string[] }) {
  const [text, setText] = useState(''), [back, setBack] = useState(0), box = useRef<HTMLDivElement>(null), input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { const b = box.current; if (b) b.scrollTop = b.scrollHeight; if (document.activeElement === input.current) input.current?.scrollIntoView({ block: 'nearest' }); }, [st.log]);
  const run = (line: string) => { setText(''); setBack(0); onAct({ type: 'cmd', line }); };
  const key = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return; // the Enter that ends a Korean syllable is not a command
    if (e.key === 'Enter' && !e.shiftKey) { if (unfinished(text)) return; e.preventDefault(); run(text); }
    else if (e.ctrlKey && e.key === 'c' && input.current!.selectionStart === input.current!.selectionEnd) { e.preventDefault(); setText(''); setBack(0); }
    else if (e.ctrlKey && e.key === 'l') { e.preventDefault(); onAct({ type: 'cmd', line: 'clear' }); }
    else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !text.includes('\n')) { const n = Math.min(st.typed.length, Math.max(0, back + (e.key === 'ArrowUp' ? 1 : -1))); if (n === back) return; e.preventDefault(); setBack(n); setText(n ? st.typed[st.typed.length - n] : ''); }
  };
  return <section className="bterm" aria-label="터미널">
    <div className="bterm-h"><TermIcon size={14} /><b>터미널</b><span className="small">Enter 실행 · Shift+Enter 줄 바꿈 · ↑ 지난 명령</span></div>
    <div className="bterm-b" ref={box} role="log" aria-live="polite" tabIndex={0} aria-label="터미널 출력" onClick={() => { if (!String(getSelection())) input.current?.focus({ preventScroll: true }); }}>
      {!st.log.length && <p className="bterm-0">연습용 클러스터에 연결된 터미널입니다. <code>kubectl get pods</code>부터 쳐 보세요. <code>k</code>는 <code>kubectl</code>의 줄임말입니다.</p>}
      {st.log.map((l, i) => l.k === 'in' ? <pre key={i} className="in"><span className="p">{l.at}</span>{l.text}</pre> : <pre key={i} className={l.k}>{l.text.replace(/\n$/, '')}</pre>)}
    </div>
    <div className="bterm-i"><label className="p" htmlFor="term-in">{prompt(st.w)}</label><textarea id="term-in" ref={input} data-coach="terminal" rows={Math.min(12, text.split('\n').length)} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={key} spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" aria-label="명령 입력" /><button className="btn sm" onClick={() => run(text)} aria-label="실행"><CornerDownLeft /></button></div>
    {chips.length > 0 && <div className="bterm-c" aria-label="자주 쓰는 명령">{chips.map((c) => <button key={c} className="chip" onClick={() => { setText(c); input.current?.focus({ preventScroll: true }); }}>{c}</button>)}</div>}
  </section>;
}

function Editor({ doc, onAct }: { doc: { path: string; text: string }; onAct: (a: BenchAct) => void }) {
  const [text, setText] = useState(doc.text), save = () => onAct({ type: 'save', path: doc.path, text });
  const name = doc.path.replace(/^@edit\//, 'kubectl edit ').replace(/^@([^:]+):(root|user):/, '$1:').replace(`${HOME}/`, '~/');
  return <Card className="bench-side" title={<h3 className="row mono"><FileText size={15} />{name}</h3>} actions={<><button className="btn sm primary" onClick={save}><Save />저장</button><button className="btn sm" onClick={() => onAct({ type: 'close' })}><X />닫기</button></>}>
    <textarea className="input bench-ed" autoFocus value={text} spellCheck={false} aria-label={`${name} 편집`} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); } }} />
    <p className="small muted">Ctrl+S로 저장합니다. {doc.path.startsWith('@edit/') ? '저장하면 바로 클러스터에 반영됩니다.' : doc.path.startsWith('@') ? '노드에 있는 파일입니다.' : '저장만으로는 클러스터가 바뀌지 않습니다. kubectl apply -f로 적용하세요.'}</p>
  </Card>;
}

const LOOKS: Record<'pod' | 'svc' | 'node', [string, string][]> = { pod: [['describe', '자세히'], ['logs', '로그'], ['yaml', 'YAML']], svc: [['describe', '자세히'], ['yaml', 'YAML']], node: [['describe', '자세히'], ['yaml', 'YAML']] };
function Side({ map, w, selected, onAct }: { map: boolean; w: World; selected: string | null; onAct: (a: BenchAct) => void }) {
  const [tab, setTab] = useState('describe'), kind = selected?.slice(0, selected.indexOf(':')) as keyof typeof LOOKS | undefined, [ns, name] = (() => { const id = selected?.slice(selected.indexOf(':') + 1) ?? ''; return id.includes('/') ? id.split('/') : ['', id]; })();
  const on = kind && LOOKS[kind].some(([t]) => t === tab) ? tab : 'describe', at = ns ? ` -n ${ns}` : '', cmd = !kind ? '' : on === 'logs' ? `kubectl logs ${name}${at} --all-containers --tail=60` : on === 'yaml' ? `kubectl get ${kind} ${name}${at} -o yaml` : `kubectl describe ${kind} ${name}${at}`;
  const said = useMemo(() => (cmd ? peek(w, cmd) : ''), [w, cmd]);
  const files = Object.keys(w.files).filter((f) => f.startsWith(`${HOME}/`) && !f.endsWith('/.keep')).sort();
  if (kind) return <Card className="bench-side" title={<h3 className="mono">{name}</h3>}>
    <div className="tabs" role="tablist">{LOOKS[kind].map(([t, l]) => <button key={t} role="tab" aria-selected={on === t} className={on === t ? 'on' : ''} onClick={() => setTab(t)}>{l}</button>)}</div>
    <div className="small muted">같은 내용을 보는 명령: <code>{cmd}</code></div><pre className="bench-out" tabIndex={0}>{said || '(출력 없음)'}</pre>
  </Card>;
  return <Card className="bench-side" title={<h3>파일과 살펴보기</h3>} actions={<button className="btn sm" onClick={() => { const n = window.prompt('새 파일 이름 (예: pod.yaml)')?.trim(); if (n) onAct({ type: 'open', path: `${HOME}/${n.replace(/^[~/]+/, '')}` }); }}><FilePlus2 />새 파일</button>}>
    {map && <p className="small">지도에서 Pod, Service, 노드를 누르면 여기에 자세한 내용이 나옵니다.</p>}
    {files.length > 0 ? <ul className="bench-files">{files.map((f) => <li key={f}><button className="btn sm" onClick={() => onAct({ type: 'open', path: f })}><FileText /><span className="mono">~/{f.slice(HOME.length + 1)}</span></button></li>)}</ul> : <p className="small muted">아직 파일이 없습니다. 새 파일을 만들어 YAML을 쓰고 <code>kubectl apply -f 이름</code>으로 적용할 수 있습니다.</p>}
  </Card>;
}
