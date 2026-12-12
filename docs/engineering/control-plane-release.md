# Isolated integrated control plane
Branch integration/full-control-plane. The original judge-release branch and original site are not modified.
- React seven-route interface uses a stateless Python endpoint backed by the real CP-SAT/EDF/guard engine, pinned GB archive and independent verification.
- Browser-local workspace persists tasks, settings and cancellations; no shared state, physical worker dispatch, output validation or measured hardware energy. A modeled worker's CPU/RAM reservations are peak scheduled demand, not telemetry.
- Input workflow release/deadline offsets are mapped onto the chosen six-hour replay window; duration and energy are explicit profile assumptions.
- The live NESO outlook is independent from archived planning. Missing live data is reported, not invented.
- Retrospective comparison uses actual archive labels only after deployable plans have returned. Oracle is hindsight-only. Frozen round-1 experiment files remain unchanged.
- Exact cross-environment placement reproducibility currently fails for some equal-cost solutions. Preserve original research files; do not claim identical reruns without a separate verified report.
- Controller/worker integration still depends on Backend 2 publishing its work.

## Verified release — 12 December 2026
- Production: https://carbon-paradox-control.vercel.app ; deployment dpl_BnmC3BWaScg7FYCca1jpe2HhYJbB, READY, release commit f04838aca7743967b19c577151ded644c2e7fee3.
- Original judge release https://carbon-paradox.vercel.app remains separate and unchanged.
- GitHub Actions run 48974744768: 64 unit tests, React build, and local real-API Chromium tests passed. Includes linked timeline keyboard navigation, URL selection, evidence/retrospective toggles, play/pause/single-step, seven routes, case changes, workflow creation/cancellation, persistence and mobile layout.
- Public HTTP inspection: all seven SPA routes returned 200; scheduling API returned a verified EMPIRICAL_GATE_PASSED decision, live NESO endpoint returned 12 native intervals, benchmark endpoint returned 65 summary rows.
- Full reproduction audit run 48973855243: 8255 schedules independently validated, no integer objective discrepancies. Equal-objective placement differences: point 35, adjusted 23, guarded 9, oracle 20. Base guarded savings remained 981 g, adjusted 975.5 g and oracle 1590.5 g; point changed from 623.5 g to 629 g. Frozen published files remain intact. No claim of exact schedule reproducibility.
- Hosted Chromium acceptance workflow added separately; its result must be checked before claiming deployed interactive acceptance.
