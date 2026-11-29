# Step-by-step guide: test one strategy at a time, delete everything after each

Goal: run each deployment strategy, watch what happens, delete it, then start the next one. At the end nothing is
running and no RAM is used.

**Terminals** (run everything from the project root):

- **T1:** monitor (`node tools/monitor.js URL`)
- **T2:** live cluster view (`./scripts/watch.sh <namespace>`)
- **T3:** your commands

Open the page in your browser after the app is deployed. At the bottom of each page is a live strip (one square per
request: blue = v1, green = v2, orange = v3, red = failed) and a table of the pods that answer.

## Step 0: Setup (once)

```bash
./scripts/cluster-up.sh     # creates 3 Docker containers acting as Kubernetes nodes
./scripts/build.sh          # builds v1, v2, v3 images and loads them into the cluster
kubectl get nodes           # should show 3 nodes Ready
```

---

## 1. Recreate (port 8081)

**Deploy v1 (T3)**

```bash
kubectl apply -f strategies/01-recreate/
kubectl rollout status deployment/web -n recreate
kubectl get pods -n recreate
```

You should see 4 pods `Running 1/1`.

**Open http://localhost:8081.** You see the blue v1 page with a pod name. Reload a few times: the pod name changes,
because traffic is spread over the 4 pods.

**Start watching**

```bash
node tools/monitor.js http://localhost:8081          # T1: shows OK v1 with different pod names
./scripts/watch.sh recreate                          # T2
```

**Release v2 (T3)**

```bash
kubectl set image deployment/web web=k8s-strategies-demo:v2 -n recreate
```

What you should see, in order:

1. **T2:** old pods turn `Terminating` all together. For a moment there are no pods and the endpoints show `<none>`.
2. **T1:** `SERVICE DOWN`, then lines of `DOWN`.
3. **Browser:** the strip turns red and shows "DOWN for X s".
4. **T2:** 4 new pods start and become Ready.
5. **T1:** `SERVICE BACK after X s of downtime`, then v2 lines.

Reload the browser to see the green v2 page. Press Ctrl+C in T1 for the report: it says there was a gap between the
last v1 and the first v2.

**Optional:** break it with `kubectl set image deployment/web web=k8s-strategies-demo:v99 -n recreate`. The image does
not exist, the old pods are already gone, so nothing serves until you run `kubectl rollout undo deployment/web -n recreate`.

**Delete everything**

```bash
# Ctrl+C in T1 and T2 first
kubectl delete namespace recreate
kubectl get ns                      # "recreate" must be gone (may show Terminating for a few seconds)
```

---

## 2. Rolling Update (port 8082)

**Deploy v1 (T3)**

```bash
kubectl apply -f strategies/02-rolling-update/
kubectl rollout status deployment/web -n rolling-update
```

Open **http://localhost:8082** (blue v1 page). Start the watchers:

```bash
node tools/monitor.js http://localhost:8082          # T1
./scripts/watch.sh rolling-update                    # T2
```

**Release v2 (T3)**

```bash
kubectl set image deployment/web web=k8s-strategies-demo:v2 -n rolling-update
```

What you should see:

1. **T2:** a second ReplicaSet appears. One new pod starts (5 pods total); when it is Ready one old pod terminates.
   This repeats until all 4 pods are v2. The endpoints are never empty.
2. **T1:** no `SERVICE DOWN`. Lines show v1 and v2 mixed, then only v2.
3. **Browser:** blue and green squares mixed, no red.

Press Ctrl+C in T1. The report says v1 and v2 served traffic side by side for X s, with no outage.
Also run `kubectl rollout history deployment/web -n rolling-update`.

**Optional (important):** release the bad version.

```bash
kubectl set image deployment/web web=k8s-strategies-demo:v3 -n rolling-update
```

The rollout succeeds, but T1 shows `ERR` lines (about 30 %) and the browser shows red squares. Kubernetes thinks
everything is fine. Undo it with `kubectl rollout undo deployment/web -n rolling-update`.

**Delete everything**

```bash
# Ctrl+C in T1 and T2
kubectl delete namespace rolling-update
kubectl get ns
```

---

## 3. Blue-Green (live 8083, preview 8086)

**Deploy blue only (T3)**

```bash
kubectl apply -f strategies/03-blue-green/00-namespace.yaml \
              -f strategies/03-blue-green/10-deployment-blue.yaml \
              -f strategies/03-blue-green/20-service.yaml
kubectl rollout status deployment/web-blue -n blue-green
```

Open **http://localhost:8083** (blue v1 page). Start the watchers:

```bash
node tools/monitor.js http://localhost:8083          # T1: live traffic
./scripts/watch.sh blue-green                        # T2
```

