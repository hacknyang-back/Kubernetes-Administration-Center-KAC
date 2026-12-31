# PROJECT STATUS

기준일 2026-12-31 · 발행한 버전 0.8.0 ([CHANGELOG](CHANGELOG.md))

## 교육 브랜치에서 이어받기

[교육 상태](STATUS.md) · [교육 로드맵](ROADMAP.md)

`edu/kac-cube-academy`에서 배움터의 **Cube 정규 수업**을 열 수 있다. 기존 7장을 유지하고 Pod 기초부터 종합 프로젝트까지 수업 일곱 개를 연결했다. 기존 Service 풀이를 본 학생은 새 조건의 두 장애로 독립 재평가를 받을 수 있다. [다음 PC에서 시작하기](docs/education/HANDOFF.md) · [강사와 학생용 시작 안내](docs/education/README.md) · [이번 검증](docs/education/VERIFICATION.md). 로컬 개발 단계다. 아래 버전의 발행 기록과 구분한다.

## 이어받기 (다른 컴퓨터에서 이어 할 때)

이 부분만 읽고 이어 갈 수 있게 적는다.

**끝난 것**: 0.3부터 0.7까지의 기능, 6차까지의 보안 점검, 연습용 클러스터·풀이·진단을 진짜 쿠버네티스(kind v1.38.0)와 견주고 고치기([견준 기록](docs/REAL_CLUSTER.md)), 규칙을 깨 보기([RULES](docs/RULES.md)), 마지막 검증([검증 기록](docs/VERIFICATION.md)의 14차).

**발행했는지 보는 법**: `gh release view v0.8.0`이 나오면 발행까지 끝난 것이다. 나오지 않으면 아래의 “발행 순서”에서 이어 간다.

**새 컴퓨터에서 준비할 것**
1. Git, Node.js 22.18 이상(26.15에서 확인), npm. 발행하려면 `gh auth login`.
2. `git clone https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC.git`. 발행 전이면 `git switch release/v0.8.0`.
3. `npm ci && npm run build`
4. 브라우저 시험용 Chromium: `npx playwright install chromium`. 이미 있으면 `KAC_CHROMIUM=실행 파일 경로`로 알려 준다.
5. 접속 토큰(`data/token`)과 감사 기록은 저장소에 없다. 토큰은 KAC를 켤 때마다 새로 만들어진다. 배움터 진행 기록은 브라우저에 있어 옮겨 가지 않는다.

**시험 명령** (시간이 걸리므로 한 번에 하나씩)
- `npm run typecheck`, `npm test`, `npm run contrast`, `npm run check-refs`, `npm audit`
- 동선: `E2E_DESIGN=ember node tests/e2e/flows.ts shell`처럼 구간마다. 구간 이름은 `flows.ts`의 `part('…')`에 있다. 디자인은 ember, classic, arena, dense. 디자인마다 모두 78개.
- 화면: `KAC_PORT=8023 npm run sample`을 켜 두고 `E2E_DESIGN=ember E2E_OUT=임시폴더 node tests/e2e/screens.ts --base http://127.0.0.1:8023`. 디자인마다 88개.
- 로그인: `node tests/e2e/login.ts`. 6개.
- 진짜와 견주기: `node tests/real/compare.ts`(적어 둔 답과), `node tests/oracle/grader.ts`(채점기), `node tests/real/faults.ts --ground practice`(진단). 짧은 판은 `npm test`에 들어 있다.
- 진짜 클러스터에게 새로 묻기: `release/`로 시작하는 가지에 `tests/real`을 고쳐 올리면 GitHub Actions가 돈다(1~2시간). 끝나면 결과를 받아 `tests/real/answers.json`에 넣는다.
- 깨 보기 긴 판(발행 전, 30분): `node tests/stories/run.ts --minutes 30`

**발행 순서** (모든 시험이 통과했을 때만. 아래의 버전은 다음 것으로 바꾼다)
1. `git fetch origin`. main이 움직였으면 일하던 가지에 병합하고(rebase와 강제 push는 하지 않는다) 시험을 다시 돌린다.
2. `memory/LOG.md` 맨 위에 그 버전의 세 줄을 쓰고 모두 커밋한 뒤 `git gate test npm test`, `git gate review …`를 돌리고 LOG를 커밋한다. 그 뒤에는 문서(`*.md`)만 고칠 수 있다.
3. 새 폴더에 가지를 clone해 `npm ci`, 빌드, 로그인이 되는지 본다.
4. PR을 merge commit으로 main에 병합하고, main의 그 커밋에 태그를 붙여 `git push origin v0.8.0`. 발행 문이 막으면 까닭대로 고친다. `--no-verify`를 쓰지 않는다.
5. 태그에서 `kac-v0.8.0-source.tar.gz`, `kac-v0.8.0-files.sha256`, `SHA256SUMS`를 만들어 릴리스한다. 진짜 클러스터에서 무엇을 확인했고 무엇을 하지 않았는지 넣는다.
6. 올린 파일을 새 폴더에 받아 체크섬을 맞추고 켜지는지 본다.

**발행한 뒤 다음 할 일**: 아래 로드맵의 “다음: 1.0”.

