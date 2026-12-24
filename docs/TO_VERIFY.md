# 직접 확인할 항목 — v0.2.0부터 v0.7.0까지

작성 2026-12-23, 고침 2026-12-24. 확인 예정: 2027년 2~3월, 한 번에. 0번과 자동 검사는 v0.7.0을 내기 전에 다시 확인했습니다.

시험은 실제 클러스터 없이 가짜 API 서버로 했습니다. 결과가 `NOT RUN`인 것은 **실행하지 않았습니다**. 결과를 적기 전에는 통과로 보지 않습니다. 실행한 것의 결과는 [VERIFICATION.md](VERIFICATION.md)의 8차부터 11차에 있습니다.

## 준비

- 운영에 쓰지 않는 시험용 클러스터와 관리자 kubeconfig, Node.js 22.18 이상
- `npm ci && npm run build`

## 0. 바뀐 로그인 (브라우저만 있으면 됨, 클러스터 필요 없음)

2026-12-24에 Ubuntu 24.04 VM에서 `node tests/e2e/login.ts`(화면 없는 Chromium, 샘플 모드)로 확인했습니다. 다시 확인하려면 `npm run build` 뒤에 그 명령을 실행하거나, `npm run sample`로 켜고 직접 해 봅니다.

| # | 할 일 | 나와야 하는 것 | 결과 |
|---|---|---|---|
| 0-1 | 터미널의 접속 주소 열기 | 클러스터 지도가 나오고 주소창에 `token`도 `#k=`도 남지 않음 | PASS |
| 0-2 | 새로고침, 새 탭에서 `http://127.0.0.1:8003` 열기 | 다시 로그인하지 않고 나옴 | PASS |
| 0-3 | Pod 목록과 Pod의 로그(실시간 포함) 보기 | “실시간” 표시가 켜지고 로그가 이어짐 | PASS |
| 0-4 | 개발자 도구에서 `127.0.0.1`의 저장소에 있는 `kac.key`를 지우고 새로고침 | “접속 토큰이 필요합니다”가 나옴. 접속 주소를 다시 열면 로그인됨 | PASS |
| 0-5 | `KAC_HOST=::1 npm run sample` 뒤 나온 주소와, 그 주소의 `[::1]`을 `localhost`로 바꾼 주소 열기 | 둘 다 로그인됨 | PASS |
| 0-6 | 관리 모드에서 Pod를 포워딩한 뒤 읽기 전용으로 바꾸기 | 닫았다는 알림이 나오고 목록이 비며 링크가 열리지 않음 | PASS |
| 0-7 | KAC를 껐다 켠 뒤 열려 있던 화면 새로고침 | “접속 토큰이 필요합니다”가 나오고, 터미널의 접속 주소를 열면 다시 들어감. 배움터의 진행은 남아 있음 | PASS (0.7.0, Chromium에서 한 번 직접 확인. 자동 시험에는 없음) |

## 자동 검사

| # | 할 일 | 나와야 하는 것 | 결과 |
|---|---|---|---|
| 1 | `npm test && npm run typecheck` | 실패 0, 오류 0. v0.7.0은 IPv6가 있는 컴퓨터에서 580개 통과, 1개는 건너뜀. IPv6가 없으면 통과하는 수가 몇 개 적음 | PASS (VM) |
| 2 | `npx playwright install chromium` 뒤 `node tests/e2e/flows.ts` | 75개 동선 모두 통과. 디자인은 `E2E_DESIGN=classic`처럼 고름 | PASS (디자인 넷) |
| 3 | 한 터미널에서 `npm run sample`, 다른 터미널에서 `npm run e2e` | 콘솔 오류 없이 끝남 | PASS (디자인 넷, 저마다 88개) |
| 4 | `npm run check-refs` | 모든 링크가 응답 | PASS (92개) |

## 읽기 전용 계정

`kubectl apply -f deploy/rbac/kac-readonly.yaml` 뒤에 확인합니다. `SA=system:serviceaccount:kac-system:kac-viewer`

| # | 할 일 | 나와야 하는 것 | 결과 |
|---|---|---|---|
| 5 | `kubectl auth can-i get secrets -A --as=$SA` | `no` | NOT RUN |
| 6 | `kubectl auth can-i get nodes --subresource=proxy --as=$SA` | `no` | NOT RUN |
| 7 | `kubectl auth can-i list pods -A --as=$SA` | `yes` | NOT RUN |
| 8 | 그 계정으로 KAC에 연결해 화면 둘러보기 | Secret 목록과 노드 로그만 “권한 없음”, 나머지는 보임 | NOT RUN |
| 9 | 예전 토큰이 있다면 ServiceAccount를 지우고 다시 만든 뒤 예전 토큰으로 `kubectl get pods` | 인증 거절 | NOT RUN |

## 포워딩, 이름, 명령 복사

