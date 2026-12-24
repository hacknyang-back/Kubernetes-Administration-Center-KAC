// The living cluster map: one model for the real cluster and for the simulators, and a layout that is computed, not measured,
// so it can be tested and stays cheap with thousands of Pods.
import type { Finding } from './diagnose.ts';

export type Tone = 'ok' | 'warn' | 'err' | 'info' | 'idle' | 'unknown';
export type MapPod = { id: string; name: string; ns: string; app: string; node: string | null; tone: Tone; status: string; /** part of the cluster itself, drawn smaller */ system: boolean; /** has no container running yet: drawn as an outline */ hollow: boolean; /** a NetworkPolicy selects it */ isolated?: boolean };
export type MapNode = { id: string; cp: boolean; ready: boolean; cordoned: boolean };
export type MapService = { id: string; name: string; ns: string; type: string; ready: number | null; total: number; system: boolean; hasSelector: boolean; ends: { pod: string; ready: boolean }[] };
export type MapProblem = { /** what to point at: pod:…, svc:…, node:… or null when the map has no place for it */ at: string | null; finding: Finding };
export type MapModel = { nodes: MapNode[]; pods: MapPod[]; services: MapService[] };

const BAD: Record<Tone, number> = { err: 3, warn: 2, unknown: 1, info: 1, idle: 0, ok: 0 };
export const worst = (pods: { tone: Tone }[]): Tone => pods.reduce<Tone>((w, p) => (BAD[p.tone] > BAD[w] ? p.tone : w), 'ok');

/** The name people gave it: ReplicaSet/web-6d4cf56db6 → web, a static Pod etcd-cp1 on cp1 → etcd. */
export function appName(owner: string | null, name: string, node: string | null): string {
  const [kind, n] = owner?.split('/') ?? [];
  if (kind === 'ReplicaSet') return n.replace(/-[a-z0-9]+$/, '');
  if (kind === 'Job') return n.replace(/-\d{6,}$/, '');
  if (n && kind !== 'Node') return n;
  return node && name.endsWith(`-${node}`) ? name.slice(0, -node.length - 1) : name;
}

/** From /api/network. */
export function mapOfNetwork(net: { nodes: any[]; pods: any[]; services: any[] }): MapModel {
  return {
    nodes: net.nodes.map((n) => ({ id: n.name, cp: n.roles.includes('control-plane'), ready: n.ready, cordoned: !!n.unschedulable })),
    pods: net.pods.map((p) => ({ id: `${p.namespace}/${p.name}`, name: p.name, ns: p.namespace, app: appName(p.owner, p.name, p.node), node: p.node, tone: p.health, status: p.status, system: p.role !== 'workload', isolated: p.ingressIsolated || p.egressIsolated, hollow: !p.node || ['Pending', 'ContainerCreating', 'PodInitializing'].includes(p.status) })),
    services: net.services.map((s) => ({ id: `${s.namespace}/${s.name}`, name: s.name, ns: s.namespace, type: s.type, ready: s.readyCount.value, total: s.endpoints.length, system: s.namespace === 'kube-system' || (s.namespace === 'default' && s.name === 'kubernetes'), hasSelector: !!s.selector, ends: s.endpoints.filter((e: any) => e.pod).map((e: any) => ({ pod: `${s.namespace}/${e.pod}`, ready: e.ready })) })),
  };
}

/** Findings with their place on the map. A Deployment's problem points at one of its Pods. */
export function placeProblems(m: MapModel, findings: Finding[]): MapProblem[] {
  const pods = new Set(m.pods.map((p) => p.id)), svcs = new Set(m.services.map((s) => s.id)), nodes = new Set(m.nodes.map((n) => n.id));
  return findings.map((finding) => {
    const { kind, namespace, name } = finding.resource; const id = `${namespace}/${name}`;
    if (kind === 'Pod' && pods.has(id)) return { at: `pod:${id}`, finding };
    if (kind === 'Service' && svcs.has(id)) return { at: `svc:${id}`, finding };
    if (kind === 'Node' && nodes.has(name)) return { at: `node:${name}`, finding };
    const mine = m.pods.filter((p) => p.ns === namespace && p.app === name).sort((a, b) => BAD[b.tone] - BAD[a.tone])[0];
    return { at: ['Deployment', 'StatefulSet', 'DaemonSet', 'Job'].includes(kind) && mine ? `pod:${mine.id}` : null, finding };
  });
}

