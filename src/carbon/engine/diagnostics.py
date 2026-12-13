"""Bounded, read-only evidence for reference admission. No optimizer or policy mutation."""
from carbon.engine.models import AdmissionBlocker

def compatible(r, job):
    workers={w.worker_id:w for w in r.workers}
    return [(workers[q.worker_id],q) for q in r.profiles if q.worker_id in workers
            and workers[q.worker_id].online and workers[q.worker_id].zone==r.zone
            and q.mode_id in job.allowed_mode_ids
            and (not workers[q.worker_id].mode_ids or q.mode_id in workers[q.worker_id].mode_ids)
            and (not q.job_ids or job.job_id in q.job_ids)]

def window(r,job,w,q,placed):
    ends={p.job_id:p.end_ms for p in placed}
    ends.update({p.job_id:p.completed_ms for p in r.completed_parents})
    if not set(job.parent_ids)<=ends.keys(): return None
    lo=max([r.now_ms,job.release_ms]+[ends[p] for p in job.parent_ids])
    hi=job.deadline_ms
    if hi<=lo:return (0,())
    overlap=[p for p in placed if p.worker_id==w.worker_id and p.start_ms<hi and lo<p.end_ms]
    boundaries=sorted({lo,hi}|{max(lo,p.start_ms) for p in overlap}|{min(hi,p.end_ms) for p in overlap})
    current=longest=0;owners=set()
    for a,b in zip(boundaries,boundaries[1:]):
        active=[p for p in overlap if p.start_ms<=a<p.end_ms]
        if q.cores+sum(p.cores for p in active)<=w.cores and q.memory_mib+sum(p.memory_mib for p in active)<=w.memory_mib:
            current+=b-a;longest=max(longest,current)
        else:
            current=0;owners.update(p.job_id for p in active)
    return longest,tuple(sorted(owners))

def explain_failed_job(r,job,placed,phase):
    profiles=compatible(r,job)
    def evidence(code,proof,w=None,required=None,available=None,unit=None,owners=(),actions=()):
        return AdmissionBlocker(code,proof,job.job_id,w,required,available,unit,owners,actions,phase)
    if not profiles:return (evidence('NO_COMPATIBLE_PROFILE','necessary_condition',actions=('review_profile',)),)
    feasible=[(w,q) for w,q in profiles if q.cores<=w.cores and q.memory_mib<=w.memory_mib]
    if not feasible:
        if all(q.cores>w.cores for w,q in profiles):
            w,q=min(profiles,key=lambda x:x[1].cores-x[0].cores)
            return (evidence('CPU_EXCEEDS_WORKER','necessary_condition',w.worker_id,q.cores,w.cores,'cores',actions=('review_profile','preview_capacity')),)
        if all(q.memory_mib>w.memory_mib for w,q in profiles):
            w,q=min(profiles,key=lambda x:x[1].memory_mib-x[0].memory_mib)
            return (evidence('RAM_EXCEEDS_WORKER','necessary_condition',w.worker_id,q.memory_mib,w.memory_mib,'MiB',actions=('review_profile','preview_capacity')),)
        return (evidence('NO_COMPATIBLE_PROFILE','necessary_condition',actions=('review_profile','preview_capacity')),)
    available=max(0,job.deadline_ms-max(r.now_ms,job.release_ms))
    if all(q.duration_ms>available for _,q in feasible):
        w,q=min(feasible,key=lambda x:x[1].duration_ms)
        return (evidence('WINDOW_TOO_SHORT','necessary_condition',w.worker_id,q.duration_ms,available,'ms',actions=('review_window',)),)
    gaps=[(w,q,window(r,job,w,q,placed)) for w,q in feasible]
    known=[(w,q,g) for w,q,g in gaps if g is not None]
    if known and len(known)==len(feasible) and all(g[0]<q.duration_ms for w,q,g in known):
        w,q,g=max(known,key=lambda item:item[2][0]-item[1].duration_ms)
        return (evidence('NO_CONTIGUOUS_WINDOW','scoped_layout',w.worker_id,q.duration_ms,g[0],'ms',g[1],('inspect_reservations','preview_capacity')),
                evidence('SEARCH_INCONCLUSIVE','search_observation',actions=('preview_capacity',)))
    return (evidence('SEARCH_INCONCLUSIVE','search_observation',actions=('inspect_dependencies','preview_capacity')),)