**Deploy green next to blue (T3)**

```bash
kubectl apply -f strategies/03-blue-green/11-deployment-green.yaml \
              -f strategies/03-blue-green/21-service-preview.yaml
kubectl rollout status deployment/web-green -n blue-green
```

- **T2:** 8 pods now run.
- **T1:** still v1 only, so users are not affected.
- **New browser tab http://localhost:8086:** the green v2 page. This is how you test green before the switch.

**Switch all traffic (T3)**

```bash
kubectl patch service web -n blue-green -p '{"spec":{"selector":{"app":"web","slot":"green"}}}'
```

- **T1:** changes from v1 to v2 at once, with no `DOWN`.
- **Browser on 8083:** the strip goes from blue to green with no red. Reload to see the v2 page.
- **T2 (endpoints):** the IPs jump to the green pods.

**Rollback (T3)**

```bash
kubectl patch service web -n blue-green -p '{"spec":{"selector":{"app":"web","slot":"blue"}}}'
```

Traffic returns to v1 instantly because blue is still running.

**Delete everything**

```bash
# Ctrl+C in T1 and T2
kubectl delete namespace blue-green
kubectl get ns
```

---

## 4. Canary (port 8084)

**Deploy stable only (T3)**

```bash
kubectl apply -f strategies/04-canary/00-namespace.yaml \
              -f strategies/04-canary/10-deployment-stable.yaml \
              -f strategies/04-canary/20-service.yaml
kubectl rollout status deployment/web-stable -n canary
```

Open **http://localhost:8084** (blue v1 page). Start the watchers:

```bash
node tools/monitor.js http://localhost:8084          # T1
./scripts/watch.sh canary                            # T2
```

**Start the canary (T3)**

```bash
kubectl apply -f strategies/04-canary/11-deployment-canary.yaml
```

- **T2:** 4 stable pods plus 1 canary pod (5 endpoints).
- **T1:** about 1 in 5 answers is v2. Look at the 10-second summary lines, for example `v1=40 v2=10`.
- **Browser:** mostly blue squares, some green. Reload several times: mostly the v1 page, sometimes v2.

**Increase to about 40 % (T3)**

```bash
kubectl scale deployment/web-canary -n canary --replicas=2
kubectl scale deployment/web-stable -n canary --replicas=3
```

The v2 share in T1 rises to about 40 %.

**Bad canary demo (T3)**

```bash
kubectl set image deployment/web-canary web=k8s-strategies-demo:v3 -n canary
```

The `ERR` lines are fewer than in rolling update, because only the canary pods fail. Then roll back:

```bash
kubectl scale deployment/web-canary -n canary --replicas=0
```

The errors stop immediately.

**Delete everything**

```bash
# Ctrl+C in T1 and T2
kubectl delete namespace canary
kubectl get ns
```

---

## 5. Progressive Delivery (port 8085)

**Install the controller (once)**

```bash
./scripts/install-argo-rollouts.sh
kubectl argo rollouts version        # confirms the kubectl plugin is installed
```

**Deploy v1 (T3)**

```bash
kubectl apply -f strategies/05-progressive-delivery/
kubectl argo rollouts status web -n progressive      # wait until Healthy
```

Open **http://localhost:8085** (blue v1 page). Start the watchers:

```bash
node tools/monitor.js http://localhost:8085                              # T1
kubectl argo rollouts get rollout web -n progressive --watch             # T2 (Argo's live tree)
```

**Good release (T3)**

```bash
kubectl argo rollouts set image web web=k8s-strategies-demo:v2 -n progressive
```

- **T2:** a new revision appears, steps count from 1/9 to 9/9. An analysis run shows Running, then Successful.
- **T1 / browser:** the green share grows 20 %, 40 %, 60 %, 80 %, 100 %, with no red.
- **End state:** `Healthy`.

**Bad release (T3)**

```bash
kubectl argo rollouts set image web web=k8s-strategies-demo:v3 -n progressive
```

- **T2:** the analysis run shows Failed, the status becomes `Degraded`, the canary pods are scaled down.
- **T1 / browser:** a few `ERR` lines or red squares, then back to v2 only, with nobody doing anything.

**Delete everything**

```bash
# Ctrl+C in T1 and T2
kubectl delete namespace progressive
kubectl delete namespace argo-rollouts
kubectl get ns
```

---

## Final: stop everything and free the RAM

Deleting namespaces removes the pods, but the 3 node containers still use RAM until you delete the cluster:

```bash
./scripts/cluster-down.sh
kind get clusters          # should say: No kind clusters found.
docker ps                  # no "strategies-control-plane" or "strategies-worker" containers
```

Next time run `./scripts/cluster-up.sh` and `./scripts/build.sh` again (a few minutes).
