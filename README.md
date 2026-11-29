# Kubernetes Deployment Strategies - learn by watching them happen

A small, real, runnable project to **see** how each deployment strategy behaves: downtime, mixed versions,
rollback, all measured live. Nothing is faked: any downtime you see is real.

The app is a tiny coffee-shop page ("Bean & Brew") in three versions with **different pages**:

| Version | Page                                    | Purpose                                                                  |
| ------- | --------------------------------------- | ------------------------------------------------------------------------ |
| `v1`  | blue, classic menu list                 | the current release                                                      |
| `v2`  | green, card design with online ordering | the good new release                                                     |
| `v3`  | orange, loyalty points                  | a **bad** release: 30 % of requests fail but the probes still pass |

Strategies included: **Recreate, Rolling Update, Blue-Green, Canary, Progressive Delivery (Argo Rollouts)**.
Not included (on purpose): A/B testing and Shadow (see `docs/01-kubernetes-notes.md`, section 6).

## Quick start

Prerequisites: [Docker](https://docs.docker.com/get-docker/), [kind](https://kind.sigs.k8s.io/),
[kubectl](https://kubernetes.io/docs/tasks/tools/) and Node.js 20+ (only for the monitor script).

```bash
./scripts/cluster-up.sh      # 3-node local cluster, NodePorts mapped to localhost:8081-8086
./scripts/build.sh           # builds the images k8s-strategies-demo:v1, :v2, :v3 and loads them into the cluster
```

Then pick a strategy folder and follow its README:

| # | Folder                                                                                | Open in browser                               | Monitor command                                 |
| - | ------------------------------------------------------------------------------------- | --------------------------------------------- | ----------------------------------------------- |
| 1 | [`strategies/01-recreate`](strategies/01-recreate/README.md)                         | http://localhost:8081                         | `node tools/monitor.js http://localhost:8081` |
| 2 | [`strategies/02-rolling-update`](strategies/02-rolling-update/README.md)             | http://localhost:8082                         | `node tools/monitor.js http://localhost:8082` |
| 3 | [`strategies/03-blue-green`](strategies/03-blue-green/README.md)                     | http://localhost:8083 (live), :8086 (preview) | `node tools/monitor.js http://localhost:8083` |
| 4 | [`strategies/04-canary`](strategies/04-canary/README.md)                             | http://localhost:8084                         | `node tools/monitor.js http://localhost:8084` |
| 5 | [`strategies/05-progressive-delivery`](strategies/05-progressive-delivery/README.md) | http://localhost:8085                         | `node tools/monitor.js http://localhost:8085` |

Every strategy has its own namespace and port, so you can even run several at the same time.

Clean up: `./scripts/cluster-down.sh` deletes the whole cluster.

## The 3-terminal workflow (how to watch a release in real time)

```
 terminal 1                         terminal 2                        terminal 3
 node tools/monitor.js URL          ./scripts/watch.sh <namespace>    kubectl apply / set image / ...
 which version + pod answers,       deployments, replicasets, pods,   you trigger the release
 downtime and errors, live          service endpoints, live
```

Plus a browser tab on the app URL: the bottom of every page has a **live strip** (one square per request, coloured by
version, red = failed) and a table of the pods that currently answer.

## What the tools show

`tools/monitor.js` (no dependencies) sends a request every 200 ms over a fresh connection and prints the answering
**version and pod**. It reports two kinds of failure separately:

- `DOWN`: nobody answered (connection refused/reset, timeout) -> this is **downtime**, with its exact length
- `ERR`: a pod answered HTTP 5xx -> this is a **bad release**, not downtime

Ctrl+C prints a final report: requests per version, whether old and new overlapped or left a gap, outages with durations.

## Repository layout

```
app/                         the demo app (Node.js, no dependencies) + Dockerfile + pages/v1|v2|v3.html
cluster/kind-config.yaml     local cluster with NodePort -> localhost mappings
scripts/                     cluster-up, cluster-down, build (images), watch (live cluster view), install-argo-rollouts
tools/monitor.js             live traffic monitor with downtime detection
strategies/
  01-recreate/               \
  02-rolling-update/          |  each folder: numbered manifests (apply order) + README with the
  03-blue-green/              |  idea, commands, what you should see, experiments, pros/cons
  04-canary/                  |
  05-progressive-delivery/   /
docs/
  01-kubernetes-notes.md     the basics and the strategy comparison
  02-key-concepts.md         probes, graceful shutdown, maxSurge, how traffic reaches pods, ...
  03-cheatsheet-and-troubleshooting.md
  04-experiment-log.md       a table to fill in with your own measurements
```

## Suggested learning path

1. Read `docs/01-kubernetes-notes.md`, then `docs/02-key-concepts.md` (10 minutes).
2. Do `01-recreate`, then `02-rolling-update`. Compare the two final reports.
3. In `02-rolling-update` run the **v3** experiment: Kubernetes rolls out a bad version to everyone.
4. Do `04-canary` with v3 and see how little damage it does. Then `03-blue-green`.
5. Finish with `05-progressive-delivery`: the same v3 is rolled back automatically.
6. Record your numbers in `docs/04-experiment-log.md`.

## Reusing the code in another project

- Each strategy folder is self-contained: copy the manifests, then change `name`, `namespace`, `image`, port, probes,
  resources and labels. Comments in the YAML explain every field that matters.
- Keep from the app what your own app needs too: a `/readyz` readiness endpoint, a `/healthz` liveness endpoint and
  graceful shutdown on SIGTERM (see `app/server.js`). Without them no strategy can be truly zero-downtime.
- `tools/monitor.js` works against any HTTP endpoint that returns JSON with `version` and `pod` fields
  (or the headers `X-App-Version` and `X-Pod`).

## Run the app without Kubernetes

```bash
cd app
APP_VERSION=v1 APP_COLOR=blue node server.js      # http://localhost:3000
```

## Honest limits

- It is a learning setup on a local kind cluster: timings differ from a cloud cluster.
- Native canary/blue-green traffic splits are approximate (pod count); exact weights need a router (explained in `04-canary`).
- No database, TLS, Ingress or metrics stack, to keep the focus on the deployment strategies themselves.
# k8s-deployment-strategies
