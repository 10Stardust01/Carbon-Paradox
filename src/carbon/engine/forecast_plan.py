"""Bounded joint candidate search; reference remains a verified incumbent."""
from dataclasses import dataclass, replace
from decimal import Decimal
from itertools import product
from carbon.engine.models import Placement, PlannerRequest, PlannerResponse
from carbon.engine.reference import plan_reference, _fits
from carbon.evidence.carbon import placement_grams, audit_grams
from carbon.grid.forecast import Forecast
from carbon.verify.feasibility import verify


@dataclass(frozen=True, slots=True)
class ForecastDecision:
    planner: PlannerResponse
    reference_grams: Decimal | None
    literal_grams: Decimal | None
    capture_id: str | None
    reason: str
    combinations: int = 0
    candidate_set_complete: bool = False
    solver_s: float = 0.0
    net_grams: Decimal | None = None


def plan_forecast(r: PlannerRequest, signal: Forecast | None, *, step_ms=60000,
                  max_combinations=None, change_cost_g=Decimal(0), timeout_s=1.0, max_candidates=10000, max_age_ms=3600000) -> ForecastDecision:
    if not change_cost_g.is_finite() or change_cost_g < 0 or not 0 < timeout_s <= 60:
        raise ValueError("invalid overhead or solve budget")
    base = plan_reference(r)
    plan = base.reference_plan
    def fallback(reason, grams=None):
        return ForecastDecision(base, grams, None, signal.capture_id if signal else None, reason)
    if plan is None or not base.verification.passed:
        return fallback('NO_VERIFIED_REFERENCE')
    if r.policy == 'earliest':
        return fallback('REFERENCE_POLICY')
    if signal is None or not signal.usable(r.zone, r.now_ms, max_age_ms):
        return fallback('GRID_UNAVAILABLE')
    ref_g = audit_grams(r, plan, signal)
    if ref_g is None:
        return fallback('REFERENCE_CARBON_UNKNOWN')
    if min(step_ms, 1 if max_combinations is None else max_combinations, max_candidates) <= 0:
        raise ValueError('search bounds must be positive')
    ids = frozenset(p.job_id for p in plan)
    fixed = {p.job_id for p in r.fixed_placements}
    workers = {w.worker_id: w for w in r.workers}
    jobs = {j.job_id: j for j in r.jobs}
    options = []
    count = 0
    for old in plan:
        if old.job_id in fixed:
            options.append(((old, placement_grams(r, old, signal)),))
            continue
        j = jobs[old.job_id]
        earliest = max(j.release_ms, r.now_ms)
        candidates = {old}
        for q in r.profiles:
            w = workers[q.worker_id]
            if not w.online or w.zone != r.zone or q.mode_id not in j.allowed_mode_ids or (w.mode_ids and q.mode_id not in w.mode_ids) or (q.job_ids and j.job_id not in q.job_ids):
                continue
            latest = j.deadline_ms-q.duration_ms
            if latest < earliest:
                continue
            if (latest-earliest)//step_ms + count > max_candidates:
                return fallback('CANDIDATE_BUDGET', ref_g)
            starts = {earliest, latest} | set(range(earliest, latest+1, step_ms))
            starts |= {s.start_ms for s in signal.slots} | {s.end_ms-q.duration_ms for s in signal.slots}
            starts |= {p.end_ms for p in plan}
            for t in starts:
                if earliest <= t <= latest and q.cores <= w.cores and q.memory_mib <= w.memory_mib:
                    candidates.add(Placement(j.job_id,w.worker_id,q.mode_id,t,t+q.duration_ms,q.cores,q.memory_mib,q.version))
            if len(candidates)+count > max_candidates:
                return fallback('CANDIDATE_BUDGET', ref_g)
        scored = [(p, placement_grams(r,p,signal)) for p in candidates]
        scored = [(p, g + change_cost_g * (p != old)) for p,g in scored if g is not None]
        scored.sort(key=lambda x:(x[1], x[0].start_ms, x[0].worker_id,x[0].mode_id,x[0].profile_version))
        count += len(scored)
        options.append(tuple(scored))
    best, best_g = plan, ref_g
    def tie(candidate):
        return (sum(a!=b for a,b in zip(candidate,plan)), sum(p.start_ms for p in candidate), tuple((p.worker_id,p.mode_id,p.profile_version,p.start_ms) for p in candidate))
    visited = 0
    exhausted = True
    solver_s = 0.0
    method = 'bounded-joint-enumeration'
    if max_combinations is None:
        from carbon.engine.cp import solve
        method = 'cp-sat'
        best, best_g, reason, solver_s = solve(r, plan, options, timeout_s)
        if best is None:
            return replace(fallback(reason, ref_g), solver_s=solver_s)
        exhausted = reason == 'OPTIMAL'
    else:
        for combination in product(*options):
            if visited >= max_combinations:
                exhausted = False
                break
            visited += 1
            g = sum((x[1] for x in combination), Decimal(0))
            if g > best_g:
                continue
            candidate = tuple(x[0] for x in combination)
            placed = []
            for p in candidate:
                if not _fits(p, placed, workers[p.worker_id]):
                    break
                placed.append(p)
            else:
                if verify(r,candidate,ids).passed and (g < best_g or tie(candidate)<tie(best)):
                    best, best_g = candidate, g
        reason = 'CANDIDATE_SET_EXHAUSTED' if exhausted else 'COMBINATION_BUDGET'
    if not verify(r, best, ids).passed:
        return fallback('PLAN_DISAGREEMENT', ref_g)
    changes = sum(a != b for a,b in zip(best, plan))
    checked = audit_grams(r,best,signal)
    if checked is None or abs(checked + changes * change_cost_g - best_g) > Decimal('0.000000001') or best_g - ref_g > Decimal('0.000000001'):
        return fallback('LEDGER_DISAGREEMENT', ref_g)
    # Guarded policy may inspect the literal alternative, but never authorize it yet.
    selected = best if r.policy == 'forecast_minimum' else plan
    out = replace(base, literal_plan=best, selected_plan=selected,
                  verification=verify(r,selected,ids), method=method,
                  status='literal_feasible' if r.policy == 'forecast_minimum' else 'guarded_reference_fallback')
    return ForecastDecision(out,ref_g,checked,signal.capture_id,
                            reason, visited, exhausted, solver_s, best_g)
