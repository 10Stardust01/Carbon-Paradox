# How much carbon is worth the wait?

In 127 historical GB queue decisions, the guarded scheduler retained **981 g** of modeled savings while changing 16 plans. One change increased emissions by 6 g. Adjusted optimization alone saved 975.5 g but made 20 harmful changes. The strongest observed advantage was fewer harmful decisions and shorter waits. The difference in total savings was only 5.5 g. These are exploratory simulations of equivalent work on synthetic hardware with real archived grid vintages.

![Five policy comparisons and parameter sensitivity](comparison.svg)

## Evidence for the base case

| Policy | Saved gCO₂ | Savings | Harmful / changed | Mean wait min | Jobs/h | CPU use | Solver p95 ms | Planner p95 ms | Oracle gain captured |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Immediate EDF | 0 | 0% | 0 / 0 | 30.0 | 0.800 | 100% | — | 0.14 | 0% |
| Point forecast | 623.5 | 1.16% | 34 / 67 | 108.0 | 0.579 | 72.4% | 2.47 | 4.86 | 39.2% |
| Residual adjusted | 975.5 | 1.82% | 20 / 52 | 87.8 | 0.637 | 79.7% | 2.63 | 5.34 | 61.3% |
| Guarded | 981 | 1.83% | 1 / 16 | 52.1 | 0.744 | 93.0% | 5.08 | 11.65 | 61.7% |
| Perfect information | 1,590.5 | 2.96% | 0 / 50 | 82.6 | 0.649 | 81.1% | 2.62 | 5.21 | 100% |

The baseline totals 53,726.5 g. Harm among **all** 127 cases was 26.77% point, 15.75% adjusted and 0.79% guarded. Conditional harm for guarded changes was 1/16 or 6.25%. The failed decision at observed epoch 1795472088 moved jobs to slots 6 and 8. Waiting includes queueing behind earlier work. EDF waits 30 minutes on average because the second job starts after one hour. Guarded execution costs roughly 22 additional minutes on average versus EDF.

All 8,255 schedules across 13 configurations had zero modeled deadline misses and zero independently checked violations. Each case starts from an EDF-feasible batch with deterministic runtimes. These figures test constraint enforcement under those inputs. They cannot establish behavior under live overruns, overload, outage or unseen arrivals.

## Model the judges can inspect

For each admitted job j enumerate legal placements k comprising a worker, mode and half-open interval [sₖ,eₖ). Enforce release, decision time, original deadline, profile compatibility, locality, worker availability and mode limits while constructing candidates. Include the reference placement and restrict fixed jobs to their existing assignment. EDF provides the same admitted set and baseline B to every arm. An unresolved admission remains visible to the caller.

Let xₖ be binary. Let Eₖ be the profile's kWh, Iₜ the grid intensity in gCO₂/kWh, and wₖₜ the fraction of the job duration overlapping grid interval t. Let h be the assumed grams per changed reservation. The modeled net cost and savings are

```text
C(X,I) = Σₖ xₖ [ Eₖ Σₜ wₖₜ Iₜ + h · 1(k differs from Bⱼ) ]
G(X,I) = C(B,I) − C(X,I)
minimize C(X,I)
Σₖ∈Kⱼ xₖ = 1                                            every admitted job
Σₖ active on (worker,t) resourceₖ xₖ ≤ capacity(worker)   CPU and memory separately
Σₖ∈Kparent eₖ xₖ ≤ Σₖ∈Kchild sₖ xₖ                        every DAG edge
```

The controller's zero-overhead forecast policy remains available. The comparative point arm includes the identical overhead assumption as all other arms. CP-SAT rounds candidate grams to milligrams and minimizes (job count + 1) × total milligrams + changed count. A one-milligram advantage dominates every secondary tie. A single solver thread and seed 17 make remaining equal optima repeatable on the pinned runtime. Optimality is relative to the generated candidate set and integer objective. The exact decimal ledger and independent feasibility sweep must agree before returning the candidate. On missing data, invalid objectives or an unsolved model the engine retains its verified reference. The benchmark requires OPTIMAL for every CP solve, including the oracle, and aborts on weaker status.

## Uncertainty and independent authorization

For each historical day choose the available capture nearest the current UTC time of day using circular distance. Align the twelve successive half-hour slots from the first complete boundary. Store the whole residual vector e = mature intensity − captured forecast. The adjusted signal is max(0, forecast + September mean residual by slot). This corrects historical bias. The independent October gate adds downside protection across coherent error trajectories.

```text
B ← production earliest feasible EDF
P ← CP-SAT on forecast with change cost
X ← CP-SAT on adjusted forecast with identical change cost
freeze X and verify exact resources, fixed assignments, deadlines and dependencies
for each distinct October authorization day:
    S ← max(0, forecast + that day's residual vector)
    gain ← independently integrate B and X on S and subtract change cost once
accept X only with ≥20 days, positive mean and lower decile above the margin
otherwise keep B
reveal mature November labels to the scorer and perfect-information arm
evaluate each selected plan on identical work, costs and retrospective labels
```

