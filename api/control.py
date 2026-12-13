"""Stateless, isolated replay control plane. All schedules computed by the production engine."""
import sys,json,csv
from pathlib import Path
from http.server import BaseHTTPRequestHandler
from dataclasses import asdict
from datetime import datetime, timezone
from decimal import Decimal as D
from math import ceil
from hashlib import sha256
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
sys.path.insert(0,str(ROOT/'src'))
from api.schedule import archive,number,STEP
from carbon.engine.models import Job,Worker,Profile,PlannerRequest
from carbon.engine.service import plan_epoch
from carbon.engine.guard import plan_adjusted
from carbon.replay.benchmark import episodes,signal
from carbon.evidence.carbon import placement_grams,audit_grams
from carbon.verify.feasibility import verify
from dataclasses import replace
from carbon.grid.neso import fetch_national, GridFetchError
from urllib.parse import urlsplit, parse_qs

def iso(ms):
    return datetime.fromtimestamp(ms/1000,timezone.utc).isoformat().replace('+00:00','Z')

def text_field(x,name,maximum=128):
    if not isinstance(x,str) or not x or len(x)>maximum:
        raise ValueError('Invalid '+name)
    return x

def default_tasks():
    return [
      dict(id='backup',workflow='baseline',key='Database backup',template='backup',mode='backup',release=0,deadline=14400,duration=3600,cores=1,memory=128,energy=1,parents=[],priority='standard',version=1),
      dict(id='analytics',workflow='baseline',key='Batch analytics',template='aggregate',mode='aggregate',release=0,deadline=21600,duration=5400,cores=1,memory=128,energy=1.5,parents=[],priority='standard',version=1)]

class InvalidDependency(ValueError):
    def __init__(self,job_id,parent_id,detail,path=()):
        super().__init__(detail)
        self.payload=dict(code='INVALID_DEPENDENCY',message=detail,field_path='tasks.parents',job_id=job_id,parent_id=parent_id,path=list(path))

def validate_dependencies(jobs):
    by_id={j.job_id:j for j in jobs}
    for j in jobs:
        for p in j.parent_ids:
            if p==j.job_id:raise InvalidDependency(j.job_id,p,'A task cannot depend on itself',[j.job_id,p])
            if p not in by_id:raise InvalidDependency(j.job_id,p,'Parent is absent or cancelled',[j.job_id,p])
            if by_id[p].workflow_id!=j.workflow_id:raise InvalidDependency(j.job_id,p,'Replay dependencies must stay within one workflow',[j.job_id,p])
    seen=set();path=[]
    def visit(j):
        if j in path:raise InvalidDependency(j,j,'Circular dependency',path[path.index(j):]+[j])
        if j in seen:return
        path.append(j)
        for p in by_id[j].parent_ids:visit(p)
        path.pop();seen.add(j)
    for j in by_id:visit(j)

