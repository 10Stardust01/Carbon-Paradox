import unittest
from dataclasses import replace
from decimal import Decimal as D
from carbon.engine.models import Job, Worker, Profile
from carbon.grid.forecast import Forecast, GridSlot
from carbon.evidence.settlement import RetrospectiveGrid, ActualSlot
from carbon.replay.stream import Arrival, ForecastEvent, run_stream, score_pair

def forecast(capture,obs,values):
    return Forecast('GB',capture,obs,tuple(GridSlot(i*1000,(i+1)*1000,D(v)) for i,v in enumerate(values)))

def job(jid,release,deadline,parents=()):
    return Job(jid,jid,release,deadline,('m',),parent_ids=parents)

def run(policy,arrivals,forecasts):
    return run_stream(begin_ms=0,end_ms=5000,zone='GB',arrivals=arrivals,forecasts=forecasts,
        workers=(Worker('w','GB',1,256),),profiles=(Profile('w','m','v',1000,1,128,1),),
        policy=policy,change_cost_g=D(5),step_ms=1000)

class StreamTests(unittest.TestCase):
    def test_new_arrival_keeps_running_fixed(self):
        arrivals=(Arrival(0,(job('a',0,4000),)),Arrival(500,(job('b',500,3000),)))
        result=run('earliest',arrivals,())
        self.assertEqual([(p.job_id,p.start_ms) for p in result.completed],[('a',0),('b',1000)])
        self.assertEqual(result.epochs[1].request.fixed_placements,(result.completed[0],))
        self.assertEqual(result.incomplete,())
        self.assertEqual(result.deadline_misses,0)

    def test_future_forecast_never_changes_earlier_decision(self):
        arrivals=(Arrival(0,(job('a',0,4000),)),Arrival(500,(job('b',500,4000),)))
        original=ForecastEvent(0,forecast('first',0,(100,1,50,90,90)))
        revised=ForecastEvent(500,forecast('later',500,(100,90,1,1,90)))
        result=run('forecast_minimum',arrivals,(original,revised))
        different=run('forecast_minimum',arrivals,(original,replace(revised,signal=forecast('other',500,(1,100,50,10,90)))))
        self.assertEqual(result.epochs[0].decision.planner.selected_plan,
                         different.epochs[0].decision.planner.selected_plan)
        self.assertEqual(result.incomplete,())
        self.assertTrue(all(e.decision.planner.verification.passed for e in result.epochs))
        with self.assertRaises(ValueError):
            run('forecast_minimum',arrivals,(replace(revised,at_ms=0),))

    def test_completed_dependency_and_dropout(self):
        arrivals=(Arrival(0,(job('a',0,2000),)),Arrival(2000,(job('b',2000,4000,('a',)),)))
        result=run('forecast_minimum',arrivals,(
            ForecastEvent(0,forecast('first',0,(10,100,100,10,20))),ForecastEvent(2000,None)))
        self.assertEqual(result.incomplete,())
        self.assertEqual(result.completed[1].start_ms,2000)
        self.assertEqual(result.epochs[-1].decision.reason,'GRID_UNAVAILABLE')
        self.assertEqual(result.epochs[-1].request.completed_parents[0].job_id,'a')

    def test_pair_scores_once_and_refuses_incomplete(self):
        arrivals=(Arrival(0,(job('a',0,4000),)),)
        forecasts=(ForecastEvent(0,forecast('first',0,(100,20,10,50,50))),)
        base=run('earliest',arrivals,forecasts)
        chosen=run('forecast_minimum',arrivals,forecasts)
        grid=RetrospectiveGrid('GB','actual',tuple(
            ActualSlot(i*1000,(i+1)*1000,D(v),6000) for i,v in enumerate((100,20,10,50,50))))
        score=score_pair(base,chosen,grid,cutoff_ms=6000)
        self.assertEqual(score.savings_g,D(85))
        self.assertEqual(chosen.changed_reservations,1)
        self.assertEqual(score_pair(base,replace(chosen,incomplete=('a',)),grid,cutoff_ms=6000).status,'unscored')

if __name__=='__main__': unittest.main()
