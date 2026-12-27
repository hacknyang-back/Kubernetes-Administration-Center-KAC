// Plays the answers of KAC on the real cluster: the 22 CKA problems, the 20 incidents and the lessons of the practice cluster, marked by the product's own checks.
//   node tests/real/play.ts --what cka|repair|lessons|labs [--only re] --out file.json      (only on GitHub Actions)
import { registerHooks } from 'node:module';
import { writeFileSync } from 'node:fs';
import { onlyKind } from './ground.ts';

onlyKind();

// the checks import the practice cluster; here they get the real one
registerHooks({ resolve(specifier, context, next) { const m = /\/(boot|desk|net)\.ts$/.exec(specifier), who = context.parentURL ?? ''; return m && /\/packages\/core\/(cka|repair|lessons-kube|kube\/bench)\.ts$/.test(who) ? next(new URL(`./stand/${m[1]}.ts`, import.meta.url).href, context) : next(specifier, context); } });
const cka = await import('../../packages/core/cka.ts'), repair = await import('../../packages/core/repair.ts'), bench = await import('../../packages/core/kube/bench.ts'), { LESSONS } = await import('../../packages/core/lessons.ts');
type Bench = import('../../packages/core/kube/bench.ts').Bench; type Result = { id: string; ok: boolean | null; detail?: unknown; why?: string };

/** What a kind cluster cannot show, and why. These are reported as NOT RUN, never as passed. */
export const NOT_RUN: Record<string, string> = { 'cka:upgrade': 'kind 노드의 이미지에는 kubeadm과 kubelet 1.38.1의 apt 저장소가 없어 노드를 올릴 수 없습니다' };
const arg = (n: string, d = '') => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; }, what = arg('what'), only = new RegExp(arg('only', '.')), out: Result[] = [];
const type = (b: Bench, line: string) => bench.benchAct(b, { type: 'cmd', line }), said = (b: Bench) => b.log.map((l) => `${l.k === 'in' ? '$ ' : ''}${l.text}`).join('\n').slice(-3000);
const each = (id: string, f: () => Omit<Result, 'id'>) => { if (!only.test(id)) return; const no = NOT_RUN[`${what}:${id.split('/')[0]}`], t = Date.now(); let r: Result; try { r = no ? { id, ok: null, why: no } : { id, ...f() }; } catch (e) { const m = String((e as Error)?.message ?? e); r = { id, ok: m.startsWith('NOT RUN') ? null : false, why: m.slice(0, 1500) }; } out.push(r); console.log(`${r.ok === null ? 'NOT RUN' : r.ok ? 'ok' : 'FAILED'} ${id} ${Math.round((Date.now() - t) / 1000)}s${r.ok ? '' : `\n${r.why ?? ''}\n${JSON.stringify(r.detail ?? null, null, 1)}`}`); if (arg('out')) writeFileSync(arg('out'), JSON.stringify(out, null, 1)); };

if (what === 'cka') for (const p of [...cka.PROBLEMS].sort((a, b) => +(a.id === 'join') - +(b.id === 'join'))) for (const [name, way] of [['solve', p.solve], ['other', p.other]] as const) if (way) each(`${p.id}/${name}`, () => {
  let b = cka.startProblem(p.id); const before = cka.mark(p, b.w); for (const l of way) b = type(b, l.replace('#JOIN', () => /kubeadm join .*/.exec(b.log.map((x) => x.text).join('\n'))?.[0] ?? 'false'));
  let m = cka.mark(p, b.w); for (let i = 0; i < 60 && m.share < 1; i++) { b = bench.benchTick(b); m = cka.mark(p, b.w); } const clean = before.share === 0 && before.rows.every((r) => r.keep === r.ok);
  return { ok: m.share === 1 && clean, detail: { before: clean ? 'nothing given' : before.rows, after: m.rows.filter((r) => !r.ok), said: m.share === 1 ? undefined : said(b) } };
});
if (what === 'repair') for (const c of repair.CASES) each(c.id, () => {
  const seed = [1, 2, 3, 4].find((s) => s === +arg('seed', '1')) ?? 1, r = repair.roundOf(c.id, seed); let st = repair.startRepair(c.id, seed); const broken = !repair.works(st.w, c.id, seed); let b: any = st;
  for (const l of r.fix) b = { ...b, ...type(b, l) }; let good = 0; for (let i = 0; i < 90 && good < 3; i++) { b = { ...b, ...bench.benchTick(b) }; good = repair.works(b.w, c.id, seed) ? good + 1 : 0; }
  return { ok: broken && good >= 3, detail: { broken, healed: good >= 3, cause: r.cause, said: good >= 3 ? undefined : said(b), pods: good >= 3 ? undefined : b.w.s.pods?.filter((p: any) => p.metadata.namespace === repair.namesOf(seed).ns).map((p: any) => [p.metadata.name, p.status.phase, p.status.containerStatuses?.[0]?.state]) } };
});
if (what === 'lessons') for (const l of LESSONS.filter((x) => x.engine === 'kube').sort((a, b) => (a.preset?.scene?.workers ?? 2) - (b.preset?.scene?.workers ?? 2))) each(l.id, () => {
  let b = bench.createBench(l.preset as any), i = 0; const steps: string[] = [], ui = { selected: null, selectedPod: null }, slow = Date.now();
  while (i < l.steps.length && Date.now() - slow < 600_000) { if (l.steps[i].done(b, ui)) { steps.push(l.steps[i].title); i++; continue; } const a = l.steps[i].solve?.(b); b = a ? bench.benchAct(b, a) : bench.benchTick(b); }
  return { ok: i === l.steps.length, detail: i === l.steps.length ? { steps: steps.length } : { done: steps, stuck: l.steps[i].title, said: said(b) } };
});
const bad = out.filter((r) => r.ok === false).length; console.log(`${out.filter((r) => r.ok).length} solved, ${bad} not, ${out.filter((r) => r.ok === null).length} NOT RUN`); process.exitCode = bad ? 1 : 0;
