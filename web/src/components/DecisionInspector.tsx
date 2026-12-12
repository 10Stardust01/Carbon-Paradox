import { useMemo, useState } from "react";
import type { DecisionDetail, Placement, Worker, WorkflowJob } from "../api/types";

interface DecisionInspectorProps {
  decision: DecisionDetail | null;
  jobs?: WorkflowJob[];
  workers?: Worker[];
  jobId: string | null;
  onSelect?: (jobId: string) => void;
  loading?: boolean;
  error?: string;
  isMock?: boolean;
}

export interface ReasonInfo {
  code: string;
  summary: string;
  isFallback: boolean;
  known: boolean;
}

export interface DecisionAnalysis {
  selectedPlanKind: "reference" | "literal" | "proposed" | "selected" | "none";
  selectedPlanLabel: string;
  whySelected: string;
  whyAlternativesRejected: string;
  guardStatus: "passed" | "failed" | "not_evaluated";
  guardSummary: string;
  verificationSummary: string;
  fallbackTriggered: boolean;
  fallbackSummary: string;
  reasonInfo: ReasonInfo;
}

const REASON_CATALOG: Record<string, Omit<ReasonInfo, "code" | "known">> = {
  EMPIRICAL_GATE_PASSED: {
    summary: "Empirical authorization gate passed with positive mean and lower-decile net gains.",
    isFallback: false,
  },
  CANDIDATE_SET_EXHAUSTED: {
    summary: "Bounded search evaluated all feasible candidate combinations and selected the forecast-minimum plan.",
    isFallback: false,
  },
  COMBINATION_BUDGET: {
    summary: "Search reached the combination budget and retained the best feasible incumbent found.",
    isFallback: false,
  },
  REFERENCE_POLICY: {
    summary: "Earliest-feasible carbon-blind policy was requested; no carbon deferral was applied.",
    isFallback: false,
  },
  NONPOSITIVE_TAIL_OR_MEAN: {
    summary: "Guarded authorization rejected deferral because mean gain or empirical 10th-percentile gain was nonpositive; fell back to reference plan.",
    isFallback: true,
  },
  GRID_UNAVAILABLE: {
    summary: "Grid intensity forecast was missing, stale, or mismatched for the zone; fell back to reference plan.",
    isFallback: true,
  },
  NO_VERIFIED_REFERENCE: {
    summary: "No verified feasible reference schedule existed for the current snapshot.",
    isFallback: true,
  },
  REFERENCE_CARBON_UNKNOWN: {
    summary: "Carbon intensity could not be audited for the reference schedule; fell back to reference plan.",
    isFallback: true,
  },
  CANDIDATE_BUDGET: {
    summary: "Candidate search exceeded the per-epoch candidate budget; fell back to reference plan.",
    isFallback: true,
  },
  LEDGER_DISAGREEMENT: {
    summary: "Independent carbon audit disagreed with candidate cost totals; fell back to reference plan.",
    isFallback: true,
  },
  NO_COMPARABLE_REFERENCE: {
    summary: "No comparable reference emissions baseline was available for guarded comparison; fell back to reference plan.",
    isFallback: true,
  },
  UNKNOWN_CHANGE_COST: {
    summary: "Modeled change cost was missing or invalid; guarded deferral was disabled and reference plan retained.",
    isFallback: true,
  },
  INSUFFICIENT_BLOCKS: {
    summary: "Fewer than the required historical authorization day blocks were available; fell back to reference plan.",
    isFallback: true,
  },
  INVALID_EPISODES: {
    summary: "Authorization scenario episodes failed maturity, zone, or alignment checks; fell back to reference plan.",
    isFallback: true,
  },
  EPISODE_LEAKAGE: {
    summary: "Proposal and authorization episode sets overlapped chronologically; fell back to reference plan.",
    isFallback: true,
  },
  NO_PROPOSAL: {
    summary: "No valid adjusted proposal could be constructed; fell back to reference plan.",
    isFallback: true,
  },
  PROPOSAL_INFEASIBLE: {
    summary: "Adjusted proposal failed independent feasibility verification; fell back to reference plan.",
    isFallback: true,
  },
  SCENARIO_LEDGER_UNKNOWN: {
    summary: "Carbon could not be audited across one or more authorization scenarios; fell back to reference plan.",
    isFallback: true,
  },
};

