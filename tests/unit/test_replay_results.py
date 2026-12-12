"""Independent validation of the published benchmark and small-instance oracle."""
import csv
from collections import defaultdict
from itertools import product
import unittest
import xml.etree.ElementTree as ET

from carbon.grid.history import observations
from carbon.replay.benchmark import DATA, OUTPUT, summarize


class ResultsTests(unittest.TestCase):
    def test_all_decisions(self):
        actuals = {obs: actual for obs, _, actual, _ in observations(DATA, "11")}
        grouped = defaultdict(dict)
        with (OUTPUT / "decisions.csv").open(encoding="utf8") as stream:
            rows = list(csv.DictReader(stream))
        self.assertEqual(len(rows), 13 * 127 * 5)
        for row in rows:
            obs = int(row["observed"])
            actual = actuals[obs]
            jobs, cores = int(row["jobs"]), int(row["cores"])
            starts = dict(tuple(map(int, item.split("@"))) for item in row["starts"].split("|"))
            self.assertEqual(set(starts), set(range(jobs)))
            load = [0]*12
            for job, start in starts.items():
                end = start + 2 + job%2
                self.assertGreaterEqual(start, 0)
                self.assertLessEqual(end, min(12, 8+4*(job%2)+int(row["slack"])))
                for slot in range(start,end):
                    load[slot] += 1
            self.assertLessEqual(max(load), cores)
            group = grouped[row["scenario"],obs]
            group[row["policy"]] = starts
            changes = sum(start != group["EDF"][job] for job,start in starts.items())
            net = sum(x*y for x,y in zip(load,actual))/2 + changes*int(row["overhead"])
            self.assertEqual(net,float(row["net_g"]))
            self.assertEqual(float(row["baseline_g"])-net,float(row["saved_g"]))
            self.assertEqual(int(row["issues"])+int(row["misses"]),0)
            if row["scenario"]=="full" and row["policy"]=="oracle":
                costs = [sum(actual[a:a+2]+actual[b:b+3])/2+10*((a!=0)+(b!=2))
                         for a,b in product(range(7),range(10)) if a+2<=b or b+3<=a]
                self.assertEqual(min(costs),net)
            for key in ("saved_g","baseline_g","solver_ms","planner_ms","wait_min","jobs_h","utilization"):
                row[key] = float(row[key])
            for key in ("changed","harm","misses","issues"):
                row[key] = int(row[key])
        self.assertEqual(len(grouped),13*127)
        for plans in grouped.values():
            self.assertEqual(set(plans),{"EDF","point","adjusted","guarded","oracle"})
            self.assertIn(plans["guarded"],[plans["EDF"],plans["adjusted"]])
        with (OUTPUT / "summary.csv").open(encoding="utf8") as stream:
            for stored,computed in zip(csv.DictReader(stream), summarize(rows), strict=True):
                for key,value in computed.items():
                    if isinstance(value, str):
                        self.assertEqual(stored[key], value)
                    else:
                        self.assertAlmostEqual(float(stored[key]), value)
        ET.parse(OUTPUT / "comparison.svg")
