import unittest
from dataclasses import replace
from decimal import Decimal as D
from itertools import product

from carbon.engine.forecast_plan import plan_forecast
from carbon.engine.guard import plan_guarded
from carbon.engine.reference import plan_reference
from carbon.replay.benchmark import DATA, compare, observations
from test_forecast_plan import req, signal
from test_guard import fixture


class OptimizationTests(unittest.TestCase):
    def test_exhaustive_net_objective(self):
        for prices in product((10, 50, 100), repeat=3):
            for cost in (D(0), D(35)):
                request = req("a", "b")
                result = plan_forecast(request, signal(*prices), step_ms=1000, change_cost_g=cost)
                expected = min(prices[i]+prices[j]+cost*((i!=0)+(j!=1))
                               for i,j in product(range(3),repeat=2) if i!=j)
                self.assertEqual(result.reason, "OPTIMAL")
                self.assertEqual(result.net_grams, expected)
                self.assertTrue(result.planner.verification.passed)

    def test_memory_and_dependencies(self):
        r = req("a", "b")
        r = replace(r,workers=(replace(r.workers[0],cores=2,memory_mib=128),))
        result = plan_forecast(r,signal(100,40,1),step_ms=1000)
        self.assertEqual(result.net_grams,41)
        parent, child = r.jobs
        r = replace(r, workers=(replace(r.workers[0],memory_mib=256),),
                    jobs=(replace(parent,release_ms=1000),replace(child,parent_ids=("a",))))
        plan = plan_forecast(r,signal(1,100,5),step_ms=1000).planner.selected_plan
        self.assertEqual([p.start_ms for p in plan],[1000,2000])

    def test_fixed_and_deadline(self):
        r = req("a","b")
        fixed = plan_reference(r).selected_plan[0]
        r = replace(r,fixed_placements=(fixed,),jobs=(r.jobs[0],replace(r.jobs[1],deadline_ms=2000)))
        result = plan_forecast(r,signal(100,50,1),step_ms=1000)
        self.assertEqual(result.net_grams,150)
        self.assertEqual(result.planner.selected_plan[0],fixed)

    def test_cross_split_maturity_and_margin(self):
        r,s,p,a = fixture()
        late = p[:-1]+(replace(p[-1],matured_ms=a[0].observed_ms),)
        gate = plan_guarded(r,s,late,a,change_cost_g=D(1),step_ms=1000)
        self.assertEqual(gate.reason,"EPISODE_LEAKAGE")
        strict = plan_guarded(r,s,p,a,change_cost_g=D(1),minimum_gain_g=D(500),step_ms=1000)
        self.assertFalse(strict.authorized)

    def test_oracle_is_only_planner_seeing_future(self):
        fit,guard,test = [list(observations(DATA,m)) for m in ("09","10","11")]
        fit = [x for x in fit if x[3] < guard[0][0]]
        guard = [x for x in guard if x[3] < test[0][0]]
        obs,f,a,mature = test[0]
        original = list(compare(test[0],fit,guard))
        altered = list(compare((obs,f,[999]*5+[0]*7,mature),fit,guard))
        self.assertEqual([x["starts"] for x in original[:-1]], [x["starts"] for x in altered[:-1]])
        self.assertNotEqual(original[-1]["starts"],altered[-1]["starts"])
        self.assertEqual(len(original),5)
        self.assertTrue(all(row["issues"]==0 and row["misses"]==0 for row in original))
