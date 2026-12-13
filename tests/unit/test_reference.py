import unittest
from dataclasses import replace
from carbon.engine.models import Job, Worker, Profile, PlannerRequest, Placement
from carbon.engine.reference import plan_reference
from carbon.verify.feasibility import verify


def job(jid, deadline=3000, **kw):
    return Job(jid, kw.pop('workflow_id', jid), 0, deadline, ('m',), **kw)


def request(*jobs, cores=1, **kw):
    return PlannerRequest('epoch', 1, 'live', 0, 'GB', jobs, (Worker('w','GB',cores,256),), (Profile('w','m','v1',1000,1,128),), **kw)


class ReferenceTests(unittest.TestCase):
    def test_empty(self):
        self.assertEqual(plan_reference(request()).selected_plan, ())
    def test_capacity_and_determinism(self):
        r = request(job('a'), job('b'))
        plan = plan_reference(r).selected_plan
        self.assertEqual([(p.job_id,p.start_ms,p.end_ms) for p in plan], [('a',0,1000),('b',1000,2000)])
        self.assertEqual(plan, plan_reference(replace(r,jobs=r.jobs[::-1])).selected_plan)
    def test_parallel(self):
        plan = plan_reference(request(job('a'),job('b'),cores=2)).selected_plan
        self.assertEqual([p.start_ms for p in plan],[0,0])
    def test_dependencies(self):
        plan = plan_reference(request(job('b',parent_ids=('a',),workflow_id='a'),job('a'))).selected_plan
        self.assertEqual(plan[1].start_ms,1000)
    def test_atomic_unresolved(self):
        r = request(job('a',1000),job('b',1000,workflow_id='a'))
        out = plan_reference(r)
        self.assertEqual(out.selected_plan,())
        self.assertEqual(out.admissions[0].status,'unresolved')
    def test_existing_and_fixed(self):
        fixed = Placement('a','w','m',0,1000,1,128,'v1')
        r = request(job('a',committed=True),job('b',1000),fixed_placements=(fixed,))
        self.assertEqual(plan_reference(r).selected_plan,(fixed,))
    def test_verifier_independent_overlap(self):
        r=request(job('a'),job('b'))
        p=plan_reference(r).selected_plan
        bad=(p[0],replace(p[1],start_ms=999,end_ms=1999))
        self.assertIn('CAPACITY_OVERLAP',[i.code for i in verify(r,bad,frozenset(('a','b'))).issues])
    def test_deadline(self):
        r=request(job('a',500))
        self.assertEqual(plan_reference(r).admissions[0].status,'unresolved')
    def test_wrong_zone(self):
        r=request(job('a'))
        r=replace(r,workers=(replace(r.workers[0],zone='IN-KA'),))
        self.assertEqual(plan_reference(r).selected_plan,())
    def test_invalid_duplicate(self):
        self.assertEqual(plan_reference(request(job('a'),job('a'))).status,'invalid')
    def test_guarded_explicit_fallback(self):
        out=plan_reference(request(job('a'),policy='guarded'))
        self.assertIn('reference_fallback',out.status)
        self.assertIsNone(out.proposed_plan)
    def test_cycle_unresolved(self):
        r=request(job('a',parent_ids=('b',)),job('b',parent_ids=('a',),workflow_id='a'))
        self.assertEqual(plan_reference(r).selected_plan,())

if __name__ == '__main__': unittest.main()
