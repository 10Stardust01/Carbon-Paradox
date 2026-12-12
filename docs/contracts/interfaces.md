# v1 integration contract
Logical schema and wire examples are implementation specifications. Backend publishes OpenAPI, generates TS bindings and validates JSON at every boundary. Persist UTC instants as integer epoch milliseconds; HTTP uses RFC3339 UTC with Z. Durations explicitly suffixed _s or _ms. Intervals half-open. Use opaque strings for entity IDs; hashes are lowercase hexadecimal SHA-256. Unknown values are null with reason. Reject extra manifest fields and nonfinite numbers. Store canonical sorted UTF-8 JSON with explicit schema version for hashes.

## Submission
CLI `carbon submit batch.json --idempotency-key nightly-41` resolves local input paths by posting bounded artifacts first, then sends this shape. Example artifact hash is illustrative. A workflow batch admits its DAG atomically. Parents refer to local task keys, unique inside submission.

```json
{
  "schema_version": 1,
  "zone": "IN-KA",
  "policy": "guarded",
  "tasks": [{
    "key": "compress",
    "template": "gzip.v1",
    "inputs": ["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
    "params": {"level": 6},
    "release": "2026-12-12T04:00:00Z",
    "deadline": "2026-12-12T06:00:00Z",
    "priority": "standard",
    "parents": [],
    "allowed_modes": ["gzip.single"],
    "max_runtime_s": 120,
    "memory_mib": 128
  }]
}
```

Worker registry owns trusted template ABI, equivalence check, allowed parameter schema, executable binding and max input bytes. Mode registry binds cores, reservable memory, platform and profile. Manifest can restrict allowed modes, never understate enforced minimum. API validates hashes exist, DAG is acyclic, time order, same-zone execution, size limits and admission feasibility. Admission may be asynchronous: return 202 with workflow ID and state pending; subsequent status carries admitted, unresolved or infeasible and reason. Duplicate same key+body returns original response; altered body with same key returns 409. Inputs incomplete or invalid => 422 with field pointers.

## Routes (all prefixed /v1)

| Method/path | Request or query | Success |
|---|---|---|
| POST /artifacts | bounded binary stream, content length, claimed digest | 201 artifact hash, bytes; duplicate 200 |
| GET /artifacts/{hash} | authenticated, scoped to accessible result | validated bytes, length and digest |
| POST /workflows | manifest and Idempotency-Key | 202 workflow_id, task IDs, status URL |
| GET /workflows/{id} | optional epoch | graph, original deadlines, admission status, current attempts and output digests |
| POST /jobs/{id}/cancel | reason, expected_version, idempotency key | 202 cancel_pending or 200 terminal |
| GET /operations | range, zone, worker, status, cursor | epoch, event_cursor, queue, placements, resource lanes and signal references in one snapshot |
| GET /decisions/{id} | immutable ID | reference, literal and selected placements, model/solver status, check results, gain distribution, energy boundary, provenance and settlement links |
| GET /workers | zone and online filters | capabilities, heartbeat age, isolation, profiles, capacity and sampled utilization |
| GET /grid | zone, range, as_of, metric | unit, series, quality state, vintages, gaps, attribution and calibration key |
| GET /events | Last-Event-ID or after cursor | SSE deltas ordered by global sequence, heartbeat comments |
| POST /replays | immutable dataset/arrival/config hashes, policies, seed, range | 202 run_id; isolated virtual namespace |
| GET /replays/{id} | cursor, timestamp or cohort ID | progress, paired policies, completion counts, settled metrics, event inspection and export links |
| POST /workers/register | worker token, boot ID, capability descriptor | worker_id, heartbeat interval |
| POST /workers/{id}/heartbeat | generation, active attempts, usage, availability | server time, drain/cancel commands |
| POST /workers/{id}/claim | capabilities version, idempotency key | 200 fenced lease or 204 |
| POST /attempts/{id}/report | token, generation, sequence, state, metrics, result hash | 200 acknowledged_seq or 409 fenced |

Commands from browser require operator permissions; reads scoped by deployment. Worker token is never included in UI events. CLI/API producer cannot claim a lease. Return consistent error object {code,message,field,entity_id,retryable,current_version}. Use 401/403 for identity/scope, 404 absent, 409 stale, 413 oversize, 422 semantic, 503 temporarily unavailable. Cursor pagination ascending unique key with limit default 100/max 500. Cap uploaded bytes, manifest tasks, log length and replay duration in config.

## Persistent state
Every item below lists primary identity followed by required fields. Use foreign keys and unique constraints for references. For aggregate mutation increment operational version within BEGIN IMMEDIATE. Roll back all rows on constraint failure. SQLite busy timeout then retry with bounded jitter on idempotent commands. Use an outbox event in the same transaction. Migrations are numbered and tested from the previous schema.

