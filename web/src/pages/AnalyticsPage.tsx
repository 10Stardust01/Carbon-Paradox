import { useMemo } from "react";
import { Link } from "react-router-dom";
import type { JobState, Policy } from "../api/types";
import { useOperations } from "../context/OperationsContext";

const ALL_STATES: { state: JobState; category: string }[] = [
  { state: "submitted", category: "Queued" },
  { state: "admitted", category: "Queued" },
  { state: "unresolved", category: "Queued" },
  { state: "reserved", category: "Scheduled" },
  { state: "leased", category: "Scheduled" },
  { state: "running", category: "Executing" },
  { state: "validating", category: "Executing" },
  { state: "succeeded", category: "Completed" },
  { state: "declined", category: "Non-success" },
  { state: "failed", category: "Non-success" },
  { state: "cancelled", category: "Cancelled" },
];

const POLICY_GUIDE: { id: Policy; title: string; summary: string; formulaNote: string }[] = [
  {
    id: "earliest",
    title: "Earliest Feasible",
    summary: "Baseline carbon-blind policy placing workloads on the earliest available feasible slots.",
    formulaNote: "Defines reference_plan and reference_grams used for all downstream carbon comparisons.",
  },
  {
    id: "forecast_minimum",
    title: "Forecast Minimum",
    summary: "Greedy lowest-carbon window placement across forecasted slots within each task's deadline.",
    formulaNote: "Produces literal_plan; does not enforce out-of-sample tail guard authorization.",
  },
  {
    id: "guarded",
    title: "Guarded (Empirical Gate)",
    summary: "Permits carbon deferral only when empirical validation shows positive mean and lower-decile gains.",
    formulaNote: "Evaluates gains_g, mean_g, lower_decile_g, and modeled_change_cost_g before committing selected_plan.",
  },
];

const fmtGrams = (v: number | null | undefined) =>
  typeof v === "number" && Number.isFinite(v)
    ? `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })} gCO₂`
    : "—";

