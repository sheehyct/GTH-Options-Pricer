// Engine tests against independent Python references (test/ref.json).
const E = require('../src/engine.js');
const ref = require('./ref.json');
let fails = 0, checks = 0;
function ok(cond, msg) { checks++; if (!cond) { fails++; console.log('FAIL', msg); } }
function near(a, b, tol, msg) { ok(Math.abs(a - b) <= tol, `${msg}: got ${a}, want ${b}`); }

// 1. cdf
let worst = 0;
for (const [x, v] of ref.cdf) worst = Math.max(worst, Math.abs(E.cdf(x) - v));
ok(worst < 1e-14, 'cdf max abs error ' + worst);
console.log('cdf max abs error', worst);

// 2. prices and implied vol round trip
let wp = 0, wi = 0, nIv = 0;
for (const c of ref.bs) {
  const V = c.sig * c.sig * c.T;
  const call = E.price(1, c.F, c.K, V, c.DF), put = E.price(-1, c.F, c.K, V, c.DF);
  wp = Math.max(wp, Math.abs(call - c.call) / Math.max(1, c.S), Math.abs(put - c.put) / Math.max(1, c.S));
  for (const [cp, px] of [[1, call], [-1, put]]) {
    const intrinsic = c.DF * Math.max(cp * (c.F - c.K), 0);
    if (px - intrinsic < 1e-6 * c.S) continue;            // no time value left to invert
    const sd = E.impliedSd(cp, px, c.F, c.K, c.DF);
    nIv++;
    wi = Math.max(wi, Math.abs(sd / Math.sqrt(c.T) - c.sig) / c.sig);
  }
}
ok(wp < 1e-12, 'price max rel error ' + wp);
ok(wi < 1e-6, 'implied vol max rel error ' + wi);
console.log('price max error / spot', wp, '| implied vol max rel error', wi, 'over', nIv, 'inversions');
ok(Number.isNaN(E.impliedSd(1, 4.0, 105, 100, 1)), 'call below intrinsic gives NaN');
ok(Number.isNaN(E.impliedSd(-1, 101, 95, 100, 1)), 'put above ceiling gives NaN');

// 3. Eastern time
let etBad = 0;
for (const [ms, y, m, d, min, dow] of ref.et) {
  const e = E.et(ms);
  if (e.y !== y || e.m !== m || e.d !== d || e.min !== min || e.dow !== dow) etBad++;
  if (E.etMs(y, m, d, min) !== Math.floor(ms / 60000) * 60000) {
    // the repeated hour at fall-back is ambiguous: accept either instant
    const alt = E.et(E.etMs(y, m, d, min));
    if (!(alt.y === y && alt.m === m && alt.d === d && alt.min === min)) etBad++;
  }
}
ok(etBad === 0, 'ET conversions mismatched: ' + etBad);
console.log('ET conversion points checked', ref.et.length, 'mismatches', etBad);

