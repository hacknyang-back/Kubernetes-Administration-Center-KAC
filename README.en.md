# HackNyang KAC · Cube

**Diagnose a Kubernetes fault in a practice cluster and check your fix.**

[Download v0.9.0](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/tag/v0.9.0)　·　Node.js ≥22.18 · Web　·　[한국어](README.md)

**Quick start**　Extract the source and run npm ci, npm run build and npm run sample in sequence.

New in 0.9.0: a regular course of seven lessons (in Korean) — Pods and ownership, first Service diagnosis, Service paths, rollout and recovery, resources and storage, operations and permissions, and a final project. It is at the top of the learning page and runs in the practice cluster in your browser. It has not been tried with students yet.

In sample mode, trace a Pod and its service path. Compare your predicted final state with the grader.

<p align="center"><img src="docs/screenshots/learn-hub.png" width="620" alt="HackNyang KAC · Cube — Diagnose a Kubernetes fault in a practice cluster and check your fix."></p>

<details>
<summary><strong>Files and SHA-256</strong></summary>

#### [v0.9.0](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/tag/v0.9.0) · 2027-01-02 UTC

- [kac-v0.9.0-source.tar.gz](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/download/v0.9.0/kac-v0.9.0-source.tar.gz)  
  SHA-256: see the `SHA256SUMS` file below.

[kac-v0.9.0-files.sha256](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/download/v0.9.0/kac-v0.9.0-files.sha256) · [SHA256SUMS](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/releases/download/v0.9.0/SHA256SUMS)

Before launch, compare your file’s SHA-256 with the matching value above.

</details>

<details>
<summary><strong>Test results, limitations and development history</strong></summary>

Against Kubernetes 1.38, command mismatches fell from 20 to zero. Five final-state differences remain, down from 72. Rendering speed showed no clear gain.

[Setup & usage](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/blob/6cb8c175eddbce3bf2fbdc2ac0000035ecde9769/README.md) · [Tests](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/blob/6cb8c175eddbce3bf2fbdc2ac0000035ecde9769/docs/VERIFICATION.md) · [History](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/blob/6cb8c175eddbce3bf2fbdc2ac0000035ecde9769/CHANGELOG.md) · [Roadmap & gaps](https://github.com/hacknyang-back/Kubernetes-Administration-Center-KAC/blob/6cb8c175eddbce3bf2fbdc2ac0000035ecde9769/docs/TO_VERIFY.md)

</details>
