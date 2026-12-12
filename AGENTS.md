# Carbon Paradox — contributor and agent guide

METANOIA 2026, PS14. Build a working headless batch scheduler and an excellent operational control plane. The core contribution is queue-wide, risk-aware scheduling with independent checks and evidence for equivalent completed work.

## Read first
- [Kickoff agreement](docs/KICKOFF-AGREEMENT.md): three-person ownership, interface reconciliation and integration.
- [Executive decision](docs/EXECUTIVE-DECISION.md): central research direction.
- [Engineering handover](docs/ENGINEERING-HANDOVER.md): chosen architecture and development sequence.
- [Blueprint index](docs/INDEX.md): links to detailed specifications as they become available.

## Ownership
Backend 1: src/carbon/{engine,verify,grid,evidence,replay} and their tests. The scheduler is a pure library without FastAPI, storage or browser dependencies.
Backend 2: src/carbon/{api,domain,store,worker,tasks,cli}, migrations and controller integration. Owns shared wire types, converts durable state to immutable planner requests, and alone commits and dispatches plans. Use a temporary earliest-feasible adapter until the engine lands.
Frontend: web/, its design system, typed API client, fixtures and browser tests. Begin with contract-shaped fixtures and progressively replace with real responses. Never recompute authoritative carbon totals in the browser.

Ownership prevents conflicting work, not collaboration. Keep contracts compatible where possible; communicate breaking changes, update fixtures/tests together, and make technically justified improvements. Use short-lived feature branches and merge frequently without overwriting teammates' work. Keep each increment runnable. No last-minute integration.

## Integrity
Retain original deadlines, enforce shared capacity and dependency constraints, distinguish live and virtual clocks, and never silently invent missing data or assume a forecast is actual. GB replay uses synthetic workloads and modeled energy; do not describe it as measured physical emissions or Karnataka validation. Record assumptions, source versions and failed outcomes. Do not claim planned functionality is implemented. Preserve license/attribution, real commit history and organizer-required disclosures. Do not commit secrets or local credentials.

## Continuation and progress
Read [PROJECT-REGISTER.md](PROJECT-REGISTER.md) and the relevant [workstream checkpoint](docs/progress/) at the beginning of a new session. Verify current Git heads before acting. Maintain the workstream checkpoint with real implementation status, commit, tests, issues, decisions, dependencies and precise next action at meaningful milestones; update the central register after shared integration milestones. Keep logs concise and never claim unrun tests or pending work are complete. Do not commit private information.
