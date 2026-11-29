# My experiment log

Fill this in while you run the demos. Writing down real numbers is what makes the differences stick.
Source of the numbers: the **Final report** of `tools/monitor.js` (press Ctrl+C when the rollout is done).

| Strategy | Downtime (s) | v1 + v2 side by side (s) | HTTP errors | Max pods during update | What surprised me |
|---|---|---|---|---|---|
| 01 Recreate | | n/a (gap instead) | | | |
| 02 Rolling Update | | | | | |
| 03 Blue-Green (at the switch) | | | | | |
| 04 Canary (1 of 5 pods) | | | | | |
| 05 Progressive (good v2) | | | | | |
| 05 Progressive (bad v3, auto rollback) | | | | | |

## Questions to answer after the experiments

1. Why does Recreate have downtime even with 20 replicas?
2. Which setting made the rolling update lose requests when I removed it (preStop? readiness?)
3. Why did the rolling update roll out the bad v3 to everyone, and canary did not?
4. How much extra capacity did Blue-Green need compared to Rolling Update?
5. What is the exact difference between Canary and Progressive Delivery in the commands I typed?
6. Which strategy would I choose for: my own side project / a payment API / a batch worker with a single instance?
