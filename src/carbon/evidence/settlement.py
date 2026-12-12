"""Retrospective attribution for an immutable scheduling decision.

Baseline remains counterfactual, even when completed work is metered.
No forecast values or causal avoided-emissions claims enter this ledger.
"""
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal
from carbon.engine.models import PlannerRequest, PlannerResponse
from carbon.evidence.carbon import energy_for
from carbon.verify.feasibility import verify


@dataclass(frozen=True, slots=True)
class ActualSlot:
    start_ms: int
    end_ms: int
    intensity: Decimal | None
    observed_ms: int


@dataclass(frozen=True, slots=True)
class RetrospectiveGrid:
    zone: str
    source_id: str
    slots: tuple[ActualSlot, ...]
    unit: str = 'gCO2/kWh'

    def valid(self, cutoff_ms):
        return (bool(self.source_id) and self.unit == 'gCO2/kWh' and bool(self.slots)
                and all(s.start_ms < s.end_ms <= s.observed_ms <= cutoff_ms
                        and (s.intensity is None or
                             (s.intensity.is_finite() and s.intensity >= 0))
                        for s in self.slots)
                and all(a.end_ms <= b.start_ms for a,b in zip(self.slots,self.slots[1:])))


@dataclass(frozen=True, slots=True)
class EnergySlice:
    start_ms: int
    end_ms: int
    energy_kwh: Decimal


@dataclass(frozen=True, slots=True)
class CompletedExecution:
    job_id: str
    worker_id: str
    start_ms: int
    end_ms: int
    output_sha256: str
    output_validated: bool
    energy_kwh: Decimal | None
    energy_method: Literal['wall_meter','device_counter','modeled','unknown']
    energy_boundary: str
    trace: tuple[EnergySlice, ...] = ()


@dataclass(frozen=True, slots=True)
class Settlement:
    status: Literal['settled','pending','unscored']
    reason: str
    source_id: str | None = None
    baseline_g: Decimal | None = None
    execution_g: Decimal | None = None
    additional_g: Decimal | None = None
    net_g: Decimal | None = None
    savings_g: Decimal | None = None
    savings_pct: Decimal | None = None
    deadline_misses: int = 0
    energy_boundary: str | None = None
    energy_methods: tuple[str, ...] = ()
    baseline_method: str = 'counterfactual_profile'
    additional_cost_method: str | None = None
    attribution: str = 'average_grid_retrospective'
    execution_energy_distribution: str | None = None


def _integrate(grid, start, end, energy):
    """Independent constant-power overlap accounting; missing labels stay pending."""
    if end <= start or not energy.is_finite() or energy < 0:
        return None
    cursor = start
    grams = Decimal(0)
    for slot in grid.slots:
        if slot.end_ms <= cursor:
            continue
        if slot.start_ms > cursor or slot.intensity is None:
            return None
        stop = min(end,slot.end_ms)
        grams += energy * Decimal(stop-cursor) * slot.intensity / Decimal(end-start)
        cursor = stop
        if cursor == end:
            return grams
    return None