def snapshot(body):
    if not isinstance(body,dict): raise ValueError('Expected an object')
    fit,auth,test=archive()
    case=number(body.get('case',5),0,len(test)-1,'archive case',True)
    version=number(body.get('version',1),1,1000000000,'workspace version',True)
    cores=number(body.get('cores',1),1,8,'cores',True)
    memory=number(body.get('memory',1024),128,16384,'memory',True)
    fee=number(body.get('overhead',10),0,40,'change cost')
    margin=number(body.get('margin',0),0,50,'risk margin')
    policy=body.get('policy','guarded')
    if policy not in ('earliest','forecast_minimum','guarded'): raise ValueError('Invalid policy')
    tasks=body.get('tasks',default_tasks())
    if not isinstance(tasks,list) or len(tasks)>16: raise ValueError('Workspace limit: 16 tasks')
    obs,forecast,actual,_=test[case]
    now=obs*1000; start=ceil(now/STEP)*STEP
    raw=signal(now,start,forecast,str(obs)); hindsight=signal(now,start,actual,'retrospective-only')
    fit_e,auth_e=episodes(fit,now,D(1)),episodes(auth,now,D(1))
    jobs=[]; profiles=[]; rows=[]; ids=set(); cancelled=set()
    for t in tasks:
        if not isinstance(t,dict): raise ValueError('Invalid task')
        jid=text_field(t.get('id'),'task id')
        if jid in ids: raise ValueError('Duplicate task')
        ids.add(jid)
        wf=text_field(t.get('workflow'),'workflow')
        key=text_field(t.get('key'),'task key')
        name=text_field(t.get('display_name',key),'task name')
        wf_name=text_field(t.get('workflow_name') or ('Initial workloads' if wf=='baseline' else 'Workflow '+wf[:8]),'workflow name')
        template=text_field(t.get('template'),'template')
        mode=text_field(t.get('mode'),'mode')
        rel=number(t.get('release',0),0,21599,'release offset',True)
        dl=number(t.get('deadline'),1,21600,'deadline offset',True)
        dur=number(t.get('duration'),1,21600,'duration seconds',True)
        cpu=number(t.get('cores',1),1,8,'task cores',True)
        ram=number(t.get('memory',128),1,16384,'task memory',True)
        e=number(t.get('energy'),.00001,100,'modeled energy')
        tv=number(t.get('version',1),1,1000000000,'task version',True)
        parents=t.get('parents',[])
        if not isinstance(parents,list) or len(parents)>16 or any(not isinstance(p,str) for p in parents): raise ValueError('Invalid dependencies')
        priority=t.get('priority','standard')
        if priority not in ('urgent','standard','batch') or rel>=dl: raise ValueError('Invalid priority or time window')
        is_cancelled=t.get('cancelled',False)
        if type(is_cancelled) is not bool: raise ValueError('Invalid cancellation')
        if is_cancelled: cancelled.add(jid)
        else:
            jobs.append(Job(jid,wf,start+rel*1000,start+dl*1000,(mode,),tuple(parents),priority))
            profiles.append(Profile('worker-1',mode,'assumed-v1',dur*1000,cpu,ram,float(e),job_ids=(jid,)))
        rows.append(dict(job_id=jid,workflow_id=wf,workflow_name=wf_name,display_name=name,key=key,energy_kwh=float(e),template=template,zone='GB',policy=policy,priority=priority,
            state='cancelled' if is_cancelled else 'submitted',release=iso(start+rel*1000),deadline=iso(start+dl*1000),
            created_at=t.get('created_at'),submitted_release=t.get('submitted_release'),submitted_deadline=t.get('submitted_deadline'),parents=parents,allowed_modes=[mode],max_runtime_s=dur,cores=cpu,memory_mib=ram,
            version=tv,worker_id=None,mode_id=None,reason=t.get('cancel_reason') if is_cancelled else None))
    validate_dependencies(jobs)
    epoch=sha256(json.dumps(body,sort_keys=True,separators=(',',':')).encode()).hexdigest()[:16]
    req=PlannerRequest(epoch,version,'replay',now,'GB',tuple(jobs),(Worker('worker-1','GB',cores,memory),),tuple(profiles),policy=policy)
    out=plan_epoch(req,raw,proposal=fit_e,authorization=auth_e,change_cost_g=fee,minimum_gain_g=margin,step_ms=STEP) if jobs else plan_epoch(replace(req,policy='earliest'))
    plan=out.planner; g=out.guard
    ref=plan.reference_plan; selected=plan.selected_plan
    old={p.job_id:p for p in ref or ()}
    picked={p.job_id:p for p in selected or ()}
    def cost(ps,sig):
        if ps is None: return None
        value=audit_grams(req,ps,sig)
        if value is None: return None
        return float(value+fee*sum(p!=old.get(p.job_id) for p in ps))
    def placements(ps):
        if ps is None: return None
        return [dict(asdict(p),expected_emissions_g=float(placement_grams(req,p,raw)),
                    reference_emissions_g=float(placement_grams(req,old[p.job_id],raw))) for p in ps]
    def gain(b,c): return b-c if b is not None and c is not None else None
    baseline=cost(ref,raw); chosen=cost(selected,raw); saved=gain(baseline,chosen)
    admissions=[dict(workflow_id=a.workflow_id,state=a.status,strategy='edf_insert_rebuild',engine_code=a.reason,atomic=True,task_ids=list(a.task_ids),blockers=[asdict(b) for b in a.blockers]) for a in plan.admissions]
    for row in rows:
        if row['state']=='cancelled': continue
        p=picked.get(row['job_id'])
        row.update(state='reserved' if p else 'unresolved',worker_id=p.worker_id if p else None,
            mode_id=p.mode_id if p else None,reason=None if p else 'No verified admission witness',admission_ref=row['workflow_id'])
    decision=dict(decision_id=epoch,epoch_id=epoch,op_version=version,namespace='replay',zone='GB',policy=policy,
        status=plan.status,method=plan.method,optimal=bool((policy=='forecast_minimum' and out.forecast and out.forecast.candidate_set_complete) or (g and g.authorized and g.adjusted and g.adjusted.candidate_set_complete)),
        reason=out.reason,capture_id=raw.capture_id,created_at=iso(now),reference_plan=placements(ref),
        literal_plan=placements(plan.literal_plan),proposed_plan=placements(plan.proposed_plan),selected_plan=placements(selected),
        reference_grams=baseline,literal_grams=cost(plan.literal_plan,raw),selected_grams=chosen,saved_grams=saved,
        saved_pct=100*saved/baseline if saved is not None and baseline else None,verification=asdict(plan.verification),
        authorized=g.authorized if g else None,gains_g=[float(x) for x in g.gains_g] if g else [],
        mean_g=float(g.mean_g) if g and g.mean_g is not None else None,
        lower_decile_g=float(g.lower_decile_g) if g and g.lower_decile_g is not None else None,
        modeled_change_cost_g=float(g.modeled_change_cost_g) if g and g.modeled_change_cost_g is not None else None)
    slots=[]
    for i,s in enumerate(raw.slots):
        values=sorted(max(D(0),s.intensity+x.errors[i]) for x in auth_e)
        slots.append(dict(start_ms=s.start_ms,end_ms=s.end_ms,intensity=float(s.intensity),retrospective=float(actual[i]),
            lower=float(values[ceil(.1*len(values))-1]) if values else None,
            upper=float(values[ceil(.9*len(values))-1]) if values else None))
    # Peak scheduled demand, not measured instantaneous utilization.
    times={p.start_ms for p in selected or ()}
    peak=lambda name:max((sum(getattr(p,name) for p in selected or () if p.start_ms<=t<p.end_ms) for t in times),default=0)
    worker=dict(worker_id='worker-1',name='Compute node 01 (modeled)',zone='GB',online=True,state='available',
        cores_total=cores,cores_reserved=peak('cores'),memory_total_mib=memory,memory_reserved_mib=peak('memory_mib'),
        heartbeat_age_s=None,mode_ids=sorted({p.mode_id for p in profiles}),
        profiles=[{k:v for k,v in asdict(p).items() if k in ('mode_id','version','duration_ms','cores','memory_mib','energy_kwh')} for p in profiles])
    comparison=[]
    if ref is not None and len(ref)>0:
        point=plan_epoch(replace(req,policy='forecast_minimum'),raw,change_cost_g=fee,step_ms=STEP)
        adjusted=plan_adjusted(req,raw,fit_e,fee,step_ms=STEP)
        guarded=out if policy=='guarded' else plan_epoch(replace(req,policy='guarded'),raw,proposal=fit_e,authorization=auth_e,change_cost_g=fee,minimum_gain_g=margin,step_ms=STEP)
        oracle=plan_epoch(replace(req,policy='forecast_minimum'),hindsight,change_cost_g=fee,step_ms=STEP)
        actual_base=cost(ref,hindsight)
        for label,ps in [('EDF',ref),('Point forecast',point.planner.selected_plan),('Bias adjusted',adjusted.planner.selected_plan),('Guarded',guarded.planner.selected_plan),('Oracle',oracle.planner.selected_plan)]:
            if ps is not None and verify(req,ps,frozenset(old)).passed:
                c=cost(ps,hindsight)
                comparison.append(dict(policy=label,retrospective_g=c,saved_g=gain(actual_base,c),forecast_g=cost(ps,raw),
                    mean_wait_min=sum((p.start_ms-next(j.release_ms for j in jobs if j.job_id==p.job_id))/60000 for p in ps)/len(ps)))
    checked_ids=sorted(old)
    checked=bool(jobs and checked_ids and plan.verification.passed and set(checked_ids)==set(picked))
    state='idle' if not jobs else 'failed' if not plan.verification.passed else 'full' if len(picked)==len(jobs) else 'partial' if picked else 'unresolved'
    checks=dict(scope='admitted_only',expected_ids=checked_ids,checked=len(checked_ids),passed=checked if checked_ids else None,issues=[asdict(i) for i in plan.verification.issues])
    if not jobs:
        decision.update(status='idle',reason='NO_ACTIVE_WORK',reference_grams=None,selected_grams=None,literal_grams=None,saved_grams=None,saved_pct=None,authorized=None)
    if jobs and not picked:
        decision.update(reference_grams=None,selected_grams=None,literal_grams=None,saved_grams=None,saved_pct=None,authorized=None)
    selection=dict(disposition='idle' if not jobs else 'no_admitted_work' if not picked else 'kept_reference' if ref==selected else 'selected_alternative',cohort_size=len(picked),reason=decision['reason'],policy=policy)
    return dict(schema_version=2,mode='historical_replay',coverage=dict(active=len(jobs),reserved=len(picked),unresolved=len(jobs)-len(picked),cancelled=len(cancelled),state=state),admissions=admissions,checks=checks,selection=selection,epoch_id=epoch,op_version=version,event_cursor=version,namespace='replay',zone='GB',now_ms=now,
        jobs=rows,workers=[worker],grid=dict(zone='GB',capture_id=raw.capture_id,observed_at=iso(now),observed_ms=now,
        unit='gCO2/kWh',quality='ok',slots=slots),decision=decision,comparison=comparison,case=case,
        case_count=len(test),authorization_days=len(auth_e),fit_days=len(fit_e))

