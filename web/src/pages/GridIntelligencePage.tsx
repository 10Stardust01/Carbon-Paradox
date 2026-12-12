import LiveGrid from "../components/LiveGrid";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { GridSeries, GridSlot, Placement } from "../api/types";
import ForecastChart from "../components/ForecastChart";
import { useOperations } from "../context/OperationsContext";

type SlotFilter = "all" | "gaps" | "scheduled" | "observed";

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const fmtDateTimeMs = (ms: number) =>
  new Date(ms).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const fmtIso = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

function qualityTone(quality: GridSeries["quality"] | undefined): "good" | "warn" | "bad" | "neutral" {
  if (quality === "ok") return "good";
  if (quality === "stale" || quality === "partial") return "warn";
  if (quality === "unavailable") return "bad";
  return "neutral";
}

function getCurrentReading(
  grid: GridSeries | null,
  nowMs?: number
): { slot: GridSlot | null; intensity: number | null; statusLabel: string } {
  if (!grid || !grid.slots.length) {
    return { slot: null, intensity: null, statusLabel: "No grid slots" };
  }
  const refMs = nowMs ?? grid.observed_ms ?? Date.now();
  const active = grid.slots.find((s) => s.start_ms <= refMs && refMs < s.end_ms) ?? null;

  if (active) {
    if (active.intensity == null) {
      return { slot: active, intensity: null, statusLabel: `Missing interval (${fmtTime(active.start_ms)})` };
    }
    return {
      slot: active,
      intensity: active.intensity,
      statusLabel: active.is_observed ? "Observed current slot" : "Forecast current slot",
    };
  }

  const observedValid = grid.slots.filter((s) => s.is_observed && s.intensity != null);
  const fallback = observedValid[observedValid.length - 1] ?? grid.slots.find((s) => s.intensity != null) ?? null;
  if (!fallback) {
    return { slot: null, intensity: null, statusLabel: "All intervals missing intensity" };
  }
  return {
    slot: fallback,
    intensity: fallback.intensity,
    statusLabel: `${fmtTime(fallback.start_ms)} (${fallback.is_observed ? "latest observed" : "nearest forecast"})`,
  };
}

function slotIntensityForPlacement(placement: Placement, slots: GridSlot[]): number | null {
  const overlapping = slots.filter(
    (s) =>
      typeof s.intensity === "number" &&
      Number.isFinite(s.intensity) &&
      s.start_ms < placement.end_ms &&
      s.end_ms > placement.start_ms
  );
  if (!overlapping.length) return null;
  const avg = overlapping.reduce((sum, s) => sum + (s.intensity ?? 0), 0) / overlapping.length;
  return Math.round(avg);
}

