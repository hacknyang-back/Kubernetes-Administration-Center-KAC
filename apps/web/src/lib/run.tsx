// One way to run a write: errors keep their category; 428 confirm_required → typed-name prompt → retry.
import { useState, type ReactNode } from 'react';
import { clusterShown, post, ApiError, ERROR_LABEL } from './api.ts';
import { useApp } from './state.tsx';
import { Modal, ConfirmName, Kubectl, ErrorBox } from '../components/ui.tsx';
import { AlertTriangle } from 'lucide-react';

/** ok = everything worked; data is also there when only a part did. */
export type RunResult = { ok: boolean; data?: any; error?: ApiError };

/** What the preview on the screen was compared with. The server sends the change only while that still stands. */
export const seenIn = (preview: any): Record<string, string> | undefined => (preview?.dryRun ? Object.fromEntries(preview.results.filter((r: any) => r.seen).map((r: any) => [r.target, r.seen])) : undefined);

export function useRunner() {
  const { toast } = useApp();
  const [ask, setAsk] = useState<{ name: string; target?: string; context?: string; path: string; body: any; label: string; cluster: string; resolve: (r: RunResult) => void } | null>(null);
  const [typed, setTyped] = useState('');
  const [last, setLast] = useState<{ label: string; data?: any; error?: ApiError } | null>(null);

  /** `cluster`: the one that was on the screen when the question was asked. The answer goes there or nowhere. */
  const exec = async (path: string, body: any, label: string, cluster = clusterShown()): Promise<RunResult> => {
    try {
      const data = await post(path, body, cluster);
      setLast({ label, data });
      const warnings = data?.warnings ?? data?.results?.flatMap((r: any) => r.warnings ?? []) ?? []; const note = warnings.length ? `경고: ${warnings.join(' / ')}` : undefined;
      const bad = data?.outcome; // answered, but not everything worked: partial | error
      if (bad) toast({ kind: bad.result === 'partial' ? 'warn' : 'err', title: `${label} — ${bad.message}`, body: note });
      // "requested": the API server took the change, the controllers still have to carry it out
      else toast({ kind: warnings.length ? 'warn' : 'ok', title: `${label} ${body?.dryRun ? '미리보기(dry-run) 통과' : data?.accepted ? '요청됨 · requested' : '완료'}`, body: note });
      return { ok: !bad, data };
    } catch (e: any) {
      if (e instanceof ApiError && e.code === 'confirm_required') {
        const name = /"([^"]+)"/.exec(e.message)?.[1] ?? '';
        setTyped('');
        return new Promise((resolve) => setAsk({ name, target: e.target, context: e.context, path, body, label, cluster, resolve }));
      }
      setLast({ label, error: e });
      toast({ kind: 'err', title: `${label} 실패 — ${ERROR_LABEL[e.code] ?? e.code}`, body: e.message });
      return { ok: false, error: e };
    }
  };

  const modal: ReactNode = ask && (
    <Modal title={<span className="row"><AlertTriangle color="var(--warn)" />{ask.label} 확인</span>} onClose={() => { ask.resolve({ ok: false }); setAsk(null); }}
      footer={<><button className="btn" onClick={() => { ask.resolve({ ok: false }); setAsk(null); }}>취소</button>
        <button className="btn danger solid" disabled={typed !== ask.name} onClick={async () => { const a = ask; setAsk(null); a.resolve(await exec(a.path, { ...a.body, confirm: typed }, a.label, a.cluster)); }}>실행</button></>}>
      <p>이 작업은 되돌리기 어렵거나 영향 범위가 큽니다 (삭제·drain·replicas 0·클러스터 범위·시스템 네임스페이스·RBAC).</p>
      {ask.target && <p>대상: <b className="mono">{ask.target}</b> · 클러스터 <b className="mono">{ask.context}</b></p>}
      <ConfirmName name={ask.name} value={typed} onChange={setTyped} />
    </Modal>
  );

  const resultPanel: ReactNode = last && (
    <div className="stack" style={{ gap: 6 }}>
      <div className="small muted">마지막 작업: {last.label}</div>
      {last.error ? <ErrorBox error={last.error} /> : <>
        {(last.data?.warnings ?? []).length > 0 && <div className="alert warn"><AlertTriangle /><div><div className="ttl">경고 (예: Pod Security Admission)</div>{last.data.warnings.map((w: string) => <div key={w} className="small mono">{w}</div>)}</div></div>}
        <Kubectl k={last.data?.kubectl} />
      </>}
    </div>
  );
  return { exec, modal, resultPanel, last };
}
