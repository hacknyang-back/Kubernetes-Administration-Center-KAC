import { useState } from 'react';
import type { Unit } from '../../lib/study.ts';

const questions: Partial<Record<Unit, [string, string, string, number, string]>> = {
  routing: ['준비 주소가 두 개라면 요청 성공도 확실할까요?', '확실하다', '아직 모른다', 1,
    '준비 주소에 전달하는 번호와 앱이 듣는 번호가 같은지도 확인해야 합니다.'],
  rollout: ['새 배포가 막혀도 HTTP 200을 받을 수 있을까요?', '가능하다', '불가능하다', 0,
    '응답한 Pod가 어느 ReplicaSet 소속인지 확인해 보세요.'],
  resources: ['Pending만 보고 CPU 부족을 확정할 수 있을까요?', '확정할 수 있다', '추가 근거가 필요하다', 1,
    '노드 배정 여부와 최근 경고를 보면 배치 대기와 이미지 준비를 구별할 수 있습니다.'],
  operations: ['점검할 노드에 cordon만 하면 기존 앱은 어떻게 될까요?', '계속 실행된다', '자동으로 퇴거한다', 0,
    '기존 Pod의 위치와 새 배치 허용 여부는 서로 다른 관찰값입니다.'],
  project: ['기록 담당이 200을 받으면 복구가 끝난 걸까요?', '끝났다', '더 확인해야 한다', 1,
    '다른 요청자의 결과와 파일 보존 조건까지 확인해야 합니다.'],
};
export function Prediction({ id }: { id: Unit }) {
  const [choice, choose] = useState(-1);
  const q = questions[id];
  if (!q) return null;
  return <section className="study-predict" aria-label="수업 전 예상">
    <div className="row"><b>먼저 예상 · {q[0]}</b>
      {[q[1], q[2]].map((x, i) => <button key={x} className="btn sm" aria-pressed={choice === i} onClick={() => choose(i)}>{x}</button>)}
    </div>
    {choice >= 0 && <p role="status">{choice === q[3] ? '맞습니다.' : '다시 생각해 보세요.'} {q[4]}</p>}
  </section>;
}

// A gesture copies text only. Never dispatch a command to a terminal on the student's behalf.
export function Example({ line }: { line: string }) {
  const [status, say] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(line);
      say('복사됨 · 아래 연습 터미널에 붙여넣으세요.');
    } catch { say('자동 복사 실패 · 명령을 선택해 직접 복사하세요.'); }
  };
  return <div className="study-code">
    <pre>{line}</pre>
    <button className="btn sm" onClick={copy}>연습 명령 복사</button>
    <small role="status">{status}</small>
  </div>;
}
