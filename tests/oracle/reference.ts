// The answer sheet for random clusters: small, slow and plain. It takes NOTHING from the code of KAC, so that both cannot be wrong for the same reason.
// Scheduling follows the filter plugins of kube-scheduler v1.38.0 (pkg/scheduler/framework/plugins), traffic follows the Service and NetworkPolicy documents.
// tests/real asks a real cluster some of the same questions, so this sheet is itself checked.
type O = any;
const labelsOf = (o: O): Record<string, string> => o.metadata.labels ?? {};
const has = (m: object, k: string) => Object.prototype.hasOwnProperty.call(m, k);

function requirement(e: O, value: string | undefined): boolean {
  if (e.operator === 'Exists') return value !== undefined;
  if (e.operator === 'DoesNotExist') return value === undefined;
  if (e.operator === 'In') return value !== undefined && e.values.indexOf(value) >= 0;
  if (e.operator === 'NotIn') return value === undefined || e.values.indexOf(value) < 0;
  if (value === undefined || !/^-?\d+$/.test(value) || !/^-?\d+$/.test(e.values[0])) return false;
  return e.operator === 'Gt' ? Number(value) > Number(e.values[0]) : Number(value) < Number(e.values[0]);
}
/** A label selector: missing chooses nothing, empty chooses all. */
export function chooses(selector: O, labels: Record<string, string>): boolean {
  if (selector === undefined || selector === null) return false;
  for (const k in selector.matchLabels ?? {}) if (!has(labels, k) || labels[k] !== selector.matchLabels[k]) return false;
  for (const e of selector.matchExpressions ?? []) if (!requirement(e, has(labels, e.key) ? labels[e.key] : undefined)) return false;
  return true;
}

// ── amounts, in thousandths
const UNIT: Record<string, number> = { '': 1, m: 0.001, k: 1e3, M: 1e6, G: 1e9, Ki: 1024, Mi: 1048576, Gi: 1073741824 };
const milli = (q: unknown): number => { if (q === undefined) return 0; const m = /^(\d+(?:\.\d+)?)([a-zA-Z]*)$/.exec(String(q))!; return Math.round(Number(m[1]) * UNIT[m[2]] * 1000); };
/** Containers and sidecars add up; another init container counts alone, together with the sidecars that were started before it. */
export function asks(pod: O, resource: string): number {
  const of = (c: O) => milli(c.resources?.requests?.[resource]); let running = 0, peak = 0, sidecars = 0;
  for (const c of pod.spec.containers) running += of(c);
  for (const c of pod.spec.initContainers ?? []) if (c.restartPolicy === 'Always') { sidecars += of(c); running += of(c); peak = Math.max(peak, sidecars); } else peak = Math.max(peak, sidecars + of(c));
  return Math.max(running, peak) + milli(pod.spec.overhead?.[resource]);
}

