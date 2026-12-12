"""Frozen national archive reconstruction adapted from the original paired study."""
from hashlib import sha1
from datetime import datetime, timezone
import sqlite3
from contextlib import closing


EXPECTED = {
    "09": "1d2ebec87eff09c5cb984c82a4f0c7498b648730",
    "10": "3099c13c88417f5b8edd2810d0c484550e948e10",
    "11": "84ab2012201ebd4d86ddf8065cb13b53611e4e33",
}
SLOT = 1800


def observations(root, month):
    path = root / f"national_2026-{month}.sqlite"
    data = path.read_bytes()
    if sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest() != EXPECTED[month]:
        raise ValueError("archive revision changed")
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as db:
        rows = {(w,c):(f,a) for w,c,f,a in db.execute("select * from national_intensity")}
        captures = db.execute("select capture_utc,observed_utc,endpoint,window_first_utc,window_last_utc from captures where source='live' and observed_utc is not null order by observed_utc").fetchall()
    actual = {}
    for c,obs,ep,first,last in captures:
        if ep == "national_pt24h":
            for w in range(first,last+SLOT,SLOT):
                a = rows.get((w,c),(None,None))[1]
                if obs >= w+SLOT and a is not None:
                    actual[w] = (a,obs)
    for c,obs,ep,first,last in captures:
        if ep != "national_fw48h":
            continue
        w = ((obs+SLOT-1)//SLOT)*SLOT
        if datetime.fromtimestamp(w,timezone.utc).month != int(month):
            continue
        times = list(range(w,w+12*SLOT,SLOT))
        f = [rows.get((t,c),(None,None))[0] for t in times]
        if first <= w and last >= times[-1] and None not in f and all(t in actual for t in times):
            yield obs,f,[actual[t][0] for t in times],max(actual[t][1] for t in times)
