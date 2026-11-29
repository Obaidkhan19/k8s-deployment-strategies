# 04 - Canary

**Idea:** send a **small share** of real traffic to the new version first. If it behaves, increase the share
step by step. If not, remove it: only a few users were affected.

```
Service "web"  (selects app=web -> every pod below)

 stable (v1) x4  +  canary (v2) x1   ->  ~20 % of requests hit v2
 stable (v1) x3  +  canary (v2) x2   ->  ~40 %
 stable (v1) x2  +  canary (v2) x3   ->  ~60 %
 ...                                     then promote: stable becomes v2, canary is deleted
```

Share of traffic = `canary pods / (stable pods + canary pods)`. It is controlled by pod count only.

| | |
|---|---|
| Downtime | **No** |
| Extra resources | Small (just the canary pods) |
| Old and new version serve users at the same time | **Yes**, on purpose, with a controlled share |
| Rollback | Remove the canary: instant, and only the canary share was ever affected |

## Files

| File | What it is |
|---|---|
| `00-namespace.yaml` | Namespace `canary` |
| `10-deployment-stable.yaml` | Deployment `web-stable`, v1, 4 replicas, label `track: stable` |
| `11-deployment-canary.yaml` | Deployment `web-canary`, v2, 1 replica, label `track: canary` (apply only when releasing) |
| `20-service.yaml` | One Service for both tracks -> `http://localhost:8084` |

Do not apply the whole folder at once: it would start the canary immediately.

## Run it

```bash
# terminal 1
node tools/monitor.js http://localhost:8084
# terminal 2
./scripts/watch.sh canary
# terminal 3: stable only
kubectl apply -f strategies/04-canary/00-namespace.yaml \
              -f strategies/04-canary/10-deployment-stable.yaml \
              -f strategies/04-canary/20-service.yaml
kubectl rollout status deployment/web-stable -n canary

# 1) start the canary: 1 of 5 pods runs v2  (~20 %)
kubectl apply -f strategies/04-canary/11-deployment-canary.yaml
kubectl rollout status deployment/web-canary -n canary
#    watch the monitor's 10-second summaries: roughly v1=80% v2=20%

# 2) increase to ~40 %
kubectl scale deployment/web-canary -n canary --replicas=2
kubectl scale deployment/web-stable -n canary --replicas=3

# 3) ~60 %, then ~80 %
kubectl scale deployment/web-canary -n canary --replicas=3
kubectl scale deployment/web-stable -n canary --replicas=2

# 4) PROMOTE: stable itself gets v2 (a normal rolling update), then the canary is not needed any more
kubectl scale deployment/web-stable -n canary --replicas=4
kubectl set image deployment/web-stable web=k8s-strategies-demo:v2 -n canary
kubectl rollout status deployment/web-stable -n canary
kubectl delete deployment web-canary -n canary
```

## What you should see

1. Monitor summaries like `v1=40 v2=10` per window: about 20 % v2 with 1 canary. It is random, so a
   short window can be off by a few points. Let it run longer to see the share converge.
2. Browser: reload several times; most reloads show the blue v1 page, some show the green v2 page.
3. `watch.sh`: two Deployments side by side; the Service endpoints list has 5 addresses.
4. At step 4 the endpoints list never becomes empty: no downtime.

## The "bad canary" demo (the whole point of canary)

```bash
# restart from a clean state with 4 stable + 1 canary, then swap the canary image to the bad release
kubectl set image deployment/web-canary web=k8s-strategies-demo:v3 -n canary
```

`v3` fails about 30 % of its requests but still passes the readiness probe, so Kubernetes happily keeps it.
With 1 canary of 5 pods, only about `20 % x 30 % = 6 %` of all requests fail. Watch the `ERR` lines and the
`errors=` counter. **Roll back in one command:**

```bash
kubectl scale deployment/web-canary -n canary --replicas=0
```

The errors stop immediately. Compare with `02-rolling-update`, where the same v3 reaches 100 % of users.

## Limits of this "native" canary and what to use instead

- The split follows **pod count**. 5 % needs 20 pods, and the ratio is only approximate.
- You must watch the metrics yourself. See `05-progressive-delivery` for the automated version.
- Exact weights or routing by header/cookie need a traffic router:
  - **ingress-nginx** canary annotations on a second Ingress: `nginx.ingress.kubernetes.io/canary: "true"`
    with `nginx.ingress.kubernetes.io/canary-weight: "10"` (or `canary-by-header`).
  - **Gateway API** `HTTPRoute` with `backendRefs` and `weight` values.
  - **Service mesh** (Istio, Linkerd) `VirtualService` / `TrafficSplit`.

## Pros / cons

- (+) Real traffic tests the new version with a small, controlled blast radius.
- (+) Cheap, no downtime, easy rollback.
- (-) Both versions run together (same compatibility rules as rolling update).
- (-) Native version is manual and approximate; metrics must be watched by a human or a tool.

## Reuse in your own project

Copy the two Deployments and the Service. Keep the shared `app` label (Service selector) and the distinct `track`
label (Deployment selectors). Never let the selectors of two Deployments overlap.

## Clean up

```bash
kubectl delete namespace canary
```