// ── layout
export type PodAt = { pod: MapPod; x: number; y: number; r: number };
export type GroupAt = { key: string; label: string; ns: string; note: string; tone: Tone; system: boolean; x: number; y: number; w: number; h: number; pods: PodAt[]; more: number };
export type NodeAt = { node: MapNode; x: number; y: number; w: number; h: number; groups: GroupAt[]; count: number; bad: number; tones: [Tone, number][] };
export type ServiceAt = { service: MapService; x: number; y: number; w: number; h: number };
export type TrayAt = { label: string; x: number; y: number; w: number; h: number; groups: GroupAt[] };
export type Layout = { width: number; height: number; detail: boolean; services: ServiceAt[]; servicesMore: number; trays: TrayAt[]; nodes: NodeAt[]; at: Map<string, { x: number; y: number }> };

const PAD = 14, GAP = 12, HEAD = 40;
/** More Pods than this are drawn as one tile per node: its count, and only the Pods that need attention. */
export const DETAIL_MAX = 300;
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const byTrouble = (a: MapPod, b: MapPod) => BAD[b.tone] - BAD[a.tone] || a.id.localeCompare(b.id);

function groupsOf(pods: MapPod[], inner: number): GroupAt[] {
  const by = new Map<string, MapPod[]>();
  for (const p of pods) { const k = `${p.ns}/${p.app}`; const l = by.get(k); if (l) l.push(p); else by.set(k, [p]); }
  const list = [...by].map(([key, ps]) => ({ key, ps: ps.sort(byTrouble), system: ps[0].system })).sort((a, b) => +a.system - +b.system || a.key.localeCompare(b.key));
  let x = 0, y = 0, row = 0, wasSystem = false;
  return list.map(({ key, ps, system }) => {
    const r = system ? 9 : 15, step = Math.ceil(r * 1.74) + 4, tone = worst(ps);
    const label = cut(ps[0].app, system ? 22 : 20), note = tone === 'err' || tone === 'warn' ? cut(ps[0].status, 24) : '';
    const perRow = Math.max(1, Math.min(ps.length, Math.floor((inner + 4) / step))), rows = Math.ceil(ps.length / perRow);
    const w = Math.min(inner, Math.max(perRow * step, Math.ceil(label.length * (system ? 6.2 : 7.2)), Math.ceil(note.length * 6.4)) + 6);
    const h = 16 + rows * (r * 2 + 3) + (note ? 15 : 0);
    if ((x && x + w > inner) || (system && !wasSystem && x)) { x = 0; y += row + 8; row = 0; }
    wasSystem = system;
    const g: GroupAt = { key, label, ns: ps[0].ns, note, tone, system, x, y, w, h, more: 0, pods: ps.map((pod, i) => ({ pod, r, x: x + (i % perRow) * step + step / 2 - 2, y: y + 16 + Math.floor(i / perRow) * (r * 2 + 3) + r })) };
    x += w + 10; row = Math.max(row, h);
    return g;
  });
}
const heightOf = (gs: GroupAt[]) => gs.reduce((h, g) => Math.max(h, g.y + g.h), 0);
const shift = (gs: GroupAt[], dx: number, dy: number): GroupAt[] => gs.map((g) => ({ ...g, x: g.x + dx, y: g.y + dy, pods: g.pods.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) }));
function tones(pods: MapPod[]): [Tone, number][] {
  const n = new Map<Tone, number>(); for (const p of pods) n.set(p.tone, (n.get(p.tone) ?? 0) + 1);
  return (['ok', 'info', 'idle', 'unknown', 'warn', 'err'] as Tone[]).filter((t) => n.has(t)).map((t) => [t, n.get(t)!]);
}
/** The Pods of a tile: the ones in trouble, in one line. */
function troubled(pods: MapPod[], inner: number): GroupAt[] {
  const bad = pods.filter((p) => BAD[p.tone] >= 2).sort(byTrouble); if (!bad.length) return [];
  const fit = Math.max(1, Math.floor((inner - 30) / 22)), shown = bad.slice(0, fit);
  return [{ key: 'bad', label: '', ns: '', note: '', tone: worst(bad), system: false, x: 0, y: 0, w: inner, h: 22, more: bad.length - shown.length, pods: shown.map((pod, i) => ({ pod, r: 9, x: i * 22 + 10, y: 10 })) }];
}

