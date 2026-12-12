# Engineering handover
Build a persistent batch scheduler for PS14. Submit a versioned workflow through a CLI or HTTP API. Reserve workers and time against immutable deadlines. Compare earliest feasible execution, lowest forecast-carbon execution and a guarded proposal. Commit a verified plan, run a trusted computation, validate the output and reconcile the change against later grid observations. The operational control plane reads durable state. Use the attached research programs only to reproduce research; author the competition application during the event under the organizer's rules. [Rules and judging](research/evidence.md)

## Selected decisions and module ownership

| ADR | Decision | Rationale and change trigger |
|---|---|---|
| 01 | Python 3.12, FastAPI, Pydantic v2, Uvicorn, standard sqlite3 with numbered SQL migrations, OR-Tools CP-SAT and psutil | One language for typed API, worker and optimizer. Keep a single controller writer and planner subprocess. Use PostgreSQL with leader fencing if write concurrency or high availability warrants it. |
| 02 | UTC wall clock for live events, monotonic worker duration and virtual clock for replay | Scientific decisions can use only observations delivered by their clock. Replay never leases a real worker. |
| 03 | Earliest feasible deadline-respecting reference, joint forecast-minimum policy and guarded candidate | The first two implement the comparison required by PS14. Risk-sensitive deferral needs evidence on both complete schedules. Preserve solver status and certificate as separate artifacts. |
| 04 | Run allowlisted side-effect-free local processes, controller-fenced attempt and content-addressed output | Works on ordinary laptops and supports real work without granting submitters arbitrary execution. Containers or cluster-native Jobs can replace executor under the same attempt protocol. |
| 05 | GB calibrated replay, independent IN-KA context adapter, energy-method labels | Provider, physical zone, vintage, and energy boundary determine what can be claimed. |
| 06 | React/TS + Vite, TanStack Query/Table, Radix primitives, D3 SVG, SSE/resumable snapshots | Four linked workspaces share the same IDs, time axis and evidence. Browser can disconnect while service continues. |
| 07 | Immutable snapshots and outbox in the transaction changing operational state | A worker must never consume a half-written decision. Hashes enable reproduction; row versions and leases handle races. |

### Initial application repository (to create at kickoff)
```text
pyproject.toml                 lockfile, Python extras for research
src/carbon/
  api/                         routers, auth, SSE, projections, OpenAPI
  domain/                      UTC types, manifest, job/attempt state machines
  store/                       migrations, journal, artifacts, recovery
  engine/                      admission, reference, candidates, solve, epochs
  verify/                      exact sweep and independent ledger recomputation
  grid/                        descriptors, archive, NESO, Karnataka adapters
  evidence/                    scenarios, accounting, settlement, exports
  worker/                      registration, leases, process supervision, metrics
  tasks/                       gzip, aggregate, equivalence checks, profiles
  replay/                      virtual clock, simulated workers, isolated scorer
  cli/                         submit, status, fetch, worker, replay
web/src/
  api/                         generated types, query keys, SSE resync
  components/                  timeline, ledger, filters, primitives
  routes/                      operations, decision, replay, sources
  styles/                      tokens, layout, focus and motion
tests/{unit,contract,integration,e2e}/
fixtures/{manifests,grid,outputs}/
config/                        example TOML and attribution manifest
```

Create a venv, install and lock the above dependencies for the team's OS, plus pytest, Hypothesis and httpx for tests. Use Node 22 LTS-compatible dependency selection, npm lockfile, TypeScript strict mode, Vitest, Testing Library and Playwright. Record actual versions at kickoff; verify OR-Tools wheel availability with a two-job smoke solve on that laptop. If it cannot load, use exhaustive enumeration for small queues and guarded greedy elsewhere, expose method/status to users. Serve one local release via controller with API at /v1, SPA static build, separate worker process and local data directory. A private VM with persistent disk and TLS can host the same topology. Keep first-party dependencies pinned and offline replay captures attributed. Inspect third-party licenses, record organizer-requested AI disclosures and event commits.

