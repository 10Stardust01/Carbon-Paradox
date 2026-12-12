"""Controller-facing pure planning entry point. Never commits or dispatches."""
from dataclasses import dataclass, replace
from decimal import Decimal
from carbon.engine.models import PlannerRequest, PlannerResponse
from carbon.engine.reference import plan_reference
from carbon.engine.forecast_plan import ForecastDecision, plan_forecast
from carbon.engine.guard import GuardDecision, ResidualEpisode, plan_guarded
from carbon.grid.forecast import Forecast
from carbon.evidence.robustness import RobustAssessment, assess
from carbon.verify.feasibility import verify


@dataclass(frozen=True, slots=True)
class EpochDecision:
    planner: PlannerResponse
    reason: str
    forecast: ForecastDecision | None = None
    guard: GuardDecision | None = None
    robustness: RobustAssessment | None = None


def plan_epoch(request: PlannerRequest, signal: Forecast | None = None, *,
               proposal: tuple[ResidualEpisode, ...] = (),
               authorization: tuple[ResidualEpisode, ...] = (),
               change_cost_g: Decimal | None = None,
               minimum_gain_g: Decimal = Decimal(0),
               require_energy_bounds: bool = False,
               change_cost_upper_g: Decimal | None = None,
               **search) -> EpochDecision:
    """Select one policy, preserve epoch identity and fail closed on missing evidence.

    The controller must supply an immutable queue, authenticated completed-parent
    facts, pinned profiles, matching historical episodes and a consistent cost model.
    It must compare op_version before committing reservations. A returned reference
    is not a new admission guarantee if the planner marks it unresolved.
    """
    def reference(reason):
        return EpochDecision(plan_reference(request), reason)

    if request.policy == 'earliest':
        return reference('REFERENCE_POLICY')
    if request.policy not in ('forecast_minimum', 'guarded'):
        return reference('UNKNOWN_POLICY')
    if not isinstance(minimum_gain_g, Decimal) or not minimum_gain_g.is_finite() or minimum_gain_g < 0:
        return reference('INVALID_RISK_MARGIN')
    if change_cost_g is not None and (not isinstance(change_cost_g, Decimal)
            or not change_cost_g.is_finite() or change_cost_g < 0):
        return reference('INVALID_CHANGE_COST')
    if request.policy == 'guarded' and change_cost_g is None:
        return reference('UNKNOWN_CHANGE_COST')
    if signal is None:
        return reference('GRID_UNAVAILABLE')
    try:
        if request.policy == 'forecast_minimum':
            # Zero-overhead point policy is explicitly available for advisory use.
            result = plan_forecast(request, signal,
                change_cost_g=change_cost_g if change_cost_g is not None else Decimal(0),
                **search)
            return EpochDecision(result.planner, result.reason, result)
        guard = plan_guarded(request, signal, proposal, authorization,
                             change_cost_g=change_cost_g, minimum_gain_g=minimum_gain_g,
                             **search)
        robustness = None
        if guard.authorized and require_energy_bounds:
            plan=guard.decision.planner
            robustness=assess(request,plan.reference_plan,plan.selected_plan,signal,
                              authorization,change_cost_upper_g=change_cost_upper_g,
                              nominal_change_cost_g=change_cost_g,minimum_gain_g=minimum_gain_g)
            if not robustness.passed:
                base=plan.reference_plan
                fallback=replace(plan,selected_plan=base,optimal=False,
                                 status='guarded_energy_fallback',
                                 verification=verify(request,base,frozenset(p.job_id for p in base)))
                guard=replace(guard,authorized=False,reason=robustness.reason,
                              decision=replace(guard.decision,planner=fallback))
        return EpochDecision(guard.decision.planner, guard.reason, guard.decision, guard, robustness)
    except ModuleNotFoundError as exc:
        if exc.name != 'ortools' and not (exc.name or '').startswith('ortools.'):
            raise
        return reference('SOLVER_UNAVAILABLE')


def plan_with_archive(request: PlannerRequest, signal: Forecast | None, calibration, *,
                      change_cost_g: Decimal | None = None,
                      minimum_gain_g: Decimal = Decimal(0),
                      require_energy_bounds: bool = True,
                      change_cost_upper_g: Decimal | None = None, **search) -> EpochDecision:
    """Convenient GB entry point with the archived calibration matched automatically."""
    if request.policy != 'guarded' or signal is None:
        return plan_epoch(request,signal,change_cost_g=change_cost_g,
                          minimum_gain_g=minimum_gain_g,require_energy_bounds=require_energy_bounds,
                          change_cost_upper_g=change_cost_upper_g,**search)
    if calibration is None or request.zone != 'GB':
        return EpochDecision(plan_reference(request),'NO_MATCHED_CALIBRATION')
    matched = calibration.match(signal,request.now_ms,
                                 max_age_ms=search.get('max_age_ms',3600000))
    if matched is None:
        return EpochDecision(plan_reference(request),'NO_MATCHED_CALIBRATION')
    return plan_epoch(request,matched.signal,proposal=matched.proposal,
                      authorization=matched.authorization,change_cost_g=change_cost_g,
                      minimum_gain_g=minimum_gain_g,require_energy_bounds=require_energy_bounds,
                      change_cost_upper_g=change_cost_upper_g,**search)
