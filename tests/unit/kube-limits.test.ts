// What somebody types or pastes into the practice cluster must not reach the page around it, freeze it, or take it away.
import { describe, expect, it } from 'vitest';
import { benchAct, benchTick, createBench, type Bench } from '../../packages/core/kube/bench.ts';
import { unfinished } from '../../packages/core/kube/desk.ts';
import { list } from '../../packages/core/kube/world.ts';

const base = createBench({ scene: { charts: { web: [{ name: 'web', version: '1.0.0', files: { 'Chart.yaml': 'apiVersion: v2\nname: web\nversion: 1.0.0\n', 'values.yaml': 'replicas: 1\n', 'templates/c.yaml': 'apiVersion: v1\nkind: ConfigMap\nmetadata: { name: c }\n' } }] } } }); const type = (b: Bench, line: string) => benchAct(b, { type: 'cmd', line }), said = (b: Bench) => b.log.at(-1)!.text;
const quick = (ms: number, f: () => void) => { const t = performance.now(); f(); expect(performance.now() - t).toBeLessThan(ms); };

describe('the practice cluster keeps to itself', () => {
  it.each([
    ['a patch', `kubectl patch deployment web --type=json -p '[{"op":"add","path":"/__proto__/polluted","value":"1"}]'`],
    ['a patch by way of the constructor', `kubectl patch deployment web --type=json -p '[{"op":"add","path":"/constructor/prototype/polluted","value":"1"}]'`],
    ['a merge', `kubectl patch deployment web --type=merge -p '{"__proto__":{"polluted":"1"},"metadata":{"__proto__":{"polluted":"1"}}}'`],
    ['a value of a chart', 'helm template x kac/web --set __proto__.polluted=1 --set constructor.prototype.polluted=1'],
    ['a kustomization', `mkdir k; printf 'resources: [d.yaml]\\npatches:\\n- target: { kind: Deployment }\\n  patch: |-\\n    - { op: add, path: /__proto__/polluted, value: 1 }\\n' > k/kustomization.yaml; kubectl create deployment z --image=nginx --dry-run=client -o yaml > k/d.yaml; kubectl apply -k k`],
    ['a machine of that name', 'ssh __proto__'],
  ])('%s cannot change what all objects share', (_n, line) => { let b = type(base, 'kubectl create deployment web --image=nginx:1.27; helm repo add kac https://charts.kac.local/stable'); b = type(b, line); type(b, 'sudo apt-mark hold polluted'); expect(({} as any).polluted).toBeUndefined(); expect(({} as any).held).toBeUndefined(); });
  it('what it cannot digest is said, and changes nothing', () => {
    const b = type(type(base, `alias ls='ls -l'`), 'ls'); expect(said(b)).not.toContain('처리하지 못했습니다');
    for (const line of ['for i in $(seq 32); do x=a$x$x; done', `cat <<'E' | kubectl apply -f -\napiVersion: v1\nkind: ConfigMap\nmetadata: { name: c }\ndata: *nope\nE`]) expect(() => benchTick(type(base, line))).not.toThrow();
    expect(said(type(base, `cat <<'E' | kubectl apply -f -\napiVersion: apps/v1\nkind: Deployment\nmetadata: { name: c }\nE`))).toContain('spec: Required value');
    const broken = structuredClone(base); (broken.w.s.deployments ??= []).push({ kind: 'Deployment', metadata: { name: 'x', namespace: 'default', uid: 'u' } }); const t = benchTick(broken); expect(said(t)).toContain('시간이 멈췄습니다'); expect(benchTick(t)).toBe(t);
  });
  it('large input is refused or cut, and stays quick', () => {
    let b = type(base, 'kubectl create deployment web --image=nginx:1.27 --replicas=3000'); quick(8000, () => { for (let i = 0; i < 5; i++) b = benchTick(b); }); expect(list(b.w, 'pods').length).toBeLessThanOrEqual(200);
    quick(3000, () => expect(said(type(type(base, 'helm repo add kac https://charts.kac.local/stable'), 'helm template x kac/web --set a[200000]=1'))).toContain('not allowed'));
    quick(1000, () => { unfinished('\n'.repeat(150_000)); unfinished('# a\n'.repeat(40_000)); });
    let f = type(base, 'echo aaaaaaaaaaaaaaaa > f'); quick(8000, () => { f = type(f, 'for i in $(seq 20); do cat f f > g; cp g f; done'); }); expect(JSON.stringify(f.w.files).length).toBeLessThan(1.2e6);
  });
  it('loops inside loops inside a Pod do not multiply', () => {
    let loop = 'echo x'; for (let i = 0; i < 5; i++) loop = `while true; do x=$(${loop}); done`; let b = type(base, `kubectl run l --image=busybox:1.37 -- sh -c '${loop}'`); quick(6000, () => { for (let i = 0; i < 6; i++) b = benchTick(b); });
  });
});
