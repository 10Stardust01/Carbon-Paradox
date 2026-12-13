// Aligned to docs/contracts/interfaces.md (v1) and feature/scheduling-engine/src/carbon/engine/models.py.

export type Policy = "earliest" | "forecast_minimum" | "guarded";

export type JobPriority = "urgent" | "standard" | "batch";

export type JobState =
  | "submitted"
  | "admitted"
  | "declined"
  | "unresolved"
  | "reserved"
  | "leased"
  | "running"
  | "validating"
  | "succeeded"
  | "failed"
  | "cancelled";

export type WorkerState =
  | "registering"
  | "available"
  | "leased"
  | "busy"
  | "suspect"
  | "quarantined"
  | "offline";

export interface ApiErrorBody {
  code: string;
  message: string;
  field?: string | null;
  entity_id?: string | null;
  retryable?: boolean;
  current_version?: number | null;
}

export class ApiRequestError extends Error {
  status: number;
  code: string;
  field?: string | null;
  entity_id?: string | null;
  retryable?: boolean;
  current_version?: number | null;

  constructor(status: number, body: Partial<ApiErrorBody> | null, fallbackMessage: string) {
    super(body?.message ?? fallbackMessage);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = body?.code ?? `HTTP_${status}`;
    this.field = body?.field ?? null;
    this.entity_id = body?.entity_id ?? null;
    this.retryable = body?.retryable ?? false;
    this.current_version = body?.current_version ?? null;
  }
}

export interface WorkflowTaskCreate {
  key: string;
  display_name?: string;
  template: string;
  inputs: string[];
  params: Record<string, unknown>;
  release: string; // RFC3339 UTC Z
  deadline: string; // RFC3339 UTC Z
  priority: JobPriority;
  parents: string[];
  allowed_modes: string[];
  max_runtime_s: number;
  memory_mib: number;
  cores?: number;
}

export interface WorkflowManifestCreate {
  schema_version: 1;
  name?: string;
  zone: string;
  policy: Policy;
  tasks: WorkflowTaskCreate[];
}

export interface WorkflowCreateResponse {
  workflow_id: string;
  task_ids: Record<string, string>;
  status_url: string;
  state?: "pending" | "admitted" | "unresolved" | "infeasible";
}

export interface WorkflowJob {
  job_id: string;
  workflow_id: string;
  workflow_name?: string;
  display_name?: string;
  submitted_release?: string;
  submitted_deadline?: string;
  energy_kwh?: number;
  key: string;
  template: string;
  zone: string;
  policy: Policy;
  priority: JobPriority;
  state: JobState;
  cancel_pending?: boolean;
  threatened_deadline?: boolean;
  release: string; // RFC3339 UTC Z
  deadline: string; // RFC3339 UTC Z
  created_at?: string;
  parents: string[];
  allowed_modes: string[];
  max_runtime_s: number;
  cores: number;
  memory_mib: number;
  version: number;
  worker_id: string | null;
  mode_id: string | null;
  attempt_id?: string | null;
  generation?: number;
  output_digests?: string[];
  reason?: string | null;
}

export interface WorkflowDetail {
  workflow_id: string;
  zone: string;
  policy: Policy;
  admission_status: string;
  reason?: string | null;
  tasks: WorkflowJob[];
}

export interface CancelJobRequest {
  reason: string;
  expected_version: number;
  idempotency_key?: string;
}

export interface CancelJobResponse {
  job_id: string;
  state: JobState;
  cancel_pending: boolean;
  version: number;
  reason: string | null;
}

export interface WorkerProfile {
  mode_id: string;
  version: string;
  duration_ms: number;
  cores: number;
  memory_mib: number;
  energy_kwh: number | null;
}

export interface Worker {
  worker_id: string;
  name: string;
  zone: string;
  online: boolean;
  state: WorkerState;
  cores_total: number;
  cores_reserved: number;
  memory_total_mib: number;
  memory_reserved_mib: number;
  heartbeat_age_s: number | null;
  mode_ids: string[];
  profiles: WorkerProfile[];
}

