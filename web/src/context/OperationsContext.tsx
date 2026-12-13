import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { USE_MOCK, api, subscribe } from "../api/client";
import {
  ApiRequestError,
  type DecisionDetail,
  type GridSeries,
  type OperationsSnapshot,
  type Worker,
  type WorkflowCreateResponse,
  type WorkflowJob,
  type WorkflowManifestCreate,
} from "../api/types";

export type BusyAction = "refresh" | "seed" | "reset" | null;

export interface JobCounts {
  total: number;
  pending: number;
  reserved: number;
  active: number;
  succeeded: number;
  failed: number;
}

export interface SchedulerStatusInfo {
  label: string;
  tone: "good" | "warn" | "neutral";
}

interface OperationsContextValue {
  snapshot: OperationsSnapshot | null;
  jobs: WorkflowJob[];
  workers: Worker[];
  grid: GridSeries | null;
  decision: DecisionDetail | null;
  selected: string | null;
  selectedJob: WorkflowJob | null;
  selectedSlotMs: number | null;
  loading: boolean;
  busy: BusyAction;
  cancellingId: string | null;
  error: string;
  notice: string;
  isMock: boolean;
  recentJobs: WorkflowJob[];
  jobCounts: JobCounts;
  availableZones: string[];
  schedulerStatus: SchedulerStatusInfo;
  setSelected: (jobId: string | null) => void;
  setSelectedSlotMs: (ms: number | null) => void;
  setNotice: (msg: string) => void;
  setError: (msg: string) => void;
  refresh: () => Promise<void>;
  runAction: (action: Exclude<BusyAction, null>, fn: () => Promise<unknown>, okMsg?: string) => () => Promise<void>;
  handleSelectJob: (jobId: string) => void;
  handleCancel: (jobId: string, reason: string, expectedVersion: number) => Promise<void>;
  handleCreateWorkflow: (manifest: WorkflowManifestCreate, idempotencyKey: string) => Promise<WorkflowCreateResponse>;
}

const OperationsContext = createContext<OperationsContextValue | null>(null);

