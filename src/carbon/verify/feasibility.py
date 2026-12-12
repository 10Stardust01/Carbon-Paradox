"""Independent exact-time verifier; no optimizer imports or cost arrays."""
from carbon.engine.models import Issue, Placement, PlannerRequest, Verification


def verify(request: PlannerRequest, plan: tuple[Placement, ...], expected_ids: frozenset[str]) -> Verification:
    issues: list[Issue] = []
    def fail(code, entity):
        issues.append(Issue(code, entity))
    jobs = {j.job_id: j for j in request.jobs}
    workers = {w.worker_id: w for w in request.workers}
    fixed = {p.job_id: p for p in request.fixed_placements}
    completed = {p.job_id: p for p in request.completed_parents}
    if (len(completed) != len(request.completed_parents) or set(completed) & jobs.keys()
            or any(not p.job_id or p.completed_ms > request.now_ms
                   or len(p.output_sha256) != 64
                   or any(c not in '0123456789abcdef' for c in p.output_sha256)
                   for p in request.completed_parents)):
        fail('INVALID_COMPLETED_PARENT', request.epoch_id)
    by_job = {}
    for p in plan:
        if p.job_id in by_job:
            fail('DUPLICATE_PLACEMENT', p.job_id)
        by_job[p.job_id] = p
        j, w = jobs.get(p.job_id), workers.get(p.worker_id)
        if j is None or w is None:
            fail('UNKNOWN_ENTITY', p.job_id)
            continue
        if w.zone != request.zone or (not w.online and p.job_id not in fixed):
            fail('WORKER_UNAVAILABLE', p.job_id)
        if p.start_ms < j.release_ms or p.end_ms > j.deadline_ms or p.end_ms <= p.start_ms:
            fail('TIME_WINDOW', p.job_id)
        if p.job_id not in fixed and p.start_ms < request.now_ms:
            fail('PAST_START', p.job_id)
        if p.cores <= 0 or p.memory_mib <= 0 or p.mode_id not in j.allowed_mode_ids or (w.mode_ids and p.mode_id not in w.mode_ids):
            fail('MODE_OR_RESOURCES', p.job_id)
        if not any(q.worker_id == p.worker_id and q.mode_id == p.mode_id and q.version == p.profile_version
                   and (not q.job_ids or p.job_id in q.job_ids) and q.cores == p.cores and q.memory_mib == p.memory_mib
                   and q.duration_ms == p.end_ms-p.start_ms for q in request.profiles):
            fail('PROFILE_MISMATCH', p.job_id)
    for jid in sorted(expected_ids - by_job.keys()):
        fail('MISSING_JOB', jid)
    for jid in sorted(by_job.keys() - expected_ids):
        fail('EXTRA_JOB', jid)
    for jid, p in fixed.items():
        if by_job.get(jid) != p:
            fail('FIXED_CHANGED', jid)
    for jid, p in by_job.items():
        if jid in jobs:
            for parent in jobs[jid].parent_ids:
                if parent in completed:
                    if completed[parent].completed_ms > p.start_ms:
                        fail('DEPENDENCY', jid)
                elif parent not in by_job or by_job[parent].end_ms > p.start_ms:
                    fail('DEPENDENCY', jid)
    # End events precede start events at the same instant: intervals are half-open.
    for wid, w in workers.items():
        events = []
        for p in plan:
            if p.worker_id == wid:
                events.extend(((p.start_ms, 1, p.cores, p.memory_mib), (p.end_ms, 0, -p.cores, -p.memory_mib)))
        c = m = 0
        for _, _, dc, dm in sorted(events):
            c += dc; m += dm
            if c > w.cores or m > w.memory_mib:
                fail('CAPACITY_OVERLAP', wid)
                break
    return Verification(not issues, tuple(issues))
