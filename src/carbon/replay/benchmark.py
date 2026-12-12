"""Offline production-planner replay. Run from repository root."""
import csv
from collections import defaultdict
from dataclasses import replace
from decimal import Decimal as D
from pathlib import Path
from time import perf_counter
from statistics import mean
from math import ceil

from carbon.engine.cp import solve  # load native library outside timed decisions
from carbon.engine.models import Job, Profile, Worker, PlannerRequest
from carbon.engine.reference import plan_reference
from carbon.engine.forecast_plan import plan_forecast
from carbon.engine.guard import ResidualEpisode, plan_guarded, plan_adjusted
from carbon.grid.forecast import Forecast, GridSlot
from carbon.grid.history import observations
from carbon.evidence.carbon import audit_grams
from carbon.verify.feasibility import verify

STEP = 1800000
DAY = 86400000
DATA = Path("docs/experiments/data")
OUTPUT = Path("docs/experiments/round1")


def episodes(records, now, scale):
    days = defaultdict(list)
    for obs, forecast, actual, mature in records:
        stamp = obs * 1000
        if mature * 1000 < now:
            errors = tuple(D(y-x)*scale for x,y in zip(forecast,actual))
            days[stamp//DAY].append(ResidualEpisode(str(obs),stamp//DAY,"GB",stamp,mature*1000,errors))
    def distance(e):
        dt = abs(e.observed_ms % DAY - now % DAY)
        return min(dt, DAY-dt), e.observed_ms
    return tuple(min(group,key=distance) for group in days.values())


def signal(now, start, values, label):
    return Forecast("GB",label,now,tuple(
        GridSlot(start+i*STEP,start+(i+1)*STEP,D(value)) for i,value in enumerate(values)))


def workload(now, start, jobs, cores, slack):
    tasks = []
    profiles = []
    for i in range(jobs):
        key = str(i)
        length = 2+i%2
        deadline = min(12, 8+4*(i%2)+slack)
        tasks.append(Job(key,"batch",start,start+deadline*STEP,(key,)))
        profiles.append(Profile("w",key,"v1",length*STEP,1,128,length/2))
    return PlannerRequest(str(now),1,"replay",now,"GB",tuple(tasks),
                          (Worker("w","GB",cores,128*cores),),tuple(profiles))


def compare(record, fit, guard, jobs=2, cores=1, slack=0, scale=1, overhead=10, margin=0):
    obs, forecast, actual, _ = record
    now = obs*1000
    start = ceil(now/STEP)*STEP
    request = workload(now,start,jobs,cores,slack)
    raw = signal(now,start,forecast,str(obs))
    proposal = episodes(fit,now,D(str(scale)))
    authorization = episodes(guard,now,D(str(scale)))
    cost = D(overhead)
    point = replace(request,policy="forecast_minimum")
    before = perf_counter()
    base = plan_reference(request).reference_plan
    results = [("EDF",base,0,perf_counter()-before,"reference")]
    if not base or len(base)!=jobs:
        raise ValueError("incomplete admission")
    for policy in ("point","adjusted","guarded"):
        before = perf_counter()
        if policy == "point":
            decision = plan_forecast(point,raw,step_ms=STEP,change_cost_g=cost)
        elif policy == "adjusted":
            decision = plan_adjusted(point,raw,proposal,cost,step_ms=STEP)
        else:
            gate = plan_guarded(replace(request,policy="guarded"),raw,proposal,authorization,
                                step_ms=STEP,change_cost_g=cost,minimum_gain_g=D(margin))
            decision = gate.decision
        seconds = decision.solver_s
        status = decision.reason
        if policy == "guarded":
            if gate.adjusted is None or gate.adjusted.reason != "OPTIMAL":
                raise RuntimeError(gate.reason)
            seconds += gate.adjusted.solver_s
            status = gate.reason
        if decision.reason != "OPTIMAL":
            raise RuntimeError(decision.reason)
        results.append((policy,decision.planner.selected_plan,seconds,perf_counter()-before,status))

    # Reveal labels only after all deployable policies have returned.
    hindsight = signal(now,start,actual,"oracle-only")
    before = perf_counter()
    oracle = plan_forecast(point,hindsight,step_ms=STEP,change_cost_g=cost)
    if oracle.reason != "OPTIMAL":
        raise RuntimeError("uncertified oracle")
    results.append(("oracle",oracle.planner.selected_plan,oracle.solver_s,perf_counter()-before,oracle.reason))
    baseline = audit_grams(request,base,hindsight)
    old = {p.job_id:p for p in base}
    deadlines = {j.job_id:j.deadline_ms for j in request.jobs}
    for policy,plan,seconds,elapsed,status in results:
        issues = verify(request,plan,frozenset(old)).issues
        changes = sum(p!=old[p.job_id] for p in plan)
        net = audit_grams(request,plan,hindsight)+cost*changes
        duration = max(p.end_ms for p in plan)-start
        yield dict(observed=obs,policy=policy,status=status,jobs=jobs,cores=cores,
                   slack=slack,scale=scale,overhead=overhead,margin=margin,
                   baseline_g=float(baseline),net_g=float(net),saved_g=float(baseline-net),
                   starts="|".join(f"{p.job_id}@{(p.start_ms-start)//STEP}" for p in plan),
                   changed=int(changes>0),harm=int(net>baseline),issues=len(issues),
                   misses=sum(p.end_ms>deadlines[p.job_id] for p in plan),
                   wait_min=mean(p.start_ms-start for p in plan)/60000,
                   jobs_h=jobs*3600000/duration,
                   utilization=sum((p.end_ms-p.start_ms)*p.cores for p in plan)/(duration*cores),
                   solver_ms=seconds*1000,planner_ms=elapsed*1000)


def write(name, rows):
    with (OUTPUT/name).open("w",newline="",encoding="utf8") as stream:
        writer = csv.DictWriter(stream,fieldnames=list(rows[0]),lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def summarize(rows):
    groups = defaultdict(list)
    for row in rows:
        groups[row["scenario"],row["policy"]].append(row)
    output = []
    for (scenario,policy),group in groups.items():
        def total(key):
            return sum(r[key] for r in group)
        def p95(key):
            return sorted(r[key] for r in group)[ceil(.95*len(group))-1]
        bound = sum(r["saved_g"] for r in groups[scenario,"oracle"])
        saved = total("saved_g")
        output.append(dict(scenario=scenario,policy=policy,n=len(group),saved_g=saved,
            savings_pct=100*saved/total("baseline_g"),changed=total("changed"),harm=total("harm"),
            harm_pct=100*total("harm")/len(group),misses=total("misses"),issues=total("issues"),
            wait_min=total("wait_min")/len(group),jobs_h=total("jobs_h")/len(group),
            utilization_pct=100*total("utilization")/len(group),solver_p95_ms=p95("solver_ms"),
            planner_p95_ms=p95("planner_ms"),oracle_pct=100*saved/bound if bound else None))
    return output


def run():
    OUTPUT.mkdir(exist_ok=True)
    fit,guard,test = [list(observations(DATA,m)) for m in ("09","10","11")]
    # Purge any label revised across a split boundary.
    fit = [r for r in fit if r[3]<min(x[0] for x in guard)]
    guard = [r for r in guard if r[3]<min(x[0] for x in test)]
    scenarios = {"full":{}, "four":dict(jobs=4), "dual":dict(cores=2),
                 "tight":dict(slack=-5), "wide":dict(slack=4),
                 "half_error":dict(scale=.5), "double_error":dict(scale=2),
                 "free":dict(overhead=0), "costly":dict(overhead=40),
                 "margin5":dict(margin=5), "margin20":dict(margin=20),
                 "eight":dict(jobs=8,cores=2), "sixteen":dict(jobs=16,cores=4)}
    print("split counts", len(fit), len(guard), len(test), flush=True)
    rows = []
    for name,params in scenarios.items():
        for record in test:
            rows.extend(dict(scenario=name,**row) for row in compare(record,fit,guard,**params))
        print(name,len(rows),flush=True)
    write("decisions.csv",rows)
    write("summary.csv",summarize(rows))


if __name__ == "__main__":
    run()
