import unittest
from dataclasses import replace
from decimal import Decimal as D
from carbon.grid.calibration import live_vector, refresh, ArchiveVector, WIDTH, STEP, DAY
from carbon.grid.forecast import Forecast, GridSlot
from carbon.evidence.settlement import RetrospectiveGrid, ActualSlot, EnergySlice
from test_settlement import fixture,score
from test_live_grid import vector

class FeedbackTests(unittest.TestCase):
    def test_partial_mature_vector_and_refresh(self):
        obs=100*DAY
        f=Forecast('GB','neso-national-live:c',obs,tuple(
            GridSlot(obs+i*STEP,obs+(i+1)*STEP,D(100)) for i in range(WIDTH)))
        actual=RetrospectiveGrid('GB','https://api.carbonintensity.org.uk/intensity/test',(
            ActualSlot(obs,obs+STEP,D(130),obs+STEP),
            ActualSlot(obs+STEP,obs+2*STEP,D(80),obs+2*STEP)))
        v=live_vector(f,actual,obs+2*STEP)
        self.assertEqual(v.errors[:3],(D(30),D(-20),None))
        with self.assertRaises(ValueError): live_vector(f,actual,obs+STEP)
        c=refresh((vector(1,mature=40*DAY),vector(30),v),
                  fit_start_ms=DAY,authorization_start_ms=20*DAY,decision_ms=101*DAY)
        self.assertTrue(all(e is None for e in c.proposal[0].errors))
        self.assertEqual(len(c.authorization),2)
        self.assertEqual(c.authorization[-1].errors[:3],v.errors[:3])

    def test_refresh_rejects_duplicate_revision(self):
        v=vector(1)
        with self.assertRaises(ValueError):
            refresh((v,v),fit_start_ms=0,authorization_start_ms=20*DAY,decision_ms=100*DAY)

    def test_piecewise_energy_integration(self):
        r,p,e,g=fixture((100,20,40))
        late=replace(e,start_ms=1500,end_ms=2500,trace=(
            EnergySlice(1500,2000,D('.75')),EnergySlice(2000,2500,D('.25'))))
        result=score(r,p,late,g)
        self.assertEqual(result.status,'settled')
        self.assertEqual(result.execution_g,D(25))
        self.assertEqual(result.execution_energy_distribution,'piecewise_constant')
        wrong=replace(late,trace=(EnergySlice(1500,2500,D('.5')),))
        self.assertEqual(score(r,p,wrong,g).reason,'ENERGY_TRACE_MISMATCH')

if __name__=='__main__': unittest.main()
