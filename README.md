# HackNyang KAC · Cube(큐브)

**쿠버네티스를 처음 배우는 사람이, 브라우저 안의 연습용 클러스터를 망가뜨리고 고치며 배우는 프로그램입니다.**

[⬇️ v0.9.0 받기](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/tag/v0.9.0) · [🚀 설치하고 열기](#-설치하고-열기) · [🧭 로드맵](PROJECT_STATUS.md#로드맵) · [📓 개발 기록](docs/DEVELOPMENT_LOG.md) · [English](README.en.md)

<p align="center"><img src="docs/screenshots/learn-hub.png" width="760" alt="KAC v0.9.0의 배움터 화면. 위에는 정규 수업 카드 일곱 개, 아래에는 일곱 장으로 나뉜 레슨이 있다"></p>

<p align="center"><sub>v0.9.0의 배움터 화면입니다. 왼쪽 메뉴의 첫 번째 아이콘을 누르면 나옵니다.</sub></p>

쿠버네티스는 여러 컴퓨터에 앱을 나눠 띄우고, 하나가 죽으면 다시 살려 주는 프로그램입니다. KAC에서는 **진짜 클러스터 없이** 그 일을 눈으로 보고 직접 해 봅니다. 고양이 **큐브**가 옆에서 안내합니다.

> **아직 확인하지 않은 것:** 배우는 화면은 바로 쓸 수 있습니다. 진짜 클러스터에 연결하는 **관리 화면**은 샘플 데이터로만 확인했습니다. [자세히](#-검증-범위)

## 🚀 설치하고 열기

Git, 웹 브라우저, [Node.js](https://nodejs.org) **22.18 이상**(npm이 함께 깔립니다)만 있으면 됩니다. 클러스터, kubectl, AI 도구는 필요 없습니다. `node -v`로 버전을 확인하고, 없거나 낮으면 LTS를 받으세요.

**1. 터미널에 한 줄씩 넣습니다.**

```bash
git clone --branch v0.9.0 https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC.git
cd Kubernetes-Administration-Center-KAC
npm ci          # 필요한 라이브러리 설치
npm run build   # 웹 화면 만들기
npm run sample  # 샘플 데이터로 켜기
```

`detached HEAD`라는 안내가 나와도 괜찮습니다. 0.9.0 그대로를 받았다는 뜻입니다.

**2. 터미널에 나온 주소를 통째로 복사해 같은 컴퓨터의 브라우저에 붙여 넣습니다.** 터미널은 켜 둡니다.

```text
접속 주소 (토큰 포함): http://127.0.0.1:8003/auth?token=여기에-긴-글자가-나옵니다
```

**3. 클러스터 지도가 보이면 성공입니다.** **3분 길잡이**를 따라간 뒤, 왼쪽 첫 번째 아이콘(배움터)에서 정규 수업 1번 **“삭제한 Pod가 다시 생기는 이유는 무엇일까?”**를 열어 보세요. 끌 때는 터미널에서 `Ctrl+C`를 누릅니다.

> v0.9.0은 Ubuntu 22.04, Node.js 26.15, Chromium에서 확인했습니다. Windows, macOS, Firefox, Safari에서 확인한 기록은 아직 없습니다.

<details>
<summary>💡 자주 막히는 곳</summary>

- **8003 포트를 이미 사용 중이에요** → `KAC_PORT=8014 npm run sample`처럼 다른 포트로 실행하세요. (Linux와 macOS의 셸에서 쓰는 방법입니다)
- **"접속 토큰이 필요합니다"가 떠요** → 주소창에 `127.0.0.1:8003`만 입력하면 안 됩니다. 터미널에 나온 토큰 포함 주소 전체를 여세요. 접속 주소는 **켤 때마다 새로** 만들어지고 예전 로그인과 예전 주소는 끝나므로, 다시 켰으면 새로 나온 주소를 여세요. `localhost`로 열어도 `127.0.0.1`로 옮겨집니다.
- **다른 주소에서 듣게 하고 싶어요** → `KAC_HOST=::1 npm start`처럼 지정하고 터미널에 나온 주소를 여세요. 루프백이 아닌 주소(`192.168.…`, `0.0.0.0`)를 쓰면 같은 네트워크의 다른 사람도 KAC에 닿고, 암호화되지 않은 HTTP로 토큰이 오갑니다.
- **종료하려면?** → 터미널에서 `Ctrl+C`를 누르세요.

</details>

<details>
<summary>📦 Git 없이 압축 파일로 받기 · SHA-256 확인</summary>

[v0.9.0 릴리스](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/tag/v0.9.0)(2027-01-03)에는 파일이 세 개 있습니다.

| 파일 | 무엇인가요? | SHA-256 |
| --- | --- | --- |
| [kac-v0.9.0-source.tar.gz](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/download/v0.9.0/kac-v0.9.0-source.tar.gz) | 프로그램 소스 | `fce7aeb2e98a28c8fca289dcfc47ac3dec167adca46c2209c326ea4317714dcd` |
| [kac-v0.9.0-files.sha256](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/download/v0.9.0/kac-v0.9.0-files.sha256) | 압축 안에 든 파일마다의 SHA-256 | `eb9be7cbafecfec36ad67d93e9f5e0458670380c2f3851288141797482d25214` |
| [SHA256SUMS](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/download/v0.9.0/SHA256SUMS) | 위 두 파일의 SHA-256 | |

소스와 `SHA256SUMS`를 같은 폴더에 받은 뒤 확인하고 풉니다(Linux 명령). `OK`가 나와야 합니다.

```bash
sha256sum -c --ignore-missing SHA256SUMS
tar xzf kac-v0.9.0-source.tar.gz
cd kac-v0.9.0
```

그다음은 위의 `npm ci`부터 같습니다. SHA-256은 파일이 깨지거나 바뀌지 않았는지 보는 값이며 서명이 아닙니다.

</details>

## 🆕 0.9.0에서 좋아진 점

- **차례로 배우는 정규 수업 일곱 개**가 생겼습니다. Pod부터 종합 프로젝트까지, 먼저 짐작하고 고친 뒤 다시 재어 봅니다.
- **틀리면 까닭을 알려 줍니다.** 운영과 권한 수업에서는 어느 값이 다른지 표에 나옵니다. 확인하려고 Pod를 하나 더 만들어도 맞는 답은 통과합니다.
- **막히면 “처음부터”를 안내합니다.** 첫 수업과 종합 프로젝트에서 더 나아갈 수 없게 되면 무엇이 바뀌었는지 말해 줍니다.
- **모두 초기화**가 정규 수업 기록까지 지웁니다. 학원 PC를 여럿이 써도 다음 학생이 처음부터 시작합니다.
- 약점이 알려진 라이브러리 두 개(`ws`, `minimatch`)를 고친 판으로 올렸습니다.

레슨, 고장 수리소, CKA 연습장과 하던 진행은 그대로입니다. [바뀐 점 모두 보기](CHANGELOG.md)

## ✨ 한눈에 보기

| | 무엇을 할 수 있나요? |
| --- | --- |
| 🗺️ **클러스터 지도** | 노드, Pod, Service를 실제 배치대로 보여 주는 첫 화면입니다. 바뀐 것은 그 자리에서 움직이고, 진단이 찾은 문제가 지도 위에 뜹니다. |
| 🎒 **Cube 정규 수업** | **수업 7개.** Pod부터 종합 프로젝트까지 차례로 배웁니다. 짐작하고, 고치고, 다시 재고, 말로 설명합니다. |
| 🐱 **배움터** | **레슨 32개.** Pod를 지우고, 노드를 고장 내고, 터미널에 `kubectl`을 직접 칩니다. 일곱 장을 차례로 따라가면 됩니다. |
| 🔧 **고장 수리소** | **사건 20개.** 증상을 보고 원인을 찾아 고칩니다. 할 때마다 이름과 원인이 바뀝니다. |
| 🎓 **CKA 연습장** | **문제 22개와 모의시험.** 클러스터의 상태로 채점하고 풀이와 약한 영역을 알려 줍니다. |
| 🩺 **관리 화면** | 진단 센터, 네트워크, 관계도, 권한 조회, YAML 적용까지. 샘플 데이터로 바로 둘러볼 수 있습니다. |

> 처음이라면 이 순서를 권합니다: 첫 화면의 **3분 길잡이** → 정규 수업의 첫 수업(Pod와 소유 관계) → 배움터 1장 → 고장 수리소의 쉬운 사건.

> [!IMPORTANT]
> **배우는 곳은 진짜 쿠버네티스와 견주었고, 관리 화면은 아직입니다.**
> - **연습용 클러스터**(터미널 레슨, 고장 수리소, CKA 연습장): 같은 질문 330개를 [kind](https://kind.sigs.k8s.io)로 띄운 Kubernetes v1.38.0에 넣어 견주고 다른 것을 고쳤습니다. 일부러 단순하게 둔 것은 화면에 적혀 있습니다. [어떻게 견주었나](docs/REAL_CLUSTER.md)
> - **관리 화면을 진짜 클러스터에 연결하는 것**은 아직 확인하지 않았습니다. 이 README의 화면은 모두 샘플 모드(KAC에 들어 있는 가짜 API 서버)나 연습용 클러스터입니다. 1.0에서 확인합니다.
> - kind는 진짜 쿠버네티스지만, **회사의 운영 클러스터나 클라우드는 아닙니다.**

학생과 함께 하는 수업도 아직 해 보지 않았습니다. 무엇을 확인했는지는 [검증 범위](#-검증-범위)에, 남은 일은 [로드맵](PROJECT_STATUS.md#로드맵)에 있습니다.

---

<div align="center">

![HackNyang KAC와 고양이 Cube](docs/images/kac.svg)

**“이 Service로 보낸 요청은 어느 Pod에 도착할까?”**

![mode](https://img.shields.io/badge/mode-샘플%20데이터-7B45E6)
![lessons](https://img.shields.io/badge/레슨-32개-6B35D6)
![course](https://img.shields.io/badge/정규%20수업-7개-6B35D6)
![repair](https://img.shields.io/badge/고장%20수리소-사건%2020개-6B35D6)
![cka](https://img.shields.io/badge/CKA%20연습장-문제%2022개-6B35D6)
![node](https://img.shields.io/badge/Node.js-%E2%89%A522.18-5FA04E)
![practice](https://img.shields.io/badge/연습용%20클러스터-kind%20v1.38과%20대조-5FA04E)
![cluster](https://img.shields.io/badge/관리%20화면%20실클러스터%20검증-예정-lightgrey)

[지도](#️-클러스터-지도와-요청-따라가기) · [배움터](#-배움터) · [고장 수리소](#-고장-수리소) · [CKA 연습장](#-cka-연습장) · [실험실](#-세-가지-실험실) · [관리 화면](#-샘플-데이터로-보는-관리-화면) · [검증 범위](#-검증-범위) · [업데이트](#-이미-쓰고-있다면-업데이트)

</div>

## 🗺️ 클러스터 지도와 요청 따라가기

![노드, Pod, Service가 한눈에 보이는 첫 화면의 클러스터 지도](docs/screenshots/map.png)

KAC를 켜면 처음 나오는 화면입니다. 오른쪽에는 진단이 찾은 문제가 나옵니다.

![샘플 db-0에서 web Service까지의 경로와 각 단계의 판정 근거](docs/screenshots/topology-trace.png)

샘플 클러스터는 컨트롤 플레인 1대와 워커 3대입니다. 메뉴의 **고치기 → 요청 따라가기**에서 출발 Pod `db-0`, 대상 Service `web`을 고르고 **따라가기**를 눌러 보세요.

1. **DNS 질의** — `web` → `web.kac-demo.svc.cluster.local`을 CoreDNS에 묻습니다.
2. **ClusterIP 응답** — 어떤 NIC에도 없는 가상 IP를 받습니다.
3. **Service 규칙(DNAT)** — kube-proxy 규칙이 Ready 엔드포인트 중 하나로 목적지를 바꿉니다.
4. **전달** — 같은 노드면 veth/브리지로, 다른 노드면 CNI를 거쳐 Pod에 닿습니다.

각 단계에는 **관찰**(API에서 읽은 값) · **파생**(KAC가 계산한 값) · **개념**(설명용 도식) 표시가 붙어 있어, 무엇이 실제 데이터이고 무엇이 예측인지 구분할 수 있습니다.

> 경로와 허용 여부는 리소스 명세로 **예측**한 결과입니다. 실제 패킷 전달은 클러스터의 CNI와 데이터 경로에 따라 달라질 수 있습니다.

---

## 🐱 배움터

### Cube 정규 수업 · 처음 배우는 순서

배움터 맨 위에 있는 수업 일곱 개입니다. 0.9.0에서 들어왔습니다. 모두 **브라우저 안의 연습용 클러스터**에서 돕니다.

| | 수업 | 묻는 것 |
| --- | --- | --- |
| 1 | Pod와 소유 관계 | 삭제한 Pod가 다시 생기는 이유는 무엇일까? |
| 2 | Service 첫 진단 | Pod가 Running인데 왜 Service로 접속할 수 없을까? |
| 3 | Service 경로와 재평가 | 같은 연결 거절이라도 막힌 곳이 다를까요? |
| 4 | 배포와 복구 | 요청은 성공하는데 새 배포가 왜 멈췄을까? |
| 5 | 자원과 저장소 | Pod에 필요한 자원과 남겨야 할 데이터는 무엇일까? |
| 6 | 운영과 권한 | 누가 어디까지 접근할 수 있어야 할까? |
| 7 | 종합 프로젝트 | 전시 카탈로그를 복구하고 기록을 지킬 수 있을까? |

여럿이 쓰는 PC라면 수업이 끝난 뒤 배움터의 **모두 초기화**를 누르세요. 다음 학생이 처음부터 시작합니다. 강사는 [수업 시작 안내](docs/education/README.md)와 [지도안](docs/education/INSTRUCTOR_GUIDE.md)부터 보세요. 학생과 하는 수업은 아직 해 보지 않았습니다.

### 레슨 32개

레슨 32개가 일곱 장의 길로 이어집니다. 읽기만 하는 레슨은 없습니다. 정해진 명령을 쳤는지가 아니라 **클러스터가 그렇게 됐는지**를 보고 다음으로 넘어갑니다. 진행은 이 브라우저에만 저장되고 밖으로 나가지 않습니다.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/lesson-terminal.png" alt="지도와 터미널, 고른 Pod의 자세한 내용이 함께 있는 Probe 레슨"></td>
<td width="50%"><img src="docs/screenshots/lesson-rolling-update.png" alt="롤링 업데이트 레슨을 한 단계씩 진행하는 화면"></td>
</tr>
<tr>
<td><b>터미널 레슨 (20개)</b><br><code>kubectl</code>, <code>helm</code>, 파일 편집, 노드 접속까지 직접 칩니다. 친 결과가 위의 지도에서 바로 움직입니다.</td>
<td><b>단추 레슨 (12개)</b><br>시간을 한 단계씩 멈추며 컨트롤러가 하는 일을 봅니다. 터미널이 낯설어도 됩니다.</td>
</tr>
</table>

새 레슨에는 확인 문제, 흔한 오해, 한 장 요약, 공식 문서 링크와 기준 버전(v1.38)이 있습니다. 강사는 **발표 모드**(큰 글씨)와 진행 기록 내보내기(CSV, JSON)를 쓸 수 있습니다.

---

## 🔧 고장 수리소

![고친 뒤 등급과 되돌아보기가 나온 고장 수리소](docs/screenshots/repair.png)

작은 가게의 클러스터가 망가진 채로 옵니다. 증상을 듣고, 이벤트와 로그와 지도에서 증거를 모으고, 원인을 짐작하고, 고칩니다. **어떤 방법으로 고쳐도 가게가 다시 돌면 됩니다.** 걸린 시간, 쓴 힌트, 상관없이 건드린 것으로 S부터 C까지 등급이 나오고, 실무에서 찾는 명령과 다시 안 생기게 하는 방법을 되돌아봅니다.

---

## 🎓 CKA 연습장

![왼쪽에 문제, 오른쪽에 터미널이 있는 CKA 연습장](docs/screenshots/cka.png)

직접 새로 쓴 문제 22개를 명령이나 YAML로 풉니다. 영역의 비율은 [CNCF 공개 커리큘럼](https://github.com/cncf/curriculum)을 따랐습니다. 틀린 항목마다 지금 어떤 상태인지 말해 주고, 연습장이 모르는 명령은 틀렸다고 하지 않고 지원하지 않는다고 알립니다. 모의시험은 120분(16문제)과 50분(7문제)이 있습니다.

> 실제 시험 문제가 아니며, 여기의 점수가 합격을 뜻하지는 않습니다. 배움터의 터미널, 고장 수리소, CKA 연습장은 모두 **브라우저 안의 연습용 클러스터**에서 돕니다. 채점은 맞는 답 93개, 비슷하지만 틀린 답 185개, 아무것도 안 한 22개로 시험했습니다. 실제와 다른 점은 화면에 적어 두었습니다.

---

## 🧪 세 가지 실험실

실험실은 실제 쿠버네티스 객체 형식(YAML)을 KAC의 평가 코드로 판정합니다. **클러스터에는 아무것도 적용되지 않습니다.**

| NetworkPolicy | RBAC | Storage |
| --- | --- | --- |
| [![NetworkPolicy 실험실 연결 그래프](docs/screenshots/lab-netpol.png)](docs/screenshots/lab-netpol.png) | [![RBAC 실험실의 권한 판정](docs/screenshots/lab-rbac.png)](docs/screenshots/lab-rbac.png) | [![Storage 실험실의 볼륨 바인딩](docs/screenshots/lab-storage.png)](docs/screenshots/lab-storage.png) |
| 기본 차단 정책을 적용한 뒤 DNS와 앱 통신을 차례로 허용합니다. YAML 한 줄이 어떤 연결을 바꿨는지 그래프와 판정 이유로 확인합니다. | Role과 RoleBinding을 붙이며 같은 계정의 요청이 허용·거부되는 이유를 비교합니다. `kubectl auth can-i` 형태로 직접 물어볼 수도 있습니다. | PVC와 Pod를 만들고 볼륨이 바인딩되는 시점을 관찰합니다. 회수 정책 Delete와 Retain에 따라 데이터 수명이 어떻게 달라지는지 비교합니다. |

---

## 🩺 샘플 데이터로 보는 관리 화면

배움터에서 익힌 개념을 관리 화면에서 다시 확인할 수 있습니다. 아래 화면도 모두 **샘플 데이터**입니다.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/overview.png" alt="클러스터 개요와 준비 상태 점검"></td>
<td width="50%"><img src="docs/screenshots/diagnose.png" alt="진단 센터의 확정 원인 카드"></td>
</tr>
<tr>
<td><b>클러스터 개요</b> — 버전, 노드, CNI, Control Plane 상태를 읽기 전용으로 점검합니다.</td>
<td><b>진단 센터</b> — 롤아웃 정체, PVC Pending 같은 문제의 확정 원인과 근거, 다음에 실행할 kubectl 명령을 정리합니다.</td>
</tr>
<tr>
<td><img src="docs/screenshots/network.png" alt="네트워크 3계층에서 web Service의 엔드포인트 Pod가 강조된 화면"></td>
<td><img src="docs/screenshots/deployment-detail.png" alt="Deployment web 상세와 롤아웃 이력"></td>
</tr>
<tr>
<td><b>네트워크 3계층</b> — Node·Pod·Service 네트워크를 나눠 보여 주고, Service를 고르면 엔드포인트 Pod가 강조됩니다.</td>
<td><b>리소스 상세</b> — Deployment의 롤아웃 이력, ReplicaSet, 이벤트를 한 화면에서 봅니다.</td>
</tr>
<tr>
<td><img src="docs/screenshots/graph.png" alt="관계도 탐색에서 Service web을 시작점으로 Ingress, EndpointSlice, Pod가 연결된 화면"></td>
<td><img src="docs/screenshots/access.png" alt="권한 조회 화면의 RBAC 관계도"></td>
</tr>
<tr>
<td><b>관계도 탐색</b> — ownerReferences·selector 등 실제 API 필드로 리소스 사이의 연결을 따라갑니다.</td>
<td><b>권한 조회</b> — 주체 → 바인딩 → 역할로 이어지는 RBAC 관계도를 그립니다.</td>
</tr>
</table>

---

## 🔌 기존 클러스터에 연결하기 (실험적)

> [!WARNING]
> 실클러스터 연결은 아직 검증되지 않았습니다. 학습용이라면 샘플 모드를 먼저 사용하세요.

빌드 후 관리용 컴퓨터에서 kubeconfig 경로를 지정해 실행합니다. KAC는 **읽기 전용 모드**로 시작하며, 기본적으로 루프백 주소(`127.0.0.1`)에서만 접속을 받습니다. 접속 주소의 토큰은 다른 사람과 공유하지 마세요.

```bash
KAC_KUBECONFIG="$HOME/.kube/kac-config" npm start
```

`KAC_KUBECONFIG`가 없으면 `KUBECONFIG`, 그다음 `~/.kube/config`를 읽습니다. `KUBECONFIG`처럼 파일 여러 개를 `:`로 이어 쓸 수 있고, kubeconfig는 읽기만 합니다.

---

## ✅ 검증 범위

| 구분 | 상태 |
| --- | --- |
| 단위·API 테스트 | ✅ **816개** 통과, 1개 건너뜀 (v0.9.0) |
| 샘플 모드 화면 검사 | ✅ **88개** 통과 (v0.9.0, Chromium, 디자인 네 가지) |
| 모의 API 서버 동선 검사 | ✅ **78개** 통과 (v0.9.0, Chromium, 디자인 네 가지) |
| 샘플 모드 로그인 검사 | ✅ **6개** 통과 (v0.9.0, Chromium) |
| 정규 수업 화면 검사 | ✅ 일곱 수업, 기록과 초기화, 관찰지의 A4 인쇄 모양 통과 (v0.9.0, Chromium). 학생과 하는 수업, 종이에 인쇄하기는 **NOT RUN** |
| 장애를 섞은 무작위 이야기 | ✅ **21,405개**에서 [규칙](docs/RULES.md)을 깬 것 0개 (v0.8.0) |
| 연습용 클러스터와 kind v1.38.0 | ✅ 질문 **330개**. 상태가 다른 것은 72개에서 **5개**(모두 화면에 적은 차이)로, 성공·실패가 다른 것은 20개에서 **0개**로 줄었음 (v0.8.0) |
| 레슨·사건·CKA 풀이를 kind에서 | 🔶 레슨 20/20, 사건 20/20, CKA 21/21. 단추 레슨 12개와 업그레이드 문제는 **NOT RUN** |
| 진단을 kind의 고장으로 채점 | ✅ 원인 66개 가운데 66개, 없는 고장을 말한 것 0개 |
| 실제 API Server의 인증·인가 | ⏳ 실클러스터 검증 예정 |
| CNI의 NetworkPolicy 집행 | ⏳ 실클러스터 검증 예정 |
| CSI의 볼륨 처리 | ⏳ 실클러스터 검증 예정 |
| Pod exec · port-forward | ⏳ 실클러스터 검증 예정 |

표의 마지막 네 줄은 KAC의 **관리 화면**을 진짜 클러스터에 연결해야 볼 수 있는 것이라 아직입니다. 1.0에서 합니다. kind에서 견준 것의 자세한 표는 [진짜 쿠버네티스와 견주기](docs/REAL_CLUSTER.md)에 있습니다.

0.9.0의 화면·동선 검사는 라이브러리를 고친 판으로 올리기 전에 돌렸습니다. 올린 뒤에는 단위·API 테스트 전체, 기본 디자인의 동선, 로그인 검사를 다시 돌렸습니다. 0.8.0에서 화면이 뜨는 속도는 빨라졌다고 말할 만큼 달라지지 않았습니다. [기능별 검증 기록](docs/VERIFICATION.md)

---

## 🔐 이미 쓰고 있다면: 업데이트

KAC를 끄고, 받은 폴더에서 아래를 실행한 뒤 다시 켭니다.

```bash
git fetch --tags && git checkout v0.9.0
npm ci && npm run build
```

- **0.9.0으로 업데이트하고, 화면을 다시 빌드한 뒤 새 접속 주소로 로그인하세요.** 0.8.0에서 온다면 정규 수업이 더해지고 라이브러리 두 개가 고친 판으로 오릅니다. 하던 진행은 그대로입니다. 0.7.1에서 온다면 0.8.0에서 고친 바꾸기의 약점 4개도 함께 받습니다. 0.7.0이나 그 전에서 온다면 0.7.1에서 고친 14개도 함께 받습니다. 접속 주소는 이제 **켤 때마다 바뀝니다.** 예전 주소를 즐겨찾기했거나 스크립트에 토큰을 적어 두었다면 고쳐야 합니다. [올린 뒤에 할 일](CHANGELOG.md#이-버전으로-올린-뒤에-할-일)
- 0.1.0 때 `deploy/rbac/kac-readonly.yaml`을 클러스터에 적용했다면 **다시 적용하고 토큰을 새로 발급하세요.** 그 계정은 읽기 전용이 아니었습니다. [v0.2.0에서 할 일](CHANGELOG.md#업데이트-뒤에-할-일-2)
- 무엇이 문제였고 어떻게 고쳤는지는 [보안 점검 기록](docs/SECURITY_LESSONS.md)에 있습니다.

---

## 📚 더 읽을거리

| 알고 싶은 것 | 문서 |
| --- | --- |
| 지금 상태와 앞으로 할 일 | [PROJECT_STATUS와 로드맵](PROJECT_STATUS.md#로드맵) |
| 무엇을 왜 만들었고 무엇이 잘못됐나 | [개발 기록](docs/DEVELOPMENT_LOG.md) |
| 버전마다 바뀐 점 | [CHANGELOG](CHANGELOG.md) |
| 수업을 여는 법과 지도안 | [수업 시작 안내](docs/education/README.md) · [강사 지도안](docs/education/INSTRUCTOR_GUIDE.md) · [과정과 출처](docs/education/CURRICULUM.md) |
| 무엇을 어떻게 시험했나 | [기능별 검증 기록](docs/VERIFICATION.md) · [진짜 쿠버네티스와 견주기](docs/REAL_CLUSTER.md) · [성능 기록](docs/PERFORMANCE.md) |
| 아직 확인하지 않은 것 | [직접 확인할 항목](docs/TO_VERIFY.md) |
| 약점을 어떻게 찾고 고쳤나 | [보안 점검 기록](docs/SECURITY_LESSONS.md) |
| 왜 이렇게 설계했나 | [설계 결정 기록(ADR)](docs/adr/) |

---

## 📄 라이선스

KAC의 코드는 [Apache License 2.0](LICENSE)입니다. 함께 들어 있는 글꼴, 아이콘, 화면 바탕(HSF)과 라이브러리의 라이선스는 [NOTICE](NOTICE)에, 큐브 그림의 출처는 [그림의 출처](docs/brand/PROVENANCE.md)에 있습니다.

---

<div align="center">

<sub>스크린샷은 <code>npm run sample</code> 실행 화면(1440×900)입니다. 배움터 첫 화면은 v0.9.0, 나머지는 v0.7.1 때 찍었습니다 · <a href="docs/screenshots/">docs/screenshots/</a></sub><br>
<sub>Kubernetes는 The Linux Foundation의 상표입니다.</sub>

</div>
