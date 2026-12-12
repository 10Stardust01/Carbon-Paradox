"""Deterministic virtual queue replay with staggered arrivals and forecast revisions.

No worker processes, future labels, or controller persistence. Static capacity
and bounded profile runtimes are assumptions. Both arms see identical events;
only the separate retrospective scorer can access actual intensity.
"""
from dataclasses import dataclass, replace
from decimal import Decimal
from hashlib import sha256
from carbon.engine.models import Job, Worker, Profile, Placement, PlannerRequest, CompletedParent, Policy
from carbon.engine.service import EpochDecision, plan_with_archive
from carbon.grid.forecast import Forecast
from carbon.evidence.carbon import energy_for
from carbon.evidence.settlement import RetrospectiveGrid, _integrate

@dataclass(frozen=True, slots=True)
class Arrival:
    at_ms: int
    jobs: tuple[Job, ...]

@dataclass(frozen=True, slots=True)
class ForecastEvent:
    at_ms: int
    signal: Forecast | None

@dataclass(frozen=True, slots=True)
class ReplayEpoch:
    at_ms: int
    request: PlannerRequest
    decision: EpochDecision

@dataclass(frozen=True, slots=True)
class StreamResult:
    policy: Policy
    zone: str
    submitted: tuple[str, ...]
    completed: tuple[Placement, ...]
    incomplete: tuple[str, ...]
    epochs: tuple[ReplayEpoch, ...]
    changed_reservations: int
    modeled_overhead_g: Decimal
    deadline_misses: int

@dataclass(frozen=True, slots=True)
class PairScore:
    status: str
    reason: str
    baseline_g: Decimal | None = None
    candidate_g: Decimal | None = None
    savings_g: Decimal | None = None
    savings_pct: Decimal | None = None


