"""Discrete net-carbon minimization over the production placement candidates."""
from collections import defaultdict
from decimal import Decimal
from ortools.sat.python import cp_model


def solve(request, reference, options, timeout_s):
    model = cp_model.CpModel()
    starts, ends = {}, {}
    capacity = defaultdict(list)
    choices, costs = [], []
    # One milligram dominates every possible change-count tie break.
    scale = len(reference) + 1
    total_weight = 0
    for old, row in zip(reference, options, strict=True):
        variables = []
        for placement, grams in row:
            take = model.new_bool_var("")
            model.add_hint(take, int(placement == old))
            variables.append(take)
            choices.append((take, placement, grams))
            weight = int((grams * 1000).to_integral_value()) * scale + int(placement != old)
            total_weight += weight
            if total_weight >= 2**62:
                return None, None, "OBJECTIVE_OVERFLOW", 0.0
            costs.append(weight * take)
            capacity[placement.worker_id].append((placement, take))
        model.add_exactly_one(variables)
        starts[old.job_id] = sum((p.start_ms-request.now_ms)*v for (p,_),v in zip(row,variables))
        ends[old.job_id] = sum((p.end_ms-request.now_ms)*v for (p,_),v in zip(row,variables))
    completed = {p.job_id: p.completed_ms for p in request.completed_parents}
    for job in request.jobs:
        if job.job_id in starts:
            for parent in job.parent_ids:
                if parent in completed:
                    model.add(completed[parent]-request.now_ms <= starts[job.job_id])
                elif parent in ends:
                    model.add(ends[parent] <= starts[job.job_id])
                else:
                    return None, None, 'MISSING_PARENT', 0.0
    for worker in request.workers:
        entries = capacity[worker.worker_id]
        # Resource load can increase only at a start. Process endings first.
        events = defaultdict(list)
        for index, (p, take) in enumerate(entries):
            events[p.start_ms].append((index, True))
            events[p.end_ms].append((index, False))
        active = {}
        for instant in sorted(events):
            for index, entering in events[instant]:
                if entering:
                    active[index] = entries[index]
                else:
                    del active[index]
            if active:
                model.add(sum(p.cores*v for p,v in active.values()) <= worker.cores)
                model.add(sum(p.memory_mib*v for p,v in active.values()) <= worker.memory_mib)
    model.minimize(sum(costs))
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 17
    solver.parameters.max_time_in_seconds = timeout_s
    status = solver.solve(model)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None, None, solver.status_name(status), solver.wall_time
    selected = [(p,g) for v,p,g in choices if solver.boolean_value(v)]
    return (tuple(p for p,_ in selected), sum((g for _,g in selected), Decimal(0)),
            solver.status_name(status), solver.wall_time)
