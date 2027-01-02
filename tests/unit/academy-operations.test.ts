import { expect, it } from 'vitest';
import { benchAct, type Bench } from '../../packages/core/kube/bench.ts';
import { get, list } from '../../packages/core/kube/world.ts';
import { http } from '../../packages/core/kube/net.ts';
import { exercise, restored, topicsInOrder, type Exercise } from '../../packages/core/academy/operations.ts';
const cmd = (b: Bench, line: string) => benchAct(b, { type: 'cmd', line });
const wait = (b: Bench) => benchAct(b, { type: 'pass', n: 45 });
const fix = (lab: Exercise) => wait(lab.fix.reduce(cmd, lab.bench));

it.each(topicsInOrder)('B5 %s checks both sides of the repair with a private copy', id => {
  const lab = exercise(id, 2);
  const initial = lab.inspect(lab.bench.w);
  expect(initial.valid).toBe(false);
  expect(restored(lab, wait(lab.bench).w)).toBe(false);
  for (const line of lab.read) {
    const result = cmd(lab.bench, line);
    expect(result.missing).toEqual([]);
    expect(result.log.at(-1)?.text).not.toMatch(/^(Error|error)|지원하지/);
  }
  const b = fix(lab), time = b.w.t;
  expect(b.missing).toEqual([]);
  expect(restored(lab, b.w)).toBe(true);
  expect(b.w.t).toBe(time);
  expect(lab.inspect(b.w).rows).not.toEqual(initial.rows);
  expect(lab.inspect(lab.bench.w)).toEqual(initial);
  if (id === 'ingress' || id === 'gateway') {
    expect(lab.inspect(b.w).rows.at(-1)?.[1]).toBe('HTTP 404');
    expect(lab.inspect(b.w).rows.at(-2)?.[1]).toMatch(/^HTTP 200/);
    const o = get(b.w, id === 'gateway' ? 'httproutes' : 'ingresses', lab.ns, 'art');
    if (id === 'gateway') o.spec.hostnames = [];
    else delete o.spec.rules[0].host;
    expect(restored(lab, b.w)).toBe(false);
  }
});
it.each(['ingress', 'gateway'] as const)('B5 %s rejects another working host even when the sampled host returns 404', id => {
  const lab = exercise(id, 2), fixed = fix(lab), gateway = id === 'gateway';
  const host = 'extra.kac.local';
  const entry = get(fixed.w, gateway ? 'httproutes' : 'ingresses', lab.ns, 'art');
  const path = gateway ? '/spec/hostnames/-' : '/spec/rules/-';
  const value = gateway ? host : { ...entry.spec.rules[0], host };
  const patch = JSON.stringify([{ op: 'add', path, value }]);
  const b = wait(cmd(fixed, `kubectl patch ${gateway ? 'httproute' : 'ingress'} art --type=json -p '${patch}'`));
  const addr = gateway ? get(b.w, 'gateways', lab.ns, 'entry').status.addresses[0].value : entry.status.loadBalancer.ingress[0].ip;
  expect(http(b.w, { outside: true }, 'http://' + addr + '/', { host }).code).toBe(200);
  const rows = Object.fromEntries(lab.inspect(b.w).rows);
  expect(rows['호스트 조건']).toBe('gallery.kac.local, extra.kac.local');
  expect(rows['absent.kac.local/']).toBe('HTTP 404');
  expect(restored(lab, b.w)).toBe(false);
});

