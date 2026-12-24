// Dump the page's own table for a few contracts so an independent script can recompute it.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const fs = require('fs'), path = require('path');
const E = require('../src/engine.js');
const NOW = E.etMs(2026, 11, 16, 8 * 60 + 23) + 40000;
const mock = fs.readFileSync(path.join(__dirname, 'mock.js'), 'utf8').replace('__NOW__', String(NOW)).replace('__OPTS__', '{}');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  const out = [];
  async function run(tk, expDn, cp, clock, extra) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }), page = await ctx.newPage();
    await page.addInitScript(mock); await page.goto('file://' + path.join(__dirname, '../dist/index.html'));
    const settle = () => page.waitForFunction(() => { const g = window.__gth; return g && !g.S.loading && !g.S.refreshing && g.model() && g.model().ok && !g.S.example; }, null, { timeout: 15000 }).then(() => page.waitForTimeout(500));
    await settle();
    if (tk !== 'SPY') { await page.selectOption('#tk', tk); await settle(); }
    if (expDn) { await page.selectOption('#exp', String(expDn)); await settle(); }
    if (cp < 0) { await page.click('#cp button[data-v="-1"]'); await page.waitForTimeout(500); }
    if (clock === 'calendar') { await page.click('#more summary'); await page.click('#clock button[data-v="calendar"]'); }
    if (extra) await extra(page);
    await page.waitForTimeout(300);
    out.push(await page.evaluate(() => {
      const g = window.__gth, M = g.model(), S = g.S;
      return { tk: S.tk, cp: S.cp, K: S.K, clock: S.clock, now: M.now, exp: M.exp, r: M.r, q: M.q, euro: M.p.euro, cls: M.p.cls, vix: M.p.key === 'VIX', iv: M.iv, entry: M.entry, qty: S.qty,
        S0: M.S0, F0: M.F0, theo: M.theo, delta: M.delta, vega: M.vega, half: M.half, exitBid: S.exitBid,
        divs: M.divs.map(d => ({ t: d.t, amt: d.amt })), cols: M.cols, rows: M.rows.map(r => ({ S: r.S, v: r.cells.map(c => c.v), pl: r.cells.map(c => c.pl) })),
        ref: M.ref ? { opt: M.ref.opt, und: M.ref.und, t: M.ref.t, ivClose: M.ref.ivClose, ivNow: M.ref.ivNow, px: M.ref.px } : null };
    }));
    await ctx.close();
  }
  await run('SPY', E.dnOf(2026, 11, 20), 1, 'market');
  await run('SPY', E.dnOf(2026, 11, 20), -1, 'calendar');
  await run('SPX', null, -1, 'market');
  await run('MSFT', E.dnOf(2026, 11, 20), 1, 'market');
  await run('MSFT', E.dnOf(2026, 12, 18), -1, 'market', async page => { await page.click('#more summary'); await page.check('#exitBid'); });
  await run('VIX', null, 1, 'market');
  await browser.close();
  fs.writeFileSync(path.join(__dirname, 'e2e.json'), JSON.stringify(out));
  console.log('dumped', out.length, 'tables:', out.map(o => `${o.tk} ${o.cp > 0 ? 'C' : 'P'}${o.K} ${o.clock} ${o.rows.length}x${o.cols.length}`).join(' | '));
})();