// ── may this Pod go to this node?
const tolerated = (pod: O, taint: O) => (pod.spec.tolerations ?? []).some((t: O) => (!t.effect || t.effect === taint.effect) && (!t.key || t.key === taint.key) && (t.operator === 'Exists' || ((t.operator ?? 'Equal') === 'Equal' && (t.value ?? '') === (taint.value ?? ''))));
const repels = (pod: O, node: O) => (node.spec.taints ?? []).some((x: O) => x.effect !== 'PreferNoSchedule' && !tolerated(pod, x));
function wants(pod: O, node: O): boolean {
  for (const k in pod.spec.nodeSelector ?? {}) if (labelsOf(node)[k] !== pod.spec.nodeSelector[k]) return false;
  const must = pod.spec.affinity?.nodeAffinity?.requiredDuringSchedulingIgnoredDuringExecution; if (!must) return true;
  return must.nodeSelectorTerms.some((t: O) => {
    const labels = t.matchExpressions ?? [], fields = t.matchFields ?? []; if (labels.length + fields.length === 0) return false;
    return labels.every((e: O) => requirement(e, labelsOf(node)[e.key])) && fields.every((e: O) => requirement(e, node.metadata.name));
  });
}
const portsOf = (pod: O) => [...pod.spec.containers, ...(pod.spec.initContainers ?? []).filter((c: O) => c.restartPolicy === 'Always')].flatMap((c: O) => c.ports ?? []).filter((p: O) => p.hostPort).map((p: O) => ({ port: p.hostPort, protocol: p.protocol ?? 'TCP', ip: p.hostIP || '0.0.0.0' }));
type Cluster = { nodes: O[]; pods: O[]; namespaces: O[] };
/** A term of Pod affinity: `namespaces` and `namespaceSelector` are added up; with neither it is the Pod's own namespace. */
function meant(c: Cluster, owner: O, term: O, other: O): boolean {
  const ns = other.metadata.namespace, named = term.namespaces ?? [], bySelector = term.namespaceSelector; if (!named.length && !bySelector ? ns !== owner.metadata.namespace : !(named.includes(ns) || (bySelector && chooses(bySelector, labelsOf(c.namespaces.find((n) => n.metadata.name === ns)))))) return false;
  return chooses(term.labelSelector, labelsOf(other));
}
/** Every reason why not; an empty list means that the Pod may go there. */
export function against(c: Cluster, pod: O, node: O): string[] {
  const no: string[] = [], there = c.pods.filter((p) => p.spec.nodeName && p.status?.phase !== 'Succeeded' && p.status?.phase !== 'Failed'), here = there.filter((p) => p.spec.nodeName === node.metadata.name), nodeOf = (p: O) => c.nodes.find((n) => n.metadata.name === p.spec.nodeName);
  if (node.spec.unschedulable && !tolerated(pod, { key: 'node.kubernetes.io/unschedulable', effect: 'NoSchedule' })) no.push('unschedulable');
  if (repels(pod, node)) no.push('taint'); if (!wants(pod, node)) no.push('node');
  if (portsOf(pod).some((a) => here.flatMap(portsOf).some((b) => a.port === b.port && a.protocol === b.protocol && (a.ip === b.ip || a.ip === '0.0.0.0' || b.ip === '0.0.0.0')))) no.push('ports');
  if (here.length + 1 > Number(node.status.allocatable.pods)) no.push('too many pods');
  for (const r of ['cpu', 'memory']) { const need = asks(pod, r); if (need > 0 && need + here.reduce((n, p) => n + asks(p, r), 0) > milli(node.status.allocatable[r])) no.push(r); }
  const sameplace = (key: string, other: O) => { const n = nodeOf(other); return n && has(labelsOf(n), key) && has(labelsOf(node), key) && labelsOf(n)[key] === labelsOf(node)[key]; };
  for (const t of pod.spec.affinity?.podAntiAffinity?.requiredDuringSchedulingIgnoredDuringExecution ?? []) if (there.some((p) => meant(c, pod, t, p) && sameplace(t.topologyKey, p))) no.push('anti-affinity');
  for (const p of there) for (const t of p.spec.affinity?.podAntiAffinity?.requiredDuringSchedulingIgnoredDuringExecution ?? []) if (meant(c, p, t, pod) && sameplace(t.topologyKey, p)) no.push('anti-affinity of another');
  const near = pod.spec.affinity?.podAffinity?.requiredDuringSchedulingIgnoredDuringExecution ?? [];
  if (near.length) {
    const friends = there.filter((p) => near.every((t: O) => meant(c, pod, t, p))), counted = friends.filter((p) => near.some((t: O) => has(labelsOf(nodeOf(p)), t.topologyKey)));
    if (!near.every((t: O) => has(labelsOf(node), t.topologyKey))) no.push('affinity'); else if (!near.every((t: O) => friends.some((p) => sameplace(t.topologyKey, p))) && !(counted.length === 0 && near.every((t: O) => meant(c, pod, t, pod)))) no.push('affinity');
  }
  const spread = (pod.spec.topologySpreadConstraints ?? []).filter((t: O) => t.whenUnsatisfiable === 'DoNotSchedule');
  for (const t of spread) {
    if (!has(labelsOf(node), t.topologyKey)) { no.push('spread'); continue; }
    const same = (p: O) => chooses(t.labelSelector, labelsOf(p)) && (t.matchLabelKeys ?? []).every((k: string) => !has(labelsOf(pod), k) || labelsOf(p)[k] === labelsOf(pod)[k]), count = new Map<string, number>();
    for (const n of c.nodes) {
      if (!spread.every((x: O) => has(labelsOf(n), x.topologyKey))) continue; if ((t.nodeAffinityPolicy ?? 'Honor') === 'Honor' && !wants(pod, n)) continue; if (t.nodeTaintsPolicy === 'Honor' && repels(pod, n)) continue;
      const v = labelsOf(n)[t.topologyKey]; count.set(v, (count.get(v) ?? 0) + there.filter((p) => p.spec.nodeName === n.metadata.name && p.metadata.namespace === pod.metadata.namespace && !p.metadata.deletionTimestamp && same(p)).length);
    }
    const least = count.size < (t.minDomains ?? 1) ? 0 : count.size ? Math.min(...count.values()) : 2 ** 31 - 1; if ((count.get(labelsOf(node)[t.topologyKey]) ?? 0) + (same(pod) ? 1 : 0) - least > t.maxSkew) no.push('spread');
  }
  return no;
}

