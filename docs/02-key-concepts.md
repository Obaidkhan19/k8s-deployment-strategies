# Key concepts behind every deployment (the small points that matter)

## 1. Readiness vs liveness vs startup

| Probe | Question | If it fails |
|---|---|---|
| **readiness** | May this pod receive traffic right now? | Pod is removed from Service endpoints (not restarted) |
| **liveness** | Is the process stuck beyond repair? | Container is restarted |
| **startup** | Has a slow app finished booting? (not used here) | Liveness/readiness wait until it passes |

Rolling updates only move forward when new pods become **Ready**. Without a readiness probe, Kubernetes treats a pod
as ready the moment the container starts, and traffic hits an app that is still booting: a hidden downtime source.

A probe only knows what you let it check. Our `v3` passes both probes but fails real requests. Probes protect against
"does not start", not against "starts but is wrong". Canary and analysis exist for the second case.

## 2. What happens when a pod is deleted (graceful shutdown)

```
t=0   pod gets deletionTimestamp, state "Terminating"
      |-- (a) endpoint controller removes the pod from the Service endpoints  ... spreads to every node's kube-proxy
      |-- (b) kubelet runs the preStop hook (sleep 5)
t=5   preStop done -> kubelet sends SIGTERM to the container (PID 1)
      app: fail readiness, stop accepting new connections, finish running requests, exit 0
t=30  terminationGracePeriodSeconds expired -> SIGKILL (hard stop, requests are lost)
```

(a) and (b) run **in parallel**. If the app stops listening immediately, nodes that have not yet heard about the
removal still send it traffic -> connection errors. The `preStop: sleep 5` buys time for the removal to propagate.
The grace period includes the preStop time.

Also important: the app must run as **PID 1 and receive the signal** (`CMD ["node", "server.js"]` in exec form). With the
shell form, a shell is PID 1 and may never pass SIGTERM on, so every stop takes the full 30 s and ends in SIGKILL.

## 3. maxSurge and maxUnavailable

See the table in `strategies/02-rolling-update/README.md`. Short version: `maxSurge` = extra pods allowed above
`replicas`, `maxUnavailable` = ready pods allowed to be missing. Percentages are rounded: surge **up**, unavailable **down**.

## 4. Other Deployment fields used in this repo

| Field | Meaning |
|---|---|
| `minReadySeconds` | Pod must stay Ready this long before it counts as available. Guards against pods that become Ready and crash seconds later. |
| `progressDeadlineSeconds` | After this long without progress the rollout is marked failed (Kubernetes does NOT roll back by itself, it just reports it). |
| `revisionHistoryLimit` | How many old ReplicaSets are kept for `kubectl rollout undo`. |
| `kubernetes.io/change-cause` annotation | Text shown in `kubectl rollout history`. |
| `terminationGracePeriodSeconds` | Time between SIGTERM and SIGKILL. |
| `resources.requests` | What the scheduler reserves. Too low = overloaded nodes, too high = pods stay `Pending`. |
| `resources.limits.memory` | Exceeding it kills the container (`OOMKilled`). |
| `imagePullPolicy: IfNotPresent` | Use the image already on the node (needed for `kind load`). With the `:latest` tag the default is `Always`. |

## 5. How traffic really reaches pods

- A Service selects pods by **labels**; only **Ready** pods are in its EndpointSlice. `kubectl get endpointslices` shows who gets traffic.
- kube-proxy (on every node) balances per **TCP connection**, not per request. An HTTP client with keep-alive stays on one pod.
  That is why our app answers with `Connection: close` and the monitor opens a new connection each time. Real clients
  and ingress controllers use keep-alive, so after a rollout old connections can stay on old pods until they close.
- **Why NodePort and not `kubectl port-forward`?** port-forward connects to **one pod** and stays there: no load balancing,
  and the connection dies when that pod is replaced. It would hide exactly what we want to see.
- **Why `Connection: close` matters for canary percentages:** with keep-alive the share would depend on connection reuse, not on pod count.

## 6. Labels and selectors (the mistake to avoid)

A Deployment's `selector.matchLabels` is **immutable** and must match its pod template labels. If two Deployments
have selectors that overlap (e.g. both only `app: web`), they treat each other's pods as their own and fight.
That is why blue/green use `slot` and canary uses `track` in the **Deployment** selectors, while the **Service**
selector uses only the shared labels.

## 7. Compatibility during a release

Every strategy except Recreate runs v1 and v2 at the same time, against the **same database and APIs**. Make changes
in two steps ("expand and contract"): first deploy a version that works with old and new schema, migrate, and only then
remove the old path. A deployment strategy cannot fix a breaking schema change.

## 8. Things deliberately not in this demo

- **PodDisruptionBudget** protects against voluntary disruptions (node drain), not against rollouts.
- **HorizontalPodAutoscaler** changes replicas while you roll out; combine with care.
- **Database migrations, secrets, config maps, Ingress, TLS** are left out to keep the focus on the update itself.
- Metrics stack (Prometheus/Grafana): the monitor script replaces it for learning purposes.
