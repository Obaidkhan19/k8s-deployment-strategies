#!/usr/bin/env bash 
set -euo pipefail

kubectl create namespace argo-rollouts --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -n argo-rollouts -f https://github.com/argoproj/argo-rollouts/releases/latest/download/install.yaml
kubectl rollout status deployment/argo-rollouts -n argo-rollouts --timeout=180s

cat <<'EOF'

Controller installed.

Optional but very useful: the kubectl plugin (live tree view + dashboard)
  macOS : brew install argoproj/tap/kubectl-argo-rollouts
  Linux : curl -LO https://github.com/argoproj/argo-rollouts/releases/latest/download/kubectl-argo-rollouts-linux-amd64
          chmod +x kubectl-argo-rollouts-linux-amd64 && sudo mv kubectl-argo-rollouts-linux-amd64 /usr/local/bin/kubectl-argo-rollouts
  Check : kubectl argo rollouts version
EOF
