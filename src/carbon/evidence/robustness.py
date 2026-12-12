"""Conservative independent bound on gains under energy uncertainty.

The point guard compares expected energy; this second check prices each
changed reference at its low energy and its alternative at high energy.
Unchanged reservations cancel. Bounds are caller-supplied assumptions, not
confidence intervals. No correlation or independently measured energy claim.
"""
from dataclasses import dataclass
from decimal import Decimal
from carbon.engine.models import PlannerRequest, Placement
from carbon.engine.guard import ResidualEpisode
from carbon.grid.forecast import Forecast

@dataclass(frozen=True, slots=True)
class RobustAssessment:
    passed: bool
    reason: str
    lower_gains: tuple[Decimal, ...] = ()
    mean_lower_g: Decimal | None = None
    decile_lower_g: Decimal | None = None

def _bounds(request, p):
    matches=[q for q in request.profiles if q.worker_id==p.worker_id
             and q.mode_id==p.mode_id and q.version==p.profile_version
             and q.duration_ms==p.end_ms-p.start_ms and q.cores==p.cores
             and q.memory_mib==p.memory_mib and (not q.job_ids or p.job_id in q.job_ids)]
    if len(matches)!=1:
        return None
    q=matches[0]
    if any(x is None for x in (q.energy_low_kwh,q.energy_kwh,q.energy_high_kwh)):
        return None
    try:
        low,nominal,high=(Decimal(str(x)) for x in (q.energy_low_kwh,q.energy_kwh,q.energy_high_kwh))
        if all(x.is_finite() for x in (low,nominal,high)) and 0<=low<=nominal<=high:
            return low,high
    except ArithmeticError:
        pass
    return None

def _average(p: Placement, signal: Forecast, errors):
    duration=p.end_ms-p.start_ms
    if duration<=0:
        return None
    covered=0
    weighted=Decimal(0)
    for slot,error in zip(signal.slots,errors,strict=True):
        overlap=max(0,min(slot.end_ms,p.end_ms)-max(slot.start_ms,p.start_ms))
        if overlap:
            if slot.intensity is None:
                return None
            covered+=overlap
            weighted+=max(Decimal(0),slot.intensity+error)*overlap
    return weighted/duration if covered==duration else None

def assess(request: PlannerRequest, baseline: tuple[Placement, ...],
           candidate: tuple[Placement, ...], signal: Forecast,
           authorization: tuple[ResidualEpisode, ...], *,
           change_cost_upper_g: Decimal | None,
           nominal_change_cost_g: Decimal,
           minimum_gain_g: Decimal=Decimal(0)) -> RobustAssessment:
    if (change_cost_upper_g is None or not isinstance(change_cost_upper_g,Decimal)
            or not change_cost_upper_g.is_finite() or change_cost_upper_g<nominal_change_cost_g):
        return RobustAssessment(False,'OVERHEAD_BOUND_UNKNOWN')
    if len(authorization)<20:
        return RobustAssessment(False,'INSUFFICIENT_BLOCKS')
    old={p.job_id:p for p in baseline}
    new={p.job_id:p for p in candidate}
    if set(old)!=set(new) or len(old)!=len(baseline) or len(new)!=len(candidate):
        return RobustAssessment(False,'COHORT_MISMATCH')
    changes=[]
    for jid in sorted(old):
        a,b=old[jid],new[jid]
        if a==b:
            continue
        bounds_a,bounds_b=_bounds(request,a),_bounds(request,b)
        if bounds_a is None or bounds_b is None:
            return RobustAssessment(False,'ENERGY_BOUNDS_UNKNOWN')
        changes.append((a,b,bounds_a[0],bounds_b[1]))
    gains=[]
    for episode in authorization:
        if (len(episode.errors)!=len(signal.slots)
                or any(not e.is_finite() for e in episode.errors)):
            return RobustAssessment(False,'INVALID_EPISODES')
        gain=-change_cost_upper_g*len(changes)
        for a,b,low,high in changes:
            ia,ib=_average(a,signal,episode.errors),_average(b,signal,episode.errors)
            if ia is None or ib is None:
                return RobustAssessment(False,'ENERGY_GRID_INCOMPLETE')
            gain+=low*ia-high*ib
        gains.append(gain)
    mean=sum(gains,Decimal(0))/len(gains)
    decile=sorted(gains)[(len(gains)+9)//10-1]
    passed=mean>0 and decile>minimum_gain_g
    return RobustAssessment(passed,'ROBUST_GAIN_PASSED' if passed else 'ENERGY_RANGE_CROSSES_BREAK_EVEN',
                            tuple(gains),mean,decile)