def live_grid():
    capture=fetch_national(timeout_s=8)
    s=capture.signal
    # Keep the next six hours of the provider's native half-hour intervals.
    slots=[q for q in s.slots if q.end_ms>s.observed_ms][:12]
    return dict(zone=s.zone,capture_id=s.capture_id,observed_at=iso(s.observed_ms),
        observed_ms=s.observed_ms,unit=s.unit,
        quality='ok' if len(slots)==12 and all(q.intensity is not None for q in slots) else 'partial',
        source_url=capture.source_url,slots=[dict(start_ms=q.start_ms,end_ms=q.end_ms,
            intensity=float(q.intensity) if q.intensity is not None else None) for q in slots])

def benchmark_summary():
    with (ROOT/'docs/experiments/round1/summary.csv').open(newline='',encoding='utf8') as f:
        return list(csv.DictReader(f))

class handler(BaseHTTPRequestHandler):
    def reply(self,status,payload):
        data=json.dumps(payload,allow_nan=False).encode()
        self.send_response(status);self.send_header('Content-Type','application/json')
        self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(data)
    def do_GET(self):
        try:
            query=parse_qs(urlsplit(self.path).query)
            if query.get('benchmark')==['1']: self.reply(200,{'protocol':'Frozen round-1 archive experiment','rows':benchmark_summary()})
            elif query.get('live')==['1']: self.reply(200,live_grid())
            else: self.reply(200,snapshot({}))
        except GridFetchError:
            self.reply(503,{'code':'GRID_UNAVAILABLE','message':'NESO forecast temporarily unavailable'})
        except Exception as e:
            self.log_error('%s',e);self.reply(500,{'code':'PLANNER_ERROR','message':'Replay service unavailable'})
    def do_POST(self):
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=65536: raise ValueError('Invalid body size')
            self.reply(200,snapshot(json.loads(self.rfile.read(n))))
        except InvalidDependency as e:
            self.reply(422,e.payload)
        except (ValueError,TypeError,KeyError) as e:
            self.reply(400,{'code':'INVALID_WORKSPACE','message':str(e)})
        except Exception as e:
            self.log_error('%s',e);self.reply(500,{'code':'PLANNER_ERROR','message':'Replay service unavailable'})
