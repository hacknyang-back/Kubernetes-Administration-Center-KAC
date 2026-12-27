#!/usr/bin/env bash
# Makes a throwaway real cluster with kind: one control plane and WORKERS workers, sized like the nodes of the practice cluster (2 CPUs and 3900Mi to give away).
# Only for a machine that is thrown away afterwards (GitHub Actions). It refuses to run anywhere else, so that nobody's own cluster is touched.
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo 'only on GitHub Actions: this makes and changes a cluster' >&2; exit 2; }
cd "$(dirname "$0")"; . ./versions.env
workers=${WORKERS:-2} tmp=$(mktemp -d) bin=/usr/local/bin
get() { curl -fsSL --retry 5 -o "$2" "$1"; echo "$3  $2" | sha256sum -c -; }
get "https://github.com/kubernetes-sigs/kind/releases/download/$KIND/kind-linux-amd64" "$tmp/kind" "$KIND_SHA256"
get "https://dl.k8s.io/release/$KUBE/bin/linux/amd64/kubectl" "$tmp/kubectl" "$KUBECTL_SHA256"
get "https://dl.k8s.io/release/$KUBE/kubernetes-server-linux-amd64.tar.gz" "$tmp/kubernetes-server-linux-amd64.tar.gz" "$KUBE_SHA256"
sudo install "$tmp/kind" "$tmp/kubectl" $bin
# kind publishes node images some weeks after a release of Kubernetes, so this one is built from the official release files
kind build node-image --type file "$tmp/kubernetes-server-linux-amd64.tar.gz" --image kac/node:"$KUBE"
rm -f "$tmp/kubernetes-server-linux-amd64.tar.gz"
cpu=$(( $(nproc) - 2 )) mem=$(( $(awk '/^MemTotal/ {print $2}' /proc/meminfo) - 3900 * 1024 ))
{
  printf 'kind: Cluster\napiVersion: kind.x-k8s.io/v1alpha4\nname: kac\nkubeadmConfigPatches:\n- |\n  kind: KubeletConfiguration\n  systemReserved: { cpu: "%s", memory: "%sKi" }\nnodes:\n- role: control-plane\n' "$cpu" "$mem"
  for _ in $(seq "$workers"); do printf -- '- role: worker\n'; done
} > "$tmp/kind.yaml"
cat "$tmp/kind.yaml"
kind create cluster --config "$tmp/kind.yaml" --image kac/node:"$KUBE" --wait 180s
names=(kac-worker kac-worker2 kac-worker3)
for i in $(seq 0 $((workers - 1))); do kubectl label node "${names[$i]}" "topology.kubernetes.io/zone=$([ $((i % 2)) = 0 ] && echo zone-a || echo zone-b)"; done
images=()
while read -r image digest; do docker pull -q "${image%:*}@$digest" && docker tag "${image%:*}@$digest" "$image" && images+=("$image"); done < <(cat images.txt ${MORE_IMAGES:-})
for x in shop-web:1.0 shop-web:1.1 shop-web:2.0 shop-api:1.4 shop-api:1.5 shop-api:1.6-leak shop-api:1.7-slow shop-worker:1.0 shop-worker:1.1 pod-watcher:1.0; do
  docker build -q --build-arg NAME="${x%:*}" --build-arg TAG="${x#*:}" -t "registry.kac.local/$x" image; images+=("registry.kac.local/$x")
done
kind load docker-image --name kac "${images[@]}"
kubectl version; kubectl get nodes -o wide
kubectl get nodes -o custom-columns='NAME:.metadata.name,CPU:.status.allocatable.cpu,MEMORY:.status.allocatable.memory,PODS:.status.allocatable.pods,TAINTS:.spec.taints'
