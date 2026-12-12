"""Strict national NESO forecast adapter; actual labels never enter a Forecast."""
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal
from hashlib import sha256
import json
from time import time_ns
from urllib.request import Request, urlopen
from typing import TYPE_CHECKING
if TYPE_CHECKING:
    from carbon.evidence.settlement import RetrospectiveGrid
from carbon.grid.forecast import Forecast, GridSlot

STEP_MS = 1800000
MAX_BODY = 1048576
HOST = 'https://api.carbonintensity.org.uk'

class GridFetchError(ValueError):
    pass

@dataclass(frozen=True, slots=True)
class CapturedForecast:
    signal: Forecast
    source_url: str
    body_sha256: str
    raw: bytes

def _stamp(text):
    if not isinstance(text, str):
        raise ValueError('missing timestamp')
    dt = datetime.fromisoformat(text.replace('Z','+00:00'))
    if dt.utcoffset() is None or dt.utcoffset().total_seconds() != 0:
        raise ValueError('timestamp must be UTC')
    if dt.microsecond:
        raise ValueError('fractional timestamp')
    return int(dt.timestamp()) * 1000

def normalize(raw: bytes, observed_ms: int, source_url: str) -> CapturedForecast:
    """Use the receipt clock, not target timestamps as a forecast issue time."""
    if not isinstance(raw, bytes) or not raw or len(raw) > MAX_BODY:
        raise GridFetchError('invalid payload size')
    try:
        body = json.loads(raw, parse_float=Decimal)
        rows = body['data']
        if not isinstance(rows,list) or not rows:
            raise ValueError('empty data')
        slots = []
        for row in rows:
            start,end = _stamp(row['from']),_stamp(row['to'])
            if start % STEP_MS or end-start != STEP_MS:
                raise ValueError('invalid interval')
            raw_value = row['intensity']['forecast']
            if raw_value is not None and type(raw_value) not in (int,Decimal):
                raise ValueError('non-numeric forecast')
            value = None if raw_value is None else Decimal(raw_value)
            if value is not None and (not value.is_finite() or value < 0):
                raise ValueError('invalid forecast')
            slots.append(GridSlot(start,end,value))
        slots.sort(key=lambda s:s.start_ms)
        if any(a.end_ms > b.start_ms for a,b in zip(slots,slots[1:])):
            raise ValueError('duplicate/overlapping slot')
        digest = sha256(raw).hexdigest()
        signal = Forecast('GB',f'neso-national-live:{observed_ms}:{digest}',observed_ms,tuple(slots))
        return CapturedForecast(signal,source_url,digest,raw)
    except (ValueError, TypeError, KeyError, AttributeError, ArithmeticError, OverflowError) as exc:
        raise GridFetchError('malformed NESO national forecast') from exc

def fetch_national(*, timeout_s: float = 8.0) -> CapturedForecast:
    """Network I/O belongs outside the scheduling decision. Do not substitute a stale result."""
    if not 0 < timeout_s <= 30:
        raise ValueError('invalid timeout')
    now = time_ns()//1000000
    start = (now//STEP_MS)*STEP_MS
    stamp = datetime.fromtimestamp(start/1000,timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
    url = f'{HOST}/intensity/{stamp}/fw48h'
    try:
        req = Request(url,headers={'Accept':'application/json','User-Agent':'Carbon-Paradox/1.0'})
        with urlopen(req,timeout=timeout_s) as response:
            raw = response.read(MAX_BODY+1)
        received = time_ns()//1000000
    except (OSError,ValueError) as exc:
        raise GridFetchError('NESO request unavailable') from exc
    return normalize(raw,received,url)


def normalize_retrospective(raw: bytes, observed_ms: int, source_url: str):
    """Read actual estimates separately; never fall back to the forecast field."""
    from carbon.evidence.settlement import ActualSlot, RetrospectiveGrid
    if not isinstance(raw,bytes) or not raw or len(raw)>MAX_BODY:
        raise GridFetchError('invalid payload size')
    try:
        rows=json.loads(raw,parse_float=Decimal)['data']
        if not isinstance(rows,list):
            raise ValueError('invalid rows')
        slots=[]
        for row in rows:
            start,end=_stamp(row['from']),_stamp(row['to'])
            if start%STEP_MS or end-start!=STEP_MS:
                raise ValueError('invalid interval')
            # An unfinished window cannot be a mature label.
            if end>observed_ms:
                continue
            value=row['intensity'].get('actual')
            if value is not None and type(value) not in (int,Decimal):
                raise ValueError('invalid actual value')
            value=Decimal(value) if value is not None else None
            if value is not None and (not value.is_finite() or value<0):
                raise ValueError('invalid actual value')
            slots.append(ActualSlot(start,end,value,observed_ms))
        slots.sort(key=lambda s:s.start_ms)
        if any(a.end_ms>b.start_ms for a,b in zip(slots,slots[1:])):
            raise ValueError('duplicate or overlapping actual')
        digest=sha256(raw).hexdigest()
        return RetrospectiveGrid('GB',f'{source_url}#{observed_ms}:{digest}',tuple(slots))
    except (ValueError,TypeError,KeyError,AttributeError,ArithmeticError,OverflowError) as exc:
        raise GridFetchError('malformed retrospective payload') from exc


@dataclass(frozen=True, slots=True)
class CapturedRetrospective:
    grid: 'RetrospectiveGrid'
    source_url: str
    body_sha256: str
    raw: bytes


def fetch_retrospective(anchor_ms: int | None = None, *, timeout_s: float = 8.0) -> CapturedRetrospective:
    """Fetch the 24-hour past window ending at an explicit aligned anchor."""
    if not 0 < timeout_s <= 30:
        raise ValueError('invalid timeout')
    now=time_ns()//1000000
    anchor=(now//STEP_MS)*STEP_MS if anchor_ms is None else anchor_ms
    if anchor%STEP_MS or anchor>now:
        raise ValueError('anchor must be an elapsed half-hour boundary')
    stamp=datetime.fromtimestamp(anchor/1000,timezone.utc).strftime('%Y-%m-%dT%H:%MZ')
    url=f'{HOST}/intensity/{stamp}/pt24h'
    try:
        req=Request(url,headers={'Accept':'application/json','User-Agent':'Carbon-Paradox/1.0'})
        with urlopen(req,timeout=timeout_s) as response:
            raw=response.read(MAX_BODY+1)
        received=time_ns()//1000000
    except (OSError,ValueError) as exc:
        raise GridFetchError('NESO retrospective request unavailable') from exc
    grid=normalize_retrospective(raw,received,url)
    return CapturedRetrospective(grid,url,sha256(raw).hexdigest(),raw)
