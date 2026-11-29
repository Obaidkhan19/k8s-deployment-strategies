#!/usr/bin/env bash
 
set -euo pipefail

NS="${1:?usage: $0 <namespace> [refresh-seconds]}"
EVERY="${2:-1}"

RESOURCES="deploy,rs"
if kubectl get crd rollouts.argoproj.io >/dev/null 2>&1; then RESOURCES="rollout,deploy,rs"; fi

while true; do
  out="$(
    echo "namespace: $NS      $(date +%H:%M:%S)      (Ctrl+C to stop)"
    echo
    kubectl get "$RESOURCES" -n "$NS" -o wide 2>&1
    echo
    kubectl get pods -n "$NS" -o wide -L app,track,slot 2>&1
    echo
    echo "Service endpoints (pods that receive traffic):"
    kubectl get endpointslices -n "$NS" 2>&1
  )"
  printf '\033[H\033[2J%s\n' "$out"
  sleep "$EVERY"
done
