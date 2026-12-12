# Backend 1 — engineering continuation checkpoint

Owner: user + ChatGPT coding agent. Branch: feature/scheduling-engine. Scope: engine, verify, grid, evidence, replay and associated tests.

## Latest checkpoint — 2026-12-12 IST

- Started from main 5fc4fe344a0d21a365e521fd38187c0d6d5d7de0. Other developers' modules untouched.
- Implemented immutable Python planner types, deterministic earliest-feasible reference using atomic workflow admission and committed/fixed reservation protection, and independent exact-time CPU/memory, dependency, mode, profile and deadline checks.
- Interface: import PlannerRequest, Job, Worker, Profile, Placement from carbon.engine.models; call carbon.engine.reference.plan_reference(request). The result echoes epoch/version/namespace, includes admissions, reference and selected placements, verification issues and explicit unresolved states. Backend 2 converts its own domain state; no persistence/API import. See models.py for the actual first-slice signature. Profiles must be prefiltered for input identity/locality. Missing advanced policy returns explicit reference fallback; no carbon result.
- Tests: local container Python 3.13.5, PYTHONPATH=src python -m unittest discover -s tests/unit -v; 12/12 passed. Git blobs for the four Python files exactly match the locally tested SHA-1 values. Not yet tested on target Python 3.12 or integrated controller.
- Limitations: heuristic reference only, not exhaustive admission; no CP-SAT, carbon ledger, forecast adapter, guard, scenario evidence, bounded search, full mode/energy metadata or replay yet. Completed parents must be represented in the snapshot for this first slice; coordinate proper completed-parent facts with Backend 2. No declaration of proof of infeasibility. Need broader property tests and validation hardening.
- Next: typed grid forecast boundary and exact overlap carbon accounting; implement bounded joint forecast-minimum solver, independent ledger, then guard and historical replay. Expand contract additively, coordinate shared types and packaging with Backend 2. Check branch heads and integrate small tested increments.

## Session history

- Repository preparation and exploratory historical evidence: see PROJECT-REGISTER.md and docs/experiments.
- First coding checkpoint: four tested Python files under src/carbon/engine, src/carbon/verify and tests/unit; read actual branch head to recover commit. No shared root packaging changes or teammate changes.

## Increment 2 — historical forecasts and queue-wide literal policy
- Implemented `carbon.grid.forecast.gb_as_of` (read-only SQLite adapter, observed-time cutoff); immutable Forecast/GridSlot; exact fractional interval accounting and independent interval ledger; `carbon.engine.forecast_plan.plan_forecast` returns ForecastDecision wrapping PlannerResponse.
- Bounded deterministic joint enumeration over generated candidates (not global optimum); preserve verified reference and explicit missing/stale/wrong-zone/unknown-energy/search-budget handling. Guarded mode still retains reference.
- Re-ran all 20 local unit tests with `PYTHONPATH=src python -m unittest discover -s tests/unit -v`; all passed. Published code blobs match tested files exactly. OR-Tools unavailable in local runtime; no CP-SAT claim. Energy model is additive constant-power only, not complete physical net carbon accounting.
- Next: risk gate with disjoint mature paired residual episodes, explicit bounded costs and fail-closed unknowns; harden solver, replay and integration. No controller integration verified. PR #1 remains open.

## Increment 3 — independent empirical risk gate
- `carbon.engine.guard.plan_guarded(request, signal, proposal, authorization, change_cost_g=Decimal(...))` wraps the literal forecast policy, freezes one mean-residual-adjusted candidate, verifies feasibility, and independently computes complete paired plan gains. Requires separate chronological proposal and authorization days, labels matured before decision, correct zone, unique day/episode IDs, minimum 20 authorization days, explicit nonnegative modeled change cost, positive mean and positive empirical lower decile. Failure retains reference.
- Six synthetic guard tests plus previous 20 passed locally (26 total). Source and test blobs verified against tested hashes. This is not yet an archive-driven guard benchmark: callers must supply matched residual vectors and appropriate cost assumptions. No calibrated probability guarantee, no measured overhead, no energy uncertainty range or net-cost proposal optimization yet. Guard proposal currently minimizes adjusted gross carbon, then tests modeled change cost. OR-Tools absent locally. Controller not integrated.
- Latest next action: implement archive-backed mature residual episode extraction with provider/lead matching and chronological cutoff, run actual paired replay, then improve candidate search/CP-SAT and energy-bound handling. Reconcile latest team branches before changing shared contracts.

## Round 1 evaluation · 12 December 2026
Local feature/round1-evaluation at implementation commit 4b7c4c1, based on feature/scheduling-engine e922031. Remote execution and control-plane heads both 60e4996 at final check. AI-assisted implementation and evaluation. CP-SAT is now the default forecast solver. Explicit max_combinations selects the legacy enumeration path. Install src/carbon/engine/requirements.txt. Existing planner request/response boundary retained. The guard adds minimum_gain_g and adjusted evidence. Controller dispatch and UI integration remain with their respective owners.

Python 3.12, OR-Tools 9.14.6206, 32 tests passed. Full five-policy replay and 13 configurations completed, including CSV accounting/occupancy reconstruction and exhaustive base-case oracle cross-check. See [commands, charts, metrics and caveats](../experiments/round1/README.md). Next integration check is controller conversion of a real immutable queue into PlannerRequest and persistence of verified outputs under the controller's epoch check. Obtain fresh observations before interpreting tail behavior prospectively.


