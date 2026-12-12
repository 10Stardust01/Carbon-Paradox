# Carbon Paradox — live project register

**Purpose:** Resume development in a fresh chat or with a new coding agent without relying on conversation history. This is a repository-backed handoff, not a substitute for checking current Git state.

**Last recorded checkpoint:** 2026-12-12 (IST), isolated integrated control plane deployed and local browser acceptance passed. Earlier checkpoint details below are retained for history.  
**Repository:** https://github.com/10Stardust01/Carbon-Paradox (public by explicit owner choice).  
**Baseline observed before this register commit:** `60e49962847c69f3fbd915a6eb8f1c86567eb191` on `main`. Git history is authoritative; this SHA is a checkpoint, not a claim about the latest head. At this checkpoint all three feature branches pointed to the same baseline. Recheck before modifying anything.

## 1. Project and non-negotiable decisions

METANOIA 2026, Bangalore Institute of Technology, PS14 (Sustainable Technology): deferrable computing workloads with fixed deadlines, grid carbon forecasts, feasible cleaner execution windows and comparison against immediate execution.

Carbon Paradox is a headless batch orchestration engine, not a CRUD dashboard. Its selected contribution is evaluating the complete affected queue when moving a reservation, independently checking the resulting plan, and linking the decision to equivalent completed work and retrospective carbon accounting. The browser is an operational control plane. No unauthorized deadline extension. No forced semiconductor angle. Favor ambitious justified capabilities and excellent UX; keep the product integrated from the beginning. No last-minute integration or artificial scope reduction. The blueprint is the foundation, not the ceiling.

Research and architecture were prepared in earlier ChatGPT/Codex sessions. The user owns Backend 1 and ChatGPT acts as their actual coding agent, not just an adviser. Do not automatically take over teammate-owned files. Collaborate across boundaries when genuinely needed.

## 2. Ownership and coordination

| Owner | Initial branch | Modules | Can proceed independently using |
|---|---|---|---|
| Backend 1 (user + this agent) | feature/scheduling-engine | engine, verify, grid, evidence, replay and corresponding tests | Immutable planner contracts, archived grid data, local fixtures |
| Backend 2 | feature/execution-infrastructure | api, domain, store, worker, tasks, cli; operational integration | Temporary earliest-feasible adapter |
| Frontend | feature/control-plane | web, typed API client, fixtures, design and browser tests | Contract-shaped mocks, then live endpoints |

Backend 2 owns shared wire schemas and dispatch/persistence. Backend 1 owns pure planner types and policy/scoring semantics. Frontend owns visualization and never invents authoritative totals. Keep changes backward compatible where possible; coordinate breaking contract changes. Use short-lived branches and frequent merges. No force-pushing over teammates. Avoid creating shared-file conflicts merely to update this register: individual workstreams keep their own checkpoint files.

## 3. Where to read

- [AGENTS.md](AGENTS.md) — all contributors' working rules.
- [Kickoff agreement](docs/KICKOFF-AGREEMENT.md) — three-person split, canonical boundary conventions and integration.
- [Executive decision](docs/EXECUTIVE-DECISION.md) — product and research rationale.
- [Engineering handover](docs/ENGINEERING-HANDOVER.md) — selected stack and repository plan.
- [Blueprint index](docs/INDEX.md) — detailed document map.
- [Scheduling](docs/architecture/scheduling.md) and [execution/accounting](docs/architecture/execution-accounting.md).
- [API and integration contracts](docs/contracts/interfaces.md), [control-plane design](docs/design/control-plane.md), [increment roadmap](docs/engineering/increments.md).
- [Research evidence](docs/research/evidence.md), [grid providers](docs/research/grid-providers.md), [replay protocol](docs/experiments/replay.md), [shared-worker study](docs/experiments/shared-worker-results.md).

When older documents assume four developers, the three-person kickoff agreement supersedes that staffing assumption. Review rather than silently override conflicting technical specifications; use the kickoff agreement's time/unit reconciliation.

## 4. Initial verified repository state (historical checkpoint)

| Item | State at recorded checkpoint |
|---|---|
| Public repository and main | Verified accessible; write permissions available |
| README, AGENTS, kickoff agreement, handover, architecture, contracts, UI design, research, experiments and roadmap | Present on main |
| Three original national SQLite datasets, attribution and archive license | Present; uploaded blobs matched recorded hashes |
| Research audit and paired study scripts | Present; earlier sessions reported reproduced experiments; fresh runs against the committed versions not yet verified in this checkpoint |
| Three initial feature branches | Exist; no application commits observed before register creation |
| Application modules, package lockfiles, runnable application, CI, deployment | Not yet present/verified |
| Updated presentation | Prepared in previous chat; not uploaded to repository as of this checkpoint |
| Organizer restrictions, local hardware/energy telemetry, team environment | Not fully verified; respect organizer rules, do not claim resolved |

Do not infer a running app from planned capabilities. Verify actual tree, tests, and branch heads after resuming.

