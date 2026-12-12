# Carbon Paradox — three-developer kickoff agreement

**Status:** Proposed contract freeze for team review; planning only, 12 December 2026. Application development starts only in the permitted competition period. This supplement resolves integration ambiguities in the original blueprint; it does not replace the original algorithm, science, worker or design specifications. No application code is included. All field names newly introduced below are proposed v1 conventions, not existing endpoints.

## 1. Ownership and parallel development

| Owner | Exclusive ownership | Independent development input |
|---|---|---|
| Backend 1 (our workstream, with ChatGPT coding assistance) | `src/carbon/engine`, `verify`, `grid`, `evidence`, `replay`; tests of these modules | Immutable scheduler snapshots, worker/profile descriptions, grid archive, deterministic scenario definitions |
| Backend 2 | `src/carbon/api`, `domain`, `store`, `worker`, `tasks`, `cli`; worker/controller integration tests | Scheduler interface with a temporary earliest-feasible adapter; no dependence on completed optimization |
| Frontend | `web/` including typed API client, fixtures, visual system, timeline and all routes; browser/consumer tests | Contract-shaped mock snapshots and SSE notifications, progressively replaced with actual API |

Backend 2 owns shared domain and wire schemas; all three approve breaking changes. Backend 1 defines planner-specific immutable input/output types in its own module; Backend 2 implements the conversion from persisted state. Frontend does not import Python internals. Backend 1 does not import FastAPI, database or worker process modules. Backend 2 orchestrates replay runs using Backend 1's replay library, but does not implement a second scoring engine. Backend 1 defines provider data semantics; Backend 2 persists provider captures and serves projections. Backend 2 measures runtime/energy and provides versioned profiles; Backend 1 uses those profiles and calculates accounting. Frontend never recalculates authoritative carbon savings.

## 2. Contract freeze: Backend 1 ↔ Backend 2

The detailed constraints and accounting rules in `architecture/scheduling.md` and `architecture/execution-accounting.md` remain authoritative. The interface is a pure scheduling boundary, not HTTP and not a direct database connection. Backend 2 passes immutable data; Backend 1 returns a decision. The controller alone commits and dispatches. A common earliest-feasible policy must be usable before CP-SAT is ready; Backend 2 may implement a clearly named temporary adapter during kickoff, then replace it with Backend 1's reference implementation.

### Planner request (logical field names)

| Field | Content |
|---|---|
| `schema_version`, `epoch_id`, `op_version`, `namespace` | Immutable snapshot identity; namespace `live` or unique replay ID. |
| `now_ms`, `zone`, `policy`, `config_hash` | Clock instant, single electricity zone, requested policy (`earliest`, `forecast_minimum`, `guarded`), versioned settings. |
| `jobs` | List of job IDs, workflow IDs, immutable release/deadline, priority, parent job IDs, allowed mode IDs, template/input identity, admission and runtime limits, job version. Distinguish existing commitments from new admissions. |
| `workers` | Worker IDs, zone, online/available status, resource capacity, capability version, eligible modes, input locality and contention class. |
| `profiles` | Versioned mode/worker/input-class bounds, cores and MiB, conservative duration and transfer/validation bounds, energy trace or estimate/range, measurement domain and quality. |
| `fixed_placements` | Granted leases, running work and reservations inside freeze window, including occupied worker intervals and resources. |
| `prior_placements` | Last independently verified plan, identified by epoch/version; used for preserving commitments and fallback. |
| `grid` | As-of capture IDs, availability/observation time, valid interval boundaries, metric/unit, zone, provenance, quality, value or null with reason. No future actual labels. |
| `proposal_scenarios`, `authorization_scenarios` | Immutable, distinct evidence references and paired trajectories or resolved evidence data; cutoff, day-block IDs, versions and matching zone. Missing data remains unavailable. |

**Time/unit reconciliation:** blueprint wire timestamps are RFC3339 UTC `Z`, persistence is epoch milliseconds, while its planner uses integer seconds. Preserve the original millisecond timestamps at the boundary. Backend 1 may convert internally to integer seconds for candidate generation: round release/start up, duration bound up, deadline down; preserve exact fixed occupancy and use exact interval overlap in verification/accounting. Returned placements use epoch milliseconds at the internal service boundary and RFC3339 UTC over HTTP. All intervals are half-open `[start,end)`. Cores are integer reservations, memory MiB, duration seconds or milliseconds with explicit suffix, energy kWh, intensity gCO₂/kWh only for compatible sources, carbon grams. Unknown is null + reason, never a fabricated zero. Solver integer coefficients use milligrams; ledger retains unrounded decimal arithmetic. This convention resolves the seconds/ms mismatch in the source documents without changing deadlines.

### Planner response (logical field names)

