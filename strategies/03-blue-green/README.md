# 03 - Blue-Green

**Idea:** run the new version (green) completely **next to** the old one (blue), test it with no live
traffic, then switch **all** traffic at once by changing the Service selector.

```
               Service "web"  selector: slot=blue
                    |
   LIVE  ---------> BLUE  (v1) x4          <- all users
                    GREEN (v2) x4          <- tested via Service "web-preview" (localhost:8086)

   switch: selector slot=blue  ->  slot=green      (one patch, instant)

   LIVE  ---------> GREEN (v2) x4          <- all users
                    BLUE  (v1) x4          <- still running = instant rollback
```

| | |
|---|---|
| Downtime | **No** (green is already Ready before the switch) |
| Extra resources | **2x** during the release (two full environments) |
| Old and new version serve users at the same time | No (one at a time), but both run |
| Rollback | **Instant**: switch the selector back |

## Files

| File | What it is |
|---|---|
| `00-namespace.yaml` | Namespace `blue-green` |
| `10-deployment-blue.yaml` | Deployment `web-blue`, v1, label `slot: blue` |
| `11-deployment-green.yaml` | Deployment `web-green`, v2, label `slot: green` (apply only when releasing) |
| `20-service.yaml` | **Live** Service, selector `slot: blue` -> `http://localhost:8083` (the switch) |
| `21-service-preview.yaml` | **Preview** Service, selector `slot: green` -> `http://localhost:8086` |

Note: do **not** run `kubectl apply -f strategies/03-blue-green/` here, it would also deploy green immediately.

## Run it

```bash
# terminal 1: live traffic (what users see)
node tools/monitor.js http://localhost:8083
# terminal 2
./scripts/watch.sh blue-green
# terminal 3: start with blue only
kubectl apply -f strategies/03-blue-green/00-namespace.yaml \
              -f strategies/03-blue-green/10-deployment-blue.yaml \
              -f strategies/03-blue-green/20-service.yaml
kubectl rollout status deployment/web-blue -n blue-green
# browser: http://localhost:8083  -> v1

# 1) deploy GREEN next to blue. Users are not affected, the live Service still selects blue.
kubectl apply -f strategies/03-blue-green/11-deployment-green.yaml \
              -f strategies/03-blue-green/21-service-preview.yaml
kubectl rollout status deployment/web-green -n blue-green

# 2) TEST green. In a 4th terminal: node tools/monitor.js http://localhost:8086   (only v2)
#    or open http://localhost:8086 in the browser. 8083 still shows only v1.

# 3) SWITCH all traffic to green
kubectl patch service web -n blue-green -p '{"spec":{"selector":{"app":"web","slot":"green"}}}'

# 4) ROLLBACK (if green turns out bad): switch back, instantly
kubectl patch service web -n blue-green -p '{"spec":{"selector":{"app":"web","slot":"blue"}}}'
```

Declarative alternative (what you would do with GitOps): edit `slot: blue` -> `slot: green` in
`20-service.yaml` and `kubectl apply -f strategies/03-blue-green/20-service.yaml`.

## What you should see

1. After step 1: `watch.sh` shows 8 pods. Monitor on 8083 is **unchanged** (v1 only). Monitor on 8086 shows v2 only.
2. At the switch: the 8083 monitor goes from `v1` to `v2` within a moment, with **no** `SERVICE DOWN` event.
   The final report says the two versions did not overlap: it is a cut-over, not a gradual shift.
   (Each node's kube-proxy picks up the new endpoints within about a second, so a request in that instant may still
   reach blue. That is fine: blue is still running and answers normally.)
3. `kubectl get endpointslices -n blue-green` shows the pod IPs of the `web` Service jump from the blue pods to the green pods.
4. After rollback: back to v1 immediately. Green is still running, nothing was lost.

## After a successful release

Keep blue for a while as the safety net. Once you trust green:

```bash
kubectl scale deployment/web-blue -n blue-green --replicas=0     # frees the resources, keeps the object
```

**Next release (v3):** blue is idle now, so deploy the new version *into blue*
(`kubectl set image deployment/web-blue web=k8s-strategies-demo:v3 -n blue-green`, scale it up, test via a preview
Service pointing at blue), then switch to blue. The colours are just two slots that take turns.

## Pros / cons

- (+) Instant switch and instant rollback; you test the real new version in the real cluster first.
- (+) Users never see a half-updated system.
- (-) Double the resources while both run.
- (-) All users get the new version at the same moment: if a bug only shows up under real traffic, everyone is hit
  (until you roll back). Canary limits that blast radius.
- (-) Databases: both versions share the DB, so schema changes must be backwards compatible.
- (-) In-flight sessions and caches are not migrated; WebSocket/long connections stay on the old pods until they close.

## Experiments

1. Switch while the monitor runs with `--interval 50` and look for any failed request.
2. Switch to green **before** it is Ready (scale green to 0 first). The Service has no endpoints: this is a self-made outage.
   This is why you always check `rollout status` and test the preview before switching.
3. Make green a bad release: `kubectl set image deployment/web-green web=k8s-strategies-demo:v3 -n blue-green`,
   switch, see the `ERR` lines for 100 % of users in the monitor, then roll back with one patch.

## Reuse in your own project

Copy the two Deployments and the two Services. The only things that matter are the `slot` label on the pod template,
the matching `selector` of each Deployment, and the `slot` value in the Service selector.

## Clean up

```bash
kubectl delete namespace blue-green
```
