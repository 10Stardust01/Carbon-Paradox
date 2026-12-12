import { useMemo } from "react";
import { Link } from "react-router-dom";
import type { DecisionDetail, Placement, Policy } from "../api/types";
import Timeline from "../components/Timeline";
import { useOperations } from "../context/OperationsContext";

const fmtGrams = (v: number) => `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })} g`;

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

interface PolicySpec {
  id: Policy;
  title: string;
  summary: string;
  carbonBehavior: string;
  safeguard: string;
}

const POLICY_SPECS: PolicySpec[] = [
  {
    id: "earliest",
    title: "Earliest Feasible",
    summary: "Schedules workloads as soon as worker capacity and parent dependencies allow.",
    carbonBehavior: "Carbon-blind baseline (serves as the reference plan for emissions comparison).",
    safeguard: "No empirical guard gate; deterministic baseline placement.",
  },
  {
    id: "forecast_minimum",
    title: "Forecast Minimum",
    summary: "Places tasks directly into the lowest forecasted carbon intensity windows before their deadline.",
    carbonBehavior: "Minimizes literal point-forecast emissions without accounting for forecast error.",
    safeguard: "Unprotected against forecast uncertainty or tail degradation.",
  },
  {
    id: "guarded",
    title: "Guarded (Carbon Paradox)",
    summary: "Optimizes against grid forecasts and requires empirical error-distribution verification before committing.",
    carbonBehavior: "Pursues low-carbon windows only when backtested tail and mean savings stay positive.",
    safeguard: "Authorizes only if lower decile / mean gains pass empirical gate; otherwise falls back safely.",
  },
];

function computePlanGrams(plan: Placement[] | null | undefined, explicitGrams?: number | null): number | null {
  if (explicitGrams != null && Number.isFinite(explicitGrams)) return explicitGrams;
  if (!plan || !plan.length) return null;
  const allFinite = plan.every(
    (p) => typeof p.expected_emissions_g === "number" && Number.isFinite(p.expected_emissions_g)
  );
  if (!allFinite) return null;
  return plan.reduce((sum, p) => sum + (p.expected_emissions_g ?? 0), 0);
}

function isFallbackReason(decision: DecisionDetail): boolean {
  const r = decision.reason.toUpperCase();
  return (
    decision.authorized === false ||
    r.includes("FALLBACK") ||
    r.includes("NONPOSITIVE") ||
    r.includes("UNAVAILABLE") ||
    r.includes("REJECT")
  );
}