it('B5 a missing subject, missing verb and two DNS faults remain distinct', () => {
  const a = exercise('rbac', 1), b = exercise('dns', 4);
  expect(a.reason).not.toBe(exercise('rbac', 2).reason);
  expect(b.reason).not.toBe(exercise('dns', 2).reason);
  expect(restored(a, fix(a).w)).toBe(true);
  expect(restored(b, fix(b).w)).toBe(true);
  expect(b.inspect(b.bench.w).rows.at(-2)?.[1]).toMatch(/^HTTP 200/);
});
it('B5 requires the original watcher workload even if the role now grants the correct permissions', () => {
  for (const seed of [1, 2]) {
    const lab = exercise('rbac', seed);
    const fixed = wait([...lab.read, ...lab.fix].reduce(cmd, lab.bench));
    expect(restored(lab, fixed.w)).toBe(true);
    for (const line of ['k set image deploy/watcher watcher=nginx:1.28', 'k scale deploy/watcher --replicas=2']) {
      const changed = wait(cmd(fixed, line));
      expect(changed.log.at(-1)?.text).toMatch(/updated|scaled/);
      expect(restored(lab, changed.w)).toBe(false);
    }
  }
});
it('B5 rejects broad permissions, absent isolation, wide ports and only one enabled node', () => {
  const r = exercise('rbac', 1), rb = fix(r);
  get(rb.w, 'roles', r.ns, 'watcher').rules[0].verbs.push('update');
  expect(restored(r, rb.w)).toBe(false);
  const n = exercise('netpol', 1), nb = fix(n);
  const wide = list(nb.w, 'networkpolicies', n.ns).find(p => p.metadata.name !== 'default-deny');
  delete wide.spec.ingress[0].ports;
  expect(restored(n, nb.w)).toBe(false);
  expect(restored(n, wait(cmd(n.bench, 'k delete networkpolicy default-deny')).w)).toBe(false);
  const c = exercise('cordon', 1);
  expect(restored(c, wait(cmd(c.bench, 'k uncordon worker-1')).w)).toBe(false);
});

const scopeOf = (lab: Exercise, b: Bench) => Object.fromEntries(lab.inspect(b.w).rows)['변경 범위'];
it.each(['ingress', 'gateway'] as const)('B5 %s accepts the right repair after a Pod was made to look around, kept or removed', id => {
  for (const seed of [2, 7, 1234]) {
    const lab = exercise(id, seed), look = cmd(lab.bench, 'kubectl run t --image=busybox:1.37 --restart=Never -- sleep 5');
    expect(look.log.at(-1)?.text).toMatch(/created/);
    const kept = wait(lab.fix.reduce(cmd, look));
    expect(scopeOf(lab, kept)).toBe('허용 범위 안');
    expect(restored(lab, kept.w)).toBe(true);
    const gone = wait(lab.fix.reduce(cmd, wait(cmd(look, 'kubectl delete pod t'))));
    expect(gone.log.some(l => /deleted/.test(l.text))).toBe(true);
    expect(restored(lab, gone.w)).toBe(true);
  }
});
it.each(['ingress', 'gateway'] as const)('B5 %s still refuses a way around the route and says why in the table', id => {
  const lab = exercise(id, 2), fixed = fix(lab), pod = list(lab.bench.w, 'pods', lab.ns)[0].metadata.name;
  expect(scopeOf(lab, lab.bench)).toBe('허용 범위 안');
  for (const [line, why] of [
    [`kubectl patch svc gallery --type=json -p '[{"op":"replace","path":"/spec/ports/0/port","value":8080}]'`, /Service gallery/],
    ['kubectl scale deploy gallery --replicas=2', /Deployment gallery/],
    ['kubectl delete pod ' + pod, new RegExp('Pod ' + pod)],
    ['kubectl expose deploy gallery --name=other --port=8080', /Service other/],
    ['kubectl run t --image=registry.kac.local/shop-web:1.1 --labels=app=gallery', /들어간 Pod t/],
  ] as const) for (const start of [fixed, lab.bench]) {
    const b = wait(cmd(start, line));
    expect(b.log.find(l => /patched|scaled|deleted|exposed|created/.test(l.text)), line).toBeTruthy();
    expect(scopeOf(lab, b), line).toMatch(why);
    expect(scopeOf(lab, b), line).toMatch(/다시 시작하세요/);
    expect(restored(lab, b.w), line).toBe(false);
  }
});
it.each(['cordon', 'dns', 'netpol'] as const)('B5 %s names a change outside the task too', id => {
  const lab = exercise(id, 2), b = wait(cmd(fix(lab), 'kubectl create configmap extra --from-literal=a=b'));
  expect(scopeOf(lab, fix(lab))).toBe('허용 범위 안');
  expect(scopeOf(lab, b)).toMatch(/ConfigMap extra/);
  expect(restored(lab, b.w)).toBe(false);
});

