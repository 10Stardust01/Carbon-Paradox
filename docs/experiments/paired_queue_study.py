"""Small exhaustive historical study. Usage: python paired_queue_study.py ARCHIVE_DIR"""
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
import sys
from statistics import mean

from audit_archive import EXPECTED, SLOT
from hashlib import sha1


def observations(root, month):
    path = root / f"national_2026-{month}.sqlite"
    data = path.read_bytes()
    if sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest() != EXPECTED[month]:
        raise ValueError("archive revision changed")
    with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) as db:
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


BASE = (0,2)
PLANS = [(a,b) for a in range(7) for b in range(10) if a+2 <= b or b+3 <= a]


def grams(plan, signal):
    a,b = plan
    return 0.5*(sum(signal[a:a+2])+sum(signal[b:b+3])) + 10*((a!=0)+(b!=2))


def day_vectors(records, clock):
    by_day = defaultdict(list)
    for observed,f,a,mature in records:
        if mature < clock:
            by_day[observed//86400].append((observed,[y-x for x,y in zip(f,a)]))
    # One vector per historical UTC day, circular nearest observation time.
    def distance(item):
        delta = abs(item[0]%86400 - clock%86400)
        return min(delta,86400-delta),item[0]
    return [min(day,key=distance)[1] for day in by_day.values()]


def run(root):
    fit,guard,test = [list(observations(root,m)) for m in EXPECTED]
    totals = defaultdict(list)
    for obs,f,a,_ in test:
        train = day_vectors(fit,obs)
        audit = day_vectors(guard,obs)
        adjusted = [max(0,x+mean(col)) for x,col in zip(f,zip(*train))]
        point = min(PLANS,key=lambda p:(grams(p,f),p))
        proposed = min(PLANS,key=lambda p:(grams(p,adjusted),p))
        gains = []
        for vector in audit:
            signal = [max(0,x+e) for x,e in zip(f,vector)]
            gains.append(grams(BASE,signal)-grams(proposed,signal))
        rank = (len(gains)+9)//10
        take = len(gains)>=20 and mean(gains)>0 and sorted(gains)[rank-1]>0
        oracle = min(PLANS,key=lambda p:(grams(p,a),p))
        for name,plan in (("immediate",BASE),("point_net",point),("adjusted",proposed),("guard",proposed if take else BASE),("oracle",oracle)):
            totals[name].append((plan!=BASE,grams(BASE,a)-grams(plan,a),grams(plan,a)))
    for name,rows in totals.items():
        print(name,len(rows),sum(r[0] for r in rows),sum(r[1]<0 for r in rows),sum(r[1] for r in rows),sum(r[2] for r in rows))


if __name__ == "__main__":
    run(Path(sys.argv[1]).resolve())
