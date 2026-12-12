"""Empirical whole-plan authorization; explicit additive-energy model only."""
from dataclasses import dataclass, replace
from decimal import Decimal
from carbon.engine.models import PlannerRequest
from carbon.engine.forecast_plan import ForecastDecision, plan_forecast
from carbon.evidence.carbon import audit_grams
from carbon.grid.forecast import Forecast, GridSlot
from carbon.verify.feasibility import verify


@dataclass(frozen=True, slots=True)
class ResidualEpisode:
    episode_id: str
    utc_day: int  # UTC day index of historical observation
    zone: str
    observed_ms: int
    matured_ms: int
    errors: tuple[Decimal, ...]  # actual minus forecast, aligned to forecast slots


@dataclass(frozen=True, slots=True)
class GuardDecision:
    decision: ForecastDecision
    authorized: bool
    reason: str
    proposal_ids: tuple[str, ...] = ()
    authorization_ids: tuple[str, ...] = ()
    gains_g: tuple[Decimal, ...] = ()
    mean_g: Decimal | None = None
    lower_decile_g: Decimal | None = None
    modeled_change_cost_g: Decimal | None = None
    adjusted: ForecastDecision | None = None


def _valid(episodes, signal, now):
    return (len({e.episode_id for e in episodes}) == len(episodes)
            and len({e.utc_day for e in episodes}) == len(episodes)
            and all(e.episode_id and e.zone == signal.zone
                    and e.utc_day == e.observed_ms // 86400000
                    and e.observed_ms < e.matured_ms < now
                    and len(e.errors) == len(signal.slots)
                    and all(x.is_finite() for x in e.errors) for e in episodes))


def _adjust(signal, errors):
    return replace(signal, slots=tuple(GridSlot(s.start_ms, s.end_ms,
        None if s.intensity is None else max(Decimal(0), s.intensity + e))
        for s, e in zip(signal.slots, errors)))


def plan_adjusted(r, signal, proposal, change_cost_g, **search):
    if not proposal or not _valid(proposal, signal, r.now_ms):
        raise ValueError("invalid calibration episodes")
    errors = tuple(sum(col, Decimal(0))/len(proposal) for col in zip(*(e.errors for e in proposal)))
    return plan_forecast(replace(r, policy='forecast_minimum'), _adjust(signal, errors),
                         change_cost_g=change_cost_g, **search)


def plan_guarded(r: PlannerRequest, signal: Forecast | None,
                 proposal: tuple[ResidualEpisode, ...], authorization: tuple[ResidualEpisode, ...],
                 *, change_cost_g: Decimal | None = None, minimum_gain_g=Decimal(0), **search) -> GuardDecision:
    """Freeze one adjusted proposal, then score paired scenarios independently.

    change_cost_g is an explicitly assumed per-changed-reservation overhead,
    not a measured cost. Unknown overhead disables authorization. Inputs must
    already be matched by provider, lead-time grid and energy boundary.
    """
    if r.policy != 'guarded':
        raise ValueError('guard requires guarded policy')
    if not minimum_gain_g.is_finite() or minimum_gain_g < 0:
        raise ValueError("minimum gain must be finite and nonnegative")
    adjusted = None
    literal_cost = (change_cost_g if change_cost_g is not None and change_cost_g.is_finite()
                    and change_cost_g >= 0 else Decimal(0))
    literal = plan_forecast(r, signal, change_cost_g=literal_cost, **search)
    pids = tuple(e.episode_id for e in proposal)
    aids = tuple(e.episode_id for e in authorization)
    def stop(reason, decision=literal, gains=(), mean=None, tail=None, cost=None):
        return GuardDecision(decision, False, reason, pids, aids, gains, mean, tail, cost, adjusted)
    base = literal.planner.reference_plan
    if base is None or literal.literal_grams is None or signal is None:
        return stop('NO_COMPARABLE_REFERENCE')
    if change_cost_g is None or not change_cost_g.is_finite() or change_cost_g < 0:
        return stop('UNKNOWN_CHANGE_COST')
    if not proposal or len(authorization) < 20:
        return stop('INSUFFICIENT_BLOCKS')
    if not _valid(proposal, signal, r.now_ms) or not _valid(authorization, signal, r.now_ms):
        return stop('INVALID_EPISODES')
    if (set(pids) & set(aids)
            or max(e.utc_day for e in proposal) >= min(e.utc_day for e in authorization)
            or max(e.matured_ms for e in proposal) >= min(e.observed_ms for e in authorization)):
        return stop('EPISODE_LEAKAGE')
    adjusted = plan_adjusted(r, signal, proposal, change_cost_g, **search)
    candidate = adjusted.planner.literal_plan
    if candidate is None:
        return stop('NO_PROPOSAL')
    # Candidate identity is fixed before accessing any authorization gains.
    check = verify(r, candidate, frozenset(p.job_id for p in base))
    if not check.passed:
        return stop('PROPOSAL_INFEASIBLE')
    by_job = {p.job_id: p for p in base}
    cost = change_cost_g * sum(p != by_job[p.job_id] for p in candidate)
    inspected = replace(literal, planner=replace(literal.planner, proposed_plan=candidate))
    gains = []
    for episode in authorization:
        scenario = _adjust(signal, episode.errors)
        b, c = audit_grams(r, base, scenario), audit_grams(r, candidate, scenario)
        if b is None or c is None:
            return stop('SCENARIO_LEDGER_UNKNOWN', inspected, cost=cost)
        gains.append(b-c-cost)
    gains = tuple(gains)
    mean = sum(gains, Decimal(0))/len(gains)
    tail = sorted(gains)[(len(gains)+9)//10-1]
    if mean <= 0 or tail <= minimum_gain_g:
        return stop('NONPOSITIVE_TAIL_OR_MEAN', inspected, gains, mean, tail, cost)
    selected = replace(inspected, planner=replace(inspected.planner, selected_plan=candidate,
                       verification=check, status='guarded_authorized'))
    return GuardDecision(selected, True, 'EMPIRICAL_GATE_PASSED', pids, aids, gains, mean, tail, cost, adjusted)
