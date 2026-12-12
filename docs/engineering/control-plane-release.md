# Isolated integrated control plane
Branch integration/full-control-plane. The original judge-release branch and original site are not modified.
- React seven-route interface uses a stateless Python endpoint backed by the real CP-SAT/EDF/guard engine, pinned GB archive and independent verification.
- Browser-local workspace persists tasks, settings and cancellations; no shared state, physical worker dispatch, output validation or measured hardware energy. A modeled worker's CPU/RAM reservations are peak scheduled demand, not telemetry.
- Input workflow release/deadline offsets are mapped onto the chosen six-hour replay window; duration and energy are explicit profile assumptions.
- The live NESO outlook is independent from archived planning. Missing live data is reported, not invented.
- Retrospective comparison uses actual archive labels only after deployable plans have returned. Oracle is hindsight-only. Frozen round-1 experiment files remain unchanged.
- Exact cross-environment placement reproducibility currently fails for some equal-cost solutions. Preserve original research files; do not claim identical reruns without a separate verified report.
- Controller/worker integration still depends on Backend 2 publishing its work.
