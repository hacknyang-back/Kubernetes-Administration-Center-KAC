# PROJECT STATUS

기준일 2026-12-23 · 버전 0.1.0 이후의 변경([CHANGELOG](CHANGELOG.md)의 Unreleased)

## 지금 상태

| 구분 | 상태 |
|---|---|
| 배움터·실험실·샘플 모드 | 사용할 수 있음 |
| 관리 화면 | 샘플 데이터와 가짜 API 서버에서 동작 확인 |
| 실제 클러스터 연결 | 실험적. **실클러스터 검증 0개** |
| 자동 시험 | 단위·API 295개, 동선 53개, 화면 72개 통과 |
| 독립 검토 | P1·P2 모두 고침. 재검토 뒤에 고친 5개는 자동 시험만 통과했고 다시 검토받지 않음 |

## 아직 확인하지 않은 것 (NOT TESTED)

- 실제 API Server: 인증서·로그인 도구, 권한 응답, 서버 측 적용의 필드 충돌, 요청 제한, 긴 연결의 끊김과 410
- 실제 롤아웃, PDB 판정, NetworkPolicy 집행(CNI), 볼륨 처리(CSI), exec·port-forward
- 비공개 레지스트리의 오류 문구, 사이드카가 있는 Pod의 표시
- 수백 개가 넘는 Pod가 있는 클러스터의 속도
- Firefox·Safari, 화면 읽기 프로그램, 실제 휴대폰, 실제 탭 전환

## 다음에 할 일

1. 시험용 클러스터가 생기면 [실클러스터 검증 절차](docs/VERIFICATION.md#실클러스터-검증-절차-클러스터-준비-후)를 실행하고 결과를 기록한다.
2. [KAC-RESULT](docs/KAC-RESULT.md)의 “남은 것”에 적은 작은 문제를 고친다.

## 하지 않기로 한 것

대화형 터미널([ADR 0006](docs/adr/0006-exec-portforward-netcheck.md)), 여러 사용자 로그인([ADR 0002](docs/adr/0002-runtime-and-security.md)), CKA 문제([확장 설계](docs/EXTENSION_CKA_LAB.md))는 지금 범위에 없다.
