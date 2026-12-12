import { useMemo, useRef, useState, type RefObject } from "react";
import {
  ApiRequestError,
  type JobPriority,
  type Policy,
  type WorkflowCreateResponse,
  type WorkflowManifestCreate,
  type WorkflowTaskCreate,
} from "../api/types";

interface JobFormProps {
  onSubmit: (manifest: WorkflowManifestCreate, idempotencyKey: string) => Promise<WorkflowCreateResponse>;
  nameInputRef?: RefObject<HTMLInputElement>;
  zones?: string[];
  isMock?: boolean;
}

export interface TaskDraft {
  uid: string;
  key: string;
  template: string;
  allowedModesText: string;
  paramsText: string;
  parents: string[];
  releaseLocal: string;
  deadlineLocal: string;
  priority: JobPriority;
  maxRuntimeS: string;
  memoryMib: string;
  cores: string;
}

export interface TaskValidationErrors {
  key?: string;
  template?: string;
  allowedModes?: string;
  params?: string;
  release?: string;
  deadline?: string;
  parents?: string;
  maxRuntimeS?: string;
  memoryMib?: string;
  cores?: string;
}

export interface WorkflowValidationResult {
  workflowErrors: string[];
  taskErrors: Record<string, TaskValidationErrors>;
  hasErrors: boolean;
}

const VALID_KEY_RE = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const VALID_POLICIES = new Set<Policy>(["earliest", "forecast_minimum", "guarded"]);
const VALID_PRIORITIES = new Set<JobPriority>(["urgent", "standard", "batch"]);

function toLocalDateTimeInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function makeTaskDraft(index: number, baseMs = Date.now()): TaskDraft {
  return {
    uid: `task-${index}-${Math.random().toString(36).slice(2, 7)}`,
    key: index === 1 ? "task-1" : `task-${index}`,
    template: "gzip.v1",
    allowedModesText: "gzip.single",
    paramsText: '{"level": 6, "energy_kwh": 1}',
    parents: [],
    releaseLocal: toLocalDateTimeInput(baseMs),
    deadlineLocal: toLocalDateTimeInput(baseMs + 6 * 3_600_000),
    priority: "standard",
    maxRuntimeS: "3600",
    memoryMib: "128",
    cores: "1",
  };
}

/** Detect cycles in task parent edges (returns cycle task keys if found). */
export function findDagCycle(tasks: { key: string; parents: string[] }[]): string[] | null {
  const keys = new Set(tasks.map((t) => t.key));
  const parentsByKey = new Map(tasks.map((t) => [t.key, t.parents.filter((p) => keys.has(p))]));
  const state = new Map<string, 0 | 1 | 2>(); // 0=unvisited, 1=visiting, 2=done

  const stack: string[] = [];
  const dfs = (node: string): string[] | null => {
    state.set(node, 1);
    stack.push(node);
    for (const parent of parentsByKey.get(node) ?? []) {
      const st = state.get(parent) ?? 0;
      if (st === 1) {
        const idx = stack.indexOf(parent);
        return idx >= 0 ? [...stack.slice(idx), parent] : [parent, node];
      }
      if (st === 0) {
        const cyc = dfs(parent);
        if (cyc) return cyc;
      }
    }
    stack.pop();
    state.set(node, 2);
    return null;
  };

  for (const t of tasks) {
    if ((state.get(t.key) ?? 0) === 0) {
      const cyc = dfs(t.key);
      if (cyc) return cyc;
    }
  }
  return null;
}

