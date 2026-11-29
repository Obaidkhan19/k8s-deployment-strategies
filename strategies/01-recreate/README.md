# 01 - Recreate

**Idea:** stop *all* old pods first, and only then start the new ones.

```
before     v1  v1  v1  v1
step 1     (all four old pods are told to stop)
step 2     --  --  --  --      <-- NOBODY is serving: this is the downtime
step 3     v2  v2  v2  v2      (new pods start, become Ready, get traffic)
```

| | |
|---|---|
| Downtime | **Yes**, from the last old pod stopping until the first new pod is Ready |
| Extra resources during update | None |
| Old and new version run at the same time | Never |
| Rollback | Run the same procedure again with the old image (more downtime) |

## Files

| File | What it is |
|---|---|
| `00-namespace.yaml` | Namespace `recreate` |
| `10-deployment.yaml` | Deployment, 4 replicas, `strategy.type: Recreate` (the only line that matters) |
| `20-service.yaml` | NodePort Service -> `http://localhost:8081` |

## Run it (3 terminals, from the repo root)

Prerequisite: cluster and images exist (see top-level README, "Quick start").

```bash
# terminal 1 - real-time traffic: which version / pod answers, plus downtime detection
node tools/monitor.js http://localhost:8081

# terminal 2 - real-time cluster view (deployments, replicasets, pods, endpoints)
./scripts/watch.sh recreate

# terminal 3 - the actual work
kubectl apply -f strategies/01-recreate/
kubectl rollout status deployment/web -n recreate     # wait until v1 is up
# open http://localhost:8081 in the browser and keep it open (live strip at the bottom)

# release v2
kubectl set image deployment/web web=k8s-strategies-demo:v2 -n recreate
kubectl annotate deployment/web -n recreate kubernetes.io/change-cause="release v2" --overwrite
kubectl rollout status deployment/web -n recreate
```

Optional terminal 4: watch what the app itself logs while it is stopped and started:
`kubectl logs -n recreate -l app=web -f --prefix --tail=0`

## What you should see

1. `watch.sh`: the old ReplicaSet goes `4 -> 0` first, all four old pods show `Terminating`.
   Only after they are gone does the new ReplicaSet scale `0 -> 4`. There is a moment with **no pods
   at all** and the `ENDPOINTS` column is `<none>`.
2. Monitor: `SERVICE DOWN: requests are failing` ... `SERVICE BACK after X s of downtime`.
   X is real, not simulated: pod termination + scheduling + container start + the readiness probe
   interval. Expect a handful of seconds on a laptop.
3. Final report (Ctrl+C): `nobody answered between the last v1 and the first v2` (a gap, not an overlap).
4. Browser: the live strip turns red during the gap, then green. Reload to see the v2 page design.
5. App logs of an old pod: `SIGTERM received`, `all connections closed`, then exit 0 (graceful shutdown).

## Pros / cons

- (+) Simplest strategy, no extra capacity, no version mixing.
- (+) Needed when v1 and v2 **cannot** run together (incompatible DB schema, singleton worker, license limits).
- (-) Downtime on every release. Not suitable for user-facing production traffic.

## Experiments (this is where you learn)

1. **Slow start:** add `STARTUP_DELAY_SECONDS: "10"` (commented block in the Deployment), apply, release again.
   Downtime grows by about 10 s. This is why heavy apps (JVM, big caches) suffer most from Recreate.
2. **Bad release:** `kubectl set image deployment/web web=k8s-strategies-demo:v99 -n recreate`.
   The tag does not exist -> `ImagePullBackOff`. Old pods are already gone, so it is a **total outage until
   you fix it** (`kubectl rollout undo deployment/web -n recreate`). Compare with the same experiment in `02-rolling-update`.
3. **More replicas:** scale to 20 and release again. Downtime barely changes: Recreate does not get faster with more pods.
4. **History:** `kubectl rollout history deployment/web -n recreate`, then `kubectl rollout undo ...` (another downtime).

## Reuse in your own project

Copy `10-deployment.yaml` and `20-service.yaml`. Change name, namespace, image, port, probes and resources.
Keep `strategy.type: Recreate`.

## Clean up

```bash
kubectl delete namespace recreate
```
