import AdmissionEvidence from "./AdmissionEvidence";
import {useOperations} from "../context/OperationsContext";
import { useEffect, useState } from "react";
import { ApiRequestError, type DecisionDetail, type JobState, type Worker, type WorkflowJob } from "../api/types";

interface JobDetailsProps {
  job: WorkflowJob | null;
  decision: DecisionDetail | null;
  workers: Worker[];
  onCancel: (jobId: string, reason: string, expectedVersion: number) => Promise<void>;
  cancellingId: string | null;
}

const TERMINAL_STATES = new Set<JobState>(["succeeded", "failed", "cancelled", "declined"]);

const fmtDateTime = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";

const fmtMsRange = (startMs: number, endMs: number) =>
  `${new Date(startMs).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} – ${new Date(endMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;

const fmtRuntime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  if (seconds < 60) return `${seconds}s`;
  const min = Math.round((seconds / 60) * 10) / 10;
  return `${seconds}s (${min} min)`;
};

export default function JobDetails({
  job,
  decision,
  workers,
  onCancel,
  cancellingId,
}: JobDetailsProps) {
  const {snapshot}=useOperations();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState("Operator cancelled");
  const [cancelErr, setCancelErr] = useState("");

  useEffect(() => {
    setConfirmCancel(false);
    setCancelReason("Operator cancelled");
    setCancelErr("");
  }, [job?.job_id, job?.version]);

  if (!job) {
    return (
      <div className="empty">
        Select a workflow task from the table or timeline to inspect its specification, dependencies, resources, and execution window.
      </div>
    );
  }

  const workerId = job.worker_id;
  const worker = workerId ? workers.find((w) => w.worker_id === workerId) : undefined;
  const selectedPlacement = decision?.selected_plan?.find((p) => p.job_id === job.job_id) ?? null;
  const referencePlacement = decision?.reference_plan?.find((p) => p.job_id === job.job_id) ?? null;

  const resolvedWorkerId = selectedPlacement?.worker_id ?? workerId;
  const resolvedWorker = resolvedWorkerId
    ? workers.find((w) => w.worker_id === resolvedWorkerId) ?? worker
    : undefined;
  const workerLabel = resolvedWorker
    ? `${resolvedWorker.name} (${resolvedWorker.worker_id})`
    : resolvedWorkerId ?? "Unassigned";

  const canCancel = !TERMINAL_STATES.has(job.state) && !job.cancel_pending;
  const isCancelling = cancellingId === job.job_id;

  const expectedGrams = selectedPlacement?.expected_emissions_g ?? null;
  const refGrams = referencePlacement?.reference_emissions_g ?? selectedPlacement?.reference_emissions_g ?? null;
  const savedGrams =
    expectedGrams !== null && refGrams !== null ? +(refGrams - expectedGrams).toFixed(1) : null;

  return (
    <div className="job-details">
      <div className="details-header">
        <div>
          <h3 className="details-title">{job.display_name??job.key}</h3>
          <div className="sub-cell">{job.workflow_name ?? job.workflow_id}</div>
          <div className="mono details-id">
            Job: {job.job_id} · Version: v{job.version}
          </div>
        </div>
        <div className="details-badges">
          <span className={`pill state-${job.state}`}>{job.state}</span>
          {job.cancel_pending && <span className="pill state-cancel-pending">cancel_pending</span>}
          <span className={`prio-badge prio-${job.priority}`}>{job.priority}</span>
          {job.threatened_deadline && <span className="pill infeasible">at risk</span>}
        </div>
      </div>

      <AdmissionEvidence snapshot={snapshot} job={job}/>
      {job.reason && job.state!=="unresolved" && (
        <div className={job.state === "declined" || job.state === "failed" ? "error" : "inline-warn"} role="status">
          <strong>Status note:</strong> {job.reason}
        </div>
      )}

      <div className="details-section">
        <h4>Workflow &amp; Specification</h4>
        <dl className="kv-grid">
          <dt>Workflow ID</dt>
          <dd className="mono">{job.workflow_id}</dd>
          <dt>Task Key</dt>
          <dd className="mono">{job.key}</dd>
          <dt>Template</dt>
          <dd className="mono">{job.template}</dd>
          <dt>Zone</dt>
          <dd className="mono">{job.zone}</dd>
          <dt>Policy</dt>
          <dd className="mono">{job.policy}</dd>
          <dt>Replay release</dt>
          <dd>{fmtDateTime(job.release)}</dd>
          <dt>Replay deadline</dt>
          <dd>{fmtDateTime(job.deadline)}</dd>
          {job.created_at&&<><dt>Created (local)</dt><dd>{fmtDateTime(job.created_at)}</dd></>}
          {job.submitted_release&&<><dt>Submitted release</dt><dd>{fmtDateTime(job.submitted_release)}</dd></>}
          {job.submitted_deadline&&<><dt>Submitted deadline</dt><dd>{fmtDateTime(job.submitted_deadline)}</dd></>}
          <dt>Parent Tasks</dt>
          <dd>
            {job.parents.length > 0 ? (
              <div className="chip-list">
                {job.parents.map((p) => (
                  <span key={p} className="meta-chip mono">
                    {p}
                  </span>
                ))}
              </div>
            ) : (
              <span className="muted-cell">None (root task)</span>
            )}
          </dd>
          <dt>Allowed Modes</dt>
          <dd>
            {job.allowed_modes.length > 0 ? (
              <div className="chip-list">
                {job.allowed_modes.map((m) => (
                  <span key={m} className="meta-chip mono">
                    {m}
                  </span>
                ))}
              </div>
            ) : (
              "—"
            )}
          </dd>
        </dl>
      </div>

      <div className="details-section">
        <h4>Resource Limits</h4>
        <div className="mini-stats">
          <div className="mini-stat">
            <small>Cores</small>
            <strong>{job.cores}</strong>
          </div>
          <div className="mini-stat">
            <small>Memory</small>
            <strong>{job.memory_mib} MiB</strong>
          </div>
          <div className="mini-stat">
            <small>Modeled duration</small>
            <strong>{fmtRuntime(job.max_runtime_s)}</strong>
          </div>
          <div className="mini-stat">
            <small>State Version</small>
            <strong>v{job.version}</strong>
          </div>
        </div>
      </div>

      <div className="details-section">
        <h4>Planned execution</h4>
        <dl className="kv-grid">
          <dt>Assigned Worker</dt>
          <dd>{workerLabel}</dd>
          <dt>Execution Mode</dt>
          <dd className="mono">{selectedPlacement?.mode_id ?? job.mode_id ?? "—"}</dd>
          {job.attempt_id&&<><dt>Attempt / Gen</dt>
          <dd>
            {job.attempt_id ? (
              <span className="mono">
                {job.attempt_id} (gen {job.generation ?? 1})
              </span>
            ) : (
              "—"
            )}
          </dd>
          </>}
          <dt>Modeled energy</dt><dd>{job.energy_kwh!=null?`${job.energy_kwh} kWh`:"—"}</dd>
          <dt>Selected Window</dt>
          <dd>{selectedPlacement ? fmtMsRange(selectedPlacement.start_ms, selectedPlacement.end_ms) : "—"}</dd>
          <dt>Reference Window</dt>
          <dd>{referencePlacement ? fmtMsRange(referencePlacement.start_ms, referencePlacement.end_ms) : "—"}</dd>
          <dt>Expected Carbon</dt>
          <dd>
            {expectedGrams !== null ? (
              <span>
                <strong>{expectedGrams.toFixed(1)} gCO₂</strong>
                {savedGrams !== null && savedGrams > 0 && (
                  <span className="good-inline"> (−{savedGrams.toFixed(1)} g vs reference)</span>
                )}
              </span>
            ) : (
              "—"
            )}
          </dd>
          {job.output_digests && job.output_digests.length > 0 && (
            <>
              <dt>Output Digests</dt>
              <dd className="mono code-line">{job.output_digests.join(", ")}</dd>
            </>
          )}
        </dl>
      </div>

      {canCancel && (
        <div className="details-actions">
          {cancelErr && (
            <div className="error" role="alert" style={{ marginBottom: 8 }}>
              {cancelErr}
            </div>
          )}

          {confirmCancel ? (
            <div className="confirm-bar-col">
              <div className="confirm-head">
                <strong>Confirm cancellation</strong>
                <span className="mono muted-cell">expected_version: v{job.version}</span>
              </div>
              <label className="field">
                <span>Reason</span>
                <input
                  type="text"
                  value={cancelReason}
                  disabled={isCancelling}
                  placeholder="Operator reason for cancellation"
                  onChange={(e) => setCancelReason(e.target.value)}
                />
              </label>
              <div className="confirm-group">
                <button
                  type="button"
                  className="btn-danger-xs"
                  disabled={isCancelling || !cancelReason.trim()}
                  onClick={async () => {
                    setCancelErr("");
                    try {
                      await onCancel(job.job_id, cancelReason.trim(), job.version);
                      setConfirmCancel(false);
                    } catch (err) {
                      if (err instanceof ApiRequestError && err.status === 409) {
                        setCancelErr(
                          `Conflict (${err.code}): ${err.message}${err.current_version != null ? ` Latest version: v${err.current_version}.` : ""}`
                        );
                      } else {
                        setCancelErr((err as Error).message || "Cancellation failed.");
                      }
                    }
                  }}
                >
                  {isCancelling ? "Sending cancel…" : "Confirm cancel"}
                </button>
                <button
                  type="button"
                  className="btn-ghost-xs"
                  disabled={isCancelling}
                  onClick={() => {
                    setConfirmCancel(false);
                    setCancelErr("");
                  }}
                >
                  Keep task
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="btn-danger-outline"
              disabled={isCancelling}
              onClick={() => {
                setCancelErr("");
                setConfirmCancel(true);
              }}
            >
              {isCancelling ? "Cancelling…" : `Cancel task (v${job.version})`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