- Echo `schema_version`, `epoch_id`, `op_version`, `namespace`; include decision status and policy/version.
- `admissions`: per-workflow outcome (admitted, unresolved or infeasible/declined) with reasons. Existing commitments are not silently rejected. Timeout without feasibility witness is unresolved, not a proof of infeasibility.
- `reference_plan`, `literal_plan`, `proposed_plan`, `selected_plan`: each contains a placement for each relevant admitted job, with job/worker/mode identity, start/end in ms, core/memory reservation and profile version. Alternatives may be null with explicit reason; no partial alternative may be represented as a complete plan. The selected plan must preserve existing fixed occupancy; no dispatch when no feasible verified plan exists for affected work.
- `solver`: method, status, elapsed ms, objective/bound with stated units, optimality flag. A feasible incumbent is not necessarily optimal.
- `verification`: independent pass/fail/unknown checks, reason codes, implicated IDs and intervals, immutable input/policy hashes; feasibility and carbon authorization reported separately.
- `evidence`: complete comparison cohort, capture/scenario references, energy methods and bounds, gross/net estimates, mean and empirical lower-decile gain, break-even, assumptions and unavailable reasons. Negative outcomes stay signed. Missing evidence blocks guarded shifting, not otherwise feasible carbon-blind work.

The planner proposes; the independent verifier recomputes capacity and ledger without using the optimizer's constraint builder or cost arrays. Controller checks returned version against current operational version, then commits plan + outbox atomically. Stale response is discarded and re-planned. Worker claims only a committed, verified reservation and rechecks dependencies, capacity, version and lease. Actual grid labels belong only to the separate settlement/replay scoring boundary, never the live planner input. A decision certificate describes conditional checks, not a guarantee of emissions savings.

## 3. Contract freeze: Backend 2 ↔ Frontend

The detailed endpoints, request/response and event envelope in `contracts/interfaces.md` govern HTTP. Implement a single v1 API; generate TypeScript bindings from the actual backend OpenAPI during the event. Before availability, frontend uses local mock responses conforming to the same field semantics. No separate frontend-owned domain schema that diverges from API.

| First consumer path | Required response projection | Owner |
|---|---|---|
| `GET /v1/operations` | `schema_version`, epoch identity, operational version, `event_cursor`, namespace/clock, workers, jobs/queue, committed placements, grid references and quality; IDs resolve to detail endpoints | Backend 2 |
| `GET /v1/events` | Versioned envelope from blueprint: `v`, `seq`, `namespace`, `type`, `at`, `aggregate_id`, `aggregate_version`, `correlation_id`, `payload` | Backend 2 |
| `GET /v1/workflows/{id}` | Graph, immutable deadline/release, state, versions, attempts, validated outputs and digests | Backend 2 |
| `GET /v1/decisions/{id}` | Full reference/literal/proposed/selected placements, solver status, check results, gains, energy boundary, provenance, settlement state | Backend 2 projection of Backend 1 response |
| `GET /v1/workers` and `/v1/grid` | Worker capability/profile/heartbeat; grid intervals, unit, zone, capture time and quality | Backend 2 |
| `POST /v1/replays`, `GET /v1/replays/{id}` | Run ID, separate virtual clock, policy results, completion counts, progress, exclusions and settled metrics | Backend 2 projection of Backend 1 replay |

Use the exact manifest example, idempotency behavior, error object and lifecycle in `contracts/interfaces.md`. Keep `declined` as the persisted terminal job state; distinguish infeasibility reason from unresolved admission. `plan.committed` informs the client a new snapshot/decision exists. For first integration SSE may invalidate/refetch relevant projections instead of patching complex state; cursor and namespace still respected. On lost cursor, fetch new snapshot, resubscribe. Never label last-known data live when disconnected. No tokens or raw lease credentials in UI events. Frontend preserves selection across refresh. Mock data must be marked as mock and not used to claim a live demonstration.

Frontend uses `design/control-plane.md`: Operations home, shared time scale across forecast/reservation/capacity lanes, immutable deadline pins, persistent decision inspector, Replay and Sources. Preserve design system; do not substitute a temporary generic dashboard. GB replay and IN-KA observation use separate namespaces and visibly different units; no local carbon estimate based on UK calibration.

## 4. Kickoff integration sequence (dependency-based, not a ceiling)