## 5. Scientific evidence and claim boundaries

74,749 archived GB national intensity rows (September–November 2026). Preliminary single-job comparison used 395 calibration cases; independent archive audit reports 397, an unresolved eligibility discrepancy. November held 127 decision cases. Under a hypothetical 10 g shift cost, original single-job conventional policy had 62 harmful shifts and guarded policy zero, with estimated net savings of 2.66%. Strong uncertainty-only policy had 2.75% net savings and two harms. No superiority guarantee.

The more relevant two-job shared-worker experiment: point forecast net-cost policy saved 576 g with 34 harmful plans; guarded policy saved 1,124 g with one harmful plan; perfect-information oracle saved 1,590.5 g. Baseline 53,726.5 g. Synthetic workloads and assumed change cost, exploratory, not physical measurements or an untouched holdout.

Historical case 17 Nov 2026: forecast observed 02:53:59 UTC; one-hour window 03:00 forecast/actual 61.5/66.5, 06:30 forecast/actual 53.5/118.5 gCO2/kWh. Predicted 13% benefit, retrospective 78.2% increase before overhead. The 10 g overhead alone would reject this particular shift; do not attribute rejection uniquely to uncertainty modeling.

GB calibrated historical replay is separate from Karnataka context and local live execution. Do not transfer UK calibration to India. Average attributed carbon is not measured marginal emissions avoided. Fresh independent holdout, hardware energy measurement and local forecast-vintage validation remain open.

## 6. Original implementation sequence (historical checkpoint)

1. Fetch current main and all feature branch heads, check teammate progress and open changes; avoid overwriting it. Read the Backend 1 checkpoint below.
2. Confirm the permitted build period and any rule ambiguity relevant to reuse. During authorized development, start our pure planner package on feature/scheduling-engine: typed immutable inputs/outputs, deterministic earliest-feasible policy and tests, aligned with the kickoff contract. Keep Backend 2 able to use a temporary adapter.
3. Implement independently testable exact feasibility verification (capacity, fixed placements, original release/deadline, DAG); add forecast provider and deterministic carbon-cost candidates; integrate progressively with Backend 2.
4. Expand to shared capacity CP-SAT, risk scenarios/gate and paired accounting; verify with exhaustive tiny cases, then replay and benchmarks. Keep each slice runnable, review performance and compare guarded greedy against the whole-plan policy.
5. Continuously record commits, test commands/results, unresolved issues, interface changes and next actions in the workstream checkpoint. Refresh this central register at integration milestones only.

## 7. Checkpoints and handoff

- [Backend 1 progress](docs/progress/backend-1.md) — primary continuation document for the user's coding agent.
- [Backend 2 progress](docs/progress/backend-2.md) — teammate-owned; initial status only.
- [Frontend progress](docs/progress/frontend.md) — teammate-owned; initial status only.

For each meaningful engineering increment: record status, actual commit/branch, changed modules, reproducible tests and outcomes, known bugs, decisions, dependencies and precise next step. Commit checkpoint with the work when possible. Use individual logs to minimize conflicts. Never mark a test passed unless executed, and distinguish planned, implemented, tested and integrated. Preserve previous milestone summaries; prune redundant narrative, not unresolved facts. Do not store credentials, personal data or private team information in this public repository.

### Fresh-chat instruction (copy/paste)

> Continue Carbon Paradox (METANOIA PS14) as my primary Backend 1 coding agent. Repository: 10Stardust01/Carbon-Paradox. Read PROJECT-REGISTER.md, AGENTS.md, docs/progress/backend-1.md and the linked kickoff agreement/scheduling/contracts. Fetch current main and feature branches and inspect commits and actual test evidence before acting. Resume the next unfinished implementation increment; do not redo research or overwrite teammate work. Maintain the register and checkpoint as you progress. Do actual coding and testing, not just advice.

## 8. Current integration checkpoint (authoritative for the isolated release)
- Main 784c02d6d508ecfb8b35153f3d27ecbe41973a77 contains collaborator frontend; Backend 2 branch at 60e49962847c69f3fbd915a6eb8f1c86567eb191 had not published controller code at this check.
- Separate branch integration/full-control-plane merges frontend and production scheduler. Public release f04838a is ready at https://carbon-paradox-control.vercel.app. Original deployment and integration/judge-release are intentionally untouched.
- Astra's docs/design/control-plane.md is the visual baseline. The unified operational workspace is implemented, with previous detailed pages as drill-downs. See docs/engineering/astra-ui-reconciliation.md and docs/engineering/control-plane-release.md.
- 64 unit tests, local Chromium acceptance, full 8255-schedule objective/feasibility reproduction audit passed; exact tied placement reproduction differs. Use the production benchmark README for the newer 981 g guarded result, not the older 1124 g exploratory study as if identical.
- Next: verify hosted browser acceptance, reconcile published Backend 2 controller when available, integrate real durable reservations/worker dispatch/validated outputs and measured energy. No physical execution claim for current replay workspace; browser-local queue is not a durable controller.
