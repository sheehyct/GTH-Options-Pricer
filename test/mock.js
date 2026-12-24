// Stand-in for the page's connector bridge, shaped like the real tool answers captured on 16 Nov 2026.
(function () {
  var NOW = __NOW__, OPTS = __OPTS__, BOOT = Date.now();
  window.__GTH_TEST__ = { now: NOW };
  var calls = []; window.__calls = calls;
  var LAST = { COIN: 241.3, SPY: 749.01, QQQ: 670.7, IWM: 276.2, GLD: 354.55, XLF: 58.79, AAPL: 357.68, AMD: 505.01, AMZN: 265.16, AVGO: 334.9, BABA: 92.42, BAC: 50.86, F: 11.88, GOOG: 290.55, GOOGL: 293.94, HOOD: 73.13, INTC: 56.4, META: 636.6, MRVL: 147.3, MSFT: 524.03, MU: 728.11, NFLX: 62.7, NOK: 7.85, NVDA: 157.81, ORCL: 121.15, PFE: 29.16, PLTR: 165.87, SNDK: 828.36, TSLA: 385.4, TSM: 378.41 };
  var CLOSE = { SPY: 754.37, AAPL: 356.27, MU: 778.31, NVDA: 162.85, HOOD: 77.86 };
  var TRUE = { SPY: 749.6, SPXW: 7516.1, XSP: 751.61, RUTW: 2776.8, VIX: 19.86 };       // what option makers are centred on
  var VOL = { COIN: 0.8, MSFT: 0.3, SPY: 0.205, QQQ: 0.29, IWM: 0.26, GLD: 0.24, XLF: 0.2, SPXW: 0.2, XSP: 0.2, RUTW: 0.25, VIX: 1.1, AAPL: 0.27, MU: 1.03, NVDA: 1.1, HOOD: 0.95, F: 0.45, NOK: 0.7, TSLA: 0.62, SNDK: 1.4, AMD: 1.0 };
  var SPR = { COIN: 0.1, MSFT: 0.12, SPY: 0.03, QQQ: 0.05, IWM: 0.06, GLD: 0.25, XLF: 0.9, SPXW: 0.008, XSP: 0.01, RUTW: 0.07, VIX: 0.13, AAPL: 0.22, MU: 0.42, NVDA: 0.05, HOOD: 0.6, F: 0.7, NOK: 1.2, TSLA: 0.2, SNDK: 0.24, AMD: 0.2 };
  var DAILY = { SPXW: 1, XSP: 1, RUTW: 1, SPY: 1, QQQ: 1, IWM: 1 }, MWF = { GLD: 1, AAPL: 1, AMZN: 1, AVGO: 1, GOOG: 1, GOOGL: 1, META: 1, MSFT: 1, NVDA: 1, TSLA: 1 };
  var REAL = { 'OPRA:SPY261120C740.0': [13.4, 13.85], 'OPRA:SPY261120P740.0': [3.48, 3.66], 'OPRA:SPY261120C749.0': [7.25, 7.45], 'OPRA:SPY261120P749.0': [6.25, 6.51], 'OPRA:SPY261120C750.0': [6.64, 6.87], 'OPRA:SPY261120P750.0': [6.85, 7.1], 'OPRA:SPY261120C751.0': [6.09, 6.32], 'OPRA:SPY261120P751.0': [7.17, 7.48], 'OPRA:SPY261120C760.0': [2.32, 2.5], 'OPRA:SPY261120P760.0': [12.33, 12.88] };
  var REFS = { 'TVC:US03MY': { close: 4.238999, change_abs: 0.004 }, 'CBOE:XSP': { close: 756.17, change_abs: -3.07 }, 'TVC:RUT': { close: 2790.489335, change_abs: -8.57 }, 'CBOE:VX1!': { close: 19.65, change_abs: 0.21 }, 'CBOE:VIX': { close: 20.62, change_abs: 1.32 }, 'CME_MINI:ES1!': { close: 7531, change_abs: -52 }, 'CME_MINI:RTY1!': { close: 2782.7, change_abs: -14.8 } };
  function E() { return window.GTHEngine; }
  function stepFor(root, S, K) {
    if (root === 'SPXW' || root === 'RUTW') return 5;
    if (root === 'VIX') return 0.5;
    if (root === 'XSP' || root === 'SPY' || root === 'QQQ' || root === 'IWM' || root === 'GLD') return 1;
    if (root === 'XLF') return 0.5;
    if (root === 'MU' || root === 'SNDK' || root === 'AMD' || root === 'META') return 5;
    if (S < 60) return 0.5; if (S < 100) return 1; return 2.5;
  }
  function listed(root, dn) {
    var e = E(), today = e.et(NOW).dn, d = e.ymd(dn);
    if (root === 'VIX') return d.dow === 3 && (dn === e.dnOf(2026, 11, 18) || dn === e.dnOf(2026, 12, 16) || dn === e.dnOf(2027, 1, 20) || dn === e.dnOf(2027, 2, 17));
    if (!e.isTrading(dn) || dn < today) return false;
    var third = dn === e.dnOf(d.y, d.m, e.nthDow(d.y, d.m, 5, 3));
    if (third) return true;
    if (DAILY[root] && dn - today < 22) return true;
    if (MWF[root] && dn - today < 15 && (d.dow === 1 || d.dow === 3 || d.dow === 5)) return true;
    return (d.dow === 5 || (d.dow === 4 && !e.isTrading(dn + 1))) && dn - today < 58;
  }
  function prodOf(root) { var P = E().PRODUCTS; for (var k in P) if (P[k].root === root) return P[k]; return E().addProduct(root, 'NASDAQ:' + root); }
  function trueSpot(root) { var v = TRUE[root] || LAST[root]; return OPTS.staleBy ? v * (1 + OPTS.staleBy) : v; }
  function theo(root, dn, cp, K, t, Sx, volScale) {
    var e = E(), p = prodOf(root), exp = e.expiryMs(p, dn), T = (exp - t) / e.YEAR; if (!(T > 0)) return null;
    var r = 0.0424, b = root === 'VIX' ? 0 : r - p.q / 100, F = Sx * Math.exp(b * T);
    var vol = (VOL[root] || 0.5) * volScale * (1 - 0.9 * Math.log(K / F)) * (1 + 0.25 * Math.exp(-T * 365 / 2));
    return e.price(cp, F, K, vol * vol * T, Math.exp(-r * T));
  }
  function optRow(sym) {
    var e = E(), o = e.parseOpra(sym); if (!o) return null;
    var S = trueSpot(o.root); if (!S || !listed(o.root, o.dn)) return null;
    var st = stepFor(o.root, S, o.strike);
    if (Math.abs(o.strike / st - Math.round(o.strike / st)) > 1e-9) return null;
    if (Math.abs(o.strike / S - 1) > 0.12 && Math.abs(o.strike / (st * 5) - Math.round(o.strike / (st * 5))) > 1e-9) return null;
    if (REAL[sym] && !OPTS.staleBy) return { bid: REAL[sym][0], ask: REAL[sym][1], close: null, change_abs: null };
    var v = theo(o.root, o.dn, o.cp, o.strike, NOW, S, 1); if (v === null) return null;
    var itm = Math.max(o.cp * (S - o.strike), 0), h = Math.max(0.01, (v - itm * 0.6) * (SPR[o.root] || 0.3) / 2 + itm * (SPR[o.root] || 0.3) * 0.06);
    var tick = S > 1000 ? 0.1 : 0.01, rd = function (x) { return Math.round(x / tick) * tick; };
    var bid = rd(v - h), ask = Math.max(rd(v + h), tick);
    if (OPTS.oneSided && o.cp > 0 && itm > 0) bid = 0;
    return { bid: bid > 0 ? +bid.toFixed(2) : 0, ask: +ask.toFixed(2), close: null, change_abs: null };
  }
  function batch(input) {
    var data = {}, missing = [];
    (input.symbols || []).forEach(function (s) {
      var row = REFS[s] || (s.indexOf('OPRA:') === 0 ? optRow(s) : null);
      if (!row && /^(NASDAQ|NYSE|AMEX):/.test(s)) { var k = s.split(':')[1]; if (LAST[k]) row = { close: CLOSE[k] || LAST[k], premarket_close: LAST[k] + 0.2, postmarket_close: null }; }
      if (row) { var o = {}; (input.columns || []).forEach(function (c) { o[c] = row[c] === undefined ? null : row[c]; }); data[s] = o; }
      else missing.push({ reason: 'Quote data not found', symbol: s });
    });
    return { count: Object.keys(data).length, data: data, missing: missing, missing_count: missing.length, success: true };
  }
  function bars(input) {
    var e = E(), from = Date.parse(input.date_from), to = Date.parse(input.date_to), out = [], s = input.symbol;
    var tbar = e.lastSession(NOW).closeMs - 15 * 60000;
    if (tbar < from || tbar > to) return { bars: [], success: true };
    if (s.indexOf('OPRA:') === 0) {
      var o = e.parseOpra(s), root = o.root, k = prodOf(root).key, Sc = root === 'SPXW' ? 7560.9 : root === 'XSP' ? 756.09 : root === 'RUTW' ? 2789.9 : (CLOSE[k] || LAST[k] * 1.01);
      if (!listed(root, o.dn) || OPTS.noRef) return { bars: [], success: true };
      var v = s === 'OPRA:SPY261120C750.0' ? 9.45 : theo(root, o.dn, o.cp, o.strike, tbar + 15 * 60000, s.indexOf('SPY') > 0 ? 754.25 : Sc, 0.8);
      out.push({ t: tbar / 1000, o: v, h: v, l: v, c: +v.toFixed(2), v: 140 });
    } else {
      var kk = s.split(':')[1], c = s === 'CBOE:XSP' ? 756.09 : s === 'TVC:RUT' ? 2789.9 : s === 'AMEX:SPY' ? 754.25 : (CLOSE[kk] || LAST[kk] * 1.01);
      out.push({ t: tbar / 1000 - 900, o: c, h: c, l: c, c: c - 1.5, v: 1 }, { t: tbar / 1000, o: c, h: c, l: c, c: c, v: 1 });
    }
    return { bars: out, count: out.length, success: true };
  }
  function snap(input) {
    var data = {};
    (input.symbols || []).forEach(function (s) {
      if (LAST[s]) data[s] = { underlying: s, last: LAST[s], last_trade_at: new Date(NOW + (Date.now() - BOOT) - 4000).toISOString(), session: 'pre-market', session_close: CLOSE[s] || LAST[s], session_date: '2026-11-13' };
      else data[s] = { underlying: s, error: 'no data for ' + s };
    });
    return { data: data, as_of: new Date().toISOString(), source: ['schwab'], stale: false, warnings: [] };
  }
  function vixDates() { var e = E(); return [[2026,11,18],[2026,11,25],[2026,12,2],[2026,12,16],[2027,1,20],[2027,2,17]].map(function (d) { return { dn: e.dnOf(d[0], d[1], d[2]), iso: d[0] + '-' + ('0' + d[1]).slice(-2) + '-' + ('0' + d[2]).slice(-2) }; }); }
  function mdExps() { return { data: { symbol: 'VIX', expirations: vixDates().map(function (d) { return { expiration: d.iso }; }) } }; }
  function mdChain(input) {
    if (OPTS.realVix) return OPTS.realVix;
    var d = vixDates().filter(function (x) { return x.iso === input.start; })[0], calls = [], puts = [];
    for (var k = 10; k <= 40; k += k < 20 ? 0.5 : 1) [1, -1].forEach(function (cp) {
      var v = theo('VIX', d.dn, cp, k, NOW, TRUE.VIX, 1), h = Math.max(0.01, v * 0.06);
      (cp > 0 ? calls : puts).push({ strike: k, bid: Math.max(0, +(v - h).toFixed(2)), ask: +(v + h).toFixed(2) });
    });
    return { data: { symbol: 'VIX', underlying_price: 20.62, expirations: [{ expiration: d.iso, calls: calls, puts: puts }] } };
  }
  function divs(input) {
    var sym = input.symbols[0];
    if (sym === 'NASDAQ:MSFT') return { count: 1, success: true, data: [{ symbol: sym, dividend_amount_recent: 0.91, dividend_amount_upcoming: 0.98, dividend_ex_date_recent: '2026-08-20', dividend_ex_date_upcoming: '2026-11-19' }] };
    if (sym === 'AMEX:SPY') return { count: 1, success: true, data: [{ symbol: sym, dividend_amount_recent: 1.888834, dividend_amount_upcoming: null, dividend_ex_date_recent: '2026-09-18', dividend_ex_date_upcoming: null }] };
    return { count: 0, success: true, data: [] };
  }
  var mcp = {
    callTool: function (server, tool, input) {
      calls.push(server + '.' + tool + ' (' + ((input.symbols || []).length || input.symbol) + ')');
      return new Promise(function (res, rej) {
        setTimeout(function () {
          if (OPTS.failMD && server === 'market-data') return rej({ code: 'needs_reauth', message: 'token expired', server: server });
          if (OPTS.failTV && server === 'Tradingview') return rej({ code: 'server_unavailable', message: 'timeout', server: server });
          if (tool === 'mcp-tv-search-symbols') return res({ content: [], payload: { success: true, data: { count: 2, symbols: [{ symbol: 'IDX:' + input.query, exchange: 'IDX', type: 'stock' }, { symbol: 'NASDAQ:' + input.query, exchange: 'NASDAQ', type: 'stock' }] } } });
          var p = tool === 'option_expirations' ? mdExps() : tool === 'option_chain' ? mdChain(input) : tool === 'market_snapshot' ? snap(input) : tool === 'mcp-tv-get-ohlcv' ? bars(input) : tool === 'mcp-tv-get-dividends-calendar' ? divs(input) : batch(input);
          res(OPTS.asText ? { content: [{ type: 'text', text: JSON.stringify(p) }] } : { content: [], payload: p });
        }, 25);
      });
    }
  };
  if (!OPTS.noClaude) window.claude = { use: function (n) { return new Promise(function (res) { setTimeout(function () { res(n === 'mcp' && !OPTS.nullMcp ? mcp : null); }, 60); }); } };
})();
