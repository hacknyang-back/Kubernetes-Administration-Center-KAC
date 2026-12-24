import { proofFor } from './key.ts';
// Fetch wrapper. Errors keep the category from the server (unauthenticated / forbidden / not_found /
// conflict / invalid / network / timeout / not_served / read_only / confirm_required) so the UI can say why.
export class ApiError extends Error {
  status: number; code: string; k8sStatus?: number; reason?: string; target?: string; context?: string; retry?: () => void;
  constructor(status: number, body: any) {
    super(body?.message ?? `HTTP ${status}`);
    this.status = status; this.code = body?.error ?? 'error'; this.k8sStatus = body?.k8sStatus; this.reason = body?.reason; this.target = body?.target; this.context = body?.context;
  }
}

// The cluster this tab shows. Every request carries it, so the server refuses (409) once another tab switched context.
let shown = ''; let onStale = () => {};
export const showCluster = (id: string | null) => { shown = id ?? ''; };
export const whenStale = (f: () => void) => { onStale = f; };
/** What the headers say, for URLs that cannot carry one (EventSource). */
export const clusterParam = () => (shown ? `&cluster=${shown}` : '');

export async function api<T = any>(path: string, opts: { method?: string; body?: any; signal?: AbortSignal } = {}): Promise<T> {
  let res: Response; const url = '/api' + path, method = opts.method ?? 'GET', body = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
  try {
    res = await fetch(url, {
      method, signal: opts.signal, credentials: 'same-origin',
      headers: { 'X-KAC-Proof': proofFor(method, url, body), ...(shown ? { 'X-KAC-Cluster': shown } : {}), ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(opts.method && opts.method !== 'GET' ? { 'X-KAC-Request': '1' } : {}) },
      body,
    });
  } catch (e: any) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError(0, { error: 'network', message: `KAC 서버에 연결할 수 없습니다: ${e.message}` });
  }
  const text = await res.text();
  let answer: any = text;
  try { answer = text ? JSON.parse(text) : null; } catch {}
  if (!res.ok) { const e = new ApiError(res.status, typeof answer === 'object' ? answer : { message: text }); if (e.code === 'context_changed') onStale(); throw e; }
  return answer as T;
}
export const post = <T = any>(path: string, body: any) => api<T>(path, { method: 'POST', body });

export const ERROR_LABEL: Record<string, string> = {
  unauthenticated: '인증 실패 (401)', forbidden: '권한 없음 (403)', not_found: '리소스 없음 (404)', conflict: '충돌 (409)', invalid: '검증 실패 (422)',
  network: '네트워크 오류', timeout: '시간 초과', not_served: 'API 미지원', read_only: '읽기 전용 모드', confirm_required: '확인 필요', server_error: 'API 서버 오류 (5xx)',
  gone: '만료됨 (410)', throttled: '요청 제한 (429)', unauthorized: 'KAC 로그인 필요', csrf: '요청 차단 (CSRF)', config: 'kubeconfig/자격 증명 오류', yaml_invalid: 'YAML 오류', masked_secret: '마스킹된 값', drain_blocked: 'drain 불가', paused: '일시 중지된 Deployment · paused', audit_failed: '감사 기록 실패 · audit failed', discovery_failed: 'API 목록 조회 실패 · discovery failed', unsupported: '지원하지 않음', context_changed: '클러스터가 바뀜 · cluster changed',
};
