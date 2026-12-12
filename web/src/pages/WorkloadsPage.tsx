import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { JobState } from "../api/types";
import JobDetails from "../components/JobDetails";
import JobForm from "../components/JobForm";
import JobTable from "../components/JobTable";
import { useOperations } from "../context/OperationsContext";

const ALL_LIFECYCLE_STATES: { state: JobState; label: string; group: string }[] = [
  { state: "submitted", label: "submitted", group: "Queue" },
  { state: "admitted", label: "admitted", group: "Queue" },
  { state: "unresolved", label: "unresolved", group: "Queue" },
  { state: "reserved", label: "reserved", group: "Scheduled" },
  { state: "leased", label: "leased", group: "Scheduled" },
  { state: "running", label: "running", group: "Executing" },
  { state: "validating", label: "validating", group: "Executing" },
  { state: "succeeded", label: "succeeded", group: "Terminal" },
  { state: "declined", label: "declined", group: "Terminal" },
  { state: "failed", label: "failed", group: "Terminal" },
  { state: "cancelled", label: "cancelled", group: "Terminal" },
];

export default function WorkloadsPage() {
  const {
    snapshot,
    jobs,
    workers,
    decision,
    selected,
    selectedJob,
    loading,
    error,
    cancellingId,
    availableZones,
    isMock,
    jobCounts,
    handleSelectJob,
    handleCancel,
    handleCreateWorkflow,
  } = useOperations();

  const [createExpanded, setCreateExpanded] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const formPanelRef = useRef<HTMLElement>(null);

  const openCreateSection = () => {
    setCreateExpanded(true);
    setTimeout(() => {
      formPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      nameInputRef.current?.focus();
    }, 40);
  };

  const stateCounts = useMemo(() => {
    const map: Record<JobState, number> = {
      submitted: 0,
      admitted: 0,
      declined: 0,
      unresolved: 0,
      reserved: 0,
      leased: 0,
      running: 0,
      validating: 0,
      succeeded: 0,
      failed: 0,
      cancelled: 0,
    };
    for (const job of jobs) {
      map[job.state] = (map[job.state] ?? 0) + 1;
    }
    return map;
  }, [jobs]);

  const distinctWorkflowCount = useMemo(() => new Set(jobs.map((j) => j.workflow_id)).size, [jobs]);

  return (
    <div className="route-stack workloads-page">
      {/* Operations Header Controls */}
      <section className="panel workloads-toolbar-panel" aria-label="Workload operations actions">
        <div className="workloads-toolbar">
          <div>
            <h2>Queue &amp; Workflow Operations</h2>
            <p className="panel-sub">
              {snapshot
                ? `${jobCounts.total} task${jobCounts.total === 1 ? "" : "s"} across ${distinctWorkflowCount} workflow${distinctWorkflowCount === 1 ? "" : "s"}`
                : "Connecting to workload operations stream…"}
            </p>
          </div>
          <div className="actions">
            <button
              type="button"
              className="primary"
              aria-expanded={createExpanded}
              onClick={() => (createExpanded ? setCreateExpanded(false) : openCreateSection())}
            >
              {createExpanded ? "− Collapse Workflow Form" : "+ Create New Workflow"}
            </button>
            <Link to="/scheduling" className="btn-outline-link">
              Scheduling Studio →
            </Link>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="job-summary-cards" aria-label="Workload lifecycle summary cards">
          <div className="summary-card">
            <small>Total Tasks</small>
            <strong>{loading && !snapshot ? "…" : jobCounts.total}</strong>
          </div>
          <div className="summary-card">
            <small>Submitted / Admitted</small>
            <strong>{loading && !snapshot ? "…" : jobCounts.pending}</strong>
          </div>
          <div className="summary-card">
            <small>Reserved / Leased</small>
            <strong>{loading && !snapshot ? "…" : jobCounts.reserved}</strong>
          </div>
          <div className="summary-card">
            <small>Running / Validating</small>
            <strong>{loading && !snapshot ? "…" : jobCounts.active}</strong>
          </div>
          <div className="summary-card good">
            <small>Succeeded</small>
            <strong>{loading && !snapshot ? "…" : jobCounts.succeeded}</strong>
          </div>
          <div className={`summary-card ${jobCounts.failed > 0 ? "bad" : ""}`}>
            <small>Failed / Declined</small>
            <strong>{loading && !snapshot ? "…" : jobCounts.failed}</strong>
          </div>
        </div>

        {/* All 11 v1 Lifecycle States */}
        <div className="lifecycle-strip" aria-label="All 11 v1 job lifecycle states">
          <span className="lifecycle-label">v1 Lifecycle States:</span>
          <div className="lifecycle-pills">
            {ALL_LIFECYCLE_STATES.map(({ state, label }) => {
              const count = stateCounts[state] ?? 0;
              return (
                <span
                  key={state}
                  className={`lifecycle-chip ${count > 0 ? "has-items" : "zero"}`}
                  title={`${label}: ${count} task${count === 1 ? "" : "s"}`}
                >
                  <span className={`pill state-${state}`}>{label}</span>
                  <strong className="lifecycle-count">{count}</strong>
                </span>
              );
            })}
          </div>
        </div>
      </section>

      {/* Expandable Create New Workflow Drawer */}
      {createExpanded && (
        <section ref={formPanelRef} className="panel create-workflow-panel" aria-label="Create new workflow">
          <div className="panel-head">
            <div>
              <h2>Create New Workflow</h2>
              <p className="panel-sub">
                Submit a single or multi-task DAG manifest with parent dependencies, zone, policy, and resource limits
              </p>
            </div>
            <button type="button" className="btn-ghost-xs" onClick={() => setCreateExpanded(false)}>
              Collapse
            </button>
          </div>
          <JobForm
            nameInputRef={nameInputRef}
            onSubmit={handleCreateWorkflow}
            zones={availableZones}
            isMock={isMock}
          />
        </section>
      )}

      {/* Main Workloads Split: Searchable/Filterable Table + Details Inspector */}
      <div className="job-mgmt-grid">
        <section className="panel" aria-label="Workflows and tasks directory">
          <div className="panel-head">
            <div>
              <h2>Workflows &amp; Tasks Directory</h2>
              <p className="panel-sub">
                Search by name or ID, filter by any of the 11 lifecycle states or priority, sort, or cancel versioned tasks
              </p>
            </div>
            {!createExpanded && jobs.length === 0 && !loading && (
              <button type="button" className="btn-ghost-xs" onClick={openCreateSection}>
                + Submit first workflow
              </button>
            )}
          </div>
          <JobTable
            jobs={jobs}
            workers={workers}
            decision={decision}
            selected={selected}
            onSelect={handleSelectJob}
            onCancel={handleCancel}
            showControls
            loading={loading}
            error={error}
            cancellingId={cancellingId}
          />
        </section>

        <aside className="job-side-stack" aria-label="Selected workload details">
          <section className="panel job-details-sticky">
            <div className="panel-head">
              <div>
                <h2>Selected Task Details</h2>
                <p className="panel-sub">
                  {selectedJob
                    ? `Inspecting ${selectedJob.key} (${selectedJob.workflow_id})`
                    : "Synchronized selection across Overview, Timeline, and Inspector"}
                </p>
              </div>
              {selectedJob && (
                <Link to="/decisions" className="panel-link">
                  Decision →
                </Link>
              )}
            </div>
            <JobDetails
              job={selectedJob}
              decision={decision}
              workers={workers}
              onCancel={handleCancel}
              cancellingId={cancellingId}
            />
          </section>
        </aside>
      </div>
    </div>
  );
}
