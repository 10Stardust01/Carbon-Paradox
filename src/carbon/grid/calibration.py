"""Match mature GB national archive residuals by lead and time of day.

The frozen archive is loaded outside the planner. Full trajectory slices, not
independent errors per slot, are used. Never extrapolate to other zones.
"""
from dataclasses import dataclass, replace
from decimal import Decimal
from collections import defaultdict
from contextlib import closing
from datetime import datetime, timezone
from hashlib import sha1
from pathlib import Path
import sqlite3
from carbon.engine.guard import ResidualEpisode
from carbon.grid.forecast import Forecast
from carbon.grid.history import EXPECTED

STEP = 1800000
DAY = 86400000
# Current partial half-hour plus twelve complete future intervals.
WIDTH = 13

@dataclass(frozen=True, slots=True)
class ArchiveVector:
    observed_ms: int
    errors: tuple[Decimal | None, ...]
    matured_ms: tuple[int | None, ...]

@dataclass(frozen=True, slots=True)
class MatchedCalibration:
    signal: Forecast
    proposal: tuple[ResidualEpisode, ...]
    authorization: tuple[ResidualEpisode, ...]

def _read(path: Path, month: str, expected_sha: str) -> tuple[ArchiveVector, ...]:
    raw = path.read_bytes()
    if sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest() != expected_sha:
        raise ValueError('archive revision changed')
    with closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True)) as db:
        rows = {(w,c):(f,a) for w,c,f,a in db.execute('select * from national_intensity')}
        captures = db.execute("""select capture_utc,observed_utc,endpoint,window_first_utc,window_last_utc
            from captures where source='live' and observed_utc is not null
            order by observed_utc,capture_utc""").fetchall()
    labels = {}
    for c,obs,ep,first,last in captures:
        if ep == 'national_pt24h':
            for t in range(first,last+1800,1800):
                a = rows.get((t,c),(None,None))[1]
                if a is not None and obs >= t+1800:
                    labels[t] = (a,obs)
    result = []
    for c,obs,ep,first,last in captures:
        if ep != 'national_fw48h':
            continue
        start = obs//1800*1800
        if datetime.fromtimestamp(start,timezone.utc).month != int(month):
            continue
        errors,maturity = [],[]
        for t in range(start,start+WIDTH*1800,1800):
            f = rows.get((t,c),(None,None))[0]
            a,label_obs = labels.get(t,(None,None))
            if not first <= t <= last or f is None or a is None:
                errors.append(None); maturity.append(None)
            else:
                errors.append(Decimal(str(a))-Decimal(str(f)))
                maturity.append(label_obs*1000)
        if any(x is not None for x in errors):
            result.append(ArchiveVector(obs*1000,tuple(errors),tuple(maturity)))
    return tuple(result)

def _choose(records, offset, count, target_ms, cutoff_ms):
    by_day = defaultdict(list)
    for record in records:
        errors = record.errors[offset:offset+count]
        matured = record.matured_ms[offset:offset+count]
        if (len(errors) != count or len(matured) != count
                or any(e is None or not e.is_finite() for e in errors)
                or any(t is None or t <= record.observed_ms or t >= cutoff_ms for t in matured)):
            continue
        day = record.observed_ms//DAY
        episode = ResidualEpisode(f'neso-national:{record.observed_ms}:{offset}:{count}',
                                  day,'GB',record.observed_ms,max(matured),errors)
        by_day[day].append(episode)
    def distance(e):
        delta = abs(e.observed_ms%DAY-target_ms%DAY)
        return min(delta,DAY-delta),e.observed_ms
    return tuple(min(by_day[d],key=distance) for d in sorted(by_day))

@dataclass(frozen=True, slots=True)
class ArchiveCalibration:
    proposal: tuple[ArchiveVector, ...]
    authorization: tuple[ArchiveVector, ...]

    @classmethod
    def load(cls, root: Path):
        return cls(*(_read(root/f'national_2026-{m}.sqlite',m,EXPECTED[m])
                     for m in ('09','10')))

    def match(self, signal: Forecast, decision_ms: int, *, max_age_ms=3600000):
        """Use a contiguous bounded horizon matching forecast issue-relative slots.
        
        If earlier occupied slots or long jobs are not covered, the planner
        will retain its reference. No cross-region or future-label substitution.
        """
        if (not signal.usable('GB',decision_ms,max_age_ms)
                or not signal.capture_id.startswith(('neso-national:','neso-national-live:'))
                or not self.authorization):
            return None
        origin = signal.observed_ms//STEP*STEP
        current = decision_ms//STEP*STEP
        if not origin <= current < origin+WIDTH*STEP:
            return None
        slots = tuple(s for s in signal.slots if current <= s.start_ms < origin+WIDTH*STEP)
        if (not slots or slots[0].start_ms != current
                or any(s.end_ms-s.start_ms != STEP or s.intensity is None for s in slots)
                or any(a.end_ms != b.start_ms for a,b in zip(slots,slots[1:]))):
            return None
        offset = (current-origin)//STEP
        if len(slots)>WIDTH-offset:
            return None
        # Purge proposal labels before the earliest authorization observation.
        split = min(r.observed_ms for r in self.authorization)
        p = _choose(self.proposal,offset,len(slots),signal.observed_ms,min(split,decision_ms))
        a = _choose(self.authorization,offset,len(slots),signal.observed_ms,decision_ms)
        return MatchedCalibration(replace(signal,slots=slots),p,a)
