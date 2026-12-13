"""Deterministic carbon-blind reference. A failed heuristic is not a proof."""
from carbon.engine.models import Admission, Issue, Placement, PlannerRequest, PlannerResponse, Verification
from carbon.verify.feasibility import verify
from carbon.engine.diagnostics import explain_failed_job
from carbon.engine.models import AdmissionBlocker

_PRIORITY = {'urgent': 0, 'standard': 1, 'batch': 2}

def _key(job):
    return job.deadline_ms, _PRIORITY.get(job.priority, 1), job.job_id


def _valid(request):
    js = {j.job_id for j in request.jobs}
    ws = {w.worker_id for w in request.workers}
    done = {p.job_id for p in request.completed_parents}
    return (request.schema_version == 1 and len(js) == len(request.jobs) and len(ws) == len(request.workers)
            and len(done) == len(request.completed_parents) and not (done & js)
            and all(p.job_id and p.completed_ms <= request.now_ms and len(p.output_sha256) == 64
                    and all(c in '0123456789abcdef' for c in p.output_sha256) for p in request.completed_parents)
            and all(j.release_ms < j.deadline_ms and set(j.parent_ids) <= js | done and j.job_id not in j.parent_ids for j in request.jobs)
            and all(w.cores > 0 and w.memory_mib > 0 for w in request.workers)
            and all(q.duration_ms > 0 and q.cores > 0 and q.memory_mib > 0 and q.worker_id in ws for q in request.profiles)
            and len({p.job_id for p in request.fixed_placements}) == len(request.fixed_placements))


def _fits(p, placements, worker):
    overlapping = [q for q in placements if q.worker_id == p.worker_id and q.start_ms < p.end_ms and p.start_ms < q.end_ms]
    points = {p.start_ms} | {q.start_ms for q in overlapping if p.start_ms < q.start_ms < p.end_ms}
    for t in points:
        active = [q for q in overlapping if q.start_ms <= t < q.end_ms]
        if p.cores + sum(q.cores for q in active) > worker.cores or p.memory_mib + sum(q.memory_mib for q in active) > worker.memory_mib:
            return False
    return True


def _build(r, ids, initial, trace=None, phase=''):
    jobs = {j.job_id: j for j in r.jobs}
    workers = {w.worker_id: w for w in r.workers}
    placed = {p.job_id: p for p in initial}
    completed = {p.job_id: p.completed_ms for p in r.completed_parents}
    pending = set(ids) - placed.keys()
    while pending:
        ready = [jobs[j] for j in pending if set(jobs[j].parent_ids) <= placed.keys() | completed.keys()]
        if not ready:
            if trace is not None:
                trace.append(AdmissionBlocker('SEARCH_INCONCLUSIVE','search_observation',min(pending),actions=('inspect_dependencies',),phase=phase))
            return None
        job = min(ready, key=_key)
        earliest = max([r.now_ms, job.release_ms] + [completed[x] if x in completed else placed[x].end_ms for x in job.parent_ids])
        candidates = []
        for q in r.profiles:
            w = workers[q.worker_id]
            if not w.online or w.zone != r.zone or q.mode_id not in job.allowed_mode_ids or (w.mode_ids and q.mode_id not in w.mode_ids) or (q.job_ids and job.job_id not in q.job_ids):
                continue
            starts = {earliest} | {p.end_ms for p in placed.values() if p.worker_id == w.worker_id and p.end_ms >= earliest}
            for s in sorted(starts):
                e = s + q.duration_ms
                if e > job.deadline_ms:
                    break
                p = Placement(job.job_id, w.worker_id, q.mode_id, s, e, q.cores, q.memory_mib, q.version)
                if _fits(p, placed.values(), w):
                    candidates.append(p)
                    break
        if not candidates:
            if trace is not None: trace.extend(explain_failed_job(r,job,tuple(placed.values()),phase))
            return None
        placed[job.job_id] = min(candidates, key=lambda p: (p.end_ms, p.start_ms, p.worker_id, p.mode_id, p.profile_version))
        pending.remove(job.job_id)
    plan = tuple(sorted(placed.values(), key=lambda p: p.job_id))
    return plan if verify(r, plan, frozenset(ids)).passed else None


def plan_reference(r: PlannerRequest) -> PlannerResponse:
    """Preserve commitments, admit complete workflows in priority order, return verified plan or none."""
    def response(admissions, plan, check, status):
        return PlannerResponse(r.epoch_id, r.op_version, r.namespace, r.policy, tuple(admissions), plan, plan, check, status)
    if not _valid(r):
        return response([], None, Verification(False, (Issue('INVALID_REQUEST', r.epoch_id),)), 'invalid')
    committed = {j.job_id for j in r.jobs if j.committed} | {p.job_id for p in r.fixed_placements}
    if not committed <= {j.job_id for j in r.jobs}:
        return response([], None, Verification(False, (Issue('UNKNOWN_FIXED_JOB', r.epoch_id),)), 'invalid')
    plan = _build(r, committed, r.fixed_placements)
    if plan is None:
        previous = tuple(p for p in r.prior_placements if p.job_id in committed)
        if verify(r, previous, frozenset(committed)).passed:
            plan = previous
        else:
            return response([], None, Verification(False, (Issue('COMMITMENT_AT_RISK', r.epoch_id),)), 'unresolved')
    groups = {}
    for j in r.jobs:
        if j.job_id not in committed:
            groups.setdefault(j.workflow_id, []).append(j)
    accepted = set(committed)
    admissions = []
    for wf, group in sorted(groups.items(), key=lambda item: min((_PRIORITY.get(j.priority, 1), j.deadline_ms, j.job_id) for j in item[1])):
        wanted = accepted | {j.job_id for j in group}
        trace=[]
        candidate = _build(r, wanted, plan, trace, 'insertion')  # try insertion, preserving earlier reservations
        if candidate is None:
            candidate = _build(r, wanted, r.fixed_placements, trace, 'rebuild')  # deterministic joint rebuild
        if candidate is None:
            admissions.append(Admission(wf, 'unresolved', 'NO_HEURISTIC_WITNESS', tuple(sorted(j.job_id for j in group)), tuple(trace)))
        else:
            accepted, plan = wanted, candidate
            admissions.append(Admission(wf, 'admitted', task_ids=tuple(sorted(j.job_id for j in group))))
    check = verify(r, plan, frozenset(accepted))
    status = 'feasible' if all(a.status == 'admitted' for a in admissions) else 'partial_admission'
    if r.policy != 'earliest':
        status += '_reference_fallback'
    return response(admissions, plan if check.passed else None, check, status if check.passed else 'unresolved')
