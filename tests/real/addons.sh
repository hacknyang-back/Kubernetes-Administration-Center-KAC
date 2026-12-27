#!/usr/bin/env bash
# What the lessons and the CKA problems need besides a bare cluster, pinned like the rest: metrics-server, the Gateway API, Traefik, a CSI driver that can grow and snapshot volumes, helm charts of the exercises.
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo 'only on GitHub Actions' >&2; exit 2; }
cd "$(dirname "$0")"; tmp=$(mktemp -d)
get() { curl -fsSL --retry 5 -o "$2" "$1"; echo "$3  $2" | sha256sum -c -; }
get https://github.com/kubernetes-sigs/metrics-server/releases/download/v0.9.2/components.yaml "$tmp/metrics.yaml" 2c8b89d78dadd8e0b73c8d00a684d5e5e067f622616ef0f6af9b0278638cf504
sed 's/- --metric-resolution=15s/&\n        - --kubelet-insecure-tls/' "$tmp/metrics.yaml" | kubectl apply -f -
get https://github.com/kubernetes-sigs/gateway-api/releases/download/v1.7.1/standard-install.yaml "$tmp/gateway.yaml" cf9ea2a1d53aec68bacc6cc47985cdd8143b6fb217ef6e6944693555acb67f54
kubectl apply --server-side -f "$tmp/gateway.yaml"
ip=$(kubectl get node kac-control-plane -o jsonpath='{.status.addresses[?(@.type=="InternalIP")].address}')
sed "s/NODE_IP/$ip/g" traefik.yaml | kubectl apply -f -
fetch() { git init -q "$2"; git -C "$2" fetch -q --depth 1 "https://github.com/$1" "$3"; git -C "$2" checkout -q FETCH_HEAD; }
fetch kubernetes-csi/external-snapshotter "$tmp/snap" 9aea5b81a82aa262567bb4345c1caf2510d026dc
kubectl kustomize "$tmp/snap/client/config/crd" | kubectl create -f -
kubectl -n kube-system kustomize "$tmp/snap/deploy/kubernetes/snapshot-controller" | kubectl create -f -
fetch kubernetes-csi/csi-driver-host-path "$tmp/csi" 6fab18ae4fc4f486193b618114eeb817d9929242
"$tmp/csi/deploy/kubernetes-latest/deploy.sh"
kubectl delete storageclass standard
kubectl apply -f - <<'EOF'
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata: { name: standard, annotations: { storageclass.kubernetes.io/is-default-class: "true" } }
provisioner: hostpath.csi.k8s.io
volumeBindingMode: WaitForFirstConsumer
allowVolumeExpansion: true
---
apiVersion: snapshot.storage.k8s.io/v1
kind: VolumeSnapshotClass
metadata: { name: kac-snap }
driver: hostpath.csi.k8s.io
deletionPolicy: Delete
EOF
kubectl -n kube-system rollout status deploy/metrics-server --timeout=180s; kubectl -n traefik rollout status deploy/traefik --timeout=180s
kubectl get pods -A -o wide; kubectl get storageclass,ingressclass,gatewayclass
