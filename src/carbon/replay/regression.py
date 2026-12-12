"""Re-run the full frozen production benchmark; compare all non-timing results."""
import csv
from pathlib import Path
import tempfile
from carbon.replay import benchmark

def compare_csv(reference, regenerated):
    with reference.open(newline='',encoding='utf8') as f:
        expected=list(csv.DictReader(f))
    with regenerated.open(newline='',encoding='utf8') as f:
        actual=list(csv.DictReader(f))
    if len(expected)!=len(actual):
        raise AssertionError(f'{reference.name}: row count {len(expected)} != {len(actual)}')
    ignored={'solver_ms','planner_ms','solver_p95_ms','planner_p95_ms'}
    for i,(a,b) in enumerate(zip(expected,actual,strict=True)):
        for key in a.keys()-ignored:
            if a[key]!=b.get(key):
                raise AssertionError(f'{reference.name} row {i+2} {key}: {a[key]} != {b.get(key)}')
    return len(actual)

def main():
    original=benchmark.OUTPUT
    with tempfile.TemporaryDirectory() as folder:
        benchmark.OUTPUT=Path(folder)
        try:
            benchmark.run()
            decisions=compare_csv(original/'decisions.csv',benchmark.OUTPUT/'decisions.csv')
            summaries=compare_csv(original/'summary.csv',benchmark.OUTPUT/'summary.csv')
            print(f'REGRESSION PASS: {decisions} decisions, {summaries} summaries match non-timing fields')
        finally:
            benchmark.OUTPUT=original

if __name__=='__main__': main()