| Gate | Backend 1 | Backend 2 | Frontend | Verification |
|---|---|---|---|---|
| A: foundation | Agree planner types; begin pure reference implementation/test cases | Repo/bootstrap, domain schemas, DB, API/SSE, real heartbeat | Design tokens, Operations shell, typed mock state and first real API connection | Fresh controller and worker visible on screen; refresh/reconnect stable |
| B: genuine execution | Earliest feasible admission, capacity and deadlines | CLI, gzip artifact, lease, validation, retry | Real queue/reservations and output inspector | CLI → reservation → real compute → digest validation → UI; browser can close |
| C: literal PS14 | As-of GB adapter, forecast-window policy, carbon integral | Store captures and decisions, invoke planner | Linked grid band, reference vs literal alternatives | November 17 case reproducible; no future leakage; stale source fallback |
| D: queue intelligence | CP-SAT, dependencies, independent sweep | Atomic versioned plan commit, leases and parent integrity | Whole-plan changes and affected jobs | Capacity overlap rejected; fixed deadlines and leases preserved |
| E: guarded evidence | Scenario gate, break-even, retrospective scorer | Evidence persistence and reconciliation | Explain acceptance/rejection, energy provenance | Displacement case rejects, insufficient evidence falls back, mismatched outputs not scored |
| F+: research and expansion | Replay, comparators, stronger models, additional providers | Replay lifecycle, profiling, resilience, multiple workers | Replay, Sources, advanced interactions and product polish | Equivalent workloads, reproducibility, offline operation, end-to-end regression |

The engine, API and UI each develop independently against contracts, but merge as soon as a vertical slice is usable. Keep a functioning main branch. Advanced capabilities are not rejected just for being ambitious; their integration follows real dependencies.

## 5. Git and coordination

Use a single private or appropriately shared repository created at event kickoff (or existing empty repository only if the organizers permit). Backend 2 bootstraps repository/shared configuration; Backend 1 and Frontend work on their own short-lived feature branches. Feature branches merge by small coherent changes, not once per developer at the end. Shared files and migrations require coordinated review; avoid concurrent edits to the same file. Use actual author identities, actual event commits, and record significant AI assistance. No force pushes to main. Each merge: run relevant unit tests, consumer contract check, and a smoke run of the integrated stack. Preserve actual source history. Team must understand their merged code.

## 6. Ready-before-event checklist (no competition app code)

- All three have original blueprint ZIP plus this kickoff agreement. Read only your assigned specification and the relevant interface boundary; confirm field names/ownership in a short team review.
- Ask organizer whether dated research, architecture/interface documents, design studies, archived datasets, benchmark scripts and preinstalled dependencies can be reused. Clarify AI disclosure and whether a blank shared repo before kickoff is permitted. If not confirmed, use this as discussion material and create all implementation artifacts during event.
- Each machine: check `git --version`, `python --version` (target 3.12), `node --version` (target 22 LTS), `npm --version`, `python -m pip --version`; confirm writable project directory, available disk, editor and terminal. Use ordinary tool installation only as allowed. Verify OR-Tools wheel compatibility and dependency access at kickoff; if permitted, install general libraries ahead of time, not application scaffolds.
- Confirm GitHub login and intended repo owner; grant collaborators only on the team's authorized repo. Do not share tokens, passwords or .env files.
- Backend 2 checks target OS and process-tree controls, worker energy telemetry availability and firewall/loopback reachability. No assumed energy meter; unsupported fields remain null.
- Frontend reviews the actual control-plane design study, identifies fonts and offline licensing/fallback, agrees timezone and route names. Do not generate application source before event.
- Keep an offline copy of the original data and attribution; only reuse source files in the submission if licensing and event rules permit. No secrets or private data in the archive.

### Organizer question (copy/paste)

We have prepared research, an architecture document, interface specifications, visual design studies and reviewed publicly available datasets. We have not written the competition application. Can these planning materials, public datasets and separate research scripts be referenced/reused during the event, and may we preinstall general dependencies or create an empty shared GitHub repo? What AI-assistance disclosures and submission requirements apply?

## 7. Preparation verification performed in this session

I extracted the original ZIP and independently ran its existing research audit and paired-queue study unchanged (no application implementation). Both completed. Archive audit reproduced 29,563 / 26,818 / 18,368 records, November immediate baseline 21,615.5 g, 96 conventional shifts, 36 strict reversals and 62 harmful shifts with modeled 10 g overhead. November 17 case reproduced: forecast 61.5 → 53.5 g/kWh; retrospective 66.5 → 118.5 g/kWh. The audit enumerates 212 September + 185 October eligible scenarios (397), not the earlier 395; the two-case difference remains unresolved and should not be hidden. The paired-queue script reproduced 127 cohorts, 53,726.5 g baseline, point-net 576 g savings with 34 harmful plans, guarded 1,124 g with one harmful plan, oracle 1,590.5 g. The two-job experiment uses synthetic durations, 10 g per changed job, and an already examined November test set. It does not establish future risk calibration or physical emissions avoided.

Source rulebook could not be independently opened in the current web session. `research/evidence.md` reports development during the event and permitted libraries/documentation/AI, but ambiguity about pre-event materials remains. No app code, repository changes, dependency installs on team laptops, credentials or organizer approval have been performed. Confirm team agreement, actual laptop environments, repo ownership and rules at kickoff. Any new contract names in this supplement require approval; in case of conflict preserve original science/worker invariants and agree on one version before coding.
