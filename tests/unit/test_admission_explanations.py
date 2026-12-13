import unittest,copy
from test_audit_baseline import CASES
from api.control import snapshot,InvalidDependency
class AdmissionExplanations(unittest.TestCase):
    def check_case(self,name,code,required=None,available=None):
        s=snapshot(CASES[name]['request'])
        blockers=[b for a in s['admissions'] for b in a['blockers']]
        matches=[b for b in blockers if b['code']==code]
        self.assertTrue(matches,blockers)
        if required is not None:self.assertTrue(any(b['required']==required and b['available']==available for b in matches),matches)
        return s
    def test_cpu_and_ram(self):
        s=self.check_case('cpu','CPU_EXCEEDS_WORKER',2,1)
        self.assertEqual((s['coverage']['reserved'],s['coverage']['active']),(4,5))
        self.assertEqual(s['checks']['scope'],'admitted_only')
        self.assertTrue(s['checks']['passed'])
        self.check_case('ram','RAM_EXCEEDS_WORKER',1025,1024)
    def test_gap_and_heuristic(self):
        self.check_case('too-long','NO_CONTIGUOUS_WINDOW',5460000,5400000)
        self.check_case('ordering-standard','SEARCH_INCONCLUSIVE')
        self.assertEqual(snapshot(CASES['ordering-urgent']['request'])['coverage']['reserved'],2)
    def test_atomic(self):
        s=self.check_case('atomic','NO_CONTIGUOUS_WINDOW')
        self.assertEqual(next(a for a in s['admissions'] if a['workflow_id']=='third')['task_ids'],['b','c'])
    def test_idle(self):
        for name in ('empty','all-cancelled'):
            s=snapshot(CASES[name]['request'])
            self.assertEqual(s['coverage']['state'],'idle')
            self.assertIsNone(s['checks']['passed'])
            self.assertIsNone(s['decision']['saved_grams'])
            self.assertEqual(s['decision']['reason'],'NO_ACTIVE_WORK')
    def test_invalid_graphs(self):
        for name in ('cycle','foreign-parent'):
            with self.assertRaises(InvalidDependency):snapshot(CASES[name]['request'])
        for parent in ('7-task-6','old','unknown'):
            req=copy.deepcopy(CASES['cpu']['request'])
            req['tasks'][-1]['parents']=[parent]
            with self.assertRaises(InvalidDependency):snapshot(req)
