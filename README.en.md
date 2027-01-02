[한국어](README.md)　/　**HackNyang**　/　Stable release

# KAC · Cube · Node.js ≥22.18 · Web

**Diagnose a Kubernetes fault in a practice cluster and check your fix.**

In sample mode, trace a Pod and its service path. Compare your predicted final state with the grader.

[Setup & usage](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/blob/6cb8c175eddbce3bf2fbdc2ac0000035ecde9769/README.md) · [Tests](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/blob/6cb8c175eddbce3bf2fbdc2ac0000035ecde9769/docs/VERIFICATION.md) · [History](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/blob/6cb8c175eddbce3bf2fbdc2ac0000035ecde9769/CHANGELOG.md) · [Roadmap & gaps](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/blob/6cb8c175eddbce3bf2fbdc2ac0000035ecde9769/docs/TO_VERIFY.md)

<details open>
<summary>View screenshot · KAC · Cube · v0.8.0</summary>

![KAC · Cube — Diagnose a Kubernetes fault in a practice cluster and check your fix.](docs/screenshots/learn-hub.png)

</details>

### Install & download

Extract the source and run npm ci, npm run build and npm run sample in sequence.

#### [v0.8.0](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/tag/v0.8.0) · 2026-12-27 UTC

- [kac-v0.8.0-source.tar.gz](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/download/v0.8.0/kac-v0.8.0-source.tar.gz)  
  SHA-256 `4aa366cf79d6a82afafff5947316e99ff2977708c5e1b87acd476bd0be770706`

[kac-v0.8.0-files.sha256](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/download/v0.8.0/kac-v0.8.0-files.sha256) · [SHA256SUMS](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/download/v0.8.0/SHA256SUMS)

Before opening a file, compare its SHA-256 with the GitHub release digest above.

### Evidence & limits

Against Kubernetes 1.38, command mismatches fell from 20 to zero. Five final-state differences remain, down from 72. Rendering speed showed no clear gain.

The links above document the specified release. The default branch may also describe other versions.
