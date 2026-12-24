// Which lesson practises a finding or a kind. Kept apart from the lessons themselves: every page links to them, only the lesson page needs their text.
export const LESSON_TITLES: Record<string, string> = {
  'self-healing': 'Pod가 죽으면? — 원하는 상태와 자가 치유',
  scheduling: '스케줄러는 어떻게 노드를 고를까',
  'rolling-update': '롤링 업데이트와 롤백',
  'node-failure': '노드가 꺼지면 무슨 일이 일어날까',
  service: 'Service와 EndpointSlice',
  drain: '노드 유지보수: cordon과 drain',
  'taints-affinity': 'Taint·Toleration과 nodeSelector',
  pdb: 'PodDisruptionBudget과 안전한 유지보수',
  hpa: 'HPA: 부하에 따라 늘고 줄기',
  netpol: 'NetworkPolicy: 허용과 차단 설계하기',
  rbac: 'RBAC: 누가 무엇을 할 수 있나',
  storage: 'PV·PVC·StorageClass와 데이터 지속성',
};
export type LessonLink = { id: string; title: string };
const link = (id?: string): LessonLink | null => (id && LESSON_TITLES[id] ? { id, title: LESSON_TITLES[id] } : null);

/** Where a real finding or resource kind can be practised safely in the sandbox. */
const RULE_LESSON: Record<string, string> = { 'netpol-deny': 'netpol', 'pvc-pending': 'storage', 'pvc-sc-missing': 'storage', 'pvc-no-default': 'storage', 'pvc-static': 'storage', 'pvc-wffc': 'storage', 'pod-unschedulable': 'scheduling', 'image-pull': 'rolling-update', 'rollout-stuck': 'rolling-update', crashloop: 'self-healing', 'service-selector': 'service', 'service-notready': 'service', 'node-notready': 'node-failure', 'node-cordoned': 'drain', 'replicas-unmet': 'scheduling' };
const KIND_LESSON: Record<string, string[]> = { Deployment: ['rolling-update', 'self-healing'], ReplicaSet: ['self-healing'], Pod: ['self-healing', 'scheduling'], Service: ['service'], EndpointSlice: ['service'], Node: ['node-failure', 'taints-affinity', 'drain', 'scheduling'], PodDisruptionBudget: ['pdb', 'drain'], HorizontalPodAutoscaler: ['hpa'], NetworkPolicy: ['netpol'], PersistentVolumeClaim: ['storage'], PersistentVolume: ['storage'], StorageClass: ['storage'], Role: ['rbac'], ClusterRole: ['rbac'], RoleBinding: ['rbac'], ClusterRoleBinding: ['rbac'], ServiceAccount: ['rbac'] };
/** `text` (finding summary/evidence) refines the pick, e.g. a taint/selector FailedScheduling → the taints lesson. */
export const lessonForRule = (rule: string, text = '') => link(rule === 'pod-unschedulable' && notJustResources(text) ? 'taints-affinity' : RULE_LESSON[rule]);
/** The control plane is always tainted, so its reason says nothing. v1.34+ hides taint names: then the larger group decides. */
function notJustResources(text: string) {
  const t = text.replace(/\d+ node\(s\) had (untolerated )?taint \{node-role\.kubernetes\.io\/[^}]*\}/g, ''); const sum = (re: RegExp) => [...t.matchAll(re)].reduce((n, m) => n + +m[1], 0);
  return /taint \{|affinity|selector/.test(t) || sum(/(\d+) node\(s\) had untolerated taint\(s\)/g) > sum(/(\d+) Insufficient/g);
}
export const lessonsForKind = (kind: string) => (KIND_LESSON[kind] ?? []).flatMap((id) => link(id) ?? []);