## First runnable sequence
1. Define domain types, numbered migration, /operations projection and SSE cursor. Bring up FastAPI, Vite and a worker heartbeat. Confirm that the intended Operations view reports the registered worker and no jobs.
2. Add artifact upload and gzip manifest ingestion with a unique idempotency key. Commit admission, reservation and event in one transaction. Claim a fenced lease, run a real process, validate by round trip and show output digest in the selected attempt. Test replayed completion and browser refresh.
3. Feed a pinned GB vintage through the clock interface. Enumerate feasible half-hour starts for the historical fixture. Add a grid band and both reference placements. Compare against the independent November arithmetic. Expose live and virtual time visibly.
4. Extend to queue-wide candidates, immutable DAG constraints, independent sweep and risk gate. Preserve previous reservations on timeout. Settle whole cohorts against mature observations. Add the replay controls, worker profiles and Karnataka context against the same contracts. Check every gate in the increment table. [Implementation backlog](engineering/increments.md)

## Core interfaces to preserve
**Entry:** POST /v1/workflows(manifest, Idempotency-Key) → workflow identity and asynchronous admission. Each job references known template, content hashes, authorized modes, zone, original release and deadline. **Planner:** immutable epoch → baseline, forecast-minimum and proposed placements, solver bound and evidence references. **Verifier:** independent reconstruction → feasibility, empirical gains, break-even, reasons. **Dispatch:** validated epoch → fenced worker claim; completion commits a single validated digest. **Read:** snapshot plus SSE; missed cursor triggers snapshot resync. **Assessment:** separate scorer sees mature labels, computes equal-work totals, records signed negative outcomes. [Schemas, routes, events and configuration](contracts/interfaces.md)

For each candidate enforce exactly one worker/mode/start per admitted job, parent completion, CPU and memory capacity, original release/deadline and existing leases. Optimize forecast or scenario-weighted full-plan grams. Compare paired scenario gains on disjoint authorization episodes and retain a feasible reference when evidence is insufficient. Use interval overlaps in the carbon ledger, exact sweep for feasibility and version compare-and-swap for committing the winner. Replan at material state changes. A deadline is operationally conditional on duration, capacity, transfer and launch assumptions. [Algorithm and fixtures](architecture/scheduling.md) · [Worker and energy contracts](architecture/execution-accounting.md)

## Product and validation gates
Operations is the home route. Select a reservation to inspect why it moved, which competing jobs changed, the original deadline and eventual output. Replay aligns policies at one clock cursor. Sources identifies what evidence a region actually supplies. Use a common scale, persistent keyboard selection, readable ledger tables and explicit unavailable states. [Design system, wireframe and screen acceptance](design/control-plane.md)

An integrated release must pass a real CLI-to-artifact run, an identical-input retry, recovery after worker loss, queue-shared resource and dependency fixtures, stale/missing signal fallback and a leakage-free archive replay. Independent verification rejects stale versions and negative guarded margins. Headline environmental totals require equivalent validated outputs and matching modeled boundary. Contrast actual CPU time, estimated or metered energy, and retrospective attributed grams in the record. Record failures, unresolved admissions and omitted energy domains. [Experimental protocol](experiments/replay.md)

## What the implementing team can rely on
**Reproduced evidence:** archive hashes, row counts, single-job reference baselines, November failure, and a separate two-job exploratory comparison. **Supported conclusion:** forecast error and assumed shift cost can reverse rankings. **Planned capabilities:** live dispatch, independent verification, settlement and the capable UI described here. **Provisional:** guarded loss threshold, time budget, overheads, runtime model, sufficient calibration size and actual laptop throughput. **Unverified:** superiority on untouched workloads, local Karnataka consumption forecast vintages, host meter support and venue submission mechanics. **Open question to resolve empirically:** whether whole-plan optimization buys enough beyond guarded greedy at identical completion and deadline performance. Run that comparator before changing defaults.
