"""Audit rerun invariants without rewriting or mislabeling the frozen benchmark.

Different tied minimizers can have different retrospective outcomes. The strict
regression.py remains intact; this report additionally compares the actual
optimization objectives and independently evaluates the empirical gate.
"""
import csv,json
from collections import defaultdict
from decimal import Decimal as D
from pathlib import Path
from math import ceil,isclose
from carbon.replay import benchmark as b

def load(path):
    with path.open(newline='',encoding='utf8') as f:
        return list(csv.DictReader(f))

def starts(row):
    return dict(tuple(map(int,x.split('@'))) for x in row['starts'].split('|'))

def cost(row,values,base,integer=False):
    total=D(0); changed=0
    for j,s in starts(row).items():
        n=2+j%2
        h=int(row['overhead'])*(s!=base[j])
        c=sum((D(v) for v in values[s:s+n]),D(0))/2+h
        total+=int((c*1000).to_integral_value()) if integer else c
        changed+=int(s!=base[j])
    return (total,changed) if integer else total

def near(a,b):
    return isclose(float(a),float(b),abs_tol=1e-8,rel_tol=1e-10)

def validate(group,actual,forecast,proposal,authorization):
    assert set(group)=={'EDF','point','adjusted','guarded','oracle'}
    ref=group['EDF']; base=starts(ref); jobs=int(ref['jobs']); cores=int(ref['cores'])
    assert set(base)==set(range(jobs))
    baseline=cost(ref,actual,base)
    for policy,row in group.items():
        plan=starts(row); assert set(plan)==set(base)
        load=[0]*12
        for j,s in plan.items():
            end=s+2+j%2
            assert 0<=s and end<=min(12,8+4*(j%2)+int(row['slack']))
            for t in range(s,end):load[t]+=1
        assert max(load)<=cores
        net=cost(row,actual,base); changes=sum(s!=base[j] for j,s in plan.items())
        elapsed=max(jj+2+j%2 for j,jj in plan.items())
        assert near(net,row['net_g']) and near(baseline-net,row['saved_g'])
        assert near(baseline,row['baseline_g']) and int(row['changed'])==int(changes>0)
        assert int(row['harm'])==int(net>baseline) and int(row['misses'])==0 and int(row['issues'])==0
        assert near(sum(plan.values())*30/jobs,row['wait_min'])
        assert near(jobs*2/elapsed,row['jobs_h']) and near(sum(load)/(elapsed*cores),row['utilization'])
    adjusted=tuple(max(D(0),D(v)+sum((e.errors[i] for e in proposal),D(0))/len(proposal))
                   for i,v in enumerate(forecast))
    candidate=group['adjusted']; gains=[]
    for ep in authorization:
        s=tuple(max(D(0),D(v)+e) for v,e in zip(forecast,ep.errors,strict=True))
        gains.append(cost(ref,s,base)-cost(candidate,s,base))
    accept=len(gains)>=20 and sum(gains,D(0))/len(gains)>0 and sorted(gains)[ceil(len(gains)*.1)-1]>D(ref['margin'])
    # Identical objective ties in the separate guarded solve can choose another
    # adjusted optimum; verify the guard's actual selected plan independently.
    guard=group['guarded']
    if guard['status']=='EMPIRICAL_GATE_PASSED':
        assert cost(guard,adjusted,base,True)==cost(candidate,adjusted,base,True)
        gs=[]
        for ep in authorization:
            s=tuple(max(D(0),D(v)+e) for v,e in zip(forecast,ep.errors,strict=True))
            gs.append(cost(ref,s,base)-cost(guard,s,base))
        assert len(gs)>=20 and sum(gs,D(0))/len(gs)>0 and sorted(gs)[ceil(len(gs)*.1)-1]>D(ref['margin'])
    else:
        assert starts(guard)==base
        # If the separately reported adjusted proposal would pass, do not infer
        # that the guard saw this exact proposal; record ambiguity explicitly.
    return dict(point=cost(group['point'],forecast,base,True),
                adjusted=cost(candidate,adjusted,base,True),
                oracle=cost(group['oracle'],actual,base,True),
                separate_candidate_would_pass=accept)

def grouped(rows):
    g=defaultdict(dict)
    for r in rows:
        k=(r['scenario'],int(r['observed']))
        assert r['policy'] not in g[k]
        g[k][r['policy']]=r
    return g

def main():
    frozen=b.OUTPUT
    target=Path('reproduction-current')
    if target.exists():raise RuntimeError('Remove existing reproduction-current before rerun')
    b.OUTPUT=target
    try:b.run()
    finally:b.OUTPUT=frozen
    orig,rerun=grouped(load(frozen/'decisions.csv')),grouped(load(target/'decisions.csv'))
    assert len(orig)==len(rerun)==13*127 and set(orig)==set(rerun)
    fit,auth,test=[list(b.observations(b.DATA,m)) for m in ('09','10','11')]
    fit=[r for r in fit if r[3]<min(x[0] for x in auth)]
    auth=[r for r in auth if r[3]<min(x[0] for x in test)]
    observations={r[0]:r for r in test}
    mismatches=[]; changed=defaultdict(int); objectives=defaultdict(int); totals=defaultdict(lambda:[0.,0.]); guard_ambiguity=0
    for key,old in orig.items():
        new=rerun[key]
        _,forecast,actual,_=observations[key[1]]
        scale=D(old['EDF']['scale']); now=key[1]*1000
        proposal=b.episodes(fit,now,scale); authorization=b.episodes(auth,now,scale)
        a=validate(old,actual,forecast,proposal,authorization)
        c=validate(new,actual,forecast,proposal,authorization)
        for policy in ('point','adjusted','oracle'):
            if a[policy]!=c[policy]:
                objectives[policy]+=1
                mismatches.append(dict(scenario=key[0],observed=key[1],policy=policy,old=str(a[policy]),new=str(c[policy])))
        assert starts(old['EDF'])==starts(new['EDF'])
        for group,stats in ((old,a),(new,c)):
            if group['guarded']['status']!='EMPIRICAL_GATE_PASSED' and stats['separate_candidate_would_pass']:guard_ambiguity+=1
        for policy in old:
            if starts(old[policy])!=starts(new[policy]):changed[policy]+=1
            totals[key[0],policy][0]+=float(old[policy]['saved_g'])
            totals[key[0],policy][1]+=float(new[policy]['saved_g'])
    report=dict(rows=13*127*5,placement_differences=dict(changed),objective_differences=dict(objectives),
        guard_proposal_ambiguities=guard_ambiguity,objective_mismatches=mismatches,
        summary=[dict(scenario=s,policy=p,frozen_g=a,rerun_g=c,delta_g=c-a) for (s,p),(a,c) in totals.items()])
    (target/'audit.json').write_text(json.dumps(report,indent=2))
    print('REPRODUCTION AUDIT:',json.dumps({k:v for k,v in report.items() if k not in ('summary','objective_mismatches')}),flush=True)
    print('BASE CASE:',json.dumps([r for r in report['summary'] if r['scenario']=='full']),flush=True)
    if mismatches:raise AssertionError('Optimization objective discrepancy; inspect audit.json')
    print('All 8255 rerun and frozen decisions independently validated; primary integer objective and change-count ties agree. Exact placement identity is a separate check.',flush=True)
if __name__=='__main__':main()
