import { useEffect, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { api } from "../api/client";
import ReplayControls from "./ReplayControls";
import { useOperations } from "../context/OperationsContext";

interface RouteMeta {
  path: string;
  label: string;
  group: "OPERATIONS" | "INFRASTRUCTURE" | "OPTIMIZATION";
  subtitle: string;
  icon: ReactNode;
}

const ROUTES: RouteMeta[] = [
  {
    path: "/dashboard",
    label: "Overview",
    group: "OPERATIONS",
    subtitle: "Monitor carbon-aware computing and workload scheduling.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="7" height="9" rx="1.5" />
        <rect x="14" y="3" width="7" height="5" rx="1.5" />
        <rect x="14" y="12" width="7" height="9" rx="1.5" />
        <rect x="3" y="16" width="7" height="5" rx="1.5" />
      </svg>
    ),
  },
  {
    path: "/workloads",
    label: "Workloads",
    group: "OPERATIONS",
    subtitle: "Submit DAG workflows, filter tasks, inspect specs, and manage lifecycles.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
        <rect x="8" y="2" width="8" height="4" rx="1" />
        <path d="m9 14 2 2 4-4" />
      </svg>
    ),
  },
  {
    path: "/grid",
    label: "Grid Intelligence",
    group: "OPERATIONS",
    subtitle: "Regional carbon intensity forecast, uncertainty envelope, and signal gaps.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 3v18h18" />
        <path d="m19 9-5 5-4-4-3 3" />
      </svg>
    ),
  },
  {
    path: "/workers",
    label: "Worker Fleet",
    group: "INFRASTRUCTURE",
    subtitle: "Compute node health, core/memory reservations, and mode profiles.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <rect x="2" y="3" width="20" height="8" rx="2" />
        <rect x="2" y="13" width="20" height="8" rx="2" />
        <line x1="6" y1="7" x2="6.01" y2="7" />
        <line x1="6" y1="17" x2="6.01" y2="17" />
      </svg>
    ),
  },
  {
    path: "/scheduling",
    label: "Scheduling Studio",
    group: "OPTIMIZATION",
    subtitle: "Worker execution timeline comparing selected vs reference placements.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <line x1="16" y1="2" x2="16" y2="6" />
        <line x1="8" y1="2" x2="8" y2="6" />
        <line x1="3" y1="10" x2="21" y2="10" />
      </svg>
    ),
  },
  {
    path: "/decisions",
    label: "Decision Inspector",
    group: "OPTIMIZATION",
    subtitle: "Plan comparison, empirical guard evidence, verification checks, and fallbacks.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      </svg>
    ),
  },
  {
    path: "/analytics",
    label: "Replay & Analytics",
    group: "OPTIMIZATION",
    subtitle: "Cohort carbon accounting and historical policy replay status.",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
        <line x1="18" y1="20" x2="18" y2="10" />
        <line x1="12" y1="20" x2="12" y2="4" />
        <line x1="6" y1="20" x2="6" y2="14" />
      </svg>
    ),
  },
];

const NAV_GROUPS: { key: RouteMeta["group"]; label: string }[] = [
  { key: "OPERATIONS", label: "Operations" },
  { key: "INFRASTRUCTURE", label: "Infrastructure" },
  { key: "OPTIMIZATION", label: "Optimization" },
];

