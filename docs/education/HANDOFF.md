# KAC Cube Academy · 다음 PC에서 시작하기

**1분 확인** 로그인한 KAC에서 배움터 → Cube 정규 수업 → **Service 경로와 재평가**(`/#/learn/course/routing`)를 연다. ‘새 조건으로 독립 재평가’를 누른다. ‘Pod 라벨’과 ‘대상 포트’를 눌러 선택 수, 준비 주소, 수신 번호를 대조한다. 해설을 열면 복습이 되고, ‘이 판을 버리고 새 조건 받기’를 누르면 이름과 고장 조건이 바뀐다.

| 항목 | 확인 기준 |
|---|---|
| 제품과 환경 | HackNyang KAC 0.8.0 · Ubuntu 22.04.5 VMware · 2026-12-31 KST |
| 브랜치와 기준 | `edu/kac-cube-academy` · 로컬 main `6cb8c175eddbce3bf2fbdc2ac0000035ecde9769` |
| 승인된 SCHOOL A | `bcce0b1afb5d40c2fdafa7fef0cb6c18c70f03c0` · 기존 이동본 별도 보존 |
| 마지막 구현 | `cb754b358f6046352b70df998fbdd0bc97ce1b12` · B2 전후 근거와 YAML 편집 재평가 |
| 마지막 회귀시험 기록 | `14632a419234d2fc7e2430fa813b6b57865b5b6b` · 최종 HEAD는 이동 폴더의 `HEAD.txt`로 대조 |
| 진행 | 학원에서 B1~B6까지 구현 및 자동 재현 완료. 학생 수업과 실제 환경 검증은 미실시 |

## 처음 열기

[상태](../../STATUS.md)와 [다음 개발 순서](../../ROADMAP.md)를 확인한다. GitHub 원격 해시가 최종 보고와 같으면 다음 명령으로 새 경로에 복제한다. Ubuntu Bash에서 실행하며 기존 폴더는 덮지 않는다.

```bash
git clone --single-branch --branch edu/kac-cube-academy https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC.git "$HOME/workspace/KAC-Academy-Home"
```

해당 교육 브랜치를 이미 추적하는 깨끗한 복제본에서는 현재 브랜치와 origin 주소를 먼저 확인하고 `git pull --ff-only origin edu/kac-cube-academy`를 사용한다. main에서 실행하지 않는다. 원격을 쓸 수 없거나 보고된 해시가 다르면 개인 이동 폴더의 `HOME.txt`에서 번들 복원 절차를 따른다. 개인 자료는 원격 저장소에 포함하지 않는다.

Node.js 22.18 이상과 npm이 필요하다. 복제본의 최상위에서 아래를 차례로 실행한다.

```bash
git status --short --branch
git log -3 --oneline
git merge-base --is-ancestor 14632a4 HEAD
npm ci --no-audit --no-fund
node_modules/.bin/vitest run tests/unit/academy-{basics,routing}.test.ts
npm run typecheck
npm run build
node tests/e2e/academy.ts
```

마지막 명령은 Linux의 `ss`와 Playwright Chromium을 사용한다. 필요하면 기존 Chromium 실행 파일을 `KAC_CHROMIUM`으로 지정한다. 임시 샘플을 자동으로 열고 종료한다. 직접 둘러볼 때는 [Ubuntu 시작 명령](README.md#ubuntu에서-열기)으로 빈 포트와 임시 폴더를 사용한다. 로그인 주소를 공유하지 않는다. 모든 학생 명령은 수업의 모의 터미널에만 입력한다.

## 수업과 변경 근거

- 배움터의 기존 7장 위에 Pod와 소유 관계 → Service 첫 진단 → 요청 경로와 독립 재평가 → 배포와 복구 → 자원과 저장소 → 운영과 권한 → 종합 프로젝트 순으로 배치했다. 도입 질문, CLI, 같은 판의 관찰과 검증, 구두 설명을 연결했다. 첫 Service 수업과 마지막 프로젝트에는 인쇄용 관찰지가 있다.
- [수업 목록](../../apps/web/src/lib/study.ts), [화면](../../apps/web/src/pages/academy/), [연습판과 판정](../../packages/core/academy/)이 B 과정의 중심이다. `App.tsx`에서 필요할 때 단원을 불러온다. 기존 `Academy.tsx`와 `ServiceEvidence.tsx`에서 새 경로와 관찰값을 연결했다. B에서는 기존 CKA 채점, 저장 방식과 수리소 엔진을 바꾸지 않았다.
- 기존 `broken-svc` 풀이를 본 경우 해당 문제는 복습이다. B2의 새 판에서 두 원인을 진단하고 실제 연습 상태를 복구해야 독립 통과가 된다. 브라우저별 최고 단계와 출제 번호만 별도 키로 남긴다. 판을 나가면 입력과 답변은 사라진다. 기존 모의시험의 시간은 계속 흐른다.
- [회귀시험과 제한](VERIFICATION.md) · [전체 과정과 출처](CURRICULUM.md) · [강사 지도안과 부분점](INSTRUCTOR_GUIDE.md) · [프로젝트 현황](../../PROJECT_STATUS.md) · [개발 기록](../DEVELOPMENT_LOG.md)

## 남은 한계와 다음 세 작업

1. HOME에서 인계본 `627bfc2`의 B1·B2 12개, 핵심 131개, 전체 797개 통과를 재현했다. [HOME 수정 후](VERIFICATION.md#home-회귀시험과-판정-보정)에는 같은 명령으로 각각 13개, 134개, 800개 통과와 환경별 제외 1개를 확인한다. 저장 답안은 성공 여부 차이 0건, 상태 차이 5건과 문구 차이 44건이다.
2. 해설을 본 학생과 처음 온 학생에게 서로 다른 브라우저 프로필로 시연한다. B1의 소유자 구분과 B2의 두 원인 진단, B6 발표를 실제로 평가하고 시간과 오답 안내를 보정한다. 다른 주소·포트·프로필의 열람 여부는 알 수 없다. 출제 번호를 읽지 못하면 그 판은 복습으로 제한한다.
3. 실제 모바일 기기, 브라우저 확대 메뉴와 종이 인쇄를 확인한다. 이번에는 Chromium 모의 화면과 CSS 확대, A4 PDF만 확인했다. 실제 클러스터 대조는 별도 승인이 있는 격리 환경에서만 후속 검토한다.

이번 업로드 대상은 KAC의 교육 전용 브랜치 하나다. 운영 서버, 실제 클러스터, 사용자 계정, VM 설정과 공용 HSF는 변경하지 않았다. main 병합, PR, 태그, Release와 배포는 하지 않았다.