| # | 할 일 | 나와야 하는 것 | 결과 |
|---|---|---|---|
| 10 | 관리 모드에서 포워딩을 열고 `ss -ltn` 보기 | 포트가 `127.0.0.2`에만 있고 화면의 링크가 열림. kube-system의 Pod는 이름을 먼저 물음 | NOT RUN |
| 11 | 평소 이름의 Deployment로 지표 보기, 되돌리기, 삭제 | 예전과 똑같이 동작 | NOT RUN |
| 12 | `kubectl create clusterrole 'kac-test;echo hi' --verb=get --resource=pods` 뒤 KAC에서 그 객체의 kubectl 명령 보기 | 이름이 작은따옴표로 감싸짐. 확인 뒤 `kubectl delete clusterrole 'kac-test;echo hi'` | NOT RUN |

## 2차 보안 점검에서 고친 것 (2026-12-24)

| # | 할 일 | 나와야 하는 것 | 결과 |
|---|---|---|---|
| 20 | 주소창에서 `#/o/core/v1/namespaces/_/default%2Fsecrets%2F<있는 Secret>` 열기 | 오류가 나오고 Secret의 내용이 보이지 않음 | NOT RUN |
| 21 | 배포 도구(kapp, Helm 등)로 만든 Secret의 상세 열기 | 주석의 이름은 보이고, 값은 이름·설정뿐인 몇 개만 보임 | NOT RUN |
| 22 | YAML에서 Deployment의 `replicas`를 0으로 바꿔 적용 | 이름을 묻고, 입력해야 적용됨 | NOT RUN |
| 23 | 경고를 붙이는 정책(웹훅)이 있는 클러스터에서 적용 | 화면에는 경고 전체, 감사 기록에는 개수만 | NOT RUN |
| 24 | 화면의 `kubectl port-forward` 명령을 복사해 실행 | `127.0.0.2`에 열림 | NOT RUN |
| 25 | `KAC_HOST=<이 컴퓨터의 LAN 주소>`로 켜기 | 터미널에 그 주소와 경고가 나오고, 그 주소로 로그인됨 | NOT RUN |

## 감사 기록

| # | 할 일 | 나와야 하는 것 | 결과 |
|---|---|---|---|
| 13 | Pod에서 `cat /etc/resolv.conf` 실행 뒤 감사 기록 보기 | 명령이 그대로 보이고 `exit code 0` | NOT RUN |
| 14 | Pod에서 `sh -c "echo test-value"` 실행 뒤 `grep test-value data/audit.jsonl` | 아무것도 나오지 않고, 화면에는 `sh -c •••` | NOT RUN |
| 15 | 환경 변수 값을 숫자로 적은 Deployment를 적용 | 적용 화면에는 이유가 나오고, 감사 기록에는 이유와 필드만 남음 | NOT RUN |
| 16 | 거절하는 정책(웹훅)이 있는 클러스터에서 거절되는 객체 적용 | 감사 기록에 웹훅 이름만 남음 | NOT RUN |
| 17 | 이력이 2개 이상인 Deployment 되돌리기 | 감사 기록의 `rev` 번호가 실제로 돌아간 리비전과 같음 | NOT RUN |
| 18 | 예전 `data/audit.jsonl`을 둔 채 감사 기록 화면 열기 | 오류 없이 나옴 | NOT RUN |

## 업데이트

| # | 할 일 | 나와야 하는 것 | 결과 |
|---|---|---|---|
| 19 | KAC를 끄고 `data/token`을 지운 뒤 다시 켜기 | 예전 주소와 열려 있던 화면은 거절, 새 주소는 로그인됨 | NOT RUN |

## 0.7.0에서 새로 생긴 것

| # | 할 일 | 나와야 하는 것 | 결과 |
|---|---|---|---|
| 20 | 진짜 클러스터에 연결하고 첫 화면의 지도 보기. 다른 터미널에서 `kubectl scale`로 Pod를 늘리고 줄이기 | 노드와 Pod가 실제 배치와 같고, 바뀐 Pod가 그 자리에서 움직임 | NOT RUN |
| 21 | Pod가 수백 개인 클러스터에서 목록, 지도, 진단 열기 | [성능 기록](PERFORMANCE.md)의 가짜 서버 값과 비슷하게 열림 | NOT RUN |
| 22 | 터미널 레슨 20개의 명령을 진짜 클러스터(v1.38)에서 쳐 보기 | 연습장과 같은 결과. 다르면 레슨이나 차이 표를 고침 | NOT RUN |
| 23 | 고장 수리소의 사건 몇 개를 진짜 클러스터에서 똑같이 망가뜨려 보기 | 이벤트와 로그의 말이 연습장과 같음 | NOT RUN |
| 24 | CKA 문제 22개의 풀이를 진짜 클러스터에서 해 보기. 업그레이드와 조인은 버려도 되는 VM에서 | 같은 상태가 됨 | NOT RUN |
| 25 | Firefox와 Safari에서 지도, 레슨 하나, 사건 하나 | Chromium과 같음 | NOT RUN |
| 26 | 화면 읽기 프로그램으로 지도와 터미널 쓰기 | 고른 것과 터미널의 답을 읽어 줌 | NOT RUN |
| 27 | 교실의 빔 프로젝터에서 발표 모드 | 뒷자리에서도 글씨가 보임 | NOT RUN |

실제 클러스터에서 처음 확인하는 기능 전체는 [실클러스터 검증 절차](VERIFICATION.md#실클러스터-검증-절차-클러스터-준비-후)를 따릅니다.
