// Drive the built page in headless Chrome with the mock bridge; print model numbers and save screenshots.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const fs = require('fs'), path = require('path');
const E = require('../src/engine.js');
const NOW = E.etMs(2026, 11, 16, 8 * 60 + 23) + 40000;
const file = 'file://' + path.join(__dirname, '../dist/index.html');
const mock = fs.readFileSync(path.join(__dirname, 'mock.js'), 'utf8');
async function open(browser, opts, vp, scheme, nowAt) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, colorScheme: scheme || 'light', hasTouch: vp.width < 600 });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push('pageerror: ' + e.message)); page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.addInitScript(mock.replace('__NOW__', String(nowAt || NOW)).replace('__OPTS__', JSON.stringify(opts || {})));
  await page.goto(file);
  return { page, errs, ctx };
}
const settle = page => page.waitForFunction(() => { const g = window.__gth; return g && !g.S.loading && !g.S.refreshing && g.model(); }, null, { timeout: 15000 }).then(() => page.waitForTimeout(350));
const info = page => page.evaluate(() => {
  const g = window.__gth, M = g.model(), S = g.S, r = x => x == null || !isFinite(x) ? null : +x.toFixed(4);
  if (!M.ok) return { ok: false, msg: M.msg, tk: S.tk, exps: S.exps.length };
  return { tk: S.tk, cp: S.cp, K: S.K, exps: S.exps.length, strikes: S.strikes.length, strip: S.strip.join(','), S0: r(M.S0), F0: r(M.F0), parS: r(M.parS), parW: r(M.parW), spot: M.spot && r(M.spot.S), src: M.spot && M.spot.src,
    bid: M.sel.bid, ask: M.sel.ask, fairIV: r(M.fairIV), fairPx: r(M.fairPx), iv: r(M.iv), entry: r(M.entry), ref: M.ref && { px: r(M.ref.px), ivClose: r(M.ref.ivClose), ivNow: r(M.ref.ivNow) }, refNone: M.refNone,
    cols: M.cols.length, rows: M.rows.length, example: S.example, err: S.live.err, calls: window.__calls.length };
});
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
  const phone = { width: 390, height: 844 }, out = f => path.join(__dirname, 'shots', f);
  const which = process.argv[2] || 'all';
  let all = [];
  async function scenario(name, opts, vp, scheme, steps, shot, nowAt) {
    if (which !== 'all' && which !== name) return;
    const { page, errs, ctx } = await open(browser, opts, vp, scheme, nowAt);
    try { await settle(page); if (steps) await steps(page); console.log('\n[' + name + ']', JSON.stringify(await info(page))); } catch (e) { console.log('[' + name + '] ERROR', e.message); }
    if (shot !== false) await page.screenshot({ path: out(name + '.png'), fullPage: true });
    if (errs.length) console.log('  page errors:', errs.join(' | '));
    all = all.concat(errs.map(e => name + ': ' + e));
    await ctx.close();
  }
  const pick = (page, tk) => page.selectOption('#tk', tk).then(() => settle(page));
  await scenario('spy-phone', {}, phone, 'light', async page => { await page.selectOption('#exp', String(E.dnOf(2026, 11, 20))); await settle(page); await page.waitForTimeout(400); });
  await scenario('spy-phone-dark', {}, phone, 'dark', async page => { await page.selectOption('#exp', String(E.dnOf(2026, 11, 20))); await settle(page); await page.waitForTimeout(400); });
  await scenario('spy-0dte', {}, phone, 'light', null, false);
  await scenario('mu-phone', {}, phone, 'dark', async page => { await pick(page, 'MU'); await page.waitForTimeout(500); });
  await scenario('spx-desktop', {}, { width: 1280, height: 900 }, 'light', async page => { await pick(page, 'SPX'); await page.click('#cp button[data-v="-1"]'); await page.waitForTimeout(500); await page.click('#more summary'); await page.fill('#tgt', '7480'); await page.press('#tgt', 'Enter'); await page.fill('#stp', '7535'); await page.press('#stp', 'Enter'); await page.waitForTimeout(300); });
  await scenario('vix', {}, phone, 'light', async page => { await pick(page, 'VIX'); await page.waitForTimeout(400); }, false);
  await scenario('vix-tv-down', { failTV: true }, phone, 'light', async page => { await pick(page, 'VIX'); await page.selectOption('#exp', String(E.dnOf(2026, 11, 25))); await settle(page); await page.waitForTimeout(400); });
  await scenario('md-tv-down', { failTV: true, failMD: true }, phone, 'light', async page => { await pick(page, 'VIX'); await page.waitForTimeout(400); });
  await scenario('rut-xsp', {}, phone, 'light', async page => { await pick(page, 'RUT'); console.log('  RUT', JSON.stringify(await info(page))); await pick(page, 'XSP'); }, false);
  await scenario('aapl-itm', { oneSided: true }, phone, 'light', async page => { await pick(page, 'AAPL'); await page.fill('#k', '350'); await page.press('#k', 'Enter'); await settle(page); await page.waitForTimeout(400); }, false);
  await scenario('md-down', { failMD: true }, phone, 'light', null, false);
  await scenario('tv-down', { failTV: true }, phone, 'light', null);
  await scenario('offline', { noClaude: true }, phone, 'light', null);
  await scenario('text-payload', { asText: true }, phone, 'light', null, false);
  const txt = (page, id) => page.evaluate(i => document.getElementById(i).innerText.replace(/\s+/g, ' '), id);
  await scenario('msft-div', {}, phone, 'light', async page => { await pick(page, 'MSFT'); await page.selectOption('#exp', String(E.dnOf(2026, 11, 20))); await settle(page); await page.waitForTimeout(500); await page.click('#more summary'); console.log('  div note:', await txt(page, 'divNote')); console.log('  quote:', await txt(page, 'undNote'), '|', await txt(page, 'fairCap')); }, false);
  await scenario('closed-early', {}, phone, 'light', async page => { await page.waitForTimeout(500); console.log('  note:', await txt(page, 'undNote')); console.log('  fair:', await txt(page, 'fairBig'), await txt(page, 'fairCap')); console.log('  chain:', await txt(page, 'chainNote'), '| pill:', await txt(page, 'sess')); }, true, E.etMs(2026, 11, 16, 6 * 60 + 45));
  await scenario('weekend', {}, phone, 'light', async page => { await page.waitForTimeout(500); console.log('  note:', await txt(page, 'undNote')); console.log('  fair:', await txt(page, 'fairBig'), await txt(page, 'fairCap'), '| pill:', await txt(page, 'sess')); }, false, E.etMs(2026, 11, 14, 11 * 60));
  await scenario('stale-quotes', { staleBy: 0.007 }, phone, 'light', async page => { await page.waitForTimeout(500); console.log('  note:', await txt(page, 'undNote')); console.log('  fair:', await txt(page, 'fairBig'), await txt(page, 'fairCap')); }, false);
  await scenario('xsp-small', {}, { width: 360, height: 740 }, 'dark', async page => { await pick(page, 'XSP'); await page.click('#cp button[data-v="-1"]'); await page.waitForTimeout(500); await page.click('#more summary'); await page.click('#axis button[data-v="fut"]'); await page.fill('#tgt', '7480'); await page.press('#tgt', 'Enter'); await page.fill('#stp', '7540'); await page.press('#stp', 'Enter'); await page.check('#exitBid'); await page.click('#units button[data-v="pct"]'); await page.waitForTimeout(300);
    const ov = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth, grid: document.getElementById('gridwrap').scrollWidth - document.getElementById('gridwrap').clientWidth })); console.log('  overflow check', JSON.stringify(ov)); });
  await scenario('any-ticker', {}, phone, 'light', async page => { await page.selectOption('#tk', '+'); await page.fill('#tkNew', 'coin'); await page.press('#tkNew', 'Enter'); await settle(page); await page.waitForTimeout(600); console.log('  pill:', await txt(page, 'sess'), '| note:', await txt(page, 'undNote')); console.log('  fair:', await txt(page, 'fairBig'), await txt(page, 'fairCap'), '| options:', await page.evaluate(() => document.getElementById('tk').innerText.replace(/\s+/g, ' ').slice(-40))); }, true, E.etMs(2026, 11, 16, 10 * 60 + 15));
  await scenario('any-ticker-premarket', {}, phone, 'light', async page => { await page.selectOption('#tk', '+'); await page.fill('#tkNew', 'COIN'); await page.press('#tkNew', 'Enter'); await settle(page); await page.waitForTimeout(600); console.log('  pill:', await txt(page, 'sess'), '| fair:', await txt(page, 'fairBig'), await txt(page, 'fairCap')); }, false);
  await scenario('index-evening', {}, phone, 'light', async page => { await pick(page, 'SPX'); await page.waitForTimeout(500); console.log('  note:', await txt(page, 'undNote')); console.log('  fair:', await txt(page, 'fairBig'), await txt(page, 'fairCap'), '| pill:', await txt(page, 'sess')); }, false, E.etMs(2026, 11, 16, 21 * 60 + 5));
  await browser.close();
  console.log(all.length ? '\nPAGE ERRORS: ' + all.length : '\nno page errors');
})();