## Integration boundary increment · 12 December 2026
- Continue on feature/round1-evaluation from 2c172b4, keeping Astra's benchmark artifacts intact. Add controller-attested completed-parent facts (no historical jobs occupying active reservations), independent verification and CP-SAT handling; existing PlannerRequest callers remain compatible. Add pure plan_epoch dispatcher with explicit policy/fallback and missing-solver handling. Controller still owns persistence/dispatch, authenticated completion facts and epoch compare-and-commit.
- Added five integration tests and a Python 3.12 scheduling-checks workflow. Tests not run in this chat environment (no OR-Tools and no direct GitHub network); check Actions results before declaring pass. Next: live grid ingest and matched calibration, retrospective ledger, coordinate controller integration. Main and teammate branches untouched.


## Grid ingestion and calibration increment
- GitHub Actions run 48958192213 passed all 37 tests on Python 3.12, including completed parent/CP-SAT integration. Added strict NESO live national forecast capture (receipt timestamp, source bytes/hash, forecast-only signal), immutable archive trajectory loader and lead-matched calibration with chronological purging, plus plan_with_archive adapter. Guarded coverage is limited to the partial current interval plus twelve future slots; unsupported lead/zone/missing data returns reference, not fabricated risk evidence. Real controller still owns polling, storage and dispatch. Guard literal alternative now uses the same modeled change fee as adjusted proposal; historical round1 CSVs remain the frozen 4b7c4c1 protocol, not regenerated latency measurements.
- Added five ingestion/calibration tests. New increment CI pending. Live HTTP connectivity not tested by fixture-based CI. Next: independently scored retrospective outcome and controller handoff.


## Retrospective settlement increment
- GitHub Actions run 48958383445 passed all 42 tests (Python 3.12). Added immutable CompletedExecution and RetrospectiveGrid evidence boundary and independent settle function. Scoring requires matching epoch, identical verified cohort, validated output, mature actual labels, compatible energy boundary and explicit additional cost. Keeps negative savings and deadline misses, reports pending or unscored rather than substituting forecasts. Baseline remains modeled counterfactual. NESO retrospective parsing is separate from forecasts.
- Five new settlement tests; CI pending. Next: energy sensitivity guard and final callable integration/handoff checks. Real worker attestations, meter availability, raw label persistence and controller dispatch remain Backend 2 dependencies.


## Energy uncertainty and live guard increment
- Added optional per-profile energy bounds and a second independent gain check using conservative reference-low, alternative-high energy and explicit overhead upper bound. Unchanged placements cancel. plan_with_archive requires bounds by default; direct nominal guard remains available for controlled replay. Failed robustness checks return reference with evidence/reason, not a green decision. These are assumptions supplied by profiles, not calibrated confidence bounds.
- Added four bound checks and a real November-vintage archive matching test; CI pending. Benchmark CSV remains the original frozen nominal-energy experiment; no changed scientific result is claimed. Next: controller handoff example and full CI review.


## Feedback and trace accounting increment
- Prior settlement run 48958541801: 47 tests passed. Energy uncertainty run 48958705945: 52 tests passed, including real November-vintage match and energy bound rejection. Added explicit past-24h actual adapter, conversion of immutable live forecast plus mature retrospective slots into new partial residual vectors, chronological refresh with explicit cutoffs, and optional piecewise actual-energy trace reconciliation. Does not auto-tune risk thresholds or mix future labels. Controller still must persist captures and attest measurements/output identity.
- Three additional feedback/trace tests, new CI pending. Next: full replay regression and end-to-end scheduler boundary example; publish stable workstream handoff.


## Multi-epoch virtual queue and benchmark regression
- Feedback/trace CI run 48958913399 passed all 55 tests. Added deterministic event-driven stream replay with staggered arrivals, forecast revisions/dropout, fixed running reservations, completed dependency facts, separate retrospective equal-cohort scoring and explicit modeled reservation-change costs. Static worker capacity and deterministic profile durations remain assumptions; no simulated worker failures or runtime overruns yet. This stream protocol is separate from the frozen 127-batch experiment.
- Added four stream tests and CI full 8,255-decision replay regression comparing all non-timing CSV fields against published results. CI pending. Next: verify regression results, publish controller integration contract and stable scheduling branch.

## Verified integration and release checkpoint
- Original feature/round1-evaluation at 7279406; separate integration/full-control-plane combines engine with collaborator frontend. 64 unit tests and local browser acceptance passed on f04838a (run 48974744768). Public deployment ready at https://carbon-paradox-control.vercel.app; original judge-release unaffected.
- Independent reproduction audit run 48973855243 validated all 8255 schedules and found no integer objective differences, but tied placements vary across environments. Base guarded total remains 981 g, point rerun 629 g vs frozen 623.5 g. Keep the frozen evidence. Live NESO API response verified on deployed service.
- Backend 2 has not published controller implementation as of this checkpoint. Current replay endpoint is stateless with browser-local workspace, modeled capacities and energy. No durable commit, real dispatch or output-attestation integration yet. Hosted browser workflow is being checked; do not claim its result prematurely.
