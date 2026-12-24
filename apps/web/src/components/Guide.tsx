// The first three minutes: five cards beside the real screens, not over them, so everything can be tried while reading.
import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { CubeMascot } from './Cube.tsx';

const KEY = 'kac.guide';
export const guideDone = () => { try { return localStorage.getItem(KEY) === 'done'; } catch { return true; } };
const finish = () => { try { localStorage.setItem(KEY, 'done'); } catch { /* blocked: it comes again next time */ } };

const STEPS: { title: string; body: string; at?: string; mood?: 'calm' | 'alert' | 'happy' }[] = [
  { title: '안녕! 나는 큐브예요', body: '쿠버네티스와 친해지는 데 3분만 빌려 주세요. 이 카드를 켜 둔 채로 화면을 마음껏 눌러도 돼요.', mood: 'happy' },
  { title: '큐브 하나가 Pod 하나', body: 'Pod는 프로그램이 들어 있는 가장 작은 상자예요. 상자가 놓인 큰 칸이 노드(컴퓨터), 위쪽 문이 Service예요. 문을 하나 눌러 보세요. 어느 Pod로 이어지는지 선이 나와요.', at: '#/map' },
  { title: '기호가 붙은 큐브를 찾아보세요', body: '느낌표(!)는 주의, 엑스(×)는 오류예요. 누르면 무엇이 문제인지, 다음에 무엇을 볼지 오른쪽에 나와요.', at: '#/map', mood: 'alert' },
  { title: '메뉴는 네 가지 일', body: '왼쪽 아이콘은 위에서부터 배우기, 둘러보기, 고치기, 관리하기예요. 마우스를 올리면 이름이 나와요. 고치는 연습을 하는 고장 수리소는 배우기 안에 있어요. 어디 있는지 모르겠으면 Ctrl+K(맥은 ⌘K)를 누르고 이름을 쓰세요.' },
  { title: '이제 직접 해 볼 차례', body: '첫 레슨에서는 Pod를 일부러 지워 봐요. 그러면 무슨 일이 생길까요? 여기는 연습용이라 진짜 클러스터는 바뀌지 않아요.', mood: 'happy' },
];

export function Guide({ onClose }: { onClose: () => void }) {
  const [i, setI] = useState(0), s = STEPS[i], last = i === STEPS.length - 1;
  useEffect(() => { if (s.at && location.hash.split('?')[0] !== s.at) location.hash = s.at; }, [i]);
  const end = () => { finish(); onClose(); };
  return (
    <aside className="guide" aria-label={`3분 길잡이 ${i + 1}/${STEPS.length}`}>
      <button className="x" onClick={end} aria-label="길잡이 닫기"><X size={16} /></button>
      <CubeMascot size={64} mood={s.mood ?? 'calm'} />
      <div className="g-b" aria-live="polite"><b>{s.title}</b><p>{s.body}</p>
        <div className="row"><span className="dots" aria-hidden>{STEPS.map((_, k) => <i key={k} className={k === i ? 'on' : ''} />)}</span><span className="grow" />
          {i > 0 ? <button className="btn sm" onClick={() => setI(i - 1)}>이전</button> : <button className="btn sm" onClick={end}>나중에</button>}
          {last ? <button className="btn sm primary" onClick={() => { end(); location.hash = '#/learn/self-healing'; }}>첫 레슨 시작</button> : <button className="btn sm primary" onClick={() => setI(i + 1)}>{i ? '다음' : '시작'}</button>}
        </div>
      </div>
    </aside>
  );
}
