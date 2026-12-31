# KAC Cube 교육 과정 · 다음 개발 순서

기준은 [교육 브랜치 현황](STATUS.md)과 [검증 기록](docs/education/VERIFICATION.md)이다. 모든 실습은 독립된 로컬 샘플과 브라우저 연습판에서 시작한다.

## 1. 새 PC에서 복원과 판정 재현

[인수인계](docs/education/HANDOFF.md)의 Git 확인과 설치를 먼저 마친다. 복제본 최상위에서 Bash로 실행한다.

```bash
node_modules/.bin/vitest run tests/unit/academy-{basics,routing}.test.ts
node_modules/.bin/vitest run tests/unit/{lessons,repair,cka}.test.ts tests/unit/academy*.test.ts
npm run typecheck
npm run build
node tests/e2e/academy.ts
```

첫 두 파일에서 B1 소유 관계와 B2 독립 판정을 확인한다. 교육 핵심과 브라우저 시험에서는 해설을 본 판, 다른 탭의 새 출제, 기존 시험 답안·종료 시각을 대조한다. [HOME 최종 감사](docs/education/VERIFICATION.md#home-최종-개발-감사)와 다르면 최소 재현 시험을 남기고 해당 단위부터 수정한다. 새 출제나 기능 확대보다 판정 오류와 기록 손실 복구를 우선한다.

## 2. 실제 수업에서 오답 안내 다듬기

[강사 지도안](docs/education/INSTRUCTOR_GUIDE.md)으로 처음 온 학생과 풀이를 본 학생을 구별해 시연한다. Pod 삭제와 복제 수 변경, 준비 주소와 수신 포트의 구분, 종합 프로젝트의 3분 설명을 확인한다. 수업 소요 시간과 막힌 구간을 익명으로 정리하고 필요한 문구만 고친다. 교육 효과는 학생 관찰 이후에 판단한다.

## 3. 기기별 검증과 남은 차이 분류

실제 휴대전화와 브라우저 확대 메뉴에서 명령 편집, 가로 넘침과 키보드 포커스를 확인하고 두 관찰지를 실물 인쇄한다. 저장된 kind 답안의 상태 차이 5건과 문구 차이 44건은 `node tests/real/compare.ts`로 재현한 뒤 학습 판정에 미치는 영향을 구별한다. 새 클러스터 실행은 별도의 승인된 격리 환경에서만 진행한다.

실제 운영 설정, main, 배포, 태그와 Release는 이 작업 목록에 포함하지 않는다.
