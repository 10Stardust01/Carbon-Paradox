import {
  ApiRequestError,
  type Api,
  type CancelJobRequest,
  type CancelJobResponse,
  type DecisionDetail,
  type GridSeries,
  type OperationsSnapshot,
  type SseEvent,
  type Worker,
  type WorkflowCreateResponse,
  type WorkflowDetail,
  type WorkflowManifestCreate,
} from "./types";

const BASE = import.meta.env.VITE_API_URL ?? "/api";

const SSE_EVENT_TYPES = [
  "plan.committed",
  "workflow.admission",
  "worker.changed",
  "grid.captured",
  "attempt.changed",
  "attempt.sampled",
  "output.validated",
  "deadline.risk",
  "decision.settled",
  "replay.progress",
];

function qs(params?: Record<string, string | boolean | undefined>): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string> | undefined),
  };
  const res = await fetch(`${BASE}${path}`, { ...init, headers });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiRequestError(res.status, body, `HTTP ${res.status}`);
  }
  return body as T;
}

export const realApi: Api = {
  getOperations: (params) => req<OperationsSnapshot>(`/v1/operations${qs(params)}`),
  submitWorkflow: (manifest: WorkflowManifestCreate, idempotencyKey?: string) =>
    req<WorkflowCreateResponse>("/v1/workflows", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey ?? crypto.randomUUID() },
      body: JSON.stringify(manifest),
    }),
  getWorkflow: (workflowId: string) => req<WorkflowDetail>(`/v1/workflows/${encodeURIComponent(workflowId)}`),
  cancelJob: (jobId: string, body: CancelJobRequest) =>
    req<CancelJobResponse>(`/v1/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: "POST",
      headers: { "Idempotency-Key": body.idempotency_key ?? crypto.randomUUID() },
      body: JSON.stringify({
        reason: body.reason,
        expected_version: body.expected_version,
      }),
    }),
  getDecision: (decisionId: string) =>
    req<DecisionDetail>(`/v1/decisions/${encodeURIComponent(decisionId)}`),
  getWorkers: (params) => req<Worker[]>(`/v1/workers${qs(params)}`),
  getGrid: (params) => req<GridSeries>(`/v1/grid${qs(params)}`),
};

/** Live updates via Server-Sent Events (GET /v1/events), deduplicated by global seq. */
export function connectEvents(onEvent: (ev?: SseEvent) => void, afterCursor?: number): () => void {
  const url = `${BASE}/v1/events${afterCursor !== undefined ? `?after=${afterCursor}` : ""}`;
  const es = new EventSource(url);
  let lastSeq = afterCursor ?? -1;

  const handle = (raw: MessageEvent) => {
    try {
      const parsed = JSON.parse(raw.data) as SseEvent;
      if (typeof parsed.seq === "number") {
        if (parsed.seq <= lastSeq) return;
        lastSeq = parsed.seq;
      }
      onEvent(parsed);
    } catch {
      onEvent();
    }
  };

  es.onmessage = handle;
  for (const type of SSE_EVENT_TYPES) {
    es.addEventListener(type, handle as EventListener);
  }

  return () => {
    es.close();
  };
}
