import { useMemo } from "react";
import type { DecisionDetail, GridSeries, Worker, WorkflowJob } from "../api/types";

interface TimelineProps {
  grid: GridSeries | null;
  decision: DecisionDetail | null;
  jobs: WorkflowJob[];
  workers: Worker[];
  selected?: string | null;
  onSelect?: (jobId: string) => void;
  selectedSlotMs?: number | null;
  onSelectSlot?: (ms: number | null) => void;
  loading?: boolean;
  error?: string;
}

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const fmtDateTime = (ms: number) =>
  new Date(ms).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

/** Gantt-style timeline: worker lanes comparing selected_plan vs reference_plan using start_ms/end_ms. */
export default function Timeline({
  grid,
  decision,
  jobs,
  workers,
  selected,
  onSelect,
  selectedSlotMs,
  onSelectSlot,
  loading,
  error,
}: TimelineProps) {
  const byId = useMemo(() => new Map(jobs.map((j) => [j.job_id, j])), [jobs]);

  const timeBounds = useMemo(() => {
    const slots = grid?.slots ?? [];
    if (!slots.length) return null;
    const msList = slots.map((s) => s.start_ms).filter((ms) => Number.isFinite(ms));
    if (!msList.length) return null;

    let slotMs = 30 * 60_000;
    for (let i = 1; i < msList.length; i++) {
      const d = msList[i] - msList[i - 1];
      if (d > 0 && d < slotMs) slotMs = d;
    }
    const t0 = msList[0];
    const t1 = slots[slots.length - 1].end_ms || msList[msList.length - 1] + slotMs;
    const gaps: { startMs: number; endMs: number }[] = [];
    for (let i = 1; i < msList.length; i++) {
      if (msList[i] - msList[i - 1] > slotMs * 1.5) {
        gaps.push({ startMs: msList[i - 1] + slotMs, endMs: msList[i] });
      }
    }
    return { t0, t1, span: Math.max(1, t1 - t0), slotMs, msList, gaps };
  }, [grid]);

  if (loading && !(grid?.slots.length)) {
    return <div className="empty">Loading timeline…</div>;
  }
  if (error && !(grid?.slots.length)) {
    return <div className="empty">Timeline unavailable: {error}</div>;
  }
  if (!timeBounds) {
    return <div className="empty">No grid horizon available to anchor the timeline.</div>;
  }
  if (!workers.length) {
    return <div className="empty">No workers available to display.</div>;
  }

  const { t0, t1, span, msList, gaps } = timeBounds;
  const pct = (t: number) => Math.max(0, Math.min(100, ((t - t0) / span) * 100));

  const ticks = msList.filter((_, i) => i % 12 === 0);
  const nowMs = Date.now();
  const showNow = nowMs >= t0 && nowMs <= t1;
  const showSlotMarker =
    typeof selectedSlotMs === "number" && Number.isFinite(selectedSlotMs) && selectedSlotMs >= t0 && selectedSlotMs <= t1;

  const selectedPlacements = decision?.selected_plan ?? [];
  const referencePlacements = decision?.reference_plan ?? [];
  const infeasibleIds = decision?.verification.issues.map((x) => x.entity_id) ?? [];

  const selectedPlacement = selected
    ? selectedPlacements.find((it) => it.job_id === selected) ?? null
    : null;
  const selectedRefPlacement = selected
    ? referencePlacements.find((it) => it.job_id === selected) ?? null
    : null;
  const selectedJob = selected ? byId.get(selected) ?? null : null;

  return (
    <div className="timeline-wrap">
      <div className="timeline-toolbar">
        <div className="chart-legend" aria-label="Timeline legend">
          <span className="legend-item">
            <span className="legend-swatch tl-selected" aria-hidden="true" />
            Selected plan ({decision?.policy ?? "carbon-aware"})
          </span>
          <span className="legend-item">
            <span className="legend-swatch tl-ref" aria-hidden="true" />
            Reference plan (earliest feasible)
          </span>
          <span className="legend-item">
            <span className="legend-swatch tl-running" aria-hidden="true" />
            Running
          </span>
          {showSlotMarker && (
            <span className="legend-item">
              <span className="legend-swatch tl-slot" aria-hidden="true" />
              Selected forecast slot
            </span>
          )}
        </div>
        {!decision && (
          <span className="meta-pill">No active decision plan</span>
        )}
      </div>

      <div className="timeline-scroll">
        <div className="timeline">
          <div className="timeline-axis-row" aria-hidden="true">
            <div className="label axis-label">Worker</div>
            <div className="axis-track">
              {ticks.map((ms) => (
                <span key={ms} className="axis-tick" style={{ left: `${pct(ms)}%` }}>
                  {fmtTime(ms)}
                </span>
              ))}
            </div>
          </div>

          {workers.map((w) => {
            const workerItems = selectedPlacements
              .filter((i) => i.worker_id === w.worker_id && i.end_ms > t0 && i.start_ms < t1)
              .sort((a, b) => a.start_ms - b.start_ms);

            const MIN_BAR_PCT = 1.5;
            const GAP_PCT = 0.15;
            const laneEnds: number[] = [];
            const packed = workerItems.map((entry) => {
              const sPct = pct(entry.start_ms);
              const ePct = Math.max(pct(entry.end_ms), sPct + MIN_BAR_PCT);
              let lane = laneEnds.findIndex((endPct) => endPct + GAP_PCT <= sPct);
              if (lane === -1) {
                lane = laneEnds.length;
                laneEnds.push(ePct);
              } else {
                laneEnds[lane] = ePct;
              }
              return { item: entry, lane };
            });

            const refOnWorker = selectedRefPlacement && selectedRefPlacement.worker_id === w.worker_id ? selectedRefPlacement : null;
            const showRefOnWorker = Boolean(refOnWorker && selectedJob);
            const refLeft = refOnWorker ? pct(refOnWorker.start_ms) : 0;
            const refRight = refOnWorker ? pct(refOnWorker.end_ms) : 0;
            const refWidth = Math.max(1.5, refRight - refLeft);

            const laneCount = Math.max(1, laneEnds.length);
            const refOffset = showRefOnWorker ? 16 : 0;
            const trackHeight = refOffset + laneCount * 26 + 8;

            const workerTone = !w.online ? "down" : w.state === "busy" || w.state === "leased" ? "busy" : "idle";

            return (
              <div className={`row ${!w.online ? "worker-down" : ""}`} key={w.worker_id}>
                <div className="label" title={`${w.name} (${w.state})`}>
                  <span className={`worker-dot ${workerTone}`} aria-hidden="true" />
                  <span>{w.name}</span>
                </div>

                <div className="track" style={{ height: `${trackHeight}px`, minHeight: `${trackHeight}px` }}>
                  {ticks.map((ms) => (
                    <span key={ms} className="grid-line" style={{ left: `${pct(ms)}%` }} aria-hidden="true" />
                  ))}

                  {gaps.map((g, idx) => {
                    const gl = pct(g.startMs);
                    const gw = Math.max(1, pct(g.endMs) - gl);
                    return (
                      <span
                        key={`gap-${idx}`}
                        className="track-gap"
                        style={{ left: `${gl}%`, width: `${gw}%` }}
                        title={`Missing forecast interval: ${fmtTime(g.startMs)}–${fmtTime(g.endMs)}`}
                      />
                    );
                  })}

                  {showNow && (
                    <span className="track-now" style={{ left: `${pct(nowMs)}%` }} aria-hidden="true" />
                  )}

                  {showSlotMarker && selectedSlotMs !== null && selectedSlotMs !== undefined && (
                    <span
                      className="track-slot-marker"
                      style={{ left: `${pct(selectedSlotMs)}%` }}
                      title={`Selected forecast slot: ${fmtDateTime(selectedSlotMs)}`}
                    />
                  )}

                  {showRefOnWorker && refOnWorker && selectedJob && refRight > 0 && refLeft < 100 && (
                    <div
                      className="bar-reference"
                      style={{ left: `${refLeft}%`, width: `${refWidth}%` }}
                      title={`Reference placement for ${(selectedJob.display_name ?? selectedJob.key)}: ${fmtTime(refOnWorker.start_ms)}–${fmtTime(refOnWorker.end_ms)}${refOnWorker.reference_emissions_g != null ? ` (${refOnWorker.reference_emissions_g} gCO₂)` : ""}`}
                    >
                      <span>Ref: {(selectedJob.display_name ?? selectedJob.key)}</span>
                    </div>
                  )}

                  {packed.map(({ item: i, lane }) => {
                    const job = byId.get(i.job_id);
                    const left = pct(i.start_ms);
                    const right = pct(i.end_ms);
                    const width = Math.max(1.5, right - left);
                    const isSelected = selected === i.job_id;
                    const state = job?.state ?? "reserved";
                    const label = job?.display_name ?? job?.key ?? i.job_id;
                    const topPx = refOffset + 4 + lane * 26;

                    return (
                      <button
                        key={i.job_id}
                        type="button"
                        className={`bar state-${state} ${isSelected ? "selected" : ""}`}
                        aria-pressed={isSelected}
                        aria-label={`${label} (${state}) on ${w.name}, ${fmtDateTime(i.start_ms)} to ${fmtTime(i.end_ms)}`}
                        title={`${label} [${state}] • ${fmtDateTime(i.start_ms)}–${fmtTime(i.end_ms)}${i.expected_emissions_g != null ? ` • ${i.expected_emissions_g} gCO₂` : ""}`}
                        style={{ left: `${left}%`, width: `${width}%`, top: `${topPx}px`, height: "22px", bottom: "auto" }}
                        onClick={() => {
                          onSelect?.(i.job_id);
                          onSelectSlot?.(i.start_ms);
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {selectedJob && (
        <div className="timeline-detail" role="region" aria-label="Selected workload schedule detail">
          {selectedPlacement ? (
            <>
              <div className="tl-detail-head">
                <div className="tl-detail-title">
                  <strong>{(selectedJob.display_name ?? selectedJob.key)}</strong>
                  <span className={`pill state-${selectedJob.state}`}>{selectedJob.state}</span>
                  <span className={`prio-badge prio-${selectedJob.priority}`}>{selectedJob.priority}</span>
                </div>
                <span className="muted-cell">
                  Worker:{" "}
                  <strong>
                    {workers.find((w) => w.worker_id === selectedPlacement.worker_id)?.name ??
                      selectedPlacement.worker_id}
                  </strong>{" "}
                  · Mode: <span className="mono">{selectedPlacement.mode_id}</span>
                </span>
              </div>
              <div className="tl-detail-metrics">
                <div>
                  <small>Selected placement</small>
                  <div>
                    <strong>
                      {fmtDateTime(selectedPlacement.start_ms)} – {fmtTime(selectedPlacement.end_ms)}
                    </strong>
                    {selectedPlacement.expected_emissions_g != null && (
                      <span className="good-inline"> ({selectedPlacement.expected_emissions_g.toFixed(1)} gCO₂)</span>
                    )}
                  </div>
                </div>
                <div>
                  <small>Reference placement (earliest feasible)</small>
                  <div>
                    {selectedRefPlacement ? (
                      <span>
                        {fmtDateTime(selectedRefPlacement.start_ms)} – {fmtTime(selectedRefPlacement.end_ms)}
                        {selectedRefPlacement.reference_emissions_g != null && (
                          <span className="muted-cell">
                            {" "}
                            ({selectedRefPlacement.reference_emissions_g.toFixed(1)} gCO₂)
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="muted-cell">Unavailable</span>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="tl-detail-head">
              <div className="tl-detail-title">
                <strong>{(selectedJob.display_name ?? selectedJob.key)}</strong>
                <span className={`pill state-${selectedJob.state}`}>{selectedJob.state}</span>
              </div>
              <span className="muted-cell">
                {selectedJob.reason
                  ? `No active placement (${selectedJob.reason})`
                  : "Not currently placed in the active decision."}
              </span>
            </div>
          )}
        </div>
      )}

      {infeasibleIds.length > 0 && (
        <div className="infeasible-strip" role="status">
          <span className="muted-cell">Verification issues / unscheduled:</span>
          {infeasibleIds.map((id) => {
            const job = byId.get(id);
            return (
              <button
                key={id}
                type="button"
                className={`pill infeasible clickable-pill ${selected === id ? "selected" : ""}`}
                onClick={() => onSelect?.(id)}
              >
                {job?.display_name ?? job?.key ?? id}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