The empirical decile uses sorted rank ceil(0.1 × days). The guard recomputes the literal and adjusted proposals for its own call. Its solver latency includes both. Its independent accounting path walks interval overlaps directly and ignores optimizer coefficients. The verifier checks a plan's internal validity, while future carbon remains uncertain. The selected adverse example shows why the gate cannot guarantee savings.

## Data isolation and reproducibility

The reader verifies three archived Git blobs before opening SQLite read-only. It uses live forward captures at recorded observation time, requires twelve covered targets and uses latest mature past-endpoint labels per target. September, October and November contain 212, 185 and 127 eligible cases. Purging any calibration label whose observation reaches the next split's first decision leaves 207 September proposal cases and 179 October authorization cases. The guard also rejects shared days, overlap of proposal label maturity with authorization observations, and future labels. No November observations train either stage. November was previously explored, so repeat use cannot support a fresh holdout claim. Missing-label eligibility can introduce selection bias. Captures overlap and are temporally correlated.

The earlier standalone two-job study reported 1,124 g guarded savings. That script used lexicographic start ties and its own maturity filter. This run uses the production solver's minimum-change secondary objective, integer scaling and stricter split purging. The two outputs belong to different protocols. Keep both for provenance. [Original study](../shared-worker-results.md) · [Archive attribution](../data/ATTRIBUTION.md)

Use Python 3.12 from the repository root in PowerShell. The dependency file belongs to the engine workstream.

```powershell
python -m pip install -r src/carbon/engine/requirements.txt
$env:PYTHONPATH = "src"
python -B -m carbon.replay.benchmark
python -B -m carbon.replay.charts
python -B -m unittest discover -s tests/unit
```

[Decision records](decisions.csv) contain UTC observation seconds and zero-based start slots per job. [Summary](summary.csv) contains all five policies for every setting. The result test independently reconstructs workload occupancy, energy, changes and deadlines for every record and enumerates the full two-job oracle for every base-case vintage. Unit tests also compare 54 tiny CP objectives to exhaustive assignments and change future labels to test decision invariance.

## Sensitivity, computational cost and limits

The base case uses one core, 128 MiB, two simultaneous jobs lasting 2 and 3 half-hours at 1 kW each, deadlines of 4 and 6 hours, 10 g per changed job and zero minimum tail gain. Additional tasks repeat these two profiles. Reference execution, overhead, original deadlines and retrospective data are identical within each comparison. Each scenario uses all 127 vintages.

* **Contention.** Four jobs on one core yield 249 g guarded savings. Two jobs on two cores yield 1,327 g. Eight jobs on two cores and sixteen on four are proportional-load tests with repeated profiles. Guarded solver p95 grows from 8.25 ms for four jobs to 18.88 and 35.02 ms. This small homogeneous scaling test leaves larger heterogeneous queues unverified.
* **Flexibility.** Deadlines at 1.5 and 3.5 hours yield 78 g. Extending both to 6 hours yields 1,008.5 g. The solver respects the input deadlines in every case.
* **Error sensitivity.** Halving historical residuals in both proposal and guard leads to 29 changes and six harms. Doubling them leads to two changes and zero harms, saving only 250.5 g. This perturbs assumed bias and spread together. November outcomes stay fixed.
* **Overhead.** Charging 0 or 40 g per changed job yields 1,523.5 or 221.5 g saved. These charges are sensitivity assumptions, including earlier moves. Actual energy overhead requires profiling.
* **Risk.** Raising the minimum lower-decile gain to 5 or 20 g yields 928 or 545.5 g saved with 12 or six changes. Neither setting had observed harm here. Selecting one based on these results requires a fresh validation period.

Throughput is jobs divided by hours from release to last completion, averaged per cohort. Utilization is busy core-time divided by available core-time over that same span. These are modeled batch metrics. Solver p95 is the nearest-rank 95th percentile of native solve wall time. Planner time additionally includes admission, candidate generation and in-call checks. Archive ingestion, history matching and retrospective scoring are outside the measured call. Latencies vary by machine.

For K candidates, T grid slots, P profiles and H distinct endpoints, candidate pricing costs O(K(T+P)) for the current linear scans. The capacity sweep costs O(K log K + A) with A active candidate incidences, at worst O(KH). The Boolean assignment problem has exponential worst-case search, bounded operationally by the candidate cap and a one-second solve limit per call. Separate authorization with D days and J jobs costs O(DJ(T+P)) plus exact feasibility checks. More workers, finer time resolution, heterogeneous modes and deeper DAGs increase search work. Oracle efficiency is total realized savings divided by total oracle savings with an undefined ratio when the denominator vanishes.
