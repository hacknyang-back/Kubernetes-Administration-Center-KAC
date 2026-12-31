// Keep the catalog light. Each lesson's engine and its scenes load only on entry.
import { readCourse } from './academy-record.ts';

export const study = {
  pods: { label: 'Pod와 소유 관계', question: '삭제한 Pod가 다시 생기는 이유는 무엇일까?', minutes: 10,
    prior: '컨테이너 실행 경험', review: ['self-healing', 'init-sidecar'] },
  academy: { label: 'Service 첫 진단', question: 'Pod가 Running인데 왜 Service로 접속할 수 없을까?', minutes: 15,
    prior: 'Pod와 라벨', review: ['service', 'probes'] },
  routing: { label: 'Service 경로와 재평가', question: '같은 연결 거절이라도 막힌 곳이 다를까요?', minutes: 20,
    prior: 'Service 첫 진단', review: ['service', 'probes', 'logs'] },
  rollout: { label: '배포와 복구', question: '요청은 성공하는데 새 배포가 왜 멈췄을까?', minutes: 15, prior: 'ReplicaSet과 Ready', review: ['rolling-update', 'configmap', 'logs', 'scheduling'] },
  resources: { label: '자원과 저장소', question: 'Pod에 필요한 자원과 남겨야 할 데이터는 무엇일까?', minutes: 20, prior: '배치와 롤링 업데이트', review: ['qos', 'scheduling', 'storage', 'statefulset'] },
  operations: { label: '운영과 권한', question: '누가 어디까지 접근할 수 있어야 할까?', minutes: 35, prior: '배치와 Service', review: ['drain', 'pdb', 'serviceaccount', 'rbac', 'dns', 'netpol', 'ingress', 'gateway'] },
  project: { label: '종합 프로젝트', question: '전시 카탈로그를 복구하고 기록을 지킬 수 있을까?', minutes: 30, prior: '배포·요청·저장소·정책', review: ['service', 'storage', 'netpol', 'rolling-update'] },
};
export type Unit = keyof typeof study;
export const order = Object.keys(study) as Unit[];
export const routeFor = (id: Unit) => id === 'academy' ? '#/learn/academy' : '#/learn/course/' + id;
export function validReview(id: Unit, catalog: readonly { id: string }[], required = study[id]?.review) {
  return !!required?.length && new Set(required).size === required.length &&
    required.every(k => catalog.filter(l => l.id === k).length === 1);
}
export const studyKey = (id: Unit) => 'kac.academy.course.v1.' + id;
export type Credit = 'practice' | 'independent';
function parseCredit(id: Unit, raw: string | null): Credit | null {
  if (raw === null) return null;
  const r = JSON.parse(raw);
  if (r?.unit === id && r.rule === 1 && r.source === 'kube/bench' && (r.credit === 'practice' || (id === 'routing' && r.credit === 'independent'))) return r.credit;
  throw Error('invalid record');
}
export function previous(id: Unit): Credit | null {
  return parseCredit(id, localStorage.getItem(studyKey(id)));
}
export function saveCredit(id: Unit, credit: Credit) {
  if (credit === 'independent' && id !== 'routing') throw Error('practice only');
  const raw = localStorage.getItem(studyKey(id));
  let old: Credit | null = null;
  try { old = parseCredit(id, raw); } catch { /* replace damaged record only with a new, verified outcome */ }
  const earned = old === 'independent' ? old : credit;
  localStorage.setItem(studyKey(id), JSON.stringify({ unit: id, source: 'kube/bench', rule: 1, credit: earned }));
  return earned;
}

export function studyStatus(id: Unit) {
  if (id === 'academy') {
    const { earned, error } = readCourse();
    return error ? '기록 확인 불가' : { start: '', concept: '개념 확인', repair: '연습 복구', independent: '독립 확인 통과' }[earned];
  }
  try {
    const c = previous(id);
    return c === 'independent' ? '독립 확인 통과' : c ? '연습 성공' : '';
  } catch { return '기록 확인 불가'; }
}
