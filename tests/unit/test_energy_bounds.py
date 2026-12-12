import unittest
from dataclasses import replace
from decimal import Decimal as D
from carbon.engine.service import plan_epoch
from test_guard import fixture

class EnergyBoundTests(unittest.TestCase):
    def check(self,r,s,p,a,upper=D(10)):
        return plan_epoch(r,s,proposal=p,authorization=a,step_ms=1000,
                          change_cost_g=D(10),require_energy_bounds=True,
                          change_cost_upper_g=upper)

    def test_unknown_bounds_fall_back(self):
        r,s,p,a=fixture()
        out=self.check(r,s,p,a)
        self.assertEqual(out.reason,'ENERGY_BOUNDS_UNKNOWN')
        self.assertFalse(out.guard.authorized)
        self.assertEqual(out.planner.selected_plan,out.planner.reference_plan)

    def test_tight_bounds_preserve_benefit(self):
        r,s,p,a=fixture()
        r=replace(r,profiles=tuple(replace(q,energy_low_kwh=.9,energy_high_kwh=1.1) for q in r.profiles))
        out=self.check(r,s,p,a)
        self.assertTrue(out.guard.authorized)
        self.assertTrue(out.robustness.passed)
        self.assertGreater(out.robustness.decile_lower_g,0)

    def test_wide_energy_bounds_reject(self):
        r,s,p,a=fixture()
        r=replace(r,profiles=tuple(replace(q,energy_low_kwh=.01,energy_high_kwh=3) for q in r.profiles))
        out=self.check(r,s,p,a)
        self.assertEqual(out.reason,'ENERGY_RANGE_CROSSES_BREAK_EVEN')
        self.assertFalse(out.guard.authorized)
        self.assertGreater(out.guard.mean_g,0)
        self.assertLess(out.robustness.mean_lower_g,0)

    def test_unknown_upper_overhead(self):
        r,s,p,a=fixture()
        r=replace(r,profiles=tuple(replace(q,energy_low_kwh=1,energy_high_kwh=1) for q in r.profiles))
        self.assertEqual(self.check(r,s,p,a,upper=None).reason,'OVERHEAD_BOUND_UNKNOWN')

if __name__=='__main__': unittest.main()
