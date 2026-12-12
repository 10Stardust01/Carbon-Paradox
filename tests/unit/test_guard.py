import unittest
from dataclasses import replace
from decimal import Decimal as D
from carbon.engine.guard import ResidualEpisode, plan_guarded
from carbon.grid.forecast import Forecast, GridSlot
from test_forecast_plan import req, signal

DAY = 86400000
NOW = 100*DAY


def fixture():
    r = req('a', 'b', policy='guarded')
    r = replace(r, now_ms=NOW, jobs=tuple(replace(j, release_ms=NOW, deadline_ms=NOW+3000) for j in r.jobs))
    s = replace(signal(180,20,10), observed_ms=NOW,
                slots=tuple(GridSlot(NOW+x.start_ms,NOW+x.end_ms,x.intensity) for x in signal(180,20,10).slots))
    def episodes(start, count, errors=(0,0,0)):
        return tuple(ResidualEpisode(str(i),i,'GB',i*DAY,(i+1)*DAY,tuple(map(D,errors))) for i in range(start,start+count))
    return r,s,episodes(1,10),episodes(30,20)


class GuardTests(unittest.TestCase):
    def test_positive(self):
        r,s,p,a=fixture()
        out=plan_guarded(r,s,p,a,change_cost_g=D(10),step_ms=1000)
        self.assertTrue(out.authorized)
        self.assertGreater(out.lower_decile_g,0)
        self.assertNotEqual(out.decision.planner.selected_plan,out.decision.planner.reference_plan)
    def test_tail_rejects_even_with_positive_mean(self):
        r,s,p,a=fixture()
        a=tuple(replace(x,errors=(D(0),D(0),D(300))) if i<2 else x for i,x in enumerate(a))
        out=plan_guarded(r,s,p,a,change_cost_g=D(10),step_ms=1000)
        self.assertFalse(out.authorized)
        self.assertGreater(out.mean_g,0)
        self.assertLess(out.lower_decile_g,0)
        self.assertEqual(out.decision.planner.selected_plan,out.decision.planner.reference_plan)
    def test_missing_cost_and_insufficient_days(self):
        r,s,p,a=fixture()
        self.assertEqual(plan_guarded(r,s,p,a,step_ms=1000).reason,'UNKNOWN_CHANGE_COST')
        self.assertEqual(plan_guarded(r,s,p,a[:-1],change_cost_g=D(0),step_ms=1000).reason,'INSUFFICIENT_BLOCKS')
    def test_duplicate_and_future_labels(self):
        r,s,p,a=fixture()
        for bad in (a[:-1]+(a[0],),a[:-1]+(replace(a[-1],matured_ms=NOW),)):
            self.assertEqual(plan_guarded(r,s,p,bad,change_cost_g=D(0),step_ms=1000).reason,'INVALID_EPISODES')
    def test_leakage(self):
        r,s,p,a=fixture()
        self.assertEqual(plan_guarded(r,s,a[:1],a,change_cost_g=D(0),step_ms=1000).reason,'EPISODE_LEAKAGE')
    def test_overhead(self):
        r,s,p,a=fixture()
        out=plan_guarded(r,s,p,a,change_cost_g=D(500),step_ms=1000)
        self.assertFalse(out.authorized)
        self.assertEqual(out.reason,'NONPOSITIVE_TAIL_OR_MEAN')