export function layoutMap(m: MapModel, width: number, opt: { /** draw every Pod of this node even when the map shows tiles */ open?: string | null; /** Services that must have a place */ pin?: string[] } = {}): Layout {
  const W = Math.max(280, Math.floor(width)), detail = m.pods.length <= DETAIL_MAX, at = new Map<string, { x: number; y: number }>();
  let y = PAD;
  // ── Services: the doors on top. What is broken comes first, the cluster's own last.
  const broken = (s: MapService) => s.ready === 0 && s.hasSelector;
  const sorted = [...m.services].sort((a, b) => +broken(b) - +broken(a) || +a.system - +b.system || a.id.localeCompare(b.id)), pinned = new Set(opt.pin);
  const services: ServiceAt[] = []; let x = PAD, rows = 1; const maxRows = W < 500 ? 4 : 3;
  y += 20;
  // a chosen Service keeps its place; only one that would not fit is moved to the front
  const wide = (s: MapService) => Math.min(W - 2 * PAD, 58 + cut(s.name, 22).length * 7.4 + 26);
  const end = (() => { let px = PAD, row = 1; return sorted.findIndex((s) => { if (px > PAD && px + wide(s) > W - PAD) { row++; px = PAD; } px += wide(s) + 8; return row > maxRows; }); })();
  if (end >= 0 && sorted.slice(end).some((s) => pinned.has(s.id))) sorted.sort((a, b) => +pinned.has(b.id) - +pinned.has(a.id));
  for (const service of sorted) {
    const w = wide(service);
    if (x > PAD && x + w > W - PAD) { if (rows === maxRows) break; rows++; x = PAD; y += 42; }
    services.push({ service, x, y, w, h: 34 }); at.set(`svc:${service.id}`, { x: x + w / 2, y: y + 34 }); x += w + 8;
  }
  y += services.length ? 34 + 26 : 0;
  // ── Pods without a place
  const known = new Set(m.nodes.map((n) => n.id)), trays: TrayAt[] = [];
  const tray = (label: string, pods: MapPod[]) => {
    if (!pods.length) return;
    let gs = groupsOf(detail ? pods : [...pods].sort(byTrouble).slice(0, 60), W - 2 * PAD - 24);
    if (!detail && pods.length > 60) gs = gs.map((g, i) => (i === gs.length - 1 ? { ...g, more: pods.length - 60 } : g));
    const h = heightOf(gs) + 40, w = Math.min(W - 2 * PAD, Math.max(label.length * 9, ...gs.map((g) => g.x + g.w)) + 28), last = trays.at(-1);
    if (last && last.x + last.w + GAP + w <= W - PAD) { last.h = Math.max(last.h, h); trays.push({ label, x: last.x + last.w + GAP, y: last.y, w, h: last.h, groups: shift(gs, last.x + last.w + GAP + 12, last.y + 30) }); y = last.y + last.h + GAP; return; }
    trays.push({ label, x: PAD, y, w, h, groups: shift(gs, PAD + 12, y + 30) }); y += h + GAP;
  };
  tray('자리를 기다리는 Pod · Pending', m.pods.filter((p) => !p.node));
  tray('노드를 확인하지 못한 Pod · Unknown node', m.pods.filter((p) => p.node && !known.has(p.node)));
  // ── nodes
  const on = new Map<string, MapPod[]>(); for (const p of m.pods) if (p.node && known.has(p.node)) { const l = on.get(p.node); if (l) l.push(p); else on.set(p.node, [p]); }
  const list = [...m.nodes].sort((a, b) => +b.cp - +a.cp || a.id.localeCompare(b.id, undefined, { numeric: true }));
  const min = detail ? 176 : 148, cols = Math.max(1, Math.min(list.length || 1, Math.floor((W - 2 * PAD + GAP) / (min + GAP)))), cw = Math.floor((W - 2 * PAD - GAP * (cols - 1)) / cols);
  const nodes: NodeAt[] = []; let col = 0, line: NodeAt[] = [];
  const endLine = () => { const h = Math.max(...line.map((n) => n.h)); for (const n of line) n.h = h; y += h + GAP; col = 0; line = []; };
  const put = (node: MapNode, w: number, full: boolean) => {
    const pods = on.get(node.id) ?? [], inner = w - 24, gs = full ? groupsOf(pods, inner) : troubled(pods, inner), nx = PAD + col * (cw + GAP);
    const n: NodeAt = { node, x: nx, y, w, h: HEAD + 14 + (full ? Math.max(30, heightOf(gs)) : 22 + (gs.length ? 24 : 0)) + 10, count: pods.length, bad: pods.filter((p) => BAD[p.tone] >= 2).length, tones: tones(pods), groups: shift(gs, nx + 12, y + HEAD + (full ? 14 : 34)) };
    nodes.push(n); line.push(n); at.set(`node:${node.id}`, { x: nx + w / 2, y: y + 18 });
  };
  const open = !detail && list.find((n) => n.id === opt.open);
  if (open) { put(open, W - 2 * PAD, true); endLine(); }
  for (const node of list) { if (node === open) continue; put(node, cw, detail); if (++col === cols) endLine(); }
  if (line.length) endLine();
  for (const g of [...trays, ...nodes].flatMap((b) => b.groups)) for (const p of g.pods) at.set(`pod:${p.pod.id}`, { x: p.x, y: p.y });
  return { width: W, height: Math.max(y, 120), detail, services, servicesMore: m.services.length - services.length, trays, nodes, at };
}

