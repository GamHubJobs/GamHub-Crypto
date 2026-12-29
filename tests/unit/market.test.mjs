import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { scenario, SimMarket, EVENT_TYPES } from '../../src/core/market.js'; import * as I from '../../src/core/indicators.js'; import { backtest, PRESETS, evaluateStrategy, validateStrategy } from '../../src/core/backtest.js'; import { amm, lending, dca, riskOfRuin } from '../../src/core/finance.js'; import { evaluate, tpl, compile } from '../../src/core/expr.js';
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} !~ ${b}`);
const T0 = Date.UTC(2026, 11, 1) / 1000;
test('scenario: reproducible, seeded, OHLC valid, events move price and drain liquidity', () => {
  const def = { bars: 60, symbols: [{ sym: 'X', start: 100, vol: 0.005 }], events: [{ type: 'crash', at: 20, headline: 'h' }] }, a = scenario(def, 's1'); assert.deepEqual(a, scenario(def, 's1')); assert.notDeepEqual(a.series, scenario(def, 's2').series);
  for (const k of a.series.X) assert.ok(k.l <= Math.min(k.o, k.c) && k.h >= Math.max(k.o, k.c)); assert.ok(a.series.X[a.warm + 21].c / a.series.X[a.warm + 19].c < 0.9); assert.ok(a.env[a.warm + 20].X.depthUsd < a.env[0].X.depthUsd * 0.2); assert.equal(a.news[0].bar, a.warm + 20);
  for (const type of Object.keys(EVENT_TYPES)) scenario({ bars: 40, symbols: [{ sym: 'X', start: 5 }], events: [{ type, at: 5 }] }, 'e');
});
test('range scenarios respect their support and resistance', () => { const c = scenario({ bars: 60, symbols: [{ sym: 'X', start: 100, vol: 0.004, range: [90, 110] }] }, 'r').series.X; assert.ok(Math.min(...c.map(k => k.l)) >= 89.9 && Math.max(...c.map(k => k.h)) <= 110.1); assert.ok(Math.min(...c.map(k => k.l)) < 93 && Math.max(...c.map(k => k.h)) > 107); });
test('always-on market: consistent across instances and timeframes, never reveals the future', () => {
  const a = new SimMarket('k'), b = new SimMarket('k'); assert.equal(a.price('BTC', T0 + 1234), b.price('BTC', T0 + 1234)); assert.notEqual(a.price('BTC', T0), new SimMarket('other').price('BTC', T0));
  const h = a.candles('ETH', '1h', T0, T0 + 3599, T0 + 3600)[0], m = a.candles('ETH', '1m', T0, T0 + 3599, T0 + 3600); near(h.h, Math.max(...m.map(k => k.h)), 1e-9); near(h.l, Math.min(...m.map(k => k.l)), 1e-9); assert.equal(h.o, m[0].o); assert.equal(h.c, m.at(-1).c);
  const live = a.candles('BTC', '1h', T0, T0 + 9999, T0 + 1800); assert.equal(live.length, 1); assert.equal(live[0].c, a.price('BTC', T0 + 1800));
});
test('indicators match reference values', () => {
  assert.deepEqual(I.sma([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]); assert.deepEqual(I.ema([1, 2, 3, 4], 3), [null, null, 2, 3]);
  const px = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28]; near(I.rsi(px, 14)[14], 70.46, 0.1); // Wilder worked example
  near(I.maxDrawdown([100, 120, 60, 90]), 0.5); near(I.correlation([1, 2, 3], [2, 4, 6]), 1); assert.equal(I.highest([1, 5, 3, 9], 2)[3], 5, 'excludes the current bar');
});
test('backtester: next-open execution, costs, no look-ahead', () => {
  const c = [10, 10, 12, 12, 9, 9].map((p, i, a) => ({ t: i, o: i ? a[i - 1] : 10, h: Math.max(p, i ? a[i - 1] : 10), l: Math.min(p, i ? a[i - 1] : 10), c: p })), st = { entry: [['close', '>', 11]], exit: [['close', '<', 10]], fee: 0, slip: 0 };
  const r = backtest(st, c, { cash: 100 }); assert.equal(r.trades.length, 1); assert.equal(r.trades[0].entry, 12, 'signal at bar 2 close fills at bar 3 open'); assert.equal(r.trades[0].exit, 9); near(r.m.ret, -0.25); assert.ok(backtest({ ...st, fee: 100 }, c, { cash: 100 }).m.ret < r.m.ret);
  const data = JSON.parse(fs.readFileSync(new URL('../../data/historical/daily.json', import.meta.url))).series.BTC.map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }));
  for (const p of Object.values(PRESETS)) { const full = backtest(p, data), cut = backtest(p, data.slice(0, 1500)); assert.deepEqual(full.trades.filter(t => t.out < data[1490].t), cut.trades.filter(t => t.out < data[1490].t), 'future data must not change past trades'); }
  assert.ok(evaluateStrategy(PRESETS.smaCross, data).warnings.length); assert.ok(validateStrategy({ entry: [['evil', '>', 1]], exit: [] }).length >= 2);
});
test('DeFi maths', () => {
  near(amm.il(2), -0.0571909584); near(amm.il(4), -0.2); const w = amm.swap(1000, 1000, 100, 0); near(w.out, 90.9090909, 1e-6); near(w.x * w.y, 1e6, 1e-3); near(lending.health(10000, 5000, 0.8), 1.6); near(lending.liqPrice(2, 3000, 0.75), 2000);
  const l = lending.liquidate({ qty: 1, price: 1000, debt: 900, threshold: 0.8 }); assert.ok(l.liquidated); near(l.penalty, 22.5); near(amm.lp({ usd: 1000, ratio: 4 }).il, -0.2);
  const r = dca([100, 50, 25].map((c, t) => ({ t, c })), { amount: 100, every: 1, feeBps: 0 }); near(r.units, 7); near(r.avg, 300 / 7); near(r.value, 175); near(r.lump, 75); assert.ok(riskOfRuin({ win: 0.5, rr: 1, risk: 0.2 }) > riskOfRuin({ win: 0.5, rr: 1, risk: 0.01 }));
});
test('expressions are safe and templating formats values', () => {
  assert.equal(evaluate('1 + 2 * (3 - 1) >= 5 && !false', {}), true); assert.equal(evaluate("if(a.b > 1, 'x', 'y')", { a: { b: 2 } }), 'x'); assert.equal(evaluate('constructor', {}), 0); assert.equal(evaluate('a.constructor.constructor', { a: {} }), 0);
  assert.throws(() => compile('alert(1)')); assert.throws(() => compile('a = 1')); assert.throws(() => compile('1 +')); assert.equal(tpl('{{$p}} is {{%r}}', { p: 1234.5, r: 0.125 }), '$1,234.5 is 12.5%');
});
