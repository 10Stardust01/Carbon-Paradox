import unittest
from api.control import snapshot,default_tasks
class ControlPlaneTests(unittest.TestCase):
    def test_default_and_different_vintage(self):
        a=snapshot({}); b=snapshot({'case':20})
        self.assertTrue(a['decision']['verification']['passed'])
        self.assertEqual(len(a['comparison']),5)
        self.assertNotEqual(a['grid']['slots'],b['grid']['slots'])
        self.assertEqual(len(a['jobs']),2)
        self.assertEqual(a['workers'][0]['heartbeat_age_s'],None)
    def test_dependency_and_cancellation(self):
        tasks=default_tasks();tasks[1]['parents']=['backup']
        r=snapshot({'tasks':tasks,'policy':'earliest'})
        p={q['job_id']:q for q in r['decision']['selected_plan']}
        self.assertGreaterEqual(p['analytics']['start_ms'],p['backup']['end_ms'])
        tasks[1]['cancelled']=True
        r=snapshot({'tasks':tasks})
        self.assertEqual(r['jobs'][1]['state'],'cancelled')
        self.assertEqual(len(r['decision']['selected_plan']),1)
    def test_capacity_and_validation(self):
        tasks=default_tasks();tasks[0]['cores']=2;tasks[1]['cores']=2
        r=snapshot({'tasks':tasks,'cores':1})
        self.assertTrue(all(j['state']=='unresolved' for j in r['jobs']))
        with self.assertRaises(ValueError):snapshot({'case':999})