export default function AnalyticsPage() {
  const { snapshot, jobs, decision, jobCounts, loading, error } = useOperations();

  const distinctWorkflows = useMemo(() => new Set(jobs.map((j) => j.workflow_id)).size, [jobs]);

  const lifecycleDistribution = useMemo(() => {
    const counts = new Map<JobState, number>();
    for (const { state } of ALL_STATES) counts.set(state, 0);
    for (const j of jobs) {
      counts.set(j.state, (counts.get(j.state) ?? 0) + 1);
    }
    const total = jobs.length;
    return ALL_STATES.map(({ state, category }) => {
      const count = counts.get(state) ?? 0;
      const pct = total > 0 ? Math.round((count / total) * 1000) / 10 : 0;
      return { state, category, count, pct };
    });
  }, [jobs]);

  const emissionsBars = useMemo(() => {
    if (!decision) return null;
    const refG = decision.reference_grams;
    const selG = decision.selected_grams;
    const savedG = decision.saved_grams;
    if (refG == null && selG == null && savedG == null) return null;

    const maxScale = Math.max(
      1,
      Math.abs(refG ?? 0),
      Math.abs(selG ?? 0),
      Math.abs(savedG ?? 0)
    );
    return {
      refG,
      selG,
      savedG,
      maxScale,
      items: [
        {
          id: "reference",
          label: "Reference Plan",
          sublabel: "Carbon-blind baseline",
          grams: refG,
          widthPct: refG != null ? Math.min(100, Math.max(0, (refG / maxScale) * 100)) : 0,
          tone: "ref",
        },
        {
          id: "selected",
          label: "Selected Plan",
          sublabel: `Committed (${decision.policy})`,
          grams: selG,
          widthPct: selG != null ? Math.min(100, Math.max(0, (selG / maxScale) * 100)) : 0,
          tone: "sel",
        },
        {
          id: "savings",
          label: "Carbon Savings",
          sublabel:
            decision.saved_pct != null ? `${decision.saved_pct.toFixed(1)}% vs reference` : "Net emissions delta",
          grams: savedG,
          widthPct: savedG != null ? Math.min(100, Math.max(0, (Math.abs(savedG) / maxScale) * 100)) : 0,
          tone: savedG != null && savedG > 0 ? "saved" : "neutral",
        },
      ],
    };
  }, [decision]);

  return (
    <div className="route-stack analytics-page">
      {/* 5. Replay Runner Unavailable Banner */}
      <section className="panel replay-unavailable-panel" aria-label="Historical replay status">
        <div className="replay-banner-head">
          <div className="replay-title-group">
            <span className="pill warn">HISTORICAL REPLAY UNAVAILABLE</span>
            <h2>Historical Policy Replay Runner</h2>
          </div>
          <Link to="/decisions" className="btn-outline-link">
            Inspect Active Decision →
          </Link>
        </div>
        <p className="replay-desc">
          Historical replay execution (<span className="mono">POST /v1/replays</span> and{" "}
          <span className="mono">GET /v1/replays/&#123;id&#125;</span>) is not yet implemented in the current backend API
          client. No historical replay jobs, synthetic time-series runs, or fabricated benchmark traces are generated in
          this view. All charts and counts below reflect strictly the active live/mock cohort snapshot.
        </p>
        <div className="replay-controls-disabled" aria-disabled="true">
          <button type="button" disabled title="POST /v1/replays is not implemented">
            Run Historical Replay (Unavailable)
          </button>
          <span className="muted-sm mono">Pending backend endpoints: POST /v1/replays, GET /v1/replays/&#123;id&#125;</span>
        </div>
      </section>

      {/* 1. Current Cohort Metrics */}
      <section className="panel" aria-label="Current cohort metrics">
        <div className="panel-head">
          <div>
            <h2>Current Cohort Metrics</h2>
            <p className="panel-sub">Active snapshot task totals, emissions savings, and empirical guard telemetry</p>
          </div>
          <span className="meta-pill">
            {snapshot ? `${distinctWorkflows} workflow${distinctWorkflows === 1 ? "" : "s"}` : "No snapshot"}
          </span>
        </div>

        {loading && !snapshot ? (
          <div className="empty-state">
            <p>Loading active cohort analytics…</p>
          </div>
        ) : error && !snapshot ? (
          <div className="error" role="alert">
            Analytics unavailable: {error}
          </div>
        ) : (
          <div className="cohort-metrics-grid">
            <div className="cluster-stat">
              <small>Total Workflows / Tasks</small>
              <strong>{jobCounts.total}</strong>
              <span className="muted-sm">{distinctWorkflows} distinct workflow IDs</span>
            </div>
            <div className="cluster-stat good">
              <small>Completed Tasks</small>
              <strong>{jobCounts.succeeded}</strong>
              <span className="muted-sm">Lifecycle state: succeeded</span>
            </div>
            <div className="cluster-stat">
              <small>Running Tasks</small>
              <strong>{jobCounts.active}</strong>
              <span className="muted-sm">Running &amp; validating</span>
            </div>
            <div className={`cluster-stat ${jobCounts.failed > 0 ? "warn" : ""}`}>
              <small>Failed Tasks</small>
              <strong>{jobCounts.failed}</strong>
              <span className="muted-sm">Failed or declined</span>
            </div>
            <div className={`cluster-stat ${decision?.saved_grams != null && decision.saved_grams > 0 ? "good" : ""}`}>
              <small>Carbon Savings</small>
              <strong>{fmtGrams(decision?.saved_grams)}</strong>
              <span className="muted-sm">Net gCO₂ reduction vs reference</span>
            </div>
            <div className="cluster-stat">
              <small>Savings Percentage</small>
              <strong>{decision?.saved_pct != null ? `${decision.saved_pct.toFixed(1)}%` : "—"}</strong>
              <span className="muted-sm">Policy: {decision?.policy ?? "—"}</span>
            </div>
            <div className="cluster-stat">
              <small>Guard Mean / P10</small>
              <strong>
                {decision?.mean_g != null ? `${decision.mean_g.toFixed(1)} g` : "—"} /{" "}
                {decision?.lower_decile_g != null ? `${decision.lower_decile_g.toFixed(1)} g` : "—"}
              </strong>
              <span className="muted-sm">
                {decision?.authorized === true
                  ? "Guard authorized"
                  : decision?.authorized === false
                  ? "Guard rejected"
                  : "Guard not evaluated"}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* 2. Emissions Comparison Chart & 3. Lifecycle Analytics */}
      <div className="analytics-two">
        <section className="panel" aria-label="Emissions comparison chart">
          <div className="panel-head">
            <div>
              <h2>Emissions Comparison</h2>
              <p className="panel-sub">Reference plan vs selected plan footprint and net carbon savings</p>
            </div>
            {decision && <span className="pill subtle">{decision.policy}</span>}
          </div>

          {!emissionsBars ? (
            <div className="empty-state">
              <p>No active decision emissions metrics available.</p>
              <small className="muted-sm">
                Submit a workflow or load demo workflows on <Link to="/workloads">Workloads</Link> to compare reference vs selected emissions.
              </small>
            </div>
          ) : (
            <div className="emissions-chart-stack">
              <svg
                className="emissions-svg"
                viewBox="0 0 540 164"
                role="img"
                aria-label="Reference plan, selected plan, and carbon savings emissions comparison chart"
              >
                {emissionsBars.items.map((item, idx) => {
                  const yBase = 16 + idx * 50;
                  const barMaxW = 330;
                  const barW = Math.max(item.grams != null && item.grams > 0 ? 4 : 0, (item.widthPct / 100) * barMaxW);
                  const fill =
                    item.tone === "ref"
                      ? "#f59e0b"
                      : item.tone === "sel"
                      ? "#2dd4bf"
                      : item.tone === "saved"
                      ? "#10b981"
                      : "#64748b";
                  return (
                    <g key={item.id}>
                      <text x="0" y={yBase + 13} fill="#e6edf3" fontSize="12" fontWeight="600">
                        {item.label}
                      </text>
                      <text x="0" y={yBase + 29} fill="#8b98a7" fontSize="10.5">
                        {item.sublabel}
                      </text>
                      <rect x="148" y={yBase + 4} width={barMaxW} height="22" rx="6" fill="#080d14" stroke="#1f2b3a" />
                      {barW > 0 && (
                        <rect x="148" y={yBase + 4} width={barW} height="22" rx="6" fill={fill} fillOpacity="0.85" />
                      )}
                      <text
                        x="486"
                        y={yBase + 19}
                        fill={item.tone === "saved" ? "#10b981" : "#e6edf3"}
                        fontSize="12"
                        fontWeight="600"
                        fontFamily="ui-monospace, monospace"
                      >
                        {item.grams != null ? `${item.grams.toFixed(1)} g` : "—"}
                      </text>
                    </g>
                  );
                })}
              </svg>

              <div className="emissions-summary-row">
                <div className="intel-chip">
                  <small>Reference Plan Emissions</small>
                  <strong>{fmtGrams(emissionsBars.refG)}</strong>
                </div>
                <div className="intel-chip">
                  <small>Selected Plan Emissions</small>
                  <strong>{fmtGrams(emissionsBars.selG)}</strong>
                </div>
                <div className="intel-chip">
                  <small>Net Carbon Savings</small>
                  <strong className={emissionsBars.savedG != null && emissionsBars.savedG > 0 ? "good-text" : ""}>
                    {fmtGrams(emissionsBars.savedG)}
                  </strong>
                </div>
              </div>
            </div>
          )}
        </section>

        <section className="panel" aria-label="11-state lifecycle analytics">
          <div className="panel-head">
            <div>
              <h2>Lifecycle Distribution (11 States)</h2>
              <p className="panel-sub">Task distribution across all v1 workflow lifecycle stages</p>
            </div>
            <Link to="/workloads" className="panel-link">
              Directory →
            </Link>
          </div>

          <div className="lifecycle-dist-list">
            {lifecycleDistribution.map((row) => (
              <div key={row.state} className="lifecycle-dist-row">
                <div className="lifecycle-dist-label">
                  <span className={`pill state-${row.state}`}>{row.state}</span>
                  <span className="muted-sm">{row.category}</span>
                </div>
                <div className="meter" aria-label={`${row.state}: ${row.count} tasks (${row.pct}%)`}>
                  <div
                    className={`meter-fill ${
                      row.state === "succeeded"
                        ? "idle"
                        : row.state === "failed" || row.state === "declined"
                        ? "down"
                        : "busy"
                    }`}
                    style={{ width: `${row.pct}%` }}
                  />
                </div>
                <div className="lifecycle-dist-num mono">
                  {row.count} <span className="muted-sm">({row.pct}%)</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* 4. Scheduling Policy Information */}
      <section className="panel" aria-label="Scheduling policy reference">
        <div className="panel-head">
          <div>
            <h2>Scheduling Policy Information</h2>
            <p className="panel-sub">Reference behavior of all three Carbon Paradox scheduling policies</p>
          </div>
          {decision && <span className="pill good">Current cohort: {decision.policy}</span>}
        </div>

        <div className="policy-compare-grid">
          {POLICY_GUIDE.map((p) => {
            const isActive = decision?.policy === p.id;
            return (
              <article key={p.id} className={`policy-card ${isActive ? "active" : ""}`}>
                <div className="policy-card-head">
                  <div>
                    <span className="mono">{p.id}</span>
                    <h3>{p.title}</h3>
                  </div>
                  {isActive && <span className="pill good">active</span>}
                </div>
                <p>{p.summary}</p>
                <div className="policy-dl">
                  <dt>Analytical output</dt>
                  <dd>{p.formulaNote}</dd>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
