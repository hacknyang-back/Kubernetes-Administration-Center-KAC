// NetworkPolicy selection & traffic evaluation (spec semantics only — whether the CNI
// actually enforces it is a separate question the UI must state).
// https://kubernetes.io/docs/concepts/services-networking/network-policies/
import { matchSelector } from './selector.ts';

export const policyTypes = (np: any): string[] =>
  np.spec?.policyTypes?.length ? np.spec.policyTypes : ['Ingress', ...(np.spec?.egress?.length ? ['Egress'] : [])];

export function policiesFor(pod: any, policies: any[]) {
  const sel = policies.filter((np) => np.metadata.namespace === pod.metadata.namespace && matchSelector(np.spec?.podSelector, pod.metadata.labels));
  return {
    policies: sel,
    ingressIsolated: sel.some((np) => policyTypes(np).includes('Ingress')),
    egressIsolated: sel.some((np) => policyTypes(np).includes('Egress')),
  };
}

/** A verdict needs the policies, and the namespace labels (null = not readable) when a policy selects by them. */
export const canJudge = (policies: any[] | undefined, nsLabels: object | null) => !!policies && (!!nsLabels || !JSON.stringify(policies).includes('namespaceSelector'));

const toBig = (a: string) => a.includes(':') ? v6(a) : a.split('.').reduce((n, o) => (n << 8n) + BigInt(+o), 0n);
const nets = new Map<string, { six: boolean; shift: bigint; net: bigint }>(), addresses = new Map<string, bigint>(); // read once: a policy may hold thousands
const once = <T,>(m: Map<string, T>, k: string, make: () => T): T => { let v = m.get(k); if (v === undefined) { if (m.size > 50_000) m.clear(); m.set(k, v = make()); } return v; };
function ipInCidr(ip: string, cidr: string): boolean {
  const c = once(nets, cidr, () => { const [net, bits] = cidr.split('/'), six = net.includes(':'), shift = BigInt((six ? 128 : 32) - +bits); return { six, shift, net: toBig(net) >> shift }; });
  return ip.includes(':') === c.six && once(addresses, ip, () => toBig(ip)) >> c.shift === c.net;
}
function v6(a: string): bigint {
  const [h, t] = a.split('::'); const hs = h ? h.split(':') : []; const ts = t !== undefined && t ? t.split(':') : [];
  const parts = t === undefined ? hs : [...hs, ...Array(8 - hs.length - ts.length).fill('0'), ...ts];
  return parts.reduce((n, p) => (n << 16n) + BigInt(parseInt(p || '0', 16)), 0n);
}

/** Does a NetworkPolicyPeer list match the remote pod? (empty `from`/`to` = all) */
function peerMatches(peers: any[] | undefined, policyNs: string, remote: any, nsLabels: Record<string, Record<string, string>>): boolean {
  if (!peers || peers.length === 0) return true;
  const ips: string[] = [...new Set<string>([...(remote.status?.podIPs ?? []).map((x: any) => x.ip), remote.status?.podIP].filter(Boolean))];
  return peers.some((p) => {
    if (p.ipBlock) {
      return ips.some((ip) => ipInCidr(ip, p.ipBlock.cidr) && !(p.ipBlock.except ?? []).some((e: string) => ipInCidr(ip, e)));
    }
    const rns = remote.metadata.namespace;
    const nsOk = p.namespaceSelector ? matchSelector(p.namespaceSelector, nsLabels[rns] ?? { 'kubernetes.io/metadata.name': rns }) : rns === policyNs;
    const podOk = p.podSelector ? matchSelector(p.podSelector, remote.metadata.labels) : true;
    return nsOk && podOk;
  });
}

/** The port that a name stands for in this Pod: same protocol, in a container or a sidecar. As endpointslice.FindPort does it. */
export const namedPort = (pod: any, name: string, protocol = 'TCP'): number | undefined => [...(pod?.spec?.containers ?? []), ...(pod?.spec?.initContainers ?? []).filter((c: any) => c.restartPolicy === 'Always')].flatMap((c: any) => c.ports ?? []).find((p: any) => p.name === name && (p.protocol ?? 'TCP') === protocol)?.containerPort;

function portMatches(ports: any[] | undefined, port: number | undefined, protocol: string, target: any): boolean {
  if (!ports || ports.length === 0 || port === undefined) return true;
  return ports.some((p) => {
    if ((p.protocol ?? 'TCP') !== protocol) return false;
    if (p.port === undefined) return true;
    let n = p.port;
    if (typeof n === 'string') { // named port → resolve against target pod's container ports
      n = namedPort(target, n, protocol);
      if (n === undefined) return false;
    }
    return p.endPort ? port >= n && port <= p.endPort : port === n;
  });
}

export type Verdict = { allowed: boolean; ingress: { isolated: boolean; allowedBy: string[] }; egress: { isolated: boolean; allowedBy: string[] } };

/** What was already worked out for the same policies, Pods and labels. A table of Pods asks the same of each pair. */
export type Known = { of: Map<any, any[]>; peers: Map<any, Map<any, boolean>> };

/** Would traffic src→dst:port be allowed by NetworkPolicy spec semantics? */
export function evaluateTraffic(policies: any[], nsLabels: Record<string, Record<string, string>>, src: any, dst: any, port?: number, protocol = 'TCP', known: Known = { of: new Map(), peers: new Map() }): Verdict {
  const kept = <K, T>(m: Map<K, T>, k: K, make: () => T): T => { let v = m.get(k); if (v === undefined) m.set(k, v = make()); return v; };
  const of = (pod: any) => kept(known.of, pod, () => policiesFor(pod, policies).policies), meets = (rule: any, side: 'from' | 'to', np: any, pod: any) => kept(kept(known.peers, rule, () => new Map<any, boolean>()), pod, () => peerMatches(rule[side], np.metadata.namespace, pod, nsLabels));
  const ing = of(dst).filter((np) => policyTypes(np).includes('Ingress'));
  const eg = of(src).filter((np) => policyTypes(np).includes('Egress'));
  const ingAllowed = ing.filter((np) => (np.spec.ingress ?? []).some((r: any) => meets(r, 'from', np, src) && portMatches(r.ports, port, protocol, dst)));
  const egAllowed = eg.filter((np) => (np.spec.egress ?? []).some((r: any) => meets(r, 'to', np, dst) && portMatches(r.ports, port, protocol, dst)));
  const self = src === dst || (src.metadata.namespace === dst.metadata.namespace && !!src.metadata.name && src.metadata.name === dst.metadata.name); // a Pod cannot be kept from itself
  const ingress = { isolated: ing.length > 0, allowedBy: ingAllowed.map((n) => n.metadata.name) };
  const egress = { isolated: eg.length > 0, allowedBy: egAllowed.map((n) => n.metadata.name) };
  return { allowed: self || ((!ingress.isolated || ingAllowed.length > 0) && (!egress.isolated || egAllowed.length > 0)), ingress, egress };
}

export { ipInCidr };
