import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { Worker } from "../api/types";
import { useOperations } from "../context/OperationsContext";

type StatusFilter = "all" | "online" | "offline";

function isOffline(w: Worker): boolean {
  return !w.online || w.state === "offline" || w.state === "quarantined";
}

function workerTone(w: Worker): "idle" | "busy" | "down" {
  if (isOffline(w)) return "down";
  if (w.state === "busy" || w.state === "leased") return "busy";
  return "idle";
}

function fmtHeartbeat(ageS: number | null): string {
  if (ageS == null || !Number.isFinite(ageS)) return "—";
  if (ageS < 60) return `${Math.round(ageS)}s ago`;
  const min = Math.round((ageS / 60) * 10) / 10;
  return `${ageS}s (${min}m ago)`;
}

export default function WorkerFleetPage() {
  const { snapshot, workers, loading, error } = useOperations();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);

  const summary = useMemo(() => {
    const online = workers.filter((w) => !isOffline(w));
    const offline = workers.length - online.length;
    const totalCores = workers.reduce((s, w) => s + w.cores_total, 0);
    const reservedCores = workers.reduce((s, w) => s + w.cores_reserved, 0);
    const availableCores = Math.max(0, totalCores - reservedCores);
    const totalMemMib = workers.reduce((s, w) => s + w.memory_total_mib, 0);
    const reservedMemMib = workers.reduce((s, w) => s + w.memory_reserved_mib, 0);
    const availableMemMib = Math.max(0, totalMemMib - reservedMemMib);
    const cpuPct = totalCores > 0 ? Math.min(100, Math.round((reservedCores / totalCores) * 100)) : 0;
    const memPct = totalMemMib > 0 ? Math.min(100, Math.round((reservedMemMib / totalMemMib) * 100)) : 0;
    return {
      total: workers.length,
      online: online.length,
      offline,
      totalCores,
      reservedCores,
      availableCores,
      totalMemMib,
      reservedMemMib,
      availableMemMib,
      cpuPct,
      memPct,
    };
  }, [workers]);

  const filteredWorkers = useMemo(() => {
    return workers.filter((w) => {
      if (statusFilter === "online") return !isOffline(w);
      if (statusFilter === "offline") return isOffline(w);
      return true;
    });
  }, [workers, statusFilter]);

  const profileRows = useMemo(() => {
    const source = selectedWorkerId
      ? workers.filter((w) => w.worker_id === selectedWorkerId)
      : filteredWorkers;
    return source.flatMap((w) =>
      w.profiles.map((p) => ({
        worker: w,
        profile: p,
      }))
    );
  }, [workers, filteredWorkers, selectedWorkerId]);

  return (
    <div className="route-stack workers-page">
      {/* 1. Cluster Overview */}
      <section className="panel cluster-overview-panel" aria-label="Cluster overview">
        <div className="panel-head">
          <div>
            <h2>Cluster Overview</h2>
            <p className="panel-sub">Fleet availability, CPU core reservation, and memory capacity across compute nodes</p>
          </div>
          <div className="actions">
            <Link to="/scheduling" className="btn-outline-link">
              Scheduling Studio →
            </Link>
          </div>
        </div>

        {loading && !snapshot ? (
          <div className="empty-state">
            <p>Loading worker cluster telemetry…</p>
          </div>
        ) : error && !snapshot ? (
          <div className="error" role="alert">
            Worker fleet unavailable: {error}
          </div>
        ) : (
          <>
            <div className="cluster-kpi-grid" aria-label="Cluster totals and reservations">
              <div className="cluster-stat">
                <small>Total Workers</small>
                <strong>{summary.total}</strong>
                <span className="muted-sm">Registered nodes</span>
              </div>
              <div className="cluster-stat good">
                <small>Online Workers</small>
                <strong>{summary.online}</strong>
                <span className="muted-sm">Ready / executing</span>
              </div>
              <div className={`cluster-stat ${summary.offline > 0 ? "warn" : ""}`}>
                <small>Offline Workers</small>
                <strong>{summary.offline}</strong>
                <span className="muted-sm">Offline or quarantined</span>
              </div>
              <div className="cluster-stat">
                <small>Total CPU Cores</small>
                <strong>{summary.totalCores}</strong>
                <span className="muted-sm">Cluster cores</span>
              </div>
              <div className="cluster-stat">
                <small>Reserved CPU Cores</small>
                <strong>{summary.reservedCores}</strong>
                <span className="muted-sm">{summary.cpuPct}% reserved</span>
              </div>
              <div className="cluster-stat">
                <small>Available CPU Cores</small>
                <strong>{summary.availableCores}</strong>
                <span className="muted-sm">Unreserved cores</span>
              </div>
              <div className="cluster-stat">
                <small>Total Memory</small>
                <strong>{summary.totalMemMib.toLocaleString()} MiB</strong>
                <span className="muted-sm">Cluster RAM</span>
              </div>
              <div className="cluster-stat">
                <small>Reserved Memory</small>
                <strong>{summary.reservedMemMib.toLocaleString()} MiB</strong>
                <span className="muted-sm">{summary.memPct}% reserved</span>
              </div>
              <div className="cluster-stat">
                <small>Available Memory</small>
                <strong>{summary.availableMemMib.toLocaleString()} MiB</strong>
                <span className="muted-sm">Unreserved RAM</span>
              </div>
            </div>

            {/* Cluster-level Resource Visualization */}
            <div className="cluster-meters-bar">
              <div className="cluster-meter-card">
                <div className="resource-label">
                  <span>Cluster CPU Utilization (Reserved / Total)</span>
                  <strong>
                    {summary.reservedCores} / {summary.totalCores} cores ({summary.cpuPct}%)
                  </strong>
                </div>
                <div className="meter" aria-label={`Cluster CPU utilization ${summary.cpuPct}%`}>
                  <div className="meter-fill busy" style={{ width: `${summary.cpuPct}%` }} />
                </div>
              </div>
              <div className="cluster-meter-card">
                <div className="resource-label">
                  <span>Cluster Memory Utilization (Reserved / Total)</span>
                  <strong>
                    {summary.reservedMemMib.toLocaleString()} / {summary.totalMemMib.toLocaleString()} MiB ({summary.memPct}%)
                  </strong>
                </div>
                <div className="meter" aria-label={`Cluster memory utilization ${summary.memPct}%`}>
                  <div className="meter-fill mem" style={{ width: `${summary.memPct}%` }} />
                </div>
              </div>
            </div>
          </>
        )}
      </section>

      {/* 2. Worker Cards */}
      <section className="panel" aria-label="Worker node fleet cards">
        <div className="panel-head">
          <div>
            <h2>Worker Nodes ({filteredWorkers.length})</h2>
            <p className="panel-sub">Click a node to filter its execution profiles in the table below</p>
          </div>
          <div className="panel-head-actions">
            {selectedWorkerId && (
              <button type="button" className="btn-ghost-xs" onClick={() => setSelectedWorkerId(null)}>
                Show all profiles
              </button>
            )}
            <div className="segmented" role="tablist" aria-label="Filter workers by connectivity">
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === "all"}
                className={`seg ${statusFilter === "all" ? "active" : ""}`}
                onClick={() => setStatusFilter("all")}
              >
                All ({summary.total})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === "online"}
                className={`seg ${statusFilter === "online" ? "active" : ""}`}
                onClick={() => setStatusFilter("online")}
              >
                Online ({summary.online})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === "offline"}
                className={`seg ${statusFilter === "offline" ? "active" : ""}`}
                onClick={() => setStatusFilter("offline")}
              >
                Offline ({summary.offline})
              </button>
            </div>
          </div>
        </div>

        {loading && !snapshot ? (
          <div className="empty-state">
            <p>Loading worker nodes…</p>
          </div>
        ) : workers.length === 0 ? (
          <div className="empty-state">
            <p>No workers registered in the operations snapshot.</p>
          </div>
        ) : filteredWorkers.length === 0 ? (
          <div className="empty-state">
            <p>No workers match the selected connectivity filter.</p>
          </div>
        ) : (
          <div className="workers fleet-cards-grid">
            {filteredWorkers.map((w) => {
              const tone = workerTone(w);
              const offline = isOffline(w);
              const cpuPct =
                w.cores_total > 0 ? Math.min(100, Math.round((w.cores_reserved / w.cores_total) * 100)) : 0;
              const memPct =
                w.memory_total_mib > 0
                  ? Math.min(100, Math.round((w.memory_reserved_mib / w.memory_total_mib) * 100))
                  : 0;
              const isSelected = selectedWorkerId === w.worker_id;

              return (
                <article
                  key={w.worker_id}
                  className={`worker fleet-worker-card ${tone} ${isSelected ? "selected" : ""}`}
                >
                  <div className="worker-head">
                    <div className="fleet-worker-title">
                      <div className="fleet-row-name">
                        <span className={`worker-dot ${tone}`} aria-hidden="true" />
                        <strong>{w.name}</strong>
                      </div>
                      <span className="sub-mono mono">{w.worker_id}</span>
                    </div>
                    <div className="fleet-worker-badges">
                      <span className={`pill ${offline ? "bad" : "good"}`}>
                        {offline ? "offline" : "online"}
                      </span>
                      <span className={`pill state-${w.state}`}>{w.state}</span>
                    </div>
                  </div>

                  <dl className="worker-meta-kv">
                    <div>
                      <dt>Zone</dt>
                      <dd>{w.zone}</dd>
                    </div>
                    <div>
                      <dt>Heartbeat Age</dt>
                      <dd className="mono">{fmtHeartbeat(w.heartbeat_age_s)}</dd>
                    </div>
                  </dl>

                  <div className="resource-row">
                    <div className="resource-label">
                      <span>CPU Cores (Reserved / Total)</span>
                      <span>
                        {w.cores_reserved} / {w.cores_total} ({cpuPct}%)
                      </span>
                    </div>
                    <div className="meter" aria-label={`${w.name} CPU utilization ${cpuPct}%`}>
                      <div className={`meter-fill ${tone}`} style={{ width: `${cpuPct}%` }} />
                    </div>
                  </div>

                  <div className="resource-row">
                    <div className="resource-label">
                      <span>Memory (Reserved / Total)</span>
                      <span>
                        {w.memory_reserved_mib.toLocaleString()} / {w.memory_total_mib.toLocaleString()} MiB ({memPct}%)
                      </span>
                    </div>
                    <div className="meter" aria-label={`${w.name} memory utilization ${memPct}%`}>
                      <div className="meter-fill mem" style={{ width: `${memPct}%` }} />
                    </div>
                  </div>

                  <div className="worker-modes-row">
                    <small className="muted-sm">Execution modes:</small>
                    <div className="worker-mode-chips">
                      {w.mode_ids.length > 0 ? (
                        w.mode_ids.map((m) => (
                          <span key={m} className="pill subtle mono">
                            {m}
                          </span>
                        ))
                      ) : (
                        <span className="muted-sm">None advertised</span>
                      )}
                    </div>
                  </div>

                  <div className="worker-card-foot">
                    <button
                      type="button"
                      className="btn-ghost-xs"
                      onClick={() => setSelectedWorkerId(isSelected ? null : w.worker_id)}
                    >
                      {isSelected
                        ? "Showing node profiles (clear)"
                        : `Filter profiles (${w.profiles.length})`}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Worker Profile Table */}
      <section className="panel" aria-label="Worker execution profile table">
        <div className="panel-head">
          <div>
            <h2>Worker Profile Table</h2>
            <p className="panel-sub">
              Advertised execution mode profiles (duration, CPU cores, memory MiB, and profiled energy consumption)
            </p>
          </div>
          {selectedWorkerId && (
            <button type="button" className="btn-ghost-xs" onClick={() => setSelectedWorkerId(null)}>
              Reset filter
            </button>
          )}
        </div>

        {loading && !snapshot ? (
          <div className="empty-state">
            <p>Loading worker execution profiles…</p>
          </div>
        ) : profileRows.length === 0 ? (
          <div className="empty-state">
            <p>No worker execution profiles available for the current selection.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="worker-profile-table">
              <thead>
                <tr>
                  <th>Worker</th>
                  <th>Status</th>
                  <th>Zone</th>
                  <th>Mode / Version</th>
                  <th>Duration (ms)</th>
                  <th>CPU Cores</th>
                  <th>Memory (MiB)</th>
                  <th>Energy (kWh)</th>
                </tr>
              </thead>
              <tbody>
                {profileRows.map(({ worker, profile }) => {
                  const offline = isOffline(worker);
                  return (
                    <tr key={`${worker.worker_id}:${profile.mode_id}:${profile.version}`}>
                      <td>
                        <div className="cell-strong">{worker.name}</div>
                        <div className="sub-mono mono">{worker.worker_id}</div>
                      </td>
                      <td>
                        <span className={`pill ${offline ? "bad" : "good"}`}>
                          {offline ? "offline" : "online"}
                        </span>
                      </td>
                      <td>{worker.zone}</td>
                      <td>
                        <span className="pill subtle mono">{profile.mode_id}</span>
                        <span className="sub-mono mono" style={{ marginLeft: 6 }}>
                          {profile.version}
                        </span>
                      </td>
                      <td className="num-cell mono">
                        {profile.duration_ms.toLocaleString()} ms
                        <div className="sub-cell">{Math.round((profile.duration_ms / 1000) * 10) / 10}s</div>
                      </td>
                      <td className="num-cell">{profile.cores}</td>
                      <td className="num-cell">{profile.memory_mib.toLocaleString()} MiB</td>
                      <td className="num-cell">
                        {profile.energy_kwh != null ? `${profile.energy_kwh} kWh` : <span className="muted-dash">—</span>}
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
  );
}
