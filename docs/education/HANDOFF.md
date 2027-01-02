# KAC Cube Academy · 다음 PC에서 시작하기

**1분 확인** 로그인한 KAC에서 배움터 → Cube 정규 수업 → **Service 경로와 재평가**(`/#/learn/course/routing`)를 연다. ‘새 조건으로 독립 재평가’를 누른다. ‘Pod 라벨’과 ‘대상 포트’를 눌러 선택 수, 준비 주소, 수신 번호를 대조한다. 해설을 열면 복습이 되고, ‘이 판을 버리고 새 조건 받기’를 누르면 이름과 고장 조건이 바뀐다.

| 항목 | 확인 기준 |
|---|---|
| 지금 | **0.9.0 정식 버전에 들어 있다.** `main`과 태그 `v0.9.0`에서 시작한다 |
| 만들 때의 제품과 환경 | HackNyang KAC 0.8.0 · Ubuntu 22.04.5 VMware · 2026-12-31 KST |
| 만들 때의 브랜치와 기준 | `edu/kac-cube-academy`(0.9.0에서 main에 병합) · SCHOOL 인계와 감사 시작 시점의 원격 `627bfc26890ea5c2a012f093b1da70cfc50e42e9` |
| 승인된 SCHOOL A | `bcce0b1afb5d40c2fdafa7fef0cb6c18c70f03c0` · 기존 이동본 별도 보존 |
| SCHOOL 구현·시험 | `cb754b3` · B2 전후 근거와 YAML 편집 재평가, `14632a4` · 관리 API 변경 감시 |
| HOME 구현·시험 | `b3c8b6c` · 1차 회귀, `b1e476b` · 최고 단계 보호, 두 탭 전환, watcher 보존, B6 오답 처리 |
| 진행 | [최종 개발 감사](VERIFICATION.md#home-최종-개발-감사) 완료. 0.9.0에서 정답 거절, 초기화, 막힌 판의 안내를 더 고쳤다. 외부 원문 대조, 학생 수업과 실환경 확인은 남아 있다. |

## 처음 열기

[지금 상태와 다음 개발 순서](../../PROJECT_STATUS.md)를 확인한다. 수업은 정식 버전에 들어 있으므로 따로 받을 브랜치가 없다.

```bash
git clone https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC.git "$HOME/workspace/KAC"
```

이미 복제한 폴더가 있으면 `git fetch origin`으로 `main`과 맞는지 먼저 본다. 로컬이 원격보다 앞서 있으면 커밋을 보존한다. 경로가 다르면 원격 주소와 로그를 먼저 대조한다. 개인 자료는 저장소에 포함하지 않는다.

Node.js 22.18 이상과 npm이 필요하다. 복제본의 최상위에서 아래를 차례로 실행한다.

```bash
git status --short --branch
git remote -v
git log -3 --oneline
git merge-base --is-ancestor b1e476b HEAD
npm ci --no-audit --no-fund
node_modules/.bin/vitest run tests/unit/academy-{basics,routing}.test.ts
node_modules/.bin/vitest run tests/unit/{lessons,repair,cka}.test.ts tests/unit/academy*.test.ts
npm run typecheck
npm run build
node tests/real/compare.ts
node tests/e2e/academy.ts
```

첫 두 시험 파일에서 B1 소유 관계와 B2 독립 판정을 확인한다. 교육 핵심과 브라우저 시험은 해설을 본 판, 다른 탭의 새 출제, 기존 시험 답안과 종료 시각을 대조한다. [HOME 최종 감사](VERIFICATION.md#home-최종-개발-감사)와 다르면 그것을 재현하는 가장 작은 시험을 남기고 그 단원부터 고친다.

마지막 명령은 Linux의 `ss`와 Playwright Chromium을 사용한다. 필요하면 기존 Chromium 실행 파일을 `KAC_CHROMIUM`으로 지정한다. 임시 샘플을 자동으로 열고 종료한다. 직접 둘러볼 때는 [Ubuntu 시작 명령](README.md#ubuntu에서-열기)으로 빈 포트와 임시 폴더를 사용한다. 로그인 주소를 공유하지 않는다. 모든 학생 명령은 수업의 모의 터미널에만 입력한다.

## 수업과 변경 근거

- 배움터의 기존 7장 위에 Pod와 소유 관계 → Service 첫 진단 → 요청 경로와 독립 재평가 → 배포와 복구 → 자원과 저장소 → 운영과 권한 → 종합 프로젝트 순으로 배치했다. 도입 질문, CLI, 같은 판의 관찰과 검증, 구두 설명을 연결했다. 첫 Service 수업과 마지막 프로젝트에는 인쇄용 관찰지가 있다.
- [수업 목록](../../apps/web/src/lib/study.ts), [화면](../../apps/web/src/pages/academy/), [연습판과 판정](../../packages/core/academy/)이 B 과정의 중심이다. `App.tsx`에서 필요할 때 단원을 불러온다. 기존 `Academy.tsx`와 `ServiceEvidence.tsx`에서 새 경로와 관찰값을 연결했다. B에서는 기존 CKA 채점, 저장 방식과 수리소 엔진을 바꾸지 않았다.
- 기존 `broken-svc` 풀이를 본 경우 해당 문제는 복습이다. B2의 새 판에서 두 원인을 진단하고 실제 연습 상태를 복구해야 독립 통과가 된다. 브라우저별 최고 단계와 출제 번호만 별도 키로 남긴다. 판을 나가면 입력과 답변은 사라진다. 기존 모의시험의 시간은 계속 흐른다.
- [회귀시험과 제한](VERIFICATION.md) · [전체 과정과 출처](CURRICULUM.md) · [강사 지도안과 부분점](INSTRUCTOR_GUIDE.md) · [프로젝트 현황](../../PROJECT_STATUS.md) · [개발 기록](../DEVELOPMENT_LOG.md)

## 남은 한계와 다음 세 작업

1. SCHOOL 인계본 12·131·797개와 HOME 1차 13·134·800개를 거쳐 최종 B1·B2 13개, 교육 핵심 136개, 전체 802개 통과(0.9.0 전의 수)와 환경별 제외 1개를 확인했다. 전체 시험은 [네트워크 격리 명령](VERIFICATION.md#school-a-승인-시점의-실행-기록)을 사용한다. 저장 답안은 성공 여부 차이 0건, 상태 차이 5건과 문구 차이 44건이다.
2. 해설을 본 학생과 처음 온 학생에게 서로 다른 브라우저 프로필로 시연한다. B1의 소유자 구분과 B2의 두 원인 진단, B6 발표를 실제로 평가하고 시간과 오답 안내를 보정한다. 다른 주소·포트·프로필의 열람 여부는 알 수 없다. 출제 번호를 읽지 못하면 그 판은 복습으로 제한한다.
3. 실제 모바일 기기, 브라우저 확대 메뉴와 종이 인쇄를 확인한다. 이번에는 Chromium 모의 화면과 CSS 확대, A4 PDF만 확인했다. 실제 클러스터 대조는 별도 승인이 있는 격리 환경에서만 후속 검토한다.

수업을 만드는 동안 운영 서버, 실제 클러스터, 사용자 계정, VM 설정과 공용 HSF는 바꾸지 않았다. `main` 병합, 태그와 릴리스는 0.9.0에서 했다.
