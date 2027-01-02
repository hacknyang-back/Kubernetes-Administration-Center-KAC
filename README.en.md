# HackNyang KAC · Cube

**Learn Kubernetes by breaking and repairing a practice cluster inside your browser.**

[⬇️ Get v0.9.0](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/tag/v0.9.0) · [🚀 Install and open](#-install-and-open) · [🧭 Roadmap (Korean)](PROJECT_STATUS.md#로드맵) · [📓 Development log (Korean)](docs/DEVELOPMENT_LOG.md) · [한국어](README.md)

<p align="center"><img src="docs/screenshots/learn-hub.png" width="760" alt="The learning page of KAC v0.9.0: seven cards of the regular course at the top, and lessons in seven chapters below"></p>

<p align="center"><sub>The learning page in v0.9.0. Open it with the first icon in the left menu.</sub></p>

Kubernetes runs apps across several computers and brings them back when one dies. KAC lets you watch that and try it yourself **without a real cluster**. The cat **Cube** guides you. The screens, lessons and most documents are in Korean.

> **Not checked yet:** the learning screens are ready to use. The **admin screens**, which can connect to a real cluster, have only been checked with sample data. [Details](#-what-has-been-checked)

## 🚀 Install and open

You need Git, a web browser and [Node.js](https://nodejs.org) **22.18 or later** (npm comes with it). No cluster, kubectl or AI tool is needed. Check your version with `node -v`.

**1. Enter these lines in a terminal, one at a time.**

```bash
git clone --branch v0.9.0 https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC.git
cd Kubernetes-Administration-Center-KAC
npm ci          # install the libraries
npm run build   # build the web screens
npm run sample  # start with sample data
```

A note about `detached HEAD` is fine. It means you have exactly 0.9.0.

**2. Copy the whole address from the terminal into a browser on the same computer.** Keep the terminal open.

```text
접속 주소 (토큰 포함): http://127.0.0.1:8003/auth?token=a-long-string-appears-here
```

**3. When the cluster map appears, it works.** Follow the three-minute guide, then open the first icon on the left and start the first card of the regular course. Press `Ctrl+C` in the terminal to stop.

> v0.9.0 was checked on Ubuntu 22.04 with Node.js 26.15 and Chromium. There is no record yet of a check on Windows, macOS, Firefox or Safari.

<details>
<summary>💡 If you get stuck</summary>

- **Port 8003 is in use** → choose another one: `KAC_PORT=8014 npm run sample` (Linux and macOS shells).
- **KAC asks for an access token** → open the whole address from the terminal, not just `127.0.0.1:8003`. The address is **new at every start**, and the old one stops working.
- **Listening on another address** → set `KAC_HOST`. With anything but a loopback address, other people on your network can reach KAC, and the token travels over plain HTTP.

</details>

<details>
<summary>📦 Download without Git · check the SHA-256</summary>

The [v0.9.0 release](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/tag/v0.9.0) (2027-01-03, Korean time) has three files.

| File | What it is | SHA-256 |
| --- | --- | --- |
| [kac-v0.9.0-source.tar.gz](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/download/v0.9.0/kac-v0.9.0-source.tar.gz) | The source | `fce7aeb2e98a28c8fca289dcfc47ac3dec167adca46c2209c326ea4317714dcd` |
| [kac-v0.9.0-files.sha256](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/download/v0.9.0/kac-v0.9.0-files.sha256) | SHA-256 of every file in the archive | `eb9be7cbafecfec36ad67d93e9f5e0458670380c2f3851288141797482d25214` |
| [SHA256SUMS](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/download/v0.9.0/SHA256SUMS) | SHA-256 of the two files above | |

Put the source and `SHA256SUMS` in one folder, then check and extract (Linux commands). You should see `OK`.

```bash
sha256sum -c --ignore-missing SHA256SUMS
tar xzf kac-v0.9.0-source.tar.gz
cd kac-v0.9.0
```

Continue with `npm ci` above. A SHA-256 shows that a file is not damaged or changed. It is not a signature.

</details>

## 🆕 Better in 0.9.0

- **A regular course of seven lessons**, from Pods to a final project. You predict, repair, then measure again.
- **It tells you why an answer is wrong.** In the operations and permissions lesson, a table shows which value differs. A correct answer still passes if you made an extra Pod to look around.
- **It tells you when to start over.** In the first lesson and the final project, it says what changed when a round can no longer be passed.
- **Reset all** now clears the course records too, so the next student on a shared PC starts fresh.
- Two libraries with known weaknesses (`ws`, `minimatch`) were updated to fixed versions.

The lessons, repair shop, CKA room and your saved progress stay as they were. [Full changelog (Korean)](CHANGELOG.md)

Updating? Run `git fetch --tags && git checkout v0.9.0`, then `npm ci && npm run build`, and open the new address from the terminal. If you applied `deploy/rbac/kac-readonly.yaml` from 0.1.0 to a cluster, apply it again and issue a new token: that account was not read-only.

## ✨ At a glance

| | What you can do |
| --- | --- |
| 🗺️ **Cluster map** | See nodes, Pods and Services where they are, with the problems found on them. |
| 🎒 **Regular course** | **7 lessons**, in order: Pods and ownership, first Service diagnosis, Service paths, rollout and recovery, resources and storage, operations and permissions, final project. |
| 🐱 **Lessons** | **32 lessons** in seven chapters: 20 with a terminal, 12 with buttons. |
| 🔧 **Repair shop** | **20 cases.** Find the cause from the symptoms and fix it. |
| 🎓 **CKA room** | **22 problems** written for KAC and timed mock exams. They are not real exam questions, and a score here does not mean a pass. |
| 🩺 **Admin screens** | Diagnosis, network, relations, permissions and applying YAML, with sample data. |

More pictures are in the [Korean README](README.md#️-클러스터-지도와-요청-따라가기).

## ✅ What has been checked

| What | Result |
| --- | --- |
| Unit and API tests | **816** passed, 1 skipped (v0.9.0) |
| Browser tests (headless Chromium) | In each of four designs, **88** screen checks and **78** flow checks. Also **6** sign-in checks and the course screens (v0.9.0) |
| Practice cluster against Kubernetes v1.38.0 on kind | **330** questions. Five end states differ, all simplified on purpose and explained on screen. No command differs in success or failure (v0.8.0) |
| Written solutions run on kind | Lessons 20/20, repair cases 20/20, CKA 21/21. The 12 button lessons and the upgrade problem were **not run** (v0.8.0) |
| Admin screens connected to a real cluster | ⏳ **Not checked.** Planned for 1.0 |
| Lessons with real students | ⏳ **Not tried yet** |

The v0.9.0 screen and flow checks ran before the two libraries were updated. After that, all unit and API tests, the flows in the default design and the sign-in checks ran again.

kind is real Kubernetes, but it is not a company's production cluster or a cloud. Connecting KAC to your own cluster is experimental. It starts in read-only mode.

Details (Korean): [test records](docs/VERIFICATION.md) · [comparison with real Kubernetes](docs/REAL_CLUSTER.md) · [still to check](docs/TO_VERIFY.md) · [security lessons](docs/SECURITY_LESSONS.md)

## 📄 License

KAC's code is under the [Apache License 2.0](LICENSE). Fonts, icons, libraries and other parts are listed in [NOTICE](NOTICE). Kubernetes is a trademark of The Linux Foundation.