export function validateWorkflowDraft(
  zone: string,
  policy: Policy,
  tasks: TaskDraft[]
): WorkflowValidationResult {
  const workflowErrors: string[] = [];
  const taskErrors: Record<string, TaskValidationErrors> = {};

  if (!zone.trim()) workflowErrors.push("Execution zone is required.");
  if (!VALID_POLICIES.has(policy)) workflowErrors.push(`Unsupported scheduling policy "${policy}".`);
  if (!tasks.length) workflowErrors.push("Add at least one task to submit a workflow.");

  const keyCounts = new Map<string, number>();
  for (const t of tasks) {
    const k = t.key.trim();
    if (k) keyCounts.set(k, (keyCounts.get(k) ?? 0) + 1);
  }
  const allKeys = new Set(keyCounts.keys());

  for (const t of tasks) {
    const err: TaskValidationErrors = {};
    const k = t.key.trim();
    if (!k) {
      err.key = "Task key is required.";
    } else if (!VALID_KEY_RE.test(k)) {
      err.key = "Use 1–64 alphanumeric, dot, underscore, or hyphen characters.";
    } else if ((keyCounts.get(k) ?? 0) > 1) {
      err.key = `Duplicate task key "${k}". Keys must be unique inside a workflow.`;
    }

    if (!t.template.trim()) {
      err.template = "Template is required.";
    }

    const modes = t.allowedModesText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!modes.length) {
      err.allowedModes = "Specify at least one allowed execution mode.";
    }

    if (t.paramsText.trim()) {
      try {
        const parsed = JSON.parse(t.paramsText);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          err.params = "Parameters must be a JSON object (e.g. {\"level\": 6}).";
        }
      } catch {
        err.params = "Invalid JSON syntax in parameters.";
      }
    }

    const relMs = Date.parse(t.releaseLocal);
    const dlMs = Date.parse(t.deadlineLocal);
    if (!Number.isFinite(relMs)) {
      err.release = "Valid release date/time is required.";
    }
    if (!Number.isFinite(dlMs)) {
      err.deadline = "Valid deadline date/time is required.";
    } else if (Number.isFinite(relMs) && dlMs <= relMs) {
      err.deadline = "Deadline must be strictly after release time.";
    }

    if (!VALID_PRIORITIES.has(t.priority)) {
      workflowErrors.push(`Invalid priority "${t.priority}" on task "${k || t.uid}".`);
    }

    const rt = Number(t.maxRuntimeS);
    if (!Number.isInteger(rt) || rt <= 0) {
      err.maxRuntimeS = "Max runtime must be a positive integer (seconds).";
    }

    const mem = Number(t.memoryMib);
    if (!Number.isInteger(mem) || mem <= 0) {
      err.memoryMib = "Memory must be a positive integer (MiB).";
    }

    if (t.cores.trim()) {
      const c = Number(t.cores);
      if (!Number.isInteger(c) || c <= 0) {
        err.cores = "Cores must be a positive integer.";
      }
    }

    const invalidParents = t.parents.filter((p) => p === k || !allKeys.has(p));
    if (invalidParents.length > 0) {
      err.parents = `Invalid parent reference(s): ${invalidParents.join(", ")}.`;
    }

    if (Object.keys(err).length > 0) {
      taskErrors[t.uid] = err;
    }
  }

  const validKeyTasks = tasks
    .filter((t) => t.key.trim().length > 0)
    .map((t) => ({ key: t.key.trim(), parents: t.parents }));
  const cycle = findDagCycle(validKeyTasks);
  if (cycle) {
    const msg = `Circular dependency detected: ${cycle.join(" → ")}.`;
    workflowErrors.push(msg);
    for (const t of tasks) {
      if (cycle.includes(t.key.trim())) {
        taskErrors[t.uid] = {
          ...(taskErrors[t.uid] ?? {}),
          parents: msg,
        };
      }
    }
  }

  return {
    workflowErrors,
    taskErrors,
    hasErrors: workflowErrors.length > 0 || Object.keys(taskErrors).length > 0,
  };
}

