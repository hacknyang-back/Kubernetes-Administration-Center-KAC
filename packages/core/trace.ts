// "트래픽 따라가기": the path a request from a Pod to a Service takes, built from real objects.
// Hops are tagged observed/derived/concept. This is NOT a packet capture — it explains what the
// spec says should happen (DNS → VIP → kube-proxy DNAT → CNI → NetworkPolicy → targetPort).
// https://kubernetes.io/docs/reference/networking/virtual-ips/
import { evaluateTraffic, namedPort, type Verdict, canJudge } from './netpol.ts';
import { matchMap } from './selector.ts';

export type Hop = { id: string; title: string; detail: string; source: 'observed' | 'derived' | 'concept'; anchor: string; ok: boolean | null }; // ok null = could not be checked
export type TraceEndpoint = { pod: string; namespace: string; ip: string; node: string | null; ready: boolean; sameNode: boolean; targetPort: number | null; verdict: Verdict | null };
export type Trace = { result: 'ok' | 'not-found' | 'external-name' | 'no-endpoints' | 'policy-denied' | 'partly-denied' | 'dns-blocked' | 'no-dns' | 'unknown'; hops: Hop[]; endpoints: TraceEndpoint[]; chosen: string | null; port: { port: number; protocol: string; name?: string } | null };
export type TraceCtx = { domain: string | null; proxyMode: string | null; proxyPresent: boolean | null; cni: string | null; nsLabels: Record<string, Record<string, string>> | null }; // null = could not be read

const podKey = (p: any) => `pod:${p.metadata.namespace}/${p.metadata.name}`;
const ipOf = (p: any) => p?.status?.podIP ?? null;

/** Resolve a Service targetPort (number or containerPort name) against a concrete Pod. */
export function resolveTargetPort(tp: any, pod: any, fallback: number, protocol = 'TCP'): number | null {
  if (tp === undefined || tp === null) return fallback;
  if (typeof tp === 'number' || /^\d+$/.test(String(tp))) return +tp;
  return namedPort(pod, tp, protocol) ?? null;
}

