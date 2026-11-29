# Kubernetes Deployment Strategies -- Notes

Deployment strategies define **how a new application version is released
and how traffic moves from the old version to the new version.**


## 1. Recreate

**Concept:** Stop all old Pods first, then start the new Pods.

- Old version stops completely.
- New version starts afterwards.
- Downtime is expected.

**Files required:**

  File                Changes

---

  `deployment.yaml`   Change strategy and image
  `service.yaml`      No change

**Total: 2 files.**

Deployment configuration:

```yaml
strategy:
  type: Recreate
```

**Release:** Change the image from `v1` to `v2`, then apply the
Deployment.

---

## 2. Rolling Update

**Default Deployment strategy in Kubernetes**

**Concept:** Replace old Pods gradually with new Pods without stopping
the whole application.

For example, you have 4 old Pods running v1. Kubernetes gradually
replaces them with 4 new Pods running v2.

### Files required

  File                Changes

---

  `deployment.yaml`   Change image and update strategy
  `service.yaml`      No change

**Total: 2 files. Only Deployment YAML needs modification.**

### Deployment configuration

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 4

  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0

  selector:
    matchLabels:
      app: web

  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: web
          image: myapp:v1
          ports:
            - containerPort: 3000
```

### Important settings

---

  Setting                             Meaning

---

  `maxSurge: 1`                       Allow 1 extra Pod during update

`maxUnavailable: 0`                 Don't allow existing desired
                                      replicas to become unavailable
                                      during update
---------------------------------------------------

With 4 replicas, Kubernetes can temporarily run 5 Pods.

### How to release v2?

Change:

```yaml
image: myapp:v1
```

To:

```yaml
image: myapp:v2
```

Apply:

```bash
kubectl apply -f deployment.yaml
```

Kubernetes gradually replaces v1 with v2.

**Important:** Use readiness probes so Kubernetes only sends traffic to
Pods that are ready to serve requests. Rolling Update reduces downtime
but doesn't guarantee zero downtime in every situation.

---

## 3. Blue-Green Deployment

**Concept:** Run two separate environments:

- Blue = old version (v1)
- Green = new version (v2)

Both versions run simultaneously, but normal users access only one
version at a time.

### Files required

  File                      Purpose

---

  `deployment-blue.yaml`    Runs v1
  `deployment-green.yaml`   Runs v2
  `service.yaml`            Controls which version receives normal traffic

**Total: 3 files.**

You can also create a separate preview Service to test green before
switching, making 4 files.

### Blue Deployment

```yaml
metadata:
  name: web-blue
spec:
  replicas: 3
  selector:
    matchLabels:
      app: web
      slot: blue
  template:
    metadata:
      labels:
        app: web
        slot: blue
    spec:
      containers:
        - name: web
          image: myapp:v1
```

### Green Deployment

Same structure, but change:

```yaml
metadata:
  name: web-green
```

```yaml
slot: green
```

```yaml
image: myapp:v2
```

### Service configuration

Initially, users access Blue:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: web-service
spec:
  selector:
    app: web
    slot: blue
  ports:
    - port: 80
      targetPort: 3000
```

### How to switch to Green?

Change only the Service selector:

```yaml
slot: blue
```

To:

```yaml
slot: green
```

Apply:

```bash
kubectl apply -f service.yaml
```

Now normal traffic goes to v2.

### Rollback

Change the Service selector back to:

```yaml
slot: blue
```

**Important:** Both versions use the same domain and URL. You don't need
`/v1` and `/v2` paths. The Service decides which version receives
traffic.

---

## 4. Canary Deployment

**Concept:** Release a new version to a small percentage of users first.
If everything works correctly, gradually increase its traffic.

Example:

- v1 receives 80% traffic.
- v2 receives 20% traffic.

### Files required (using NGINX Ingress)

  File                       Purpose

---

  `deployment-stable.yaml`   Old version v1
  `deployment-canary.yaml`   New version v2
  `service-stable.yaml`      Connects to v1 Pods
  `service-canary.yaml`      Connects to v2 Pods
  `ingress-stable.yaml`      Main traffic routing
  `ingress-canary.yaml`      Controls canary traffic

**Total: 6 files.**

You also need the NGINX Ingress Controller installed in your cluster.

### Deployment labels

Stable Deployment:

```yaml
labels:
  app: web
  track: stable
```

Canary Deployment:

```yaml
labels:
  app: web
  track: canary
```

Images:

```yaml
image: myapp:v1  # Stable
```