export default function JobForm({
  onSubmit,
  nameInputRef,
  zones = ["GB"],
  isMock = false,
}: JobFormProps) {
  const [zone, setZone] = useState(zones[0] ?? "GB");
  const [policy, setPolicy] = useState<Policy>("guarded");
  const [tasks, setTasks] = useState<TaskDraft[]>(() => [makeTaskDraft(1)]);

  const [validation, setValidation] = useState<WorkflowValidationResult | null>(null);
  const [submitError, setSubmitError] = useState("");
  const [receipt, setReceipt] = useState<WorkflowCreateResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const inFlightRef = useRef(false);
  const idempotencyKeyRef = useRef(crypto.randomUUID());

  const zoneOptions = useMemo(() => {
    const set = new Set(["GB", ...zones]);
    return Array.from(set);
  }, [zones]);

  const resetIdempotencyKey = () => {
    idempotencyKeyRef.current = crypto.randomUUID();
  };

  const updateTask = (uid: string, patch: Partial<TaskDraft>) => {
    resetIdempotencyKey();
    setTasks((prev) =>
      prev.map((t) => {
        if (t.uid !== uid) return t;
        const oldKey = t.key.trim();
        const updated = { ...t, ...patch };
        const newKey = updated.key.trim();
        // Keep parent references in sync if the task key is renamed
        if (patch.key !== undefined && oldKey && newKey && oldKey !== newKey) {
          queueMicrotask(() => {
            setTasks((curr) =>
              curr.map((other) =>
                other.uid === uid
                  ? other
                  : {
                      ...other,
                      parents: other.parents.map((p) => (p === oldKey ? newKey : p)),
                    }
              )
            );
          });
        }
        return updated;
      })
    );
    if (validation) setValidation(null);
  };

  const addTask = () => {
    resetIdempotencyKey();
    setTasks((prev) => [...prev, makeTaskDraft(prev.length + 1)]);
    setValidation(null);
  };

  const removeTask = (uid: string) => {
    resetIdempotencyKey();
    setTasks((prev) => {
      const removed = prev.find((t) => t.uid === uid);
      const removedKey = removed?.key.trim();
      return prev
        .filter((t) => t.uid !== uid)
        .map((t) => ({
          ...t,
          parents: removedKey ? t.parents.filter((p) => p !== removedKey) : t.parents,
        }));
    });
    setValidation(null);
  };

  const toggleParent = (uid: string, parentKey: string) => {
    resetIdempotencyKey();
    setTasks((prev) =>
      prev.map((t) => {
        if (t.uid !== uid) return t;
        const exists = t.parents.includes(parentKey);
        return {
          ...t,
          parents: exists ? t.parents.filter((p) => p !== parentKey) : [...t.parents, parentKey],
        };
      })
    );
    if (validation) setValidation(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || submitting) return;

    setSubmitError("");
    setReceipt(null);

    const check = validateWorkflowDraft(zone, policy, tasks);
    setValidation(check);
    if (check.hasErrors) return;

    const apiTasks: WorkflowTaskCreate[] = tasks.map((t) => {
      const parsedParams = t.paramsText.trim()
        ? (JSON.parse(t.paramsText) as Record<string, unknown>)
        : {};
      const modes = t.allowedModesText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      return {
        key: t.key.trim(),
        template: t.template.trim(),
        inputs: [],
        params: parsedParams,
        release: new Date(t.releaseLocal).toISOString(),
        deadline: new Date(t.deadlineLocal).toISOString(),
        priority: t.priority,
        parents: [...t.parents],
        allowed_modes: modes,
        max_runtime_s: Number(t.maxRuntimeS),
        memory_mib: Number(t.memoryMib),
        ...(t.cores.trim() ? { cores: Number(t.cores) } : {}),
      };
    });

    const manifest: WorkflowManifestCreate = {
      schema_version: 1,
      zone,
      policy,
      tasks: apiTasks,
    };

    inFlightRef.current = true;
    setSubmitting(true);
    try {
      const res = await onSubmit(manifest, idempotencyKeyRef.current);
      setReceipt(res);
      setValidation(null);
      setTasks([makeTaskDraft(1)]);
      resetIdempotencyKey();
    } catch (err) {
      if (err instanceof ApiRequestError) {
        setSubmitError(
          `${err.code}: ${err.message}${err.field ? ` (field: ${err.field})` : ""}`
        );
      } else {
        setSubmitError((err as Error).message || "Network error submitting workflow.");
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <form className="job-form" onSubmit={handleSubmit} noValidate>
      <div className="wf-mode-bar">
        <span className={`badge ${isMock ? "mock" : "live"}`}>
          <span className="badge-dot" aria-hidden="true" />
          {isMock ? "LOCAL FIXTURES" : "REPLAY WORKSPACE"}
        </span>
        <span className="mono sub-cell">schema_version: 1 · atomic DAG submission</span>
      </div>

      {submitError && (
        <div className="error" role="alert">
          {submitError}
        </div>
      )}

      {validation && validation.workflowErrors.length > 0 && (
        <div className="error" role="alert">
          {validation.workflowErrors.map((msg, i) => (
            <div key={i}>{msg}</div>
          ))}
        </div>
      )}

      {receipt && (
        <div className="wf-receipt" role="status">
          <div className="wf-receipt-head">
            <strong>Workflow Accepted</strong>
            <span className="pill state-admitted">{receipt.state ?? "pending"}</span>
          </div>
          <div className="sub-cell">
            Workflow <span className="mono">{receipt.workflow_id}</span> was added to the historical planning queue. Times are mapped relative to the earliest task release; energy is declared in energy_kwh (or modeled at 1 kW).
          </div>
          <div className="wf-receipt-ids">
            <span className="mono sub-cell">Status URL: {receipt.status_url}</span>
            <div className="chip-list">
              {Object.entries(receipt.task_ids).map(([tKey, jId]) => (
                <span key={tKey} className="meta-chip mono">
                  {tKey} → {jId}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Workflow Configuration */}
      <fieldset className="wf-section">
        <legend>Workflow Configuration</legend>
        <div className="form-grid">
          <label className="field">
            <span>
              Execution Zone <span className="req" aria-hidden="true">*</span>
            </span>
            <select
              value={zone}
              disabled={submitting}
              onChange={(e) => {
                resetIdempotencyKey();
                setZone(e.target.value);
              }}
            >
              {zoneOptions.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
          </label>

          <label className="field field-wide">
            <span>
              Scheduling Policy <span className="req" aria-hidden="true">*</span>
            </span>
            <select
              value={policy}
              disabled={submitting}
              onChange={(e) => {
                resetIdempotencyKey();
                setPolicy(e.target.value as Policy);
              }}
            >
              <option value="guarded">guarded — Empirical risk-gated deferral (retains reference if tail/mean ≤ 0)</option>
              <option value="forecast_minimum">forecast_minimum — Minimizes forecast net attributed emissions</option>
              <option value="earliest">earliest — Carbon-blind earliest feasible reference placement</option>
            </select>
          </label>
        </div>
      </fieldset>

      {/* Task DAG Builder */}
      <fieldset className="wf-section">
        <div className="wf-tasks-head">
          <legend>Workflow Tasks ({tasks.length})</legend>
          <button type="button" onClick={addTask} disabled={submitting}>
            + Add task
          </button>
        </div>

        {tasks.length === 0 ? (
          <div className="empty empty-box">
            <span>No tasks in this workflow draft yet.</span>
            <button type="button" onClick={addTask} disabled={submitting}>
              + Add first task
            </button>
          </div>
        ) : (
          <div className="wf-task-list">
            {tasks.map((t, idx) => {
              const tErr = validation?.taskErrors[t.uid] ?? {};
              const candidateParents = tasks
                .filter((other) => other.uid !== t.uid && other.key.trim().length > 0)
                .map((other) => other.key.trim());

              return (
                <div key={t.uid} className="wf-task-card">
                  <div className="wf-task-top">
                    <strong>
                      Task #{idx + 1} {t.key.trim() ? `· ${t.key.trim()}` : ""}
                    </strong>
                    <button
                      type="button"
                      className="btn-ghost-xs"
                      disabled={submitting}
                      onClick={() => removeTask(t.uid)}
                    >
                      Remove
                    </button>
                  </div>

                  <div className="form-grid">
                    <label className="field">
                      <span>
                        Task Key <span className="req" aria-hidden="true">*</span>
                      </span>
                      <input
                        ref={idx === 0 ? nameInputRef : undefined}
                        type="text"
                        value={t.key}
                        disabled={submitting}
                        placeholder="e.g. extract-raw"
                        aria-invalid={Boolean(tErr.key)}
                        onChange={(e) => updateTask(t.uid, { key: e.target.value })}
                      />
                      {tErr.key && <span className="field-err">{tErr.key}</span>}
                    </label>

                    <label className="field">
                      <span>
                        Template <span className="req" aria-hidden="true">*</span>
                      </span>
                      <input
                        type="text"
                        value={t.template}
                        disabled={submitting}
                        placeholder="gzip.v1"
                        aria-invalid={Boolean(tErr.template)}
                        onChange={(e) => updateTask(t.uid, { template: e.target.value })}
                      />
                      {tErr.template && <span className="field-err">{tErr.template}</span>}
                    </label>

                    <label className="field">
                      <span>
                        Allowed Modes (comma-separated) <span className="req" aria-hidden="true">*</span>
                      </span>
                      <input
                        type="text"
                        value={t.allowedModesText}
                        disabled={submitting}
                        placeholder="gzip.single, aggregate.v1"
                        aria-invalid={Boolean(tErr.allowedModes)}
                        onChange={(e) => updateTask(t.uid, { allowedModesText: e.target.value })}
                      />
                      {tErr.allowedModes && <span className="field-err">{tErr.allowedModes}</span>}
                    </label>

                    <label className="field">
                      <span>Priority</span>
                      <select
                        value={t.priority}
                        disabled={submitting}
                        onChange={(e) => updateTask(t.uid, { priority: e.target.value as JobPriority })}
                      >
                        <option value="urgent">urgent</option>
                        <option value="standard">standard</option>
                        <option value="batch">batch</option>
                      </select>
                    </label>

                    <label className="field">
                      <span>
                        Release Time <span className="req" aria-hidden="true">*</span>
                      </span>
                      <input
                        type="datetime-local"
                        value={t.releaseLocal}
                        disabled={submitting}
                        aria-invalid={Boolean(tErr.release)}
                        onChange={(e) => updateTask(t.uid, { releaseLocal: e.target.value })}
                      />
                      {tErr.release && <span className="field-err">{tErr.release}</span>}
                    </label>

                    <label className="field">
                      <span>
                        Deadline <span className="req" aria-hidden="true">*</span>
                      </span>
                      <input
                        type="datetime-local"
                        value={t.deadlineLocal}
                        disabled={submitting}
                        aria-invalid={Boolean(tErr.deadline)}
                        onChange={(e) => updateTask(t.uid, { deadlineLocal: e.target.value })}
                      />
                      {tErr.deadline && <span className="field-err">{tErr.deadline}</span>}
                    </label>

                    <label className="field">
                      <span>
                        Max Runtime (s) <span className="req" aria-hidden="true">*</span>
                      </span>
                      <input
                        type="number"
                        min={1}
                        step={60}
                        value={t.maxRuntimeS}
                        disabled={submitting}
                        aria-invalid={Boolean(tErr.maxRuntimeS)}
                        onChange={(e) => updateTask(t.uid, { maxRuntimeS: e.target.value })}
                      />
                      {tErr.maxRuntimeS && <span className="field-err">{tErr.maxRuntimeS}</span>}
                    </label>

                    <label className="field">
                      <span>
                        Memory (MiB) <span className="req" aria-hidden="true">*</span>
                      </span>
                      <input
                        type="number"
                        min={1}
                        step={64}
                        value={t.memoryMib}
                        disabled={submitting}
                        aria-invalid={Boolean(tErr.memoryMib)}
                        onChange={(e) => updateTask(t.uid, { memoryMib: e.target.value })}
                      />
                      {tErr.memoryMib && <span className="field-err">{tErr.memoryMib}</span>}
                    </label>

                    <label className="field">
                      <span>Cores</span>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={t.cores}
                        disabled={submitting}
                        aria-invalid={Boolean(tErr.cores)}
                        onChange={(e) => updateTask(t.uid, { cores: e.target.value })}
                      />
                      {tErr.cores && <span className="field-err">{tErr.cores}</span>}
                    </label>

                    <label className="field field-wide">
                      <span>Parameters (JSON object)</span>
                      <input
                        type="text"
                        className="mono"
                        value={t.paramsText}
                        disabled={submitting}
                        placeholder='{"level": 6}'
                        aria-invalid={Boolean(tErr.params)}
                        onChange={(e) => updateTask(t.uid, { paramsText: e.target.value })}
                      />
                      {tErr.params && <span className="field-err">{tErr.params}</span>}
                    </label>
                  </div>

                  <div className="wf-parents-row">
                    <span className="sub-cell">Parent Task Dependencies:</span>
                    {candidateParents.length === 0 ? (
                      <span className="sub-cell muted-cell">
                        No other tasks in workflow (root task). Add another task to link dependencies.
                      </span>
                    ) : (
                      <div className="wf-parent-chips">
                        {candidateParents.map((pKey) => {
                          const checked = t.parents.includes(pKey);
                          return (
                            <label key={pKey} className={`parent-chip ${checked ? "active" : ""}`}>
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={submitting}
                                onChange={() => toggleParent(t.uid, pKey)}
                              />
                              <span className="mono">{pKey}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                    {tErr.parents && <span className="field-err">{tErr.parents}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </fieldset>

      <div className="form-actions">
        <button type="submit" className="primary" disabled={submitting}>
          {submitting
            ? "Submitting workflow…"
            : `Submit workflow (${tasks.length} task${tasks.length === 1 ? "" : "s"})`}
        </button>
      </div>
    </form>
  );
}
