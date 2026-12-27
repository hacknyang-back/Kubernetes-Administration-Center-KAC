import { useRef, useState } from 'react';
import YAML from 'yaml';
import { Eye, Save } from 'lucide-react';
import { useApp } from '../lib/state.tsx';
import { seenIn, useRunner } from '../lib/run.tsx';
import { Card, Diff, Learn, Kubectl, BusyButton, ErrorBox, DocStatus } from '../components/ui.tsx';

import { templateFor, TEMPLATES } from '../lib/templates.ts';

export function Apply({ q }: { q: URLSearchParams }) {
  const app = useApp(); const run = useRunner();
  const start = templateFor(q.get('kind'), q.get('gvr'), app.ns);
  const [text, setText] = useState(start); const [before, setBefore] = useState(''); const untouched = useRef(start);
  const take = (t: string) => { if (text.trim() && text !== untouched.current) setBefore(text); untouched.current = t; setText(t); setPreview(null); }; // what was typed is kept for the way back
  const [preview, setPreview] = useState<any>(null); const [err, setErr] = useState('');
  const [force, setForce] = useState(false);
  const docs = (() => { try { return YAML.parseAllDocuments(text).map((d) => { if (d.errors.length) throw d.errors[0]; return d.toJS(); }).filter(Boolean); } catch (e: any) { return e as Error; } })();
  const ok = Array.isArray(docs);
  const go = async (dryRun: boolean) => {
    if (!ok) { setErr((docs as Error).message); return; }
    setErr(''); const r = await run.exec('/apply', { yaml: text, dryRun, force, namespace: app.ns || undefined, seen: dryRun ? undefined : seenIn(preview) }, dryRun ? '서버 검증(dry-run)' : 'Server-Side Apply');
    if (r.data) setPreview(r.data); else if (r.error?.code === 'changed_since') setPreview(null); // what it showed is no longer so
  };
  return (
    <div className="page">
      <div className="page-head"><div className="title"><h1>YAML 적용</h1><p>여러 문서(---)를 Server-Side Apply로 적용합니다. 먼저 <b>서버 검증(dry-run)</b>으로 스키마·admission 결과와 현재 객체 대비 diff를 확인하세요. {q.get('kind') ? `(${q.get('kind')} 만들기)` : ''}</p></div></div>
      <div className="grid g2">
        <Card title="매니페스트" actions={<select className="input" value="" onChange={(e) => take(templateFor(e.target.value, null, app.ns))} aria-label="템플릿"><option value="">템플릿 선택…</option>{Object.keys(TEMPLATES).map((t) => <option key={t}>{t}</option>)}</select>}>
          {before && <div className="alert info" style={{ marginBottom: 6 }}><div className="small">템플릿으로 바꿨습니다. <button className="btn sm" onClick={() => { setText(before); setBefore(''); setPreview(null); }}>쓰던 내용으로 되돌리기</button></div></div>}
          <textarea className="input" rows={30} value={text} onChange={(e) => { setText(e.target.value); setPreview(null); }} spellCheck={false} aria-label="YAML" />
          {!ok && <div className="alert err" style={{ marginTop: 6 }}><div className="mono small">YAML 문법 오류: {(docs as Error).message}</div></div>}
          {err && <div className="alert err"><div>{err}</div></div>}
          <div className="row" style={{ marginTop: 8 }}>
            <BusyButton className="btn" onClick={() => go(true)} disabled={!ok}><Eye />서버 검증 + Diff</BusyButton>
            {/* RBAC differs per document; the API server decides and KAC shows its 403 verbatim. */}
            <BusyButton className="btn primary" onClick={() => go(false)} disabled={!ok || app.session?.mode !== 'admin'} title={app.session?.mode !== 'admin' ? '읽기 전용 모드 — 상단에서 관리 모드로 전환' : ''}><Save />적용</BusyButton>
            <label className="check" title="다른 field manager가 소유한 필드를 덮어씀"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />충돌 시 강제 (force)</label>
          </div>
          <div className="small muted" style={{ marginTop: 4 }}>{ok ? `${(docs as any[]).length}개 문서: ${(docs as any[]).map((d) => `${d.kind}/${d.metadata?.name}`).join(', ')}` : ''}</div>
        </Card>
        <div className="stack">
          {preview ? preview.results.map((r: any) => (
            <Card key={r.target} title={`${r.target} ${!r.diff ? '' : r.created ? '(새로 생성)' : '(변경)'}`} actions={<DocStatus r={r} />}>
              {r.error && <ErrorBox error={r.error} />}{r.diff && <Diff lines={r.diff} />}{r.status === 'skipped' && <div className="small muted">앞 문서가 실패해서 보내지 않았습니다. (not sent)</div>}
              {r.warnings?.length > 0 && <div className="alert warn" style={{ marginTop: 8 }}><div><div className="ttl">경고</div>{r.warnings.map((w: string) => <div key={w} className="small mono">{w}</div>)}</div></div>}
              {r.kubectl && <div style={{ marginTop: 8 }}><Kubectl k={r.kubectl} /></div>}
            </Card>
          )) : <Card><div className="small muted">서버 검증 결과가 여기에 표시됩니다.</div></Card>}
          {run.resultPanel && !preview && <Card>{run.resultPanel}</Card>}
          <Learn refs={['k8s-ssa', 'k8s-dry-run', 'k8s-psa']}>KAC는 field manager <code>hacknyang-kac</code>로 Server-Side Apply를 합니다. 다른 도구(kubectl, Helm 등)가 소유한 필드를 바꾸면 <b>409 Conflict</b>가 나며, 의도한 경우에만 force를 켜세요. 테스트 리소스에는 <code>app.kubernetes.io/managed-by=hacknyang-kac</code> 라벨과 <code>kac-</code> 네임스페이스를 쓰는 것을 권장합니다.</Learn>
        </div>
      </div>
      {run.modal}
    </div>
  );
}
