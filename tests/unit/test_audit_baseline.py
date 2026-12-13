"""Astra I0: regression evidence, not desired behavior for known defects."""
import json,unittest
from pathlib import Path
from api.control import snapshot
CASES=json.loads((Path(__file__).resolve().parents[1]/'fixtures/control/audit-cases.json').read_text())['cases']
class AuditBaseline(unittest.TestCase):
    def test_valid_cohorts_and_cost_boundary(self):
        for name,case in CASES.items():
            if case['expected']['invalid']: continue
            with self.subTest(name=name):
                result=snapshot(case['request'])
                d=result['decision']
                unresolved=sorted(j['job_id'] for j in result['jobs'] if j['state']=='unresolved')
                self.assertEqual(unresolved,sorted(case['expected']['unresolved']))
                reserved={j['job_id'] for j in result['jobs'] if j['state']=='reserved'}
                self.assertEqual(reserved,{p['job_id'] for p in d['selected_plan'] or []})
                self.assertEqual(len(reserved)+len(unresolved),case['expected']['active'])
                if reserved:self.assertTrue(d['verification']['passed'])
    def test_ledger_frozen_example(self):
        d=snapshot(CASES['ledger']['request'])['decision']
        gross=sum(p['expected_emissions_g'] for p in d['selected_plan'])
        self.assertAlmostEqual(gross,204.5)
        self.assertAlmostEqual(d['selected_grams'],224.5)
        self.assertAlmostEqual(d['reference_grams'],343.5)
        self.assertAlmostEqual(d['saved_grams'],119)
    def test_negative_retrospective(self):
        s=snapshot(CASES['negative']['request'])
        g=next(r for r in s['comparison'] if r['policy']=='Guarded')
        self.assertAlmostEqual(g['saved_g'],-6)
