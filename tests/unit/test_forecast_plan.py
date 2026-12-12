import unittest
from dataclasses import replace
from decimal import Decimal as D
from pathlib import Path
import tempfile
import sqlite3
from carbon.engine.models import Job, Worker, Profile, PlannerRequest, Placement
from carbon.engine.forecast_plan import plan_forecast
from carbon.evidence.carbon import audit_grams, placement_grams
from carbon.grid.forecast import Forecast, GridSlot, gb_as_of


def signal(*values):
    return Forecast('GB','capture',0,tuple(GridSlot(i*1000,(i+1)*1000,D(v) if v is not None else None) for i,v in enumerate(values)))


def req(*ids, policy='forecast_minimum'):
    return PlannerRequest('e',1,'replay',0,'GB',tuple(Job(x,x,0,3000,('m',)) for x in ids),
                          (Worker('w','GB',1,256),),(Profile('w','m','v',1000,1,128,1),),policy=policy)


class ForecastTests(unittest.TestCase):
    def test_exact_overlap(self):
        r=req('a'); p=Placement('a','w','m',750,1750,1,128,'v')
        self.assertEqual(placement_grams(r,p,signal(80,120)),D(110))
        self.assertEqual(audit_grams(r,(p,),signal(80,120)),D(110))
    def test_joint_displacement(self):
        out=plan_forecast(req('a','b'),signal(80,20,160),step_ms=1000)
        self.assertEqual(out.reference_grams,D(100))
        self.assertEqual(out.literal_grams,D(100))
        self.assertEqual(out.planner.selected_plan,out.planner.reference_plan)
    def test_joint_improvement(self):
        out=plan_forecast(req('a','b'),signal(180,20,10),step_ms=1000)
        self.assertEqual(out.reference_grams,D(200))
        self.assertEqual(out.literal_grams,D(30))
        self.assertEqual({p.start_ms for p in out.planner.selected_plan},{1000,2000})
    def test_guard_does_not_dispatch_literal(self):
        out=plan_forecast(req('a',policy='guarded'),signal(80,20,10),step_ms=1000)
        self.assertEqual(out.literal_grams,D(10))
        self.assertEqual(out.planner.selected_plan,out.planner.reference_plan)
    def test_missing(self):
        self.assertEqual(plan_forecast(req('a'),signal(None,20,10)).reason,'REFERENCE_CARBON_UNKNOWN')
    def test_future_and_wrong_zone(self):
        for s in (replace(signal(1,2,3),observed_ms=1),replace(signal(1,2,3),zone='IN-KA')):
            self.assertEqual(plan_forecast(req('a'),s).reason,'GRID_UNAVAILABLE')
    def test_budget(self):
        out=plan_forecast(req('a','b'),signal(180,20,10),step_ms=1000,max_combinations=1)
        self.assertEqual(out.reason,'COMBINATION_BUDGET')
        self.assertTrue(out.planner.verification.passed)
        self.assertFalse(out.planner.optimal)
    def test_archive_observation_cutoff(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'db.sqlite'
            with sqlite3.connect(p) as db:
                db.executescript('''CREATE TABLE captures(capture_utc,observed_utc,source,endpoint);
                CREATE TABLE national_intensity(window_utc,capture_utc,forecast,actual);
                INSERT INTO captures VALUES(1,10,'live','national_fw48h'),(2,20,'live','national_fw48h');
                INSERT INTO national_intensity VALUES(1800,1,30,999),(1800,2,5,999);''')
            db.close()
            self.assertIsNone(gb_as_of(p,9999))
            self.assertEqual(gb_as_of(p,19999).slots[0].intensity,D(30))
            self.assertEqual(gb_as_of(p,20000).slots[0].intensity,D(5))

if __name__ == '__main__': unittest.main()
