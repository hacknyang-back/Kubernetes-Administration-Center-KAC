# Cube 정규 수업의 범위

**Pod가 Running인데 왜 Service로 접속할 수 없을까?**

학생은 앱이 실행 중이라는 사실에서 출발한다. Pod(컨테이너 실행 단위), Service(여러 Pod에 요청을 보내는 고정 접점), 키와 값으로 붙인 라벨을 처음 접하면 강사가 이 세 용어를 먼저 설명한다. 레슨 완료 기록은 입장 조건이 아니다.

## Service 첫 진단

1. 예상한 다음, 고장 난 가게의 양방향 요청 중 어느 쪽이 실패했는지 관찰한다. 브라우저 연습 엔진이 계산한 값이다.
2. Service의 selector, 같은 네임스페이스의 Pod 라벨, EndpointSlice, 포트, 응답 순으로 읽는다. 각 구간에 최초 관찰 시점의 필드를 붙였다. 선택 조건 전체를 대조해서 틀린 구간을 찾으면 개념 확인을 기록한다.
3. 같은 판의 연습 터미널에서 수정한다. 수리소의 전체 가게 회복 조건이 5초 연속 성립한 뒤 재검사한다. 연습판, 공간, Service와 Deployment의 UID, 더 늦은 시각, 대상 Pod와 준비 주소, 수신 포트, 요청 결과를 확인한다. 판을 바꾸거나 나가면 비교값을 폐기한다.
4. 연습 복구 뒤 별도 판의 포트·준비 실패를 비교할 수 있다. CKA의 다른 환경으로 옮겨 닿지 않는 Service 한 문제를 독립 적용한다. 기존 문제의 20초 뒤 사본에서 요청 성공과 보존 조건을 모두 확인한다. 열람한 풀이로 맞힌 문제는 복습으로 남긴다.
5. 관찰한 값과 남은 의문을 다섯 칸에 적고 30초 동안 설명한다. 강사가 별도로 듣는다. 실제 환경 확인과 강사 확인은 자동 기록하지 않는다.

| 항목 | 구분 방법 |
|---|---|
| 단원 · 변형 · 출처 · 규칙 | `service-path` · `broken-svc` · `kube/bench` · 1. [단원 정의](../../packages/core/academy-unit.ts) |
| 성취 | `kac.academy.service.v1`에 도달한 최고 단계만 남긴다. 판이나 정답을 복원하지 않는다. 직접 편집할 수 있는 개인 메모다. |
| 풀이 열람 | `kac.academy.solution.broken-svc`를 수업·기존 한 문제·시험 결과의 풀이에서 공유한다. 별도 출처나 과거 버전은 본인 확인에 의존한다. |
| 다른 자료 | 원래 service 레슨은 버튼으로 조작하는 개념 모델이다. 관리 화면의 샘플 API는 예시 데이터다. 과거 kind 결과는 비교 기록이다. 이 수업의 요청은 모두 브라우저 내부 계산이다. |

## 출처와 한계

2026-12-31에 Kubernetes 공식 문서의 v1.38 기본판 본문과 discovery.k8s.io/v1 API를 열람했다. 연습 엔진 [world.ts](../../packages/core/kube/world.ts)의 기준은 v1.38.0이다.