export default function GridIntelligencePage() {
  const {
    snapshot,
    grid,
    decision,
    jobs,
    workers,
    selected,
    selectedSlotMs,
    loading,
    error,
    isMock,
    handleSelectJob,
    setSelectedSlotMs,
  } = useOperations();

  const [slotFilter, setSlotFilter] = useState<SlotFilter>("all");

  const slots = grid?.slots ?? [];
  const selectedPlan = decision?.selected_plan ?? [];

  const gridAnalytics = useMemo(() => {
    if (!slots.length) return null;
    const valid = slots.filter(
      (s): s is GridSlot & { intensity: number } => typeof s.intensity === "number" && Number.isFinite(s.intensity)
    );
    const gaps = slots.filter((s) => s.intensity == null || !Number.isFinite(s.intensity));
    const observedCount = slots.filter((s) => Boolean(s.is_observed)).length;
    const forecastCount = slots.length - observedCount;

    const deltas = slots
      .map((s) => s.end_ms - s.start_ms)
      .filter((d) => Number.isFinite(d) && d > 0);
    const resolutionMin = deltas.length ? Math.round(Math.min(...deltas) / 60_000) : null;

    if (!valid.length) {
      return {
        validCount: 0,
        gapCount: gaps.length,
        observedCount,
        forecastCount,
        resolutionMin,
        avgIntensity: null,
        cleanestSlot: null as (GridSlot & { intensity: number }) | null,
        peakSlot: null as (GridSlot & { intensity: number }) | null,
      };
    }

    let cleanest = valid[0];
    let peak = valid[0];
    let sum = 0;
    for (const s of valid) {
      sum += s.intensity;
      if (s.intensity < cleanest.intensity) cleanest = s;
      if (s.intensity > peak.intensity) peak = s;
    }

    return {
      validCount: valid.length,
      gapCount: gaps.length,
      observedCount,
      forecastCount,
      resolutionMin,
      avgIntensity: Math.round(sum / valid.length),
      cleanestSlot: cleanest,
      peakSlot: peak,
    };
  }, [slots]);

  const currentReading = useMemo(() => getCurrentReading(grid, snapshot?.now_ms), [grid, snapshot?.now_ms]);

  const slotRows = useMemo(() => {
    return slots
      .map((slot) => {
        const overlapping = selectedPlan.filter(
          (p) => p.start_ms < slot.end_ms && p.end_ms > slot.start_ms
        );
        const isGap = slot.intensity == null || !Number.isFinite(slot.intensity);
        return { slot, overlapping, isGap };
      })
      .filter((row) => {
        if (slotFilter === "gaps") return row.isGap;
        if (slotFilter === "scheduled") return row.overlapping.length > 0;
        if (slotFilter === "observed") return Boolean(row.slot.is_observed);
        return true;
      });
  }, [slots, selectedPlan, slotFilter]);

  const horizonText =
    slots.length > 0
      ? `${fmtDateTimeMs(slots[0].start_ms)} → ${fmtDateTimeMs(slots[slots.length - 1].end_ms)}`
      : "—";

  const jobById = useMemo(() => new Map(jobs.map((j) => [j.job_id, j])), [jobs]);
  const workerById = useMemo(() => new Map(workers.map((w) => [w.worker_id, w])), [workers]);

  return (
    <div className="route-stack grid-page">
      {/* Energy KPI Strip */}
      <section className="cards grid-kpis" aria-label="Grid intensity metrics">
        <div className="card">
          <div className="card-top">
            <small>Replay carbon intensity</small>
            <span className={`pill ${qualityTone(grid?.quality)}`}>{grid?.quality ?? "—"}</span>
          </div>
          <strong>
            {loading && !grid
              ? "…"
              : currentReading.intensity != null
              ? `${Math.round(currentReading.intensity)} ${grid?.unit ?? "gCO₂/kWh"}`
              : "Unavailable"}
          </strong>
          <span className="card-sub">{currentReading.statusLabel}</span>
        </div>

        <div className="card">
          <div className="card-top">
            <small>Grid Zone</small>
            <span className="pill subtle">{grid?.unit ?? "gCO₂/kWh"}</span>
          </div>
          <strong>{grid?.zone ?? "—"}</strong>
          <span className="card-sub">
            {gridAnalytics?.resolutionMin ? `${gridAnalytics.resolutionMin}-minute interval resolution` : "Zone telemetry"}
          </span>
        </div>

        <div className="card good">
          <div className="card-top">
            <small>Cleanest Window</small>
          </div>
          <strong>
            {gridAnalytics?.cleanestSlot
              ? `${Math.round(gridAnalytics.cleanestSlot.intensity)} ${grid?.unit ?? "gCO₂/kWh"}`
              : "—"}
          </strong>
          <span className="card-sub">
            {gridAnalytics?.cleanestSlot
              ? `${fmtTime(gridAnalytics.cleanestSlot.start_ms)}–${fmtTime(gridAnalytics.cleanestSlot.end_ms)}`
              : "No valid forecast windows"}
          </span>
        </div>

        <div className="card">
          <div className="card-top">
            <small>Peak Carbon Window</small>
          </div>
          <strong>
            {gridAnalytics?.peakSlot
              ? `${Math.round(gridAnalytics.peakSlot.intensity)} ${grid?.unit ?? "gCO₂/kWh"}`
              : "—"}
          </strong>
          <span className="card-sub">
            {gridAnalytics?.peakSlot
              ? `${fmtTime(gridAnalytics.peakSlot.start_ms)}–${fmtTime(gridAnalytics.peakSlot.end_ms)} · Avg ${gridAnalytics.avgIntensity ?? "—"}`
              : "No peak recorded"}
          </span>
        </div>

        <div className={`card ${gridAnalytics && gridAnalytics.gapCount > 0 ? "warn-card" : ""}`}>
          <div className="card-top">
            <small>Missing Forecast Gaps</small>
          </div>
          <strong>{grid ? gridAnalytics?.gapCount ?? 0 : "—"}</strong>
          <span className="card-sub">
            {grid
              ? `${gridAnalytics?.observedCount ?? 0} observed · ${gridAnalytics?.forecastCount ?? 0} forecast`
              : "Awaiting grid telemetry"}
          </span>
        </div>
      </section>

      {/* Capture Metadata + Navigation Strip */}
      <section className="panel grid-meta-panel" aria-label="Forecast capture metadata">
        <div className="panel-head">
          <div>
            <h2>Forecast Capture Metadata</h2>
            <p className="panel-sub">Observed capture provenance and scheduled grid feed links</p>
          </div>
          <div className="actions">
            <Link to="/scheduling" className="btn-outline-link">
              Scheduling Studio →
            </Link>
            <Link to="/decisions" className="btn-outline-link">
              Decision Inspector →
            </Link>
          </div>
        </div>

        <div className="capture-meta-grid">
          <div className="intel-chip">
            <small>Capture ID</small>
            <strong className="mono">{grid?.capture_id ?? "—"}</strong>
          </div>
          <div className="intel-chip">
            <small>Observed At</small>
            <strong>{fmtIso(grid?.observed_at)}</strong>
          </div>
          <div className="intel-chip">
            <small>Forecast Quality</small>
            <strong>{grid?.quality ?? "—"}</strong>
          </div>
          <div className="intel-chip">
            <small>Forecast Horizon</small>
            <strong>{horizonText}</strong>
          </div>
        </div>
      </section>

      {/* Main Hourly & Slot Carbon Intensity Chart */}
      <section className="panel" aria-label="Carbon intensity trend chart">
        <div className="panel-head">
          <div>
            <h2>Hourly Carbon Intensity &amp; Forecast Trends</h2>
            <p className="panel-sub">
              Switch between 30-minute intervals and hourly averages; missing intervals remain visible as hatched gaps
            </p>
          </div>
          <div className="panel-head-actions">
            {selectedSlotMs !== null && (
              <button type="button" className="btn-ghost-xs" onClick={() => setSelectedSlotMs(null)}>
                Clear selected interval
              </button>
            )}
            {grid && <span className="meta-pill">{grid.slots.length} total slots</span>}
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

      {/* Lower Split: Selected Plan Windows + Derived Interval Explorer */}
      <div className="overview-secondary grid-lower">
        <section className="panel" aria-label="Selected scheduling plan windows">
          <div className="panel-head">
            <div>
              <h2>Selected Plan Execution Windows</h2>
              <p className="panel-sub">
                {decision
                  ? `Active ${decision.policy} schedule aligned against grid slots`
                  : "No scheduling decision active yet"}
              </p>
            </div>
            <Link to="/scheduling" className="panel-link">
              Compare in Studio →
            </Link>
          </div>

          {!decision || selectedPlan.length === 0 ? (
            <div className="empty-state">
              <p>No scheduled execution windows in the current decision.</p>
              <small className="muted-sm">
                Submit workloads on <Link to="/workloads">Workloads</Link> to inspect scheduled windows against grid carbon troughs.
              </small>
            </div>
          ) : (
            <div className="scheduled-windows-list">
              {selectedPlan.map((placement) => {
                const job = jobById.get(placement.job_id);
                const worker = workerById.get(placement.worker_id);
                const slotCarbon = slotIntensityForPlacement(placement, slots);
                const isSelected = selected === placement.job_id;
                return (
                  <button
                    key={placement.job_id}
                    type="button"
                    className={`window-card ${isSelected ? "selected" : ""}`}
                    onClick={() => {
                      handleSelectJob(placement.job_id);
                      setSelectedSlotMs(placement.start_ms);
                    }}
                  >
                    <div className="window-card-top">
                      <strong>{job?.display_name ?? job?.key ?? placement.job_id}</strong>
                      <span className="pill subtle">{worker?.name ?? placement.worker_id}</span>
                    </div>
                    <div className="window-card-meta">
                      <span>
                        {fmtTime(placement.start_ms)} – {fmtTime(placement.end_ms)}
                      </span>
                      <span className="mono">
                        {slotCarbon != null ? `${slotCarbon} ${grid?.unit ?? "gCO₂/kWh"}` : "—"}
                      </span>
                    </div>
                    {job && (
                      <div className="window-card-foot">
                        <span className={`pill state-${job.state}`}>{job.state}</span>
                        <span className="muted-sm">{job.zone}</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="panel" aria-label="Grid interval breakdown">
          <div className="panel-head">
            <div>
              <h2>Grid Interval Inspector</h2>
              <p className="panel-sub">Click any row to highlight the interval marker on the chart above</p>
            </div>
            <div className="segmented" role="tablist" aria-label="Filter grid intervals">
              <button
                type="button"
                role="tab"
                aria-selected={slotFilter === "all"}
                className={`seg ${slotFilter === "all" ? "active" : ""}`}
                onClick={() => setSlotFilter("all")}
              >
                All ({slots.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={slotFilter === "gaps"}
                className={`seg ${slotFilter === "gaps" ? "active" : ""}`}
                onClick={() => setSlotFilter("gaps")}
              >
                Gaps ({gridAnalytics?.gapCount ?? 0})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={slotFilter === "scheduled"}
                className={`seg ${slotFilter === "scheduled" ? "active" : ""}`}
                onClick={() => setSlotFilter("scheduled")}
              >
                Scheduled
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={slotFilter === "observed"}
                className={`seg ${slotFilter === "observed" ? "active" : ""}`}
                onClick={() => setSlotFilter("observed")}
              >
                Observed
              </button>
            </div>
          </div>

          {!slots.length ? (
            <div className="empty-state">
              <p>No grid intervals available.</p>
            </div>
          ) : slotRows.length === 0 ? (
            <div className="empty-state">
              <p>No intervals match the selected filter.</p>
            </div>
          ) : (
            <div className="table-wrap grid-slots-scroll">
              <table className="grid-slots-table">
                <thead>
                  <tr>
                    <th>Interval</th>
                    <th>Kind</th>
                    <th>Intensity ({grid?.unit ?? "gCO₂/kWh"})</th>
                    <th>Uncertainty Band</th>
                    <th>Active Placements</th>
                  </tr>
                </thead>
                <tbody>
                  {slotRows.map(({ slot, overlapping, isGap }) => {
                    const isActiveSlot = selectedSlotMs === slot.start_ms;
                    return (
                      <tr
                        key={slot.start_ms}
                        className={`${isActiveSlot ? "sel" : ""} ${isGap ? "gap-row" : ""}`}
                        tabIndex={0}
                        onClick={() => setSelectedSlotMs(isActiveSlot ? null : slot.start_ms)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedSlotMs(isActiveSlot ? null : slot.start_ms);
                          }
                        }}
                      >
                        <td className="mono">
                          {fmtTime(slot.start_ms)}–{fmtTime(slot.end_ms)}
                        </td>
                        <td>
                          {isGap ? (
                            <span className="pill warn">missing gap</span>
                          ) : slot.is_observed ? (
                            <span className="pill good">observed</span>
                          ) : (
                            <span className="pill subtle">forecast</span>
                          )}
                        </td>
                        <td className="num-cell">
                          {slot.intensity != null ? Math.round(slot.intensity) : <span className="muted-dash">—</span>}
                        </td>
                        <td className="num-cell muted-cell">
                          {slot.lower != null && slot.upper != null
                            ? `${Math.round(slot.lower)}–${Math.round(slot.upper)}`
                            : "—"}
                        </td>
                        <td>
                          {overlapping.length > 0 ? (
                            <div className="slot-job-pills">
                              {overlapping.map((p) => {
                                const j = jobById.get(p.job_id);
                                return (
                                  <span key={p.job_id} className="pill state-reserved">
                                    {j?.display_name ?? j?.key ?? p.job_id}
                                  </span>
                                );
                              })}
                            </div>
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
        </section>
      </div>
      <LiveGrid />
    </div>
  );
}