/** The nearest thing in the direction of an arrow key: the whole map is one stop of the Tab key. */
export function nextInDirection(at: Map<string, { x: number; y: number }>, from: string, key: string): string | null {
  const o = at.get(from); if (!o) return at.keys().next().value ?? null;
  const [dx, dy] = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[key] ?? [0, 0];
  let best: string | null = null, score = Infinity;
  for (const [id, p] of at) {
    if (id === from) continue;
    const along = (p.x - o.x) * dx + (p.y - o.y) * dy, off = Math.abs((p.x - o.x) * dy) + Math.abs((p.y - o.y) * dx);
    if (along <= 1) continue;
    const s = along + off * 2.5; if (s < score) { score = s; best = id; }
  }
  return best;
}

/** What Cube says about the whole cluster in one line. */
export function sayMap(m: MapModel): { mood: 'calm' | 'alert' | 'happy'; text: string } {
  const work = m.pods.filter((p) => BAD[p.tone] >= 2).length, down = m.nodes.filter((n) => !n.ready).length;
  if (!m.nodes.length && !m.pods.length) return { mood: 'calm', text: '아직 보이는 노드나 Pod가 없어요.' };
  const all = `노드 ${m.nodes.length}개에서 Pod ${m.pods.length.toLocaleString('ko-KR')}개가 살고 있어요.`;
  if (down) return { mood: 'alert', text: `노드 ${down}개가 대답하지 않아요. 빗금 친 노드를 눌러 확인해 보세요.` };
  if (work) return { mood: 'alert', text: `${all} 그중 Pod ${work}개가 도움이 필요해요. 기호가 붙은 큐브를 눌러 보세요.` };
  return { mood: 'happy', text: `${all} 지금은 모두 건강해요!` };
}