| Table / key | Fields and invariants |
|---|---|
| workflow(id), job(id), edge(parent,child) | workflow.manifest_hash, admission, zone, policy; job.workflow_id, unique local key, release/deadline, priority, template, immutable limits/params/input hashes, state, version. Edge endpoints same workflow; app enforces DAG |
| artifact(hash), job_artifact(job,role,hash) | bytes, validated, store_key, created_at, equivalence_digest; foreign keys; staging blobs separate |
| worker(id), mode(id,version), profile(id) | boot_id, zone, capability hash, resources, last_seen, drain flags; mode template/resources; profile key, trace references, bounds, sample count, energy method/version |
| capture(id), grid_value(capture,metric,zone,start) | observed, issued, source hash, licence, endpoint, quality; end, value nullable, unit/basis. Index on zone/metric/valid time and observed time |
| epoch(id), decision(id), placement(decision,alternative,job) | op_version, clock, namespace, config hash, input blob refs; decision policy/version, solver status/bound, gate, reasons, before/after refs; placement worker,mode,start,end,resources. One active epoch pointer per namespace |
| attempt(id), sample(attempt,seq) | job, worker, generation, expiry, timestamps,state,out_hash, exit_code. Unique(job,generation), at most one accepted result per job. Sample includes elapsed, CPU, RSS, I/O, domain joules and quality |
| reconciliation(id), ledger_line(reconciliation,side,interval,component,ordinal) | decision/cohort IDs, actual-vintage set, revision, status. Ledger stores energy, units, factor, grams, basis, attribution method. Never overwrite a previous revision |
| replay(id), command(scope,key), event(seq) | replay dataset hashes, virtual clock, policy runs and seeds; command request hash, original reply; event namespace, aggregate/version, type, time, payload, correlation ID. Index (namespace,seq) |

Acceptable job transitions: submitted → admitted/declined/unresolved; unresolved → admitted/declined/cancelled; admitted → reserved → leased → running → validating → succeeded. Nonterminal work can be cancelled or fail. Retry returns eligible job to admitted with attempt history and incremented generation. Replan may replace a reservation before lease. Threatened deadline is a flag with timestamp, independent of lifecycle. Settlement status is also independent.

## Event and evidence envelopes

A successful claim returns an immutable execution envelope. Durations in the lease are operational limits, separately versioned from forecast slot widths.

```json
{"v":1,"attempt_id":"a-18","generation":2,"worker_id":"w-3","job_id":"j-1","decision_id":"d-9","template":"gzip.v1","mode":"gzip.single","input_hashes":["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],"params":{"level":6},"required":{"cores":1,"memory_mib":128},"timeout_s":120,"expires_at":"2026-12-12T04:00:21Z","token":"<scoped-lease-token>"}
```

A terminal report carries attempt_id, generation, monotonic seq, started_at, finished_at, elapsed_ms, exit_code, result_state, output_hashes, functional_digest, bytes_in/out, cpu_s, rss_peak_sampled_mib and energy_samples_ref (nullable). Return validated completion only after digest and equivalence checks. Caller retries with the same generation and sequence. Every failure includes stage, code and retryability. Startup worker state is registering → available → leased/busy → available. Draining prevents new claims. Stale heartbeat moves worker to suspect then quarantined until acknowledged cleanup. Worker can be busy and offer residual resources subject to the registered contention class.

Controller lifecycle is recovering → ready → planning → committing → ready. Multiple submissions can be durable while the planner runs; a superseded epoch causes recomputation. Database write failure leaves current leases running only until their valid expiry. Reject further dispatch during persistence outage. On clean shutdown stop admitting claims, drain writes and record outstanding generations. For disk sizing default to seven days of 1 Hz raw telemetry and thirty days of bounded redacted logs. Pin profiles, artifact digests, result revisions and source snapshots referenced by retained decisions. Delete unreferenced blobs only after checking transaction references and a grace period. Configuration changes append content-addressed policy versions.
```json
{"v":1,"seq":82,"namespace":"live","type":"plan.committed","at":"2026-12-12T04:00:01Z","aggregate_id":"epoch-9","aggregate_version":9,"correlation_id":"wf-31","payload":{"decision_id":"d-9","supersedes":"d-8","changed_job_ids":["j-1"],"reason":"arrival"}}
```

Other types: workflow.admission (status,reason), worker.changed (worker_id,capacity_version), grid.captured (capture_id,quality), attempt.changed (attempt_id,generation,state), attempt.sampled (attempt_id,sample_seq), output.validated (job_id,digest), deadline.risk (job_id,slack_s), decision.settled (revision,status,grams), replay.progress (processed,total,status). Deduplicate seq, fetch immutable detail by ID. On cursor expiry signal resync and fetch /operations with a fresh cursor before streaming. Never broadcast successful completion before commit.

Decision evidence requires schema version, epoch, decision clock/namespace, provenance/licence, policy and model hashes, job/worker versions, queue reference, both plan placements, literal alternative, solver bound and optimality flag, feasibility results, comparison cohort, scenario IDs and gain vector or immutable blob, empirical quantile, break-even overhead, energy bounds, boundary and trigger. Record codes e.g. CAPACITY_OVERLAP, STALE_GRID, NO_MATCHED_REGION, INSUFFICIENT_BLOCKS, NONPOSITIVE_TAIL, MODE_UNPROFILED, WORK_MISMATCH, REVISION_RACE. Each check yields pass/fail/unknown and implicated intervals. UI can distinguish solver infeasible from solver timed out.

## Configuration example
```toml
[controller]
bind = "127.0.0.1:8070"
database = "data/control.sqlite"
artifact_root = "data/objects"
[policy]
default = "guarded"
solver_budget_ms = 1000
freeze_s = 30
tail_fraction = 0.10
min_authorization_days = 20
[grid.gb_national]
zone = "GB"
provider = "neso-national"
max_capture_age_s = 3600
[worker]
zone = "IN-KA"
templates = ["gzip.v1", "aggregate.v1"]
heartbeat_s = 5
lease_s = 20
```

All defaults are development assumptions. Resolve paths relative to configured data root; read secrets from OS environment and redact them. Reject zone/provider mismatches for carbon dispatch. Replay config explicitly declares physical execution absent. Changing policy creates a new version and retains earlier evidence.
