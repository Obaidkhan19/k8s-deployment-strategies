#!/usr/bin/env bash
# Create the local kind cluster (3 nodes) with the NodePort -> localhost mappings.
set -euo pipefail
cd "$(dirname "$0")/.."

for tool in docker kind kubectl; do
  command -v "$tool" >/dev/null || { echo "Missing tool: $tool (see README, section Prerequisites)"; exit 1; }
done

if kind get clusters 2>/dev/null | grep -qx strategies; then
  echo "Cluster 'strategies' already exists, nothing to do."
else
  kind create cluster --config cluster/kind-config.yaml
fi

kubectl cluster-info --context kind-strategies
kubectl get nodes
