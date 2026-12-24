// The menu, by what a person came to do (not by API group), the families of resource kinds, and what Cube says on each screen.
import type * as HN from '../../public/hn/dist/hn-foundation.esm.js';

/** Icons the foundation does not have: 24×24 outlines. */
export const ICONS: Record<string, string[]> = {
  school: ['M3 9l9-4.5L21 9l-9 4.5z', 'M7 11.2V16c1.4 1.3 3 2 5 2s3.6-.7 5-2v-4.8', 'M21 9v5.5'], map: ['M4 6.5 9 4.5l6 2 5-2v13l-5 2-6-2-5 2z', 'M9 4.5v13M15 6.5v13'],
  wrench: ['M14.5 6.5a4 4 0 0 1 5-1.3l-2.7 2.7 1.3 1.3 2.7-2.7a4 4 0 0 1-5.3 5L8.5 18.5a2 2 0 0 1-3-3l7-7a4 4 0 0 1 2-2z'], flask: ['M9.5 4h5M10.5 4v5.5L5.5 18a1.4 1.4 0 0 0 1.2 2h10.6a1.4 1.4 0 0 0 1.2-2l-5-8.5V4', 'M8 15h8'],
  route: ['M4 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0M16 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0', 'M8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7'], layers: ['M12 4l8 4-8 4-8-4z', 'M4 12l8 4 8-4M4 16l8 4 8-4'], net: ['M12 4v5M6 20v-4h12v4M12 9v7', 'M9.5 3.5h5v5h-5zM3.5 17.5h5v3h-5zM15.5 17.5h5v3h-5z'],
  graph: ['M4 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0M16 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0M10 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0', 'M7 7.5l4 8.7M17 6.7l-4 9.5M8 6l8-1'], pulse: ['M3 12h4l2.5-6 5 12L17 12h4'], gauge: ['M4 17a8 8 0 1 1 16 0', 'M12 17l4-5'], check2: ['M5 4h14v16H5z', 'M8.5 12l2.5 2.5 4.5-5'], code: ['M9 7l-5 5 5 5M15 7l5 5-5 5'],
};

export const NAV: HN.NavSection[] = [
  { id: 'study', label: '배우기', icon: 'school', items: [
    { id: 'learn', label: '배움터', href: '#/learn', icon: 'school' }, { id: 'repair', label: '고장 수리소', href: '#/repair', icon: 'wrench' }, { id: 'cka', label: 'CKA 연습장', href: '#/cka', icon: 'check2' }, { id: 'sandbox', label: '자유 실험실', href: '#/learn/sandbox', icon: 'flask' }, { id: 'flow', label: '요청의 여행', href: '#/learn/flow/pod', icon: 'route' }] },
  { id: 'look', label: '둘러보기', icon: 'map', items: [
    { id: 'map', label: '클러스터 지도', href: '#/map', icon: 'map' }, { id: 'workloads', label: '워크로드', href: '#/r/apps/v1/deployments', icon: 'box' }, { id: 'network', label: '네트워크', href: '#/network', icon: 'net' },
    { id: 'storage', label: '스토리지', href: '#/r/core/v1/persistentvolumeclaims', icon: 'data' }, { id: 'config', label: '구성·보안', href: '#/r/core/v1/configmaps', icon: 'shield' }, { id: 'graph', label: '관계도', href: '#/graph', icon: 'graph' }] },
  { id: 'fix', label: '고치기', icon: 'wrench', items: [
    { id: 'diagnose', label: '진단 센터', href: '#/diagnose', icon: 'pulse' }, { id: 'topology', label: '요청 따라가기', href: '#/topology', icon: 'route' }, { id: 'events', label: '이벤트', href: '#/events', icon: 'clock' },
    { id: 'usage', label: '사용량', href: '#/usage', icon: 'gauge' }, { id: 'access', label: '권한 조회', href: '#/access', icon: 'lock' }] },
  { id: 'run', label: '관리하기', icon: 'settings', items: [
    { id: 'overview', label: '클러스터 점검', href: '#/overview', icon: 'check2' }, { id: 'nodes', label: '노드', href: '#/r/core/v1/nodes', icon: 'server' }, { id: 'apply', label: 'YAML 적용', href: '#/apply', icon: 'code' },
    { id: 'audit', label: '감사 기록', href: '#/audit', icon: 'list' }, { id: 'settings', label: '설정', href: '#/settings', icon: 'settings' }] },
];