export function describeReasonCode(reason: string | null | undefined): ReasonInfo {
  const code = (reason ?? "").trim() || "UNKNOWN";
  const match = REASON_CATALOG[code];
  if (match) {
    return { code, ...match, known: true };
  }
  const looksFallback = /FALLBACK|UNAVAILABLE|REJECT|FAIL|INFEASIBLE|UNKNOWN/i.test(code);
  return {
    code,
    summary: `Scheduler reported status code "${code}".`,
    isFallback: looksFallback,
    known: false,
  };
}

export function plansMatch(a: Placement[] | null | undefined, b: Placement[] | null | undefined): boolean {
  if (!a || !b || a.length !== b.length) return false;
  const sortKey = (p: Placement) => `${p.job_id}|${p.worker_id}|${p.mode_id}|${p.start_ms}|${p.end_ms}`;
  const sa = [...a].map(sortKey).sort();
  const sb = [...b].map(sortKey).sort();
  return sa.every((v, i) => v === sb[i]);
}

export function analyzeDecision(decision: DecisionDetail): DecisionAnalysis {
  const reasonInfo = describeReasonCode(decision.reason);
  const statusStr = (decision.status ?? "").toLowerCase();
  const ref = decision.reference_plan ?? null;
  const lit = decision.literal_plan ?? null;
  const prop = decision.proposed_plan ?? null;
  const sel = decision.selected_plan ?? null;

  const fallbackByStatus = statusStr.includes("fallback") || statusStr.includes("failed");
  const fallbackByAuth = decision.authorized === false;
  const fallbackTriggered = Boolean(reasonInfo.isFallback || fallbackByStatus || fallbackByAuth);

  let selectedPlanKind: DecisionAnalysis["selectedPlanKind"] = "none";
  let selectedPlanLabel = "No plan selected";

  if (!sel || sel.length === 0) {
    if (ref && ref.length > 0 && fallbackTriggered) {
      selectedPlanKind = "reference";
      selectedPlanLabel = "Reference plan (no carbon-shifted plan selected)";
    } else {
      selectedPlanKind = "none";
      selectedPlanLabel = "No active placements";
    }
  } else if (
    (decision.policy === "earliest" || fallbackTriggered) &&
    ref &&
    plansMatch(sel, ref)
  ) {
    selectedPlanKind = "reference";
    selectedPlanLabel = fallbackTriggered
      ? "Reference plan (safe fallback)"
      : "Reference plan (earliest feasible)";
  } else if (
    decision.policy === "guarded" &&
    prop &&
    plansMatch(sel, prop) &&
    (decision.authorized === true || statusStr.includes("authorized"))
  ) {
    selectedPlanKind = "proposed";
    selectedPlanLabel = "Proposed plan (guarded-authorized)";
  } else if (lit && plansMatch(sel, lit)) {
    selectedPlanKind = "literal";
    selectedPlanLabel = "Literal forecast-minimum plan";
  } else if (ref && plansMatch(sel, ref)) {
    selectedPlanKind = "reference";
    selectedPlanLabel = "Reference plan (earliest feasible)";
  } else {
    selectedPlanKind = "selected";
    selectedPlanLabel = `Selected plan (${decision.status || decision.policy})`;
  }

  let guardStatus: DecisionAnalysis["guardStatus"] = "not_evaluated";
  let guardSummary = `Empirical guard was not evaluated under "${decision.policy}" policy.`;
  if (decision.authorized === true) {
    guardStatus = "passed";
    guardSummary = `Passed (${reasonInfo.code})${
      decision.mean_g != null && decision.lower_decile_g != null
        ? ` — mean gain ${decision.mean_g.toFixed(1)} g, 10th-percentile gain ${decision.lower_decile_g.toFixed(1)} g`
        : ""
    }.`;
  } else if (decision.authorized === false) {
    guardStatus = "failed";
    guardSummary = `Failed (${reasonInfo.code})${
      decision.mean_g != null && decision.lower_decile_g != null
        ? ` — mean ${decision.mean_g.toFixed(1)} g, lower decile ${decision.lower_decile_g.toFixed(1)} g`
        : ""
    }.`;
  } else if (decision.policy === "guarded") {
    guardStatus = fallbackTriggered ? "failed" : "not_evaluated";
    guardSummary = fallbackTriggered
      ? `Guard could not authorize deferral (${reasonInfo.code}).`
      : "Guard authorization status not reported in payload.";
  }

  const issueCount = decision.verification?.issues?.length ?? 0;
  const verificationPassed = decision.verification?.passed ?? issueCount === 0;
  const verificationSummary = verificationPassed
    ? "All independent feasibility and constraint checks passed."
    : `${issueCount} verification issue${issueCount === 1 ? "" : "s"} detected.`;

  let whyAlternativesRejected = "No competing alternative plans were reported in this decision.";
  if (fallbackTriggered) {
    whyAlternativesRejected = `Deferred alternatives (literal/proposed) were not authorized due to ${reasonInfo.code}: ${reasonInfo.summary}`;
  } else if (selectedPlanKind === "proposed") {
    const litDiffers = lit && prop && !plansMatch(lit, prop);
    const refNote =
      decision.saved_grams != null
        ? `Reference plan would emit ${decision.reference_grams?.toFixed(1) ?? "—"} gCO₂ (${decision.saved_grams.toFixed(1)} g more than selected).`
        : "Reference plan served as the carbon-blind baseline.";
    whyAlternativesRejected = litDiffers
      ? `${refNote} Literal plan differed on tasks where modeled change cost outweighed gross forecast savings.`
      : refNote;
  } else if (selectedPlanKind === "literal") {
    whyAlternativesRejected =
      decision.saved_grams != null
        ? `Reference plan had higher forecast emissions (${decision.reference_grams?.toFixed(1) ?? "—"} gCO₂ vs ${decision.selected_grams?.toFixed(1) ?? "—"} gCO₂).`
        : "Reference plan was superseded by the lower-carbon forecast-minimum schedule.";
  } else if (decision.policy === "earliest") {
    whyAlternativesRejected = "Carbon-aware alternatives were not selected because policy is set to earliest-feasible.";
  }

  const fallbackSummary = fallbackTriggered
    ? `Yes — fallback active (${reasonInfo.code}). ${reasonInfo.summary}`
    : "No fallback was triggered; selected plan satisfies the requested policy.";

  return {
    selectedPlanKind,
    selectedPlanLabel,
    whySelected: reasonInfo.summary,
    whyAlternativesRejected,
    guardStatus,
    guardSummary,
    verificationSummary,
    fallbackTriggered,
    fallbackSummary,
    reasonInfo,
  };
}

