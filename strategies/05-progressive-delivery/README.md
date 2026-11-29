# 05 - Progressive Delivery (Argo Rollouts)

**Idea:** a canary that **runs itself**. The release moves forward in steps, an automated check judges each step,
and a failing check rolls the release back without a human.

```
Rollout steps (30-rollout.yaml)

 setWeight 20 -> pause 15s -> ANALYSIS (Job tests canary pods) -> setWeight 40 -> pause -> 60 -> pause -> 80 -> pause -> 100 %
                                   |
                                   +-- analysis FAILS  ->  automatic abort: canary scaled to 0, stable keeps serving
```

Progressive delivery = canary **+** automation (steps) **+** measurement (analysis) **+** automatic rollback.
Kubernetes alone cannot do this, so we use the **Argo Rollouts** controller.

| | |
|---|---|
| Downtime | **No** |
| Extra resources | Small (canary pods) |
| Old and new version serve users at the same time | Yes, with a share that grows step by step |
| Rollback | **Automatic** on failed analysis, or `kubectl argo rollouts abort/undo` |

## Files

| File | What it is |
|---|---|
| `00-namespace.yaml` | Namespace `progressive` |
| `10-analysis-template.yaml` | `AnalysisTemplate` `canary-health`: a Job sends 10 requests to the canary pods, fails on any error (3 runs, 5 s apart) |
| `20-services.yaml` | `web` (NodePort -> `http://localhost:8085`), `web-stable`, `web-canary` |
| `30-rollout.yaml` | `Rollout` (replaces the Deployment): 5 replicas, canary steps and the analysis gate |

## Setup (once)

```bash
./scripts/install-argo-rollouts.sh      # controller in namespace argo-rollouts (+ hints for the kubectl plugin)
```

## Run it: good release (v1 -> v2)

```bash
# terminal 1
node tools/monitor.js http://localhost:8085
# terminal 2: Argo's live tree view of the rollout (needs the kubectl plugin)
kubectl argo rollouts get rollout web -n progressive --watch
# terminal 3
kubectl apply -f strategies/05-progressive-delivery/
kubectl argo rollouts status web -n progressive          # waits until Healthy (v1, 100 %)

kubectl argo rollouts set image web web=k8s-strategies-demo:v2 -n progressive
```

No plugin? Edit the image tag in `30-rollout.yaml` and `kubectl apply -f strategies/05-progressive-delivery/30-rollout.yaml`
(that is also the GitOps way).

Optional dashboard: `kubectl argo rollouts dashboard` then open `http://localhost:3100`.
Optional extra view: `./scripts/watch.sh progressive`.

## Run it: bad release (v2 -> v3), watch it roll back by itself

```bash
kubectl argo rollouts set image web web=k8s-strategies-demo:v3 -n progressive
```

`v3` passes the readiness probe but fails about 30 % of requests. The first analysis run (10 requests to the
canary pods only) almost certainly sees an error, so the analysis **fails**, the rollout goes to `Degraded`,
the canary pods are scaled down and the stable version keeps serving. Only the short canary window was affected.

To return the Rollout object to a healthy state, set the spec back to the stable image:
`kubectl argo rollouts set image web web=k8s-strategies-demo:v2 -n progressive` (or `kubectl argo rollouts undo web -n progressive`).

## What you should see

1. Tree view: a new ReplicaSet (`revision:2`) appears, step counter `1/9 ... 9/9`, an `AnalysisRun` with its Job
   shows `Running`, then `Successful`.
2. Monitor summaries: v2 share grows roughly `20 % -> 40 % -> 60 % -> 80 % -> 100 %`.
3. Good release: status ends `Healthy`, old ReplicaSet scaled to 0 after a short delay.
4. Bad release: the AnalysisRun shows `Failed` (Job log: `failed requests: N / 10`), status `Degraded`, the monitor shows a few
   `ERR` lines during the canary window and then none.
5. `kubectl get jobs,analysisrun -n progressive` shows the evidence of every check.

## Useful commands

```bash
kubectl argo rollouts get rollout web -n progressive         # snapshot (add --watch to follow)
kubectl argo rollouts promote web -n progressive             # skip the current pause / go to next step
kubectl argo rollouts promote web -n progressive --full      # skip all steps and analysis, go to 100 %
kubectl argo rollouts abort web -n progressive               # abort manually, back to stable
kubectl argo rollouts retry rollout web -n progressive       # retry an aborted rollout
kubectl argo rollouts undo web -n progressive                # go back to the previous revision
kubectl argo rollouts pause web -n progressive               # pause in the middle of the steps
kubectl logs -n progressive -l job-name --tail=20            # logs of the analysis Jobs
```

## How is this different from 04-canary?

| | 04-canary | 05-progressive-delivery |
|---|---|---|
| Who moves to the next step | You, with `kubectl scale` | The controller, by the steps in the Rollout |
| Who decides if the canary is healthy | You, watching a monitor | An `AnalysisTemplate` (Job here, Prometheus in real life) |
| Rollback | You, manually | Automatic on failed analysis |
| Objects | 2 Deployments | 1 Rollout (+ AnalysisTemplate, 3 Services) |

## Going further (not included, to keep the demo small)

- **Traffic routing:** add `trafficRouting` (ingress-nginx, Istio, Gateway API) for exact weights like 5 %, independent of pod count.
- **Real metrics:** replace the Job provider with a Prometheus provider (error rate, p95 latency, ...) and `successCondition`.
- **Background analysis:** `strategy.canary.analysis` runs a check continuously during the whole rollout, not only at one step.
- **Blue-green with Argo:** `strategy.blueGreen` with `autoPromotionEnabled` and pre/post-promotion analysis.
- **Notifications and GitOps:** Argo Rollouts works well with Argo CD (the manifests here can be committed as they are).

## Pros / cons

- (+) Safest strategy: gradual, measured, automatic rollback, little blast radius.
- (+) The same steps run for every release; no runbook of manual commands.
- (-) Needs an extra controller and CRDs, plus a good health signal (bad metrics = bad decisions).
- (-) Slower than a plain rolling update by design.
- (-) Same compatibility rule: old and new versions run together.

## Clean up

```bash
kubectl delete namespace progressive
# optional, removes the controller too:
kubectl delete namespace argo-rollouts
```