export interface GridSlot {
  start_ms: number;
  end_ms: number;
  intensity: number | null;
  lower?: number | null;
  upper?: number | null;
  is_observed?: boolean;
  retrospective?: number | null;
}

export interface GridSeries {
  zone: string;
  capture_id: string | null;
  observed_at: string | null;
  observed_ms: number | null;
  unit: string;
  quality: "ok" | "stale" | "unavailable" | "partial";
  slots: GridSlot[];
}

export interface Placement {
  job_id: string;
  worker_id: string;
  mode_id: string;
  start_ms: number;
  end_ms: number;
  cores: number;
  memory_mib: number;
  profile_version: string;
  expected_emissions_g?: number | null;
  reference_emissions_g?: number | null;
}

export interface VerificationIssue {
  code: string;
  entity_id: string;
}

export interface Verification {
  passed: boolean;
  issues: VerificationIssue[];
}

export interface DecisionDetail {
  decision_id: string;
  epoch_id: string;
  op_version: number;
  namespace: string;
  zone: string;
  policy: Policy;
  status: string;
  method: string;
  optimal: boolean;
  reason: string;
  capture_id: string | null;
  created_at: string;
  reference_plan: Placement[] | null;
  literal_plan: Placement[] | null;
  proposed_plan: Placement[] | null;
  selected_plan: Placement[] | null;
  reference_grams: number | null;
  literal_grams: number | null;
  selected_grams: number | null;
  saved_grams: number | null;
  saved_pct: number | null;
  verification: Verification;
  authorized?: boolean | null;
  gains_g?: number[];
  mean_g?: number | null;
  lower_decile_g?: number | null;
  modeled_change_cost_g?: number | null;
}

export interface AdmissionBlocker {code:string;proof:string;job_id:string;worker_id?:string|null;required?:number|null;available?:number|null;unit?:string|null;blocking_ids:string[];actions:string[];phase:string}
export interface WorkflowAdmission {workflow_id:string;state:string;strategy:string;engine_code:string;atomic:boolean;task_ids:string[];blockers:AdmissionBlocker[]}
export interface OperationsSnapshot {
  schema_version?:number;
  mode?:string;
  coverage?:{active:number;reserved:number;unresolved:number;cancelled:number;state:string};
  admissions?:WorkflowAdmission[];
  checks?:{scope:string;expected_ids:string[];checked:number;passed:boolean|null;issues:VerificationIssue[]};
  selection?:{disposition:string;cohort_size:number;reason:string;policy:Policy};
  epoch_id: string;
  op_version: number;
  event_cursor: number;
  namespace: string;
  zone: string;
  now_ms: number;
  jobs: WorkflowJob[];
  workers: Worker[];
  grid: GridSeries;
  decision: DecisionDetail | null;
  case?: number;
  case_count?: number;
  authorization_days?: number;
  fit_days?: number;
  comparison?: {policy:string;retrospective_g:number;forecast_g:number;saved_g:number;mean_wait_min:number}[];
}

export interface SseEvent {
  v: number;
  seq: number;
  namespace: string;
  type: string;
  at: string;
  aggregate_id: string;
  aggregate_version: number;
  correlation_id?: string;
  payload: Record<string, unknown>;
}

export interface Api {
  getOperations(params?: { zone?: string; worker?: string; status?: string }): Promise<OperationsSnapshot>;
  submitWorkflow(manifest: WorkflowManifestCreate, idempotencyKey?: string): Promise<WorkflowCreateResponse>;
  getWorkflow(workflowId: string): Promise<WorkflowDetail>;
  cancelJob(jobId: string, body: CancelJobRequest): Promise<CancelJobResponse>;
  getDecision(decisionId: string): Promise<DecisionDetail>;
  getWorkers(params?: { zone?: string; online?: boolean }): Promise<Worker[]>;
  getGrid(params?: { zone?: string }): Promise<GridSeries>;
  seedMockDemo?: () => Promise<void>;
  resetMock?: () => Promise<void>;
}