export function tracePath(s: Record<string, any[]>, src: { namespace: string; name: string }, svcRef: { namespace: string; name: string }, ctx: TraceCtx, opt: { port?: number; endpoint?: string } = {}): Trace {
  const pods = s.pods ?? []; const nodes = s.nodes ?? []; const pols = s.networkpolicies ?? [];
  const sp = pods.find((p) => p.metadata.namespace === src.namespace && p.metadata.name === src.name);
  const svc = (s.services ?? []).find((x) => x.metadata.namespace === svcRef.namespace && x.metadata.name === svcRef.name);
  const hops: Hop[] = [];
  const out = (result: Trace['result'], endpoints: TraceEndpoint[] = [], chosen: string | null = null, port: Trace['port'] = null): Trace => ({ result, hops, endpoints, chosen, port });
  const unread = ['pods', 'services', 'endpointslices'].filter((k) => !s[k]);
  if (unread.length) { hops.push({ id: 'unread', title: '확인할 수 없음', detail: `${unread.join(', ')} 목록을 읽지 못해(조회 권한 없음 등) 경로를 계산하지 않았습니다 (path unknown).`, source: 'observed', anchor: '', ok: null }); return out('unknown'); }
  const polKnown = canJudge(s.networkpolicies, ctx.nsLabels); const nsLabels = ctx.nsLabels ?? {};
  // what a policy does to a Pod on the network of its node is not defined by Kubernetes: no verdict where one of its policies or an isolated peer is involved
  const judge = (a: any, b: any, port: number | undefined, protocol: string) => { if (!polKnown) return null; const v = evaluateTraffic(pols, nsLabels, a, b, port, protocol); return (a.spec?.hostNetwork || b.spec?.hostNetwork) && (v.ingress.isolated || v.egress.isolated) ? null : v; };
  const HOST_UNSURE = '노드의 네트워크를 쓰는(hostNetwork) Pod에 NetworkPolicy가 어떻게 걸리는지는 CNI마다 달라 차단 여부는 미확인입니다.';
  const POL_UNREAD = 'NetworkPolicy(또는 네임스페이스 라벨)를 읽지 못해 차단 여부는 미확인입니다 (blocking unknown).';
  if (!sp || !svc) { hops.push({ id: 'missing', title: '대상을 찾을 수 없음', detail: !sp ? `Pod ${src.namespace}/${src.name} 없음` : `Service ${svcRef.namespace}/${svcRef.name} 없음`, source: 'observed', anchor: '', ok: false }); return out('not-found'); }

  const nodeIp = (n: string | null) => (nodes.find((x) => x.metadata.name === n)?.status?.addresses ?? []).find((a: any) => a.type === 'InternalIP')?.address ?? '?';
  const srcNode = sp.spec?.nodeName ?? null;
  hops.push({ id: 'src', title: '출발 Pod', detail: `${sp.metadata.namespace}/${sp.metadata.name} · IP ${ipOf(sp) ?? '없음'} · 노드 ${srcNode ?? '미배정'}${sp.spec?.hostNetwork ? ' · hostNetwork(노드 IP 공유)' : ''}`, source: 'observed', anchor: podKey(sp), ok: !!ipOf(sp) });

  const sameNs = svc.metadata.namespace === sp.metadata.namespace;
  const fqdn = `${svc.metadata.name}.${svc.metadata.namespace}.svc.${ctx.domain ?? '<cluster-domain>'}`;
  const ports = svc.spec?.ports ?? [];
  const port = ports.find((p: any) => !opt.port || p.port === opt.port) ?? ports[0] ?? null;
  const portInfo = port ? { port: port.port, protocol: port.protocol ?? 'TCP', name: port.name } : null;

  // 1. DNS — also checks the classic gotcha: an Egress policy that forgets UDP/53 breaks every name lookup
  const dnsSvc = (s.services ?? []).find((x) => x.metadata.namespace === 'kube-system' && (x.metadata.labels?.['k8s-app'] === 'kube-dns' || x.metadata.name === 'kube-dns'));
  const dnsPods = dnsSvc ? pods.filter((p) => p.metadata.namespace === 'kube-system' && dnsSvc.spec?.selector && matchMap(dnsSvc.spec.selector, p.metadata.labels) && ipOf(p)) : [];
  const dnsUp = dnsPods.filter((p) => (p.status?.conditions ?? []).some((c: any) => c.type === 'Ready' && c.status === 'True') && !p.metadata.deletionTimestamp);
  const ask = `"${sameNs ? svc.metadata.name : `${svc.metadata.name}.${svc.metadata.namespace}`}" → ${fqdn}`, policy = sp.spec?.dnsPolicy ?? 'ClusterFirst';
  let dnsPartly = false, dnsUnread = false;
  if (policy === 'Default' || (sp.spec?.hostNetwork && policy === 'ClusterFirst')) { // the kubelet gives it the resolv.conf of the node
    hops.push({ id: 'dns', title: 'DNS 질의', detail: `${ask} — 이 Pod는 노드의 DNS 설정을 씁니다(${policy === 'Default' ? 'dnsPolicy: Default' : 'hostNetwork인데 dnsPolicy가 ClusterFirstWithHostNet이 아님'}). 그래서 CoreDNS에 묻지 않고, Service 이름을 찾지 못합니다.`, source: 'derived', anchor: podKey(sp), ok: false }); return out('no-dns', [], null, portInfo);
  }
  if (policy !== 'None' && dnsPods.length && !dnsUp.length) { hops.push({ id: 'dns', title: 'DNS 질의', detail: `${ask} 를 물을 CoreDNS Pod ${dnsPods.length}개가 모두 Ready가 아닙니다. 이름을 찾지 못합니다.`, source: 'derived', anchor: podKey(dnsPods[0]), ok: false }); return out('no-dns', [], null, portInfo); }
  if (policy === 'None') hops.push({ id: 'dns', title: 'DNS 질의', detail: `${ask} — 이 Pod는 클러스터의 DNS가 아니라 spec.dnsConfig에 적힌 서버(${(sp.spec?.dnsConfig?.nameservers ?? []).join(', ') || '없음'})에 묻습니다(dnsPolicy: None). 그 서버가 Service 이름을 아는지는 여기서 알 수 없습니다.`, source: 'derived', anchor: podKey(sp), ok: null });
  else if (dnsUp.length) {
    const said = dnsUp.map((p) => judge(sp, p, 53, 'UDP')), no = said.filter((v) => v && !v.allowed).length, dnsPod = dnsUp[Math.max(0, said.findIndex((v) => v?.allowed))]; dnsUnread = said.some((v) => !v); dnsPartly = no > 0 && no < said.length;
    const more = no === said.length ? ' 출발 Pod의 Egress NetworkPolicy가 UDP 53을 허용하지 않거나 CoreDNS 쪽 Ingress 정책이 막아 DNS가 막힙니다. Egress 정책을 쓸 때는 kube-dns로 가는 UDP/TCP 53을 따로 허용해야 합니다.' : dnsPartly ? ` CoreDNS Pod ${said.length}개 가운데 ${no}개로 가는 길은 NetworkPolicy가 막습니다. 어느 쪽에 물을지는 그때그때 달라, 이름 찾기가 가끔 실패하거나 늦습니다.` : '';
    hops.push({ id: 'dns', title: 'DNS 질의', detail: `${ask} 를 kube-dns(${dnsSvc!.spec.clusterIP}) → CoreDNS Pod ${dnsPod.metadata.name}에 묻습니다.${more}${dnsUnread ? ` ${polKnown ? HOST_UNSURE : POL_UNREAD}` : ''}`, source: 'derived', anchor: podKey(dnsPod), ok: no ? false : dnsUnread ? null : true });
    if (no === said.length) return out('dns-blocked', [], null, portInfo);
  } else hops.push({ id: 'dns', title: 'DNS 질의', detail: `${fqdn} — kube-dns Service 또는 CoreDNS Pod를 찾지 못해 경로를 확인할 수 없습니다.`, source: 'derived', anchor: podKey(sp), ok: null });
  // CoreDNS was not seen, or is not the one that is asked: whether the name is found is not known, so "reachable" would be a guess
  const dnsUnsure = dnsUnread || !dnsUp.length || policy === 'None', leaving = !!judge(sp, sp, undefined, 'TCP')?.egress.isolated;

  const type = svc.spec?.type ?? 'ClusterIP';
  if (type === 'ExternalName') { hops.push({ id: 'answer', title: 'DNS 응답: CNAME', detail: `${fqdn} → ${svc.spec.externalName}. 클러스터 밖 이름이므로 kube-proxy를 거치지 않습니다.`, source: 'observed', anchor: podKey(sp), ok: true }); return out(dnsUnsure ? 'unknown' : 'external-name', [], null, portInfo); }
  const headless = svc.spec?.clusterIP === 'None';
  hops.push({ id: 'answer', title: headless ? 'DNS 응답: Pod IP 목록 (Headless)' : 'DNS 응답: ClusterIP', detail: headless ? 'Headless Service는 가상 IP가 없어 Ready Pod IP를 직접 돌려줍니다. 클라이언트가 그중 하나에 바로 연결합니다.' : `${svc.spec.clusterIP} — 어떤 NIC에도 없는 가상 IP입니다.`, source: 'observed', anchor: podKey(sp), ok: true });

  // 2. endpoints from EndpointSlices (observed), with policy verdicts (derived)
  const slices = (s.endpointslices ?? []).filter((e) => e.metadata.namespace === svc.metadata.namespace && e.metadata.labels?.['kubernetes.io/service-name'] === svc.metadata.name), proto = portInfo?.protocol ?? 'TCP';
  type Raw = TraceEndpoint & { ending: boolean };
  const raw: Raw[] = slices.flatMap((e) => (e.endpoints ?? []).map((ep: any): Raw => {
    const dp = ep.targetRef?.kind === 'Pod' ? pods.find((p) => p.metadata.namespace === svc.metadata.namespace && p.metadata.name === ep.targetRef.name) : null, listed = (e.ports ?? []).find((pp: any) => (pp.name ?? '') === (port?.name ?? '') && (pp.protocol ?? 'TCP') === proto) ?? (e.ports?.length === 1 && ports.length === 1 ? e.ports[0] : undefined);
    const tp = headless && port ? port.port : listed?.port ?? (e.ports?.length ? null : dp ? resolveTargetPort(port?.targetPort, dp, port?.port, proto) : null), node = ep.nodeName ?? dp?.spec?.nodeName ?? null; // a headless Service does not change the port
    return { pod: ep.targetRef?.name ?? ep.addresses[0], namespace: svc.metadata.namespace, ip: ep.addresses[0], node, ready: ep.conditions?.ready !== false, sameNode: node === srcNode, targetPort: tp, verdict: dp ? judge(sp, dp, tp ?? undefined, proto) : null, ending: !!ep.conditions?.terminating && ep.conditions?.serving !== false };
  }));
  const endpoints: TraceEndpoint[] = raw.map(({ ending: _e, ...e }) => e), local = !headless && svc.spec?.internalTrafficPolicy === 'Local', near = raw.filter((e) => (!local || e.sameNode) && e.targetPort !== null);
  // kube-proxy: ready ones; when there are none, those that are ending but still answer
  const first = near.filter((e) => e.ready), last = headless || first.length ? [] : near.filter((e) => e.ending), ready = first.length ? first : last, unnamed = raw.filter((e) => e.ready && e.targetPort === null).length;
  const svcAnchor = `svc:${svc.metadata.namespace}/${svc.metadata.name}`;
  if (!headless) {
    const mode = ctx.proxyPresent === null ? 'kube-proxy 또는 CNI(DaemonSet을 읽지 못해 미확인)' : ctx.proxyPresent ? `kube-proxy (${ctx.proxyMode ?? '모드 미확인'})` : `kube-proxy 없음 — ${ctx.cni ?? 'CNI'}가 대신 처리하는 것으로 추정`;
    const none = unnamed ? `Ready인 Pod ${unnamed}개에 targetPort "${port?.targetPort}"라는 이름의 ${proto} 포트가 없어 보낼 곳이 없습니다. 컨테이너의 ports[].name을 확인하세요.` : local && raw.some((e) => e.ready) ? `internalTrafficPolicy: Local이라 출발 노드(${srcNode ?? '미배정'})에 있는 엔드포인트로만 보내는데, 이 노드에는 Ready가 없습니다. 요청은 버려집니다(timeout).` : 'Ready 엔드포인트가 0개라 규칙이 연결을 거부합니다(보통 "connection refused" 또는 timeout). selector, Pod readiness를 확인하세요.';
    hops.push({ id: 'dnat', title: 'Service 규칙: DNAT', detail: ready.length ? `${srcNode ?? '출발 노드'}의 ${mode} 규칙이 ${svc.spec.clusterIP}:${port?.port ?? '?'} → ${last.length ? 'Ready가 없어 종료 중이지만 아직 응답하는' : 'Ready'} 엔드포인트 ${ready.length}개 중 하나(PodIP:targetPort)로 목적지를 바꿉니다.${local ? ' internalTrafficPolicy: Local이라 같은 노드의 것만 씁니다.' : ''} 응답은 conntrack이 되돌립니다.` : none, source: 'derived', anchor: svcAnchor, ok: ready.length > 0 });
  }
  if (!ready.length) { if (headless) hops.push({ id: 'dnat', title: 'Ready Pod 없음', detail: 'DNS가 돌려줄 Ready Pod IP가 없습니다.', source: 'derived', anchor: svcAnchor, ok: false }); return out('no-endpoints', endpoints, null, portInfo); }

  // any of them may get the request: "reachable" is only true when all of them can be reached
  const asked = ready.find((e) => e.pod === opt.endpoint), shut = ready.filter((e) => e.verdict && !e.verdict.allowed), partly = !asked && shut.length > 0 && shut.length < ready.length;
  const pick = asked ?? ready.find((e) => !e.verdict || e.verdict.allowed) ?? ready[0];
  const dp = pods.find((p) => p.metadata.namespace === pick.namespace && p.metadata.name === pick.pod);
  hops.push(pick.sameNode
    ? { id: 'net', title: '같은 노드 안에서 전달', detail: `대상 Pod도 ${srcNode}에 있어 노드 밖으로 나가지 않고 veth/브리지(또는 eBPF)로 바로 전달됩니다.`, source: 'concept', anchor: `node:${srcNode}`, ok: true }
    : { id: 'net', title: '노드 간 전달 (CNI)', detail: `${srcNode} (${nodeIp(srcNode)}) → ${pick.node} (${nodeIp(pick.node)}). ${ctx.cni ?? 'CNI'} 방식(라우팅·캡슐화·eBPF)에 따라 노드 사이를 건너며, 목적지는 NAT 없이 Pod IP ${pick.ip} 그대로입니다.`, source: 'concept', anchor: `node:${pick.node}`, ok: true });
  const v = pick.verdict, denied = v && !v.allowed, self = dp === sp;
  hops.push({ id: 'policy', title: 'NetworkPolicy 검사', detail: `${!polKnown ? POL_UNREAD : !dp ? '대상 Pod 정보를 찾지 못해 평가하지 못했습니다.' : !v ? HOST_UNSURE : self ? '출발과 대상이 같은 Pod입니다. 자기 자신에게 가는 요청은 NetworkPolicy가 막지 못합니다.' : `${v.egress.isolated ? `출발 Egress: ${v.egress.allowedBy.length ? `허용(${v.egress.allowedBy.join(', ')})` : '허용 규칙 없음 → 차단'}` : '출발 Pod Egress 격리 없음'} · ${v.ingress.isolated ? `대상 Ingress: ${v.ingress.allowedBy.length ? `허용(${v.ingress.allowedBy.join(', ')})` : '허용 규칙 없음 → 차단'}` : '대상 Pod Ingress 격리 없음'}. 실제 적용은 CNI(${ctx.cni ?? '미확인'})가 지원할 때만입니다.`}${partly ? ` 그런데 엔드포인트 ${ready.length}개 가운데 ${shut.length}개(${shut.slice(0, 5).map((e) => e.pod).join(', ')}${shut.length > 5 ? ' …' : ''})로 가는 길은 정책이 막습니다. 요청이 어디로 갈지는 고를 수 없으므로, 어떤 때는 되고 어떤 때는 멈춥니다.` : ''}`, source: 'derived', anchor: `pod:${pick.namespace}/${pick.pod}`, ok: partly ? false : v ? !denied : null });
  if (denied) return out('policy-denied', endpoints, pick.pod, portInfo);
  const declared = (dp?.spec?.containers ?? []).some((c: any) => (c.ports ?? []).some((p: any) => p.containerPort === pick.targetPort)), meant = headless && port && dp ? resolveTargetPort(port.targetPort, dp, port.port, proto) : pick.targetPort, astray = meant !== pick.targetPort;
  hops.push({ id: 'arrive', title: '대상 Pod 도착', detail: `${pick.pod} ${pick.ip}:${pick.targetPort ?? '?'}${!headless && port && typeof port.targetPort === 'string' ? ` (targetPort 이름 "${port.targetPort}" → ${pick.targetPort})` : ''}. ${astray ? `Headless Service는 포트를 바꾸지 않습니다. targetPort(${port!.targetPort})가 아니라 요청한 ${port!.port} 포트로 바로 가므로, 앱이 ${port!.port}에서 듣지 않으면 거부됩니다. ` : ''}${declared ? '컨테이너가 이 포트를 선언했습니다.' : 'containerPort 선언에는 없습니다(선언 없이도 listen할 수 있으므로 앱 설정 확인 필요).'}`, source: 'observed', anchor: `pod:${pick.namespace}/${pick.pod}`, ok: astray ? null : true });
  if (partly || dnsPartly) return out('partly-denied', endpoints, pick.pod, portInfo);
  return out(polKnown && !dnsUnsure && !astray && ready.every((e) => e.verdict || (!leaving && !pods.some((p) => p.metadata.namespace === e.namespace && p.metadata.name === e.pod))) ? 'ok' : 'unknown', endpoints, pick.pod, portInfo);
}