| 근거 | 수업에 쓰는 판단과 검증 |
|---|---|
| [Debug Services](https://kubernetes.io/docs/tasks/debug/debug-application/debug-service/) · [Service](https://kubernetes.io/docs/concepts/services-networking/service/) | selector의 모든 조건과 같은 공간의 라벨을 대조한다. port와 targetPort의 목적을 구분한다. K01, K02, K04, K06에서 실제 연습 명령과 응답을 대조했다. |
| [Pod Lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/) · [Probes](https://kubernetes.io/docs/concepts/workloads/pods/probes/) | Running에는 컨테이너의 시작·재시작 중인 경우도 포함된다. 준비 검사 실패 시 Ready가 false가 될 수 있다. K03에서 연습 엔진은 해당 주소를 목록에 남기고 준비되지 않았다고 표시했다. |
| [EndpointSlices](https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/) · [EndpointSlice API](https://kubernetes.io/docs/reference/kubernetes-api/discovery/endpoint-slice-v1/) | 모든 Slice를 모아 엔드포인트 수와 중복을 뺀 준비 주소 수를 따로 센다. ready 생략은 true로 해석한다. 읽기 실패는 미확인, 빈 목록과 엔드포인트가 빈 Slice는 별개다. K03/K04에서 시험했다. |

일반적인 단일 숫자 포트의 selector 기반 Service를 가르친다. 종료 중이어도 모든 후보가 종료 중이고 여전히 serving이면 프록시가 보낼 수 있다. publishNotReadyAddresses를 켜면 Pod의 Ready와 무관하게 엔드포인트의 ready가 참일 수 있다. selector가 없는 Service는 자동 선택을 전제할 수 없다. 이런 경우는 이 수업의 자동 복구 판정에서 뺀다.

[연습 엔진](../../packages/core/kube/control.ts)은 1초씩 진행하며 포트별로 Slice를 만든다. [네트워크 계산](../../packages/core/kube/net.ts)은 모형의 앱과 요청을 사용한다. 수신 번호는 모형이 아는 프로세스에서 읽는다. 운영 패킷이나 노드의 소켓은 관찰하지 않는다. [과거 330개 대조](../REAL_CLUSTER.md)와 [이번 재현](VERIFICATION.md)을 구분한다.

## 기존 자료 74개 연결표

아래는 KAC를 연 뒤 주소 끝에 붙일 경로다. 각 줄에서 공통 앞부분 뒤에 ID 하나를 붙인다. 레슨은 기존 7장의 순서, 사건은 연결 레슨, CKA는 기존 영역으로 묶었다. CKA 자료에는 문제별 레슨 필드가 없어 영역별 복습을 쓴다. 이 수업의 다섯 연결만 별도로 선정했다. 다른 자료는 해당 주제의 자유 연습으로 남는다. 중복 ID와 끊어진 연결은 각 경로 안에서 검사한다.

| 구분 | 공통 앞부분 | ID |
|---|---|---|
| 1. 첫걸음 | `#/learn/` | `self-healing` `service` `rolling-update` `configmap` `secret` |
| 2. 튼튼한 앱 | `#/learn/` | `probes` `qos` `init-sidecar` `logs` `hpa` |
| 3. 알맞은 일꾼 | `#/learn/` | `job` `daemonset` `storage` `statefulset` `snapshot` |
| 4. 자리 정하기 | `#/learn/` | `scheduling` `taints-affinity` `spread` `priority` |
| 5. 길 찾기 | `#/learn/` | `dns` `ingress` `gateway` `netpol` |
| 6. 지키기 | `#/learn/` | `rbac` `serviceaccount` `pod-security` `quota` |
| 7. 운영하기 | `#/learn/` | `node-failure` `drain` `pdb` `kustomize` `helm` |
| 사건 → rolling-update | `#/repair/` | `image` |
| 사건 → service | `#/repair/` | `selector` `port` `double` |
| 사건 → logs | `#/repair/` | `env` `chain` |
| 사건 → qos | `#/repair/` | `oom` |
| 사건 → probes | `#/repair/` | `readiness` `liveness` |
| 사건 → storage | `#/repair/` | `pvc` |
| 사건 → serviceaccount | `#/repair/` | `rbac` |
| 사건 → scheduling | `#/repair/` | `requests` `scheduler` |
| 사건 → drain | `#/repair/` | `cordon` |
| 사건 → taints-affinity | `#/repair/` | `taint` |
| 사건 → secret | `#/repair/` | `password` |
| 사건 → quota | `#/repair/` | `quota` |
| 사건 → netpol | `#/repair/` | `netpol` |
| 사건 → dns | `#/repair/` | `dns` |
| 사건 → node-failure | `#/repair/` | `kubelet` |
| CKA · 스토리지 | `#/cka/p/` | `pv` `class` |
| CKA · 워크로드와 스케줄링 | `#/cka/p/` | `rollback` `hpa` `place` |
| CKA · 클러스터 구성 | `#/cka/p/` | `rbac` `upgrade` `join` `helm` `kustomize` `crd` |
| CKA · 서비스와 네트워크 | `#/cka/p/` | `netpol` `ingress` `gateway` `nodeport` |
| CKA · 문제 해결 | `#/cka/p/` | `node` `control` `broken-svc` `logs` `top` `config` `dns` |

## B1 · Pod와 소유 관계

배움터의 첫 카드 `#/learn/course/pods`에서 시작한다. [순서와 복습 레슨](../../apps/web/src/lib/study.ts)은 기존 7장과 분리했다. Docker로 앱을 실행해 본 학생이 독립 Pod 삭제, 관리 Pod 교체, 선언 수 축소, 다시 확장까지 네 번 직접 조작한다. 한 Pod의 두 컨테이너가 IP와 포트 공간을 공유하는 점, 관리되는 Pod가 UID가 다른 객체로 돌아오는 점을 구별한다.

- [Pods](https://kubernetes.io/docs/concepts/workloads/pods/) · [Namespaces](https://kubernetes.io/docs/concepts/overview/working-with-objects/namespaces/) · [Labels](https://kubernetes.io/docs/concepts/overview/working-with-objects/labels/)에서 컨테이너 묶음, 공간별 이름과 선택 조건을 확인했다.
- [Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) · [ReplicaSet](https://kubernetes.io/docs/concepts/workloads/controllers/replicaset/)에 따라 선언 수와 소유 관계를 나눴다. 화면의 관리 수는 소유 UID를 따라가 종료 중인 Pod를 뺀 수다. 라벨 일치 수와 API status 필드는 다른 시점의 값을 가질 수 있다. 고아 Pod 인수나 삭제 전파 방식 전부를 모사하지 않는다.
- B 과정은 `kac.academy.course.v1.<단원>`에 단원과 판정 규칙, 출처, 최고 도달 단계만 적는다. 새 판의 합격은 현재 상태로만 결정한다.

## B2 · 경로 비교와 독립 재평가

`#/learn/course/routing`은 Service 첫 진단과 같은 공식 문서를 근거로 삼는다. 이름 해석과 정책은 이 판의 범위에서 제외했다. 연습에서는 세 가지 원인을 한 번씩 섞어 준다. 요청자 → Service → 준비 주소 → 전달 번호와 앱 수신 번호 → 응답을 따라가며, 별도의 HTTP 준비 검사는 Pod 사본에서 직접 확인한다. [연습판과 판정](../../packages/core/academy/service-lab.ts)은 최초 상태에서 실제 관찰한 결함과 학생의 진단을 비교한다.

재평가는 기존 CKA와 분리했다. 매번 이름, 공간, 수신 번호와 조건이 바뀐다. 준비 검사 경로 또는 포트와 함께 selector 또는 targetPort가 잘못된다. 최초 두 원인, 원본 객체, 지정한 두 라벨, 복제 수, 앱 이미지·PORT, 지정 경로, 모든 준비 주소와 대상까지의 응답을 확인한다. 현재 시점과 사본에서 다음 5초를 모두 통과해야 한다. 이 표본만으로 운영 가용성을 보장할 수 없다.

`kac.academy.routing.attempt.v1`에 마지막 출제 번호만 저장한다. 음수는 해설을 열어 복습 전용이 된 판이다. 이전 판을 다시 불러오지 않는다. 다른 탭의 새 출제, 읽기 실패, 저장 실패 시 해당 판은 복습으로 쓸 수 있다. 기기 이동이나 저장소를 직접 편집한 경우까지 추적하지 않는다. 기존 CKA 문제의 열람 표시와 판정은 유지한다.

## B3 · 멈춘 배포와 롤백

`#/learn/course/rollout`에서 배포 변경 후 요청에는 성공하지만 업데이트가 정체된 세 사례를 비교한다. [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)에서 롤링 업데이트와 롤백 시 이력 증가를, [Images](https://kubernetes.io/docs/concepts/containers/images/)와 [Pod Lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/)에서 이미지 대기와 배치 대기의 차이를 확인했다. [Logging](https://kubernetes.io/docs/concepts/cluster-administration/logging/)의 이전 컨테이너 로그로 앱의 필수 환경 변수 누락을 찾는다.

수리소에서 사용하는 세 환경을 재사용한다. 수리소의 이미지 과제는 새 버전 배포를 요구한다. 이 수업은 직전 템플릿 복구를 요구하므로 직전 ReplicaSet의 UID, 증가한 이력, 모든 복제본 갱신과 가게 요청을 따로 확인한다. 설정 파일이나 데이터까지 롤백하는 과제가 아니다.

## B4 · 자원과 저장소

`#/learn/course/resources`은 앞 수업의 이력 관찰을 재사용한다. [자원 요청과 한도](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)에 따라 배치 시 CPU 요청량과 실행 중 메모리 종료 사유를 비교한다. 제시한 자원 값은 연습 조건이다. 운영 용량 권장값이 아니다.

[Volumes](https://kubernetes.io/docs/concepts/storage/volumes/)와 [Persistent Volumes](https://kubernetes.io/docs/concepts/storage/persistent-volumes/)를 참고해 emptyDir와 마운트한 PVC에 같은 내용을 쓴다. 교체 전후의 Pod·PVC·PV 고유 번호, Bound, 실제 모형의 파일과 정책을 검사한다. 이번 판의 Delete 정책은 PVC 해제 후 원본을 잃을 수도 있다는 뜻이다. Retain은 수동 회수와 재연결이 필요하다. 스토리지 장치와 백업 복구는 검증하지 않았다.

## B5 · 운영과 권한

`#/learn/course/operations`에서 서로 독립된 여섯 연습판을 고를 수 있다. 앞 네 판은 수리소를 재사용하고, 마지막 두 판은 같은 전시 서비스에 서로 다른 진입 경로를 구성했다. 동일 시간대의 사본에서 비교하고 5초 동안 재검사한다.

- [Nodes](https://kubernetes.io/docs/concepts/architecture/nodes/)의 배치 중단과 Ready를 구별한다. 수업에서는 점검을 마친 두 워커를 복귀시킨다. 퇴거와 PDB는 연결된 기존 레슨에서 별도로 연습한다.
- [Service Accounts](https://kubernetes.io/docs/concepts/security/service-accounts/)와 [RBAC 권장 사항](https://kubernetes.io/docs/concepts/security/rbac-good-practices/)에 따라 주체, 권한 범위와 동사를 점검한다. watcher의 Role과 RoleBinding만 조정한다. 원래 Deployment의 준비 수, Pod 조회·목록·감시 허용과 Pod 삭제·Secret 조회 거부를 함께 확인한다.
- [DNS](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/) 이름과 IP 요청을 대조한다. [NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/)에서는 한 방향의 허용 규칙을 더한 뒤 허용·차단 출발지를 모두 확인한다. 네트워크 플러그인 구현별 차이는 재현하지 않는다.
- [Ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/)와 [Gateway API](https://kubernetes.io/docs/concepts/services-networking/gateway/)에서 클래스, 서비스 포트, 리스너, HTTPRoute 부모 연결을 구별한다. 모형의 컨트롤러가 처리한 대상과 다른 호스트의 404를 대조한다. 실제 외부 DNS, 인증서와 부하분산기는 확인하지 않는다.

## B6 · 전시 카탈로그 종합 프로젝트

`#/learn/course/project`에서 B1부터 B5까지의 판정 근거를 한 연습판에 결합한다. 제출물은 배포·장애·복구를 대조한 관찰지 한 장과 3분 발표다. 학생은 제공된 catalog.yaml을 읽고 적용한 다음 복제 수를 2로 바꾸고 기록 담당의 두 파일에 같은 내용을 쓴다. 강의 엔진이 이 세계의 복사본에 장애를 두 개 주입한다. 원래 Service와 Deployment의 UID, 두 준비 주소와 프로세스, 정상 요청, 거부 요청, 원래 회수 정책과 파일을 다시 확인한다.

과제는 교체 전과 교체 후에 각각 연속 5초의 사본을 확인한다. 구현 근거는 앞 단원과 같다. 원격 서비스나 발표 자체를 자동 검사하지 않는다. 관찰지에는 연습판의 비교 값과 학생이 입력한 발표 메모만 인쇄한다. 명령 이력이나 파일 내용은 넣지 않는다.
