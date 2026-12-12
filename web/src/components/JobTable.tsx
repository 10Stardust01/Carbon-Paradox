import { useMemo, useState } from "react";
import type {
  DecisionDetail,
  JobPriority,
  JobState,
  Worker,
  WorkflowJob,
} from "../api/types";

interface JobTableProps {
  jobs: WorkflowJob[];
  selected: string | null;
  onSelect: (jobId: string) => void;
  onCancel: (jobId: string, reason: string, expectedVersion: number) => Promise<void>;
  workers?: Worker[];
  decision?: DecisionDetail | null;
  limit?: number;
  compact?: boolean;
  showControls?: boolean;
  loading?: boolean;
  error?: string;
  cancellingId?: string | null;
}

type SortField = "deadline" | "key" | "state" | "priority";
type SortDir = "asc" | "desc";

const ALL_STATES: JobState[] = [
  "submitted",
  "admitted",
  "declined",
  "unresolved",
  "reserved",
  "leased",
  "running",
  "validating",
  "succeeded",
  "failed",
  "cancelled",
];

const TERMINAL_STATES = new Set<JobState>(["succeeded", "failed", "cancelled", "declined"]);

const PRIORITY_RANK: Record<JobPriority, number> = {
  urgent: 3,
  standard: 2,
  batch: 1,
};

const fmtDate = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const shortId = (id: string) => (id.length > 14 ? `${id.slice(0, 12)}…` : id);

