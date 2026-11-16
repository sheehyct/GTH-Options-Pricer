/* Pricing engine: option math, US market calendar, market-hours decay clock, contract helpers.
   Pure functions, no DOM. Times are epoch milliseconds; "ET" means US Eastern wall-clock time. */
(function (root) {
  'use strict';
  var E = {};
  var MIN = 60000, HOUR = 3600000, DAY = 86400000, YEAR = 365 * DAY;
  E.MIN = MIN; E.HOUR = HOUR; E.DAY = DAY; E.YEAR = YEAR;

  /* ------------------------------------------------------------------ normal distribution */
  E.pdf = function (x) { return Math.exp(-0.5 * x * x) / 2.5066282746310002; };

  // Double-precision cumulative normal (Hart's rational approximation, as published by G. West).
  E.cdf = function (x) {
    var ax = Math.abs(x), c, b;
    if (ax > 37) { c = 0; }
    else {
      var e = Math.exp(-ax * ax / 2);
      if (ax < 7.07106781186547) {
        b = 3.52624965998911e-02 * ax + 0.700383064443688;
        b = b * ax + 6.37396220353165;
        b = b * ax + 33.912866078383;
        b = b * ax + 112.079291497871;
        b = b * ax + 221.213596169931;
        b = b * ax + 220.206867912376;
        c = e * b;
        b = 8.83883476483184e-02 * ax + 1.75566716318264;
        b = b * ax + 16.064177579207;
        b = b * ax + 86.7807322029461;
        b = b * ax + 296.564248779674;
        b = b * ax + 637.333633378831;
        b = b * ax + 793.826512519948;
        b = b * ax + 440.413735824752;
        c = c / b;
      } else {
        b = ax + 0.65;
        b = ax + 4 / b;
        b = ax + 3 / b;
        b = ax + 2 / b;
        b = ax + 1 / b;
        c = e / b / 2.506628274631;
      }
    }
    return x > 0 ? 1 - c : c;
  };

  /* ------------------------------------------------------------------ Black pricing on a forward
     cp: +1 call, -1 put. F: forward to expiry. K: strike. V: total variance to expiry (sigma^2 * T).
     DF: discount factor to expiry. Working in total variance lets the decay clock reshape time. */
  E.price = function (cp, F, K, V, DF) {
    if (!(F > 0) || !(K > 0)) return NaN;
    if (!(V > 1e-14)) return DF * Math.max(cp * (F - K), 0);
    var sd = Math.sqrt(V);
    var d1 = (Math.log(F / K) + 0.5 * V) / sd, d2 = d1 - sd;
    return DF * cp * (F * E.cdf(cp * d1) - K * E.cdf(cp * d2));
  };

  E.d1 = function (F, K, V) { var sd = Math.sqrt(V); return (Math.log(F / K) + 0.5 * V) / sd; };

  // Total standard deviation (sigma * sqrt(T)) implied by a price. NaN when the price is at or
  // below discounted intrinsic value, or above the no-arbitrage ceiling.
  E.impliedSd = function (cp, price, F, K, DF) {
    if (!(price > 0) || !(F > 0) || !(K > 0)) return NaN;
    var intrinsic = DF * Math.max(cp * (F - K), 0);
    var ceiling = DF * (cp > 0 ? F : K);
    if (!(price > intrinsic + 1e-9) || !(price < ceiling)) return NaN;
    var lo = 1e-7, hi = 12, sd = Math.min(Math.max(2.5066282746 * (price - intrinsic * 0.5) / (DF * F), 1e-4), 4);
    for (var i = 0; i < 120; i++) {
      var diff = E.price(cp, F, K, sd * sd, DF) - price;
      if (Math.abs(diff) < 1e-11 * Math.max(1, price)) break;
      if (diff > 0) hi = sd; else lo = sd;
      var vega = DF * F * E.pdf(E.d1(F, K, sd * sd));
      var next = vega > 1e-14 ? sd - diff / vega : NaN;
      if (!(next > lo && next < hi)) next = 0.5 * (lo + hi);
      if (Math.abs(next - sd) < 1e-13) { sd = next; break; }
      sd = next;
    }
    return sd;
  };

  /* ------------------------------------------------------------------ calendar (US Eastern, NYSE) */
  function dnOf(y, m, d) { return Math.round(Date.UTC(y, m - 1, d) / DAY); }
  function ymd(dn) {
    var t = new Date(dn * DAY);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), dow: t.getUTCDay(), dn: dn };
  }
  function nthDow(y, m, dow, n) {
    var first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    return 1 + ((dow - first + 7) % 7) + (n - 1) * 7;
  }
  function lastDow(y, m, dow) {
    var last = new Date(Date.UTC(y, m, 0));
    return last.getUTCDate() - ((last.getUTCDay() - dow + 7) % 7);
  }
  E.dnOf = dnOf; E.ymd = ymd; E.nthDow = nthDow;

  // Minutes to add to UTC to get Eastern wall time (-240 in daylight time, -300 in standard time).
  E.etOffset = function (ms) {
    var y = new Date(ms).getUTCFullYear();
    var start = Date.UTC(y, 2, nthDow(y, 3, 0, 2), 7, 0);   // 2:00 EST, second Sunday of March
    var end = Date.UTC(y, 10, nthDow(y, 11, 0, 1), 6, 0);   // 2:00 EDT, first Sunday of November
    return (ms >= start && ms < end) ? -240 : -300;
  };
  E.et = function (ms) {
    var t = new Date(ms + E.etOffset(ms) * MIN);
    return {
      y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), dow: t.getUTCDay(),
      min: t.getUTCHours() * 60 + t.getUTCMinutes(), sec: t.getUTCSeconds(),
      dn: Math.floor(t.getTime() / DAY)
    };
  };
  // Epoch ms for an Eastern wall-clock date and minute-of-day (minute may run past 1440).
  E.etMs = function (y, m, d, minOfDay) {
    var base = Date.UTC(y, m - 1, d, 0, 0) + minOfDay * MIN;
    var a = base + 300 * MIN;
    return E.etOffset(a) === -300 ? a : base + 240 * MIN;
  };
  E.etMsDn = function (dn, minOfDay) { var p = ymd(dn); return E.etMs(p.y, p.m, p.d, minOfDay); };

  function easter(y) {
    var a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
      f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30,
      i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7,
      m = Math.floor((a + 11 * h + 22 * l) / 451);
    return { m: Math.floor((h + l - 7 * m + 114) / 31), d: ((h + l - 7 * m + 114) % 31) + 1 };
  }
  var holidayCache = {};
  function yearHolidays(y) {
    if (holidayCache[y]) return holidayCache[y];
    var closed = {}, early = {};
    function dow(n) { return new Date(n * DAY).getUTCDay(); }
    function observed(n, satToFri) { var w = dow(n); return w === 0 ? n + 1 : (w === 6 ? (satToFri ? n - 1 : null) : n); }
    var n = observed(dnOf(y, 1, 1), false); if (n !== null) closed[n] = 1;        // New Year's Day
    closed[dnOf(y, 1, nthDow(y, 1, 1, 3))] = 1;                                   // Martin Luther King Jr. Day
    closed[dnOf(y, 2, nthDow(y, 2, 1, 3))] = 1;                                   // Presidents' Day
    var e = easter(y); closed[dnOf(y, e.m, e.d) - 2] = 1;                         // Good Friday
    closed[dnOf(y, 5, lastDow(y, 5, 1))] = 1;                                     // Memorial Day
    closed[observed(dnOf(y, 6, 19), true)] = 1;                                   // Juneteenth
    closed[observed(dnOf(y, 7, 4), true)] = 1;                                    // Independence Day
    closed[dnOf(y, 9, nthDow(y, 9, 1, 1))] = 1;                                   // Labor Day
    var tg = dnOf(y, 11, nthDow(y, 11, 4, 4)); closed[tg] = 1; early[tg + 1] = 1; // Thanksgiving, early Friday
    closed[observed(dnOf(y, 12, 25), true)] = 1;                                  // Christmas
    var ce = dnOf(y, 12, 24), w = dow(ce); if (w >= 1 && w <= 4) early[ce] = 1;   // Christmas Eve
    var j3 = dnOf(y, 7, 3); w = dow(j3); if (w >= 1 && w <= 4) early[j3] = 1;     // July 3
    holidayCache[y] = { closed: closed, early: early };
    return holidayCache[y];
  }
  // 'closed' (weekend or holiday), 'early' (13:00 close) or 'full'
  E.dayType = function (dn) {
    var p = ymd(dn);
    if (p.dow === 0 || p.dow === 6) return 'closed';
    var h = yearHolidays(p.y);
    // New Year's Day observed on a Monday belongs to the next year's rule set already; a Friday
    // Dec 31 is never a holiday under the NYSE rule, so one year's table is enough.
    if (h.closed[dn]) return 'closed';
    if (h.early[dn]) return 'early';
    return 'full';
  };
  E.isTrading = function (dn) { return E.dayType(dn) !== 'closed'; };
  E.closeMin = function (dn) { return E.dayType(dn) === 'early' ? 780 : 960; };
  E.nextTrading = function (dn) { do { dn++; } while (!E.isTrading(dn)); return dn; };
  E.prevTrading = function (dn) { do { dn--; } while (!E.isTrading(dn)); return dn; };
  // Most recent regular session that has finished: { dn, closeMs }
  E.lastSession = function (ms) {
    var e = E.et(ms), dn = e.dn;
    if (!(E.isTrading(dn) && e.min >= E.closeMin(dn))) dn = E.prevTrading(dn);
    return { dn: dn, closeMs: E.etMsDn(dn, E.closeMin(dn)) };
  };
  E.isRTH = function (ms) {
    var e = E.et(ms);
    return E.isTrading(e.dn) && e.min >= 570 && e.min < E.closeMin(e.dn);
  };

  /* ------------------------------------------------------------------ decay clock
     Weight of one hour of the day relative to an average regular-session hour, measured as the
     share of realised variance in ES futures 30-minute bars (5,000 bars, about 108 sessions to
     16 Nov 2026). Overnight and weekend hours count for less, the first hour after the open for
     much more. Option value is spread over the remaining clock instead of over wall-clock time. */
  E.WEIGHTS = {
    day: [
      [0, 180, 0.18], [180, 420, 0.21], [420, 480, 0.26], [480, 540, 0.65], [540, 570, 0.27],
      [570, 600, 3.26], [600, 660, 1.56], [660, 720, 0.86], [720, 780, 0.53], [780, 840, 0.39],
      [840, 900, 0.66], [900, 960, 0.84],
      [960, 1020, 0.38], [1020, 1080, 0.20], [1080, 1200, 0.32], [1200, 1440, 0.18]
    ],
    weekend: 0.029,      // Friday 17:00 to Sunday 18:00, futures shut
    holiday: 0.10,       // weekday market holiday, thin futures trade
    afterEarly: 0.25     // after a 13:00 close
  };
  function daySegs(dn) {
    var W = E.WEIGHTS, p = ymd(dn), type = E.dayType(dn), segs, eve = [[1080, 1200, 0.32], [1200, 1440, 0.18]];
    if (p.dow === 6) return [[0, 1440, W.weekend]];
    if (p.dow === 0) return [[0, 1080, W.weekend]].concat(eve);
    if (type === 'closed') segs = [[0, 1080, W.holiday]].concat(eve);
    else if (type === 'early') segs = W.day.filter(function (s) { return s[1] <= 780; }).concat([[780, 1020, W.afterEarly], [1020, 1080, 0.20]], eve);
    else segs = W.day;
    if (p.dow === 5) {
      var out = [];
      for (var i = 0; i < segs.length; i++) {
        if (segs[i][0] >= 1020) continue;
        out.push([segs[i][0], Math.min(segs[i][1], 1020), segs[i][2]]);
      }
      out.push([1020, 1440, W.weekend]);
      segs = out;
    }
    return segs;
  }
  E.daySegs = daySegs;

  // Clock between t0 and t1. mode 'market' uses the weights above; 'calendar' counts every hour
  // the same. Returns total clock-hours, rem(t) (clock left at t), at(c) (time when c has elapsed).
  E.buildClock = function (t0, t1, mode) {
    var T = [t0], C = [0], cum = 0;
    if (t1 > t0) {
      if (mode === 'calendar') { cum = (t1 - t0) / HOUR; T.push(t1); C.push(cum); }
      else {
        var endDn = E.et(t1).dn;
        for (var dn = E.et(t0).dn; dn <= endDn; dn++) {
          var segs = daySegs(dn);
          for (var i = 0; i < segs.length; i++) {
            var a = E.etMsDn(dn, segs[i][0]), b = E.etMsDn(dn, segs[i][1]);
            if (b <= t0 || a >= t1) continue;
            if (a < t0) a = t0;
            if (b > t1) b = t1;
            if (b <= a) continue;
            cum += (b - a) / HOUR * segs[i][2];
            T.push(b); C.push(cum);
          }
        }
      }
    }
    function cumAt(t) {
      if (t <= T[0]) return 0;
      if (t >= T[T.length - 1]) return cum;
      var lo = 0, hi = T.length - 1;
      while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (T[mid] <= t) lo = mid; else hi = mid; }
      return C[lo] + (C[hi] - C[lo]) * (t - T[lo]) / (T[hi] - T[lo]);
    }
    return {
      t0: t0, t1: t1, total: cum, mode: mode,
      rem: function (t) { return cum - cumAt(t); },
      cumAt: cumAt,
      at: function (c) {
        if (c <= 0) return T[0];
        if (c >= cum) return T[T.length - 1];
        var lo = 0, hi = C.length - 1;
        while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (C[mid] <= c) lo = mid; else hi = mid; }
        return C[hi] === C[lo] ? T[hi] : T[lo] + (T[hi] - T[lo]) * (c - C[lo]) / (C[hi] - C[lo]);
      }
    };
  };

  /* ------------------------------------------------------------------ products */
  // cls: session class. euro: European exercise, cash settled. style: when the contract stops
  // carrying risk ('pm' = session close on the expiration date, 'vix' = Wednesday 9:30 settlement).
  // q: dividend yield in percent (TradingView forward yields, 16 Nov 2026), used only when the
  // option quotes are too wide to read the carry off put-call parity.
  var PRODUCTS = {
    SPX: { cls: 'index', root: 'SPXW', euro: true, style: 'pm', q: 1.1, tv: 'CBOE:XSP', tvMult: 10, fut: 'CME_MINI:ES1!', futName: 'ES', futMult: 1, name: 'S&P 500 index' },
    XSP: { cls: 'index', root: 'XSP', euro: true, style: 'pm', q: 1.1, tv: 'CBOE:XSP', tvMult: 1, fut: 'CME_MINI:ES1!', futName: 'ES', futMult: 0.1, name: 'Mini-SPX index' },
    VIX: { cls: 'index', root: 'VIX', euro: true, style: 'vix', q: 0, tv: 'CBOE:VX1!', tvMult: 1, name: 'VIX (priced off the VIX future)' },
    RUT: { cls: 'index', root: 'RUTW', euro: true, style: 'pm', q: 1.2, tv: 'TVC:RUT', tvMult: 1, fut: 'CME_MINI:RTY1!', futName: 'RTY', futMult: 1, name: 'Russell 2000 index' },
    SPY: { cls: 'etf', q: 1.01, tv: 'AMEX:SPY' }, QQQ: { cls: 'etf', q: 0.45, tv: 'NASDAQ:QQQ' },
    IWM: { cls: 'etf', q: 0.98, tv: 'AMEX:IWM' }, GLD: { cls: 'etf', q: 0, tv: 'AMEX:GLD' },
    XLF: { cls: 'etf', q: 1.41, tv: 'AMEX:XLF' },
    AAPL: { q: 0.30, tv: 'NASDAQ:AAPL' }, AMD: { q: 0, tv: 'NASDAQ:AMD' }, AMZN: { q: 0, tv: 'NASDAQ:AMZN' },
    AVGO: { q: 0.75, tv: 'NASDAQ:AVGO' }, BABA: { q: 1.09, tv: 'NYSE:BABA' }, BAC: { q: 2.51, tv: 'NYSE:BAC' },
    F: { q: 5.04, tv: 'NYSE:F' }, GOOG: { q: 0.30, tv: 'NASDAQ:GOOG' }, GOOGL: { q: 0.30, tv: 'NASDAQ:GOOGL' },
    HOOD: { q: 0, tv: 'NASDAQ:HOOD' }, INTC: { q: 0, tv: 'NASDAQ:INTC' }, META: { q: 0.33, tv: 'NASDAQ:META' },
    MRVL: { q: 0.15, tv: 'NASDAQ:MRVL' }, MSFT: { q: 0.75, tv: 'NASDAQ:MSFT' }, MU: { q: 0.08, tv: 'NASDAQ:MU' },
    NFLX: { q: 0, tv: 'NASDAQ:NFLX' }, NOK: { q: 1.47, tv: 'NYSE:NOK' }, NVDA: { q: 0.61, tv: 'NASDAQ:NVDA' },
    ORCL: { q: 1.60, tv: 'NYSE:ORCL' }, PFE: { q: 5.95, tv: 'NYSE:PFE' }, PLTR: { q: 0, tv: 'NASDAQ:PLTR' },
    SNDK: { q: 0, tv: 'NASDAQ:SNDK' }, TSLA: { q: 0, tv: 'NASDAQ:TSLA' }, TSM: { q: 0.81, tv: 'NYSE:TSM' }
  };
  Object.keys(PRODUCTS).forEach(function (k) {
    var p = PRODUCTS[k];
    p.key = k;
    if (!p.cls) p.cls = 'stock';
    if (!p.root) p.root = k;
    if (!p.style) p.style = 'pm';
    p.euro = !!p.euro;
    if (!p.tvMult) p.tvMult = 1;
  });
  E.PRODUCTS = PRODUCTS;
  // Any other US stock or ETF with listed options: regular session only, strikes found by price.
  E.addProduct = function (key, tv) {
    key = String(key).toUpperCase().replace(/[^A-Z]/g, '');
    if (!key || key.length > 6) return null;
    if (!PRODUCTS[key]) PRODUCTS[key] = { key: key, cls: 'rth', root: key, style: 'pm', euro: false, q: 0, tv: tv || null, tvMult: 1, custom: true };
    else if (tv && !PRODUCTS[key].tv) PRODUCTS[key].tv = tv;
    return PRODUCTS[key];
  };
  E.GROUPS = [
    { label: 'Index, overnight', keys: ['SPX', 'XSP', 'VIX', 'RUT'] },
    { label: 'ETF, 7:30 AM', keys: ['SPY', 'QQQ', 'IWM', 'GLD', 'XLF'] },
    { label: 'Stock, 7:30 AM', keys: ['AAPL', 'AMD', 'AMZN', 'AVGO', 'BABA', 'BAC', 'F', 'GOOG', 'GOOGL', 'HOOD', 'INTC', 'META', 'MRVL', 'MSFT', 'MU', 'NFLX', 'NOK', 'NVDA', 'ORCL', 'PFE', 'PLTR', 'SNDK', 'TSLA', 'TSM'] }
  ];

  // Dividends: last or declared ex-date, dollars per share, days between payments (TradingView
  // dividend calendar, 16 Nov 2026). Later ex-dates are projected from these; the page refreshes
  // the entry for the chosen ticker when it can.
  E.DIVS = {
    SPY: ['2026-09-18', 1.8888, 91], QQQ: ['2026-09-21', 0.7514, 91], IWM: ['2026-09-15', 0.7504, 91], XLF: ['2026-09-21', 0.1965, 91],
    AAPL: ['2026-11-12', 0.27, 91], AVGO: ['2026-09-21', 0.65, 91], BABA: ['2026-06-11', 1.03, 365], BAC: ['2026-12-04', 0.32, 91],
    F: ['2026-11-10', 0.15, 91], GOOG: ['2026-12-07', 0.22, 91], GOOGL: ['2026-12-07', 0.22, 91], META: ['2026-09-21', 0.525, 91],
    MRVL: ['2026-10-09', 0.06, 91], MSFT: ['2026-11-19', 0.98, 91], MU: ['2026-10-14', 0.15, 91], NOK: ['2026-10-27', 0.0244, 91],
    NVDA: ['2026-09-10', 0.25, 91], ORCL: ['2026-10-09', 0.5, 91], PFE: ['2026-11-06', 0.43, 91], TSM: ['2026-12-10', 0.8575, 91]
  };
  E.isoDn = function (iso) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso || ''); return m ? dnOf(+m[1], +m[2], +m[3]) : null; };
  // Ex-dividend days after fromDn, up to and including toDn, each moved onto a trading day.
  E.exDates = function (anchorDn, every, fromDn, toDn) {
    var out = [], k = Math.max(0, Math.ceil((fromDn + 1 - anchorDn) / every));
    for (var guard = 0; guard < 80; guard++, k++) {
      var dn = anchorDn + k * every;
      while (!E.isTrading(dn)) dn++;
      if (dn > toDn) break;
      if (dn > fromDn) out.push(dn);
    }
    return out;
  };

  // Instant the contract stops carrying risk.
  E.expiryMs = function (prod, dn) {
    if (prod.style === 'vix') return E.etMsDn(dn, 570);
    return E.etMsDn(dn, E.isTrading(dn) ? E.closeMin(dn) : 960);
  };

  // Option trading session for a product class at an instant (tastytrade Global Trading Hours
  // plus the regular and curb sessions, Eastern time).
  E.sessionWindows = function (cls, dn) {
    var w = [];
    if (E.isTrading(dn)) {
      var close = E.closeMin(dn), early = close < 960, rthEnd = cls === 'stock' ? close : close + 15;
      if (cls !== 'rth') w.push([cls === 'index' ? 0 : 450, 565, 'gth']);
      w.push([570, cls === 'rth' ? close : rthEnd, 'rth']);
      if (!early && cls === 'index') w.push([rthEnd, 1020, 'curb']);
      if (!early && cls === 'stock') w.push([rthEnd, rthEnd + 15, 'curb']);
      // cls 'rth': a ticker outside the extended-hours list, regular session only
    }
    if (cls === 'index' && E.isTrading(dn + 1)) w.push([1215, 1440, 'gth']);
    return w;
  };
  E.session = function (cls, ms) {
    var e = E.et(ms), i, w = E.sessionWindows(cls, e.dn);
    for (i = 0; i < w.length; i++) {
      if (e.min >= w[i][0] && e.min < w[i][1]) {
        var end = E.etMsDn(e.dn, w[i][1]);
        if (w[i][1] === 1440) {                      // the overnight session runs on into the morning
          var nx = E.sessionWindows(cls, e.dn + 1);
          if (nx.length && nx[0][0] === 0 && nx[0][2] === w[i][2]) end = E.etMsDn(e.dn + 1, nx[0][1]);
        }
        return { state: w[i][2], endsMs: end };
      }
    }
    for (var dn = e.dn; dn < e.dn + 8; dn++) {
      w = E.sessionWindows(cls, dn);
      for (i = 0; i < w.length; i++) {
        if (dn > e.dn || w[i][0] > e.min) return { state: 'closed', nextState: w[i][2], nextMs: E.etMsDn(dn, w[i][0]) };
      }
    }
    return { state: 'closed' };
  };

  /* ------------------------------------------------------------------ contract discovery helpers */
  E.strikeStr = function (k) {
    var r = Math.round(k * 1000) / 1000;
    return Number.isInteger(r) ? r + '.0' : String(r);
  };
  function two(n) { return (n < 10 ? '0' : '') + n; }
  // TradingView option symbol, e.g. OPRA:SPY261120C750.0
  E.opra = function (prod, dn, cp, strike) {
    var p = ymd(dn);
    return 'OPRA:' + prod.root + two(p.y % 100) + two(p.m) + two(p.d) + (cp > 0 ? 'C' : 'P') + E.strikeStr(strike);
  };
  E.parseOpra = function (sym) {
    var m = /^OPRA:([A-Z]+)(\d\d)(\d\d)(\d\d)([CP])([\d.]+)$/.exec(sym);
    if (!m) return null;
    return { root: m[1], dn: dnOf(2000 + +m[2], +m[3], +m[4]), cp: m[5] === 'C' ? 1 : -1, strike: +m[6] };
  };

  function gridFor(prod, S) {
    switch (prod.key) {
      case 'SPX': return { fine: [5], far: 25, probe: [100, 50] };
      case 'XSP': return { fine: [1], far: 5, probe: [10, 5] };
      case 'RUT': return { fine: [5], far: 25, probe: [50, 10] };
      case 'VIX': return { fine: [0.5], far: 2.5, probe: [1, 5] };
      case 'SPY': case 'QQQ': case 'IWM': case 'GLD': return { fine: [1], far: 5, probe: [5, 10] };
      case 'XLF': return { fine: [0.5], far: 2.5, probe: [1, 5] };
    }
    if (S < 30) return { fine: [0.5], far: 2.5, probe: [1, 5] };
    if (S < 100) return { fine: [0.5], far: 5, probe: [5, 1] };
    if (S < 250) return { fine: [1, 2.5], far: 10, probe: [10, 5] };
    if (S < 1000) return { fine: [2.5], far: 10, probe: [50, 10] };
    return { fine: [5], far: 25, probe: [100, 50] };
  }
  function rnd(x) { return Math.round(x * 1000) / 1000; }
  // Two round strikes near S that should be listed on every expiration.
  E.probeStrikes = function (prod, S) {
    var g = gridFor(prod, S), out = [];
    g.probe.forEach(function (step) {
      var k = rnd(Math.max(step, Math.round(S / step) * step));
      if (out.indexOf(k) < 0) out.push(k);
    });
    if (out.length < 2) out.push(rnd(out[0] + g.probe[0]));
    return out;
  };
  // Up to `max` candidate strikes around `center`: a fine ladder near the money, a coarse one further out.
  E.strikeCandidates = function (prod, S, center, max) {
    var g = gridFor(prod, S), set = {}, list = [];
    function add(k) { k = rnd(k); if (k > 0 && !set[k]) { set[k] = 1; list.push(k); } }
    g.fine.forEach(function (step) {
      var c = Math.round(center / step) * step;
      for (var i = -12; i <= 12; i++) add(c + i * step);
    });
    var c2 = Math.round(center / g.far) * g.far;
    for (var j = -14; j <= 14; j++) add(c2 + j * g.far);
    list.sort(function (a, b) { return Math.abs(a - center) - Math.abs(b - center); });
    return list.slice(0, max || 46).sort(function (a, b) { return a - b; });
  };
  E.fineStep = function (prod, S) { return gridFor(prod, S).fine[0]; };

  // Expiration dates worth probing: every session for 12 sessions, weekly out to 9 weeks, then monthlies.
  E.expiryCandidates = function (prod, nowMs, max) {
    var today = E.et(nowMs).dn, set = {}, out = [];
    function add(dn) {
      if (!E.isTrading(dn) && prod.style !== 'vix') dn = E.prevTrading(dn);
      if (set[dn] || E.expiryMs(prod, dn) <= nowMs + 5 * MIN) return;
      set[dn] = 1; out.push(dn);
    }
    var dn = E.isTrading(today) ? today : E.nextTrading(today);
    for (var i = 0; i < 12; i++) { add(dn); dn = E.nextTrading(dn); }
    var weekly = prod.style === 'vix' ? 3 : 5;
    for (var d2 = today; d2 < today + 64; d2++) if (ymd(d2).dow === weekly) add(d2);
    var t = ymd(today);
    for (var k = 0; k < 7; k++) {
      var y = t.y + Math.floor((t.m - 1 + k) / 12), m = (t.m - 1 + k) % 12 + 1;
      if (prod.style === 'vix') {
        var ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
        add(dnOf(ny, nm, nthDow(ny, nm, 5, 3)) - 30);     // 30 days before next month's third Friday
      } else add(dnOf(y, m, nthDow(y, m, 5, 3)));
    }
    out.sort(function (a, b) { return a - b; });
    return out.slice(0, max || 22);
  };

  /* ------------------------------------------------------------------ table axes */
  E.niceStep = function (raw) {
    if (!(raw > 0)) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    return (f < 1.5 ? 1 : f < 2.25 ? 2 : f < 3.75 ? 2.5 : f < 7.5 ? 5 : 10) * p;
  };
  // Price rows, high to low, on round numbers around S0.
  E.ladder = function (S0, pct, rows) {
    var step = E.niceStep(2 * pct * S0 / Math.max(2, rows - 1)), c = Math.round(S0 / step) * step, half = Math.floor(rows / 2), out = [];
    for (var k = half; k >= -half; k--) { var v = rnd(c + k * step); if (v > 0) out.push(v); }
    return { rows: out, step: step };
  };

  // Times for the table columns: now, n-2 checkpoints, expiry.
  // Long-dated: session closes spread evenly. Short-dated: every close, the next open, then the
  // widest remaining stretch of the decay clock is split until the columns run out.
  E.timeColumns = function (now, exp, n, clock) {
    if (!(exp > now)) return [now];
    var want = Math.max(1, n - 2), pad = 10 * MIN, out = [], i, j, dn;
    var endDn = E.et(exp).dn, closes = [], opens = [];
    for (dn = E.et(now).dn; dn <= endDn; dn++) {
      if (!E.isTrading(dn)) continue;
      var o = E.etMsDn(dn, 570), c = E.etMsDn(dn, E.closeMin(dn));
      if (o > now + pad && o < exp - pad) opens.push(o);
      if (c > now + pad && c < exp - pad) closes.push(c);
    }
    function num(a, b) { return a - b; }
    if (closes.length >= want * 1.5) {
      var used = {};
      for (i = 1; i <= want; i++) {
        var target = now + (exp - now) * i / (want + 1), best = -1, bd = Infinity;
        for (j = 0; j < closes.length; j++) { if (used[j]) continue; var d = Math.abs(closes[j] - target); if (d < bd) { bd = d; best = j; } }
        if (best >= 0) { used[best] = 1; out.push(closes[best]); }
      }
    } else if (closes.length > want) {
      for (i = 0; i < want; i++) {
        var pickC = closes[Math.round(i * (closes.length - 1) / Math.max(1, want - 1))];
        if (out.indexOf(pickC) < 0) out.push(pickC);
      }
    } else {
      out = closes.slice();
      if (opens.length && out.length < want && (!closes.length || opens[0] < closes[0])) out.push(opens[0]);
      var cands = opens.slice();
      if (clock.total <= 30) for (var t = Math.ceil((now + pad) / (30 * MIN)) * 30 * MIN; t < exp - pad; t += 30 * MIN) cands.push(t);
      while (out.length < want) {
        var pts = [now].concat(out.slice().sort(num), [exp]), gaps = [];
        for (i = 0; i < pts.length - 1; i++) gaps.push({ a: pts[i], b: pts[i + 1], w: clock.cumAt(pts[i + 1]) - clock.cumAt(pts[i]) });
        gaps.sort(function (x, y) { return y.w - x.w; });
        var placed = false;
        for (j = 0; j < gaps.length && !placed; j++) {
          var g = gaps[j], mid = (clock.cumAt(g.a) + clock.cumAt(g.b)) / 2, bestT = null, bestD = Infinity;
          for (i = 0; i < cands.length; i++) {
            var ct = cands[i];
            if (ct <= g.a + pad || ct >= g.b - pad) continue;
            var dd = Math.abs(clock.cumAt(ct) - mid);
            if (dd < bestD) { bestD = dd; bestT = ct; }
          }
          if (bestT !== null) { out.push(bestT); placed = true; }
        }
        if (!placed) break;
      }
    }
    out.sort(num);
    return [now].concat(out, [exp]);
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = E;
  root.GTHEngine = E;
})(typeof window !== 'undefined' ? window : globalThis);