def run_stream(*, begin_ms: int, end_ms: int, zone: str,
               arrivals: tuple[Arrival, ...], forecasts: tuple[ForecastEvent, ...],
               workers: tuple[Worker, ...], profiles: tuple[Profile, ...],
               policy: Policy, change_cost_g: Decimal,
               calibration=None, require_energy_bounds=False,
               change_cost_upper_g: Decimal | None = None,
               **search) -> StreamResult:
    """Replan at arrivals, completions and forecast revisions; dispatch due starts.

    Existing active leases are fixed. Charge an initial change relative to the
    epoch reference and later changes relative to that job's preceding durable
    reservation. This stream accounting is separate from isolated batch fees.
    """
    if begin_ms>=end_ms or not change_cost_g.is_finite() or change_cost_g<0:
        raise ValueError('invalid replay bounds or cost')
    if policy not in ('earliest','forecast_minimum','guarded'):
        raise ValueError('invalid policy')
    if any(not begin_ms<=e.at_ms<=end_ms for e in arrivals+forecasts):
        raise ValueError('event outside horizon')
    if len({e.at_ms for e in forecasts})!=len(forecasts):
        raise ValueError('ambiguous forecast event order')
    if any(e.signal is not None and e.signal.observed_ms>e.at_ms for e in forecasts):
        raise ValueError('future capture delivered early')
    aj={}
    submitted={}
    for event in sorted(arrivals,key=lambda x:x.at_ms):
        for job in event.jobs:
            if job.job_id in submitted or job.committed:
                raise ValueError('duplicate or precommitted arrival')
            submitted[job.job_id]=job
            aj.setdefault(event.at_ms,[]).append(job)
    known=set()
    for _,group in sorted(aj.items()):
        known.update(j.job_id for j in group)
        if any(not set(j.parent_ids)<=known for j in group):
            raise ValueError('dependency not yet submitted')
    fs={e.at_ms:e.signal for e in forecasts}
    external=sorted(set(aj)|set(fs)|{end_ms})
    cursor=0
    now=begin_ms
    active={}
    running={}
    complete={}
    finished=[]
    reserved={}
    admitted=set()
    last_reservation={}
    epochs=[]
    changes=0
    signal=None
    while True:
        while cursor<len(external) and external[cursor]<=now:
            cursor+=1
        ended=[p for p in running.values() if p.end_ms==now]
        for p in sorted(ended,key=lambda x:x.job_id):
            finished.append(p)
            complete[p.job_id]=CompletedParent(p.job_id,p.end_ms,
                sha256(('simulated-output:'+p.job_id).encode()).hexdigest())
            running.pop(p.job_id)
            active.pop(p.job_id)
            reserved.pop(p.job_id,None)
        if now in fs:
            signal=fs[now]
        for j in aj.get(now,()):
            active[j.job_id]=j
        if now==end_ms:
            break
        if active and (now in aj or now in fs or ended or not epochs):
            r=PlannerRequest(f'replay-{len(epochs)+1}',len(epochs)+1,'replay',now,zone,
                tuple(replace(active[j],committed=j in admitted) for j in sorted(active)),
                workers,profiles,tuple(running[j] for j in sorted(running)),
                tuple(reserved[j] for j in sorted(reserved)),policy=policy,
                completed_parents=tuple(complete[j] for j in sorted(complete)))
            decision=plan_with_archive(r,signal,calibration,change_cost_g=change_cost_g,
                require_energy_bounds=require_energy_bounds,change_cost_upper_g=change_cost_upper_g,
                **search)
            epochs.append(ReplayEpoch(now,r,decision))
            plan=decision.planner
            if plan.selected_plan is not None and plan.verification.passed:
                baseline={p.job_id:p for p in plan.reference_plan}
                reserved={p.job_id:p for p in plan.selected_plan}
                admitted.update(reserved)
                for jid,p in reserved.items():
                    if jid in running:
                        continue
                    old=last_reservation.get(jid,baseline[jid])
                    changes+=int(p!=old)
                    last_reservation[jid]=p
            else:
                # Keep actual occupied resources; never dispatch an unverified plan.
                reserved=dict(running)
        for jid,p in sorted(reserved.items()):
            if jid not in running and p.start_ms==now:
                if any(parent not in complete for parent in active[jid].parent_ids):
                    raise RuntimeError('invalid replay dispatch dependency')
                running[jid]=p
        future=[end_ms]
        if cursor<len(external):
            future.append(external[cursor])
        future.extend(p.end_ms for p in running.values() if p.end_ms>now)
        future.extend(p.start_ms for j,p in reserved.items() if j not in running and p.start_ms>now)
        now=min(future)
    done={p.job_id for p in finished}
    return StreamResult(policy,zone,tuple(sorted(submitted)),tuple(finished),
        tuple(sorted(set(submitted)-done)),tuple(epochs),changes,change_cost_g*changes,
        sum(p.end_ms>submitted[p.job_id].deadline_ms for p in finished))


def score_pair(baseline: StreamResult, candidate: StreamResult,
               grid: RetrospectiveGrid, *, cutoff_ms: int) -> PairScore:
    """Score each completed output once; no sum of successive projected gains."""
    if baseline.zone!=candidate.zone or grid.zone!=baseline.zone or not grid.valid(cutoff_ms):
        return PairScore('unscored','INVALID_RETROSPECTIVE_GRID')
    if baseline.submitted!=candidate.submitted or baseline.incomplete or candidate.incomplete:
        return PairScore('unscored','UNEQUAL_OR_INCOMPLETE_COHORT')
    if not baseline.epochs or not candidate.epochs:
        return PairScore('unscored','NO_WORK')
    totals=[]
    for result in (baseline,candidate):
        # Profiles are pinned across this static-capacity replay.
        request=result.epochs[0].request
        total=result.modeled_overhead_g
        for p in result.completed:
            energy=energy_for(request,p)
            if energy is None:
                return PairScore('unscored','UNKNOWN_ENERGY')
            grams=_integrate(grid,p.start_ms,p.end_ms,energy)
            if grams is None:
                return PairScore('pending','GRID_INCOMPLETE')
            total+=grams
        totals.append(total)
    base,chosen=totals
    return PairScore('settled','MODELED_STREAM_ATTRIBUTION',base,chosen,base-chosen,
                     100*(base-chosen)/base if base else None)
