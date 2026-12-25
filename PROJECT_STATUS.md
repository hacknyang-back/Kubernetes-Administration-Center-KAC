# PROJECT STATUS

기준일 2026-12-25 · 발행한 버전 0.7.0 · 다음 버전의 보안 수정은 브랜치 `security/kac-review-20261225`에 있음 ([CHANGELOG](CHANGELOG.md))

## 이어받기 (다른 컴퓨터에서 이어 할 때)

이 부분만 읽고 이어 갈 수 있게 적는다.

**끝난 것**: 0.3부터 0.7까지의 기능, 독립 검토 셋과 수정, 마지막 검증([검증 기록](docs/VERIFICATION.md)의 11차), 기록, 화면 그림.

**발행했는지 보는 법**: `gh release view v0.7.0`이 나오면 발행까지 끝난 것이다. 나오지 않으면 아래의 “발행 순서”에서 이어 간다.

**새 컴퓨터에서 준비할 것**
1. Git, Node.js 22.18 이상(26.15에서 확인), npm. 발행하려면 `gh auth login`.
2. `git clone https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC.git`. 발행 전이면 `git switch feat/renewal`.
3. `npm ci && npm run build`
4. 브라우저 시험용 Chromium: `npx playwright install chromium`. 이미 있으면 `KAC_CHROMIUM=실행 파일 경로`로 알려 준다.
5. 접속 토큰(`data/token`)과 감사 기록은 저장소에 없다. 토큰은 KAC를 켤 때마다 새로 만들어진다. 배움터 진행 기록은 브라우저에 있어 옮겨 가지 않는다.

**시험 명령** (시간이 걸리므로 한 번에 하나씩)
- `npm run typecheck`, `npm test`, `npm run contrast`, `npm run check-refs`, `npm audit`
- 동선: `E2E_DESIGN=ember node tests/e2e/flows.ts shell`처럼 구간마다. 구간 이름은 `flows.ts`의 `part('…')`에 있다. 디자인은 ember, classic, arena, dense. 디자인마다 모두 75개.
- 화면: `KAC_PORT=8023 npm run sample`을 켜 두고 `E2E_DESIGN=ember E2E_OUT=임시폴더 node tests/e2e/screens.ts --base http://127.0.0.1:8023`. 디자인마다 88개.
- 로그인: `node tests/e2e/login.ts`. 6개.

**발행 순서** (모든 시험이 통과했을 때만)
1. `git fetch origin`. main이 움직였으면 `feat/renewal`에 병합하고(rebase와 강제 push는 하지 않는다) 시험을 다시 돌린다.
2. 새 폴더에 `feat/renewal`을 clone해 `npm ci`, 빌드, 로그인 시험이 되는지 본다.
3. PR을 만들어 merge commit으로 main에 병합하고, main의 그 커밋에 `v0.7.0` 태그를 붙인다.
4. 태그에서 `kac-v0.7.0-source.tar.gz`, `kac-v0.7.0-files.sha256`, `SHA256SUMS`를 만들어 v0.2.1과 같은 모양으로 릴리스한다. 실제 클러스터에서 확인하지 않았다는 말을 넣는다.
5. 공개된 태그를 새 폴더에 받아 켜지는지 확인하고, 올린 파일의 체크섬을 맞춰 본다.

**발행한 뒤 다음 할 일**: 아래 로드맵의 “다음: 1.0”.

이어서 하는 법: `npm ci && npm run build`, `KAC_PORT=8023 npm run sample`. 동선 시험은 부분마다 따로 돌린다(`node tests/e2e/flows.ts shell` 등, 설치된 Chromium은 `KAC_CHROMIUM=경로`). 0.4의 "전" 값은 커밋 `086258e`에서 잰다.

## 지금 상태

| 구분 | 상태 |
|---|---|
| 배움터(레슨 32개)·고장 수리소(사건 20개)·CKA 연습장(문제 22개)·샘플 모드 | 사용할 수 있음 |
| 관리 화면 | 샘플 데이터와 가짜 API 서버에서 동작 확인 |
| 실제 클러스터 연결 | 실험적. **실클러스터 검증 0개** |
| 자동 시험 | 0.7.0에서 단위·API 580개, 디자인 넷에서 저마다 동선 75개와 화면 88개, 로그인 6개 통과. 브라우저는 화면 없는 Chromium |
| 독립 검토 | 0.7.0 발행 전에 셋(보안, 쿠버네티스 정확성, 학생 눈높이). 고친 것은 자동 시험만 통과했고 검토자에게 다시 보이지 않음 |

## 아직 확인하지 않은 것 (NOT TESTED)

- 실제 API Server: 인증서·로그인 도구, 권한 응답, 서버 측 적용의 필드 충돌, 요청 제한, 긴 연결의 끊김과 410
- 실제 롤아웃, PDB 판정, NetworkPolicy 집행(CNI), 볼륨 처리(CSI), exec·port-forward
- 비공개 레지스트리의 오류 문구, 사이드카가 있는 Pod의 표시
- 수백 개가 넘는 Pod가 있는 진짜 클러스터의 속도. 가짜 서버에서는 5,000개로 쟀다([성능 기록](docs/PERFORMANCE.md))
- Firefox·Safari, 화면 읽기 프로그램, 실제 휴대폰, 실제 탭 전환

