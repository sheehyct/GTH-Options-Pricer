"""Independent reference values for the engine tests (scipy, zoneinfo, pandas_market_calendars)."""
import json, math, random, sys
from datetime import datetime, timedelta, timezone, date
from zoneinfo import ZoneInfo
from scipy.stats import norm

ET = ZoneInfo("America/New_York")
out = {}

# 1. cumulative normal
xs = [-40, -12.5, -8, -7.2, -7.07, -6, -4.5, -3, -2, -1, -0.5, -1e-9, 0, 1e-9, 0.25, 0.5, 1, 2, 3, 4.5, 6, 7.07, 7.2, 8, 12.5, 40]
out["cdf"] = [[x, float(norm.cdf(x))] for x in xs]

# 2. Black-Scholes-Merton with continuous yield
random.seed(7)
cases = []
for _ in range(400):
    S = random.choice([7.85, 11.9, 58.8, 157.8, 357.7, 749.5, 2776.0, 7516.0])
    K = S * math.exp(random.uniform(-0.25, 0.25))
    T = random.choice([0.5 / 8760, 3 / 8760, 8 / 8760, 1 / 365, 4.3 / 365, 14 / 365, 45 / 365, 1.2])
    sig = random.choice([0.08, 0.15, 0.22, 0.35, 0.6, 1.1, 2.0])
    r = random.choice([0.0, 0.042]); q = random.choice([0.0, 0.011, 0.05])
    F = S * math.exp((r - q) * T); DF = math.exp(-r * T)
    sd = sig * math.sqrt(T)
    d1 = (math.log(S / K) + (r - q + 0.5 * sig * sig) * T) / sd; d2 = d1 - sd
    call = S * math.exp(-q * T) * norm.cdf(d1) - K * DF * norm.cdf(d2)
    put = K * DF * norm.cdf(-d2) - S * math.exp(-q * T) * norm.cdf(-d1)
    cases.append(dict(S=S, K=K, T=T, sig=sig, r=r, q=q, F=F, DF=DF, call=float(call), put=float(put)))
out["bs"] = cases

# 3. Eastern time conversion across both DST changes
pts = []
t = datetime(2026, 10, 30, 0, 7, tzinfo=timezone.utc)
end = datetime(2027, 3, 20, tzinfo=timezone.utc)
while t < end:
    l = t.astimezone(ET)
    pts.append([int(t.timestamp() * 1000), l.year, l.month, l.day, l.hour * 60 + l.minute, (l.weekday() + 1) % 7])
    t += timedelta(minutes=613)
# dense around the two transitions
for base in (datetime(2026, 11, 1, 4, 0, tzinfo=timezone.utc), datetime(2027, 3, 14, 5, 0, tzinfo=timezone.utc)):
    for k in range(0, 300, 7):
        t = base + timedelta(minutes=k)
        l = t.astimezone(ET)
        pts.append([int(t.timestamp() * 1000), l.year, l.month, l.day, l.hour * 60 + l.minute, (l.weekday() + 1) % 7])
out["et"] = pts

# 4. NYSE holidays and early closes
try:
    import pandas_market_calendars as mcal
    import pandas as pd
    nyse = mcal.get_calendar("NYSE")
    sched = nyse.schedule(start_date="2026-01-01", end_date="2028-12-31")
    days = set(d.date() for d in sched.index)
    closed, early = [], []
    d = date(2026, 1, 1)
    while d <= date(2028, 12, 31):
        if d.weekday() < 5 and d not in days:
            closed.append(d.isoformat())
        d += timedelta(days=1)
    for idx, row in sched.iterrows():
        c = row["market_close"].tz_convert(ET)
        if c.hour < 16:
            early.append(idx.date().isoformat())
    out["holidays"] = dict(closed=closed, early=early, source="pandas_market_calendars")
except Exception as e:  # pragma: no cover
    out["holidays"] = dict(error=str(e))

# 5. Decay clock by brute force, minute by minute (independent of the segment logic under test)
DAYW = [(0, 180, 0.18), (180, 420, 0.21), (420, 480, 0.26), (480, 540, 0.65), (540, 570, 0.27),
        (570, 600, 3.26), (600, 660, 1.56), (660, 720, 0.86), (720, 780, 0.53), (780, 840, 0.39),
        (840, 900, 0.66), (900, 960, 0.84), (960, 1020, 0.38), (1020, 1080, 0.20), (1080, 1200, 0.32), (1200, 1440, 0.18)]
closed_set = set(out["holidays"].get("closed", []))
early_set = set(out["holidays"].get("early", []))

def weight(l):
    m = l.hour * 60 + l.minute
    wd = l.weekday()  # Mon=0
    iso = l.date().isoformat()
    if wd == 5:
        return 0.029
    if wd == 6:
        return 0.029 if m < 1080 else (0.32 if m < 1200 else 0.18)
    if wd == 4 and m >= 1020:
        return 0.029
    if iso in closed_set:
        return 0.10 if m < 1080 else (0.32 if m < 1200 else 0.18)
    if iso in early_set and 780 <= m < 1020:
        return 0.25
    for a, b, w in DAYW:
        if a <= m < b:
            return w
    raise ValueError(m)

def clock(t0, t1):
    tot = 0.0
    t = t0
    while t < t1:
        tot += weight(t.astimezone(ET)) / 60.0
        t += timedelta(minutes=1)
    return tot

def utc(y, mo, d, h, mi):  # Eastern wall time -> UTC
    return datetime(y, mo, d, h, mi, tzinfo=ET).astimezone(timezone.utc)

spans = [
    ("Mon 8:13 -> Mon 16:00 (0DTE)", utc(2026, 11, 16, 8, 13), utc(2026, 11, 16, 16, 0)),
    ("Fri 16:00 -> next Fri 16:00", utc(2026, 11, 13, 16, 0), utc(2026, 11, 20, 16, 0)),
    ("Fri 16:00 -> Mon 9:30 weekend", utc(2026, 11, 13, 16, 0), utc(2026, 11, 16, 9, 30)),
    ("Mon 16:00 -> Tue 9:30 weeknight", utc(2026, 11, 16, 16, 0), utc(2026, 11, 17, 9, 30)),
    ("Sun 21:00 -> Mon 16:00", utc(2026, 11, 15, 21, 0), utc(2026, 11, 16, 16, 0)),
    ("Thanksgiving week Mon 9:30 -> Fri 13:00", utc(2026, 11, 23, 9, 30), utc(2026, 11, 27, 13, 0)),
    ("Christmas week Wed 12:00 -> Mon 16:00", utc(2026, 12, 23, 12, 0), utc(2026, 12, 28, 16, 0)),
    ("Across spring DST Fri 15:00 -> Mon 10:00", utc(2027, 3, 12, 15, 0), utc(2027, 3, 15, 10, 0)),
]
out["clock"] = [dict(name=n, t0=int(a.timestamp() * 1000), t1=int(b.timestamp() * 1000), hours=clock(a, b)) for n, a, b in spans]

json.dump(out, open(sys.argv[1], "w"))
print("cases:", len(out["bs"]), "et points:", len(out["et"]), "holidays:", len(out["holidays"].get("closed", [])), "early:", out["holidays"].get("early"))
