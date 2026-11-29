# kubectl cheatsheet and troubleshooting

## Release commands

```bash
kubectl apply -f <file-or-folder>                                   # create/update from YAML
kubectl set image deployment/<name> <container>=<image:tag> -n <ns>  # new version (container is named "web" here)
kubectl rollout status deployment/<name> -n <ns>                    # block until finished (exit code != 0 on failure)
kubectl rollout history deployment/<name> -n <ns>                   # list revisions (+ change-cause)
kubectl rollout history deployment/<name> -n <ns> --revision=2      # details of one revision
kubectl rollout undo deployment/<name> -n <ns>                      # back to previous revision
kubectl rollout undo deployment/<name> -n <ns> --to-revision=1      # back to a specific revision
kubectl rollout pause|resume deployment/<name> -n <ns>              # freeze / continue a rollout
kubectl rollout restart deployment/<name> -n <ns>                   # rolling restart with the same image
kubectl scale deployment/<name> --replicas=6 -n <ns>
kubectl annotate deployment/<name> -n <ns> kubernetes.io/change-cause="what changed" --overwrite
```

## Look at things

```bash
kubectl get deploy,rs,pods -n <ns> -o wide              # workloads (wide shows images and nodes)
kubectl get pods -n <ns> -w                             # watch changes live
kubectl get endpointslices -n <ns>                      # which pod IPs receive traffic
kubectl describe deployment <name> -n <ns>              # strategy, conditions, events
kubectl describe pod <pod> -n <ns>                      # probe failures, pull errors, events at the bottom
kubectl logs <pod> -n <ns>                              # app logs
kubectl logs -n <ns> -l app=web -f --prefix --tail=0    # follow all pods of the app
kubectl get events -n <ns> --sort-by=.lastTimestamp     # what the cluster did, in order
kubectl get pod <pod> -n <ns> -o jsonpath='{.spec.containers[0].image}'
```

## Handy diagnostics inside the cluster

```bash
kubectl run tmp --rm -it --restart=Never --image=busybox:1.36 -n <ns> -- wget -qO- http://web/api/info
```

Repeat the wget a few times to see in-cluster load balancing (it talks to the Service, not to a pod).

## Troubleshooting

| Symptom | Likely cause | What to do |
|---|---|---|
| `ErrImagePull` / `ImagePullBackOff` for `k8s-strategies-demo:v1` | Image not loaded into kind | `./scripts/build.sh`; check `imagePullPolicy: IfNotPresent` |
| Pods `Pending` | Not enough CPU/memory requests available | `kubectl describe pod`, lower requests or free resources |
| Pods `Running` but `0/1` Ready | Readiness probe failing | `kubectl describe pod` (events), `kubectl logs` |
| `CrashLoopBackOff` | App exits on start | `kubectl logs <pod> --previous` |
| Monitor: `ECONNREFUSED` before anything is deployed | Nothing listens on that NodePort yet | Apply the manifests first, or this is the expected Recreate downtime |
| `connection refused` on localhost:808x although pods are Ready | Port not mapped | Cluster was created without `cluster/kind-config.yaml`: delete and recreate it |
| Rollout hangs at "Waiting for rollout to finish" | New pods never become Ready (bad image, failing probe) | `kubectl get pods`, `kubectl describe pod`, then `kubectl rollout undo` |
| `kubectl apply` says namespace not found | Applied a single file before `00-namespace.yaml` | Apply the namespace first (files are numbered for that reason) |
| Argo `Rollout` not recognized | Controller/CRDs not installed | `./scripts/install-argo-rollouts.sh` |
| Canary share is far from the expected percentage | Short measurement window, or client keep-alive | Let the monitor run longer; check `Connection: close` behaviour |
| `kubectl get endpoints` prints a deprecation warning | Endpoints API is superseded | Use `kubectl get endpointslices` |

## Where the cluster tools come from

- Docker: <https://docs.docker.com/get-docker/>
- kind: <https://kind.sigs.k8s.io/docs/user/quick-start/>
- kubectl: <https://kubernetes.io/docs/tasks/tools/>
- Argo Rollouts: <https://argo-rollouts.readthedocs.io/>