## 로드맵

### 끝난 것
- [x] 0.1.0 (2026-12-06): 관리 화면, 토폴로지, 배움터, 실험실, 샘플 모드
- [x] 0.2.0 (2026-12-23): 접속 보안, 데이터 정확성, 실시간 갱신, 1차 보안 점검(7개 수정)
- [x] 2차 보안 점검 (2026-12-24): v0.2.0 전체를 다시 점검해 12개 수정. 1차에서 남긴 것과 `KAC_HOST` 문제 포함 ([보안 점검 기록](docs/SECURITY_LESSONS.md))
- [x] 0.2.1 (2026-12-24): 2차 보안 점검의 수정을 발행. 바뀐 로그인, 동선, 화면을 Chromium에서 확인하고, 이어 돌리면 실패하던 동선 시험을 고침 ([검증 기록](docs/VERIFICATION.md)의 10차)

- [x] 0.7.0 (2026-12-24): 0.3부터 0.7까지를 한 번에 발행
  - 0.3 새 얼굴: HSF 1.3.0, 디자인 넷과 밝기 둘, 살아 있는 지도, 네 묶음 메뉴, Ctrl+K, 3분 길잡이 ([ADR 0007](docs/adr/0007-shell-and-living-map.md))
  - 0.4 튼튼하고 가볍게: Pod 5,000개, 첫 묶음 줄이기, 오래 켜 두기, [KAC-RESULT](docs/KAC-RESULT.md)의 “남은 것”, 보안 3차 ([ADR 0008](docs/adr/0008-large-clusters-and-small-start.md))
  - 0.5 배움터 두 배: 터미널이 있는 연습용 클러스터, 레슨 32개, 발표 모드 ([ADR 0009](docs/adr/0009-practice-cluster.md))
  - 0.6 고장 수리소: 사건 20개, 판 바꾸기, 등급, 되돌아보기 ([ADR 0010](docs/adr/0010-repair-shop.md))
  - 0.7 CKA 연습장: 문제 22개, 상태로 채점, 모의시험 ([ADR 0011](docs/adr/0011-cka-room.md))
  - 독립 검토 셋(보안 4차, 쿠버네티스 정확성, 학생 눈높이)과 수정. 무엇이 잘못됐고 어떻게 고쳤는지는 [개발 기록](docs/DEVELOPMENT_LOG.md)

- [x] 5차 보안 점검 (2026-12-25, 아직 발행하지 않음): 꺼진 사이 주소를 빼앗겨도 로그인이 새지 않게 하고, 전체를 점검해 13개 수정 ([보안 점검 기록](docs/SECURITY_LESSONS.md), [개발 기록](docs/DEVELOPMENT_LOG.md))

### 바로 다음: 보안 수정을 내기
1. [ ] PR을 검토한다. 새 시험은 v0.7.0에서 실패하고 이 브랜치에서 통과해야 한다.
2. [ ] 브라우저가 있는 VM에서 [직접 확인할 항목](docs/TO_VERIFY.md)의 “5차 보안 점검” 표를 확인하고, 동선·화면·로그인 시험을 돌린다.
3. [ ] 병합하고 버전을 정해 발행한다. 접속 주소가 켤 때마다 바뀐다는 말을 릴리스 노트의 맨 앞에 적는다.

### 다음: 1.0 — 진짜 클러스터에서 (2027년 2~3월)
1. [ ] [직접 확인할 항목](docs/TO_VERIFY.md)을 VM과 시험용 클러스터에서 한 번에 확인한다.
2. [ ] [실클러스터 검증 절차](docs/VERIFICATION.md#실클러스터-검증-절차-클러스터-준비-후)를 실행하고 결과를 기록한다.

3. [ ] 레슨과 사건의 명령을 진짜 클러스터에서 쳐 보고, 연습장과 다른 점을 찾아 고친다.
4. [ ] Firefox와 Safari, 화면 읽기 프로그램, 진짜 휴대폰에서 확인한다.
5. [ ] 1.0.0을 발행한다. 1부터 4까지 끝나기 전에는 1.0이라고 하지 않는다.

### 늘 하는 것
- [ ] 보안 점검을 되풀이한다. 새 기능을 넣을 때마다 [기록](docs/SECURITY_LESSONS.md)의 “KAC가 지키는 약속” 네 가지를 다시 묻고, 고친 것은 같은 형식으로 더한다.

## 하지 않기로 한 것

대화형 터미널([ADR 0006](docs/adr/0006-exec-portforward-netcheck.md)), 여러 사용자 로그인([ADR 0002](docs/adr/0002-runtime-and-security.md)), 진짜 클러스터에 적용하는 CKA 문제([확장 설계](docs/EXTENSION_CKA_LAB.md), 지금은 브라우저 안의 연습용 클러스터에서만 한다)는 지금 범위에 없다.
