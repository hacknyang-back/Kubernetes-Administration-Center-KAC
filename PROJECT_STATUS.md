# PROJECT STATUS

기준일 2026-12-24 · 발행한 버전 0.2.1 ([CHANGELOG](CHANGELOG.md))

## 진행 중: 0.3 → 0.7 (브랜치 `feat/renewal`)

| 단계 | 상태 |
|---|---|
| 0.3 새 얼굴 | 끝남 (2026-12-24). 공통 틀 HSF 1.3.0, 디자인 넷과 밝기 둘, 살아 있는 지도, 네 묶음 메뉴, Ctrl+K, 3분 길잡이 ([ADR 0007](docs/adr/0007-shell-and-living-map.md)) |
| 0.4 튼튼하고 가볍게 | 끝남 (2026-12-24). Pod 5,000개, 첫 묶음 120kB, 오래 켜 두기 측정, “남은 것”, 보안 3차 ([ADR 0008](docs/adr/0008-large-clusters-and-small-start.md), [성능 기록](docs/PERFORMANCE.md)) |
| 0.5 배움터 두 배 | 끝남 (2026-12-24). 연습용 클러스터 엔진(`packages/core/kube/`), 레슨 32개, 발표 모드, CSV 내보내기 ([ADR 0009](docs/adr/0009-practice-cluster.md)) |
| 0.6 고장 수리소 | 끝남 (2026-12-24). 사건 20개(`packages/core/repair.ts`), 판 바꾸기, 등급, 되돌아보기 ([ADR 0010](docs/adr/0010-repair-shop.md)) |
| 0.7 CKA 연습장 | 만들기 끝남 (2026-12-24). 문제 22개(`packages/core/cka.ts`), 상태로 채점, 모의시험 ([ADR 0011](docs/adr/0011-cka-room.md)). **다음은 마지막 검증**(전체 시험, 네 디자인, 성능, 독립 검토)과 0.7.0 발행 |
| 마지막 검증과 발행 | 아직 |

이어서 하는 법: `npm ci && npm run build`, `KAC_PORT=8023 npm run sample`. 동선 시험은 부분마다 따로 돌린다(`node tests/e2e/flows.ts shell` 등, 설치된 Chromium은 `KAC_CHROMIUM=경로`). 0.4의 "전" 값은 커밋 `086258e`에서 잰다.

## 지금 상태

| 구분 | 상태 |
|---|---|
| 배움터·실험실·샘플 모드 | 사용할 수 있음 |
| 관리 화면 | 샘플 데이터와 가짜 API 서버에서 동작 확인 |
| 실제 클러스터 연결 | 실험적. **실클러스터 검증 0개** |
| 자동 시험 | 0.2.1에서 단위·API 415개, 동선 53개, 화면 72개, 로그인 6개 통과. 브라우저는 화면 없는 Chromium |
| 독립 검토 | P1·P2 모두 고침. 재검토 뒤에 고친 5개는 자동 시험만 통과했고 다시 검토받지 않음 |

## 아직 확인하지 않은 것 (NOT TESTED)

- 실제 API Server: 인증서·로그인 도구, 권한 응답, 서버 측 적용의 필드 충돌, 요청 제한, 긴 연결의 끊김과 410
- 실제 롤아웃, PDB 판정, NetworkPolicy 집행(CNI), 볼륨 처리(CSI), exec·port-forward
- 비공개 레지스트리의 오류 문구, 사이드카가 있는 Pod의 표시
- 수백 개가 넘는 Pod가 있는 클러스터의 속도
- Firefox·Safari, 화면 읽기 프로그램, 실제 휴대폰, 실제 탭 전환

## 로드맵

### 끝난 것
- [x] 0.1.0 (2026-12-06): 관리 화면, 토폴로지, 배움터, 실험실, 샘플 모드
- [x] 0.2.0 (2026-12-23): 접속 보안, 데이터 정확성, 실시간 갱신, 1차 보안 점검(7개 수정)
- [x] 2차 보안 점검 (2026-12-24): v0.2.0 전체를 다시 점검해 12개 수정. 1차에서 남긴 것과 `KAC_HOST` 문제 포함 ([보안 점검 기록](docs/SECURITY_LESSONS.md))
- [x] 0.2.1 (2026-12-24): 2차 보안 점검의 수정을 발행. 바뀐 로그인, 동선, 화면을 Chromium에서 확인하고, 이어 돌리면 실패하던 동선 시험을 고침 ([검증 기록](docs/VERIFICATION.md)의 10차)

### 2027년 2~3월
1. [ ] [직접 확인할 항목](docs/TO_VERIFY.md)을 VM과 시험용 클러스터에서 한 번에 확인한다.
2. [ ] [실클러스터 검증 절차](docs/VERIFICATION.md#실클러스터-검증-절차-클러스터-준비-후)를 실행하고 결과를 기록한다.

### 그 뒤
3. [x] [KAC-RESULT](docs/KAC-RESULT.md)의 “남은 것”에 적은 작은 문제를 고친다. (0.4)
4. [ ] 보안 점검을 되풀이한다. 새 기능을 넣을 때마다 [기록](docs/SECURITY_LESSONS.md)의 “KAC가 지키는 약속” 네 가지를 다시 묻고, 고친 것은 같은 형식으로 더한다.

## 하지 않기로 한 것

대화형 터미널([ADR 0006](docs/adr/0006-exec-portforward-netcheck.md)), 여러 사용자 로그인([ADR 0002](docs/adr/0002-runtime-and-security.md)), CKA 문제([확장 설계](docs/EXTENSION_CKA_LAB.md))는 지금 범위에 없다.