export default function Layout() {
  const { pathname } = useLocation();
  const [navOpen, setNavOpen] = useState(false);

  const {
    snapshot,
    isMock,
    schedulerStatus,
    loading,
    busy,
    error,
    notice,
    setNotice,
    refresh,
    runAction,
  } = useOperations();

  const currentRoute = ROUTES.find((r) => pathname.startsWith(r.path)) ?? ROUTES[0];

  const connectionState: { label: string; tone: "good" | "warn" | "bad" | "neutral" } = isMock
    ? { label: "Simulated (Mock)", tone: "warn" }
    : error && !snapshot
    ? { label: "Disconnected", tone: "bad" }
    : error
    ? { label: "Degraded", tone: "warn" }
    : snapshot
    ? { label: "Connected", tone: "good" }
    : loading
    ? { label: "Connecting…", tone: "neutral" }
    : { label: "Idle", tone: "neutral" };

  useEffect(() => {
    setNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!navOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  return (
    <div className="app-shell">
      {navOpen && (
        <div
          className="sidebar-backdrop"
          aria-hidden="true"
          onClick={() => setNavOpen(false)}
        />
      )}

      <aside
        id="cp-sidebar"
        className={`sidebar ${navOpen ? "open" : ""}`}
        aria-label="Primary navigation"
      >
        <div className="sidebar-top">
          <div className="sidebar-brand">
            <div className="brand-mark" aria-hidden="true">
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
              </svg>
            </div>
            <div className="brand-copy">
              <div className="brand-title">Carbon Paradox</div>
              <div className="brand-sub">Carbon-Aware Compute Control</div>
            </div>
            <button
              type="button"
              className="sidebar-close"
              aria-label="Close navigation menu"
              onClick={() => setNavOpen(false)}
            >
              ✕
            </button>
          </div>

          <nav className="sidebar-nav">
            {NAV_GROUPS.map((group) => {
              const items = ROUTES.filter((r) => r.group === group.key);
              return (
                <div key={group.key} className="nav-group">
                  <div className="nav-group-label">{group.label}</div>
                  <div className="nav-group-items">
                    {items.map((item) => (
                      <NavLink
                        key={item.path}
                        to={item.path}
                        onClick={() => setNavOpen(false)}
                        className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}
                      >
                        <span className="nav-icon" aria-hidden="true">
                          {item.icon}
                        </span>
                        <span className="nav-label">{item.label}</span>
                      </NavLink>
                    ))}
                  </div>
                </div>
              );
            })}
          </nav>
        </div>

        <div className="sidebar-footer">
          <div className="sidebar-footer-card">
            <div className="sidebar-status-row">
              <span className={`badge ${isMock ? "mock" : "live"}`}>
                <span className="badge-dot" aria-hidden="true" />
                {isMock ? "MOCK MODE" : "REPLAY API"}
              </span>
              <span className="meta-pill mono">v1</span>
            </div>
            {snapshot ? (
              <div className="sidebar-telemetry mono">
                <span>{snapshot.zone}</span>
                <span aria-hidden="true">·</span>
                <span>{snapshot.epoch_id}</span>
                <span aria-hidden="true">·</span>
                <span>v{snapshot.op_version}</span>
              </div>
            ) : (
              <div className="sub-cell">Awaiting operations snapshot</div>
            )}
          </div>
        </div>
      </aside>

      <div className="shell-main">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Open navigation menu"
              aria-expanded={navOpen}
              aria-controls="cp-sidebar"
              onClick={() => setNavOpen((v) => !v)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>

            <div className="title-group">
              <nav className="breadcrumbs" aria-label="Breadcrumb">
                <NavLink to="/dashboard">Carbon Paradox</NavLink>
                <span className="crumb-sep" aria-hidden="true">/</span>
                <span className="crumb-group">{currentRoute.group.toLowerCase()}</span>
                <span className="crumb-sep" aria-hidden="true">/</span>
                <span className="crumb-current">{currentRoute.label}</span>
              </nav>
              <div className="title-row">
                <h1>{currentRoute.label}</h1>
              </div>
              <p className="subtitle">{currentRoute.subtitle}</p>
            </div>
          </div>

          <div className="topbar-right">
            <div className="telemetry-strip" aria-label="Control plane status">
              <span
                className={`badge ${isMock ? "mock" : "live"}`}
                title={isMock ? "Running with contract-shaped mock fixtures" : "Using the server-side historical scheduling engine"}
              >
                <span className="badge-dot" aria-hidden="true" />
                {isMock ? "MOCK MODE" : "REPLAY API"}
              </span>

              <span className={`pill ${connectionState.tone}`} title="Backend / stream link state">
                Link: {connectionState.label}
              </span>

              <span className={`badge status-${schedulerStatus.tone}`}>
                <span className="badge-dot" aria-hidden="true" />
                Scheduler: {schedulerStatus.label}
              </span>

              <span className="meta-pill mono" title="Active grid zone and snapshot epoch">
                {snapshot ? `Zone ${snapshot.zone} · ${snapshot.epoch_id} (v${snapshot.op_version})` : "Zone —"}
              </span>
            </div>

            <div className="actions">
              <button
                type="button"
                className="btn-refresh"
                onClick={runAction("refresh", refresh)}
                disabled={busy !== null}
              >
                <svg
                  className={busy === "refresh" ? "spin-icon" : ""}
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                  <path d="M3 3v5h5" />
                  <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                  <path d="M16 16h5v5" />
                </svg>
                <span>{busy === "refresh" ? "Refreshing…" : "Refresh"}</span>
              </button>
              {isMock && api.seedMockDemo && (
                <button
                  type="button"
                  onClick={runAction("seed", api.seedMockDemo, "Loaded v1 mock workflows (all 11 lifecycle states).")}
                  disabled={busy !== null}
                >
                  {busy === "seed" ? "Loading…" : "Load demo workflows"}
                </button>
              )}
              {isMock && api.resetMock && (
                <button
                  type="button"
                  className="ghost"
                  onClick={runAction("reset", api.resetMock, "Reset mock state.")}
                  disabled={busy !== null}
                >
                  {busy === "reset" ? "Resetting…" : "Reset"}
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="page-body">
          {error && (
            <div className="error" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="success-banner" role="status">
              <span>{notice}</span>
              <button type="button" className="btn-ghost-xs" onClick={() => setNotice("")}>
                Dismiss
              </button>
            </div>
          )}

          <ReplayControls />
          <Outlet />
        </main>
      </div>
    </div>
  );
}
