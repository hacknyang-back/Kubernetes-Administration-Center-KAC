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
# the script of the driver downloads these without looking at errors: a refused download became "malformed YAML"
csi=https://raw.githubusercontent.com/kubernetes-csi
get $csi/external-provisioner/v6.4.0/deploy/kubernetes/rbac.yaml "$tmp/provisioner.yaml" 0ee8427b746a1d3b695705b74c2d7fb165121110b1a10c0b6e204918d93e814f
get $csi/external-attacher/v4.13.0/deploy/kubernetes/rbac.yaml "$tmp/attacher.yaml" 3a38b5198b0496927c0ce26c63e71d43e2263e2dbbb93a83acdec71d7c90a766
get $csi/external-snapshotter/v8.7.0/deploy/kubernetes/csi-snapshotter/rbac-csi-snapshotter.yaml "$tmp/snapshotter.yaml" de67f66412f17fab9868494f657fed4319d4c13777b921045afc04100bdc9c98
get $csi/external-resizer/v2.3.0/deploy/kubernetes/rbac.yaml "$tmp/resizer.yaml" 3615af0d007d51e02e53cd6f7415ff7b418c3a21d33bb6ce506639223619cd82
CSI_PROVISIONER_RBAC="$tmp/provisioner.yaml" CSI_ATTACHER_RBAC="$tmp/attacher.yaml" CSI_SNAPSHOTTER_RBAC="$tmp/snapshotter.yaml" CSI_RESIZER_RBAC="$tmp/resizer.yaml" "$tmp/csi/deploy/kubernetes-latest/deploy.sh"
# the third worker comes and goes with the scenes, and one lesson drains a worker: what the add-ons need stays on nodes that stay
kubectl -n default patch sts csi-hostpathplugin -p '{"spec":{"template":{"spec":{"nodeSelector":{"kubernetes.io/hostname":"kac-worker"}}}}}'
kubectl -n kube-system patch deploy metrics-server -p '{"spec":{"template":{"spec":{"nodeSelector":{"kubernetes.io/hostname":"kac-control-plane"},"tolerations":[{"operator":"Exists"}]}}}}'
kubectl -n default rollout status sts/csi-hostpathplugin --timeout=180s
kubectl delete storageclass standard
kubectl apply -f - <<'EOF'
apiVersion: storage.k8s.io/v1
kind: StorageClass
metadata: { name: standard, annotations: { storageclass.kubernetes.io/is-default-class: "true" } }
provisioner: hostpath.csi.k8s.io
volumeBindingMode: WaitForFirstConsumer
allowVolumeExpansion: true
allowedTopologies: [{ matchLabelExpressions: [{ key: topology.hostpath.csi/node, values: [kac-worker] }] }]
---
apiVersion: snapshot.storage.k8s.io/v1
kind: VolumeSnapshotClass
metadata: { name: kac-snap }
driver: hostpath.csi.k8s.io
deletionPolicy: Delete
EOF
# GitHub's own resolver does not answer for names without a dot and for the search domain of its machines. Any other resolver says that there is no such name, and so does this one.
kubectl -n kube-system get cm coredns -o json | python3 -c '
import json, sys
c = json.load(sys.stdin); f = c["data"]["Corefile"]; n = f.replace("    forward . ", "    template IN ANY . {\n       match \"^[^.]+[.]$\"\n       match \"[.]cloudapp[.]net[.]$\"\n       rcode NXDOMAIN\n       fallthrough\n    }\n    forward . ")
assert n != f; json.dump({"apiVersion": "v1", "kind": "ConfigMap", "metadata": {"name": "coredns", "namespace": "kube-system"}, "data": {"Corefile": n}}, sys.stdout)' | kubectl replace -f -
kubectl -n kube-system rollout restart deploy/coredns; kubectl -n kube-system rollout status deploy/coredns --timeout=180s
kubectl -n kube-system rollout status deploy/metrics-server --timeout=180s; kubectl -n traefik rollout status deploy/traefik --timeout=180s
kubectl get pods -A -o wide; kubectl get storageclass,ingressclass,gatewayclass
