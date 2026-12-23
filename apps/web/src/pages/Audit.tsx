import { RefreshCw } from 'lucide-react';
import { useFetch } from '../lib/state.tsx';
import { ErrorBox, Loading, Health, fmtTime, Empty } from '../components/ui.tsx';

// started without an end: KAC stopped in the middle, or the change still runs
const RESULT: Record<string, [any, string]> = { ok: ['ok', 'ok'], partial: ['warn', '일부 · partial'], started: ['unknown', '끝 기록 없음 · unfinished'] };

export function Audit() {
  const { data, error, loading, refresh } = useFetch<any[]>('/audit');
  return (
    <div className="page">
      <div className="page-head"><div className="title"><h1>KAC 감사 기록</h1><p>KAC를 통한 모든 변경·dry-run·모드 전환·Secret 표시를 기록합니다 (누가·언제·어떤 리소스·결과). Secret 값, 요청 본문, 실행한 명령의 인자, API 서버가 되돌려 준 입력값은 기록하지 않습니다. 화면에는 최근 500개가 나옵니다. 파일: <code>data/audit.jsonl</code> (0.2.0 이전에 쓴 줄에는 값이 남아 있을 수 있습니다)</p></div>
        <div className="actions"><button className="btn" onClick={refresh}><RefreshCw />새로고침</button></div></div>
      <ErrorBox error={error} />{loading && !data && <Loading />}
      {data && !data.length && <div className="card"><Empty title="아직 기록이 없습니다" /></div>}
      {data && data.length > 0 && <div className="card" style={{ overflow: 'auto' }}><table className="t"><thead><tr><th>시각</th><th>작업</th><th>대상</th><th>결과</th><th>자격 증명 · context</th><th>메시지 / 경고</th></tr></thead><tbody>
        {data.map((e, i) => <tr key={i}><td className="small nowrap">{e.at ? fmtTime(e.at) : '—'}</td><td className="mono small">{e.action}{e.dryRun && <span className="badge outline" style={{ marginLeft: 4 }}>dry-run</span>}</td><td className="mono small">{e.target}</td><td><Health h={RESULT[e.result]?.[0] ?? 'err'}>{RESULT[e.result]?.[1] ?? e.result}{e.status ? ` ${e.status}` : ''}</Health></td><td className="small">{e.identity ?? '—'}<div className="muted">{e.context}</div></td><td className="small">{e.message}{e.warnings?.map((w: string) => <div key={w} className="muted">{w}</div>)}</td></tr>)}
      </tbody></table></div>}
    </div>
  );
}
