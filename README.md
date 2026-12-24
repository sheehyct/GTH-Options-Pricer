# GTH Options Pricer

Fair value and value-over-time for single calls and puts, built for the extended-hours
(GTH) option sessions where bid-ask spreads are wide. One HTML file, no server.

## What it does

- **Fair value inside the spread.** Reads the call and put at the same strike together and
  leans on the tighter quote. Shows implied volatility at the bid, at fair value and at the ask.
- **Its own implied volatility.** Works IV out from the live bid, ask and underlying, because
  chain IV computed off the prior close is wrong before the open.
- **Close reference.** Takes the last trade near the previous close and carries that
  volatility forward to now, as an anchor when the live quote is too wide to trust.
- **Value-over-time table and chart.** Price rows against time columns, with an IV slider,
  optional target and stop levels, and an exit-at-the-bid switch.
- **Market-hours decay.** Time value is spread over the hours when prices move, not over the
  calendar. Weights come from ES futures 30-minute bars: overnight and weekends are about 40%
  of a week, and the first half hour after the open counts like three ordinary hours.
- **Any ticker.** The 33 tastytrade GTH names are built in (SPX, XSP, VIX, RUT, five ETFs,
  24 stocks). Any other US stock or ETF can be typed in and is treated as regular hours only.

## Data

The page has no data source of its own. Published as a Claude artifact it reads two
connectors: `Tradingview` for option quotes and `market-data` for stock and ETF prices and the VIX chain.
Opened anywhere else (`dist/index.html` in a browser) it works from typed inputs:
underlying price, bid and ask.

Hosting it standalone with live quotes needs a quote source and a small backend to hold
the credentials. That is not built.

## Model

Black-Scholes on the forward. The forward blends put-call parity with the price feed,
weighting each by how tightly it pins the price. Cash dividends come out on their ex-dates.
Stock and ETF options are floored at exercise value; index options are European. VIX options
are priced off the forward implied by their own calls and puts, not spot VIX. Volatility is flat across the table.

Model values are estimates, not quotes, and nothing here is trading advice.

## Build and test

```
npm install
npm run build        # writes dist/index.html
npm test             # engine against scipy, zoneinfo and pandas_market_calendars
npm run test:page    # drives the page in headless Chrome and recomputes its table in Python
```

`npm test` needs Python with `scipy` and `pandas_market_calendars`. `test:page` needs Playwright.

- `src/engine.js` pricing, US market calendar, decay clock, contract helpers
- `src/app.js` data, model and rendering
- `src/template.html` markup and styles
- `test/mock.js` stand-in for the connector bridge, shaped like real answers
