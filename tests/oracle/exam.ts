// Thousands of random layouts, each asked twice: KAC and the answer sheet (reference.ts, which takes no code from KAC).
//   node tests/oracle/exam.ts [20000] [--from 0]     the long run; `npm test` plays a short one
import { fileURLToPath } from 'node:url';
import { mayGo, sent, traced } from './ask.ts';
import { layout, shrink, wires, type Layout, type Wires } from './random.ts';
import { against, reaches } from './reference.ts';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export const right = (l: Layout): string[] => l.nodes.filter((n) => !against(l, l.pod, n).length).map((n) => n.metadata.name);
/** Null when KAC lets the Pod go to exactly the nodes of the answer sheet. */
export const placement = (l: Layout, ask = mayGo): string | null => { const a = right(l), b = ask(l); return same(a, b) ? null : `may go to [${a}], KAC says [${b}]`; };
/** Null when the traced path says what the answer sheet says, and the practice cluster lets the same requests through. */
export function traffic(w: Wires, seen: Wires = w): string | null {
  const from = w.pods.find((p) => p.metadata.name === w.from)!, sp = w.service.spec.ports[0], a = reaches(w, from, w.service, sp), b = traced(seen);
  // a headless Service hands out addresses only, so nobody turns the port: whether the program listens there is not in the objects, and KAC says that it does not know
  const astray = w.service.spec.clusterIP === 'None' && (typeof sp.targetPort === 'string' || (sp.targetPort ?? sp.port) !== sp.port);
  if (a.result !== b.result && !(astray && a.result === 'all' && b.result === 'unknown')) return `"${a.result}", KAC says "${b.result}"`; if (!same([a.to, a.not], [b.to, b.not])) return `reaches [${a.to}] and not [${a.not}], KAC says [${b.to}] and not [${b.not}]`;
  const n = a.to.length + a.not.length; if (w.service.spec.clusterIP === 'None' || !n) return null; const s = sent(seen, n); return s.arrived === a.to.length && s.held === a.not.length ? null : `${a.to.length} of ${n} arrive, in the practice cluster ${s.arrived}`;
}
export type Marks = { asked: number; wrong: { seed: number; why: string }[]; kinds: Record<string, number> };
export function examine(what: 'placement' | 'traffic', count: number, from = 0): Marks {
  const wrong: Marks['wrong'] = [], kinds: Record<string, number> = {}, add = (k: string, n = 1) => { kinds[k] = (kinds[k] ?? 0) + n; };
  for (let seed = from; seed < from + count; seed++) {
    if (what === 'placement') { const l = layout(seed), n = right(l).length; add('fits', n); add('does not fit', l.nodes.length - n); const why = placement(l); if (why) wrong.push({ seed, why }); }
    else { const w = wires(seed); add(reaches(w, w.pods.find((p) => p.metadata.name === w.from)!, w.service, w.service.spec.ports[0]).result); const why = traffic(w); if (why) wrong.push({ seed, why }); }
  }
  return { asked: count, wrong, kinds };
}
/** The smallest layout that is still answered wrong. */
export const smallest = (what: 'placement' | 'traffic', seed: number): Layout | Wires => (what === 'placement' ? shrink(layout(seed), (l) => placement(l) !== null) : shrink(wires(seed), (w) => traffic(w) !== null));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const count = +(process.argv[2] ?? 20000), at = process.argv.indexOf('--from'), from = at < 0 ? 0 : +process.argv[at + 1]; let bad = 0;
  for (const what of ['placement', 'traffic'] as const) { const t = performance.now(), m = examine(what, count, from); bad += m.wrong.length; console.log(`${what}: ${m.asked - m.wrong.length} of ${m.asked} right, ${m.wrong.length} wrong (${JSON.stringify(m.kinds)}, ${Math.round((performance.now() - t) / 1000)} s)`); for (const x of m.wrong.slice(0, 5)) console.log(`  seed ${x.seed}: ${x.why}\n  smallest: ${JSON.stringify(smallest(what, x.seed))}`); }
  process.exitCode = bad ? 1 : 0;
}
