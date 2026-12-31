# Service 수업 검증 기록

2026-12-31 KST · SCHOOL · Ubuntu 22.04.5 LTS VMware · Node 22.23.5 · npm 10.9.9 · Chromium 161.0.8219.4 (headless). 기준은 로컬 `6cb8c17`, 패키지 0.8.0이다. 전용 복제본의 main과 origin/main 표식은 같았다. 원격 최신 상태는 조회하지 않았다.

**PASS**는 해당 조건에서 직접 확인한 결과다. **FAIL**은 기대와 다른 결과, **NOT RUN**은 미실시, **BLOCKED**는 실행 제약, **N/A**는 대상 밖이다. 부분 재실행이나 이전 버전의 수를 전체 실행에 더하지 않는다.

## 기준선과 수정

- 변경 전 `node_modules/.bin/vitest run tests/unit/{lessons,repair,cka}.test.ts` 82개 PASS. 기존 빌드 PASS.
- 기존 브라우저에서 마지막 레슨 실습 직후 완료 표시가 기록되고 사후 문항을 모두 푼 뒤 퀴즈 이벤트가 생겼다. 수리 직후에는 등급이 없고 5초 회복 뒤 등급과 완료가 생겼다. CKA는 정답 명령 입력만으로 최고 점수가 생기지 않고 채점할 때 기록됐다. [재현 코드](../../tests/e2e/academy.ts)의 legacy 구간으로 변경 전후 확인했다.
- **FAIL → PASS** 기존 selector 판의 seed 4에서 3회 조회와 수정 후 시계가 66초였다. 편집기 닫기 동작 4회만으로 같은 시각에 calm이 1에서 5가 됐다. `look`이 경과 0초를 1초로 세던 부분을 고쳤다. 동일 시각에 재호출하거나 편집기를 닫아도 이제 1초로 유지된다.
- **FAIL → PASS** 첫 브라우저 시험은 레슨이 다음 단계로 넘어가는 중 이미 사라진 ‘보여 주기’를 다시 눌렀다. 단계별 완료 표식을 기다리도록 시험을 고쳤다.
- **BLOCKED → PASS** 샌드박스의 캐시 쓰기와 루프백 소켓 제한을 확인했다. 승인된 로컬 실행으로 `npm ci --prefer-offline --no-audit --no-fund`와 브라우저 시험을 진행했다. Playwright 기본 경로의 리비전은 설치돼 있지 않아 `KAC_CHROMIUM`으로 기존 실행 파일을 지정했다.

## K01~K10

| ID | 기대와 확인 방법 | 결과 |
|---|---|---|
| K01 | 원본을 바꾸지 않고 5초 뒤 같은 대상의 선택 수, 네트워크 계산의 준비 수, 엔진의 응답 비교 | PASS · 준비 2, HTTP 200 |
| K02 | Running이고 Ready인 Pod 두 개가 있어도 selector 오타면 선택 0. 조건 일부만 일치하거나 다른 공간의 같은 라벨이면 제외 | PASS · 빈 Slice 한 개와 조회 실패 구분 |
| K03 | 선별된 2개가 준비 실패 시 준비 주소 0. 여러 Slice, 중복 주소, ready 생략, 필드 누락과 예외 경로 검사 | PASS · 종료 중, 선택 조건 없음, 준비 전 주소 공개는 판정 보류 |
| K04 | 준비 주소만으로 성공 처리하지 않기 | PASS · 주소 2개, 수신 포트 불일치, 연결 거절 |
| K05 | broken-svc의 원래 mark 결과에서 요청 성공과 Deployment 보존을 개별 검사 | PASS · 미수정, 선택 조건만, 포트만은 각각 0점. 둘 다 고치면 100점. 이후 Deployment를 3개로 늘리면 요청 성공에도 보존 실패로 0점 |
| K06 | 씨앗 1~4의 네 공간에서 안내한 명령을 실제 연습 엔진에 입력. patch 방식, 명령 순서와 축약형 비교 | PASS · 동일 복구 및 채점 |
| K07 | 같은 틱, 회복 직후 재실패, 판·객체 교체, 뒤로·앞으로, 새로고침, 손상된 JSON, 저장 용량 부족, 초기화 | PASS · 낡은 비교와 판정 폐기, 저장 오류 표시 후 계속 입력 가능 |
| K08 | 새 프로필에서 시험 미생성, 기존 레슨·점수·진행 중 수리소·직접 시작한 시험 저장값과 종료 시각 비교 | PASS · 기존 키와 값 유지, 시험 답안 재열람 |
| K09 | 74개 경로와 문서, 누락·중복·잘못된 URL 주입, 다섯 경로 실제 열기 | PASS · 잘못된 링크 차단, 원본에 주입하지 않음 |
| K10 | 입장, 예상 오답, 원본 필드, 오진·잘못된 수정, 대기, 재검사, 부분 수정, 결과, 인쇄와 재입장 | PASS · 독립 성공, 기존 풀이 열람, 수업 중 풀이 열람 후 초기화를 따로 시험 |

