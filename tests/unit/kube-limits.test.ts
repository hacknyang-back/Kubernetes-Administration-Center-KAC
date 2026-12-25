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
    ['a patch of a function that every object has', `kubectl patch deployment web --type=json -p '[{"op":"add","path":"/metadata/hasOwnProperty/call","value":"x"}]'`],
    ['a patch that replaces it', `kubectl patch deployment web --type=json -p '[{"op":"replace","path":"/metadata/toString/name","value":"x"}]'`],
    ['a value of a chart by that way', 'helm template x kac/web --set hasOwnProperty.call=1 --set toString.polluted=1'],
  ])('%s cannot change what all objects share', (_n, line) => { const names = () => Object.getOwnPropertyNames(Object.prototype).map((k) => { const v = Object.getOwnPropertyDescriptor(Object.prototype, k)!.value; return `${k}: ${typeof v === 'function' && k !== 'constructor' ? Object.getOwnPropertyNames(v) : ''}`; }).join(), before = names();
    try { let b = type(base, 'kubectl create deployment web --image=nginx:1.27; helm repo add kac https://charts.kac.local/stable'); b = type(b, line); type(b, 'sudo apt-mark hold polluted'); expect(({} as any).polluted).toBeUndefined(); expect(({} as any).held).toBeUndefined(); expect(names()).toBe(before); expect(({} as any).toString.polluted).toBeUndefined(); } finally { for (const k of ['call', 'polluted']) for (const f of [Object.prototype.hasOwnProperty, Object.prototype.toString]) if (Object.hasOwn(f, k)) delete (f as any)[k]; } });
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
  it('a pattern that would search for hours is not started, and the ones of every day still are', () => {
    const line = `${'a'.repeat(28)}!`; // long enough to see it on a clock, short enough to end without the guard
    for (const cmd of [`echo ${line} | grep -E '^(a+)+$'`, `echo ${line} | grep -E '^(a|a)*$'`, `echo ${line} | grep -E '^(a{1,20}){1,20}$'`, `echo ${line} | sed -E 's/^(a+)+$/x/'`, `echo ${line} | sed '/^(a+)+$/d'`, `echo ${line} | grep -E '[]|(a+)+$'`, `echo ${line} | grep -E '^(a|ab)*$'`, `echo ${line} | grep -E '([a]+a)+$'`, `echo ${line} | grep -E '${'(a|.)'.repeat(24)}c'`]) quick(1000, () => expect(said(type(base, cmd)), cmd).toContain('너무 오래 걸릴 수 있는 패턴'));
    quick(3000, () => expect(said(type(base, `echo ${'a'.repeat(200)} | grep -E 'a*a*a*a*a*a*a*b'`))).toContain('너무 오래 걸릴 수 있는 패턴'));
    quick(1000, () => type(base, `echo a | sed 's/${'\\'.repeat(60)}'`));
    for (const [cmd, out] of [[`echo web-front-1 | grep -E '^[a-z]+(-[a-z0-9]+)*$'`, 'web-front-1'], [`echo ErrorFail | grep -E '^(Error|Fail)+$'`, 'ErrorFail'], [`echo 1.2.3. | grep -E '^([0-9]+\\.)+$'`, '1.2.3.'], [`echo 10.0.12.7 | grep -E '^([0-9]{1,3}\\.){3}[0-9]{1,3}$'`, '10.0.12.7'], [`echo ready | grep -E '^(not )?(ready|done)$'`, 'ready'], [`echo 'a+b (c)' | grep -F 'a+b ('`, 'a+b (c)'], [`echo image: nginx:1.27 | sed 's/nginx:.*/nginx:1.28/'`, 'image: nginx:1.28'], [`echo 'a[b' | grep '[[]'`, 'a[b'], [`echo aXbXc | sed 's/X/-/g'`, 'a-b-c'], [`echo a/b | sed 's/a\\/b/c/'`, 'c']]) expect(said(type(base, cmd)).trim(), cmd).toBe(out);
  });
  it('in a Pod such a pattern ends the program, not the cluster', () => {
    let b = type(base, `kubectl run x --image=busybox:1.37 -- sh -c 'while true; do echo ${'a'.repeat(28)}! | grep -E "^(a+)+$"; sleep 1; done'`); quick(3000, () => { for (let i = 0; i < 6; i++) b = benchTick(b); });
    expect(said(type(b, 'kubectl get nodes'))).toContain('Ready');
  });
  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])('a variable called %s is empty until somebody sets it', (name) => {
    expect(said(type(base, `echo "[$${name}]"`)).trim()).toBe('[]');
    let b = type(base, `kubectl run x --image=busybox:1.37 -- sh -c 'echo "[$${name}]"; sleep 60'`); for (let i = 0; i < 5; i++) b = benchTick(b); expect(said(type(b, 'kubectl logs x')).trim()).toBe('[]');
  });
  it.each([['a number', '{{ range 30000000 }}{{ end }}a: 1', ''], ['a number inside another', '{{ range 3000 }}{{ range 3000 }}{{ end }}{{ end }}a: 1', ''], ['a number from the command line', '{{ range .Values.n }}{{ end }}a: 1', '--set n=30000000'], ['an indent', 'a: {{ indent 500000000 "x" }}', ''],
    ['templates that each call two more', `${Array.from({ length: 24 }, (_, i) => `{{ define "a${i}" }}{{ include "a${i + 1}" . }}{{ include "a${i + 1}" . }}{{ end }}`).join('')}{{ define "a24" }}{{ end }}{{ include "a0" . }}`, '']])('a chart cannot run away: %s', (_n, template, args) => {
    const b = createBench({ scene: { charts: { web: [{ name: 'web', version: '1.0.0', files: { 'Chart.yaml': 'apiVersion: v2\nname: web\nversion: 1.0.0\n', 'values.yaml': 'a: 1\n', 'templates/c.yaml': template } }] } } });
    quick(1500, () => expect(said(type(type(b, 'helm repo add kac https://charts.kac.local/stable'), `helm template x kac/web ${args}`))).toMatch(/너무 많습니다|1000칸까지/));
  });
  it('a StatefulSet that asks for a million Pods at once', () => {
    let b = type(base, `cat <<'E' | kubectl apply -f -\napiVersion: apps/v1\nkind: StatefulSet\nmetadata: { name: db }\nspec: { serviceName: db, replicas: 100000000, podManagementPolicy: Parallel, selector: { matchLabels: { a: b } }, template: { metadata: { labels: { a: b } }, spec: { containers: [{ name: c, image: "nginx:1.27" }] } } }\nE`);
    quick(6000, () => { for (let i = 0; i < 4; i++) b = benchTick(b); }); expect(list(b.w, 'pods').length).toBeLessThanOrEqual(200);
  });
  it('loops inside loops inside a Pod do not multiply', () => {
    let loop = 'echo x'; for (let i = 0; i < 5; i++) loop = `while true; do x=$(${loop}); done`; let b = type(base, `kubectl run l --image=busybox:1.37 -- sh -c '${loop}'`); quick(6000, () => { for (let i = 0; i < 6; i++) b = benchTick(b); });
  });
});