/** Which role a Pod plays in the cluster picture (derived from labels/names/namespace). */
export type PodRole = 'control-plane' | 'node-agent' | 'cni' | 'dns' | 'addon' | 'workload';
const CP = ['kube-apiserver', 'etcd', 'kube-scheduler', 'kube-controller-manager', 'cloud-controller-manager'];
const CNI_RE = /^(calico|cilium|flannel|kube-flannel|weave|canal|antrea|kube-router|kindnet|aws-node|azure-cni|ovnkube)/;
export function podRole(p: any): PodRole {
  const ns = p.metadata.namespace; const l = p.metadata.labels ?? {}; const n = p.metadata.name;
  const comp = l.component ?? '';
  if (CP.includes(comp) || CP.some((c) => n.startsWith(c + '-'))) return 'control-plane';
  if (l['k8s-app'] === 'kube-proxy' || n.startsWith('kube-proxy-')) return 'node-agent';
  if (CNI_RE.test(n) || CNI_RE.test(l['k8s-app'] ?? '') || CNI_RE.test(l['app.kubernetes.io/name'] ?? '')) return 'cni';
  if (l['k8s-app'] === 'kube-dns' || n.startsWith('coredns-')) return 'dns';
  if (/^kube-|-system$/.test(ns)) return 'addon';
  return 'workload';
}
