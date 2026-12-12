# Carbon Paradox

METANOIA 2026 · PS14 · Sustainable Technology

A headless carbon-aware compute scheduler that evaluates the entire affected queue before moving work, reserves capacity against original deadlines, independently verifies decisions, dispatches trusted workloads and reconciles estimates against historical observations.

## Team
- Backend 1: scheduling, verification, grid data, carbon accounting, replay and benchmarking (`src/carbon/{engine,verify,grid,evidence,replay}`).
- Backend 2: API, domain, persistence, workers, tasks and CLI (`src/carbon/{api,domain,store,worker,tasks,cli}`).
- Frontend: React control plane and visualization (`web/`).

Read `AGENTS.md` and `docs/` before modifying the system. Implement independently against shared contracts and integrate continuously. The architecture is a foundation, not a ceiling.

## Scientific boundary
Research uses archived GB grid forecasts and synthetic workloads. Retrospective attributed carbon estimates are not measured physical emissions savings. Karnataka grid data is a separate context until comparable local forecast vintages, labels and calibration are available. Do not claim completed capabilities or validated superiority without evidence.

Competition code must be authored in the permitted build period. Preserve real commit history and disclose AI assistance as required.

## Project continuity
[PROJECT-REGISTER.md](PROJECT-REGISTER.md) is the persistent project handoff, with workstream checkpoints under [docs/progress](docs/progress/). New coding sessions should read these and inspect current branches before continuing.
