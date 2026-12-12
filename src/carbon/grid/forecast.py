"""Immutable, single-vintage GB forecast; no retrospective labels in planner input."""
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
import sqlite3
from contextlib import closing


@dataclass(frozen=True, slots=True)
class GridSlot:
    start_ms: int
    end_ms: int
    intensity: Decimal | None


@dataclass(frozen=True, slots=True)
class Forecast:
    zone: str
    capture_id: str
    observed_ms: int
    slots: tuple[GridSlot, ...]
    unit: str = 'gCO2/kWh'

    def usable(self, zone: str, now_ms: int, max_age_ms: int) -> bool:
        return (bool(self.capture_id) and bool(self.slots) and self.zone == zone and self.unit == 'gCO2/kWh'
                and 0 <= now_ms - self.observed_ms <= max_age_ms
                and all(s.start_ms < s.end_ms and (s.intensity is None or
                    (s.intensity.is_finite() and s.intensity >= 0)) for s in self.slots)
                and all(a.end_ms <= b.start_ms for a, b in zip(self.slots, self.slots[1:])))


def gb_as_of(path: Path, now_ms: int) -> Forecast | None:
    """Choose the latest observed forward vintage, not the nominal issue time."""
    with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)) as db:
        capture = db.execute('''SELECT capture_utc, observed_utc FROM captures
            WHERE source='live' AND endpoint='national_fw48h' AND observed_utc <= ?
            ORDER BY observed_utc DESC, capture_utc DESC LIMIT 1''', (now_ms // 1000,)).fetchone()
        if capture is None:
            return None
        nominal, observed = capture
        rows = db.execute('''SELECT window_utc, forecast FROM national_intensity
            WHERE capture_utc=? ORDER BY window_utc''', (nominal,)).fetchall()
    return Forecast('GB', f'neso-national:{nominal}:{observed}', observed * 1000,
                    tuple(GridSlot(w*1000, (w+1800)*1000, None if f is None else Decimal(f)) for w, f in rows))