```yaml
image: myapp:v2  # Canary
```

### Services

Stable Service selects:

```yaml
selector:
  app: web
  track: stable
```

Canary Service selects:

```yaml
selector:
  app: web
  track: canary
```

### Ingress configuration

The stable Ingress routes normal traffic to `web-stable`.

The canary Ingress routes selected traffic to `web-canary`:

```yaml
metadata:
  name: web-canary
  annotations:
    nginx.ingress.kubernetes.io/canary: "true"
    nginx.ingress.kubernetes.io/canary-weight: "20"

spec:
  ingressClassName: nginx
  rules:
    - host: myapp.com
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: web-canary
                port:
                  number: 80
```

### How does traffic work?

  Version       Traffic

---

  Stable v1         80%
  Canary v2         20%

To increase canary traffic, change:

```yaml
nginx.ingress.kubernetes.io/canary-weight: "20"
```

For example, change to `"50"` and later `"100"`.

### Premium users: How can they get v2 first?

NGINX supports header-based routing:

```yaml
nginx.ingress.kubernetes.io/canary: "true"
nginx.ingress.kubernetes.io/canary-by-header: "X-User-Tier"
nginx.ingress.kubernetes.io/canary-by-header-value: "premium"
```

A trusted authentication gateway can add:

```http
X-User-Tier: premium
```

Premium users are routed to v2 based on that header.

**Important:** Don't trust headers supplied directly by users. Your
trusted gateway must verify the user's premium status and set the header
itself.

**Remember:** Kubernetes Ingress alone does not provide universal
weighted traffic splitting. These annotations are specific to the NGINX
Ingress Controller.

### Basic Canary vs NGINX Canary

- Basic Canary: Two Deployments and one shared Service. Replica
  proportions provide approximate traffic distribution.
- NGINX Canary: Two Deployments, two Services and two Ingresses.
  Supports controlled traffic percentages and header-based routing.

---

## 5. Progressive Delivery -- Argo Rollouts

**Concept:** Automate the Canary release process. Instead of manually
increasing traffic and checking application health, Argo Rollouts can
manage the steps and monitor metrics.

### Files required

  File                       Purpose

---

  `rollout.yaml`             Defines application and release strategy
  `service-stable.yaml`      Stable version
  `service-canary.yaml`      New version
  `analysis-template.yaml`   Defines health checks and metrics

**Total: 4 files** for this example.

You also need the Argo Rollouts controller and CRDs installed.

### Important difference

Instead of:

```yaml
kind: Deployment
```

Use:

```yaml
kind: Rollout
```

### rollout.yaml -- Main configuration

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Rollout
metadata:
  name: web
spec:
  replicas: 5

  selector:
    matchLabels:
      app: web

  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: web
          image: myapp:v1
          ports:
            - containerPort: 3000

  strategy:
    canary:
      stableService: web-stable
      canaryService: web-canary

      steps:
        - setWeight: 20
        - pause: { duration: 30s }

        - setWeight: 50
        - pause: { duration: 30s }

        - setWeight: 100
```

### What do these steps mean?

  Step               Action

---

  `setWeight: 20`    Send 20% traffic to v2
  `pause: 30s`       Wait and monitor
  `setWeight: 50`    Increase v2 traffic to 50%
  `pause: 30s`       Monitor again
  `setWeight: 100`   Send all traffic to v2

### AnalysisTemplate

Defines health checks, for example:

- HTTP error rate
- CPU and memory
- Application response time
- Prometheus metrics

If analysis fails, Argo Rollouts can abort the rollout and keep stable
traffic on v1.

### How to release v2?

Change in `rollout.yaml`:

```yaml
image: myapp:v1
```

To:

```yaml
image: myapp:v2
```

Apply:

```bash
kubectl apply -f rollout.yaml
```

Argo Rollouts manages the release according to the defined steps.

**Remember:** Argo Rollouts is not just another Deployment strategy
setting. It is an additional Kubernetes controller that manages
progressive releases.

---


## Most important points to remember

1. **Rolling Update:** Change one Deployment file. Kubernetes gradually
   replaces Pods.
2. **Blue-Green:** Two Deployments. Change the Service selector to
   switch all traffic.
3. **Canary:** Two versions. Send a percentage of traffic to the new
   version using traffic management.
4. **Progressive Delivery:** Automate gradual traffic changes and
   health checks using Argo Rollouts.
5. **Ingress:** Routes external traffic to Services. Weighted and
   header-based routing depends on the Ingress controller or another
   traffic-management solution.