## 재현 명령과 직접 실행한 결과

저장소 최상위에서 [설치와 실행 안내](README.md)를 따른다. 빠른 확인은 `node_modules/.bin/vitest run tests/unit/academy.test.ts`다. 문서 경로표도 시험의 일부다.

| 명령 | 결과 |
|---|---|
| `node_modules/.bin/vitest run tests/unit/{lessons,repair,cka,academy}.test.ts` | PASS · 4파일 100개. 신규 18개 포함 |
| `npm run typecheck` | PASS · 오류 0 |
| `npm test` | PASS · 44파일 766개 통과, IPv6가 없는 컴퓨터 전용 1개 N/A. 아래처럼 임시 네트워크 안에서 실행 |
| `npm run build` | PASS · 초기 JS gzip 122.70 → 122.83 kB. 수업 JS gzip 10.52 kB와 CSS 1.57 kB는 별도 파일 |
| `npm run contrast` | PASS · 기존 토큰 8개 조합 240쌍. 수업 모든 요소를 자동 측정하는 도구는 아님 |
| `node tests/real/compare.ts` | PASS · 과거 kind v1.38.0 답안 330/330과 연습 엔진 재대조. 성공 여부 차이 0, 상태 차이 5, 출력 문구 차이 44, 미실행 0 |
| `node tests/e2e/academy.ts` | PASS · 전용 샘플에서 기존·신규 경로, 짧은 모의시험과 수업의 공존, 녹화 없이 인쇄와 키보드 확인 |

초기에는 모든 주소에 바인딩하는 두 시험을 제외해 764개를 확인했다. 그 뒤 VM 설정 변경 없이 격리된 네트워크에 `lo`만 있음을 확인하고 필터 없이 아래 명령을 돌렸다. 이때도 데이터와 테스트용 설정은 임시 경로만 사용했다. 실제 사용자 설정은 사용하지 않았다.

```bash
bwrap --unshare-net --ro-bind / / --dev /dev --proc /proc --tmpfs /tmp \
  --bind "$PWD/node_modules" "$PWD/node_modules" --setenv HOME /tmp \
  --setenv KAC_HOST 127.0.0.1 --setenv KAC_DATA_DIR /tmp/academy-test \
  --setenv KAC_KUBECONFIG /tmp/no-real-config --setenv KUBECONFIG /tmp/no-real-config \
  -- npm test
```

### 브라우저 확인 범위

- Playwright가 관리하는 Chromium을 그대로 쓰거나 `KAC_CHROMIUM`에 기존 브라우저 실행 파일 경로를 지정한다. Linux의 `ss`가 필요하다. 시험이 빈 포트를 선택하고 `scripts/sample.ts`를 실행·종료한다. 임시 데이터 폴더와 브라우저 프로필은 시험 전용이다. `E2E_OUT`을 지정하면 그 경로에 화면과 PDF를 남기므로 개인용 임시 폴더만 사용한다.
- `ss`로 서버가 IPv4와 IPv6 루프백에만 열린 것을 확인했다. 가짜 API 서버의 IPv4 루프백 지정은 소스에서도 확인했다. 기본 지도·개요·노드와 배움터에서 수업 파일을 미리 받지 않았다. 수업 연습 중 관리 API로 변경 요청이 나가지 않았다.
- 1366×768 밝게·어둡게, 390×844의 주요 단계에서 가로 넘침을 검사하고 화면을 살펴봤다. 키보드 Enter 입장, Tab 포커스, 명령 입력과 복사, 발표용 가리기, 다섯 구간의 원본 필드를 확인했다. 100자씩 채운 다섯 칸을 Chromium A4 PDF 한 장으로 출력하고 텍스트를 확인했다.
- 저장 답안 비교의 상태 차이는 LoadBalancer 한 건과 Pod 종료·재시작 네 건이다. [기존 비교 배경](../REAL_CLUSTER.md)을 참고한다. 과거 kind를 이번에 다시 실행하지 않았다.

**NOT RUN** 실제 학생의 10~15분 완주와 면접 답변, 종이 프린터, 실기기, Firefox·Safari, 전체 디자인의 확대·모션 감소 조합, 실클러스터 및 운영 연결. **N/A** 배포·태그·발행 게이트와 공식 성적. 이 브랜치의 개인 기록은 인증 수단이 아니다.