const fmtMsRange = (startMs: number, endMs: number) =>
  `${new Date(startMs).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}–${new Date(endMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;

const fmtGrams = (g: number | null | undefined) =>
  typeof g === "number" && Number.isFinite(g) ? `${g.toFixed(1)} g` : "—";

const samePlacement = (a?: Placement | null, b?: Placement | null) =>
  Boolean(a && b && a.worker_id === b.worker_id && a.start_ms === b.start_ms && a.end_ms === b.end_ms && a.mode_id === b.mode_id);

export default function DecisionInspector({
  decision,
  jobs = [],
  workers = [],
  jobId,
  onSelect,
  loading = false,
  error = "",
  isMock = false,
}: DecisionInspectorProps) {
  const [onlySelectedJob, setOnlySelectedJob] = useState(false);

  const jobMap = useMemo(() => new Map(jobs.map((j) => [j.job_id, j])), [jobs]);
  const workerName = (id: string) => workers.find((w) => w.worker_id === id)?.name ?? id;
  const jobLabel = (id: string) => { const job=jobMap.get(id); return job?.display_name ?? job?.key ?? id; };

  const analysis = useMemo(() => (decision ? analyzeDecision(decision) : null), [decision]);

  const allJobIds = useMemo(() => {
    if (!decision) return [];
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const plan of [
      decision.selected_plan,
      decision.reference_plan,
      decision.proposed_plan,
      decision.literal_plan,
    ]) {
      for (const p of plan ?? []) {
        if (!seen.has(p.job_id)) {
          seen.add(p.job_id);
          ordered.push(p.job_id);
        }
      }
    }
    return ordered;
  }, [decision]);

  if (loading && !decision) {
    return <div className="empty">Loading decision evidence…</div>;
  }
  if (error && !decision) {
    return <div className="empty">Decision unavailable: {error}</div>;
  }
  if (!decision || !analysis) {
    return (
      <div className="empty">
        No decision data available yet. Submit a workflow to inspect scheduling rationale.
      </div>
    );
  }

  const refMap = new Map((decision.reference_plan ?? []).map((p) => [p.job_id, p]));
  const litMap = new Map((decision.literal_plan ?? []).map((p) => [p.job_id, p]));
  const propMap = new Map((decision.proposed_plan ?? []).map((p) => [p.job_id, p]));
  const selMap = new Map((decision.selected_plan ?? []).map((p) => [p.job_id, p]));

  const visibleJobIds = onlySelectedJob && jobId && allJobIds.includes(jobId) ? [jobId] : allJobIds;

  const planCards = [
    {
      key: "reference",
      title: "Reference Plan",
      subtitle: "Earliest carbon-blind baseline",
      plan: decision.reference_plan,
      grams: decision.reference_grams,
      active: analysis.selectedPlanKind === "reference",
    },
    {
      key: "literal",
      title: "Literal Forecast-Min",
      subtitle: "Minimizes raw forecast carbon",
      plan: decision.literal_plan,
      grams: decision.literal_grams,
      active: analysis.selectedPlanKind === "literal",
    },
    {
      key: "proposed",
      title: "Proposed Plan",
      subtitle: "Adjusted candidate for guard",
      plan: decision.proposed_plan,
      grams:
        decision.proposed_plan != null
          ? decision.proposed_plan.every((p) => p.expected_emissions_g != null)
            ? +decision.proposed_plan.reduce((a, p) => a + (p.expected_emissions_g ?? 0), 0).toFixed(1)
            : null
          : null,
      active: analysis.selectedPlanKind === "proposed",
    },
    {
      key: "selected",
      title: "Selected Plan",
      subtitle: "Selected replay schedule",
      plan: decision.selected_plan,
      grams: decision.selected_grams,
      active: true,
    },
  ];

  const gains = decision.gains_g ?? [];
  const maxAbsGain = gains.length ? Math.max(1, ...gains.map((g) => Math.abs(g))) : 1;
  const issues = decision.verification?.issues ?? [];
  const verificationPassed = decision.verification?.passed ?? issues.length === 0;

  return (
    <div className="decision-inspector">
      {/* Header status & provenance */}
      <div className="di-header">
        <div className="di-badges">
          <span className="pill state-admitted mono">{decision.policy}</span>
          <span className={`pill ${analysis.fallbackTriggered ? "state-cancel-pending" : "state-succeeded"}`}>
            {decision.status}
          </span>
          <span className="meta-chip mono">{analysis.reasonInfo.code}</span>
          <span className={`badge ${isMock ? "mock" : "live"}`}>
            <span className="badge-dot" aria-hidden="true" />
            {isMock ? "MOCK DECISION" : "REPLAY DECISION"}
          </span>
        </div>
        <div className="sub-cell mono">
          {decision.decision_id} · {decision.epoch_id} (v{decision.op_version}) · {decision.zone}
          {decision.capture_id ? ` · ${decision.capture_id}` : ""}
        </div>
      </div>

      {/* Fallback or verification alert */}
      {analysis.fallbackTriggered && (
        <div className="inline-warn" role="status">
          <strong>Fallback triggered ({analysis.reasonInfo.code}):</strong> {analysis.reasonInfo.summary}
        </div>
      )}

      {!verificationPassed && (
        <div className="error" role="alert">
          <strong>Verification failed:</strong> {analysis.verificationSummary}
        </div>
      )}

      {/* Part D — Readable 6-question explanation */}
      <div className="details-section">
        <h4>Decision Explanation</h4>
        <dl className="di-qa-grid">
          <dt>1. Selected plan</dt>
          <dd>
            <strong>{analysis.selectedPlanLabel}</strong>
            {decision.selected_grams != null && (
              <span className="muted-cell"> ({fmtGrams(decision.selected_grams)} CO₂)</span>
            )}
          </dd>

          <dt>2. Why selected</dt>
          <dd>{analysis.whySelected}</dd>

          <dt>3. Alternatives</dt>
          <dd>{analysis.whyAlternativesRejected}</dd>

          <dt>4. Empirical guard</dt>
          <dd>
            <span
              className={`pill ${
                analysis.guardStatus === "passed"
                  ? "state-succeeded"
                  : analysis.guardStatus === "failed"
                    ? "state-failed"
                    : "state-submitted"
              }`}
            >
              {analysis.guardStatus === "passed"
                ? "Passed"
                : analysis.guardStatus === "failed"
                  ? "Failed"
                  : "Not evaluated"}
            </span>{" "}
            <span className="muted-cell">{analysis.guardSummary}</span>
          </dd>

          <dt>5. Verification</dt>
          <dd>
            <span className={`pill ${verificationPassed ? "state-succeeded" : "state-failed"}`}>
              {verificationPassed ? "Passed" : `${issues.length} issue${issues.length === 1 ? "" : "s"}`}
            </span>{" "}
            <span className="muted-cell">{analysis.verificationSummary}</span>
          </dd>

          <dt>6. Fallback</dt>
          <dd>{analysis.fallbackSummary}</dd>
        </dl>
      </div>

      {/* Part A — 4-Plan Comparison */}
      <div className="details-section">
        <div className="di-sec-head">
          <h4>Plan Comparison (4 Plans)</h4>
          {jobId && allJobIds.includes(jobId) && (
            <button
              type="button"
              className="btn-ghost-xs"
              onClick={() => setOnlySelectedJob((v) => !v)}
            >
              {onlySelectedJob ? "Show all tasks" : `Filter: ${jobLabel(jobId)}`}
            </button>
          )}
        </div>

        <div className="di-plan-cards">
          {planCards.map((c) => (
            <div key={c.key} className={`di-plan-card ${c.active ? "active" : ""} ${!c.plan ? "missing" : ""}`}>
              <div className="di-plan-top">
                <strong>{c.title}</strong>
                {c.active && <span className="pill state-succeeded">active</span>}
              </div>
              <div className="sub-cell">{c.subtitle}</div>
              <div className="di-plan-nums">
                <span>{c.plan ? `${c.plan.length} tasks` : "Unavailable"}</span>
                <strong>{fmtGrams(c.grams)}</strong>
              </div>
            </div>
          ))}
        </div>

        {visibleJobIds.length === 0 ? (
          <div className="empty">No placement rows recorded in this decision.</div>
        ) : (
          <div className="table-wrap">
            <table className="di-compare-table">
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Reference</th>
                  <th>Literal</th>
                  <th>Proposed</th>
                  <th>Selected</th>
                </tr>
              </thead>
              <tbody>
                {visibleJobIds.map((id) => {
                  const r = refMap.get(id) ?? null;
                  const l = litMap.get(id) ?? null;
                  const p = propMap.get(id) ?? null;
                  const s = selMap.get(id) ?? null;
                  const isSel = jobId === id;
                  const shiftedFromRef = Boolean(r && s && !samePlacement(r, s));

                  return (
                    <tr
                      key={id}
                      className={isSel ? "sel" : ""}
                      tabIndex={onSelect ? 0 : undefined}
                      aria-selected={isSel}
                      onClick={() => onSelect?.(id)}
                      onKeyDown={(e) => {
                        if (onSelect && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          onSelect(id);
                        }
                      }}
                    >
                      <td className="cell-strong">
                        <div>{jobLabel(id)}</div>
                        {shiftedFromRef ? (
                          <span className="good-inline">shifted</span>
                        ) : (
                          <span className="sub-cell">{s ? "aligned w/ ref" : "unplaced"}</span>
                        )}
                      </td>
                      <td className="di-cell-slot">{renderSlotCell(r, workerName, true)}</td>
                      <td className="di-cell-slot">{renderSlotCell(l, workerName, false, r)}</td>
                      <td className="di-cell-slot">{renderSlotCell(p, workerName, false, r)}</td>
                      <td className="di-cell-slot">{renderSlotCell(s, workerName, false, r)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Part B — Empirical Guard Metrics */}
      <div className="details-section">
        <div className="di-sec-head">
          <h4>Empirical Guard Metrics</h4>
          <span
            className={`pill ${
              analysis.guardStatus === "passed"
                ? "state-succeeded"
                : analysis.guardStatus === "failed"
                  ? "state-failed"
                  : "state-submitted"
            }`}
          >
            {analysis.guardStatus === "passed"
              ? "Guard Passed"
              : analysis.guardStatus === "failed"
                ? "Guard Failed"
                : "Not Evaluated"}
          </span>
        </div>

        <div className="di-guard-grid">
          <div className="mini-stat">
            <small>Mean Gain (mean_g)</small>
            <strong className={decision.mean_g != null && decision.mean_g > 0 ? "good-inline" : ""}>
              {fmtGrams(decision.mean_g)}
            </strong>
            <span className="sub-cell">Average net CO₂ gain across authorization scenarios.</span>
          </div>
          <div className="mini-stat">
            <small>Lower Decile (lower_decile_g)</small>
            <strong className={decision.lower_decile_g != null && decision.lower_decile_g > 0 ? "good-inline" : decision.lower_decile_g != null && decision.lower_decile_g <= 0 ? "bad-inline" : ""}>
              {fmtGrams(decision.lower_decile_g)}
            </strong>
            <span className="sub-cell">10th-percentile worst-case scenario gain; must stay &gt; 0 g.</span>
          </div>
          <div className="mini-stat">
            <small>Change Cost (modeled_change_cost_g)</small>
            <strong>{fmtGrams(decision.modeled_change_cost_g)}</strong>
            <span className="sub-cell">Modeled penalty applied per changed reservation vs reference.</span>
          </div>
          <div className="mini-stat">
            <small>Scenario Gains (gains_g)</small>
            <strong>{gains.length > 0 ? `${gains.length} scenarios` : "—"}</strong>
            <span className="sub-cell">Paired cohort gains (reference − candidate − change cost).</span>
          </div>
        </div>

        {gains.length > 0 && (
          <div className="di-gains-list" aria-label="Scenario gain distribution">
            {gains.map((g, idx) => {
              const widthPct = Math.max(8, Math.round((Math.abs(g) / maxAbsGain) * 100));
              const positive = g > 0;
              return (
                <div key={idx} className="di-gain-row">
                  <span className="mono muted-cell">S{idx + 1}</span>
                  <div className="di-gain-track">
                    <div
                      className={`di-gain-bar ${positive ? "pos" : "neg"}`}
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                  <span className={`mono num-cell ${positive ? "good-inline" : "bad-inline"}`}>
                    {g > 0 ? `+${g.toFixed(1)}` : g.toFixed(1)} g
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Part C — Verification Checks, Issues & Reason Codes */}
      <div className="details-section">
        <h4>Verification &amp; Reason Codes</h4>
        <dl className="kv-grid">
          <dt>Verification</dt>
          <dd>
            <span className={`pill ${verificationPassed ? "state-succeeded" : "state-failed"}`}>
              {verificationPassed ? "passed" : "failed"}
            </span>
          </dd>
          <dt>Reason Code</dt>
          <dd>
            <span className="mono">{analysis.reasonInfo.code}</span>
            {!analysis.reasonInfo.known && <span className="sub-cell">Unrecognized code handled safely</span>}
          </dd>
          <dt>Method / Optimal</dt>
          <dd className="mono">
            {decision.method || "—"} · optimal={String(decision.optimal)}
          </dd>
        </dl>

        {issues.length > 0 ? (
          <ul className="di-issue-list" aria-label="Verification issues">
            {issues.map((iss, idx) => (
              <li key={`${iss.code}-${iss.entity_id}-${idx}`} className="di-issue-item">
                <span className="pill infeasible mono">{iss.code}</span>
                {onSelect && jobMap.has(iss.entity_id) ? (
                  <button
                    type="button"
                    className="link"
                    onClick={() => onSelect(iss.entity_id)}
                  >
                    {jobLabel(iss.entity_id)}
                  </button>
                ) : (
                  <span className="mono">{jobLabel(iss.entity_id)}</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="sub-cell">No verification issues reported.</div>
        )}
      </div>
    </div>
  );
}

function renderSlotCell(
  p: Placement | null,
  workerName: (id: string) => string,
  isRef: boolean,
  refPlacement?: Placement | null
) {
  if (!p) return <span className="muted-dash">—</span>;
  const grams = isRef ? p.reference_emissions_g ?? p.expected_emissions_g : p.expected_emissions_g ?? p.reference_emissions_g;
  const differs = !isRef && refPlacement != null && !samePlacement(p, refPlacement);
  return (
    <div className={`di-slot-box ${differs ? "shifted" : ""}`}>
      <div>{workerName(p.worker_id)}</div>
      <div className="sub-cell">{fmtMsRange(p.start_ms, p.end_ms)}</div>
      {grams != null && <div className="sub-mono">{grams.toFixed(1)} g</div>}
    </div>
  );
}
