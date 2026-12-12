import { useMemo, useState } from "react";
import type { DecisionDetail, GridSeries, GridSlot, WorkflowJob } from "../api/types";

interface ForecastChartProps {
  grid: GridSeries | null;
  decision: DecisionDetail | null;
  jobs: WorkflowJob[];
  selected?: string | null;
  onSelect?: (jobId: string) => void;
  selectedSlotMs?: number | null;
  onSelectSlot?: (ms: number | null) => void;
  loading?: boolean;
  error?: string;
  isMock?: boolean;
}

type Granularity = "slot" | "hourly";

interface PlotPoint {
  ms: number;
  endMs: number;
  intensity: number | null;
  lower: number | null;
  upper: number | null;
  observed?: boolean;
  retrospective?: number | null;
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

function aggregateHourly(slots: GridSlot[]): PlotPoint[] {
  const buckets = new Map<number, GridSlot[]>();
  for (const s of slots) {
    if (!Number.isFinite(s.start_ms)) continue;
    const hourStart = Math.floor(s.start_ms / 3_600_000) * 3_600_000;
    const arr = buckets.get(hourStart) ?? [];
    arr.push(s);
    buckets.set(hourStart, arr);
  }
  return Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([hourMs, group]) => {
      const valid = group.filter((g): g is GridSlot & { intensity: number } =>
        typeof g.intensity === "number" && Number.isFinite(g.intensity)
      );
      if (!valid.length) {
        return { ms: hourMs, endMs: hourMs + 3_600_000, intensity: null, lower: null, upper: null };
      }
      const avg = (vals: number[]) => +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1);
      const lowers = valid.map((g) => g.lower).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const uppers = valid.map((g) => g.upper).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      return {
        ms: hourMs,
        endMs: hourMs + 3_600_000,
        intensity: avg(valid.map((g) => g.intensity)),
        lower: lowers.length ? avg(lowers) : null,
        upper: uppers.length ? avg(uppers) : null,
        observed: valid.every((g) => Boolean(g.is_observed)),
        retrospective: valid.every(g=>g.retrospective!=null) ? avg(valid.map(g=>g.retrospective!)) : null,
      };
    });
}