export default function SchedulingStudioPage() {
  const {
    snapshot,
    jobs,
    workers,
    grid,
    decision,
    selected,
    selectedSlotMs,
    loading,
    error,
    schedulerStatus,
    handleSelectJob,
    setSelectedSlotMs,
    setSelected,
  } = useOperations();

  const jobById = useMemo(() => new Map(jobs.map((j) => [j.job_id, j])), [jobs]);
  const workerById = useMemo(() => new Map(workers.map((w) => [w.worker_id, w])), [workers]);

  const placedCount = decision?.selected_plan?.length ?? 0;
  const activeJobCount = jobs.filter(
    (j) => !["succeeded", "failed", "cancelled", "declined"].includes(j.state)
  ).length;
  const unplacedActiveCount = Math.max(0, activeJobCount - placedCount);
  const threatenedCount = jobs.filter((j) => Boolean(j.threatened_deadline)).length;
  const offlineWorkerCount = workers.filter((w) => !w.online || w.state === "offline" || w.state === "quarantined").length;

  const gridRange = useMemo(() => {
    const valid = (grid?.slots ?? [])
      .map((s) => s.intensity)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    if (!valid.length) return null;
    return {
      min: Math.round(Math.min(...valid)),
      max: Math.round(Math.max(...valid)),
    };
  }, [grid]);

  const plans = useMemo(() => {
    const proposedGrams = computePlanGrams(decision?.proposed_plan, null);
    return [
      {
        key: "reference_plan",
        label: "Reference Plan",
        role: "Earliest-feasible baseline",
        items: decision?.reference_plan ?? null,
        grams: decision?.reference_grams ?? null,
        active: false,
      },
      {
        key: "literal_plan",
        label: "Literal Forecast-Min Plan",
        role: "Unchecked forecast minimum",
        items: decision?.literal_plan ?? null,
        grams: decision?.literal_grams ?? null,
        active: false,
      },
      {
        key: "proposed_plan",
        label: "Proposed Plan",
        role: "Guard candidate schedule",
        items: decision?.proposed_plan ?? null,
        grams: proposedGrams,
        active: false,
      },
      {
        key: "selected_plan",
        label: "Selected Plan",
        role: decision ? `Committed (${decision.policy})` : "Committed output",
        items: decision?.selected_plan ?? null,
        grams: decision?.selected_grams ?? null,
        active: true,
      },
    ];
  }, [decision]);

  const comparisonJobIds = useMemo(() => {
    const ids = new Set<string>();
    for (const plan of [
      decision?.reference_plan,
      decision?.literal_plan,
      decision?.proposed_plan,
      decision?.selected_plan,
    ]) {
      for (const p of plan ?? []) ids.add(p.job_id);
    }
    return Array.from(ids);
  }, [decision]);

  const findPlacement = (list: Placement[] | null | undefined, jobId: string) =>
    list?.find((p) => p.job_id === jobId) ?? null;

  const renderSlotCell = (p: Placement | null) => {
    if (!p) return <span className="muted-dash">—</span>;
    const worker = workerById.get(p.worker_id);
    return (
      <div className="studio-slot-cell">
        <strong>{worker?.name ?? p.worker_id}</strong>
        <span className="mono muted-sm">
          {fmtTime(p.start_ms)}–{fmtTime(p.end_ms)}
        </span>
      </div>
    );
  };

  return (
    <div className="route-stack scheduling-studio-page">
      {/* 1. Scheduling Overview */}
      <section className="panel" aria-label="Scheduling overview metrics">
        <div className="panel-head">
          <div>
            <h2>Scheduling Overview</h2>
            <p className="panel-sub">Active scheduling policy, grid zone context, and reference vs selected footprint</p>
          </div>
          <div className="actions">
            <Link to="/grid" className="btn-outline-link">
              Grid Intelligence →
            </Link>
            <Link to="/decisions" className="btn-outline-link">
              Decision Inspector →
            </Link>
          </div>
        </div>

        <div className="studio-kpi-grid">
          <div className="intel-chip">
            <small>Current Policy</small>
            <div className="studio-chip-row">
              <strong>{decision?.policy ?? "—"}</strong>
              <span className={`pill ${schedulerStatus.tone}`}>{schedulerStatus.label}</span>
            </div>
          </div>
          <div className="intel-chip">
            <small>Grid Zone</small>
            <strong>{decision?.zone ?? grid?.zone ?? "—"}</strong>
          </div>
          <div className="intel-chip">
            <small>Planned Placements</small>
            <strong>{decision ? placedCount : "—"}</strong>
          </div>
          <div className="intel-chip">
            <small>Reference vs Selected</small>
            <strong>
              {decision?.reference_grams != null ? fmtGrams(decision.reference_grams) : "—"} →{" "}
              {decision?.selected_grams != null ? fmtGrams(decision.selected_grams) : "—"}
            </strong>
          </div>
          <div className="intel-chip">
            <small>Carbon Savings Delta</small>
            <strong className={decision?.saved_grams != null && decision.saved_grams > 0 ? "good-text" : ""}>
              {decision?.saved_grams != null ? fmtGrams(decision.saved_grams) : "—"}
              {decision?.saved_pct != null ? ` (${decision.saved_pct.toFixed(1)}%)` : ""}
            </strong>
          </div>
          <div className="intel-chip">
            <small>Guard Metrics (Mean / P10)</small>
            <strong>
              {decision?.mean_g != null ? fmtGrams(decision.mean_g) : "—"} /{" "}
              {decision?.lower_decile_g != null ? fmtGrams(decision.lower_decile_g) : "—"}
            </strong>
          </div>
        </div>
      </section>

      {/* 2. Scheduling Timeline */}
      <section className="panel" aria-label="Worker execution timeline">
        <div className="panel-head">
          <div>
            <h2>Scheduling Timeline</h2>
            <p className="panel-sub">
              Worker lanes displaying reference plan vs selected plan placements with start/end windows
            </p>
          </div>
          <div className="panel-head-actions">
            {selected && (
              <button type="button" className="btn-ghost-xs" onClick={() => setSelected(null)}>
                Clear job selection
              </button>
            )}
            {selectedSlotMs !== null && (
              <button type="button" className="btn-ghost-xs" onClick={() => setSelectedSlotMs(null)}>
                Clear slot marker
              </button>
            )}
          </div>
        </div>

        <Timeline
          grid={grid}
          decision={decision}
          jobs={jobs}
          workers={workers}
          selected={selected}
          onSelect={handleSelectJob}
          selectedSlotMs={selectedSlotMs}
          onSelectSlot={setSelectedSlotMs}
          loading={loading}
          error={error}
        />
      </section>

      {/* 3. Policy Comparison */}
      <section className="panel" aria-label="Scheduling policy comparison">
        <div className="panel-head">
          <div>
            <h2>Policy Comparison</h2>
            <p className="panel-sub">How carbon-paradox scheduling policies balance footprint reduction against forecast risk</p>
          </div>
          {decision && <span className="pill good">Active: {decision.policy}</span>}
        </div>

        <div className="policy-compare-grid">
          {POLICY_SPECS.map((spec) => {
            const isActive = decision?.policy === spec.id;
            return (
              <article key={spec.id} className={`policy-card ${isActive ? "active" : ""}`}>
                <div className="policy-card-head">
                  <div>
                    <span className="mono">{spec.id}</span>
                    <h3>{spec.title}</h3>
                  </div>
                  {isActive && <span className="pill good">active</span>}
                </div>
                <p>{spec.summary}</p>
                <dl className="policy-dl">
                  <div>
                    <dt>Carbon behavior</dt>
                    <dd>{spec.carbonBehavior}</dd>
                  </div>
                  <div>
                    <dt>Safeguard</dt>
                    <dd>{spec.safeguard}</dd>
                  </div>
                </dl>
              </article>
            );
          })}
        </div>
      </section>

      {/* 4. Four-Plan Comparison */}
      <section className="panel" aria-label="Four-plan comparison">
        <div className="panel-head">
          <div>
            <h2>Four-Plan Comparison</h2>
            <p className="panel-sub">
              Side-by-side placements across reference, literal forecast-minimum, proposed candidate, and selected output
            </p>
          </div>
          <Link to="/decisions" className="panel-link">
            Open Full Decision Inspector →
          </Link>
        </div>

        {loading && !snapshot ? (
          <div className="empty-state">
            <p>Loading decision plan comparison…</p>
          </div>
        ) : !decision ? (
          <div className="empty-state">
            <p>No active scheduling decision available to compare plans.</p>
            <small className="muted-sm">
              Submit workflows or load demo workflows on <Link to="/workloads">Workloads</Link>.
            </small>
          </div>
        ) : (
          <div className="four-plan-stack">
            <div className="four-plan-cards">
              {plans.map((plan) => (
                <div
                  key={plan.key}
                  className={`di-plan-card ${plan.active ? "active" : ""} ${plan.items == null ? "missing" : ""}`}
                >
                  <div className="di-plan-top">
                    <strong>{plan.label}</strong>
                    <span className="pill subtle">{plan.items ? `${plan.items.length} placed` : "Not reported"}</span>
                  </div>
                  <small className="muted-sm">{plan.role}</small>
                  <div className="di-plan-nums">
                    <span className="muted-sm">Expected emissions</span>
                    <strong>{plan.grams != null ? fmtGrams(plan.grams) : "—"}</strong>
                  </div>
                </div>
              ))}
            </div>

            {comparisonJobIds.length === 0 ? (
              <div className="empty-state">
                <p>None of the four plans contain task placements in this decision.</p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="di-compare-table">
                  <thead>
                    <tr>
                      <th>Task</th>
                      <th>Reference Plan</th>
                      <th>Literal Forecast-Min</th>
                      <th>Proposed Plan</th>
                      <th>Selected Plan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparisonJobIds.map((jobId) => {
                      const job = jobById.get(jobId);
                      const refP = findPlacement(decision.reference_plan, jobId);
                      const litP = findPlacement(decision.literal_plan, jobId);
                      const propP = findPlacement(decision.proposed_plan, jobId);
                      const selP = findPlacement(decision.selected_plan, jobId);
                      const shifted = Boolean(
                        refP && selP && (refP.start_ms !== selP.start_ms || refP.worker_id !== selP.worker_id)
                      );
                      return (
                        <tr
                          key={jobId}
                          className={selected === jobId ? "sel" : ""}
                          tabIndex={0}
                          onClick={() => handleSelectJob(jobId)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              handleSelectJob(jobId);
                            }
                          }}
                        >
                          <td>
                            <div className="cell-strong">{job?.key ?? jobId}</div>
                            <div className="sub-mono mono">
                              {job ? `${job.priority} · ${job.state}` : jobId}
                              {shifted && " · shifted"}
                            </div>
                          </td>
                          <td>{renderSlotCell(refP)}</td>
                          <td>{renderSlotCell(litP)}</td>
                          <td>{renderSlotCell(propP)}</td>
                          <td className={shifted ? "di-cell-shifted" : ""}>{renderSlotCell(selP)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 5. Scheduling Explanation */}
      <section className="panel" aria-label="Scheduling explanation">
        <div className="panel-head">
          <div>
            <h2>Scheduling Explanation</h2>
            <p className="panel-sub">Fact-based rationale derived strictly from decision, grid, task, and worker state</p>
          </div>
        </div>

        {loading && !snapshot ? (
          <div className="empty-state">
            <p>Loading scheduling explanation…</p>
          </div>
        ) : !decision ? (
          <div className="empty-state">
            <p>Scheduling explanation is unavailable because no active decision is present in the snapshot.</p>
          </div>
        ) : (
          <dl className="studio-explain-grid">
            <div className="explain-item">
              <dt>Why the selected plan was chosen</dt>
              <dd>
                Committed under policy <span className="mono">{decision.policy}</span> using solver method{" "}
                <span className="mono">{decision.method || "unavailable"}</span> (status:{" "}
                <span className="mono">{decision.status}</span>, optimal:{" "}
                <strong>{String(decision.optimal)}</strong>). Decision code:{" "}
                <span className="mono">{decision.reason || "unavailable"}</span>.
              </dd>
            </div>

            <div className="explain-item">
              <dt>How carbon intensity affected scheduling</dt>
              <dd>
                {grid ? (
                  <>
                    Evaluated <span className="mono">{grid.zone}</span> grid series (quality:{" "}
                    <span className="mono">{grid.quality}</span>
                    {gridRange ? `, range ${gridRange.min}–${gridRange.max} ${grid.unit}` : ", intensity range unavailable"}
                    ).{" "}
                  </>
                ) : (
                  "Grid telemetry is unavailable for this epoch. "
                )}
                {decision.saved_grams != null && decision.saved_grams !== 0
                  ? `Selected plan changed expected emissions by ${fmtGrams(decision.saved_grams)}${
                      decision.saved_pct != null ? ` (${decision.saved_pct.toFixed(1)}%)` : ""
                    } relative to reference_plan.`
                  : decision.saved_grams === 0
                  ? "Selected plan matches reference_plan emissions (0 g delta)."
                  : "Emissions delta (saved_grams) is not reported by the backend response."}
              </dd>
            </div>

            <div className="explain-item">
              <dt>How deadlines and resources constrained placement</dt>
              <dd>
                Placed <strong>{placedCount}</strong> tasks across{" "}
                <strong>{workers.length - offlineWorkerCount}</strong> online compute node(s) (
                <strong>{offlineWorkerCount}</strong> offline/quarantined).{" "}
                {unplacedActiveCount > 0
                  ? `${unplacedActiveCount} non-terminal task(s) remain unplaced under current deadlines, dependencies, or worker core/memory limits.`
                  : "All currently active non-terminal tasks fit within worker capacity and deadline bounds."}{" "}
                {threatenedCount > 0
                  ? `${threatenedCount} task(s) carry a threatened_deadline flag.`
                  : "No tasks currently report threatened_deadline."}
              </dd>
            </div>

            <div className="explain-item">
              <dt>Empirical guard decision (proposed plan)</dt>
              <dd>
                {decision.authorized === true ? (
                  <>
                    <span className="good-text">Accepted</span> (<span className="mono">authorized = true</span>).{" "}
                  </>
                ) : decision.authorized === false ? (
                  <>
                    <strong className="bad-inline">Rejected</strong> (<span className="mono">authorized = false</span>).{" "}
                  </>
                ) : (
                  <>
                    Not evaluated / field <span className="mono">authorized</span> omitted for this policy.{" "}
                  </>
                )}
                Guard metrics — Mean: <strong>{decision.mean_g != null ? fmtGrams(decision.mean_g) : "Unavailable"}</strong>,
                Lower decile (P10):{" "}
                <strong>{decision.lower_decile_g != null ? fmtGrams(decision.lower_decile_g) : "Unavailable"}</strong>,
                Modeled change cost:{" "}
                <strong>
                  {decision.modeled_change_cost_g != null ? fmtGrams(decision.modeled_change_cost_g) : "Unavailable"}
                </strong>
                . Verifier: <strong>{decision.verification.passed ? "passed" : "issues detected"}</strong> (
                {decision.verification.issues.length} issue(s)).
              </dd>
            </div>

            <div className="explain-item">
              <dt>Fallback status &amp; reason</dt>
              <dd>
                {isFallbackReason(decision) ? (
                  <>
                    Fallback active under reason code <span className="mono">{decision.reason}</span>. Selected schedule
                    reverted conservatively where empirical gate or forecast availability did not pass.
                  </>
                ) : (
                  <>
                    No fallback indicated (reason code: <span className="mono">{decision.reason || "unavailable"}</span>
                    ).
                  </>
                )}
              </dd>
            </div>
          </dl>
        )}
      </section>
    </div>
  );
}