// ── does a request arrive?
const bits = (ip: string) => ip.split('.').reduce((n, x) => n * 256 + Number(x), 0), within = (ip: string, cidr: string) => { const [net, len] = cidr.split('/'), size = 2 ** (32 - Number(len)); return Math.floor(bits(ip) / size) === Math.floor(bits(net) / size); };
const directions = (p: O): string[] => p.spec.policyTypes ?? (p.spec.egress?.length ? ['Ingress', 'Egress'] : ['Ingress']);
/** Containers that run next to each other: a sidecar is one of them, another init container is gone by then. */
const portNamed = (pod: O, name: string, protocol: string) => [...pod.spec.containers, ...(pod.spec.initContainers ?? []).filter((c: O) => c.restartPolicy === 'Always')].flatMap((c: O) => c.ports ?? []).find((p: O) => p.name === name && (p.protocol ?? 'TCP') === protocol)?.containerPort;
export type Net = { pods: O[]; namespaces: O[]; policies: O[] };
/** Rules are added up: one policy that lets it through is enough, and a Pod without a policy for that direction lets all through. A Pod always reaches itself. */
export function passes(n: Net, from: O, to: O, port: number, protocol: string): boolean {
  if (from === to) return true;
  const side = (pod: O, other: O, dir: 'Ingress' | 'Egress') => {
    const mine = n.policies.filter((p) => p.metadata.namespace === pod.metadata.namespace && chooses(p.spec.podSelector, labelsOf(pod)) && directions(p).includes(dir)); if (!mine.length) return true;
    return mine.some((p) => (p.spec[dir.toLowerCase()] ?? []).some((r: O) => {
      const peers = r[dir === 'Ingress' ? 'from' : 'to'] ?? [], ports = r.ports ?? [];
      const who = !peers.length || peers.some((x: O) => x.ipBlock ? within(other.status.podIP, x.ipBlock.cidr) && !(x.ipBlock.except ?? []).some((e: string) => within(other.status.podIP, e)) : (x.namespaceSelector ? chooses(x.namespaceSelector, labelsOf(n.namespaces.find((q) => q.metadata.name === other.metadata.namespace))) : other.metadata.namespace === p.metadata.namespace) && (!x.podSelector || chooses(x.podSelector, labelsOf(other))));
      return who && (!ports.length || ports.some((x: O) => { if ((x.protocol ?? 'TCP') !== protocol) return false; if (x.port === undefined) return true; const want = typeof x.port === 'string' ? portNamed(to, x.port, protocol) : x.port; return want !== undefined && (x.endPort ? port >= want && port <= x.endPort : port === want); }));
    }));
  };
  return side(from, to, 'Egress') && side(to, from, 'Ingress');
}
const ready = (p: O) => p.status.phase === 'Running' && p.status.conditions.some((c: O) => c.type === 'Ready' && c.status === 'True');
/** The Pods behind a Service and the port each is asked on. A Pod without the named port gets nothing. When none is ready, kube-proxy takes those that are ending but still answer. A headless Service only hands out addresses: the port stays as it was asked. */
export function behind(n: Net, svc: O, sp: O, node?: string): { pod: O; port: number }[] {
  const headless = svc.spec.clusterIP === 'None', all = n.pods.filter((p) => p.metadata.namespace === svc.metadata.namespace && chooses({ matchLabels: svc.spec.selector }, labelsOf(p)) && ready(p) && (headless || svc.spec.internalTrafficPolicy !== 'Local' || !node || p.spec.nodeName === node))
    .map((pod) => ({ pod, port: headless ? sp.port : typeof sp.targetPort === 'string' ? portNamed(pod, sp.targetPort, sp.protocol ?? 'TCP') : sp.targetPort ?? sp.port })).filter((x) => x.port !== undefined);
  const staying = all.filter((x) => !x.pod.metadata.deletionTimestamp); return staying.length || headless ? staying : all;
}
export type Reach = { result: 'no name' | 'name blocked' | 'nobody there' | 'all' | 'some' | 'blocked'; to: string[]; not: string[] };
/** First the name is asked from CoreDNS, then the request goes to any one of the Pods behind the Service. "all" only when no choice on the way can end it. */
export function reaches(n: Net, from: O, svc: O, sp: O): Reach {
  const dns = n.pods.filter((p) => p.metadata.namespace === 'kube-system' && labelsOf(p)['k8s-app'] === 'kube-dns' && ready(p)), asked = dns.filter((p) => passes(n, from, p, 53, 'UDP')); if (!dns.length) return { result: 'no name', to: [], not: [] }; if (!asked.length) return { result: 'name blocked', to: [], not: [] };
  const ends = behind(n, svc, sp, from.spec.nodeName), ok = (e: { pod: O; port: number }) => passes(n, from, e.pod, e.port, sp.protocol ?? 'TCP'), to = ends.filter(ok).map((e) => e.pod.metadata.name).sort(), not = ends.filter((e) => !ok(e)).map((e) => e.pod.metadata.name).sort();
  return { result: !ends.length ? 'nobody there' : !to.length ? 'blocked' : not.length || asked.length < dns.length ? 'some' : 'all', to, not };
}
