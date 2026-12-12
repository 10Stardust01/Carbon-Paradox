"""Gross attributable execution carbon for constant-power, additive profiles only."""
from decimal import Decimal
from carbon.engine.models import Placement, PlannerRequest
from carbon.grid.forecast import Forecast


def energy_for(r: PlannerRequest, p: Placement) -> Decimal | None:
    values = [q.energy_kwh for q in r.profiles if q.worker_id == p.worker_id
              and q.mode_id == p.mode_id and q.version == p.profile_version
              and q.duration_ms == p.end_ms-p.start_ms and q.cores == p.cores
              and q.memory_mib == p.memory_mib and (not q.job_ids or p.job_id in q.job_ids)]
    if len(values) != 1 or values[0] is None:
        return None
    e = Decimal(str(values[0]))
    return e if e.is_finite() and e >= 0 else None


def placement_grams(r: PlannerRequest, p: Placement, signal: Forecast) -> Decimal | None:
    energy = energy_for(r, p)
    if energy is None or p.end_ms <= p.start_ms:
        return None
    weighted = Decimal(0)
    covered = 0
    for s in signal.slots:
        dt = max(0, min(p.end_ms, s.end_ms) - max(p.start_ms, s.start_ms))
        if dt:
            if s.intensity is None:
                return None
            covered += dt
            weighted += s.intensity * dt
    duration = p.end_ms - p.start_ms
    return energy * weighted / duration if covered == duration else None


def audit_grams(r: PlannerRequest, plan: tuple[Placement, ...], signal: Forecast) -> Decimal | None:
    """Recompute entire plan by interval sweep, without candidate cost arrays."""
    total = Decimal(0)
    for p in plan:
        e = energy_for(r, p)
        if e is None or p.end_ms <= p.start_ms:
            return None
        cursor = p.start_ms
        for s in signal.slots:
            if s.end_ms <= cursor or s.start_ms >= p.end_ms:
                continue
            if s.start_ms > cursor or s.intensity is None:
                return None
            end = min(p.end_ms, s.end_ms)
            total += e * (end-cursor) * s.intensity / (p.end_ms-p.start_ms)
            cursor = end
            if cursor == p.end_ms:
                break
        if cursor != p.end_ms:
            return None
    return total
