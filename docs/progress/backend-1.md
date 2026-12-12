# Backend 1 — engineering continuation checkpoint

Owner: user and ChatGPT coding agent. Initial branch: `feature/scheduling-engine`. Scope: `src/carbon/{engine,verify,grid,evidence,replay}` and associated tests. Keep pure planner independent of FastAPI, SQLite and React.

## Latest checkpoint — 2026-12-12 IST

- Observed code baseline: `60e49962847c69f3fbd915a6eb8f1c86567eb191`. No application code observed in repository at that point; branch existed at same commit as main.
- Completed preparation: research, archive datasets and hashes, planning documents, three-person kickoff contract and repository setup.
- Pending: Python package/dependency setup coordinated with Backend 2, immutable planner models, reference policy, verifier, fixtures, tests, grid adapter, CP-SAT, guarded policy, settlement and replay. No implemented scheduler or passing application tests are claimed.
- Tests executed in this checkpoint: none; previous experimental reproductions are documented in project register. Run committed research scripts before relying on numbers.
- Dependency: review `docs/KICKOFF-AGREEMENT.md` and `docs/architecture/scheduling.md` for canonical interface and policy. Backend 2 owns controller/domain/wire and can work against a temporary adapter.
- Next concrete task: inspect current branches, establish our package interfaces and deterministic tiny earliest-feasible scheduling fixtures; test release/deadline, DAG, capacity, immutability and failure paths. Make incremental commit and report tests. Respect competition build rules.

## Session log

Append entries only after meaningful changes. Include timestamp, branch/commit (or pending changes), files, behavior, commands and exact results, issues, contract changes and next action. Record unmerged work and how to recover it; do not write secrets. Update current checkpoint above to keep fresh-chat reads short. Use actual Git history when it disagrees with stale notes.
