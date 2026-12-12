// Contract-shaped v1 mock backend aligned to docs/contracts/interfaces.md & feature/scheduling-engine.
import {
  ApiRequestError,
  type Api,
  type CancelJobRequest,
  type CancelJobResponse,
  type DecisionDetail,
  type GridSeries,
  type GridSlot,
  type OperationsSnapshot,
  type Placement,
  type SseEvent,
  type Worker,
  type WorkflowCreateResponse,
  type WorkflowDetail,
  type WorkflowJob,
  type WorkflowManifestCreate,
} from "./types";

const SLOT_MS = 30 * 60_000;
const floorSlot = (t: number) => Math.floor(t / SLOT_MS) * SLOT_MS;
const iso = (t: number) => new Date(t).toISOString();
const wait = <T,>(v: T, ms = 120) => new Promise<T>((r) => setTimeout(() => r(v), ms));

const listeners = new Set<(ev: SseEvent) => void>();
let seqCounter = 1;
let epochCounter = 1;
let opVersion = 1;

export function subscribeMockEvents(cb: (ev: SseEvent) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function emitEvent(type: string, aggregateId: string, payload: Record<string, unknown>, correlationId?: string) {
  const ev: SseEvent = {
    v: 1,
    seq: seqCounter++,
    namespace: "live-mock",
    type,
    at: iso(Date.now()),
    aggregate_id: aggregateId,
    aggregate_version: opVersion,
    correlation_id: correlationId,
    payload,
  };
  listeners.forEach((cb) => cb(ev));
}

function intensityAt(t: number): number {
  const d = new Date(t);
  const h = d.getUTCHours() + d.getUTCMinutes() / 60;
  return (
    Math.round(
      Math.max(
        85,
        395 + 145 * Math.cos((2 * Math.PI * (h - 19)) / 24) + 22 * Math.sin((2 * Math.PI * h) / 6)
      ) * 10
    ) / 10
  );
}

function buildGrid(zone = "IN-KA", hours = 48): GridSeries {
  const now = Date.now();
  const start = floorSlot(now);
  const n = hours * 2;
  const slots: GridSlot[] = Array.from({ length: n }, (_, i) => {
    const s = start + i * SLOT_MS;
    const v = intensityAt(s);
    const u = 0.05 + 0.14 * (i / n);
    return {
      start_ms: s,
      end_ms: s + SLOT_MS,
      intensity: v,
      lower: +(v * (1 - u)).toFixed(1),
      upper: +(v * (1 + u)).toFixed(1),
      is_observed: i === 0,
    };
  });
  return {
    zone,
    capture_id: `mock-${zone.toLowerCase()}:${Math.floor(start / 1000)}`,
    observed_at: iso(now),
    observed_ms: now,
    unit: "gCO2/kWh",
    quality: "ok",
    slots,
  };
}

const baseWorkers: Worker[] = [
  {
    worker_id: "w-1",
    name: "worker-ka-01",
    zone: "IN-KA",
    online: true,
    state: "busy",
    cores_total: 8,
    cores_reserved: 4,
    memory_total_mib: 16384,
    memory_reserved_mib: 6144,
    heartbeat_age_s: 3,
    mode_ids: ["gzip.single", "aggregate.v1", "metrics.v1"],
    profiles: [
      { mode_id: "gzip.single", version: "p1", duration_ms: 3_600_000, cores: 2, memory_mib: 1024, energy_kwh: 0.45 },
      { mode_id: "aggregate.v1", version: "p1", duration_ms: 5_400_000, cores: 4, memory_mib: 4096, energy_kwh: 1.2 },
      { mode_id: "metrics.v1", version: "p2", duration_ms: 3_600_000, cores: 4, memory_mib: 6144, energy_kwh: 1.1 },
    ],
  },
  {
    worker_id: "w-2",
    name: "worker-ka-02",
    zone: "IN-KA",
    online: true,
    state: "available",
    cores_total: 8,
    cores_reserved: 0,
    memory_total_mib: 32768,
    memory_reserved_mib: 0,
    heartbeat_age_s: 4,
    mode_ids: ["gzip.single", "train.v1", "aggregate.v1"],
    profiles: [
      { mode_id: "gzip.single", version: "p1", duration_ms: 3_600_000, cores: 2, memory_mib: 1024, energy_kwh: 0.42 },
      { mode_id: "train.v1", version: "p3", duration_ms: 7_200_000, cores: 6, memory_mib: 16384, energy_kwh: 4.8 },
    ],
  },
  {
    worker_id: "w-3",
    name: "worker-ka-03",
    zone: "IN-KA",
    online: true,
    state: "leased",
    cores_total: 4,
    cores_reserved: 2,
    memory_total_mib: 8192,
    memory_reserved_mib: 2048,
    heartbeat_age_s: 5,
    mode_ids: ["gzip.single", "digest.v1"],
    profiles: [
      { mode_id: "gzip.single", version: "p1", duration_ms: 2_700_000, cores: 2, memory_mib: 512, energy_kwh: 0.35 },
      { mode_id: "digest.v1", version: "p1", duration_ms: 1_800_000, cores: 2, memory_mib: 2048, energy_kwh: 0.28 },
    ],
  },
  {
    worker_id: "w-4",
    name: "worker-ka-04",
    zone: "IN-KA",
    online: false,
    state: "suspect",
    cores_total: 4,
    cores_reserved: 0,
    memory_total_mib: 8192,
    memory_reserved_mib: 0,
    heartbeat_age_s: 47,
    mode_ids: ["gzip.single"],
    profiles: [],
  },
];

let jobs: WorkflowJob[] = [];
let workers: Worker[] = structuredClone(baseWorkers);
let currentDecision: DecisionDetail | null = null;
let activePolicy: DecisionDetail["policy"] = "guarded";
const idempotencyCache = new Map<string, { bodyHash: string; response: unknown }>();

function slotAvgIntensity(slots: GridSlot[], startMs: number, endMs: number): number {
  let weighted = 0;
  let covered = 0;
  for (const s of slots) {
    const dt = Math.max(0, Math.min(endMs, s.end_ms) - Math.max(startMs, s.start_ms));
    if (dt > 0 && s.intensity !== null) {
      covered += dt;
      weighted += s.intensity * dt;
    }
  }
  if (covered <= 0) return 380;
  return weighted / covered;
}

function recomputeDecision(grid: GridSeries, policy: DecisionDetail["policy"] = activePolicy): DecisionDetail | null {
  const schedulable = jobs.filter(
    (j) =>
      j.zone === grid.zone &&
      ["admitted", "reserved", "leased", "running", "validating"].includes(j.state)
  );
  if (!schedulable.length) {
    currentDecision = null;
    return null;
  }

  const slots = grid.slots;
  const nowSlot = floorSlot(Date.now()) + SLOT_MS;
  const onlineWorkers = workers.filter((w) => w.online);
  const referencePlan: Placement[] = [];
  const literalPlan: Placement[] = [];
  const proposedPlan: Placement[] = [];

  schedulable.forEach((job, idx) => {
    const durMs = Math.max(15 * 60_000, job.max_runtime_s * 1000);
    const worker =
      (job.worker_id ? onlineWorkers.find((w) => w.worker_id === job.worker_id) : undefined) ??
      onlineWorkers[idx % Math.max(1, onlineWorkers.length)];
    if (!worker) return;

    const releaseMs = Math.max(nowSlot, new Date(job.release).getTime());
    const deadlineMs = new Date(job.deadline).getTime();
    const refStart = releaseMs;
    const refEnd = refStart + durMs;
    const energyKwh = (job.cores * 0.25 + job.memory_mib / 8192) * (durMs / 3_600_000);
    const modeId = job.mode_id ?? job.allowed_modes[0] ?? "gzip.single";

    const refGrams = +(energyKwh * slotAvgIntensity(slots, refStart, refEnd)).toFixed(1);
    const refPlacement: Placement = {
      job_id: job.job_id,
      worker_id: worker.worker_id,
      mode_id: modeId,
      start_ms: refStart,
      end_ms: refEnd,
      cores: job.cores,
      memory_mib: job.memory_mib,
      profile_version: "p1",
      expected_emissions_g: refGrams,
      reference_emissions_g: refGrams,
    };
    referencePlan.push(refPlacement);

    let bestStart = refStart;
    let bestGrams = refGrams;
    if (job.state === "admitted" || job.state === "reserved") {
      for (const s of slots) {
        if (s.start_ms < releaseMs) continue;
        if (s.start_ms + durMs > deadlineMs) break;
        const g = +(energyKwh * slotAvgIntensity(slots, s.start_ms, s.start_ms + durMs)).toFixed(1);
        if (g < bestGrams) {
          bestGrams = g;
          bestStart = s.start_ms;
        }
      }
    }

    const literalPlacement: Placement = {
      job_id: job.job_id,
      worker_id: worker.worker_id,
      mode_id: modeId,
      start_ms: bestStart,
      end_ms: bestStart + durMs,
      cores: job.cores,
      memory_mib: job.memory_mib,
      profile_version: "p1",
      expected_emissions_g: bestGrams,
      reference_emissions_g: refGrams,
    };
    literalPlan.push(literalPlacement);

    // Proposed plan models change-cost awareness: keep reference if gross gain < 10g overhead
    const keepRefForCost = bestStart !== refStart && refGrams - bestGrams < 10;
    const proposedPlacement = keepRefForCost ? refPlacement : literalPlacement;
    proposedPlan.push(proposedPlacement);

    job.worker_id = worker.worker_id;
    job.mode_id = modeId;
    if (job.state === "admitted") job.state = "reserved";
  });

  const sumExpected = (plan: Placement[]) =>
    +plan.reduce((a, p) => a + (p.expected_emissions_g ?? 0), 0).toFixed(1);

  const refTotal = +referencePlan.reduce((a, p) => a + (p.reference_emissions_g ?? 0), 0).toFixed(1);
  const literalTotal = sumExpected(literalPlan);

  const selectedPlan =
    policy === "earliest"
      ? referencePlan
      : policy === "forecast_minimum"
        ? literalPlan
        : proposedPlan;

  const selTotal = sumExpected(selectedPlan);
  const saved = +(refTotal - selTotal).toFixed(1);
  const savedPct = refTotal > 0 ? +((saved / refTotal) * 100).toFixed(1) : 0;

  const infeasibleIssues = jobs
    .filter((j) => j.state === "declined" || j.state === "unresolved")
    .map((j) => ({
      code: j.reason ?? (j.state === "declined" ? "CAPACITY_UNAVAILABLE" : "DEPENDENCY_UNRESOLVED"),
      entity_id: j.job_id,
    }));

  const isGuarded = policy === "guarded";
  const isEarliest = policy === "earliest";
  const gains = isGuarded ? [12.4, 18.2, 9.5, 21.0, 14.8] : undefined;
  const meanG = isGuarded ? +(gains!.reduce((a, b) => a + b, 0) / gains!.length).toFixed(1) : null;

  const decision: DecisionDetail = {
    decision_id: `dec-${epochCounter}`,
    epoch_id: `epoch-${epochCounter}`,
    op_version: opVersion,
    namespace: "live-mock",
    zone: grid.zone,
    policy,
    status: isEarliest
      ? "reference_policy"
      : isGuarded
        ? "guarded_authorized"
        : "literal_feasible",
    method: isEarliest ? "edf-insertion" : "bounded-joint-enumeration",
    optimal: false,
    reason: isEarliest
      ? "REFERENCE_POLICY"
      : isGuarded
        ? "EMPIRICAL_GATE_PASSED"
        : "CANDIDATE_SET_EXHAUSTED",
    capture_id: grid.capture_id,
    created_at: iso(Date.now()),
    reference_plan: referencePlan,
    literal_plan: isEarliest ? null : literalPlan,
    proposed_plan: isEarliest ? null : proposedPlan,
    selected_plan: selectedPlan,
    reference_grams: refTotal,
    literal_grams: isEarliest ? null : literalTotal,
    selected_grams: selTotal,
    saved_grams: saved,
    saved_pct: savedPct,
    verification: {
      passed: infeasibleIssues.length === 0,
      issues: infeasibleIssues,
    },
    authorized: isGuarded ? true : null,
    gains_g: gains,
    mean_g: meanG,
    lower_decile_g: isGuarded ? 9.5 : null,
    modeled_change_cost_g: isGuarded ? 10.0 : null,
  };
  currentDecision = decision;
  return decision;
}

function seedFixtures(): void {
  const now = floorSlot(Date.now());
  const H = 3_600_000;
  workers = structuredClone(baseWorkers);
  activePolicy = "guarded";
  epochCounter += 1;
  opVersion += 1;

  jobs = [
    {
      job_id: "job-01-extract",
      workflow_id: "wf-etl-03",
      workflow_name: "Nightly Warehouse ETL",
      key: "extract-raw",
      template: "gzip.v1",
      zone: "IN-KA",
      policy: "guarded",
      priority: "standard",
      state: "succeeded",
      release: iso(now - 3 * H),
      deadline: iso(now + 2 * H),
      created_at: iso(now - 4 * H),
      parents: [],
      allowed_modes: ["gzip.single"],
      max_runtime_s: 3600,
      cores: 2,
      memory_mib: 1024,
      version: 4,
      worker_id: "w-1",
      mode_id: "gzip.single",
      attempt_id: "att-101",
      generation: 1,
      output_digests: ["sha256:9f86d081884c7d659a2feaa0c55ad015"],
    },
    {
      job_id: "job-02-digest",
      workflow_id: "wf-etl-03",
      workflow_name: "Nightly Warehouse ETL",
      key: "validate-digest",
      template: "digest.v1",
      zone: "IN-KA",
      policy: "guarded",
      priority: "standard",
      state: "validating",
      release: iso(now),
      deadline: iso(now + 6 * H),
      created_at: iso(now - 2 * H),
      parents: ["extract-raw"],
      allowed_modes: ["digest.v1"],
      max_runtime_s: 1800,
      cores: 2,
      memory_mib: 2048,
      version: 3,
      worker_id: "w-3",
      mode_id: "digest.v1",
      attempt_id: "att-102",
      generation: 1,
    },
    {
      job_id: "job-03-metrics",
      workflow_id: "wf-urgent-02",
      workflow_name: "Grid Telemetry Rollup",
      key: "metrics-rollup",
      template: "metrics.v1",
      zone: "IN-KA",
      policy: "earliest",
      priority: "urgent",
      state: "running",
      release: iso(now),
      deadline: iso(now + 4 * H),
      created_at: iso(now - H),
      parents: [],
      allowed_modes: ["metrics.v1"],
      max_runtime_s: 3600,
      cores: 4,
      memory_mib: 6144,
      version: 3,
      worker_id: "w-1",
      mode_id: "metrics.v1",
      attempt_id: "att-103",
      generation: 1,
    },
    {
      job_id: "job-04-alert",
      workflow_id: "wf-urgent-02",
      workflow_name: "Grid Telemetry Rollup",
      key: "alert-sync",
      template: "gzip.v1",
      zone: "IN-KA",
      policy: "earliest",
      priority: "urgent",
      state: "leased",
      release: iso(now + H),
      deadline: iso(now + 5 * H),
      created_at: iso(now - H),
      parents: ["metrics-rollup"],
      allowed_modes: ["gzip.single"],
      max_runtime_s: 2700,
      cores: 2,
      memory_mib: 1024,
      version: 2,
      worker_id: "w-3",
      mode_id: "gzip.single",
      attempt_id: "att-104",
      generation: 1,
    },
    {
      job_id: "job-05-clean",
      workflow_id: "wf-nightly-01",
      workflow_name: "Carbon Ledger Compaction",
      key: "clean-records",
      template: "aggregate.v1",
      zone: "IN-KA",
      policy: "guarded",
      priority: "standard",
      state: "reserved",
      release: iso(now + H),
      deadline: iso(now + 18 * H),
      created_at: iso(now - 30 * 60_000),
      parents: [],
      allowed_modes: ["aggregate.v1", "gzip.single"],
      max_runtime_s: 5400,
      cores: 4,
      memory_mib: 4096,
      version: 2,
      worker_id: "w-2",
      mode_id: "aggregate.v1",
    },
    {
      job_id: "job-06-train",
      workflow_id: "wf-nightly-01",
      workflow_name: "Carbon Ledger Compaction",
      key: "forecast-retrain",
      template: "train.v1",
      zone: "IN-KA",
      policy: "forecast_minimum",
      priority: "batch",
      state: "admitted",
      release: iso(now + H),
      deadline: iso(now + 28 * H),
      created_at: iso(now - 25 * 60_000),
      parents: [],
      allowed_modes: ["train.v1"],
      max_runtime_s: 7200,
      cores: 6,
      memory_mib: 16384,
      version: 1,
      worker_id: null,
      mode_id: null,
    },
    {
      job_id: "job-07-archive",
      workflow_id: "wf-nightly-01",
      workflow_name: "Carbon Ledger Compaction",
      key: "archive-bundle",
      template: "gzip.v1",
      zone: "IN-KA",
      policy: "guarded",
      priority: "batch",
      state: "unresolved",
      release: iso(now + 2 * H),
      deadline: iso(now + 30 * H),
      created_at: iso(now - 20 * 60_000),
      parents: ["clean-records"],
      allowed_modes: ["gzip.single"],
      max_runtime_s: 3600,
      cores: 2,
      memory_mib: 1024,
      version: 1,
      worker_id: null,
      mode_id: null,
      reason: "AWAITING_PARENT_OUTPUT",
    },
    {
      job_id: "job-08-ingest",
      workflow_id: "wf-batch-04",
      workflow_name: "Partner Archive Ingest",
      key: "ingest-chunks",
      template: "gzip.v1",
      zone: "GB",
      policy: "guarded",
      priority: "batch",
      state: "submitted",
      release: iso(now + H),
      deadline: iso(now + 20 * H),
      created_at: iso(now - 10 * 60_000),
      parents: [],
      allowed_modes: ["gzip.single"],
      max_runtime_s: 3600,
      cores: 2,
      memory_mib: 1024,
      version: 1,
      worker_id: null,
      mode_id: null,
    },
    {
      job_id: "job-12-admitted",
      workflow_id: "wf-batch-04",
      workflow_name: "Partner Archive Ingest",
      key: "verify-gb-manifest",
      template: "digest.v1",
      zone: "GB",
      policy: "guarded",
      priority: "standard",
      state: "admitted",
      release: iso(now + H),
      deadline: iso(now + 16 * H),
      created_at: iso(now - 12 * 60_000),
      parents: [],
      allowed_modes: ["digest.v1"],
      max_runtime_s: 1800,
      cores: 2,
      memory_mib: 2048,
      version: 1,
      worker_id: null,
      mode_id: null,
    },
    {
      job_id: "job-09-oversize",
      workflow_id: "wf-heavy-05",
      workflow_name: "Oversize Memory Benchmark",
      key: "full-matrix",
      template: "train.v1",
      zone: "IN-KA",
      policy: "guarded",
      priority: "batch",
      state: "declined",
      release: iso(now),
      deadline: iso(now + 4 * H),
      created_at: iso(now - 50 * 60_000),
      parents: [],
      allowed_modes: ["train.v1"],
      max_runtime_s: 7200,
      cores: 16,
      memory_mib: 65536,
      version: 1,
      worker_id: null,
      mode_id: null,
      reason: "NO_ELIGIBLE_WORKER_CAPACITY",
    },
    {
      job_id: "job-10-legacy",
      workflow_id: "wf-etl-03",
      workflow_name: "Nightly Warehouse ETL",
      key: "legacy-export",
      template: "aggregate.v1",
      zone: "IN-KA",
      policy: "earliest",
      priority: "batch",
      state: "failed",
      release: iso(now - 5 * H),
      deadline: iso(now - H),
      created_at: iso(now - 6 * H),
      parents: [],
      allowed_modes: ["aggregate.v1"],
      max_runtime_s: 3600,
      cores: 4,
      memory_mib: 4096,
      version: 3,
      worker_id: "w-2",
      mode_id: "aggregate.v1",
      attempt_id: "att-099",
      generation: 1,
      reason: "EXIT_CODE_1",
    },
    {
      job_id: "job-11-cancelled",
      workflow_id: "wf-old-00",
      workflow_name: "Superseded Forecast Run",
      key: "stale-export",
      template: "gzip.v1",
      zone: "IN-KA",
      policy: "guarded",
      priority: "standard",
      state: "cancelled",
      release: iso(now - 2 * H),
      deadline: iso(now + 8 * H),
      created_at: iso(now - 3 * H),
      parents: [],
      allowed_modes: ["gzip.single"],
      max_runtime_s: 1800,
      cores: 1,
      memory_mib: 512,
      version: 2,
      worker_id: null,
      mode_id: null,
      reason: "Operator cancelled superseded workflow",
    },
  ];

  const grid = buildGrid("IN-KA");
  recomputeDecision(grid);
  emitEvent("plan.committed", `epoch-${epochCounter}`, {
    decision_id: currentDecision?.decision_id,
    reason: "mock_demo_seed",
  });
}

export const mockApi: Api = {
  getOperations: async (params) => {
    const zone = params?.zone || "IN-KA";
    const grid = buildGrid(zone);
    const filteredJobs = jobs.filter((j) => {
      if (params?.zone && j.zone !== params.zone) return false;
      if (params?.worker && j.worker_id !== params.worker) return false;
      if (params?.status && j.state !== params.status) return false;
      return true;
    });
    const snapshot: OperationsSnapshot = {
      epoch_id: `epoch-${epochCounter}`,
      op_version: opVersion,
      event_cursor: seqCounter - 1,
      namespace: "live-mock",
      zone,
      now_ms: Date.now(),
      jobs: structuredClone(filteredJobs),
      workers: structuredClone(workers),
      grid,
      decision: currentDecision ? structuredClone(currentDecision) : null,
    };
    return wait(snapshot);
  },

  submitWorkflow: async (manifest: WorkflowManifestCreate, idempotencyKey?: string) => {
    const key = idempotencyKey ?? "";
    const bodyHash = JSON.stringify(manifest);
    if (key && idempotencyCache.has(key)) {
      const cached = idempotencyCache.get(key)!;
      if (cached.bodyHash !== bodyHash) {
        throw new ApiRequestError(
          409,
          { code: "IDEMPOTENCY_CONFLICT", message: "Idempotency-Key reused with altered manifest." },
          "Idempotency conflict"
        );
      }
      return wait(cached.response as WorkflowCreateResponse);
    }

    if (!manifest.tasks.length) {
      throw new ApiRequestError(
        422,
        { code: "EMPTY_TASKS", message: "Workflow manifest must include at least one task.", field: "tasks" },
        "Validation error"
      );
    }

    const keys = new Set(manifest.tasks.map((t) => t.key));
    for (const t of manifest.tasks) {
      if (new Date(t.deadline).getTime() <= new Date(t.release).getTime()) {
        throw new ApiRequestError(
          422,
          { code: "INVALID_TIME_WINDOW", message: `Task "${t.key}" deadline must follow release.`, field: "deadline", entity_id: t.key },
          "Invalid deadline"
        );
      }
      if (t.max_runtime_s <= 0 || t.memory_mib <= 0) {
        throw new ApiRequestError(
          422,
          { code: "INVALID_RESOURCE_LIMIT", message: `Task "${t.key}" requires positive runtime and memory.`, entity_id: t.key },
          "Invalid resource limit"
        );
      }
      for (const p of t.parents) {
        if (!keys.has(p) || p === t.key) {
          throw new ApiRequestError(
            422,
            { code: "INVALID_DAG_EDGE", message: `Task "${t.key}" references invalid parent "${p}".`, field: "parents", entity_id: t.key },
            "Invalid DAG edge"
          );
        }
      }
    }

    const wfId = `wf-${crypto.randomUUID().slice(0, 8)}`;
    const taskIds: Record<string, string> = {};
    const nowIso = iso(Date.now());

    manifest.tasks.forEach((t) => {
      const jobId = `job-${crypto.randomUUID().slice(0, 8)}`;
      taskIds[t.key] = jobId;
      jobs.push({
        job_id: jobId,
        workflow_id: wfId,
        workflow_name: `Workflow ${wfId}`,
        key: t.key,
        template: t.template,
        zone: manifest.zone,
        policy: manifest.policy,
        priority: t.priority,
        state: t.parents.length > 0 ? "unresolved" : "admitted",
        release: t.release,
        deadline: t.deadline,
        created_at: nowIso,
        parents: t.parents,
        allowed_modes: t.allowed_modes,
        max_runtime_s: t.max_runtime_s,
        cores: t.cores ?? 2,
        memory_mib: t.memory_mib,
        version: 1,
        worker_id: null,
        mode_id: null,
      });
    });

    activePolicy = manifest.policy;
    epochCounter += 1;
    opVersion += 1;
    recomputeDecision(buildGrid(manifest.zone), activePolicy);

    const res: WorkflowCreateResponse = {
      workflow_id: wfId,
      task_ids: taskIds,
      status_url: `/v1/workflows/${wfId}`,
      state: "admitted",
    };
    if (key) idempotencyCache.set(key, { bodyHash, response: res });
    emitEvent("workflow.admission", wfId, { status: "admitted" }, wfId);
    return wait(res);
  },

  getWorkflow: async (workflowId: string): Promise<WorkflowDetail> => {
    const wfTasks = jobs.filter((j) => j.workflow_id === workflowId);
    if (!wfTasks.length) {
      throw new ApiRequestError(404, { code: "NOT_FOUND", message: `Workflow ${workflowId} not found.` }, "Not found");
    }
    return wait({
      workflow_id: workflowId,
      zone: wfTasks[0].zone,
      policy: wfTasks[0].policy,
      admission_status: "admitted",
      tasks: structuredClone(wfTasks),
    });
  },

  cancelJob: async (jobId: string, body: CancelJobRequest): Promise<CancelJobResponse> => {
    const job = jobs.find((j) => j.job_id === jobId);
    if (!job) {
      throw new ApiRequestError(
        404,
        { code: "NOT_FOUND", message: `Job ${jobId} not found.`, entity_id: jobId },
        "Job not found"
      );
    }

    if (body.expected_version !== job.version) {
      throw new ApiRequestError(
        409,
        {
          code: "REVISION_RACE",
          message: `Stale version ${body.expected_version}; current version is ${job.version}.`,
          entity_id: job.job_id,
          field: "expected_version",
          retryable: true,
          current_version: job.version,
        },
        "Stale version conflict"
      );
    }

    if (["succeeded", "failed", "cancelled", "declined"].includes(job.state)) {
      throw new ApiRequestError(
        409,
        {
          code: "TERMINAL_STATE",
          message: `Cannot cancel job in terminal state "${job.state}".`,
          entity_id: job.job_id,
          retryable: false,
          current_version: job.version,
        },
        "Cannot cancel terminal job"
      );
    }

    job.version += 1;
    opVersion += 1;
    job.reason = body.reason.trim() || "Cancelled by operator";

    const active = job.state === "running" || job.state === "leased" || job.state === "validating";
    if (active) {
      job.cancel_pending = true;
    } else {
      job.state = "cancelled";
      job.cancel_pending = false;
      job.worker_id = null;
      recomputeDecision(buildGrid(job.zone));
    }

    emitEvent("attempt.changed", job.job_id, { state: job.state, cancel_pending: Boolean(job.cancel_pending) }, job.workflow_id);
    return wait({
      job_id: job.job_id,
      state: job.state,
      cancel_pending: Boolean(job.cancel_pending),
      version: job.version,
      reason: job.reason ?? null,
    });
  },

  getDecision: async (decisionId: string) => {
    if (!currentDecision || currentDecision.decision_id !== decisionId) {
      throw new ApiRequestError(404, { code: "NOT_FOUND", message: `Decision ${decisionId} not found.` }, "Not found");
    }
    return wait(structuredClone(currentDecision));
  },

  getWorkers: async (params) => {
    const list = workers.filter((w) => {
      if (params?.zone && w.zone !== params.zone) return false;
      if (typeof params?.online === "boolean" && w.online !== params.online) return false;
      return true;
    });
    return wait(structuredClone(list));
  },

  getGrid: async (params) => wait(buildGrid(params?.zone || "IN-KA")),

  seedMockDemo: async () => {
    seedFixtures();
    await wait(undefined, 80);
  },

  resetMock: async () => {
    jobs = [];
    workers = structuredClone(baseWorkers);
    currentDecision = null;
    activePolicy = "guarded";
    idempotencyCache.clear();
    epochCounter += 1;
    opVersion += 1;
    await wait(undefined, 60);
  },
};
