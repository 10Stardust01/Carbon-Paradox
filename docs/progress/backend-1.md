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