/** SVG chart: v1 GridSeries carbon intensity + uncertainty band + gap handling + scheduled windows. */
export default function ForecastChart({
  grid,
  decision,
  jobs,
  selected,
  onSelect,
  selectedSlotMs,
  onSelectSlot,
  loading,
  error,
  isMock,
}: ForecastChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [granularity, setGranularity] = useState<Granularity>("slot");

  const slots = grid?.slots ?? [];

  const points: PlotPoint[] = useMemo(() => {
    if (granularity === "hourly") return aggregateHourly(slots);
    return slots
      .map((s) => ({
        ms: s.start_ms,
        endMs: s.end_ms,
        intensity: typeof s.intensity === "number" && Number.isFinite(s.intensity) ? s.intensity : null,
        lower: typeof s.lower === "number" && Number.isFinite(s.lower) ? s.lower : null,
        upper: typeof s.upper === "number" && Number.isFinite(s.upper) ? s.upper : null,
        observed: s.is_observed,
        retrospective: s.retrospective,
      }))
      .filter((p) => Number.isFinite(p.ms));
  }, [slots, granularity]);

  const slotMs = useMemo(() => {
    const deltas: number[] = [];
    for (let i = 1; i < points.length; i++) {
      const d = points[i].ms - points[i - 1].ms;
      if (d > 0) deltas.push(d);
    }
    if (!deltas.length) return granularity === "hourly" ? 3_600_000 : 30 * 60_000;
    return Math.min(...deltas);
  }, [points, granularity]);

  const stats = useMemo(() => {
    const valid = points.filter((p): p is PlotPoint & { intensity: number } => p.intensity !== null);
    if (!valid.length) return null;
    const sorted = [...valid].map((p) => p.intensity).sort((a, b) => a - b);
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    const avg = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    const p33 = sorted[Math.floor(sorted.length * 0.33)];
    const p66 = sorted[Math.floor(sorted.length * 0.66)];
    const spreads = valid
      .filter((p) => p.lower !== null && p.upper !== null && p.intensity > 0)
      .map((p) => ((p.upper! - p.lower!) / (2 * p.intensity)) * 100);
    const avgSpreadPct = spreads.length
      ? spreads.reduce((a, b) => a + b, 0) / spreads.length
      : null;
    return { min, max, avg, p33, p66, avgSpreadPct };
  }, [points]);

  if (loading && !slots.length) {
    return <div className="empty">Loading grid carbon intensity forecast…</div>;
  }
  if (error && !slots.length) {
    return <div className="empty">Forecast unavailable: {error}</div>;
  }
  if (!points.length || !stats) {
    return <div className="empty">No grid forecast data available.</div>;
  }

  const W = 900;
  const H = 276;
  const P = { l: 56, r: 16, t: 30, b: 36 };
  const t0 = points[0].ms;
  const t1 = points[points.length - 1].endMs || points[points.length - 1].ms + slotMs;
  const spanT = Math.max(1, t1 - t0);

  const validYVals = points.flatMap((p) =>
    [p.intensity, p.lower, p.upper, p.retrospective].filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  );
  const rawMax = Math.max(...validYVals);
  const rawMin = Math.min(...validYVals);
  const maxY = rawMax * 1.06;
  const minY = Math.max(0, rawMin * 0.88);
  const spanY = Math.max(1, maxY - minY);

  const x = (t: number) => P.l + ((t - t0) / spanT) * (W - P.l - P.r);
  const y = (v: number) => P.t + (1 - (v - minY) / spanY) * (H - P.t - P.b);

  const segments: PlotPoint[][] = [];
  const gaps: { startMs: number; endMs: number }[] = [];
  let current: PlotPoint[] = [];

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const prev = i > 0 ? points[i - 1] : null;
    const hasTimeGap = prev !== null && p.ms - prev.ms > slotMs * 1.5;

    if (hasTimeGap && prev) {
      if (current.length) segments.push(current);
      current = [];
      gaps.push({ startMs: prev.ms + slotMs, endMs: p.ms });
    }

    if (p.intensity === null) {
      if (current.length) segments.push(current);
      current = [];
      gaps.push({ startMs: p.ms, endMs: p.ms + slotMs });
    } else {
      current.push(p);
    }
  }
  if (current.length) segments.push(current);

  const hasObservedDistinction = points.some((p) => typeof p.observed === "boolean");
  const nowMs = Date.now();
  const showNowMarker = nowMs >= t0 && nowMs <= t1;

  const yTicks = [minY, minY + spanY * 0.33, minY + spanY * 0.66, maxY];
  const tickStep = Math.max(1, Math.floor(points.length / 6));
  const xTicks = points.filter((_, i) => i % tickStep === 0);

  const placements = decision?.selected_plan ?? [];
  const name = (id: string) => { const job=jobs.find(j=>j.job_id===id); return job?.display_name ?? job?.key ?? id; };

  const hovered = hoverIdx !== null ? points[hoverIdx] ?? null : null;
  const hoveredJobs = hovered
    ? placements.filter((it) => hovered.ms >= it.start_ms && hovered.ms < it.end_ms)
    : [];

  const showSelectedSlot =
    typeof selectedSlotMs === "number" && Number.isFinite(selectedSlotMs) && selectedSlotMs >= t0 && selectedSlotMs <= t1;

  const intensityTier = (val: number | null) => {
    if (val === null) return "Missing";
    if (val <= stats.p33) return "Clean window";
    if (val <= stats.p66) return "Moderate";
    return "High carbon";
  };

  const findNearestIndex = (clientX: number, rect: DOMRect) => {
    if (!rect.width) return null;
    const svgX = ((clientX - rect.left) / rect.width) * W;
    const ratio = (svgX - P.l) / (W - P.l - P.r);
    if (ratio < 0 || ratio > 1) return null;
    const targetMs = t0 + ratio * spanT;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < points.length; i++) {
      const dist = targetMs>=points[i].ms && targetMs<points[i].endMs ? 0 : Math.abs((points[i].ms+points[i].endMs)/2-targetMs);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    setHoverIdx(findNearestIndex(e.clientX, e.currentTarget.getBoundingClientRect()));
  };

  const handleChartClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const idx = findNearestIndex(e.clientX, e.currentTarget.getBoundingClientRect());
    if (idx === null) return;
    const p = points[idx];
    onSelectSlot?.(p.ms);
    if (onSelect) {
      const hit = placements.find((it) => p.ms >= it.start_ms && p.ms < it.end_ms);
      if (hit) onSelect(hit.job_id);
    }
  };

  return (
    <div className="forecast-wrap">
      <div className="forecast-meta-bar">
        <div className="forecast-meta-items">
          <span className="meta-chip">
            <small>Zone</small> <strong>{grid?.zone ?? "—"}</strong>
          </span>
          <span className="meta-chip">
            <small>Quality</small> <strong>{grid?.quality ?? "unavailable"}</strong>
          </span>
          <span className="meta-chip">
            <small>Avg</small> <strong>{Math.round(stats.avg)}</strong> gCO₂/kWh
          </span>
          <span className="meta-chip">
            <small>Range</small> <strong>{Math.round(stats.min)}–{Math.round(stats.max)}</strong> gCO₂/kWh
          </span>
          {stats.avgSpreadPct !== null && (
            <span className="meta-chip" title="Mean forecast uncertainty half-width">
              <small>Uncertainty</small> <strong>±{stats.avgSpreadPct.toFixed(1)}%</strong>
            </span>
          )}
          <span className="meta-chip">
            <small>Source</small> <strong>{isMock ? "Mock grid model" : grid?.capture_id ?? "Live API"}</strong>
          </span>
          {gaps.length > 0 && (
            <span className="meta-chip warn">
              {gaps.length} missing interval{gaps.length === 1 ? "" : "s"}
            </span>
          )}
        </div>

        <div className="segmented" role="group" aria-label="Forecast aggregation">
          <button
            type="button"
            className={granularity === "slot" ? "seg active" : "seg"}
            onClick={() => setGranularity("slot")}
          >
            30m slots
          </button>
          <button
            type="button"
            className={granularity === "hourly" ? "seg active" : "seg"}
            onClick={() => setGranularity("hourly")}
          >
            Hourly avg
          </button>
        </div>
      </div>

      <div className="chart-legend" aria-label="Chart legend">
        {points.some(p=>p.retrospective!=null) && <span className="legend-item" style={{color:"#eebc85"}}>┄ Retrospective estimate</span>}
        <span className="legend-item">
          <span className="legend-swatch line" aria-hidden="true" />
          Forecast (gCO₂/kWh)
        </span>
        {hasObservedDistinction && (
          <span className="legend-item">
            <span className="legend-swatch tl-selected" aria-hidden="true" />
            Observed interval
          </span>
        )}
        {points.some(p=>p.lower!=null&&p.upper!=null) && <span className="legend-item">
          <span className="legend-swatch band" aria-hidden="true" />
          Historical residual P10–P90
        </span>}
        <span className="legend-item">
          <span className="legend-swatch clean" aria-hidden="true" />
          Relative low-carbon threshold (≤ {Math.round(stats.p33)})
        </span>
        {placements.length>0 && <span className="legend-item">
          <span className="legend-swatch window" aria-hidden="true" />
          Selected plan window
        </span>}
        {gaps.length > 0 && (
          <span className="legend-item">
            <span className="legend-swatch gap" aria-hidden="true" />
            Missing interval
          </span>
        )}
      </div>

      <div className="chart-container">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="chart"
          role="img"
          aria-label="Grid carbon intensity forecast and scheduled execution windows"
          onMouseMove={handleMove}
          onMouseLeave={() => setHoverIdx(null)}
          onClick={handleChartClick}
        >
          <defs>
            <linearGradient id="cpForecastArea" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
            </linearGradient>
            <pattern id="cpMissingHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="8" stroke="var(--warn)" strokeOpacity="0.35" strokeWidth="2" />
            </pattern>
          </defs>

          <text x={P.l} y={14} fontSize="10.5" fill="var(--muted)" fontWeight="600">
            gCO₂/kWh
          </text>

          <rect
            x={P.l}
            y={y(stats.p33)}
            width={W - P.l - P.r}
            height={Math.max(0, H - P.b - y(stats.p33))}
            fill="var(--good)"
            opacity="0.06"
          />
          <line
            x1={P.l}
            x2={W - P.r}
            y1={y(stats.p33)}
            y2={y(stats.p33)}
            stroke="var(--good)"
            strokeOpacity="0.4"
            strokeDasharray="4 4"
            strokeWidth="1"
          />

          {yTicks.map((v, idx) => (
            <g key={idx}>
              <line
                x1={P.l}
                x2={W - P.r}
                y1={y(v)}
                y2={y(v)}
                stroke="var(--line)"
                strokeDasharray="3 4"
                strokeWidth="1"
              />
              <text x={P.l - 8} y={y(v) + 4} fontSize="10.5" fill="var(--muted)" textAnchor="end">
                {Math.round(v)}
              </text>
            </g>
          ))}

          {gaps.map((g, idx) => {
            const gx = Math.max(P.l, x(g.startMs));
            const gw = Math.max(4, Math.min(W - P.r, x(g.endMs)) - gx);
            return (
              <rect
                key={`gap-${idx}`}
                x={gx}
                y={P.t}
                width={gw}
                height={H - P.t - P.b}
                fill="url(#cpMissingHatch)"
              >
                <title>{`Missing grid data: ${fmtTime(g.startMs)} – ${fmtTime(g.endMs)}`}</title>
              </rect>
            );
          })}

          {segments.map((seg, idx) => {
            const linePath = seg
              .map((p, i) => `${i ? "L" : "M"}${x(p.ms).toFixed(1)},${y(p.intensity!).toFixed(1)} H${x(p.endMs).toFixed(1)}`)
              .join(" ");
            const areaPath =
              seg.length > 1
                ? `${linePath} L${x(seg[seg.length - 1].endMs).toFixed(1)},${(H - P.b).toFixed(1)} L${x(seg[0].ms).toFixed(1)},${(H - P.b).toFixed(1)} Z`
                : "";
            const bandPoints = seg.filter((p) => p.lower !== null && p.upper !== null);
            const bandPath =
              bandPoints.length > 1
                ? `M${bandPoints.map((p) => `${x(p.ms).toFixed(1)},${y(p.upper!).toFixed(1)}`).join(" L")} L${[
                    ...bandPoints,
                  ]
                    .reverse()
                    .map((p) => `${x(p.ms).toFixed(1)},${y(p.lower!).toFixed(1)}`)
                    .join(" L")}Z`
                : "";

            const isObservedSeg = hasObservedDistinction && seg.every((p) => p.observed);

            return (
              <g key={`seg-${idx}`}>
                {areaPath && <path d={areaPath} fill="url(#cpForecastArea)" />}
                {bandPath && <path d={bandPath} fill="var(--accent)" opacity="0.16" />}
                {seg.length > 1 ? (
                  <path
                    d={linePath}
                    fill="none"
                    stroke={isObservedSeg ? "var(--good)" : "var(--accent)"}
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                  />
                ) : (
                  <circle cx={x(seg[0].ms)} cy={y(seg[0].intensity!)} r="3.5" fill="var(--accent)" />
                )}
              </g>
            );
          })}

          {points.every(p=>p.retrospective!=null) && <path d={points.map((p,i)=>`${i?"L":"M"}${x(p.ms)},${y(p.retrospective!)} H${x(p.endMs)}`).join(" ")} fill="none" stroke="#eebc85" strokeWidth="2.2" strokeDasharray="5 4"/>}
          {placements.map((it) => {
            const sx = Math.max(P.l, x(it.start_ms));
            const ex = Math.min(W - P.r, x(it.end_ms));
            if (ex <= P.l || sx >= W - P.r) return null;
            const width = Math.max(4, ex - sx);
            const isSelected = selected === it.job_id;
            return (
              <g
                key={it.job_id}
                className={onSelect ? "chart-window clickable" : "chart-window"}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect?.(it.job_id);
                  onSelectSlot?.(it.start_ms);
                }}
              >
                <rect
                  x={sx}
                  y={P.t}
                  width={width}
                  height={H - P.t - P.b}
                  fill="var(--good)"
                  opacity={isSelected ? 0.36 : 0.16}
                  stroke={isSelected ? "var(--good)" : "rgba(61,220,151,0.45)"}
                  strokeWidth={isSelected ? 1.8 : 0.75}
                  rx="2"
                >
                  <title>{`${name(it.job_id)} • ${fmtTime(it.start_ms)}–${fmtTime(it.end_ms)}${it.expected_emissions_g != null ? ` • ${it.expected_emissions_g} gCO₂` : ""}`}</title>
                </rect>
              </g>
            );
          })}

          {showSelectedSlot && selectedSlotMs !== null && (
            <line
              x1={x(selectedSlotMs)}
              x2={x(selectedSlotMs)}
              y1={P.t}
              y2={H - P.b}
              stroke="var(--warn)"
              strokeWidth="1.6"
              strokeDasharray="4 2"
              pointerEvents="none"
            />
          )}

          {showNowMarker && (
            <g pointerEvents="none">
              <line
                x1={x(nowMs)}
                x2={x(nowMs)}
                y1={P.t}
                y2={H - P.b}
                stroke="var(--text)"
                strokeOpacity="0.5"
                strokeDasharray="2 3"
              />
              <text x={Math.min(W - P.r - 24, x(nowMs) + 4)} y={P.t + 11} fontSize="9.5" fill="var(--muted)">
                Now
              </text>
            </g>
          )}

          {xTicks.map((p) => {
            const tx = x(p.ms);
            return (
              <g key={p.ms}>
                <line x1={tx} x2={tx} y1={H - P.b} y2={H - P.b + 5} stroke="var(--line)" />
                <text x={tx} y={H - 12} fontSize="10.5" fill="var(--muted)" textAnchor="middle">
                  {fmtTime(p.ms)}
                </text>
              </g>
            );
          })}

          {hovered && hovered.intensity !== null && (
            <g pointerEvents="none">
              <line
                x1={x(hovered.ms)}
                x2={x(hovered.ms)}
                y1={P.t}
                y2={H - P.b}
                stroke="var(--text)"
                strokeOpacity="0.45"
                strokeDasharray="3 3"
              />
              <circle
                cx={x(hovered.ms)}
                cy={y(hovered.intensity)}
                r="4.5"
                fill="var(--accent)"
                stroke="var(--bg)"
                strokeWidth="2"
              />
            </g>
          )}
        </svg>

        {hovered && (
          <div className="chart-tooltip" role="status">
            <div>
              <strong>{fmtDateTime(hovered.ms)}</strong>{" "}
              <span className={`tier-tag ${hovered.intensity !== null && hovered.intensity <= stats.p33 ? "clean" : ""}`}>
                {intensityTier(hovered.intensity)}
              </span>
            </div>
            {hovered.intensity !== null ? (
              <div>
                Intensity: <strong>{hovered.intensity}</strong> gCO₂/kWh{" "}
                {hovered.lower !== null && hovered.upper !== null && (
                  <span className="muted">
                    ({hovered.lower}–{hovered.upper})
                  </span>
                )}
              </div>
            ) : (
              <div className="muted">Missing grid intensity data</div>
            )}
            {hovered.retrospective!=null && <div>Later estimate: <strong>{hovered.retrospective}</strong> gCO₂/kWh · error {hovered.intensity!=null?(hovered.retrospective-hovered.intensity).toFixed(1):"—"}</div>}
            {hoveredJobs.length > 0 && (
              <div className="tooltip-jobs">
                Scheduled: {hoveredJobs.map((it) => name(it.job_id)).join(", ")}
              </div>
            )}
            <div className="tooltip-hint">Click slot to sync with timeline</div>
          </div>
        )}
      </div>
    </div>
  );
}
