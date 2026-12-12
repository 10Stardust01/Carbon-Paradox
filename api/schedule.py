"""Stateless historical scheduler; no user code execution or physical dispatch."""
import sys,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'src'))
from http.server import BaseHTTPRequestHandler
from functools import lru_cache
from dataclasses import replace
from decimal import Decimal as D
from math import ceil
from carbon.engine.models import Job, Worker, Profile, PlannerRequest
from carbon.engine.service import plan_epoch
from carbon.engine.forecast_plan import plan_forecast
from carbon.engine.guard import plan_adjusted
from carbon.grid.history import observations
from carbon.replay.benchmark import episodes, signal
from carbon.evidence.carbon import audit_grams
from carbon.verify.feasibility import verify
STEP=1800000
DATA=ROOT/'docs/experiments/data'

@lru_cache(maxsize=1)
def archive():
    fit,auth,test=[list(observations(DATA,m)) for m in ('09','10','11')]
    fit=[r for r in fit if r[3]<min(x[0] for x in auth)]
    auth=[r for r in auth if r[3]<min(x[0] for x in test)]
    return fit,auth,test

def number(x,lo,hi,name,integer=False):
    if isinstance(x,bool) or not isinstance(x,(float,int)) or not lo<=x<=hi:
        raise ValueError(f'{name} must be between {lo} and {hi}')
    if integer and int(x)!=x: raise ValueError(f'{name} must be an integer')
    return int(x) if integer else D(str(x))

def compare(body):
    if not isinstance(body,dict): raise ValueError('Expected JSON object')
    fit,auth,test=archive()
    index=number(body.get('case',5),0,len(test)-1,'case',True)
    cores=number(body.get('cores',1),1,4,'worker cores',True)
    memory=number(body.get('memory',128*cores),128,4096,'worker memory',True)
    overhead=number(body.get('overhead',10),0,40,'modeled change fee')
    margin=number(body.get('margin',0),0,20,'risk margin')
    inputs=body.get('jobs',[{'duration':2,'deadline':8,'cores':1,'memory':128,'energy':1},
                           {'duration':3,'deadline':12,'cores':1,'memory':128,'energy':1.5}])
    if not isinstance(inputs,list) or not 1<=len(inputs)<=6: raise ValueError('Choose 1–6 workloads')
    obs,forecast,actual,_=test[index]
    now=obs*1000
    start=ceil(now/STEP)*STEP
    jobs=[]; profiles=[]
    for i,x in enumerate(inputs):
        if not isinstance(x,dict): raise ValueError('Invalid workload')
        key=str(i)
        duration=number(x.get('duration'),1,12,'duration slots',True)
        deadline=number(x.get('deadline'),duration,12,'deadline slots',True)
        cpu=number(x.get('cores',1),1,cores,'job cores',True)
        ram=number(x.get('memory',128),1,memory,'job memory',True)
        energy=number(x.get('energy'),.01,20,'energy kWh')
        jobs.append(Job(key,key,start,start+deadline*STEP,(key,)))
        profiles.append(Profile('w',key,'v1',duration*STEP,cpu,ram,float(energy),job_ids=(key,)))
    request=PlannerRequest(str(now),1,'replay',now,'GB',tuple(jobs),
                (Worker('w','GB',cores,memory),),tuple(profiles))
    raw=signal(now,start,forecast,str(obs))
    p,a=episodes(fit,now,D(1)),episodes(auth,now,D(1))
    baseline=plan_epoch(request).planner
    if not baseline.selected_plan or len(baseline.selected_plan)!=len(jobs):
        return {'status':'unresolved','message':'The reference could not admit every workload. Increase capacity or relax deadlines; this is not proof of infeasibility.'}
    point=replace(request,policy='forecast_minimum')
    conventional=plan_epoch(point,raw,change_cost_g=overhead,step_ms=STEP)
    adjusted=plan_adjusted(point,raw,p,overhead,step_ms=STEP)
    guarded=plan_epoch(replace(request,policy='guarded'),raw,proposal=p,
                authorization=a,change_cost_g=overhead,minimum_gain_g=margin,step_ms=STEP)
    hindsight=signal(now,start,actual,'retrospective-only')
    oracle=plan_forecast(point,hindsight,change_cost_g=overhead,step_ms=STEP)
    old={q.job_id:q for q in baseline.selected_plan}
    base_g=audit_grams(request,baseline.selected_plan,hindsight)
    def describe(name,plan,reason):
        chosen=plan.selected_plan
        if not chosen or not verify(request,chosen,frozenset(old)).passed:
            raise RuntimeError('Unverified schedule')
        changed=sum(q!=old[q.job_id] for q in chosen)
        predicted=audit_grams(request,chosen,raw)+overhead*changed
        retrospective=audit_grams(request,chosen,hindsight)+overhead*changed
        return dict(name=name,reason=reason,method=plan.method,
            predicted_g=float(predicted),actual_g=float(retrospective),saved_g=float(base_g-retrospective),
            changed=changed,mean_wait_min=sum((q.start_ms-start)/60000 for q in chosen)/len(chosen),
            placements=[dict(job=int(q.job_id),start=(q.start_ms-start)//STEP,end=(q.end_ms-start)//STEP) for q in chosen])
    policies=[describe('Immediate EDF',baseline,'REFERENCE'),
              describe('Point forecast',conventional.planner,conventional.reason),
              describe('Bias adjusted',adjusted.planner,adjusted.reason),
              describe('Guarded',guarded.planner,guarded.reason),
              describe('Oracle',oracle.planner,oracle.reason)]
    g=guarded.guard
    return dict(status='ok',zone='GB',mode='historical simulation',observed_ms=now,
                start_ms=start,forecast=forecast,actual=actual,policies=policies,
                guard=dict(authorized=bool(g and g.authorized),mean_g=float(g.mean_g) if g and g.mean_g is not None else None,
                  tail_g=float(g.lower_decile_g) if g and g.lower_decile_g is not None else None,
                  gains=[float(x) for x in g.gains_g] if g else [],days=len(a)),
                overhead_g=float(overhead),margin_g=float(margin))

class handler(BaseHTTPRequestHandler):
    def reply(self,status,payload):
        data=json.dumps(payload,allow_nan=False).encode()
        self.send_response(status);self.send_header('Content-Type','application/json')
        self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(data)
    def do_GET(self):
        self.reply(200,{'status':'ok','service':'Carbon Paradox','mode':'historical simulation'})
    def do_POST(self):
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=16384: raise ValueError('Invalid request size')
            self.reply(200,compare(json.loads(self.rfile.read(length))))
        except (ValueError,TypeError,KeyError) as e:
            self.reply(400,{'status':'error','message':str(e)})
        except Exception:
            self.reply(500,{'status':'error','message':'Planner or archive unavailable'})
