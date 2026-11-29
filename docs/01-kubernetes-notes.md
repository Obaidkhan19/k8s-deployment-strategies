# Kubernetes - Clear Notes

## 1. What is Kubernetes?

Kubernetes (K8s) is a **container orchestration platform**. Main responsibilities:

- **Auto-healing:** restarts failed containers (and reschedules pods of dead nodes).
- **Auto-scaling:** increases or decreases replicas based on demand.
- **Container management:** manages container deployment and lifecycle.
- **Load balancing:** distributes traffic across Pods.

## 2. Architecture / resources

| Component | Responsibility |
|---|---|
| **Pod** | Runs one or more containers. Smallest deployable unit. Pods are disposable: their IPs change. |
| **Deployment** | Defines desired state: replicas, container image, ports and update strategy. Manages ReplicaSets, which manage Pods. |
| **Service** | Stable network address and load balancing for a set of Pods (chosen by label selector). |
| **Ingress** | Routes external HTTP/HTTPS traffic to Services (host / path rules). |
| **Namespace** | Logically separates resources within a cluster. |

Basic flow:

```
Namespace -> Deployment -> ReplicaSet -> Pods -> Service -> Ingress -> user
```

Worth knowing early: a **ReplicaSet** is the object that really keeps N identical pods alive. Every new pod template
(for example a new image) creates a **new ReplicaSet**. Deployment strategies are different ways of moving pods
from the old ReplicaSet to the new one. That is what you see in `./scripts/watch.sh`.

## 3. Deployment strategies

Purpose: update an application from an old version (v1) to a new version (v2).

| # | Strategy | How it works | Downtime | Production | In this repo |
|---|---|---|---|---|---|
| 1 | **Recreate** | Delete old Pods, then create new Pods. | Yes | Generally no | `strategies/01-recreate` |
| 2 | **Rolling Update** | Gradually create new Pods and remove old Pods. | Usually no | Yes | `strategies/02-rolling-update` |
| 3 | **Blue-Green** | Run old and new environments; test new, then switch all traffic to new. | No* | Yes | `strategies/03-blue-green` |
| 4 | **Canary** | Send a small percentage of traffic to v2, then gradually increase it. | No* | Yes | `strategies/04-canary` |
| 5 | **Progressive Delivery** | Gradually release and evaluate new versions, often using Argo Rollouts. | No* | Yes | `strategies/05-progressive-delivery` |
| 6 | **A/B Testing** | Send different user groups to different versions to compare results. | No* | Yes | not implemented |
| 7 | **Shadow** | Copy production traffic to the new version without affecting user responses. | No* | Yes | not implemented |

\* Assumes the setup is configured correctly (probes, graceful shutdown, capacity). Failures or misconfiguration can still cause downtime.

## 4. Important differences

- **Rolling Update:** gradually replaces old Pods with new Pods.
- **Blue-Green:** switches all traffic from the old environment to the new environment.
- **Canary:** gradually shifts a percentage of traffic to the new version.
- **Progressive Delivery:** automated, controlled rollout with monitoring and possible rollback.
- **A/B Testing:** compares different versions based on user behavior or results.
- **Shadow:** tests the new version using copied real traffic without showing its responses to users.

Remember:

- Rolling Update = **gradual Pod replacement**.
- Blue-Green = **switch all traffic**.
- Canary = **gradual traffic shifting**.
- A/B Testing = **compare user experiences**.
- Shadow = **test without affecting users**.

## 5. Choosing a strategy

| Situation | Good choice |
|---|---|
| Dev / test environment, simplicity first | Recreate |
| v1 and v2 can NOT run at the same time (incompatible schema, singleton) | Recreate (or Blue-Green with a maintenance window) |
| Normal stateless service, no special needs | Rolling Update |
| You want to test the new version in the real cluster and need instant rollback | Blue-Green |
| High-traffic service, you want to limit the damage of a bad release | Canary |
| Many releases, want automation and automatic rollback | Progressive Delivery |

## 6. The two strategies not implemented (and what they need)

- **A/B testing** routes by *user attributes* (header, cookie, geography) so that different groups get different versions
  for a business experiment. It needs a layer-7 router (ingress-nginx `canary-by-header` / `canary-by-cookie`, Gateway API
  header matches, or a service mesh) and analytics to compare results. Canary asks "is v2 safe?"; A/B asks "is v2 better?".
- **Shadow** mirrors a copy of live requests to v2 and throws its responses away. It needs traffic mirroring
  (Istio `mirror`, nginx `mirror` directive, Envoy). Be careful with side effects: v2 must not write to production data
  or send emails twice.