/** Kinds that are looked at together: tabs over the list. The first word is the menu entry they belong to. */
export const FAMILIES: Record<string, [to: string, label: string][]> = {
  workloads: [['r/apps/v1/deployments', 'Deployment'], ['r/core/v1/pods', 'Pod'], ['r/apps/v1/replicasets', 'ReplicaSet'], ['r/apps/v1/statefulsets', 'StatefulSet'], ['r/apps/v1/daemonsets', 'DaemonSet'], ['r/batch/v1/jobs', 'Job'], ['r/batch/v1/cronjobs', 'CronJob'], ['r/autoscaling/v2/horizontalpodautoscalers', 'HPA'], ['r/policy/v1/poddisruptionbudgets', 'PDB']],
  network: [['network', '3계층 그림'], ['r/core/v1/services', 'Service'], ['r/discovery.k8s.io/v1/endpointslices', 'EndpointSlice'], ['r/networking.k8s.io/v1/ingresses', 'Ingress'], ['r/gateway.networking.k8s.io/v1/gateways', 'Gateway API'], ['r/networking.k8s.io/v1/networkpolicies', 'NetworkPolicy']],
  storage: [['r/core/v1/persistentvolumeclaims', 'PVC'], ['r/core/v1/persistentvolumes', 'PV'], ['r/storage.k8s.io/v1/storageclasses', 'StorageClass']],
  config: [['r/core/v1/configmaps', 'ConfigMap'], ['r/core/v1/secrets', 'Secret'], ['r/core/v1/serviceaccounts', 'ServiceAccount'], ['r/rbac.authorization.k8s.io/v1/rolebindings', 'RBAC 바인딩'], ['r/core/v1/resourcequotas', 'Quota · LimitRange']],
  nodes: [['r/core/v1/nodes', '노드'], ['r/core/v1/namespaces', '네임스페이스']],
};
/** Kinds without a tab of their own that are reached from a list. */
const ALSO: Record<string, string> = { 'rbac.authorization.k8s.io': 'config', 'gateway.networking.k8s.io': 'network', 'storage.k8s.io': 'storage', 'networking.k8s.io': 'network', 'discovery.k8s.io': 'network', 'coordination.k8s.io': 'nodes', apps: 'workloads', batch: 'workloads', autoscaling: 'workloads', policy: 'workloads' };

/** Which menu entry an address belongs to. */
export function placeOf(path: string[]): string | null {
  const [a, ...rest] = path;
  if (!a) return 'map';
  if (a === 'learn') return ['flow', 'sandbox'].includes(rest[0]) ? rest[0] : 'learn';
  if (a === 'r' || a === 'o') {
    const gvr = rest.slice(0, 3).join('/');
    return Object.entries(FAMILIES).find(([, l]) => l.some(([to]) => to === `r/${gvr}`))?.[0] ?? ALSO[rest[0]] ?? 'config';
  }
  return NAV.some((s) => s.items!.some((i) => i.id === a)) ? a : null;
}
export const labelOf = (id: string | null) => NAV.flatMap((s) => s.items!).find((i) => i.id === id)?.label ?? null;

/** One line of guidance per screen. The map says its own, from what is on it. */
export const CUBE: Record<string, string> = {
  learn: '읽지만 말고 눌러 보세요. 여기서는 무엇을 망가뜨려도 괜찮아요.', repair: '환자가 왔어요! 증상을 듣고, 증거를 모으고, 그다음에 고쳐요. 순서를 지키면 덜 헤매요.', cka: '손으로 풀고 상태로 채점해요. 막히면 표시해 두고 다음 문제로 가는 것도 실력이에요.', sandbox: '정답이 없는 곳이에요. 노드를 꺼 보고, Pod를 지워 보고, 무슨 일이 생기는지 지켜보세요.', flow: '명령 하나가 어디를 거쳐 가는지 한 걸음씩 따라가 볼게요.',
  workloads: 'Deployment는 "이만큼 돌려 줘"라는 부탁이고, Pod는 그 부탁으로 생긴 실제 일꾼이에요.', network: 'Pod의 주소는 자주 바뀌어요. 그래서 바뀌지 않는 문, Service로 찾아가요.', storage: 'PVC는 "저장 공간 주세요"라는 신청서, PV는 실제 공간이에요. 둘이 짝을 맺어야 쓸 수 있어요.',
  config: '설정은 ConfigMap, 비밀은 Secret에 두어요. Secret의 값은 눌러야만 보이고, 본 것은 기록에 남아요.', graph: '무엇이 무엇을 만들고, 누가 누구를 고르는지 선으로 이어 봤어요.',
  diagnose: '증상이 아니라 근거부터 보세요. "확정 원인"은 클러스터가 직접 말해 준 것만 붙여요.', topology: '출발할 Pod와 찾아갈 Service를 고르면, 요청이 지나는 길을 보여 드려요.', events: '무슨 일이 있었는지 시간 순서로 남은 메모예요. 보통 한 시간이 지나면 사라져요.',
  usage: 'requests는 예약, 사용량은 실제로 쓴 양이에요. 둘의 차이를 찾아보세요.', access: '"누가 무엇을 할 수 있나"를 물어보는 곳이에요. 권한 오류를 만나면 여기부터예요.',
  overview: '클러스터가 일할 준비가 됐는지 확인하는 점검표예요. 물음표는 "모른다"는 뜻이지 "괜찮다"가 아니에요.', nodes: '노드는 Pod가 사는 컴퓨터예요. 비우기 전에 누가 살고 있는지 먼저 보세요.', apply: '바로 적용하지 말고 서버 검증(dry-run)으로 무엇이 바뀔지 먼저 보세요.',
  audit: 'KAC로 바꾼 일은 모두 여기에 남아요. 비밀값은 남기지 않아요.', settings: '글자와 색, 설명의 양을 내 눈에 맞게 바꿔 보세요.',
};
