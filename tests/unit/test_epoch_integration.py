import unittest
from dataclasses import replace
from decimal import Decimal as D
from unittest.mock import patch
from carbon.engine.models import CompletedParent, Job, PlannerRequest, Profile, Worker
from carbon.engine.reference import plan_reference
from carbon.engine.service import plan_epoch
from carbon.grid.forecast import Forecast, GridSlot
from carbon.verify.feasibility import verify

DAY = 86400000
NOW = 100 * DAY

def fixture(policy='forecast_minimum'):
    r = PlannerRequest('epoch-7', 17, 'live', NOW, 'GB',
        (Job('child', 'wf', NOW, NOW+3000, ('m',), parent_ids=('parent',)),),
        (Worker('w', 'GB', 1, 256),), (Profile('w', 'm', 'v', 1000, 1, 128, 1),),
        policy=policy, completed_parents=(CompletedParent('parent', NOW-1, 'a'*64),))
    s = Forecast('GB','capture',NOW,tuple(
        GridSlot(NOW+i*1000,NOW+(i+1)*1000,D(v)) for i,v in enumerate((100,20,10))))
    return r,s

class EpochTests(unittest.TestCase):
    def test_completed_parent_reference_and_cp(self):
        r,s = fixture()
        ref = plan_reference(r)
        self.assertEqual(ref.selected_plan[0].start_ms, NOW)
        out = plan_epoch(r,s,step_ms=1000,change_cost_g=D(1))
        self.assertEqual(out.reason,'OPTIMAL')
        self.assertEqual(out.planner.selected_plan[0].start_ms,NOW+2000)
        self.assertEqual(out.planner.op_version,17)
        self.assertTrue(verify(r,out.planner.selected_plan,frozenset(('child',))).passed)
        self.assertEqual(len(out.planner.selected_plan),1)

    def test_completed_parent_facts_invalid(self):
        r,_ = fixture()
        for facts in ((), (CompletedParent('parent',NOW+1,'a'*64),),
                      (CompletedParent('parent',NOW-1,'bad'),),
                      (r.completed_parents[0],r.completed_parents[0])):
            bad = replace(r,completed_parents=facts)
            self.assertIsNone(plan_reference(bad).selected_plan)
        self.assertFalse(verify(replace(r,completed_parents=()),plan_reference(r).selected_plan,
                                frozenset(('child',))).passed)

    def test_earliest_and_missing_grid(self):
        r,s = fixture('earliest')
        self.assertEqual(plan_epoch(r,s).reason,'REFERENCE_POLICY')
        r = replace(r,policy='guarded')
        self.assertEqual(plan_epoch(r,s).reason,'UNKNOWN_CHANGE_COST')
        out = plan_epoch(r,None,change_cost_g=D(0))
        self.assertEqual(out.reason,'GRID_UNAVAILABLE')
        self.assertTrue(out.planner.verification.passed)

    def test_solver_missing_falls_back(self):
        r,s = fixture()
        with patch('carbon.engine.service.plan_forecast',side_effect=ModuleNotFoundError(name='ortools')):
            out = plan_epoch(r,s)
        self.assertEqual(out.reason,'SOLVER_UNAVAILABLE')
        self.assertEqual(out.planner.selected_plan,out.planner.reference_plan)

    def test_guard_cannot_select_without_history(self):
        r,s = fixture('guarded')
        out = plan_epoch(r,s,change_cost_g=D(0),max_combinations=100,step_ms=1000)
        self.assertEqual(out.reason,'INSUFFICIENT_BLOCKS')
        self.assertEqual(out.planner.selected_plan,out.planner.reference_plan)
        self.assertFalse(out.guard.authorized)

if __name__ == '__main__': unittest.main()