export function OperationsProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<OperationsSnapshot | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedSlotMs, setSelectedSlotMs] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const snap = await api.getOperations();
      setSnapshot(snap);
      setError("");
    } catch (e) {
      setError(`Cannot calculate replay: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  // Single shared polling loop + single SSE subscription across the entire application.
  useEffect(() => {
    refresh();
    // Replay is recalculated only when the workspace changes.
    const unsub = subscribe(() => {
      refresh();
    });
    return () => {
      unsub();
    };
  }, [refresh]);

  const runAction = useCallback(
    (action: Exclude<BusyAction, null>, fn: () => Promise<unknown>, okMsg?: string) => async () => {
      setBusy(action);
      setNotice("");
      try {
        await fn();
        await refresh();
        if (okMsg) setNotice(okMsg);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(null);
      }
    },
    [refresh]
  );

  const handleCancel = useCallback(
    async (jobId: string, reason: string, expectedVersion: number) => {
      setCancellingId(jobId);
      setNotice("");
      setError("");
      try {
        const res = await api.cancelJob(jobId, {
          reason: reason.trim() || "Operator cancelled",
          expected_version: expectedVersion,
        });
        await refresh();
        setNotice(
          res.cancel_pending
            ? `Cancellation requested for ${jobId} (state: ${res.state}, cancel_pending, v${res.version}).`
            : `Job ${jobId} confirmed ${res.state} (v${res.version}).`
        );
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 409) {
          const msg = `Stale version conflict (${err.code}): ${err.message}${
            err.current_version != null ? ` Latest version is v${err.current_version}.` : ""
          }`;
          setError(msg);
          await refresh();
        } else {
          setError((err as Error).message);
        }
        throw err;
      } finally {
        setCancellingId(null);
      }
    },
    [refresh]
  );

  const handleCreateWorkflow = useCallback(
    async (manifest: WorkflowManifestCreate, idempotencyKey: string): Promise<WorkflowCreateResponse> => {
      const res = await api.submitWorkflow(manifest, idempotencyKey);
      await refresh();
      const firstId = Object.values(res.task_ids)[0];
      if (firstId) setSelected(firstId);
      setNotice(res.state==="admitted"?`${manifest.name??"Workflow"} created · all workloads reserved.`:`${manifest.name??"Workflow"} added · some workloads could not be reserved. Review capacity and deadlines.`);
      return res;
    },
    [refresh]
  );

  const jobs = snapshot?.jobs ?? [];
  const workers = snapshot?.workers ?? [];
  const grid = snapshot?.grid ?? null;
  const decision = snapshot?.decision ?? null;

  const handleSelectJob = useCallback(
    (jobId: string) => {
      setSelected(jobId);
      const placement = decision?.selected_plan?.find((p) => p.job_id === jobId);
      if (placement) setSelectedSlotMs(placement.start_ms);
    },
    [decision]
  );

  const recentJobs = useMemo(
    () =>
      [...jobs].sort(
        (a, b) =>
          new Date(b.created_at ?? b.release).getTime() - new Date(a.created_at ?? a.release).getTime()
      ),
    [jobs]
  );

  const jobCounts = useMemo<JobCounts>(
    () => ({
      total: jobs.length,
      pending: jobs.filter((j) => ["submitted", "admitted", "unresolved"].includes(j.state)).length,
      reserved: jobs.filter((j) => ["reserved", "leased"].includes(j.state)).length,
      active: jobs.filter((j) => ["running", "validating"].includes(j.state)).length,
      succeeded: jobs.filter((j) => j.state === "succeeded").length,
      failed: jobs.filter((j) => ["failed", "declined"].includes(j.state)).length,
    }),
    [jobs]
  );

  const availableZones = useMemo(() => {
    const set = new Set<string>(["GB"]);
    if (snapshot?.zone) set.add(snapshot.zone);
    workers.forEach((w) => set.add(w.zone));
    jobs.forEach((j) => set.add(j.zone));
    return Array.from(set);
  }, [snapshot?.zone, workers, jobs]);

  const selectedJob = useMemo(
    () => (selected ? jobs.find((j) => j.job_id === selected) ?? null : null),
    [jobs, selected]
  );

  const issueCount = decision?.verification.issues.length ?? 0;
  const placedCount = decision?.selected_plan?.length ?? 0;

  const schedulerStatus = useMemo<SchedulerStatusInfo>(() => {
    if (loading && !snapshot) return { label: "Syncing", tone: "neutral" };
    if (snapshot?.coverage?.state === "idle") return { label: "Idle", tone: "neutral" };
    if (snapshot?.coverage?.unresolved) return { label: `${snapshot.coverage.reserved}/${snapshot.coverage.active} reserved`, tone: "warn" };
    if (issueCount > 0 || (decision && !decision.verification.passed)) {
      return { label: "Verification issue", tone: "warn" };
    }
    if (decision && placedCount > 0) return { label: `${decision.policy} · ${decision.status}`, tone: "good" };
    if (jobCounts.pending > 0) return { label: "Pending admission", tone: "warn" };
    return { label: "Idle", tone: "neutral" };
  }, [loading, snapshot, issueCount, decision, placedCount, jobCounts.pending]);

  const value: OperationsContextValue = {
    snapshot,
    jobs,
    workers,
    grid,
    decision,
    selected,
    selectedJob,
    selectedSlotMs,
    loading,
    busy,
    cancellingId,
    error,
    notice,
    isMock: USE_MOCK,
    recentJobs,
    jobCounts,
    availableZones,
    schedulerStatus,
    setSelected,
    setSelectedSlotMs,
    setNotice,
    setError,
    refresh,
    runAction,
    handleSelectJob,
    handleCancel,
    handleCreateWorkflow,
  };

  return <OperationsContext.Provider value={value}>{children}</OperationsContext.Provider>;
}

export function useOperations(): OperationsContextValue {
  const ctx = useContext(OperationsContext);
  if (!ctx) throw new Error("useOperations must be used inside OperationsProvider");
  return ctx;
}
