import json
import unittest
from dataclasses import replace
from decimal import Decimal as D
from datetime import datetime, timezone
from pathlib import Path
from carbon.grid.neso import normalize, GridFetchError
from carbon.grid.calibration import ArchiveCalibration, ArchiveVector, WIDTH, DAY, STEP
from carbon.grid.forecast import Forecast, GridSlot
from carbon.engine.models import Job, PlannerRequest, Profile, Worker
from carbon.engine.service import plan_with_archive

NOW=100*DAY

def payload(forecast=80, actual=999):
    return json.dumps({'data':[{'from':'2026-12-12T12:00Z','to':'2026-12-12T12:30Z',
        'intensity':{'forecast':forecast,'actual':actual}}]}).encode()

def vector(day,offset=0,error=0,mature=None):
    observed=day*DAY+offset
    return ArchiveVector(observed,tuple(D(error) for _ in range(WIDTH)),
        tuple(mature if mature is not None else observed+DAY for _ in range(WIDTH)))

def signal():
    return Forecast('GB','neso-national-live:fixture',NOW,tuple(
        GridSlot(NOW+i*STEP,NOW+(i+1)*STEP,D(200 if i==0 else 20))
        for i in range(WIDTH)))

class LiveGridTests(unittest.TestCase):
    def test_live_normalization_excludes_actual(self):
        c=normalize(payload(),NOW,'test')
        self.assertEqual(c.signal.slots[0].intensity,D(80))
        self.assertEqual(c.signal.observed_ms,NOW)
        self.assertEqual(len(c.body_sha256),64)
        self.assertNotEqual(c.body_sha256,normalize(payload(actual=1),NOW,'test').body_sha256)
        self.assertEqual(normalize(payload(actual=1),NOW,'test').signal.slots,c.signal.slots)

    def test_live_normalization_rejects_bad_data(self):
        for f in (-1,True,'80'):
            with self.assertRaises(GridFetchError): normalize(payload(f),NOW,'test')
        self.assertIsNone(normalize(payload(None),NOW,'test').signal.slots[0].intensity)
        rows=json.loads(payload())['data']
        with self.assertRaises(GridFetchError): normalize(json.dumps({'data':rows*2}).encode(),NOW,'test')

    def test_match_by_lead_and_chronology(self):
        proposal=(vector(1,error=5),vector(1,offset=600000,error=999),
                  vector(2,mature=40*DAY))
        auth=tuple(vector(i,error=2) for i in range(30,50))
        c=ArchiveCalibration(proposal,auth)
        m=c.match(signal(),NOW)
        self.assertEqual(len(m.proposal),1)
        self.assertEqual(m.proposal[0].errors,(D(5),)*WIDTH)
        self.assertEqual(len(m.authorization),20)
        m=c.match(signal(),NOW+STEP)
        self.assertEqual(len(m.signal.slots),WIDTH-1)
        self.assertEqual(len(m.authorization[0].errors),WIDTH-1)
        self.assertIsNone(c.match(replace(signal(),zone='IN-KA'),NOW))
        self.assertIsNone(c.match(replace(signal(),capture_id='unknown'),NOW))
        self.assertIsNone(c.match(replace(signal(),slots=signal().slots[1:]),NOW))

    def test_guarded_live_planning(self):
        r=PlannerRequest('e',1,'live',NOW,'GB',
            (Job('a','wf',NOW,NOW+3*STEP,('m',)),),
            (Worker('w','GB',1,128),),(Profile('w','m','v',STEP,1,128,1,energy_low_kwh=.95,energy_high_kwh=1.05),),
            policy='guarded')
        c=ArchiveCalibration(tuple(vector(i) for i in range(1,11)),
                             tuple(vector(i) for i in range(30,50)))
        out=plan_with_archive(r,signal(),c,change_cost_g=D(10),change_cost_upper_g=D(12),step_ms=STEP)
        self.assertTrue(out.guard.authorized)
        self.assertTrue(out.robustness.passed)
        self.assertGreater(out.planner.selected_plan[0].start_ms,NOW)
        self.assertEqual(plan_with_archive(r,signal(),None).reason,'NO_MATCHED_CALIBRATION')

    def test_real_november_vintage_matches_archive(self):
        from carbon.grid.history import observations
        c=ArchiveCalibration.load(Path('docs/experiments/data'))
        obs,forecast,_,_=next(observations(Path('docs/experiments/data'),'11'))
        received=obs*1000
        start=((received+STEP-1)//STEP)*STEP
        s=Forecast('GB','neso-national:archive-fixture',received,tuple(
            GridSlot(start+i*STEP,start+(i+1)*STEP,D(v)) for i,v in enumerate(forecast)))
        m=c.match(s,start)
        self.assertIsNotNone(m)
        self.assertGreaterEqual(len(m.authorization),20)
        self.assertTrue(all(e.matured_ms<start for e in m.proposal+m.authorization))

    def test_actual_archive_load(self):
        c=ArchiveCalibration.load(Path('docs/experiments/data'))
        self.assertGreater(len(c.proposal),100)
        self.assertGreater(len(c.authorization),100)
        self.assertTrue(all(len(v.errors)==WIDTH for v in c.proposal+c.authorization))

if __name__=='__main__': unittest.main()
