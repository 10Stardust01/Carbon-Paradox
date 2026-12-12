"""Read-only research audit. Usage: python audit_archive.py DIRECTORY_WITH_THREE_DBS"""
from collections import Counter
from datetime import datetime, timezone
from hashlib import sha1
from pathlib import Path
import sqlite3
import sys

EXPECTED = {
    "09": "1d2ebec87eff09c5cb984c82a4f0c7498b648730",
    "10": "3099c13c88417f5b8edd2810d0c484550e948e10",
    "11": "84ab2012201ebd4d86ddf8065cb13b53611e4e33",
}
SLOT = 1800


def utc(epoch):
    return datetime.fromtimestamp(epoch, timezone.utc).isoformat()


def audit(directory, month, expected):
    path = directory / f"national_2026-{month}.sqlite"
    raw = path.read_bytes()
    blob = sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()
    if blob != expected:
        raise ValueError(f"{path}: unexpected archive revision {blob}")
    db = sqlite3.connect(path.as_uri() + "?mode=ro", uri=True)
    rows = db.execute("SELECT window_utc,capture_utc,forecast,actual FROM national_intensity").fetchall()
    captures = db.execute("SELECT capture_utc,observed_utc,endpoint,window_first_utc,window_last_utc FROM captures WHERE source='live' AND observed_utc IS NOT NULL").fetchall()
    values = {(w, c): (f, a) for w, c, f, a in rows}
    actuals = {}
    for c, observed, endpoint, first, last in sorted(captures, key=lambda row: row[1]):
        if endpoint == "national_pt24h":
            for w in range(first, last + SLOT, SLOT):
                actual = values.get((w, c), (None, None))[1]
                if actual is not None and observed >= w + SLOT:
                    actuals[w] = actual
    counts = Counter()
    baseline = 0
    net = 0
    policies = {}
    for c, observed, endpoint, first, last in captures:
        if endpoint != "national_fw48h":
            continue
        start = ((observed + SLOT - 1) // SLOT) * SLOT
        windows = range(start, start + 12 * SLOT, SLOT)
        if datetime.fromtimestamp(start, timezone.utc).month != int(month):
            continue
        forecasts = [values.get((w, c), (None, None))[0] for w in windows]
        if first > start or last < windows[-1] or None in forecasts or any(w not in actuals for w in windows):
            counts["excluded"] += 1
            continue
        f = [(a+b)/2 for a,b in zip(forecasts,forecasts[1:])]
        actual = [actuals[w] for w in windows]
        a = [(x+y)/2 for x,y in zip(actual,actual[1:])]
        best = min(range(len(f)), key=f.__getitem__)
        delta = a[0] - a[best]
        shifted = best > 0
        for overhead in (0, 5, 10, 20, 40):
            for policy, choice in (
                ("forecast", best),
                ("cost_aware", min(range(len(f)), key=lambda i: f[i] + overhead * (i > 0))),
                ("oracle", min(range(len(a)), key=lambda i: a[i] + overhead * (i > 0))),
            ):
                result = policies.setdefault((overhead, policy), Counter())
                gain = a[0] - a[choice] - overhead * (choice > 0)
                result["shifted"] += choice > 0
                result["harm"] += gain < 0
                result["gain_g"] += gain
        baseline += a[0]
        net += delta - 10 * shifted
        counts["eligible"] += 1
        counts["shifted"] += shifted
        counts["reversal_strict"] += f[best] < f[0] and delta < 0
        counts["harm_with_10g"] += shifted and delta < 10
        if utc(observed).startswith("2026-11-17T02:53"):
            print("case", utc(observed),utc(start),utc(start+best*SLOT),f[0],f[best],a[0],a[best])
    print(month, "records", len(rows), "scored_windows",len(actuals),dict(counts),"baseline_g",baseline,"net_g",net)
    if month == "11":
        for key, result in policies.items():
            print(*key, dict(result), round(100 * result["gain_g"] / baseline, 3))
    db.close()


if __name__ == "__main__":
    for month, expected in EXPECTED.items():
        audit(Path(sys.argv[1]).resolve(), month, expected)
