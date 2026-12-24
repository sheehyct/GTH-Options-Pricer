(function () {
  'use strict';
  var E = window.GTHEngine, P = E.PRODUCTS, MIN = E.MIN;
  var MD = 'market-data', TV = 'Tradingview';
  function quoteSrc(p) { return p.chain === 'md' ? MD : TV; }   // which connector the option quotes come from
  var TEST = window.__GTH_TEST__ || {};
  var BOOT = Date.now();
  function nowMs() { return TEST.now ? TEST.now + (Date.now() - BOOT) : Date.now(); }
  function $(id) { return document.getElementById(id); }
  function noop() {}
  function asc(a, b) { return a - b; }
  function fin(x) { return typeof x === 'number' && isFinite(x); }
  function sleep(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  function uniq(a) { var s = {}, o = []; a.forEach(function (x) { if (!s[x]) { s[x] = 1; o.push(x); } }); return o; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }

  /* ------------------------------------------------------------------ formatting */
  var MINUS = '−', DASH = '–', DOT = ' · ';
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function num(x, d) { return x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function px(x) { return fin(x) ? num(x, 2) : DASH; }
  function und(x) { return fin(x) ? num(x, x >= 2000 ? 1 : 2) : DASH; }
  function plain(x, d) { return fin(x) ? x.toFixed(d) : ''; }
  function sgn(x, body) { return (x < 0 ? MINUS : '+') + body; }
  function money(x) { return fin(x) ? sgn(x, '$' + num(Math.abs(x), 0)) : DASH; }
  function ivs(x) { return fin(x) ? (x * 100).toFixed(1) : DASH; }
  function cellPL(x, tight) {
    var a = Math.abs(x);
    if (a < 0.5) return '0';
    if (a >= 99500) return sgn(x, Math.round(a / 1000) + 'k');
    if (a >= (tight ? 999.5 : 99999.5)) return sgn(x, (a / 1000).toFixed(a >= 9950 && tight ? 0 : 1) + 'k');
    return sgn(x, num(a, 0));
  }
  function cellPct(x) { var a = Math.abs(x); return a < 0.5 ? '0%' : sgn(x, (a >= 1000 ? num(a, 0) : Math.round(a)) + '%'); }
  function cellPx(x) { return x >= 1000 ? num(x, 0) : x >= 100 ? x.toFixed(1) : x.toFixed(2); }
  function clk(min) { var h = Math.floor(min / 60) % 24, m = min % 60; return (h % 12 || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? 'a' : 'p'); }
  function clkMs(ms) { return clk(E.et(ms).min); }
  function dayOf(ms, now, long) {
    var e = E.et(ms), n = E.et(now);
    if (e.dn === n.dn) return '';
    if (!long && e.dn - n.dn < 7 && e.dn > n.dn - 7) return DOW[e.dow];
    return MON[e.m - 1] + ' ' + e.d;
  }
  function when(ms, now) { var d = dayOf(ms, now); return (d ? d + ' ' : '') + clkMs(ms); }
  function parseNum(s) { var v = parseFloat(String(s).replace(/[,$%\s]/g, '').replace(MINUS, '-')); return isFinite(v) ? v : null; }

  /* ------------------------------------------------------------------ state */
  var EX = { S: 749.5, iv: 0.21 };     // example values shown until live quotes arrive
  var S = {
    tk: 'SPY', cp: 1, exps: [], expsVerified: false, expDn: null, strikes: [], strip: [], K: null,
    q: {}, info: {}, rLive: null,
    typed: { und: null, bid: null, ask: null },
    entryMode: 'mid', entryVal: null,
    ivSrc: 'fair', ivMult: 1, ivTyped: null,
    rangeMult: 1, rangeBase: null,
    units: 'pl', qty: 1, target: null, stop: null, exitBid: false, clock: 'market', axis: 'cash',
    when: 0.4, qOver: null, rOver: null, ref: null,
    example: false, loading: null, toast: null,
    live: { mcp: null, state: 'init', err: {}, at: null },
    seq: 0, refreshing: false, gridW: 340, rows: 13, hover: null, chainKey: '', div: {}
  };
  Object.keys(E.DIVS).forEach(function (k) { var d = E.DIVS[k]; S.div[k] = { dn: E.isoDn(d[0]), amt: d[1], every: d[2] }; });
  try {
    var saved = JSON.parse(localStorage.getItem('gth-pricer') || '{}');
    (saved.custom || []).slice(0, 30).forEach(function (c) { if (c && c[0]) E.addProduct(c[0], c[1]); });
    if (P[saved.tk]) S.tk = saved.tk;
    if (saved.cp === -1) S.cp = -1;
    if (saved.units === 'pct' || saved.units === 'px') S.units = saved.units;
    if (saved.clock === 'calendar') S.clock = 'calendar';
    if (saved.qty > 0 && saved.qty < 1000) S.qty = Math.round(saved.qty);
  } catch (e) { /* storage unavailable */ }
  function persist() {
    var custom = Object.keys(P).filter(function (k) { return P[k].custom; }).map(function (k) { return [k, P[k].tv]; });
    try { localStorage.setItem('gth-pricer', JSON.stringify({ tk: S.tk, cp: S.cp, units: S.units, clock: S.clock, qty: S.qty, custom: custom })); } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------------ live data */
  var Q = Promise.resolve();
  function queue(fn) { var p = Q.then(fn, fn); Q = p.then(noop, noop); return p; }
  function payloadOf(res) {
    var p = res && res.payload;
    if (p == null && res && res.structuredContent != null) p = res.structuredContent;
    if (p == null && res && res.content) { for (var i = 0; i < res.content.length; i++) if (res.content[i].type === 'text') { p = res.content[i].text; break; } }
    if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { /* leave as text */ } }
    return p;
  }
  function rawCall(server, tool, input) { return S.live.mcp.callTool(server, tool, input).then(payloadOf); }
  function call(server, tool, input) {
    return queue(function () {
      return rawCall(server, tool, input).catch(function (e) {
        if (e && e.retryable) {
          var wait = Math.min(Math.max(e.retryAfterMs || 900, 300), 8000) + Math.random() * 300;
          return sleep(wait).then(function () { return rawCall(server, tool, input); });
        }
        throw e;
      });
    }).then(function (p) { delete S.live.err[server]; return p; }, function (e) {
      S.live.err[server] = { code: (e && e.code) || 'upstream_error', message: (e && e.message) || String(e) };
      throw e;
    });
  }
  // A call whose failure should not raise a notice (nice-to-have data).
  function quietCall(server, tool, input) {
    return queue(function () { return rawCall(server, tool, input); });
  }
  function pullDividend(p) {
    if (p.cls === 'index' || !p.tv || (!S.div[p.key] && !p.custom)) return;
    quietCall(TV, 'mcp-tv-get-dividends-calendar', { symbols: [p.tv] }).then(function (pl) {
      var row = pl && pl.data && pl.data[0];
      if (!row) return;
      var dn = E.isoDn(row.dividend_ex_date_upcoming) || E.isoDn(row.dividend_ex_date_recent);
      var amt = row.dividend_ex_date_upcoming ? row.dividend_amount_upcoming : row.dividend_amount_recent;
      if (dn && amt > 0 && amt < 100) {
        if (!S.div[p.key]) S.div[p.key] = { every: 91 };
        S.div[p.key].dn = dn; S.div[p.key].amt = amt; S.div[p.key].live = true; render();
      }
    }).catch(noop);
  }
  function toolFail(server, msg) { var e = { code: 'tool_error', message: msg || 'unexpected answer' }; S.live.err[server] = e; return e; }
  function tvBatch(symbols, columns) {
    symbols = uniq(symbols);
    var chunks = [];
    for (var i = 0; i < symbols.length; i += 50) chunks.push(symbols.slice(i, i + 50));
    return Promise.all(chunks.map(function (c) {
      return call(TV, 'mcp-tv-get-symbol-data-batch', { symbols: c, columns: columns }).then(function (p) {
        if (!p || typeof p !== 'object' || p.success === false || !p.data) throw toolFail(TV, p && p.error);
        return p;
      });
    })).then(function (parts) {
      var data = {};
      parts.forEach(function (p) { Object.keys(p.data).forEach(function (k) { data[k] = p.data[k]; }); });
      return { data: data };
    });
  }
  function mdSnap(symbols) {
    return call(MD, 'market_snapshot', { symbols: symbols }).then(function (p) {
      if (!p || typeof p !== 'object' || !p.data) throw toolFail(MD, p && p.error);
      return p;
    });
  }
  function iso(ms) { return new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z'); }
  function tvBars(symbol, fromMs, toMs) {
    return call(TV, 'mcp-tv-get-ohlcv', { symbol: symbol, interval: '15m', date_from: iso(fromMs), date_to: iso(toMs), count: 10 })
      .then(function (p) { return (p && p.bars) || []; });
  }

  var COLS = ['bid', 'ask', 'close', 'change_abs'];
  function refSyms(p) {
    var s = ['TVC:US03MY'];
    if (p.cls === 'index') { s.push(p.tv); if (p.fut) s.push(p.fut); }
    return s;
  }
  function absorbRefs(p, data) {
    var r = data['TVC:US03MY'];
    if (r && r.close > 0 && r.close < 20) S.rLive = r.close / 100;
    if (p.cls !== 'index') return;
    var c = data[p.tv];
    if (c && c.close > 0) { S.info.cash = c.close * p.tvMult; S.info.at = nowMs(); }
    var f = p.fut && data[p.fut];
    if (f && f.close > 0) { S.info.fut = f.close; S.info.futPrev = f.close - (f.change_abs || 0); }
  }
  // Stock and ETF price: market-data (Schwab, extended hours included); TradingView as a fallback.
  var DENIED = { needs_reauth: 1, server_not_connected: 1, server_not_found: 1, selection_required: 1, not_in_manifest: 1, approval_required: 1, consent_required: 1, blocked_by_policy: 1, not_granted: 1 };
  function pullStock(p, seq, force) {
    // a connector the viewer has not allowed is not asked again until they tap Retry
    var blocked = !force && S.live.err[MD] && DENIED[S.live.err[MD].code];
    return (blocked ? Promise.reject(S.live.err[MD]) : mdSnap([p.key])).then(function (pl) {
      var row = pl.data[p.key];
      if (!row || row.error || !(row.last > 0)) throw toolFail(MD, (row && row.error) || 'no price for ' + p.key);
      if (seq !== S.seq) return;
      var at = Date.parse(row.last_trade_at);
      S.info = { last: row.last, lastAt: isFinite(at) ? at : nowMs(), src: 'last trade', at: nowMs(), delayed: pl.stale === true };
    }).catch(function (e) {
      if (!p.tv) throw e;
      return tvBatch([p.tv], ['close', 'premarket_close', 'postmarket_close']).then(function (pl) {
        var row = pl.data[p.tv], now = nowMs(), et = E.et(now), v = row && row.close;
        if (row && !E.isRTH(now)) {
          if (E.isTrading(et.dn) && et.min < 570) { if (row.premarket_close > 0) v = row.premarket_close; }
          else if (row.postmarket_close > 0) v = row.postmarket_close;
        }
        if (!(v > 0)) throw e;
        if (seq !== S.seq) return;
        S.info = { last: v, lastAt: now, src: 'Tradingview price', at: now, fallback: true };
      });
    });
  }
  // Best read of the underlying from the price feed, with a relative uncertainty.
  function liveSpot(now, p, r, q) {
    var I = S.info || {};
    if (p.cls !== 'index') {
      if (!(I.last > 0)) return null;
      var age = Math.max(0, (now - I.lastAt) / 1000), open = E.session(p.cls, now).state !== 'closed';
      // an old print only matters while the market can move away from it
      var drift = open ? 0.0002 * Math.min(age, 900) / 30 : 0;
      return { S: I.last, sigma: (I.fallback ? 0.0006 : 0.0003) + drift + (I.delayed ? 0.003 : 0), src: I.src, at: I.lastAt, age: age, fresh: !I.delayed && (!open || age < 90), delayed: !!I.delayed };
    }
    if (!(I.cash > 0)) return null;
    if (E.isRTH(now)) return { S: I.cash, sigma: 0.0001, src: 'cash index', fresh: true };
    var et = E.et(now), settling = E.isTrading(et.dn) && et.min >= E.closeMin(et.dn) && et.min < 1080;
    if (I.fut > 0 && I.futPrev > 0 && !settling) {
      var carry = I.cash * (r - q) * (now - E.lastSession(now).closeMs) / E.YEAR;
      return { S: I.cash + (I.fut - I.futPrev) * p.futMult + carry, sigma: 0.0003, src: p.futName + ' futures', fresh: true };
    }
    return { S: I.cash, sigma: 0.0015, src: 'last close', fresh: false };
  }
  function rate() { return S.rOver != null ? S.rOver / 100 : (S.rLive || 0.042); }
  function spotGuess() {
    if (S.typed.und != null) return S.typed.und;
    var p = P[S.tk], sp = liveSpot(nowMs(), p, rate(), p.q / 100);
    return sp ? sp.S : (S.info.implied || null);
  }

  // Outside the option sessions the last posted bid and ask are stale against a moving
  // underlying, so they are shown but kept out of the maths.
  var QLIVE = true;
  function quotesLive(p, now) {
    if (S.example || !S.live.mcp) return true;
    if (E.session(p.cls, now).state !== 'closed') return true;
    return E.session(p.cls, now - 6 * MIN).state !== 'closed';
  }
  function setQuote(k, cp, row) { S.q[k + '|' + cp] = { bid: row && row.bid > 0 ? row.bid : null, ask: row && row.ask > 0 ? row.ask : null }; }
  function quote(k, cp) {
    var q = QLIVE ? S.q[k + '|' + cp] : null;
    if (k === S.K && cp === S.cp && (S.typed.bid != null || S.typed.ask != null)) {
      return { bid: S.typed.bid != null ? S.typed.bid : (q ? q.bid : null), ask: S.typed.ask != null ? S.typed.ask : (q ? q.ask : null) };
    }
    return q || null;
  }
  function contractKey() { return [S.tk, S.expDn, S.cp, S.K].join('|'); }
  function resetContract(all) {
    S.typed.bid = S.typed.ask = null;
    S.ref = null; S.rangeBase = null; S.hover = null;
    if (S.entryMode === 'custom') { S.entryMode = 'mid'; S.entryVal = null; }
    if (S.ivSrc === 'typed' && !S.example && S.live.mcp) { S.ivSrc = 'fair'; S.ivTyped = null; }
    S.ivMult = 1;
    if (all) {
      S.q = {}; S.info = {}; S.exps = []; S.expDn = null; S.strikes = []; S.strip = []; S.K = null;
      S.typed.und = null; S.target = null; S.stop = null; S.axis = 'cash'; S.qOver = null; S.example = false;
    }
  }

  function fallbackExpiries() {
    var p = P[S.tk];
    S.exps = E.expiryCandidates(p, nowMs(), 22); S.expsVerified = false;
    if (S.exps.indexOf(S.expDn) < 0) S.expDn = S.exps[0];
  }
  function discoverExpiries(seq) {
    var p = P[S.tk], now = nowMs(), guess = spotGuess();
    var cands = E.expiryCandidates(p, now, 22), probes = E.probeStrikes(p, guess), syms = refSyms(p), map = {};
    cands.forEach(function (dn) { probes.forEach(function (k) { var s = E.opra(p, dn, 1, k); syms.push(s); map[s] = dn; }); });
    return tvBatch(syms, COLS).then(function (pl) {
      if (seq !== S.seq) return;
      absorbRefs(p, pl.data);
      var found = {};
      Object.keys(pl.data).forEach(function (s) { if (map[s] != null) found[map[s]] = 1; });
      var list = cands.filter(function (dn) { return found[dn]; });
      if (list.length) { S.exps = list; S.expsVerified = true; if (S.exps.indexOf(S.expDn) < 0 || S.example) S.expDn = S.exps[0]; }
      else fallbackExpiries();
    });
  }
  // VIX comes whole from market-data (Schwab): weeklies trade under VIXW and monthlies under VIX, and
  // the chain is looked up by date so the root never has to be guessed. The forward is read off
  // put-call parity, because spot VIX is not what the options are priced on.
  function mdExpiries(seq) {
    var p = P[S.tk], now = nowMs();
    return call(MD, 'option_expirations', { symbol: p.key }).then(function (pl) {
      var rows = pl && pl.data && pl.data.expirations;
      if (!rows) throw toolFail(MD, pl && pl.data && pl.data.error);
      if (seq !== S.seq) return;
      var list = uniq(rows.map(function (x) { return E.isoDn(x.expiration); })).filter(function (dn) { return dn && E.expiryMs(p, dn) > now + 5 * MIN; }).sort(asc);
      if (!list.length) throw toolFail(MD, 'no expirations for ' + p.key);
      S.exps = list; S.expsVerified = true;
      if (list.indexOf(S.expDn) < 0) S.expDn = list[0];
    });
  }
  function dnIso(dn) { var d = E.ymd(dn); return d.y + '-' + (d.m < 10 ? '0' : '') + d.m + '-' + (d.d < 10 ? '0' : '') + d.d; }
  function mdChain(seq, keepK, restrip) {
    var p = P[S.tk], day = dnIso(S.expDn);
    return call(MD, 'option_chain', { symbol: p.key, start: day, end: day, strike_count: 50, max_expirations: 1 }).then(function (pl) {
      var d = pl && pl.data, x = d && d.expirations && d.expirations[0];
      if (!x) throw toolFail(MD, (d && d.error) || 'no ' + p.key + ' chain for ' + day);
      if (seq !== S.seq) return;
      var q = {}, ks = {}, best = null;
      [[x.calls, 1], [x.puts, -1]].forEach(function (side) {
        (side[0] || []).forEach(function (o) { if (o.strike > 0) { ks[o.strike] = 1; q[o.strike + '|' + side[1]] = { bid: o.bid > 0 ? o.bid : null, ask: o.ask > 0 ? o.ask : null }; } });
      });
      S.q = q; S.strikes = Object.keys(ks).map(Number).sort(asc);
      S.strikes.forEach(function (k) {
        var c = q[k + '|1'], u = q[k + '|-1'];
        if (!two(c) || !two(u)) return;
        var gap = (c.bid + c.ask - u.bid - u.ask) / 2;
        if (!best || Math.abs(gap) < best.d) best = { d: Math.abs(gap), F: k + gap };
      });
      S.info = { vixSpot: d.underlying_price > 0 ? d.underlying_price : null, implied: best ? best.F : d.underlying_price, at: nowMs() };
      if (restrip || !S.strip.length) setStrip(S.info.implied);
      if (!(keepK && S.strikes.indexOf(S.K) >= 0)) S.K = nearest(S.strikes, S.info.implied);
      S.live.at = nowMs();
    });
  }
  function nearest(list, x) { var b = null; list.forEach(function (k) { if (b === null || Math.abs(k - x) < Math.abs(b - x)) b = k; }); return b; }
  function setStrip(guess) {
    S.strip = S.strikes.slice().sort(function (a, b) { return Math.abs(a - guess) - Math.abs(b - guess); }).slice(0, 13).sort(asc);
  }
  function loadStrikes(seq, keepK, center) {
    if (P[S.tk].chain === 'md') return mdChain(seq, keepK, true);
    var p = P[S.tk], guess = spotGuess(), refs = refSyms(p), map = {}, syms = refs.slice();
    var cands = E.strikeCandidates(p, guess, center || guess, 50 - refs.length);
    cands.forEach(function (k) { var s = E.opra(p, S.expDn, 1, k); syms.push(s); map[s] = k; });
    return tvBatch(syms, COLS).then(function (pl) {
      if (seq !== S.seq) return;
      absorbRefs(p, pl.data);
      if (S.example) { S.q = {}; S.example = false; S.rangeBase = null; }
      var ks = center ? S.strikes.slice() : [];
      Object.keys(pl.data).forEach(function (s) { if (map[s] != null) { if (ks.indexOf(map[s]) < 0) ks.push(map[s]); setQuote(map[s], 1, pl.data[s]); } });
      S.strikes = ks.sort(asc);
      if (!S.strikes.length) { S.strip = []; if (!(S.K > 0) || !keepK) S.K = Math.round(guess / E.fineStep(p, guess)) * E.fineStep(p, guess); return; }
      if (!center) setStrip(guess);
      if (!(keepK && S.strikes.indexOf(S.K) >= 0)) S.K = nearest(S.strikes, guess);
      return pullQuotes(seq);
    });
  }
  function pullQuotes(seq) {
    if (P[S.tk].chain === 'md') return mdChain(seq, true, false);
    var p = P[S.tk], syms = refSyms(p), map = {}, ks = S.strip.slice();
    if (S.K > 0 && ks.indexOf(S.K) < 0) ks.push(S.K);
    ks.forEach(function (k) { [1, -1].forEach(function (cp) { var s = E.opra(p, S.expDn, cp, k); syms.push(s); map[s] = [k, cp]; }); });
    return tvBatch(syms, COLS).then(function (pl) {
      if (seq !== S.seq) return;
      absorbRefs(p, pl.data);
      Object.keys(map).forEach(function (s) { setQuote(map[s][0], map[s][1], pl.data[s]); });
      S.live.at = nowMs(); S.example = false;
    });
  }
  // Last trade in the final 15 minutes of the previous regular session, with the underlying at that time.
  function loadRef(seq) {
    var p = P[S.tk], key = contractKey();
    if (!S.live.mcp || p.key === 'VIX' || !p.tv || S.expDn == null || !(S.K > 0) || (S.ref && S.ref.key === key)) return;
    var ls = E.lastSession(nowMs());
    if (ls.closeMs >= E.expiryMs(p, S.expDn)) return;
    var from = ls.closeMs - 45 * MIN, to = ls.closeMs - 15 * MIN, bar = null;
    tvBars(E.opra(p, S.expDn, S.cp, S.K), from, to).then(function (bars) {
      bars.forEach(function (b) { var t = b.t * 1000; if (b.v > 0 && b.c > 0 && t >= ls.closeMs - 30 * MIN && t < ls.closeMs) bar = b; });
      if (!bar) return null;
      return tvBars(p.tv, from, to);
    }).then(function (ubars) {
      if (seq !== S.seq || key !== contractKey()) return;
      var u = null;
      (ubars || []).forEach(function (b) { if (b.c > 0 && b.t <= bar.t) u = b; });
      S.ref = (bar && u) ? { key: key, opt: bar.c, und: u.c * p.tvMult, t: bar.t * 1000 + 15 * MIN, vol: bar.v, dn: ls.dn } : { key: key, none: true, dn: ls.dn };
      render();
    }).catch(noop);
  }

  function offline() {
    var p = P[S.tk], now = nowMs();
    fallbackExpiries();
    S.loading = null;
    if (S.tk === 'SPY' && S.typed.und == null) {
      S.example = true; S.info = { last: EX.S, lastAt: now, src: 'example' };
      var fri = S.exps.filter(function (dn) { return E.ymd(dn).dow === 5 && E.expiryMs(p, dn) - now > 2 * E.DAY; });
      S.expDn = fri.length ? fri[0] : S.exps[Math.min(2, S.exps.length - 1)];
    }
    var g = spotGuess();
    if (g) { S.strikes = E.strikeCandidates(p, g, g, 46); S.K = nearest(S.strikes.filter(function (k) { return Math.abs(k / E.fineStep(p, g) - Math.round(k / E.fineStep(p, g))) < 1e-9; }), g); }
    render();
  }
  function loadTicker() {
    var seq = ++S.seq, p = P[S.tk], keep = S.example && !!S.live.mcp && S.tk === 'SPY';   // the example is a SPY contract
    if (!keep) resetContract(true);
    if (!S.live.mcp) { offline(); return Promise.resolve(); }
    S.loading = 'Loading ' + S.tk; render();
    if (p.chain === 'md') {
      return mdExpiries(seq).then(function () { if (seq === S.seq) return mdChain(seq, false, true); }).catch(noop)
        .then(function () { if (seq !== S.seq) return; S.loading = null; render(); });
    }
    var first = p.cls === 'index'
      ? tvBatch(refSyms(p), COLS).then(function (pl) { if (seq === S.seq) absorbRefs(p, pl.data); })
      : pullStock(p, seq, true);
    return first.catch(noop).then(function () {
      if (seq !== S.seq) return;
      if (!spotGuess()) { fallbackExpiries(); return; }
      return discoverExpiries(seq).catch(function () { if (seq === S.seq) fallbackExpiries(); })
        .then(function () { if (seq === S.seq) return loadStrikes(seq, false); });
    }).catch(noop).then(function () {
      if (seq !== S.seq) return;
      S.loading = null; render(); loadRef(seq); pullDividend(p);
    });
  }
  function changeExpiry(dn) {
    var seq = ++S.seq;
    S.expDn = dn; S.q = {}; resetContract(false);
    if (!S.live.mcp || !spotGuess()) { render(); return; }
    S.loading = 'Loading strikes'; render();
    loadStrikes(seq, true).catch(noop).then(function () { if (seq !== S.seq) return; S.loading = null; render(); loadRef(seq); });
  }
  function setStrike(k, cp) {
    if (cp) S.cp = cp;
    S.K = k; resetContract(false); persist(); render();
    var seq = S.seq;
    if (S.live.mcp && S.expDn != null) {
      if (!S.q[k + '|1'] || !S.q[k + '|-1']) pullQuotes(seq).catch(noop).then(function () { if (seq === S.seq) render(); });
      loadRef(seq);
    }
  }
  function tryStrike(k) {
    var p = P[S.tk], seq = S.seq;
    if (!S.live.mcp || S.expDn == null || !S.strikes.length) { setStrike(k); return; }
    if (S.strikes.indexOf(k) >= 0) { setStrike(k); return; }
    if (p.chain === 'md') { S.toast = 'No ' + und(k) + ' strike on this expiration.'; render(); return; }
    tvBatch([E.opra(p, S.expDn, 1, k), E.opra(p, S.expDn, -1, k)], COLS).then(function (pl) {
      if (seq !== S.seq) return;
      var c = pl.data[E.opra(p, S.expDn, 1, k)], pu = pl.data[E.opra(p, S.expDn, -1, k)];
      if (!c && !pu) { S.toast = 'No ' + und(k) + ' strike on this expiration.'; render(); return; }
      if (c) setQuote(k, 1, c); if (pu) setQuote(k, -1, pu);
      S.strikes.push(k); S.strikes.sort(asc);
      setStrike(k);
    }).catch(function () { if (seq === S.seq) render(); });
  }
  function stepStrike(dir) {
    var p = P[S.tk], g = spotGuess() || S.K || 100;
    if (!S.strikes.length) { var st = E.fineStep(p, g); setStrike(Math.max(st, Math.round(((S.K || g) + dir * st) / st) * st)); return; }
    var i = S.strikes.indexOf(S.K), j;
    if (i < 0) { var n = nearest(S.strikes, S.K || g); i = S.strikes.indexOf(n); j = i; }
    else j = i + dir;
    if (j >= 0 && j < S.strikes.length) { setStrike(S.strikes[j]); return; }
    if (!S.live.mcp || S.expDn == null || p.chain === 'md') return;
    var seq = S.seq, edge = S.strikes[i], count = S.strikes.length;
    loadStrikes(seq, true, edge + dir * E.fineStep(p, g) * 10).catch(noop).then(function () {
      if (seq !== S.seq) return;
      var ii = S.strikes.indexOf(edge) + dir;
      if (S.strikes.length > count && ii >= 0 && ii < S.strikes.length) setStrike(S.strikes[ii]); else render();
    });
  }
  function refresh(force) {
    if (!S.live.mcp || S.refreshing) return Promise.resolve();
    if (S.expDn == null || (!S.strikes.length && !S.loading)) return loadTicker();
    if (S.loading) return Promise.resolve();
    var seq = S.seq, p = P[S.tk];
    S.refreshing = true; paintLive();
    var first = p.cls === 'index' ? Promise.resolve() : pullStock(p, seq, force).catch(noop);
    return first.then(function () { if (seq === S.seq) return pullQuotes(seq); }).catch(noop).then(function () {
      S.refreshing = false;
      if (seq === S.seq) { render(); if (!S.ref) loadRef(seq); } else paintLive();
    });
  }

  /* ------------------------------------------------------------------ model */
  function two(q) { return q && q.bid > 0 && q.ask >= q.bid; }
  function parity(DF, K) {
    var ks = S.strip.slice(), c = [];
    if (ks.indexOf(K) < 0) ks.push(K);
    ks.forEach(function (k) {
      var qc = quote(k, 1), qp = quote(k, -1);
      if (!two(qc) || !two(qp)) return;
      var cm = (qc.bid + qc.ask) / 2, pm = (qp.bid + qp.ask) / 2;
      c.push({ K: k, F: k + (cm - pm) / DF, u: ((qc.ask - qc.bid) + (qp.ask - qp.bid)) / 2 / DF, d: Math.abs(cm - pm) });
    });
    if (!c.length) return null;
    c.sort(function (a, b) { return a.d - b.d; }); c = c.slice(0, 5);
    c.sort(function (a, b) { return a.u - b.u; }); c = c.slice(0, 3);
    var sw = 0, sf = 0;
    c.forEach(function (x) { var w = 1 / Math.pow(Math.max(x.u, 1e-3), 2); sw += w; sf += w * x.F; });
    return { F: sf / sw, u: c[0].u };
  }
  function exampleQuotes(F, K, T, DF) {
    [1, -1].forEach(function (cp) {
      var v = E.price(cp, F, K, EX.iv * EX.iv * T, DF), h = Math.max(0.01, v * 0.012);
      S.q[K + '|' + cp] = { bid: Math.max(0.01, Math.round((v - h) * 100) / 100), ask: Math.round((v + h) * 100) / 100 };
    });
  }

  // Regular hours: nearest 15 minutes. Extended hours: nearest half hour. Dead of night: the
  // nearer of the last close and the next open, measured on the decay clock.
  function snapTime(t, now, exp, clock) {
    if (t <= now + 5 * MIN) return now;
    if (t >= exp - 5 * MIN) return exp;
    var e = E.et(t), trading = E.isTrading(e.dn), r;
    if (E.isRTH(t)) r = Math.round(t / (15 * MIN)) * 15 * MIN;
    else if (trading && e.min >= 240 && e.min < 1200) r = Math.round(t / (30 * MIN)) * 30 * MIN;
    else {
      var nd = trading && e.min < 570 ? e.dn : E.nextTrading(e.dn), pd = trading && e.min >= E.closeMin(e.dn) ? e.dn : E.prevTrading(e.dn);
      var nextO = E.etMsDn(nd, 570), prevC = E.etMsDn(pd, E.closeMin(pd)), ok1 = prevC > now && prevC < exp, ok2 = nextO > now && nextO < exp;
      if (ok1 && ok2) r = (clock.cumAt(t) - clock.cumAt(prevC)) < (clock.cumAt(nextO) - clock.cumAt(t)) ? prevC : nextO;
      else r = ok1 ? prevC : ok2 ? nextO : Math.round(t / (30 * MIN)) * 30 * MIN;
    }
    return r <= now ? now : (r >= exp ? exp : r);
  }

  function compute() {
    var p = P[S.tk], now = nowMs(), M = { p: p, now: now, ok: false, K: S.K, cp: S.cp };
    if (S.expDn == null) { M.msg = S.loading ? S.loading + '…' : 'Pick an expiration.'; return M; }
    var exp = E.expiryMs(p, S.expDn); M.exp = exp;
    if (!(exp > now)) { M.msg = 'That expiration has passed. Pick another.'; return M; }
    var K = S.K, cp = S.cp, amer = !p.euro, isIdx = p.cls === 'index';
    var T = (exp - now) / E.YEAR, r = rate(), q = (S.qOver != null ? S.qOver : p.q) / 100;
    var b = p.key === 'VIX' ? 0 : r - q, DF = Math.exp(-r * T);
    M.T = T; M.r = r; M.q = q;
    QLIVE = quotesLive(p, now); M.qLive = QLIVE;

    // Carry. Index: continuous yield. Stocks and ETFs: cash dividends on their ex-dates.
    var dv = isIdx ? null : S.div[p.key], divs = [];
    if (dv) E.exDates(dv.dn, dv.every, E.et(now).dn - 6, S.expDn).forEach(function (dn) { divs.push({ t: E.etMsDn(dn, 570), dn: dn, amt: dv.amt }); });
    function pvDiv(t) {
      var sum = 0;
      for (var i = 0; i < divs.length; i++) if (divs[i].t > t && divs[i].t <= exp) sum += divs[i].amt * Math.exp(-r * (divs[i].t - t) / E.YEAR);
      return sum;
    }
    function toF(Sx, t) { var rem = (exp - t) / E.YEAR; return isIdx ? Sx * Math.exp(b * rem) : (Sx - pvDiv(t)) * Math.exp(r * rem); }
    function toS(F, t) { var rem = (exp - t) / E.YEAR; return isIdx ? F * Math.exp(-b * rem) : F * Math.exp(-r * rem) + pvDiv(t); }
    M.divs = divs.filter(function (d) { return d.t > now; });
    M.divNext = dv ? E.exDates(dv.dn, dv.every, E.et(now).dn, E.et(now).dn + 400)[0] : null;
    M.divAmt = dv ? dv.amt : null;

    var spot = S.typed.und != null ? { S: S.typed.und, sigma: 1e-7, src: 'typed' } : liveSpot(now, p, r, q);
    M.spot = spot;
    if (!(K > 0)) { M.msg = S.loading ? S.loading + '\u2026' : (spot ? 'Pick a strike.' : 'Type the underlying price to start.'); return M; }
    if (S.example && spot) exampleQuotes(toF(spot.S, now), K, T, DF);

    // Forward: put-call parity and the price feed, each weighted by how precisely it pins the price.
    var par = parity(DF, K), ests = [];
    if (par) ests.push({ F: par.F, s: Math.sqrt(Math.pow(par.u / 2, 2) + (amer ? Math.pow(0.15 * r * K * T, 2) : 0)) + 1e-9, par: true });
    if (spot && spot.S > 0) ests.push({ F: toF(spot.S, now), s: spot.S * spot.sigma });
    if (ests.length === 2 && p.key !== 'VIX' && S.typed.und == null && !S.example) {
      var gapF = Math.abs(ests[0].F / ests[1].F - 1), lim = Math.max(0.0025, 4 * (ests[0].s + ests[1].s) / ests[1].F);
      if (gapF > lim) {
        M.conflict = gapF;
        if (spot.fresh || gapF > 0.02) {
          // fresh underlying, quotes that have not caught up: leave the quotes out altogether
          M.staleQuotes = true; QLIVE = false; M.qLive = false; par = null; ests.shift();
        } else { M.staleFeed = true; ests.pop(); }
      }
    }
    if (!ests.length) { M.msg = S.loading ? S.loading + '\u2026' : 'Type the underlying price to start.'; return M; }
    var sw = 0, sf = 0;
    ests.forEach(function (e) { var w = 1 / (e.s * e.s); sw += w; sf += w * e.F; });
    var F0 = sf / sw, S0 = toS(F0, now);
    M.F0 = F0; M.S0 = S0; M.parS = par ? toS(par.F, now) : null;
    M.parW = ests[0].par ? (1 / (ests[0].s * ests[0].s)) / sw : 0;

    var sqT = Math.sqrt(T);
    function ivOf(c, price, k) { return E.impliedSd(c, price, F0, k, DF) / sqT; }
    function side(k, c) {
      var qt = quote(k, c) || {}, o = { bid: qt.bid > 0 ? qt.bid : null, ask: qt.ask > 0 ? qt.ask : null };
      o.mid = (o.bid && o.ask && o.ask >= o.bid) ? (o.bid + o.ask) / 2 : null;
      o.ivBid = o.bid ? ivOf(c, o.bid, k) : NaN; o.ivAsk = o.ask ? ivOf(c, o.ask, k) : NaN; o.ivMid = o.mid ? ivOf(c, o.mid, k) : NaN;
      return o;
    }
    function fairAt(k) {
      var c = side(k, 1), pu = side(k, -1), w = 0, s = 0;
      [c, pu].forEach(function (x) {
        if (!fin(x.ivMid) || !fin(x.ivAsk)) return;
        var h = Math.max((x.ivAsk - (fin(x.ivBid) ? x.ivBid : 0)) / 2, 0.002), ww = 1 / (h * h);
        w += ww; s += ww * x.ivMid;
      });
      return { iv: w ? s / w : NaN, c: c, p: pu };
    }
    M.fairAt = fairAt;
    var fair = fairAt(K), sel = cp > 0 ? fair.c : fair.p;
    M.sel = sel; M.fairIV = fair.iv;

    var clock = E.buildClock(now, exp, S.clock);
    M.clock = clock;
    function value(Sx, t, Vtot) {
      if (t >= exp) return Math.max(cp * (Sx - K), 0);
      var remT = (exp - t) / E.YEAR, frac = clock.total > 0 ? clock.rem(t) / clock.total : 0, Fx = toF(Sx, t);
      var v = Fx > 0 ? E.price(cp, Fx, K, Vtot * frac, Math.exp(-r * remT)) : (cp < 0 ? K * Math.exp(-r * remT) : 0);
      return amer ? Math.max(v, cp * (Sx - K)) : v;
    }

    // Close reference: the previous session's closing trade, carried forward on the decay clock.
    var R = S.ref;
    if (R && R.key === contractKey() && !R.none) {
      var Tc = (exp - R.t) / E.YEAR;
      if (Tc > 0) {
        var sdc = E.impliedSd(cp, R.opt, toF(R.und, R.t), K, Math.exp(-r * Tc));
        if (fin(sdc)) {
          var ckc = E.buildClock(R.t, exp, S.clock), Vn = sdc * sdc * (ckc.total > 0 ? ckc.rem(now) / ckc.total : 0);
          M.ref = { ivClose: sdc / Math.sqrt(Tc), ivNow: Math.sqrt(Vn / T), px: value(S0, now, Vn), opt: R.opt, und: R.und, t: R.t, vol: R.vol };
        }
      }
    }
    M.refNone = !!(R && R.key === contractKey() && R.none);

    var srcIV = { fair: M.fairIV, bid: sel.ivBid, ask: sel.ivAsk, ref: M.ref ? M.ref.ivNow : NaN, typed: S.ivTyped };
    var base = srcIV[S.ivSrc], used = S.ivSrc;
    if (!(base > 0) || !fin(base)) {
      var order = [['fair', M.fairIV], ['mid', sel.ivMid], ['ref', srcIV.ref], ['typed', S.ivTyped], ['default', 0.25]];
      for (var i = 0; i < order.length; i++) if (fin(order[i][1]) && order[i][1] > 0) { base = order[i][1]; used = order[i][0]; break; }
    }
    M.ivBase = base; M.ivUsedSrc = used; M.iv = base * S.ivMult; M.srcIV = srcIV;
    var V0 = M.iv * M.iv * T;
    M.theo = value(S0, now, V0);
    M.fairPx = fin(M.fairIV) ? value(S0, now, M.fairIV * M.fairIV * T) : null;

    var ent = { bid: sel.bid, ask: sel.ask, mid: sel.mid, fair: M.fairPx, custom: S.entryVal }[S.entryMode];
    M.entrySrc = S.entryMode;
    if (!(ent > 0)) { ent = sel.mid || M.fairPx || M.theo; M.entrySrc = sel.mid ? 'mid' : (M.fairPx ? 'fair' : 'model'); }
    M.entry = ent; M.cost = ent * 100 * S.qty;
    M.entryIV = ent > 0 ? ivOf(cp, ent, K) : NaN;

    var sd0 = Math.sqrt(V0), d1 = sd0 > 0 ? E.d1(F0, K, V0) : (F0 > K ? 99 : -99);
    M.delta = cp * DF * Math.exp((isIdx ? b : r) * T) * E.cdf(cp * d1);
    M.vega = DF * F0 * E.pdf(d1) * sqT * 0.01;
    M.decay = value(S0, Math.min(now + E.DAY, exp), V0) - M.theo;
    M.decayTo = Math.min(now + E.DAY, exp);
    M.beExp = K + cp * ent;
    M.half = (sel.bid && sel.ask && sel.ask > sel.bid) ? (sel.ask - sel.bid) / 2 : 0;
    var cut = S.exitBid ? M.half : 0;

    // Axes
    var fut = (p.fut && S.info && S.info.fut > 0) ? S.info.fut : null;
    M.fut = fut;
    var onFut = S.axis === 'fut' && fut;
    M.axisFut = !!onFut;
    M.toAxis = function (x) { return onFut ? fut + (x - S0) / p.futMult : x; };
    M.fromAxis = function (x) { return onFut ? S0 + (x - fut) * p.futMult : x; };
    M.axisName = onFut ? p.futName : (p.key === 'VIX' ? 'VIX fwd' : p.key);

    var rb = S.rangeBase;
    if (!(rb > 0)) { rb = Math.min(0.6, Math.max(0.004, 1.25 * base * sqT)); if (used !== 'default' && !S.loading) S.rangeBase = rb; }
    var pct = Math.min(0.9, Math.max(0.002, rb * S.rangeMult));
    M.pct = pct;
    var lad = E.ladder(M.toAxis(S0), pct, S.rows), rows = lad.rows.map(function (a) { return { S: M.fromAxis(a), a: a }; });
    M.step = lad.step;
    var special = [{ S: S0, a: M.toAxis(S0), kind: 'now' }];
    if (S.target > 0) special.push({ S: S.target, a: M.toAxis(S.target), kind: 'tgt' });
    if (S.stop > 0) special.push({ S: S.stop, a: M.toAxis(S.stop), kind: 'stp' });
    special.forEach(function (sp) {
      rows = rows.filter(function (rw) { return rw.kind || Math.abs(rw.a - sp.a) > lad.step * 0.3; });
      rows.push(sp);
    });
    rows = rows.filter(function (rw) { return rw.S > 0; }).sort(function (x, y) { return y.S - x.S; });
    // Time columns: as many as fit beside the price column at this width.
    var maxLen = 0, tags = false;
    rows.forEach(function (rw) {
      var a = rw.a;
      if (rw.kind) rw.label = num(a, a >= 2000 ? 1 : 2);
      else rw.label = num(a, lad.step >= 1 && Math.abs(a - Math.round(a)) < 1e-9 ? 0 : (Math.abs(a * 10 - Math.round(a * 10)) < 1e-9 ? 1 : 2));
      if (rw.label.length > maxLen) maxLen = rw.label.length;
      if (rw.kind === 'tgt' || rw.kind === 'stp') tags = true;
    });
    var first = 9 + 6.5 * maxLen + (tags ? 21 : 0);
    var ncols = Math.max(4, Math.min(12, Math.floor((S.gridW - first) / 41)));
    M.tight = (S.gridW - first) / ncols < 54;
    var cols = E.timeColumns(now, exp, ncols, clock), maxGain = 0;
    rows.forEach(function (rw) {
      rw.cells = cols.map(function (t) {
        var v = value(rw.S, t, V0);
        if (t < exp && cut) v = Math.max(v - cut, 0);
        var pl = (v - ent) * 100 * S.qty;
        if (pl > maxGain) maxGain = pl;
        return { v: v, pl: pl };
      });
      if (!rw.kind && Math.abs(rw.S - K) < 1e-9) rw.strike = true;
    });
    M.rows = rows; M.cols = cols; M.maxGain = maxGain;

    // Chart lines
    var lo = rows[rows.length - 1].S, hi = rows[0].S, tw = snapTime(clock.at(clock.total * S.when), now, exp, clock), xs = [], N = 96;
    for (var j = 0; j <= N; j++) xs.push(lo + (hi - lo) * j / N);
    function line(t) { return xs.map(function (x) { var v = value(x, t, V0); if (t < exp && cut) v = Math.max(v - cut, 0); return (v - ent) * 100 * S.qty; }); }
    M.chart = { xs: xs, now: line(now), mid: line(tw), exp: line(exp), tw: tw, lo: lo, hi: hi };
    M.plAt = function (x, t) { var v = value(x, t, V0); if (t < exp && cut) v = Math.max(v - cut, 0); return (v - ent) * 100 * S.qty; };
    M.ok = true;
    return M;
  }

  /* ------------------------------------------------------------------ rendering */
  var M = null, expSig = '';
  function setVal(el, v) { if (document.activeElement !== el && el.value !== v) el.value = v; }
  function press(group, v) {
    var bs = group.querySelectorAll('button');
    for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', bs[i].getAttribute('data-v') === String(v) ? 'true' : 'false');
  }
  function sessText(p, now) {
    var s = E.session(p.cls, now), el = $('sess'), t;
    if (s.state === 'gth') t = 'GTH open until ' + clkMs(s.endsMs);
    else if (s.state === 'rth') t = 'Regular session until ' + clkMs(s.endsMs);
    else if (s.state === 'curb') t = 'Curb session until ' + clkMs(s.endsMs);
    else if (s.nextMs) t = 'Closed' + DOT + (s.nextState === 'gth' ? 'GTH' : 'session') + ' opens ' + when(s.nextMs, now);
    else t = 'Closed';
    el.textContent = p.key + ' options: ' + t + ' ET';
    el.className = 'pill' + (s.state !== 'closed' ? ' on' : '');
  }
  function errText(server, e) {
    switch (e.code) {
      case 'needs_reauth': return 'Reconnect ' + server + ' in Claude settings under Connectors.';
      case 'server_not_connected': case 'server_not_found': case 'selection_required': return server + ' is not connected. Add it in Claude settings under Connectors.';
      case 'not_in_manifest': case 'approval_required': case 'consent_required': case 'not_granted': return 'This page was not allowed to use ' + server + '. Tap Retry and allow it.';
      case 'blocked_by_policy': return server + ' is blocked for this page.';
      case 'tool_error': return server + ' answered with an error: ' + String(e.message || '').slice(0, 140);
      case 'capability_disabled': case 'capability_removed': return 'Live data is not available in this view.';
      default: return server + ' did not answer. Tap Retry.';
    }
  }
  function paintLive() {
    var b = $('live'), t = $('liveTxt'), L = S.live, cls = 'livebtn', txt;
    var errs = Object.keys(L.err);
    if (!L.mcp) { txt = L.state === 'init' ? 'Connecting' : 'No live data'; if (L.state === 'init') cls += ' busy'; }
    else if (S.loading || S.refreshing) { txt = 'Updating'; cls += ' ok busy'; }
    else if (errs.indexOf(quoteSrc(P[S.tk])) >= 0) { txt = 'Retry'; cls += ' bad'; }
    else if (L.at) {
      var age = Math.max(0, Math.round((nowMs() - L.at) / 1000));
      txt = 'Live' + DOT + (age < 90 ? age + 's ago' : Math.round(age / 60) + 'm ago');
      cls += age > 75 ? ' warn' : ' ok';
    } else { txt = 'Refresh'; cls += ' warn'; }
    b.className = cls; t.textContent = txt;
  }
  function paintNotice() {
    var lines = [], L = S.live, p = P[S.tk];
    if (S.toast) lines.push(esc(S.toast));
    Object.keys(L.err).forEach(function (srv) {
      if (p.cls === 'index' && srv !== quoteSrc(p)) return;
      var extra = srv === MD && S.info && S.info.fallback ? ' Using the Tradingview price for ' + p.key + ' meanwhile.' : '';
      lines.push(esc(errText(srv, L.err[srv]) + extra) + ' <button type="button" class="link" data-retry="1">Retry</button>');
    });
    if (S.example) lines.push('Example values, not a live quote. ' + (L.state === 'init' ? 'Connecting to your data…' : (L.mcp ? '' : 'Open this page in Claude to load live quotes, or type your own numbers.')));
    else if (!L.mcp && L.state !== 'init') lines.push('No live data in this view. Type the underlying price and the quote you see.');
    if (L.mcp && !S.expsVerified && S.exps.length && !S.loading) lines.push('Could not confirm which expirations are listed, so the list is a guess.');
    var el = $('notice');
    el.hidden = !lines.length;
    el.innerHTML = lines.map(function (l) { return '<div>' + l + '</div>'; }).join('');
  }
  function paintPick(now) {
    var p = P[S.tk];
    $('tk').value = S.tk; press($('cp'), S.cp);
    var sig = S.tk + ':' + S.exps.join(',') + ':' + E.et(now).dn + ':' + S.expsVerified;
    if (sig !== expSig) {
      expSig = sig;
      var today = E.et(now).dn;
      $('exp').innerHTML = S.exps.length ? S.exps.map(function (dn) {
        var d = E.ymd(dn);
        return '<option value="' + dn + '">' + DOW[d.dow] + ' ' + MON[d.m - 1] + ' ' + d.d + DOT + (dn - today) + 'd</option>';
      }).join('') : '<option value="">' + (S.loading ? 'Loading…' : 'None') + '</option>';
    }
    if (S.expDn != null) $('exp').value = String(S.expDn);
    setVal($('k'), S.K > 0 ? String(S.K) : '');
    void p;
  }
  function paintChain() {
    var card = $('chainCard');
    if (!S.strip.length || !M.ok) { card.hidden = true; return; }
    card.hidden = false;
    var atm = nearest(S.strip, M.F0), h = '<thead><tr><th>Call bid</th><th>ask</th><th class="k">Strike</th><th>Put bid</th><th>ask</th><th class="iv">IV</th></tr></thead><tbody>';
    S.strip.forEach(function (k) {
      var f = M.fairAt(k), sc = (k === S.K && S.cp > 0) ? ' sel' : '', sp = (k === S.K && S.cp < 0) ? ' sel' : '';
      var c = f.c, pu = f.p, dim = '';
      if (!M.qLive) { c = S.q[k + '|1'] || {}; pu = S.q[k + '|-1'] || {}; dim = ' dim'; }
      h += '<tr class="' + (k === atm ? 'atm' : '') + '" data-k="' + k + '">' +
        '<td class="c' + sc + dim + '" data-cp="1">' + px(c.bid) + '</td><td class="c' + sc + dim + '" data-cp="1">' + px(c.ask) + '</td>' +
        '<td class="k">' + cellK(k) + '</td>' +
        '<td class="c' + sp + dim + '" data-cp="-1">' + px(pu.bid) + '</td><td class="c' + sp + dim + '" data-cp="-1">' + px(pu.ask) + '</td>' +
        '<td class="iv">' + ivs(f.iv) + '</td></tr>';
    });
    $('chain').innerHTML = h + '</tbody>';
    $('chainNote').textContent = M.qLive ? 'Tap a price to pick that contract' : (M.staleQuotes ? 'These quotes look stale' : 'Last session\u2019s quotes, options are closed');
    var key = S.tk + '|' + S.expDn + '|' + S.K + '|' + S.strip.length, wrap = $('chain').parentNode, row = $('chain').querySelector('tr[data-k="' + S.K + '"]');
    if (key !== S.chainKey && row) { S.chainKey = key; wrap.scrollTop = Math.max(0, row.offsetTop - (wrap.clientHeight - row.offsetHeight) / 2); }
  }
  function cellK(k) { return Number.isInteger(k) ? num(k, 0) : String(k); }
  function lastDayName() { var ls = E.lastSession(nowMs()), d = E.ymd(ls.dn); return DOW[d.dow]; }

  function paintQuote() {
    var p = P[S.tk], sel = M.ok ? M.sel : {}, any = S.typed.und != null || S.typed.bid != null || S.typed.ask != null;
    $('undLab').textContent = p.key === 'VIX' ? 'VIX forward' : p.key + ' price';
    $('untype').hidden = !any || !S.live.mcp;
    $('und').classList.toggle('typed', S.typed.und != null);
    $('bid').classList.toggle('typed', S.typed.bid != null);
    $('ask').classList.toggle('typed', S.typed.ask != null);
    setVal($('und'), M.ok ? plain(M.S0, M.S0 >= 2000 ? 1 : 2) : (S.typed.und != null ? String(S.typed.und) : ''));
    setVal($('bid'), sel.bid ? plain(sel.bid, 2) : '');
    setVal($('ask'), sel.ask ? plain(sel.ask, 2) : '');
    $('bid').placeholder = $('ask').placeholder = (M.ok && !M.qLive) ? (M.staleQuotes ? 'stale' : 'closed') : '';
    var note = '';
    if (M.ok) {
      var sp = M.spot, parts = [];
      if (S.typed.und != null) parts.push('Typed. Clear the box to go back to the live price.');
      else {
        if (sp) parts.push((sp.src === 'last trade' ? 'Last trade ' : sp.src === 'example' ? 'Example ' : 'From ' + sp.src + ' ') + '<b class="num">' + und(sp.S) + '</b>' + (sp.at && sp.src === 'last trade' ? ' at ' + clkMs(sp.at) : '') +
          (sp.delayed ? ' <b class="acc">(delayed feed)</b>' : (sp.age > 120 && E.session(p.cls, M.now).state !== 'closed' ? ' <b class="acc">(' + Math.round(sp.age / 60) + ' min old)</b>' : '')));
        if (M.parS && M.parW > 0.02 && !S.example) {
          var gap = sp ? Math.abs(M.parS / sp.S - 1) : 0;
          parts.push('options imply <b class="num">' + und(M.parS) + '</b>' + (M.staleFeed ? ' <b class="acc">(the price feed is ' + (gap * 100).toFixed(2) + '% away and old, so it is left out)</b>' : gap > 0.0006 ? ' (' + (gap * 100).toFixed(2) + '% apart)' : ''));
        }
        if (p.key === 'VIX') parts.push('spot VIX ' + (S.info.vixSpot ? und(S.info.vixSpot) : DASH));
      }
      note = parts.join(DOT);
      if (M.staleQuotes) note += '<br><b class="acc">The option quotes sit ' + (M.conflict * 100).toFixed(2) + '% away from the underlying, so they look stale and are left out.</b> Type a bid and ask to use your own.';
      else if (!M.qLive) {
        var sx = E.session(p.cls, M.now);
        note += '<br>Options are closed' + (sx.nextMs ? ' until ' + when(sx.nextMs, M.now) + ' ET' : '') + ', so the last posted bid and ask are left out. Type a bid and ask to use your own.';
      }
    } else note = esc(M.msg || '');
    $('undNote').innerHTML = note;

    var big = $('fairBig'), cap = $('fairCap'), box = $('barBox'), leg = $('legend'), refN = $('refNote');
    if (!M.ok) { big.textContent = ''; cap.textContent = ''; box.hidden = true; leg.innerHTML = ''; refN.textContent = ''; return; }
    var fairPx = M.fairPx, name = (S.cp > 0 ? 'call' : 'put');
    if (fin(fairPx)) { big.textContent = px(fairPx); cap.innerHTML = 'fair value of the ' + cellK(M.K) + ' ' + name + ', IV <b class="num">' + ivs(M.fairIV) + '%</b>'; }
    else {
      big.textContent = px(M.theo);
      cap.innerHTML = M.ivUsedSrc === 'ref' ? 'value of the ' + cellK(M.K) + ' ' + name + ' at ' + lastDayName() + '\u2019s closing volatility, IV <b class="num">' + ivs(M.iv) + '%</b> on today\u2019s clock'
        : M.ivUsedSrc === 'default' ? 'placeholder at IV 25%. No quote or closing trade to read volatility from, so set it below.'
        : 'model value of the ' + cellK(M.K) + ' ' + name + ' at IV <b class="num">' + ivs(M.iv) + '%</b>';
    }
    big.style.color = fin(fairPx) ? '' : (M.ivUsedSrc === 'default' ? 'var(--muted)' : 'var(--ink)');
    var hasBar = sel.bid && sel.ask && sel.ask > sel.bid;
    box.hidden = !hasBar;
    if (hasBar) {
      var w = sel.ask - sel.bid;
      var pos = function (v) { return Math.max(0, Math.min(1, (v - sel.bid) / w)) * 100; };
      var off = function (v) { return (v < sel.bid - 1e-9 || v > sel.ask + 1e-9) ? ' off' : ''; };
      var h = '<div class="track"></div><div class="tick mid" style="left:50%"><i></i></div>';
      if (M.ref) h += '<div class="tick ref' + off(M.ref.px) + '" style="left:' + pos(M.ref.px) + '%"><i></i></div>';
      if (fin(fairPx)) h += '<div class="tick fair' + off(fairPx) + '" style="left:' + pos(fairPx) + '%"><i></i></div>';
      h += '<div class="tick you' + off(M.entry) + '" style="left:' + pos(M.entry) + '%"><i></i></div>';
      $('bar').innerHTML = h;
      $('endL').innerHTML = 'bid <b>' + px(sel.bid) + '</b>' + (fin(sel.ivBid) ? ' ' + ivs(sel.ivBid) + '%' : '');
      $('endR').innerHTML = (fin(sel.ivAsk) ? ivs(sel.ivAsk) + '% ' : '') + '<b>' + px(sel.ask) + '</b> ask';
    }
    var L = [];
    if (fin(fairPx)) L.push('<span><i class="sw fair"></i>fair <b>' + px(fairPx) + '</b></span>');
    if (sel.mid) L.push('<span><i class="sw"></i>mid <b>' + px(sel.mid) + '</b></span>');
    if (M.ref) L.push('<span><i class="sw ref"></i>' + lastDayName() + ' vol <b>' + px(M.ref.px) + '</b></span>');
    L.push('<span><i class="sw you"></i>you <b>' + px(M.entry) + '</b></span>');
    if (hasBar) {
      var volw = (fin(sel.ivAsk) && fin(sel.ivBid)) ? DOT + ((sel.ivAsk - sel.ivBid) * 100).toFixed(1) + ' IV points' : '';
      L.push('<span class="note">spread ' + px(sel.ask - sel.bid) + ' (' + ((sel.ask - sel.bid) / sel.mid * 100).toFixed(1) + '%)' + volw + '</span>');
    }
    leg.innerHTML = L.join('');
    if (M.ref) {
      var d = lastDayName();
      refN.innerHTML = d + ' ' + clkMs(M.ref.t - 15 * MIN) + DASH + clkMs(M.ref.t) + ': last traded <b class="num">' + px(M.ref.opt) + '</b> with ' + (p.key) + ' at <b class="num">' + und(M.ref.und) + '</b>, IV ' + ivs(M.ref.ivClose) + '%. ' +
        'At that same volatility it is worth <b class="num">' + px(M.ref.px) + '</b> now' + (S.clock === 'market' ? ', which quotes as IV ' + ivs(M.ref.ivNow) + '%' : '') + '.';
    } else if (M.refNone) refN.textContent = 'No trade in this contract in the last 30 minutes of ' + lastDayName() + '’s session, so there is no closing reference.';
    else refN.textContent = '';
  }

  function paintFill() {
    setVal($('qty'), String(S.qty));
    var chips = $('entryChips');
    press(chips, S.entryMode);
    if (!M.ok) { $('fillNote').textContent = ''; setVal($('entry'), ''); return; }
    var sel = M.sel, bs = chips.querySelectorAll('button');
    var avail = { bid: sel.bid, fair: M.fairPx, mid: sel.mid, ask: sel.ask };
    for (var i = 0; i < bs.length; i++) bs[i].disabled = !(avail[bs[i].getAttribute('data-v')] > 0);
    setVal($('entry'), plain(M.entry, 2));
    $('entry').classList.toggle('typed', S.entryMode === 'custom');
    var p = P[S.tk], parts = ['Cost <b class="num">$' + num(M.cost, 0) + '</b>'];
    if (fin(M.entryIV)) parts.push('IV at this price <b class="num">' + ivs(M.entryIV) + '%</b>');
    var ref = fin(M.fairPx) ? M.fairPx : null;
    if (ref !== null) {
      var over = M.entry - ref;
      if (Math.abs(over) >= 0.005) {
        var mv = Math.abs(M.delta) > 0.02 ? Math.abs(over / M.delta) : null;
        parts.push('<b class="num ' + (over > 0 ? 'dn' : 'up') + '">' + px(Math.abs(over)) + '</b> ' + (over > 0 ? 'over' : 'under') + ' fair' +
          (mv !== null && over > 0 ? ', the first <b class="num">' + und(mv) + '</b> of ' + (p.key === 'VIX' ? 'the forward' : p.key) + ' movement' : ''));
      } else parts.push('at fair value');
    }
    parts.push('breaks even at <b class="num">' + und(M.toAxis(M.beExp)) + '</b> at expiration');
    var l2 = 'Delta <b class="num">' + M.delta.toFixed(2) + '</b>' + DOT + 'time decay <b class="num">' + money(M.decay * 100 * S.qty) + '</b> by ' + when(M.decayTo, M.now) +
      DOT + '<b class="num">' + money(M.vega * 100 * S.qty).replace('+', '±') + '</b> per IV point';
    $('fillNote').innerHTML = parts.join(DOT) + '<br><span class="note">' + l2 + '</span>';
  }

  function ivPos(mult) { return Math.round(Math.log(mult) / Math.log(2.5) * 100); }
  function paintScen() {
    press($('units'), S.units);
    var chips = $('ivChips');
    if (!M.ok) { chips.innerHTML = ''; $('ivSrc').textContent = ''; $('rangeOut').textContent = ''; $('ivReset').hidden = true; return; }
    setVal($('ivNum'), (M.iv * 100).toFixed(1));
    if (document.activeElement !== $('iv')) $('iv').value = String(ivPos(S.ivMult));
    var names = { fair: 'fair value', bid: 'the bid', ask: 'the ask', ref: lastDayName() + '’s close', typed: 'typed', mid: 'the mid', 'default': 'a placeholder, set it' };
    var mult = Math.abs(S.ivMult - 1) > 0.004 ? ' × ' + S.ivMult.toFixed(2) : '';
    $('ivSrc').textContent = 'from ' + names[M.ivUsedSrc] + mult;
    $('ivReset').hidden = M.ivUsedSrc === 'fair' && !mult;
    var defs = [['bid', 'Bid', M.srcIV.bid], ['fair', 'Fair', M.srcIV.fair], ['ask', 'Ask', M.srcIV.ask]];
    if (M.ref) defs.push(['ref', lastDayName() + ' close', M.srcIV.ref]);
    chips.innerHTML = defs.map(function (d) {
      var okv = fin(d[2]) && d[2] > 0;
      return '<button type="button" data-v="' + d[0] + '" aria-pressed="' + (!mult && M.ivUsedSrc === d[0]) + '"' + (okv ? '' : ' disabled') + '>' + d[1] + ' ' + (okv ? ivs(d[2]) : DASH) + '</button>';
    }).join('');
    if (document.activeElement !== $('range')) $('range').value = String(Math.round(Math.log(S.rangeMult) / Math.log(4) * 100));
    $('rangeOut').textContent = '±' + (M.pct * 100).toFixed(M.pct < 0.02 ? 2 : 1) + '%' + ' around ' + und(M.toAxis(M.S0));
  }

  function heat(pl) {
    var c = M.cost;
    if (!(c > 0) || Math.abs(pl) < c * 0.004) return 'transparent';
    if (pl < 0) return 'rgb(var(--loss-rgb) / calc(var(--heat-min) + var(--heat-span) * ' + Math.pow(Math.min(1, -pl / c), 0.75).toFixed(3) + '))';
    return 'rgb(var(--gain-rgb) / calc(var(--heat-min) + var(--heat-span) * ' + Math.pow(Math.min(1, pl / Math.max(M.maxGain, c)), 0.6).toFixed(3) + '))';
  }
  function paintGrid() {
    var g = $('grid');
    if (!M.ok) { g.innerHTML = '<tbody><tr><td class="empty" style="text-align:left;height:auto">' + esc(M.msg || '') + '</td></tr></tbody>'; $('gridNote').textContent = ''; return; }
    var now = M.now, exp = M.exp, cols = M.cols, last = cols.length - 1;
    var longMode = cols.length > 2 && (exp - now) > 9 * E.DAY;
    var h = '<thead><tr><th class="p">' + esc(M.axisName) + '</th>';
    cols.forEach(function (t, i) {
      var top, bot;
      if (i === 0) { top = 'now'; bot = clkMs(t); }
      else if (longMode) { top = i === last ? 'exp' : DOW[E.et(t).dow]; bot = dayOf(t, now, true); }
      else if (i === last) { top = dayOf(t, now) || 'today'; bot = 'exp'; }
      else { top = dayOf(t, now); bot = clkMs(t); }
      h += '<th>' + (top || '&nbsp;') + '<b>' + bot + '</b></th>';
    });
    h += '</tr></thead><tbody>';
    M.rows.forEach(function (rw) {
      var cls = rw.kind === 'now' ? 'now' : rw.kind === 'tgt' ? 'tgt' : rw.kind === 'stp' ? 'stp' : (rw.strike ? 'strike' : '');
      var tag = rw.kind === 'tgt' ? '<small>tgt</small>' : rw.kind === 'stp' ? '<small>stp</small>' : '';
      h += '<tr class="' + cls + '"><td class="p">' + tag + rw.label + '</td>';
      rw.cells.forEach(function (c) {
        var txt = S.units === 'pl' ? cellPL(c.pl, M.tight) : S.units === 'pct' ? cellPct(c.pl / M.cost * 100) : cellPx(c.v);
        h += '<td style="background:' + heat(c.pl) + '">' + txt + '</td>';
      });
      h += '</tr>';
    });
    g.innerHTML = h + '</tbody>';
    var what = S.units === 'px' ? 'what the option is worth' : 'profit or loss on ' + S.qty + (S.qty === 1 ? ' contract' : ' contracts');
    $('gridNote').innerHTML = 'Each cell is ' + what + ' if ' + esc(M.axisName) + ' is at the row price at the column time (Eastern), paying <b class="num">' + px(M.entry) + '</b> with IV at <b class="num">' + ivs(M.iv) + '%</b>.' +
      (S.exitBid && M.half ? ' Exits are marked down ' + px(M.half) + ' to the bid.' : '') + (S.clock === 'calendar' ? ' Decay is on calendar time.' : '');
  }

  var css = {};
  function readCss() {
    var st = getComputedStyle(document.documentElement);
    ['--ink', '--muted', '--line', '--accent', '--fair', '--gain', '--loss', '--surface', '--num', '--ui'].forEach(function (k) { css[k] = st.getPropertyValue(k).trim(); });
  }
  function niceTicks(lo, hi, n) {
    var step = E.niceStep((hi - lo) / n), t = [], v = Math.ceil(lo / step - 1e-9) * step;
    for (; v <= hi + step * 1e-9; v += step) t.push(Math.abs(v) < step * 1e-9 ? 0 : v);
    return { ticks: t, step: step };
  }
  function paintChart() {
    var cv = $('cv'), dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    var c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    $('whenOut').textContent = M.ok ? when(M.chart.tw, M.now) + ' ET' : '';
    if (!M.ok) { $('chartRead').textContent = ''; $('rr').hidden = true; return; }
    if (!css['--ink']) readCss();
    var C = M.chart, L = 46, Rr = 10, Tp = 16, B = 22, pw = w - L - Rr, ph = h - Tp - B;
    var lo = Infinity, hi = -Infinity;
    [C.now, C.mid, C.exp].forEach(function (a) { a.forEach(function (v) { if (v < lo) lo = v; if (v > hi) hi = v; }); });
    lo = Math.min(lo, 0); hi = Math.max(hi, 0);
    var pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad;
    function X(x) { return L + (x - C.lo) / (C.hi - C.lo) * pw; }
    function Y(v) { return Tp + (hi - v) / (hi - lo) * ph; }
    var fontN = '10px ' + (css['--num'] || 'monospace');
    c.font = fontN; c.textBaseline = 'middle';
    // grid
    var yt = niceTicks(lo, hi, 4);
    c.lineWidth = 1;
    yt.ticks.forEach(function (v) {
      c.strokeStyle = css['--line']; c.globalAlpha = v === 0 ? 0 : 0.8;
      c.beginPath(); c.moveTo(L, Math.round(Y(v)) + 0.5); c.lineTo(w - Rr, Math.round(Y(v)) + 0.5); c.stroke();
      c.globalAlpha = 1; c.fillStyle = css['--muted']; c.textAlign = 'right';
      c.fillText(v === 0 ? '0' : cellPL(v), L - 6, Y(v));
    });
    c.strokeStyle = css['--muted']; c.globalAlpha = 0.9;
    c.beginPath(); c.moveTo(L, Math.round(Y(0)) + 0.5); c.lineTo(w - Rr, Math.round(Y(0)) + 0.5); c.stroke();
    c.globalAlpha = 1;
    var a0 = M.toAxis(C.lo), a1 = M.toAxis(C.hi), xt = niceTicks(a0, a1, w < 420 ? 4 : 6);
    c.fillStyle = css['--muted']; c.textAlign = 'left';
    var lastRight = -1e9;
    xt.ticks.forEach(function (a) {
      var x = X(M.fromAxis(a));
      if (x < L - 1 || x > w - Rr + 1) return;
      var txt = num(a, xt.step >= 1 ? 0 : (xt.step >= 0.1 ? 1 : 2)), tw = c.measureText(txt).width;
      var x0 = Math.max(L - 4, Math.min(w - Rr - tw, x - tw / 2));
      if (x0 < lastRight + 8) return;
      c.fillText(txt, x0, h - B + 12);
      lastRight = x0 + tw;
    });
    function vline(x, color, dash, alpha) {
      c.save(); c.strokeStyle = color; c.globalAlpha = alpha; c.setLineDash(dash); c.beginPath();
      c.moveTo(Math.round(x) + 0.5, Tp); c.lineTo(Math.round(x) + 0.5, Tp + ph); c.stroke(); c.restore();
    }
    function tag(text, x, y, color) {
      c.font = '10px ' + (css['--ui'] || 'sans-serif');
      var tw = c.measureText(text).width + 8, x0 = Math.max(L, Math.min(w - Rr - tw, x - tw / 2));
      c.save(); c.globalAlpha = 0.7; c.fillStyle = css['--surface']; c.fillRect(x0, y - 7, tw, 14); c.restore();
      c.fillStyle = color; c.textAlign = 'left'; c.fillText(text, x0 + 4, y); c.font = fontN;
    }
    function inX(x) { return x >= C.lo && x <= C.hi; }
    if (inX(M.K)) vline(X(M.K), css['--muted'], [2, 3], 0.9);
    vline(X(M.S0), css['--accent'], [5, 4], 0.9);
    if (S.target > 0 && inX(S.target)) vline(X(S.target), css['--gain'], [], 0.8);
    if (S.stop > 0 && inX(S.stop)) vline(X(S.stop), css['--loss'], [], 0.8);
    function draw(arr, color, width, dash) {
      c.save(); c.strokeStyle = color; c.lineWidth = width; c.lineJoin = 'round'; c.setLineDash(dash || []);
      c.beginPath();
      for (var i = 0; i < arr.length; i++) { var x = X(C.xs[i]), y = Y(arr[i]); if (i) c.lineTo(x, y); else c.moveTo(x, y); }
      c.stroke(); c.restore();
    }
    draw(C.exp, css['--ink'], 1.5);
    draw(C.now, css['--fair'], 1.5);
    draw(C.mid, css['--accent'], 2.2);
    if (inX(M.beExp)) { c.fillStyle = css['--surface']; c.strokeStyle = css['--ink']; c.lineWidth = 1.5; c.beginPath(); c.arc(X(M.beExp), Y(0), 3.2, 0, 6.2832); c.fill(); c.stroke(); }
    tag('now ' + und(M.toAxis(M.S0)), X(M.S0), Tp + 7, css['--accent']);
    if (inX(M.K)) tag('strike ' + cellK(M.K), X(M.K), Tp + 23, css['--muted']);
    var lv = Tp + 39;
    if (S.target > 0 && inX(S.target)) tag('target', X(S.target), Math.abs(X(S.target) - X(M.S0)) > 70 ? Tp + 7 : lv, css['--gain']);
    if (S.stop > 0 && inX(S.stop)) tag('stop', X(S.stop), Math.abs(X(S.stop) - X(M.S0)) > 70 ? Tp + 7 : lv, css['--loss']);
    c.font = fontN;
    // scrub read-out
    var hx = S.hover;
    if (hx != null && inX(hx)) {
      vline(X(hx), css['--ink'], [], 0.5);
      $('chartRead').innerHTML = esc(M.axisName) + ' <b class="num">' + und(M.toAxis(hx)) + '</b>: now <b class="num">' + money(M.plAt(hx, M.now)) + '</b>' + DOT + when(C.tw, M.now) + ' <b class="num">' + money(M.plAt(hx, C.tw)) + '</b>' + DOT + 'exp <b class="num">' + money(M.plAt(hx, M.exp)) + '</b>';
    } else $('chartRead').textContent = 'Drag on the chart to read a price';
    var rr = $('rr');
    if (S.target > 0 || S.stop > 0) {
      var bits = [], tg = S.target > 0 ? M.plAt(S.target, C.tw) : null, st = S.stop > 0 ? M.plAt(S.stop, C.tw) : null;
      if (tg !== null) bits.push('target ' + und(M.toAxis(S.target)) + ' <b class="num ' + (tg >= 0 ? 'up' : 'dn') + '">' + money(tg) + '</b>');
      if (st !== null) bits.push('stop ' + und(M.toAxis(S.stop)) + ' <b class="num ' + (st >= 0 ? 'up' : 'dn') + '">' + money(st) + '</b>');
      if (tg !== null && st !== null && tg > 0 && st < 0) bits.push('<b class="num">' + (tg / -st).toFixed(1) + ' to 1</b>');
      rr.innerHTML = 'By ' + when(C.tw, M.now) + ': ' + bits.join(DOT);
      rr.hidden = false;
    } else rr.hidden = true;
  }

  function paintMore() {
    var p = P[S.tk], hasFut = !!(M.ok && M.fut);
    $('axisBox').hidden = !hasFut;
    if (hasFut) {
      var bs = $('axis').querySelectorAll('button');
      bs[0].textContent = p.key; bs[1].textContent = p.futName + ' ' + und(M.fut);
      press($('axis'), M.axisFut ? 'fut' : 'cash');
    }
    var nm = M.ok ? M.axisName : p.key;
    $('tgtLab').textContent = 'Target, ' + nm + ' price'; $('stpLab').textContent = 'Stop, ' + nm + ' price';
    setVal($('tgt'), S.target > 0 && M.ok ? plain(M.toAxis(S.target), 2) : '');
    setVal($('stp'), S.stop > 0 && M.ok ? plain(M.toAxis(S.stop), 2) : '');
    $('exitBid').checked = S.exitBid;
    $('exitNote').textContent = M.ok && M.half ? 'Takes ' + px(M.half) + ' off every value before expiration, half of the current spread.' : 'Uses half of the current bid-ask spread.';
    press($('clock'), S.clock);
    setVal($('rate'), (rate() * 100).toFixed(2));
    setVal($('yld'), ((S.qOver != null ? S.qOver : p.q)).toFixed(2));
    var idx = p.cls === 'index' && p.key !== 'VIX';
    $('yldBox').hidden = !idx;
    var dn = $('divNote');
    dn.hidden = p.cls === 'index';
    if (p.cls !== 'index') {
      if (!S.div[p.key]) dn.textContent = p.key + ' pays no dividend.';
      else if (M.ok && M.divs.length) dn.innerHTML = 'Dividend before expiration: ' + M.divs.map(function (d) { var e = E.ymd(d.dn); return '<b class="num">$' + d.amt.toFixed(2) + '</b> ex ' + DOW[e.dow] + ' ' + MON[e.m - 1] + ' ' + e.d; }).join(', ') + '. It is taken out of the forward.';
      else if (M.ok && M.divNext) { var e2 = E.ymd(M.divNext); dn.innerHTML = 'No dividend before this expiration. Next ex-date about ' + MON[e2.m - 1] + ' ' + e2.d + ', <b class="num">$' + M.divAmt.toFixed(2) + '</b>.'; }
      else dn.textContent = '';
    }
  }

  function render() {
    var now = nowMs(), p = P[S.tk];
    M = compute();
    sessText(p, now);
    paintLive(); paintNotice(); paintPick(now); paintChain(); paintQuote(); paintFill(); paintScen(); paintGrid(); paintChart(); paintMore();
    $('foot').textContent = (p.chain === 'md' ? 'VIX quotes from market-data (Schwab), priced on the forward the options imply for this expiration. All times Eastern.' : 'Option quotes from Tradingview. Stock and ETF prices from market-data (Schwab), extended hours included. All times Eastern.');
  }
  function layout() {
    S.gridW = $('gridwrap').clientWidth || 340;
    S.rows = window.innerWidth < 700 ? 13 : 17;
  }

  /* ------------------------------------------------------------------ events */
  function on(id, ev, fn) { $(id).addEventListener(ev, fn); }
  function segClick(id, fn) {
    on(id, 'click', function (e) { var b = e.target.closest('button'); if (b && !b.disabled) fn(b.getAttribute('data-v')); });
  }
  function commit(id, fn) {
    var el = $(id);
    el.addEventListener('change', function () { fn(el.value.trim()); });
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter') el.blur(); });
  }
  function wire() {
    var tk = $('tk');
    buildTickers();
    on('tk', 'change', function () {
      S.toast = null;
      if (tk.value === '+') { $('tkNewBox').hidden = false; $('tkNew').value = ''; $('tkNew').focus(); return; }
      $('tkNewBox').hidden = true;
      S.tk = tk.value; persist(); loadTicker();
    });
    commit('tkNew', function (v) { if (v) addTicker(v); else { $('tkNewBox').hidden = true; tk.value = S.tk; } });
    segClick('cp', function (v) { S.cp = +v; resetContract(false); persist(); render(); loadRef(S.seq); });
    on('exp', 'change', function () { var v = +$('exp').value; if (v) { S.toast = null; changeExpiry(v); } });
    commit('k', function (v) { var k = parseNum(v); S.toast = null; if (k > 0) tryStrike(k); else render(); });
    on('kUp', 'click', function () { S.toast = null; stepStrike(1); });
    on('kDn', 'click', function () { S.toast = null; stepStrike(-1); });
    on('chain', 'click', function (e) {
      var td = e.target.closest('td'), tr = e.target.closest('tr');
      if (!td || !tr || !tr.getAttribute('data-k')) return;
      var cp = td.getAttribute('data-cp');
      setStrike(+tr.getAttribute('data-k'), cp ? +cp : 0);
    });
    commit('und', function (v) { var x = parseNum(v); S.typed.und = x > 0 ? x : null; S.rangeBase = null; if (S.typed.und != null && !S.strikes.length) offlineStrikes(); render(); });
    commit('bid', function (v) { var x = parseNum(v); S.typed.bid = x > 0 ? x : null; render(); });
    commit('ask', function (v) { var x = parseNum(v); S.typed.ask = x > 0 ? x : null; render(); });
    on('untype', 'click', function () { S.typed.und = S.typed.bid = S.typed.ask = null; render(); });
    commit('entry', function (v) { var x = parseNum(v); if (x > 0) { S.entryMode = 'custom'; S.entryVal = x; } else { S.entryMode = 'mid'; S.entryVal = null; } render(); });
    segClick('entryChips', function (v) { S.entryMode = v; S.entryVal = null; render(); });
    commit('qty', function (v) { var x = parseNum(v); S.qty = x >= 1 ? Math.min(999, Math.round(x)) : 1; persist(); render(); });
    segClick('units', function (v) { S.units = v; persist(); render(); });
    on('iv', 'input', function () { S.ivMult = Math.exp(+$('iv').value / 100 * Math.log(2.5)); render(); });
    commit('ivNum', function (v) { var x = parseNum(v); if (x > 0 && x < 2000) { S.ivSrc = 'typed'; S.ivTyped = x / 100; S.ivMult = 1; } render(); });
    on('ivReset', 'click', function () { S.ivSrc = 'fair'; S.ivMult = 1; render(); });
    segClick('ivChips', function (v) { S.ivSrc = v; S.ivMult = 1; render(); });
    on('range', 'input', function () { S.rangeMult = Math.exp(+$('range').value / 100 * Math.log(4)); render(); });
    on('when', 'input', function () { S.when = +$('when').value / 1000; render(); });
    commit('tgt', function (v) { var x = parseNum(v); S.target = x > 0 && M && M.ok ? M.fromAxis(x) : (x > 0 ? x : null); render(); });
    commit('stp', function (v) { var x = parseNum(v); S.stop = x > 0 && M && M.ok ? M.fromAxis(x) : (x > 0 ? x : null); render(); });
    segClick('axis', function (v) { S.axis = v; render(); });
    on('exitBid', 'change', function () { S.exitBid = $('exitBid').checked; render(); });
    segClick('clock', function (v) { S.clock = v; persist(); render(); });
    commit('rate', function (v) { var x = parseNum(v); S.rOver = x !== null && x >= 0 && x < 25 ? x : null; render(); });
    commit('yld', function (v) { var x = parseNum(v); S.qOver = x !== null && x >= 0 && x < 40 ? x : null; render(); });
    on('live', 'click', function () { S.toast = null; if (!S.live.mcp) { if (S.live.state !== 'init') initLive(); return; } refresh(true); });
    on('notice', 'click', function (e) { if (e.target.getAttribute('data-retry')) { S.toast = null; refresh(true); } });
    var cv = $('cv');
    function scrub(e) {
      if (!M || !M.ok) return;
      var r = cv.getBoundingClientRect(), x = e.clientX - r.left, L = 46, pw = r.width - L - 10;
      S.hover = M.chart.lo + Math.max(0, Math.min(1, (x - L) / pw)) * (M.chart.hi - M.chart.lo);
      paintChart();
    }
    cv.addEventListener('pointerdown', scrub);
    cv.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' || e.buttons || e.pressure > 0) scrub(e); });
    cv.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') { S.hover = null; paintChart(); } });
    var rz;
    window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { layout(); render(); }, 120); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && S.live.mcp && S.live.at && nowMs() - S.live.at > 25000) refresh(); });
    var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    function retheme() { readCss(); if (M) paintChart(); }
    if (mq && mq.addEventListener) mq.addEventListener('change', retheme);
    if (window.MutationObserver) new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (M) paintChart(); });
  }
  function buildTickers() {
    var custom = Object.keys(P).filter(function (k) { return P[k].custom; }).sort();
    var groups = E.GROUPS.concat(custom.length ? [{ label: 'Other, regular hours', keys: custom }] : []);
    $('tk').innerHTML = groups.map(function (g) {
      return '<optgroup label="' + esc(g.label) + '">' + g.keys.map(function (k) { return '<option value="' + k + '">' + k + '</option>'; }).join('') + '</optgroup>';
    }).join('') + '<option value="+">Other ticker\u2026</option>';
  }
  // Any US-listed stock or ETF: find its exchange, then load it like the rest.
  function addTicker(raw) {
    var key = String(raw).toUpperCase().replace(/[^A-Z]/g, '');
    function go(tv) {
      var p = E.addProduct(key, tv);
      if (!p) { S.toast = 'That does not look like a ticker.'; $('tk').value = S.tk; render(); return; }
      $('tkNewBox').hidden = true;
      buildTickers(); S.tk = key; persist(); loadTicker();
    }
    if (!key) return;
    if (P[key] || !S.live.mcp) { go(null); return; }
    S.toast = null; S.loading = 'Looking up ' + key; paintLive();
    quietCall(TV, 'mcp-tv-search-symbols', { query: key }).then(function (pl) {
      var list = (pl && pl.data && pl.data.symbols) || [], hit = null;
      list.forEach(function (x) {
        var parts = String(x.symbol).split(':');
        if (!hit && parts[1] === key && /^(NASDAQ|NYSE|AMEX)$/.test(parts[0]) && /^(stock|fund|dr)$/.test(x.type)) hit = x.symbol;
      });
      S.loading = null;
      if (!hit) { S.toast = 'Could not find ' + key + ' on a US exchange.'; $('tk').value = S.tk; $('tkNewBox').hidden = true; render(); return; }
      go(hit);
    }).catch(function () { S.loading = null; go(null); });
  }
  function offlineStrikes() {
    var p = P[S.tk], g = S.typed.und;
    S.strikes = E.strikeCandidates(p, g, g, 46);
    var st = E.fineStep(p, g);
    if (!(S.K > 0)) S.K = Math.max(st, Math.round(g / st) * st);
  }

  function initLive() {
    var L = S.live;
    if (!(window.claude && typeof window.claude.use === 'function')) {
      // the bridge can arrive a moment after the page: keep looking for ten seconds
      if (Date.now() - BOOT < 10000) { L.state = 'init'; setTimeout(initLive, 300); return; }
      L.state = 'off'; render(); return;
    }
    L.state = 'init'; paintLive(); paintNotice();
    window.claude.use('mcp').then(function (mcp) {
      if (!mcp) { L.state = 'off'; render(); return; }
      L.mcp = mcp; L.state = 'on';
      loadTicker();
    }, function () { L.state = 'off'; render(); });
  }

  wire(); layout(); readCss();
  offline();          // a complete example at rest, replaced as soon as live quotes arrive
  initLive();
  setInterval(function () {
    if (document.hidden) return;
    if (S.live.mcp && !S.loading && !S.refreshing && !S.live.err[quoteSrc(P[S.tk])] && S.live.at && nowMs() - S.live.at >= 29000) refresh();
    else paintLive();
  }, 5000);
  setInterval(function () { if (!document.hidden && !S.live.mcp) render(); }, 60000);
  if (window.__GTH_TEST__) window.__gth = { S: S, render: render, refresh: refresh, model: function () { return M; } };
})();