export default function JobTable({
  jobs,
  selected,
  onSelect,
  onCancel,
  workers = [],
  decision = null,
  limit,
  compact = false,
  showControls = !compact,
  loading = false,
  error = "",
  cancellingId = null,
}: JobTableProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<JobState | "all">("all");
  const [priorityFilter, setPriorityFilter] = useState<JobPriority | "all">("all");
  const [sortBy, setSortBy] = useState<SortField>("deadline");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("Operator cancelled");
  const [rowError, setRowError] = useState<{ jobId: string; message: string } | null>(null);

  const placementByJob = useMemo(() => {
    const map = new Map<string, NonNullable<DecisionDetail["selected_plan"]>[number]>();
    for (const p of decision?.selected_plan ?? []) {
      map.set(p.job_id, p);
    }
    return map;
  }, [decision]);

  const filtered = useMemo(() => {
    if (!showControls) return jobs;
    const q = searchQuery.trim().toLowerCase();
    const list = jobs.filter((j) => {
      if (q) {
        const hay = `${j.key} ${j.job_id} ${j.workflow_id} ${j.workflow_name ?? ""} ${j.template}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (statusFilter !== "all" && j.state !== statusFilter) return false;
      if (priorityFilter !== "all" && j.priority !== priorityFilter) return false;
      return true;
    });

    const dir = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortBy === "key") return a.key.localeCompare(b.key) * dir;
      if (sortBy === "state") return a.state.localeCompare(b.state) * dir;
      if (sortBy === "priority") return (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) * dir;
      return (new Date(a.deadline).getTime() - new Date(b.deadline).getTime()) * dir;
    });
  }, [jobs, showControls, searchQuery, statusFilter, priorityFilter, sortBy, sortDir]);

  const hasActiveFilters =
    showControls &&
    (searchQuery.trim() !== "" ||
      statusFilter !== "all" ||
      priorityFilter !== "all" ||
      sortBy !== "deadline" ||
      sortDir !== "asc");

  const clearFilters = () => {
    setSearchQuery("");
    setStatusFilter("all");
    setPriorityFilter("all");
    setSortBy("deadline");
    setSortDir("asc");
  };

  const workerName = (id: string | null) => {
    if (!id) return "—";
    return workers.find((w) => w.worker_id === id)?.name ?? id;
  };

  if (loading && !jobs.length) {
    return <div className="empty">Loading workflows and tasks…</div>;
  }
  if (error && !jobs.length) {
    return <div className="empty">Unable to load workloads: {error}</div>;
  }

  const rows = typeof limit === "number" ? filtered.slice(0, limit) : filtered;

  return (
    <div className="job-table-block">
      {showControls && (
        <div className="filters-bar" role="search" aria-label="Filter and sort workflows">
          <label className="filter-field filter-search">
            <span>Search</span>
            <input
              type="search"
              value={searchQuery}
              placeholder="Search task key, workflow, ID, template…"
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </label>

          <label className="filter-field">
            <span>Lifecycle State</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as JobState | "all")}
            >
              <option value="all">All states</option>
              {ALL_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </label>

          <label className="filter-field">
            <span>Priority</span>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as JobPriority | "all")}
            >
              <option value="all">All priorities</option>
              <option value="urgent">urgent</option>
              <option value="standard">standard</option>
              <option value="batch">batch</option>
            </select>
          </label>

          <label className="filter-field">
            <span>Sort by</span>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortField)}>
              <option value="deadline">Deadline</option>
              <option value="key">Task / Name</option>
              <option value="state">State</option>
              <option value="priority">Priority</option>
            </select>
          </label>

          <div className="filter-actions">
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
              title="Toggle sort direction"
            >
              {sortDir === "asc" ? "↑ Asc" : "↓ Desc"}
            </button>
            <button type="button" className="ghost" onClick={clearFilters} disabled={!hasActiveFilters}>
              Clear filters
            </button>
          </div>
        </div>
      )}

      {!rows.length ? (
        <div className="empty empty-box">
          <span>
            {hasActiveFilters
              ? "No tasks match your current search or filters."
              : 'No workflows submitted yet. Submit a workflow or load mock demo data.'}
          </span>
          {hasActiveFilters && (
            <button type="button" className="ghost" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <div className="table-wrap">
          <table className={compact ? "table-compact" : "table-full"}>
            <thead>
              <tr>
                <th>Task / Workflow</th>
                {!compact && <th>Job / Workflow ID</th>}
                <th>State</th>
                <th>Priority</th>
                {!compact && <th>Zone</th>}
                {!compact && <th>Resources</th>}
                <th>Worker / Window</th>
                <th>Deadline</th>
                <th className="cell-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((j) => {
                const isSelected = selected === j.job_id;
                const canCancel = !TERMINAL_STATES.has(j.state) && !j.cancel_pending;
                const isCancelling = cancellingId === j.job_id;
                const isConfirming = confirmId === j.job_id;
                const placement = placementByJob.get(j.job_id);
                const errForRow = rowError?.jobId === j.job_id ? rowError.message : null;

                return (
                  <tr
                    key={j.job_id}
                    className={isSelected ? "sel" : ""}
                    tabIndex={0}
                    aria-selected={isSelected}
                    onClick={() => onSelect(j.job_id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelect(j.job_id);
                      }
                    }}
                  >
                    <td className="cell-strong">
                      <div className="job-name-cell">
                        <span>{j.key}</span>
                        {j.threatened_deadline && (
                          <span className="pill infeasible" title="Deadline at risk">
                            at risk
                          </span>
                        )}
                      </div>
                      {!compact && (
                        <div className="sub-cell">{j.workflow_name ?? j.workflow_id}</div>
                      )}
                    </td>

                    {!compact && (
                      <td className="mono muted-cell">
                        <div title={j.job_id}>{shortId(j.job_id)}</div>
                        <div className="sub-mono" title={j.workflow_id}>
                          {shortId(j.workflow_id)} · v{j.version}
                        </div>
                      </td>
                    )}

                    <td>
                      <div className="state-stack">
                        <span className={`pill state-${j.state}`}>{j.state}</span>
                        {j.cancel_pending && (
                          <span className="pill state-cancel-pending">cancel_pending</span>
                        )}
                      </div>
                    </td>

                    <td>
                      <span className={`prio-badge prio-${j.priority}`}>{j.priority}</span>
                    </td>

                    {!compact && <td className="mono num-cell">{j.zone}</td>}

                    {!compact && (
                      <td className="num-cell">
                        <div>{j.cores} cores</div>
                        <div className="sub-cell">{j.memory_mib} MiB</div>
                      </td>
                    )}

                    <td>
                      <div>{workerName(placement?.worker_id ?? j.worker_id)}</div>
                      {!compact && placement && (
                        <div className="sub-cell">
                          {fmtTime(placement.start_ms)}–{fmtTime(placement.end_ms)}
                          {placement.expected_emissions_g != null
                            ? ` · ${placement.expected_emissions_g.toFixed(1)} g`
                            : ""}
                        </div>
                      )}
                    </td>

                    <td className="num-cell">{fmtDate(j.deadline)}</td>

                    <td className="cell-actions" onClick={(e) => e.stopPropagation()}>
                      {canCancel ? (
                        isConfirming ? (
                          <div className="cancel-confirm-inline">
                            <input
                              type="text"
                              className="cancel-reason-input"
                              value={cancelReason}
                              aria-label="Cancellation reason"
                              placeholder="Reason"
                              disabled={isCancelling}
                              onChange={(e) => setCancelReason(e.target.value)}
                            />
                            <span className="confirm-group">
                              <button
                                type="button"
                                className="btn-danger-xs"
                                disabled={isCancelling}
                                onClick={async () => {
                                  setRowError(null);
                                  try {
                                    await onCancel(j.job_id, cancelReason, j.version);
                                    setConfirmId(null);
                                  } catch (err) {
                                    setRowError({
                                      jobId: j.job_id,
                                      message: (err as Error).message,
                                    });
                                  }
                                }}
                              >
                                {isCancelling ? "Cancelling…" : `Confirm (v${j.version})`}
                              </button>
                              <button
                                type="button"
                                className="btn-ghost-xs"
                                disabled={isCancelling}
                                onClick={() => {
                                  setConfirmId(null);
                                  setRowError(null);
                                }}
                              >
                                Keep
                              </button>
                            </span>
                            {errForRow && <div className="field-err">{errForRow}</div>}
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="link"
                            disabled={isCancelling}
                            onClick={() => {
                              setRowError(null);
                              setCancelReason("Operator cancelled");
                              setConfirmId(j.job_id);
                            }}
                          >
                            {isCancelling ? "Cancelling…" : "Cancel"}
                          </button>
                        )
                      ) : j.cancel_pending ? (
                        <span className="muted-cell">Pending</span>
                      ) : (
                        <span className="muted-dash">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
