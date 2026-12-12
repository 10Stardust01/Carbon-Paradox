import { useMemo } from "react";
import { Link } from "react-router-dom";
import DecisionInspector, { analyzeDecision } from "../components/DecisionInspector";
import { useOperations } from "../context/OperationsContext";

const TERMINAL_STATES = new Set(["succeeded", "failed", "cancelled", "declined"]);

const fmtGrams = (v: number | null | undefined) =>
  typeof v === "number" && Number.isFinite(v)
    ? `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })} g`
    : "—";

export default function DecisionInspectorPage() {
  const {
    snapshot,
    decision,
    jobs,
    workers,
    grid,
    selected,
    selectedJob,
    loading,
    error,
    isMock,
    schedulerStatus,
    handleSelectJob,
    setSelected,
  } = useOperations();

  const analysis = useMemo(() => (decision ? analyzeDecision(decision) : null), [decision]);

  const placementStats = useMemo(() => {
    const selectedIds = new Set((decision?.selected_plan ?? []).map((p) => p.job_id));
    const activeJobs = jobs.filter((j) => !TERMINAL_STATES.has(j.state));
    const unplacedActive = activeJobs.filter((j) => !selectedIds.has(j.job_id));
    const deadlineChecks = (decision?.selected_plan ?? []).map((p) => {
      const job = jobs.find((j) => j.job_id === p.job_id);
      const deadlineMs = job ? Date.parse(job.deadline) : NaN;
      const onTime = Number.isFinite(deadlineMs) ? p.end_ms <= deadlineMs : null;
      return { placement: p, job, onTime };
    });
    const missedDeadlines = deadlineChecks.filter((d) => d.onTime === false).length;
    const threatened = jobs.filter((j) => Boolean(j.threatened_deadline)).length;
    const offlineWorkers = workers.filter((w) => !w.online || w.state === "offline" || w.state === "quarantined").length;
    return {
      placedCount: decision?.selected_plan?.length ?? 0,
      unplacedActive,
      missedDeadlines,
      threatened,
      offlineWorkers,
    };
  }, [decision, jobs, workers]);

  return (
    <div className="route-stack decisions-page">
      {/* 1. Decision Overview & Cross-Route Context */}
      <section className="panel" aria-label="Decision overview">
        <div className="panel-head">
          <div>
            <h2>Decision Overview &amp; Audit Summary</h2>
            <p className="panel-sub">
              Policy metadata, active epoch identity, selected execution plan, and shared task focus
            </p>
          </div>
          <div className="actions">
            {selectedJob && (
              <button type="button" className="btn-ghost-xs" onClick={() => setSelected(null)}>
                Clear selected task ({(selectedJob.display_name ?? selectedJob.key)})
              </button>
            )}
            <Link to="/scheduling" className="btn-outline-link">
              Scheduling Studio →
            </Link>
            <Link to="/workloads" className="btn-outline-link">
              Workloads →
            </Link>
          </div>
        </div>

        <div className="studio-kpi-grid">
          <div className="intel-chip">
            <small>Scheduling Policy</small>
            <div className="studio-chip-row">
              <strong>{decision?.policy ?? "—"}</strong>
              <span className={`pill ${schedulerStatus.tone}`}>{schedulerStatus.label}</span>
            </div>
          </div>
          <div className="intel-chip">
            <small>Decision ID / Version</small>
            <strong className="mono">
              {decision ? `${decision.decision_id} (v${decision.op_version})` : "—"}
            </strong>
          </div>
          <div className="intel-chip">
            <small>Grid Zone</small>
            <strong>{decision?.zone ?? grid?.zone ?? "—"}</strong>
          </div>
          <div className="intel-chip">
            <small>Decision Status</small>
            <strong>{decision?.status ?? "—"}</strong>
          </div>
          <div className="intel-chip">
            <small>Selected Plan</small>
            <strong>
              {decision
                ? `${analysis?.selectedPlanLabel ?? decision.policy} · ${placementStats.placedCount} placed`
                : "None"}
            </strong>
          </div>
        </div>

        {selectedJob && (
          <div className="selected-task-banner" role="status">
            <span>
              Focused Task: <strong>{(selectedJob.display_name ?? selectedJob.key)}</strong>{" "}
              <span className="mono muted-sm">({selectedJob.job_id})</span> ·{" "}
              <span className={`pill state-${selectedJob.state}`}>{selectedJob.state}</span> ·{" "}
              <span className={`prio-badge prio-${selectedJob.priority}`}>{selectedJob.priority}</span>
            </span>
            <Link to="/scheduling" className="panel-link">
              Locate on Timeline →
            </Link>
          </div>
        )}
      </section>

      {/* 2. Constraint, Carbon Influence & Fallback Audit Checklist */}
      <section className="panel" aria-label="Decision audit checks">
        <div className="panel-head">
          <div>
            <h2>Decision Audit &amp; Constraint Checks</h2>
            <p className="panel-sub">
              Verification answers grounded strictly in active decision, grid series, workload deadlines, and worker state
            </p>
          </div>
          {decision && (
            <span className={`pill ${analysis?.fallbackTriggered ? "warn" : "good"}`}>
              {analysis?.fallbackTriggered ? "Fallback Active" : "Nominal Policy Execution"}
            </span>
          )}
        </div>

        {loading && !snapshot ? (
          <div className="empty-state">
            <p>Loading decision audit checks…</p>
          </div>
        ) : !decision ? (
          <div className="empty-state">
            <p>No active scheduling decision in the current snapshot.</p>
            <small className="muted-sm">
              Submit a workflow on <Link to="/workloads">Workloads</Link> to inspect plan comparisons, empirical guard evidence, and fallback analysis.
            </small>
          </div>
        ) : (
          <div className="audit-grid">
            <div className="audit-card">
              <small>Grid Carbon Influence</small>
              <strong>
                {decision.saved_grams != null ? `${fmtGrams(decision.saved_grams)} saved` : "Delta unreported"}
              </strong>
              <span className="muted-sm">
                Zone {grid?.zone ?? decision.zone} · feed quality {grid?.quality ?? "unavailable"} · ref{" "}
                {fmtGrams(decision.reference_grams)} vs sel {fmtGrams(decision.selected_grams)}
              </span>
            </div>

            <div className="audit-card">
              <small>Deadlines &amp; Unplaced Workloads</small>
              <strong>
                {placementStats.missedDeadlines === 0
                  ? "Placed tasks within deadline"
                  : `${placementStats.missedDeadlines} placement(s) past deadline`}
              </strong>
              <span className="muted-sm">
                {placementStats.unplacedActive.length > 0
                  ? `${placementStats.unplacedActive.length} unplaced active task(s): ${placementStats.unplacedActive
                      .slice(0, 3)
                      .map((j) => j.display_name ?? j.key)
                      .join(", ")}${placementStats.unplacedActive.length > 3 ? "…" : ""}`
                  : "No active tasks unplaced"}
                {placementStats.threatened > 0 ? ` · ${placementStats.threatened} threatened` : ""}
              </span>
            </div>

            <div className="audit-card">
              <small>Worker Resources &amp; Verifier</small>
              <strong>
                {decision.verification.passed
                  ? "Verifier passed constraints"
                  : `${decision.verification.issues.length} verification issue(s)`}
              </strong>
              <span className="muted-sm">
                {workers.length - placementStats.offlineWorkers}/{workers.length} workers online · epoch{" "}
                <span className="mono">{decision.epoch_id}</span>
              </span>
            </div>

            <div className="audit-card">
              <small>Fallback Status</small>
              <strong>{analysis?.fallbackTriggered ? "Fallback triggered" : "No fallback triggered"}</strong>
              <span className="muted-sm">
                Code: <span className="mono">{decision.reason}</span> · Outcome: {analysis?.selectedPlanLabel}
              </span>
            </div>
          </div>
        )}
      </section>

      {/* 3. Full Explainable Decision Inspector Component */}
      <section className="panel" aria-label="Full decision inspector">
        <div className="panel-head">
          <div>
            <h2>Four-Plan, Guard &amp; Verification Analysis</h2>
            <p className="panel-sub">
              Full plan placement matrix, empirical guard gain scenarios, verifier issues, and fallback breakdown
            </p>
          </div>
        </div>
        <DecisionInspector
          decision={decision}
          jobs={jobs}
          workers={workers}
          jobId={selected}
          onSelect={handleSelectJob}
          loading={loading}
          error={error}
          isMock={isMock}
        />
      </section>
    </div>
  );
}
