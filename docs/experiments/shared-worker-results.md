# Two jobs competing for one worker
**Exploratory result.** Across 127 November decisions a guarded queue policy changed 19 plans. One change increased attributed emissions. Its total modeled savings were 1,124 g against the same 53,726.5 g baseline. The point forecast with the same modeled change cost changed 67 plans and saved 576 g. This experiment answers a narrower question than live deployment: whether a shared-worker comparison is worth testing beyond isolated single-job choices.

Run `python -B paired_queue_study.py <archive-folder>` alongside the archive audit module. The script checks all three Git blobs. For each forward capture create an independent two-job batch on one exclusive worker. A consumes 1 kWh in one hour with a four-hour deadline; B consumes 1.5 kWh in 90 minutes with a six-hour deadline. Both are released at the first aligned half-hour after observation (including an exact boundary), run at 1 kW, and have no dependencies. Earliest-deadline immediate execution starts A in slot 0 and B in slot 2. Enumerate every pair of nonoverlapping, half-hour-aligned starts meeting both deadlines. Every policy completes both jobs. Charge a **hypothetical** 10 g per job whose start changes from the reference, including an earlier start. This sensitivity model differs from charging only deferred jobs. [Study program](paired_queue_study.py)

| Policy | Changed plans | Harmful plans | Total attributed gCO₂ | Net savings, g |
|---|---:|---:|---:|---:|
| Immediate EDF | 0 | 0 | 53,726.5 | 0 |
| Minimum point-forecast net grams | 67 | 34 | 53,150.5 | 576 |
| September residual mean adjustment | 51 | 20 | 52,764.5 | 962 |
| Same proposal, October empirical guard | 19 | 1 | 52,602.5 | 1,124 |
| Perfect-information oracle | 50 | 0 | 52,136 | 1,590.5 |

Fit uses one nearest-time residual trajectory per available September UTC day. Adjust each forecast by its lead-specific mean error and floor the resulting estimate at zero. Select one plan by minimum adjusted grams. For authorization, apply October trajectories independently, one per available day, paired across both plans. Admit the change only when there are at least 20 such days, mean gain is positive and the nearest-rank empirical 10th percentile is positive. All residual vectors must have their final labels available before the November decision. Scores use subsequent national retrospective values. Ties break by start-index pair. No threshold sweep was conducted in this study.

The simulation models deterministic durations and an invented change cost. It excludes runtime overhead measurements, correlated urgent arrivals, temperature, variable throughput, rescheduling within each batch and marginal emissions. Some evaluation windows overlap. November was already inspected by the team and the architecture was informed by that evidence. This outcome supports implementing the guard for comparison. It cannot substantiate prospective superiority, calibrated 90% reliability or physical emissions avoided. The one harmful change is an essential regression fixture.
