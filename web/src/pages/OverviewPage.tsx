import { type ReactNode } from "react";
import { Link } from "react-router-dom";
import ForecastChart from "../components/ForecastChart";
import JobTable from "../components/JobTable";
import { useOperations } from "../context/OperationsContext";
import type { GridSeries, GridSlot, Worker } from "../api/types";

const fmtGrams = (v: number) => `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })} g`;

const fmtShortTime = (ms: number | null | undefined) => {
  if (ms == null) return "—";
  return new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

function getCurrentGridReading(
  grid: GridSeries | null,
  nowMs?: number
): { slot: GridSlot | null; intensity: number | null; note: string } {
  if (!grid || !grid.slots.length) {
    return { slot: null, intensity: null, note: "No forecast slots available" };
  }
  const refMs = nowMs ?? grid.observed_ms ?? Date.now();
  const activeSlot = grid.slots.find((s) => s.start_ms <= refMs && refMs < s.end_ms) ?? null;

  if (activeSlot) {
    if (activeSlot.intensity == null) {
      return {
        slot: activeSlot,
        intensity: null,
        note: `Missing interval (${fmtShortTime(activeSlot.start_ms)}) · ${grid.zone}`,
      };
    }
    return {
      slot: activeSlot,
      intensity: activeSlot.intensity,
      note: `${activeSlot.is_observed ? "Observed" : "Forecast"} · ${grid.zone} (${grid.quality})`,
    };
  }

  const observedSlots = grid.slots.filter((s) => s.is_observed && s.intensity != null);
  const fallbackSlot = observedSlots[observedSlots.length - 1] ?? grid.slots.find((s) => s.intensity != null) ?? null;
  if (!fallbackSlot) {
    return { slot: null, intensity: null, note: `${grid.zone} (${grid.quality}) · missing intensity` };
  }
  return {
    slot: fallbackSlot,
    intensity: fallbackSlot.intensity,
    note: `${fmtShortTime(fallbackSlot.start_ms)} window · ${grid.zone} (${grid.quality})`,
  };
}

function qualityTone(quality: GridSeries["quality"] | undefined): "good" | "warn" | "bad" | "neutral" {
  if (quality === "ok") return "good";
  if (quality === "stale" || quality === "partial") return "warn";
  if (quality === "unavailable") return "bad";
  return "neutral";
}

function isWorkerOffline(worker: Worker): boolean {
  return !worker.online || worker.state === "offline" || worker.state === "quarantined";
}

function workerDotClass(worker: Worker): string {
  if (isWorkerOffline(worker)) return "down";
  if (worker.state === "busy" || worker.state === "leased") return "busy";
  return "idle";
}

export default function OverviewPage() {
  const {
    snapshot,
    jobs,
    workers,
    grid,
    decision,
    selected,
    selectedSlotMs,
    loading,
    cancellingId,
    error,
    isMock,
    recentJobs,
    jobCounts,
    schedulerStatus,
    setSelectedSlotMs,
    handleSelectJob,
    handleCancel,
  } = useOperations();

  const distinctWorkflows = new Set(jobs.map((j) => j.workflow_id)).size;
  const onlineWorkers = workers.filter((w) => !isWorkerOffline(w));
  const offlineCount = workers.length - onlineWorkers.length;

  const totalCores = workers.reduce((sum, w) => sum + w.cores_total, 0);
  const reservedCores = workers.reduce((sum, w) => sum + w.cores_reserved, 0);
  const availableCores = Math.max(0, totalCores - reservedCores);

  const totalMemMib = workers.reduce((sum, w) => sum + w.memory_total_mib, 0);
  const reservedMemMib = workers.reduce((sum, w) => sum + w.memory_reserved_mib, 0);
  const availableMemMib = Math.max(0, totalMemMib - reservedMemMib);

  const currentReading = getCurrentGridReading(grid, snapshot?.now_ms);
  const placedCount = decision?.selected_plan?.length ?? 0;
  const refPlacedCount = decision?.reference_plan?.length ?? 0;
  const issueCount = decision?.verification.issues.length ?? 0;

  const kpiValue = (formatted: string | null) => {
    if (loading && !snapshot) return "…";
    return formatted ?? "—";
  };

  return (
    <div className="route-stack overview-page">
      {/* 1. TOP KPI SECTION */}
      <section className="cards overview-kpis" aria-label="Control centre key performance indicators">
        <KpiCard
          label="Workflows & Tasks"
          value={kpiValue(snapshot ? String(jobCounts.total) : null)}
          subtitle={snapshot ? `${distinctWorkflows} workflow${distinctWorkflows === 1 ? "" : "s"} tracked` : "Awaiting snapshot"}
          icon={<LayersIcon />}
        />
        <KpiCard
          label="Running Jobs"
          value={kpiValue(snapshot ? String(jobCounts.active) : null)}
          subtitle={snapshot ? `${jobCounts.reserved} leased/reserved · ${jobCounts.pending} queued` : "Active execution"}
          icon={<ActivityIcon />}
        />
        <KpiCard
          label="Completed Jobs"
          value={kpiValue(snapshot ? String(jobCounts.succeeded) : null)}
          subtitle="Validated completions"
          icon={<CheckIcon />}
        />
        <KpiCard
          label="Failed Jobs"
          value={kpiValue(snapshot ? String(jobCounts.failed) : null)}
          subtitle="Failed or declined"
          tone={jobCounts.failed > 0 ? "warn" : "neutral"}
          icon={<AlertIcon />}
        />
        <KpiCard
          label="Carbon Savings"
          value={kpiValue(decision?.saved_grams != null ? fmtGrams(decision.saved_grams) : null)}
          subtitle={
            decision?.saved_pct != null
              ? `${decision.saved_pct.toFixed(1)}% vs reference plan`
              : "No active savings delta"
          }
          tone={decision?.saved_grams != null && decision.saved_grams > 0 ? "good" : "neutral"}
          icon={<LeafIcon />}
        />
        <KpiCard
          label="Active Workers"
          value={kpiValue(snapshot ? `${onlineWorkers.length} / ${workers.length}` : null)}
          subtitle={
            snapshot
              ? offlineCount > 0
                ? `${offlineCount} offline · ${availableCores} cores free`
                : `${availableCores} of ${totalCores} cores free`
              : "Cluster capacity"
          }
          tone={snapshot && onlineWorkers.length === 0 && workers.length > 0 ? "warn" : "neutral"}
          icon={<ServerIcon />}
        />
        <KpiCard
          label="Grid Intensity"
          value={kpiValue(
            currentReading.intensity != null
              ? `${Math.round(currentReading.intensity)} ${grid?.unit ?? "gCO₂/kWh"}`
              : null
          )}
          subtitle={currentReading.note}
          icon={<BoltIcon />}
        />
      </section>

      {/* 2. QUICK NAVIGATION */}
      <section className="panel quick-nav-panel" aria-label="Operations quick navigation">
        <div className="quick-nav-head">
          <h2>Operations Shortcuts</h2>
          <span className="muted-sm">Jump directly to specialized control surfaces</span>
        </div>
        <div className="quick-nav-grid">
          <Link to="/workloads" className="quick-nav-card">
            <div className="quick-nav-top">
              <span className="quick-nav-icon" aria-hidden="true">
                <LayersIcon />
              </span>
              <span className="quick-nav-meta">{jobCounts.total} tasks</span>
            </div>
            <strong>Workloads</strong>
            <small>Submit workflows, filter queues, inspect task versions, or cancel jobs.</small>
          </Link>

          <Link to="/grid" className="quick-nav-card">
            <div className="quick-nav-top">
              <span className="quick-nav-icon" aria-hidden="true">
                <BoltIcon />
              </span>
              <span className="quick-nav-meta">{grid ? `${grid.zone} · ${grid.quality}` : "No feed"}</span>
            </div>
            <strong>Grid Intelligence</strong>
            <small>Inspect hourly gCO₂/kWh intensity, uncertainty bounds, and capture quality.</small>
          </Link>

          <Link to="/scheduling" className="quick-nav-card">
            <div className="quick-nav-top">
              <span className="quick-nav-icon" aria-hidden="true">
                <CalendarIcon />
              </span>
              <span className="quick-nav-meta">{placedCount} placed</span>
            </div>
            <strong>Scheduling Studio</strong>
            <small>Compare reference vs selected timelines across worker execution tracks.</small>
          </Link>

          <Link to="/decisions" className="quick-nav-card">
            <div className="quick-nav-top">
              <span className="quick-nav-icon" aria-hidden="true">
                <ShieldIcon />
              </span>
              <span className="quick-nav-meta">{decision ? decision.policy : "No decision"}</span>
            </div>
            <strong>Decision Inspector</strong>
            <small>Audit empirical guard metrics, verification checks, and fallback reasons.</small>
          </Link>
        </div>
      </section>

      {/* 3. CARBON INTELLIGENCE & SCHEDULING DECISION SUMMARY */}
      <div className="overview-main">
        <section className="panel" aria-label="Carbon intelligence overview">
          <div className="panel-head">
            <div>
              <h2>Carbon Intelligence</h2>
              <p className="panel-sub">
                Hourly grid intensity ({grid?.unit ?? "gCO₂/kWh"}) with selected plan windows highlighted
              </p>
            </div>
            <div className="panel-head-actions">
              <span className={`pill ${qualityTone(grid?.quality)}`}>
                {grid ? `${grid.zone} · ${grid.quality}` : "Grid unavailable"}
              </span>
              <Link to="/grid" className="panel-link">
                Grid Intelligence →
              </Link>
            </div>
          </div>

          <div className="carbon-intel-strip">
            <div className="intel-chip">
              <small>Current Intensity</small>
              <strong>
                {currentReading.intensity != null
                  ? `${Math.round(currentReading.intensity)} ${grid?.unit ?? "gCO₂/kWh"}`
                  : "Unavailable"}
              </strong>
            </div>
            <div className="intel-chip">
              <small>Grid Zone</small>
              <strong>{grid?.zone ?? "—"}</strong>
            </div>
            <div className="intel-chip">
              <small>Forecast Quality</small>
              <strong>{grid?.quality ?? "—"}</strong>
            </div>
            <div className="intel-chip">
              <small>Selected Plan Windows</small>
              <strong>
                {decision ? `${placedCount} placement${placedCount === 1 ? "" : "s"} (${decision.policy})` : "None"}
              </strong>
            </div>
          </div>

          <ForecastChart
            grid={grid}
            decision={decision}
            jobs={jobs}
            selected={selected}
            onSelect={handleSelectJob}
            selectedSlotMs={selectedSlotMs}
            onSelectSlot={setSelectedSlotMs}
            loading={loading}
            error={error}
            isMock={isMock}
          />
        </section>

        <section className="panel decision-summary-panel" aria-label="Scheduling decision summary">
          <div className="panel-head">
            <div>
              <h2>Scheduling Decision</h2>
              <p className="panel-sub">Policy authorization, plan delta, and empirical guard</p>
            </div>
            <Link to="/decisions" className="panel-link">
              Inspector →
            </Link>
          </div>

          {loading && !snapshot ? (
            <div className="empty-state">
              <p>Loading active scheduling decision…</p>
            </div>
          ) : !decision ? (
            <div className="empty-state">
              <p>No active scheduling decision in the current operations snapshot.</p>
              <small className="muted-sm">
                Submit a workflow or load demo workflows on the <Link to="/workloads">Workloads</Link> page.
              </small>
            </div>
          ) : (
            <div className="decision-summary-body">
              <div className="decision-status-row">
                <div className="decision-policy-tag">
                  <span className="pill">{decision.policy}</span>
                  <span className={`pill ${schedulerStatus.tone}`}>{schedulerStatus.label}</span>
                  {decision.authorized != null && (
                    <span className={`pill ${decision.authorized ? "good" : "warn"}`}>
                      {decision.authorized ? "Guard authorized" : "Guard rejected"}
                    </span>
                  )}
                </div>
                <small className="mono">{decision.reason}</small>
              </div>

              <div className="plan-compare-grid">
                <div className="plan-box">
                  <small>Reference Plan</small>
                  <strong>
                    {decision.reference_grams != null ? fmtGrams(decision.reference_grams) : "—"}
                  </strong>
                  <span>{refPlacedCount} placements</span>
                </div>
                <div className="plan-box selected">
                  <small>Selected Plan ({decision.policy})</small>
                  <strong>
                    {decision.selected_grams != null ? fmtGrams(decision.selected_grams) : "—"}
                  </strong>
                  <span>{placedCount} placements</span>
                </div>
              </div>

              <div className="gain-metrics-grid">
                <div className="gain-metric">
                  <small>Carbon Saved</small>
                  <strong className={decision.saved_grams != null && decision.saved_grams > 0 ? "good-text" : ""}>
                    {decision.saved_grams != null ? fmtGrams(decision.saved_grams) : "—"}
                  </strong>
                </div>
                <div className="gain-metric">
                  <small>Savings %</small>
                  <strong className={decision.saved_pct != null && decision.saved_pct > 0 ? "good-text" : ""}>
                    {decision.saved_pct != null ? `${decision.saved_pct.toFixed(1)}%` : "—"}
                  </strong>
                </div>
                <div className="gain-metric">
                  <small>Guard Mean</small>
                  <strong>{decision.mean_g != null ? fmtGrams(decision.mean_g) : "—"}</strong>
                </div>
                <div className="gain-metric">
                  <small>Lower Decile</small>
                  <strong>{decision.lower_decile_g != null ? fmtGrams(decision.lower_decile_g) : "—"}</strong>
                </div>
              </div>

              <div className="decision-verify-line">
                <span className={`pill ${decision.verification.passed ? "good" : "warn"}`}>
                  {decision.verification.passed
                    ? "Verification passed"
                    : `${issueCount} verification issue${issueCount === 1 ? "" : "s"}`}
                </span>
                <span className="muted-sm mono">Epoch {decision.epoch_id}</span>
              </div>

              <div className="overview-panel-footer">
                <Link to="/scheduling" className="btn-inline-link">
                  Compare Plans in Studio →
                </Link>
                <Link to="/decisions" className="btn-inline-link">
                  Full Decision Audit →
                </Link>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 4. WORKER FLEET SUMMARY & RECENT WORKLOADS */}
      <div className="overview-secondary">
        <section className="panel" aria-label="Worker fleet summary">
          <div className="panel-head">
            <div>
              <h2>Worker Fleet Summary</h2>
              <p className="panel-sub">Online availability, unreserved cores, and memory capacity</p>
            </div>
            <Link to="/workers" className="panel-link">
              Worker Fleet →
            </Link>
          </div>

          <div className="fleet-kpi-strip">
            <div className="fleet-stat">
              <small>Online / Offline</small>
              <strong>
                {snapshot ? `${onlineWorkers.length} online` : "—"}
                {snapshot && offlineCount > 0 ? ` · ${offlineCount} offline` : ""}
              </strong>
            </div>
            <div className="fleet-stat">
              <small>Available Cores</small>
              <strong>{snapshot ? `${availableCores} / ${totalCores}` : "—"}</strong>
            </div>
            <div className="fleet-stat">
              <small>Available Memory</small>
              <strong>
                {snapshot ? `${availableMemMib.toLocaleString()} / ${totalMemMib.toLocaleString()} MiB` : "—"}
              </strong>
            </div>
          </div>

          {loading && !snapshot ? (
            <div className="empty-state">
              <p>Loading worker fleet telemetry…</p>
            </div>
          ) : workers.length === 0 ? (
            <div className="empty-state">
              <p>No workers registered in this cluster snapshot.</p>
            </div>
          ) : (
            <div className="fleet-summary-list">
              {workers.map((w) => {
                const dotClass = workerDotClass(w);
                const corePct = w.cores_total > 0 ? Math.min(100, Math.round((w.cores_reserved / w.cores_total) * 100)) : 0;
                const memPct =
                  w.memory_total_mib > 0
                    ? Math.min(100, Math.round((w.memory_reserved_mib / w.memory_total_mib) * 100))
                    : 0;
                const freeCores = Math.max(0, w.cores_total - w.cores_reserved);
                const freeMem = Math.max(0, w.memory_total_mib - w.memory_reserved_mib);

                return (
                  <div className={`fleet-row ${dotClass}`} key={w.worker_id}>
                    <div className="fleet-row-head">
                      <div className="fleet-row-name">
                        <span className={`worker-dot ${dotClass}`} aria-hidden="true" />
                        <strong>{w.name}</strong>
                        <span className="pill subtle">{w.zone}</span>
                      </div>
                      <span className={`pill ${dotClass === "down" ? "bad" : dotClass === "busy" ? "warn" : "good"}`}>
                        {w.online ? w.state : "offline"}
                      </span>
                    </div>
                    <div className="fleet-row-meters">
                      <div className="resource-row">
                        <div className="resource-label">
                          <span>Cores ({freeCores} free)</span>
                          <span>
                            {w.cores_reserved}/{w.cores_total} ({corePct}%)
                          </span>
                        </div>
                        <div className="meter" aria-label={`${w.name} cores reserved ${corePct}%`}>
                          <div className={`meter-fill ${dotClass}`} style={{ width: `${corePct}%` }} />
                        </div>
                      </div>
                      <div className="resource-row">
                        <div className="resource-label">
                          <span>Memory ({freeMem.toLocaleString()} MiB free)</span>
                          <span>
                            {w.memory_reserved_mib}/{w.memory_total_mib} MiB ({memPct}%)
                          </span>
                        </div>
                        <div className="meter" aria-label={`${w.name} memory reserved ${memPct}%`}>
                          <div className="meter-fill mem" style={{ width: `${memPct}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="panel" aria-label="Recent workloads">
          <div className="panel-head">
            <div>
              <h2>Recent Workloads</h2>
              <p className="panel-sub">Latest 5 tasks across active workflows (click to inspect or highlight)</p>
            </div>
            <Link to="/workloads" className="panel-link">
              View All ({jobCounts.total}) →
            </Link>
          </div>
          <JobTable
            jobs={recentJobs}
            selected={selected}
            onSelect={handleSelectJob}
            onCancel={handleCancel}
            workers={workers}
            decision={decision}
            limit={5}
            compact
            showControls={false}
            loading={loading}
            error={error}
            cancellingId={cancellingId}
          />
        </section>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  subtitle,
  icon,
  tone = "neutral",
}: {
  label: string;
  value: string;
  subtitle: string;
  icon: ReactNode;
  tone?: "good" | "warn" | "neutral";
}) {
  return (
    <div className={`card ${tone === "good" ? "good" : tone === "warn" ? "warn-card" : ""}`}>
      <div className="card-top">
        <small>{label}</small>
        <span className="card-icon" aria-hidden="true">
          {icon}
        </span>
      </div>
      <strong>{value}</strong>
      <span className="card-sub">{subtitle}</span>
    </div>
  );
}

function LayersIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
      <polyline points="2 12 12 17 22 12" />
    </svg>
  );
}

function ActivityIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
      <polyline points="22 4 12 14.01 9 11.01" />
    </svg>
  );
}

function AlertIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  );
}

function LeafIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
      <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
    </svg>
  );
}

function ServerIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="3" width="20" height="8" rx="2" />
      <rect x="2" y="13" width="20" height="8" rx="2" />
      <line x1="6" y1="7" x2="6.01" y2="7" />
      <line x1="6" y1="17" x2="6.01" y2="17" />
    </svg>
  );
}

function BoltIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}