def settle(request: PlannerRequest, decision: PlannerResponse,
           executions: tuple[CompletedExecution, ...], grid: RetrospectiveGrid | None,
           *, cutoff_ms: int, baseline_boundary: str,
           additional_g: Decimal | None,
           additional_cost_method: Literal['measured','modeled','none'] | None) -> Settlement:
    """Score the same admitted cohort after output validation and mature grid data.

    Caller attests equivalent output/input identity and energy measurement boundary.
    Extra retries, transfers, awake/idle differences and orchestration must be
    included once in additional_g or energy values; unknown additional cost stays
    unscored. Actual deadline misses remain visible, not silently filtered out.
    """
    sid = grid.source_id if grid else None
    def stop(status,reason,misses=0):
        return Settlement(status,reason,sid,deadline_misses=misses)
    if (decision.epoch_id,decision.op_version,decision.namespace) != (
            request.epoch_id,request.op_version,request.namespace):
        return stop('unscored','EPOCH_MISMATCH')
    baseline,selected = decision.reference_plan,decision.selected_plan
    if not baseline or not selected or not decision.verification.passed:
        return stop('unscored','NO_VERIFIED_COHORT')
    ids = frozenset(p.job_id for p in baseline)
    if not verify(request,baseline,ids).passed or not verify(request,selected,ids).passed:
        return stop('unscored','PLAN_INVALID')
    actual = {e.job_id:e for e in executions}
    if len(actual)!=len(executions) or set(actual)-ids:
        return stop('unscored','COHORT_MISMATCH')
    if ids-set(actual):
        return stop('pending','AWAITING_COMPLETIONS')
    jobs = {j.job_id:j for j in request.jobs}
    workers = {w.worker_id:w for w in request.workers}
    misses = sum(e.end_ms>jobs[e.job_id].deadline_ms for e in executions)
    if any(not e.output_validated or len(e.output_sha256)!=64 or
           any(c not in '0123456789abcdef' for c in e.output_sha256)
           for e in executions):
        return stop('unscored','OUTPUT_NOT_VALIDATED',misses)
    if any(e.end_ms<=e.start_ms or e.end_ms>cutoff_ms
           or e.start_ms<jobs[e.job_id].release_ms
           or e.worker_id not in workers or workers[e.worker_id].zone!=request.zone
           for e in executions):
        return stop('unscored','INVALID_EXECUTION',misses)
    if (not baseline_boundary or any(e.energy_boundary!=baseline_boundary for e in executions)):
        return stop('unscored','ENERGY_BOUNDARY_MISMATCH',misses)
    if any(e.energy_method not in ('wall_meter','device_counter','modeled')
           or e.energy_kwh is None or not e.energy_kwh.is_finite() or e.energy_kwh<0
           for e in executions):
        return stop('unscored','EXECUTION_ENERGY_UNKNOWN',misses)
    for e in executions:
        if e.trace and (e.trace[0].start_ms!=e.start_ms or e.trace[-1].end_ms!=e.end_ms
                or any(x.start_ms>=x.end_ms or not x.energy_kwh.is_finite() or x.energy_kwh<0 for x in e.trace)
                or any(a.end_ms!=b.start_ms for a,b in zip(e.trace,e.trace[1:]))
                or sum((x.energy_kwh for x in e.trace),Decimal(0))!=e.energy_kwh):
            return stop('unscored','ENERGY_TRACE_MISMATCH',misses)
    if (additional_g is None or not additional_g.is_finite() or additional_g<0
            or additional_cost_method not in ('measured','modeled','none')
            or (additional_cost_method=='none' and additional_g!=0)):
        return stop('unscored','ADDITIONAL_COST_UNKNOWN',misses)
    if grid is None:
        return stop('pending','AWAITING_RETROSPECTIVE_GRID',misses)
    if grid.zone!=request.zone or not grid.valid(cutoff_ms):
        return stop('unscored','INVALID_RETROSPECTIVE_GRID',misses)
    base_grams=Decimal(0)
    for p in baseline:
        energy=energy_for(request,p)
        if energy is None:
            return stop('unscored','BASELINE_ENERGY_UNKNOWN',misses)
        grams=_integrate(grid,p.start_ms,p.end_ms,energy)
        if grams is None:
            return stop('pending','BASELINE_GRID_INCOMPLETE',misses)
        base_grams+=grams
    run_grams=Decimal(0)
    for e in executions:
        slices=e.trace or (EnergySlice(e.start_ms,e.end_ms,e.energy_kwh),)
        for piece in slices:
            grams=_integrate(grid,piece.start_ms,piece.end_ms,piece.energy_kwh)
            if grams is None:
                return stop('pending','EXECUTION_GRID_INCOMPLETE',misses)
            run_grams+=grams
    net=run_grams+additional_g
    savings=base_grams-net
    return Settlement('settled','RETROSPECTIVE_ATTRIBUTION',sid,base_grams,run_grams,
        additional_g,net,savings,100*savings/base_grams if base_grams else None,
        misses,baseline_boundary,tuple(sorted({e.energy_method for e in executions})),
        'counterfactual_profile',additional_cost_method,
        execution_energy_distribution=('piecewise_constant' if all(e.trace for e in executions)
            else 'mixed' if any(e.trace for e in executions) else 'constant_power_assumption'))
