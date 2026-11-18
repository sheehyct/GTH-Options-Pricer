"""Recompute the page's value-over-time table independently (scipy + brute-force clock) and compare."""
import json, math, sys
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from scipy.stats import norm
from scipy.optimize import brentq
sys.path.insert(0, 'test')
ET = ZoneInfo("America/New_York")
ref = json.load(open('test/ref.json'))
closed_set, early_set = set(ref["holidays"]["closed"]), set(ref["holidays"]["early"])
DAYW = [(0, 180, 0.18), (180, 420, 0.21), (420, 480, 0.26), (480, 540, 0.65), (540, 570, 0.27), (570, 600, 3.26), (600, 660, 1.56), (660, 720, 0.86), (720, 780, 0.53), (780, 840, 0.39), (840, 900, 0.66), (900, 960, 0.84), (960, 1020, 0.38), (1020, 1080, 0.20), (1080, 1200, 0.32), (1200, 1440, 0.18)]
def weight(l):
    m, wd, iso = l.hour * 60 + l.minute, l.weekday(), l.date().isoformat()
    if wd == 5: return 0.029
    if wd == 6: return 0.029 if m < 1080 else (0.32 if m < 1200 else 0.18)
    if wd == 4 and m >= 1020: return 0.029
    if iso in closed_set: return 0.10 if m < 1080 else (0.32 if m < 1200 else 0.18)
    if iso in early_set and 780 <= m < 1020: return 0.25
    for a, b, w in DAYW:
        if a <= m < b: return w
def clock_ms(t0, t1):
    """market-hours between two epoch-ms instants, integrated second-accurately at minute boundaries"""
    tot, t = 0.0, t0
    while t < t1:
        nxt = min(t1, (t // 60000 + 1) * 60000)
        tot += weight(datetime.fromtimestamp(t / 1000, tz=timezone.utc).astimezone(ET)) * (nxt - t) / 3600000
        t = nxt
    return tot
YEAR = 365 * 86400000
def bs(cp, F, K, V, DF):
    if V <= 1e-14: return DF * max(cp * (F - K), 0)
    sd = math.sqrt(V); d1 = (math.log(F / K) + V / 2) / sd; d2 = d1 - sd
    return DF * cp * (F * norm.cdf(cp * d1) - K * norm.cdf(cp * d2))
worst_all = 0
for o in json.load(open('test/e2e.json')):
    now, exp, r, q, K, cp = o["now"], o["exp"], o["r"], o["q"], o["K"], o["cp"]
    T = (exp - now) / YEAR; V0 = o["iv"] ** 2 * T
    idx = o["cls"] == "index"; b = 0 if o["vix"] else r - q
    def pv(t): return sum(d["amt"] * math.exp(-r * (d["t"] - t) / YEAR) for d in o["divs"] if t < d["t"] <= exp)
    def fwd(S, t):
        rem = (exp - t) / YEAR
        return S * math.exp(b * rem) if idx else (S - pv(t)) * math.exp(r * rem)
    total = clock_ms(now, exp) if o["clock"] == "market" else (exp - now) / 3600000
    worst = 0; n = 0
    cut = o["half"] if o["exitBid"] else 0
    for j, t in enumerate(o["cols"]):
        rem = clock_ms(t, exp) if o["clock"] == "market" else (exp - t) / 3600000
        frac = rem / total if total > 0 else 0
        for row in o["rows"]:
            S = row["S"]
            if t >= exp: v = max(cp * (S - K), 0)
            else:
                v = bs(cp, fwd(S, t), K, V0 * frac, math.exp(-r * (exp - t) / YEAR))
                if not o["euro"]: v = max(v, cp * (S - K))
                if cut: v = max(v - cut, 0)
            worst = max(worst, abs(v - row["v"][j])); n += 1
            pl = (v - o["entry"]) * 100 * o["qty"]
            worst = max(worst, abs(pl - row["pl"][j]) / 100)
    # greeks by finite difference on the independent pricer
    f0 = fwd(o["S0"], now); DF = math.exp(-r * T)
    h = o["S0"] * 1e-5
    d_num = (bs(cp, fwd(o["S0"] + h, now), K, V0, DF) - bs(cp, fwd(o["S0"] - h, now), K, V0, DF)) / (2 * h)
    v_num = (bs(cp, f0, K, (o["iv"] + 0.0001) ** 2 * T, DF) - bs(cp, f0, K, (o["iv"] - 0.0001) ** 2 * T, DF)) / 0.0002 * 0.01
    line = f'{o["tk"]:4s} {"call" if cp > 0 else "put ":4s} {K:<7g} {o["clock"]:8s} cells {n:4d}  max |diff| ${worst:.2e}  F0 diff {abs(f0 - o["F0"]):.1e}  delta {o["delta"]:+.4f} vs {d_num:+.4f}  vega {o["vega"]:.4f} vs {v_num:.4f}'
    if o["ref"]:
        R = o["ref"]; Tc = (exp - R["t"]) / YEAR; DFc = math.exp(-r * Tc); Fc = fwd(R["und"], R["t"])
        lo_ = DFc * max(cp * (Fc - K), 0)
        sig = brentq(lambda s: bs(cp, Fc, K, s * s * Tc, DFc) - R["opt"], 1e-4, 20)
        ratio = (clock_ms(now, exp) / clock_ms(R["t"], exp)) if o["clock"] == "market" else (exp - now) / (exp - R["t"])
        Vn = sig * sig * Tc * ratio
        pxn = bs(cp, o["F0"], K, Vn, DF)
        if not o["euro"]: pxn = max(pxn, cp * (o["S0"] - K))
        line += f'  ref iv {abs(sig - R["ivClose"]):.1e} now {abs(math.sqrt(Vn / T) - R["ivNow"]):.1e} px {abs(pxn - R["px"]):.1e}'
        worst = max(worst, abs(pxn - R["px"]))
    print(line)
    worst_all = max(worst_all, worst, abs(f0 - o["F0"]), abs(d_num - o["delta"]), abs(v_num - o["vega"]))
print('largest discrepancy anywhere:', f'{worst_all:.2e}')
sys.exit(0 if worst_all < 1e-4 else 1)
