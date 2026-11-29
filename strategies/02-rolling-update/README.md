# 02 - Rolling Update

**Idea:** replace old pods with new pods a few at a time. This is the Kubernetes **default**.

```
start      v1  v1  v1  v1
step 1     v1  v1  v1  v1  v2        new pod starts (maxSurge: 1 -> 5 pods allowed)
step 2     v1  v1  v1  v1  v2        wait until the new pod is Ready (+ minReadySeconds)
step 3     v1  v1  v1  v2            one old pod stops          (maxUnavailable: 0 -> still 4 ready)
...        repeat until all four pods are v2
```

| | |
|---|---|
| Downtime | **No**, if probes and graceful shutdown are configured correctly |
| Extra resources during update | `maxSurge` extra pods (here +1) |
| Old and new version run at the same time | **Yes** for the whole update (v1 and v2 both answer) |
| Rollback | `kubectl rollout undo` (itself a rolling update) |

## Files

| File | What it is |
|---|---|
| `00-namespace.yaml` | Namespace `rolling-update` |
| `10-deployment.yaml` | Deployment, 4 replicas, `RollingUpdate` with `maxSurge: 1`, `maxUnavailable: 0`, probes, `preStop` |
| `20-service.yaml` | NodePort Service -> `http://localhost:8082` |

## Run it

```bash
# terminal 1
node tools/monitor.js http://localhost:8082
# terminal 2
./scripts/watch.sh rolling-update
# terminal 3
kubectl apply -f strategies/02-rolling-update/
kubectl rollout status deployment/web -n rolling-update
# open http://localhost:8082 in the browser

kubectl set image deployment/web web=k8s-strategies-demo:v2 -n rolling-update
kubectl annotate deployment/web -n rolling-update kubernetes.io/change-cause="release v2" --overwrite
kubectl rollout status deployment/web -n rolling-update
```

## The two numbers that control everything

`maxSurge` = how many pods **above** `replicas` may exist. `maxUnavailable` = how many pods **below**
`replicas` may be not-ready. Both accept a number or a percentage (default for both: 25 %).

| maxSurge | maxUnavailable | With replicas = 4 | Behaviour |
|---|---|---|---|
| 1 | 0 | 4 to 5 pods, always >= 4 ready | Safest, needs 1 spare pod of capacity (**this demo**) |
| 0 | 1 | 3 to 4 pods | No extra capacity needed, but you briefly run at 75 % |
| 2 | 1 | 3 to 6 pods | Fastest |
| 0 | 0 | not allowed | Update could never progress |

## What you should see

1. `watch.sh`: a second ReplicaSet appears. `DESIRED/READY` of new goes up one at a time while old goes down one
   at a time. Pod count peaks at 5. The `ENDPOINTS` list changes address by address and is never empty.
2. Monitor: **no** `SERVICE DOWN` event. Lines flip from `v1` to a mix of `v1` and `v2` and finally only `v2`.
3. Final report: `v1 and v2 served traffic side by side for X s`. That mixed window is the price of rolling
   updates: **your app and database must work with both versions at once**.
4. Browser: strip shows blue and green squares mixed, then only green. The pod table shows old pods going stale.

## Why zero downtime needs three things working together

1. **Readiness probe** - new pods get traffic only when `/readyz` returns 200.
2. **`preStop: sleep 5`** - old pods keep serving while the removal from the Service endpoints spreads to every node.
3. **Graceful shutdown in the app** - on SIGTERM it finishes running requests and then exits.

Remove one of them and you can see errors in the monitor. Try it.

## Pros / cons

- (+) No downtime, no extra infrastructure, built in, automatic.
- (+) A broken new version (e.g. wrong image) stalls the rollout while old pods keep serving.
- (-) v1 and v2 run together, so incompatible changes are dangerous.
- (-) A bad version that **passes the readiness probe** (our `v3`) still rolls out to 100 % of users.
- (-) You cannot control the traffic share (it follows pod count) and rollback is another rolling update.

## Experiments

1. **No preStop:** delete the `lifecycle` block, apply, release a new version while the monitor runs.
   You may see `ECONNREFUSED` / `ECONNRESET` lines: requests sent to a pod that already stopped listening.
2. **maxSurge 0 / maxUnavailable 1:** change it, release again, watch the pod count never exceed 4.
3. **Broken image:** `kubectl set image deployment/web web=k8s-strategies-demo:v99 -n rolling-update`.
   New pod: `ImagePullBackOff`. Old pods keep serving, the monitor stays green, `rollout status` hangs and
   after `progressDeadlineSeconds` (120 s) it reports failure. Fix with `kubectl rollout undo deployment/web -n rolling-update`.
4. **Bad release that passes probes:** `... web=k8s-strategies-demo:v3 ...`. The rollout **succeeds**, then the
   monitor shows `ERR` lines (about 30 % of requests). Kubernetes thinks everything is fine. This is the gap
   that Canary and Progressive Delivery close.
5. **Pause in the middle:** run the update, then `kubectl rollout pause deployment/web -n rolling-update`
   to freeze it half way (a poor man's canary), and `kubectl rollout resume ...` to continue.
6. **minReadySeconds:** set it to 0 and 20 and compare how long the rollout takes.
7. **History:** `kubectl rollout history deployment/web -n rolling-update`, `kubectl rollout undo ...`.

## Reuse in your own project

Copy `10-deployment.yaml` (including probes and `preStop`) and `20-service.yaml`. This pair is a good default
for most stateless services.

## Clean up

```bash
kubectl delete namespace rolling-update
```
