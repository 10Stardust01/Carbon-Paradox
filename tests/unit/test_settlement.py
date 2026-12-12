import unittest
import json
from dataclasses import replace
from decimal import Decimal as D
from carbon.engine.models import Job, PlannerRequest, Worker, Profile
from carbon.engine.service import plan_epoch
from carbon.grid.forecast import Forecast, GridSlot
from carbon.grid.neso import normalize_retrospective
from carbon.evidence.settlement import ActualSlot, RetrospectiveGrid, CompletedExecution, settle

def fixture(values=(100,20,10)):
    r=PlannerRequest('epoch',7,'live',0,'GB',
        (Job('a','wf',0,3000,('m',)),),
        (Worker('w','GB',1,128),),(Profile('w','m','v',1000,1,128,1),),
        policy='forecast_minimum')
    f=Forecast('GB','forecast',0,tuple(GridSlot(i*1000,(i+1)*1000,D(v))
                                      for i,v in enumerate((100,20,10))))
    p=plan_epoch(r,f,step_ms=1000,change_cost_g=D(10)).planner
    e=CompletedExecution('a','w',2000,3000,'a'*64,True,D(1),'wall_meter','wall')
    grid=RetrospectiveGrid('GB','actual',tuple(ActualSlot(i*1000,(i+1)*1000,D(v),4000)
                                              for i,v in enumerate(values)))
    return r,p,e,grid

def score(r,p,e,g,**kw):
    return settle(r,p,(e,),g,cutoff_ms=5000,baseline_boundary='wall',
                  additional_g=kw.pop('additional_g',D(10)),
                  additional_cost_method=kw.pop('additional_cost_method','modeled'),**kw)

class SettlementTests(unittest.TestCase):
    def test_settled_and_negative_savings(self):
        r,p,e,g=fixture()
        out=score(r,p,e,g)
        self.assertEqual(out.status,'settled')
        self.assertEqual(out.baseline_g,D(100))
        self.assertEqual(out.execution_g,D(10))
        self.assertEqual(out.savings_g,D(80))
        self.assertEqual(out.savings_pct,D(80))
        self.assertEqual(out.baseline_method,'counterfactual_profile')
        r,p,e,g=fixture((100,20,150))
        self.assertEqual(score(r,p,e,g).savings_g,D(-60))

    def test_waiting_for_label_or_execution(self):
        r,p,e,g=fixture()
        self.assertEqual(score(r,p,e,replace(g,slots=g.slots[:-1])).status,'pending')
        self.assertEqual(score(r,p,e,None).status,'pending')
        result=settle(r,p,(),g,cutoff_ms=5000,baseline_boundary='wall',
                     additional_g=D(0),additional_cost_method='none')
        self.assertEqual(result.reason,'AWAITING_COMPLETIONS')

    def test_invalid_or_unknown_evidence(self):
        r,p,e,g=fixture()
        for execution,reason in ((replace(e,output_validated=False),'OUTPUT_NOT_VALIDATED'),
                                 (replace(e,energy_boundary='package'),'ENERGY_BOUNDARY_MISMATCH'),
                                 (replace(e,energy_kwh=None),'EXECUTION_ENERGY_UNKNOWN')):
            self.assertEqual(score(r,p,execution,g).reason,reason)
        self.assertEqual(score(r,p,e,g,additional_g=None).reason,'ADDITIONAL_COST_UNKNOWN')
        self.assertEqual(score(r,replace(p,op_version=99),e,g).reason,'EPOCH_MISMATCH')
        self.assertEqual(score(r,p,e,replace(g,zone='IN-KA')).reason,'INVALID_RETROSPECTIVE_GRID')

    def test_late_execution_is_not_erased(self):
        r,p,e,g=fixture()
        late=replace(e,start_ms=2500,end_ms=3500)
        grid=replace(g,slots=g.slots+(ActualSlot(3000,4000,D(30),4000),))
        out=score(r,p,late,grid)
        self.assertEqual(out.status,'settled')
        self.assertEqual(out.deadline_misses,1)
        self.assertEqual(out.execution_g,D(20))

    def test_no_forecast_substitution(self):
        rows={'data':[{'from':'2026-12-12T12:00Z','to':'2026-12-12T12:30Z',
                      'intensity':{'forecast':80,'actual':None}}]}
        grid=normalize_retrospective(json.dumps(rows).encode(),1800000000000,'test')
        self.assertIsNone(grid.slots[0].intensity)

if __name__=='__main__': unittest.main()
