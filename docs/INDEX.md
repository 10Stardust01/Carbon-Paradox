# Carbon Paradox · METANOIA 2026 engineering blueprint

**Start with the [executive decision](EXECUTIVE-DECISION.md). Give the [engineering handover](ENGINEERING-HANDOVER.md) to the implementing team.** The product schedules deferrable work under explicit deadline and capacity commitments. Before moving a job, it evaluates the emissions and feasibility of every reservation that would change. Its decision record connects the forecast available at the time to the worker's eventual output and retrospective accounting.

## Reading order and authority

| Read | Authoritative document | Use it to decide |
|---|---|---|
| 1 | [Executive decision](EXECUTIVE-DECISION.md) | Product direction, alternatives and conditions that would change the recommendation |
| 2 | [Competition and prior work](research/evidence.md) · [Grid providers](research/grid-providers.md) | Rules, originality boundaries, local relevance, data rights and capabilities |
| 3 | [Archive audit and evaluation](experiments/replay.md) · [Shared-worker study](experiments/shared-worker-results.md) | Verified results, remaining replication discrepancy and future evaluation |
| 4 | [Engineering handover](ENGINEERING-HANDOVER.md) | Stack, repository layout, architectural decisions and first integration |
| 5 | [Scheduling](architecture/scheduling.md) · [Execution and accounting](architecture/execution-accounting.md) | Admission, objectives, risk, dispatch, recovery and environmental boundary |
| 6 | [Integration contracts](contracts/interfaces.md) | API, worker protocol, events, persistent identities, manifest and config |
| 7 | [Control-plane design](design/control-plane.md) | Navigation, screen behavior, visual system, wireframe and acceptance |
| 8 | [Implementation increments](engineering/increments.md) | Dependency graph in build order, parallel ownership, test gates and deployment |

For historical reproduction, from this package directory run:

```text
python -B experiments/audit_archive.py experiments/data
python -B experiments/paired_queue_study.py experiments/data
```

These commands use standard-library Python and open the bundled databases read-only. [Data attribution](experiments/data/ATTRIBUTION.md)

## Remaining dependencies
The organizer publishes event-day submission mechanics. The team must validate timing, process isolation and energy telemetry on its own worker OS. The two missing calibration-case identifiers in the earlier study have not been resolved. A fresh prospective holdout is required for a general performance claim. Karnataka capture vintages, comparable retrospective labels and rights for each upstream local source determine which local carbon policies can graduate from observation to dispatch. All application components and design views described in this package are planned capabilities.
