# KAC Cube Academy · 다음 PC에서 시작하기

**열 곳** 로그인한 KAC의 `/#/learn/academy` 또는 배움터 → Cube 정규 수업. 먼저 예상 하나를 고르고 **근거 보기**에서 같은 행의 두 app 값을 읽는다. ‘Pod 준비 실패’를 고르면 어떤 값을 다시 볼지 안내한다.

| 항목 | 내용 |
|---|---|
| 제품 | HackNyang KAC · Kubernetes Administration Center · Cube 배움터 |
| 기준 | 로컬 main `6cb8c175eddbce3bf2fbdc2ac0000035ecde9769` · 0.8.0 |
| 브랜치 | `edu/kac-cube-academy` · 로컬 전용 |
| 첫 구현 | `bf6b5a4` · 수업과 독립 적용 경로 |
| 마지막 구현·시험 | `31ed54a3bf4e62f35fdd16fb3fa3e9fef39583e7` · 근거, 반례, 저장, 수업 경로와 연결표 |
| 진행 | SCHOOL A 기준 수업의 K01~K10 자동 재현 완료. 학생 대상 수업은 미실시. B는 시작하지 않음 |

## 첫 실행

개인 이동 폴더의 `HOME.txt`에 적힌 검증·복제 절차를 먼저 따른다. 브랜치의 최종 해시는 이동 폴더의 `HEAD.txt`와 비교한다. 아래는 새 복제본의 최상위에서 실행한다. Node.js 22.18 이상이 필요하다.

```bash
git status --short --branch
git log -3 --oneline
git diff --stat 6cb8c17 HEAD
git merge-base --is-ancestor 31ed54a HEAD
npm ci --no-audit --no-fund
node_modules/.bin/vitest run tests/unit/academy.test.ts
npm run typecheck
npm run build
node tests/e2e/academy.ts
```

각 단계가 실패하면 해당 오류부터 확인한다. 마지막 명령은 Playwright가 쓸 Chromium과 Linux의 `ss`가 있어야 한다. 기존 브라우저를 쓸 때는 `KAC_CHROMIUM`에 그 실행 파일을 지정한다. 브라우저 시험이 임시 샘플 서버를 열고 끝나면 닫는다.

수동 시연용으로는 빌드 뒤 다음을 실행한다. 포트가 사용 중이면 해당 프로세스는 그대로 두고 [빈 포트 자동 선택](README.md)을 따른다.

```bash
data=$(mktemp -d) && KAC_HOST=127.0.0.1 KAC_PORT=8023 KAC_DATA_DIR="$data" node scripts/sample.ts
```

터미널의 로그인 주소는 이 PC에서만 연다. 배움터 → 예상 → 원본 필드 → 같은 판에서 수리 → 정상 5초 → 응답 재검사 → 전후 비교 → 별도 CKA 문제 → 채점 → 30초 설명과 인쇄 순이다. 풀이 열람 전후 시험은 각각 별도 브라우저 프로필에서 한다.

## 바뀐 곳과 판단 근거

- `apps/web/src/App.tsx`, `pages/Learn.tsx`에서 수업을 별도 파일로 열어 기존 경로를 유지했다. 화면은 `pages/Academy.tsx`, `ServiceEvidence.tsx`, `academy.css`에 모았다. `components/Bench.tsx`는 지도가 없는 화면에서 지도 안내를 감춘다.
- `packages/core/academy-unit.ts`와 `academy.ts`가 출처·연결, 관찰과 재검사를 맡는다. `repair.ts`의 같은 시각 중복 회복을 수정했고 `cka.ts`의 채점 사본을 기존 CKA 화면과 공유한다. 보존 조건·배점·모의시험 시간은 그대로다.
- `apps/web/src/lib/academy-record.ts`와 `pages/Cka.tsx`에서 풀이 열람을 구분한다. 개인 성취는 기존 저장 공간 정리와 분리했다. 나가면 연습판과 입력은 사라진다. 앞선 완료나 최고 점수로 단계를 생략하지 않는다.
- [단위시험](../../tests/unit/academy.test.ts) · [브라우저 시험](../../tests/e2e/academy.ts) · [검증과 명령](VERIFICATION.md) · [연결표와 출처](CURRICULUM.md) · [강사 지도안](INSTRUCTOR_GUIDE.md) · [현황](../../PROJECT_STATUS.md) · [개발 기록](../DEVELOPMENT_LOG.md)

## 남은 한계와 다음 세 작업

1. 새 PC에서 위 최소 회귀부터 재현한다. 학원에서 통과한 핵심 100개와 전체 766개, 저장 답안 330개 대조의 차이와 비교하고 새 실패를 우선 해결한다. 실제 운영 연결이나 새 kind 실행은 하지 않는다.
2. 처음 배우는 사람에게 한 판을 시연해 소요 시간, 용어와 오답 안내를 확인한다. 다른 포트·기기·프로필에서는 기존 열람 표시를 읽을 수 없어 본인 확인이 필요하다. HOME에서 125% 확대, 모션 감소와 디자인별 화면을 추가 점검한다.
3. 이미 풀이를 본 경우 같은 문제를 고쳐도 독립 확인은 대기한다. A의 오판·기록 손상이 없음을 확인한 뒤 B1의 Pod와 Deployment 비교부터 진행한다. 독립 재시험은 이후 실제 조건이 달라지는 문제로 검증한다.

이번 작업은 로컬 개발과 개인 이동본에 한정했다. 운영 서버, 실제 클러스터, 계정, VM 설정, 공용 HSF, 원격 브랜치는 변경하지 않았다. 병합, push, PR, 태그, Release, 배포와 외부 전송은 수행하지 않았다.