// 4. holidays 2026-2028
if (ref.holidays.closed) {
  const closed = new Set(ref.holidays.closed), early = new Set(ref.holidays.early);
  let bad = [];
  for (let dn = E.dnOf(2026, 1, 1); dn <= E.dnOf(2028, 12, 31); dn++) {
    const p = E.ymd(dn); if (p.dow === 0 || p.dow === 6) continue;
    const iso = `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
    const t = E.dayType(dn), want = closed.has(iso) ? 'closed' : early.has(iso) ? 'early' : 'full';
    if (t !== want) bad.push(iso + ' got ' + t + ' want ' + want);
  }
  ok(bad.length === 0, 'holiday mismatches: ' + bad.join('; '));
  console.log('holidays checked vs', ref.holidays.source, '| closed', closed.size, 'early', [...early].join(','), '| mismatches', bad.length);
} else console.log('holiday reference unavailable:', ref.holidays.error);

// 5. decay clock
for (const c of ref.clock) {
  const ck = E.buildClock(c.t0, c.t1, 'market');
  near(ck.total, c.hours, 1e-6, 'clock ' + c.name);
  // rem/at are inverses
  const mid = ck.at(ck.total * 0.37);
  near(ck.rem(mid), ck.total * 0.63, 1e-9, 'clock inverse ' + c.name);
  console.log('clock', c.name.padEnd(46), ck.total.toFixed(3), 'market-hours');
}
const cal = E.buildClock(0, 36 * E.HOUR, 'calendar');
near(cal.total, 36, 1e-12, 'calendar clock'); near(cal.rem(9 * E.HOUR), 27, 1e-12, 'calendar rem');

// 6. expiry instants, sessions, symbols
const P = E.PRODUCTS;
near(E.expiryMs(P.SPY, E.dnOf(2026, 11, 20)), Date.UTC(2026, 10, 20, 21, 0), 0, 'SPY expiry 16:00 ET');
near(E.expiryMs(P.SPY, E.dnOf(2026, 11, 27)), Date.UTC(2026, 10, 27, 18, 0), 0, 'early-close expiry 13:00 ET');
near(E.expiryMs(P.VIX, E.dnOf(2026, 11, 18)), Date.UTC(2026, 10, 18, 14, 30), 0, 'VIX settles Wed 9:30 ET');
ok(E.opra(P.SPY, E.dnOf(2026, 11, 20), 1, 750) === 'OPRA:SPY261120C750.0', 'opra int strike');
ok(E.opra(P.SPX, E.dnOf(2026, 11, 16), -1, 7515) === 'OPRA:SPXW261116P7515.0', 'opra SPXW');
ok(E.opra(P.F, E.dnOf(2026, 11, 20), 1, 11.5) === 'OPRA:F261120C11.5', 'opra half strike');
ok(E.opra(P.RUT, E.dnOf(2026, 11, 16), 1, 2780) === 'OPRA:RUTW261116C2780.0', 'opra RUTW');
const po = E.parseOpra('OPRA:AAPL261118C357.5'); ok(po.root === 'AAPL' && po.cp === 1 && po.strike === 357.5 && po.dn === E.dnOf(2026, 11, 18), 'parseOpra');
const at = (y, m, d, h, mi) => E.etMs(y, m, d, h * 60 + mi);
ok(E.session('stock', at(2026, 11, 16, 8, 0)).state === 'gth', 'stock GTH 8:00');
ok(E.session('stock', at(2026, 11, 16, 7, 0)).state === 'closed', 'stock closed 7:00');
ok(E.session('stock', at(2026, 11, 16, 9, 27)).state === 'closed', 'gap 9:25-9:30');
ok(E.session('stock', at(2026, 11, 16, 16, 5)).state === 'curb', 'stock curb 16:05');
ok(E.session('etf', at(2026, 11, 16, 16, 5)).state === 'rth', 'ETF trades to 16:15');
ok(E.session('index', at(2026, 11, 15, 21, 0)).state === 'gth', 'index GTH Sunday 21:00');
ok(E.session('index', at(2026, 11, 14, 21, 0)).state === 'closed', 'index closed Saturday');
ok(E.session('index', at(2026, 11, 16, 3, 0)).state === 'gth', 'index GTH 3:00');
ok(E.session('index', at(2026, 11, 16, 16, 30)).state === 'curb', 'index curb');
ok(E.session('index', at(2026, 11, 13, 21, 0)).state === 'closed', 'index closed Friday night');
ok(E.session('index', at(2026, 11, 16, 21, 5)).endsMs === at(2026, 11, 17, 9, 25), 'overnight index session ends 9:25 next morning');
ok(E.exDates(E.isoDn('2026-11-19'), 91, E.dnOf(2026, 11, 16), E.dnOf(2026, 11, 20)).join() === String(E.dnOf(2026, 11, 19)), 'MSFT ex-date inside the window');
ok(E.exDates(E.isoDn('2026-09-18'), 91, E.dnOf(2026, 11, 16), E.dnOf(2026, 12, 18)).join() === String(E.dnOf(2026, 12, 18)), 'SPY December ex-date projected');
ok(E.exDates(E.isoDn('2026-11-12'), 91, E.dnOf(2026, 11, 16), E.dnOf(2026, 11, 20)).length === 0, 'no AAPL ex-date this week');
const cp_ = E.addProduct('coin', 'NASDAQ:COIN'); ok(cp_.key === 'COIN' && cp_.cls === 'rth' && E.opra(cp_, E.dnOf(2026, 11, 20), 1, 240) === 'OPRA:COIN261120C240.0', 'custom ticker');
ok(E.session('rth', at(2026, 11, 16, 8, 0)).state === 'closed' && E.session('rth', at(2026, 11, 16, 10, 0)).state === 'rth' && E.session('rth', at(2026, 11, 16, 16, 5)).state === 'closed', 'regular-hours-only session');
const nx = E.session('stock', at(2026, 11, 14, 12, 0)); ok(nx.nextState === 'gth' && nx.nextMs === at(2026, 11, 16, 7, 30), 'next stock session Monday 7:30');
const ls = E.lastSession(at(2026, 11, 16, 8, 13)); ok(ls.dn === E.dnOf(2026, 11, 13) && ls.closeMs === at(2026, 11, 13, 16, 0), 'last session is Friday');
ok(E.lastSession(at(2026, 11, 16, 20, 30)).dn === E.dnOf(2026, 11, 16), 'after the close, last session is today');

// 7. discovery helpers
const now = at(2026, 11, 16, 8, 13);
const ex = E.expiryCandidates(P.SPY, now).map(dn => { const p = E.ymd(dn); return `${p.m}/${p.d}`; });
console.log('SPY expiry candidates', ex.join(' '));
ok(ex[0] === '11/16' && ex.includes('11/20') && ex.includes('12/18') && !ex.includes('11/26'), 'expiry candidates sane');
const exv = E.expiryCandidates(P.VIX, now).map(dn => { const p = E.ymd(dn); return `${p.m}/${p.d}`; });
console.log('VIX expiry candidates', exv.join(' '));
ok(exv.includes('11/18') && exv.includes('12/16'), 'VIX monthlies present');
console.log('probe strikes', ['SPX:7516', 'XSP:751.6', 'RUT:2776', 'VIX:19.8', 'SPY:749.5', 'XLF:58.79', 'F:11.88', 'NOK:7.85', 'HOOD:73.1', 'NVDA:157.8', 'AAPL:357.7', 'MU:733', 'SNDK:828'].map(s => { const [k, v] = s.split(':'); return k + '=' + E.probeStrikes(P[k], +v).join('/'); }).join(' '));
const sc = E.strikeCandidates(P.AAPL, 357.7, 357.7, 46); ok(sc.includes(357.5) && sc.includes(360) && sc.length <= 46, 'AAPL strike candidates');
const sn = E.strikeCandidates(P.NVDA, 157.8, 157.8, 46); ok(sn.includes(157.5) && sn.includes(158) && sn.includes(160), 'NVDA strike candidates');
console.log('SPX candidates', E.strikeCandidates(P.SPX, 7516, 7516, 46).join(' '));

// 8. table axes
const ck0 = E.buildClock(now, at(2026, 11, 16, 16, 0), 'market');
const fmt = t => { const e = E.et(t); return `${['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'][e.dow]} ${Math.floor(e.min / 60)}:${String(e.min % 60).padStart(2, '0')}`; };
console.log('0DTE columns   ', E.timeColumns(now, ck0.t1, 7, ck0).map(fmt).join(' | '));
const e4 = at(2026, 11, 20, 16, 0), ck4 = E.buildClock(now, e4, 'market');
console.log('4DTE columns   ', E.timeColumns(now, e4, 7, ck4).map(fmt).join(' | '));
const e30 = at(2026, 12, 18, 16, 0), ck30 = E.buildClock(now, e30, 'market');
console.log('32DTE columns  ', E.timeColumns(now, e30, 7, ck30).map(t => { const e = E.et(t); return `${e.m}/${e.d} ${fmt(t)}`; }).join(' | '));
const sun = at(2026, 11, 15, 21, 0), ckS = E.buildClock(sun, at(2026, 11, 16, 16, 0), 'market');
console.log('Sun night 0DTE ', E.timeColumns(sun, ckS.t1, 7, ckS).map(fmt).join(' | '));
const cols = E.timeColumns(now, e4, 9, ck4); ok(cols[0] === now && cols[cols.length - 1] === e4 && cols.every((t, i) => i === 0 || t > cols[i - 1]), 'columns ordered');
const lad = E.ladder(749.56, 0.018, 15); console.log('ladder', lad.step, lad.rows.join(' '));
ok(lad.rows.length === 15 && lad.rows[0] > lad.rows[14], 'ladder shape');

console.log(fails ? `\n${fails} FAILED of ${checks}` : `\nall ${checks} checks passed`);
process.exit(fails ? 1 : 0);