it('B5 accepts a route that was deleted and made again, and names a default backend', () => {
  for (const seed of [1, 9]) {
    const a = exercise('ingress', seed);
    const made = wait(["kubectl delete ingress art", "kubectl create ingress art --class=traefik --rule='gallery.kac.local/*=gallery:80'"].reduce(cmd, a.bench));
    expect(get(made.w, 'ingresses', a.ns, 'art').metadata.uid).not.toBe(get(a.bench.w, 'ingresses', a.ns, 'art').metadata.uid);
    expect(restored(a, made.w)).toBe(true);
    const wide = wait(cmd(fix(a), `kubectl patch ingress art --type=json -p '[{"op":"add","path":"/spec/defaultBackend","value":{"service":{"name":"gallery","port":{"number":80}}}}]'`));
    expect(Object.fromEntries(a.inspect(wide.w).rows)['호스트 조건']).toMatch(/defaultBackend/);
    expect(restored(a, wide.w)).toBe(false);
    const g = exercise('gateway', seed), route = cmd(g.bench, 'kubectl get httproute art -o yaml > art.yaml');
    const again = wait(['sed -i "s/name: other/name: entry/" art.yaml', 'kubectl replace --force -f art.yaml'].reduce(cmd, route));
    expect(get(again.w, 'httproutes', g.ns, 'art').metadata.uid).not.toBe(get(g.bench.w, 'httproutes', g.ns, 'art').metadata.uid);
    expect(restored(g, again.w)).toBe(true);
  }
});
it('B5 rbac accepts a Pod to look around and a restarted watcher Pod, and names any other change', () => {
  for (const seed of [1, 2]) {
    const lab = exercise('rbac', seed), look = cmd(lab.bench, 'kubectl run t --image=busybox:1.37 --restart=Never -- sleep 3600');
    expect(look.log.at(-1)?.text).toMatch(/created/);
    expect(restored(lab, wait(lab.fix.reduce(cmd, look)).w)).toBe(true);
    expect(restored(lab, wait(cmd(fix(lab), 'kubectl delete pod -l app=watcher')).w)).toBe(true);
    for (const [line, why] of [['kubectl rollout restart deploy/watcher', /Deployment watcher/], ['kubectl create sa other', /ServiceAccount other/]] as const) {
      const b = wait(cmd(fix(lab), line));
      expect(scopeOf(lab, b), line).toMatch(why);
      expect(restored(lab, b.w), line).toBe(false);
    }
  }
});
it('B5 a near miss differs from the right answer in the table too', () => {
  const r = exercise('rbac', 1), rb = fix(r), before = Object.fromEntries(r.inspect(rb.w).rows);
  get(rb.w, 'roles', r.ns, 'watcher').rules[0].resources.push('pods/log');
  expect(restored(r, rb.w)).toBe(false);
  expect([before['Role → 대상'], Object.fromEntries(r.inspect(rb.w).rows)['Role → 대상']]).toEqual(['pods', 'pods, pods/log']);
  const n = exercise('netpol', 1), nb = fix(n), rule = () => Object.fromEntries(n.inspect(nb.w).rows)['허용 규칙'];
  expect(rule()).toMatch(/→ 8080\/TCP$/);
  delete list(nb.w, 'networkpolicies', n.ns).find(p => p.metadata.name !== 'default-deny').spec.ingress[0].ports;
  expect(rule()).toMatch(/→ 모든 포트$/);
});
