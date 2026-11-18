// Sanity check of the model against real quotes captured 16 Nov 2026 ~08:23:40 ET.
const E = require('../src/engine.js');
const at = (y, m, d, h, mi, s = 0) => E.etMs(y, m, d, h * 60 + mi) + s * 1000;
const now = at(2026, 11, 16, 8, 23, 40), r = 0.0424;
function run(name, prodKey, S_last, K, expDn, quotes, closeRef) {
  const p = E.PRODUCTS[prodKey], exp = E.expiryMs(p, expDn), T = (exp - now) / E.YEAR, DF = Math.exp(-r * T), b = r - p.q / 100;
  // parity forward from the tightest pair
  let best = null;
  for (const q of quotes) {
    const c = (q.cb + q.ca) / 2, pu = (q.pb + q.pa) / 2, F = q.K + (c - pu) / DF, u = ((q.ca - q.cb) + (q.pa - q.pb)) / 2 / DF;
    if (!best || u < best.u) best = { F, u, K: q.K };
  }
  const sp = Math.sqrt((best.u / 2) ** 2 + (p.euro ? 0 : (0.15 * r * K * T) ** 2)), sl = S_last * 0.0003;
  const Fl = S_last * Math.exp(b * T);
  const F0 = (best.F / sp ** 2 + Fl / sl ** 2) / (1 / sp ** 2 + 1 / sl ** 2), S0 = F0 * Math.exp(-b * T);
  console.log(`\n${name}: T=${(T * 365).toFixed(3)}d  parity F=${best.F.toFixed(3)} (±${best.u.toFixed(2)} at ${best.K})  last-implied F=${Fl.toFixed(3)}  blended F0=${F0.toFixed(3)} S0=${S0.toFixed(3)}`);
  const q = quotes.find(x => x.K === K);
  const iv = (cp, px) => E.impliedSd(cp, px, F0, K, DF) / Math.sqrt(T);
  const side = (cp, bid, ask) => ({ bid, ask, mid: (bid + ask) / 2, ivB: iv(cp, bid), ivA: iv(cp, ask), ivM: iv(cp, (bid + ask) / 2) });
  const c = side(1, q.cb, q.ca), pu = side(-1, q.pb, q.pa);
  const w = s => 1 / Math.max((s.ivA - (Number.isFinite(s.ivB) ? s.ivB : 0)) / 2, 0.002) ** 2;
  const fair = (c.ivM * w(c) + pu.ivM * w(pu)) / (w(c) + w(pu));
  const pct = x => (x * 100).toFixed(1) + '%';
  console.log(`  call ${q.cb} x ${q.ca}: IV ${pct(c.ivB)} / ${pct(c.ivM)} / ${pct(c.ivA)}   put ${q.pb} x ${q.pa}: IV ${pct(pu.ivB)} / ${pct(pu.ivM)} / ${pct(pu.ivA)}`);
  console.log(`  fair IV ${pct(fair)}  -> call fair ${E.price(1, F0, K, fair * fair * T, DF).toFixed(3)} (mid ${c.mid.toFixed(3)})   put fair ${E.price(-1, F0, K, fair * fair * T, DF).toFixed(3)} (mid ${pu.mid.toFixed(3)})`);
  if (closeRef) {
    const tc = closeRef.t, Tc = (exp - tc) / E.YEAR, DFc = Math.exp(-r * Tc), Fc = closeRef.und * Math.exp(b * Tc);
    const sdc = E.impliedSd(1, closeRef.opt, Fc, K, DFc), ivc = sdc / Math.sqrt(Tc);
    const ck = E.buildClock(tc, exp, 'market'), ratio = ck.rem(now) / ck.total, Vn = sdc * sdc * ratio;
    console.log(`  Friday 15:45-16:00: call traded ${closeRef.opt} with underlying ${closeRef.und} -> IV ${pct(ivc)} (calendar, ${(Tc * 365).toFixed(2)}d)`);
    console.log(`  clock left ${(ratio * 100).toFixed(1)}% of Friday's -> same vol today quotes as IV ${pct(Math.sqrt(Vn / T))} -> call ${E.price(1, F0, K, Vn, DF).toFixed(3)}; calendar-time carry would say ${E.price(1, F0, K, ivc * ivc * T, DF).toFixed(3)}`);
  }
  return { F0, S0, T, DF, fair };
}
const d20 = E.dnOf(2026, 11, 20);
run('SPY 750 Nov 20', 'SPY', 749.01, 750, d20, [
  { K: 749, cb: 7.25, ca: 7.45, pb: 6.25, pa: 6.51 }, { K: 750, cb: 6.64, ca: 6.87, pb: 6.85, pa: 7.10 }, { K: 751, cb: 6.09, ca: 6.32, pb: 7.17, pa: 7.48 }],
  { t: at(2026, 11, 13, 16, 0), opt: 9.45, und: 754.25 });
run('AAPL 357.5 Nov 20', 'AAPL', 357.68, 357.5, d20, [{ K: 357.5, cb: 3.85, ca: 4.85, pb: 3.65, pa: 4.35 }],
  { t: at(2026, 11, 13, 16, 0), opt: 3.72, und: 356.40 });
run('AAPL 350 Nov 20 (ITM call, OTM put)', 'AAPL', 357.68, 350, d20, [{ K: 350, cb: 8.75, ca: 11.15, pb: 1.50, pa: 1.65 }]);
run('MU 735 Nov 20', 'MU', 728.11, 735, d20, [{ K: 735, cb: 24.6, ca: 38.15, pb: 27.2, pa: 40.9 }],
  { t: at(2026, 11, 13, 16, 0), opt: 62.94, und: 778.40 });
// 0DTE SPX from the 08:13 capture
const now2 = at(2026, 11, 16, 8, 13, 20);
{
  const p = E.PRODUCTS.SPX, exp = E.expiryMs(p, E.dnOf(2026, 11, 16)), T = (exp - now2) / E.YEAR, DF = Math.exp(-r * T);
  const F = 7520 + (23.75 - 27.65) / DF, iv = E.impliedSd(1, 23.75, F, 7520, DF) / Math.sqrt(T), ivp = E.impliedSd(-1, 27.65, F, 7520, DF) / Math.sqrt(T);
  const ck = E.buildClock(now2, exp, 'market');
  console.log(`\nSPXW 7520 0DTE at 08:13: parity F=${F.toFixed(2)}; futures-implied 7516.4; IV call ${(iv * 100).toFixed(1)}% put ${(ivp * 100).toFixed(1)}% (calendar, ${(T * 8760).toFixed(2)}h left, ${ck.total.toFixed(2)} market-hours)`);
  const V0 = iv * iv * T;
  for (const [h, mi] of [[9, 30], [10, 0], [11, 0], [12, 0], [14, 30]]) {
    const t = at(2026, 11, 16, h, mi), cal = E.price(1, F, 7520, V0 * (exp - t) / (exp - now2), 1), mk = E.price(1, F, 7520, V0 * ck.rem(t) / ck.total, 1);
    console.log(`  unchanged index at ${h}:${String(mi).padStart(2, '0')}  call worth ${mk.toFixed(2)} on the market clock vs ${cal.toFixed(2)} on calendar time (now 23.75)`);
  }
}