이어서 하는 법: `npm ci && npm run build`, `KAC_PORT=8023 npm run sample`. 동선 시험은 부분마다 따로 돌린다(`node tests/e2e/flows.ts shell` 등, 설치된 Chromium은 `KAC_CHROMIUM=경로`). 0.4의 "전" 값은 커밋 `086258e`에서 잰다.

## 지금 상태

| 구분 | 상태 |
|---|---|
| 배움터(레슨 32개)·고장 수리소(사건 20개)·CKA 연습장(문제 22개)·샘플 모드 | 사용할 수 있음. 연습용 클러스터는 kind v1.38.0과 330개 질문으로 견줌 |
| 관리 화면 | 샘플 데이터와 가짜 API 서버에서 동작 확인 |
| 관리 화면을 실제 클러스터에 연결 | 실험적. **실클러스터 검증 0개** |
| 자동 시험 | 0.8.0에서 단위·API 748개, 디자인 넷에서 저마다 동선 78개와 화면 88개, 로그인 6개 통과. 무작위 이야기 21,405개에서 규칙을 깬 것 0개. 브라우저는 화면 없는 Chromium |
| 독립 검토 | 0.7.0 발행 전에 셋, 0.7.1에서 다시 셋과 고친 것만 본 하나. 마지막에 고친 것까지 2026-12-26에 다시 보고 하나를 더 고침. 0.8.0에서 처음 보는 에이전트가 한 번(10개), 고친 곳만 한 번 더(5개) |

## 아직 확인하지 않은 것 (NOT TESTED)

- 실제 API Server: 인증서·로그인 도구, 권한 응답, 서버 측 적용의 필드 충돌, 요청 제한, 긴 연결의 끊김과 410
- KAC의 관리 화면으로 하는 롤아웃, drain, exec, port-forward를 진짜 클러스터에서
- kind가 아닌 진짜: 다른 CNI(Calico, Cilium), 클라우드의 LoadBalancer와 저장소, 회사의 운영 클러스터
- 단추 레슨 12개와 CKA의 `upgrade`를 진짜에서 ([까닭](docs/REAL_CLUSTER.md))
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

- [x] 0.7.1 (2026-12-26): 5차 보안 점검, 같은 고양이, 라이선스
  - 꺼진 사이 주소를 빼앗겨도 로그인이 새지 않게 하고, 전체를 점검해 14개 수정. 바뀐 로그인을 Chromium과 IPv6에서 확인 ([보안 점검 기록](docs/SECURITY_LESSONS.md), [개발 기록](docs/DEVELOPMENT_LOG.md))
  - 로봇과 육각형 대신 홈페이지의 큐브 ([그림의 출처](docs/brand/PROVENANCE.md)), Apache-2.0, 발행 문([LOG](memory/LOG.md))

- [x] 0.8.0 (2026-12-27): 큐브가 가르치는 쿠버네티스를 진짜와 같게
  - kind v1.38.0에 같은 질문 330개를 넣어 견주고, 상태가 다른 질문을 72개에서 5개(일부러 단순하게 둔 것)로 줄임. 레슨과 사건의 풀이를 진짜에서 돌림 ([견준 기록](docs/REAL_CLUSTER.md))
  - 채점기와 진단을 답안지로 채점하고 고침. 규칙을 적고 장애를 겹쳐 깨 봄 ([RULES](docs/RULES.md), 6차 [보안 점검](docs/SECURITY_LESSONS.md))
  - 새 기능은 없음. 화면의 속도는 그대로 ([성능 기록](docs/PERFORMANCE.md))

### 다음: 1.0 — 관리 화면을 진짜 클러스터에서 (2027년 2~3월)
1. [ ] [직접 확인할 항목](docs/TO_VERIFY.md)을 VM과 시험용 클러스터에서 한 번에 확인한다.
2. [ ] [실클러스터 검증 절차](docs/VERIFICATION.md#실클러스터-검증-절차-클러스터-준비-후)를 실행하고 결과를 기록한다.

3. [x] 레슨과 사건의 명령을 진짜 클러스터에서 쳐 보고, 연습장과 다른 점을 찾아 고친다. (0.8.0, kind)
4. [ ] Firefox와 Safari, 화면 읽기 프로그램, 진짜 휴대폰에서 확인한다.
5. [ ] 0.8.0에서 다음으로 넘긴 약한 점을 고친다. (점검 줄의 “남음”)
6. [ ] 1.0.0을 발행한다. 1부터 5까지 끝나기 전에는 1.0이라고 하지 않는다.

### 늘 하는 것
- [ ] 보안 점검을 되풀이한다. 새 기능을 넣을 때마다 [기록](docs/SECURITY_LESSONS.md)의 “KAC가 지키는 약속” 네 가지를 다시 묻고, 고친 것은 같은 형식으로 더한다.

## 하지 않기로 한 것

대화형 터미널([ADR 0006](docs/adr/0006-exec-portforward-netcheck.md)), 여러 사용자 로그인([ADR 0002](docs/adr/0002-runtime-and-security.md)), 진짜 클러스터에 적용하는 CKA 문제([확장 설계](docs/EXTENSION_CKA_LAB.md), 지금은 브라우저 안의 연습용 클러스터에서만 한다)는 지금 범위에 없다.
