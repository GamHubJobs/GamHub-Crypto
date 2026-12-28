import test from 'node:test'; import assert from 'node:assert/strict';
import { d, s, mul, div, bps, num } from '../../src/core/dec.js';
import { createAccount, execute, advance, view, rebuild, SimError } from '../../src/core/engine.js';
import * as F from '../../src/core/futures.js';
import { rng } from '../../src/core/rng.js';
const Q = (p, x = {}) => ({ BTC: { price: p, spreadBps: 0, depthUsd: 1e12, ...x } });
const bar = (time, o, h, l, c, v) => ({ time, candles: { BTC: { o, h, l, c, v } }, env: { BTC: { spreadBps: 0, stopSlipBps: 0, depthUsd: 1e12, fundingBps: 0 } } });
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) <= e, `${a} !~ ${b}`);
const code = (fn, c) => assert.throws(fn, e => e instanceof SimError && e.code === c);
const fresh = (cfg = {}) => createAccount({ id: 'a', cash: '10000', config: cfg }).state;

test('decimal: exact, canonical, rounded predictably', () => {
  assert.equal(s(d('0.1') + d('0.2')), '0.3'); assert.equal(s(d('-1.50')), '-1.5'); assert.equal(s(mul(d('0.00000001'), d('0.5'))), '0');
  assert.equal(s(mul(d('0.00000001'), d('0.5'), 'up')), '0.00000001'); assert.equal(s(div(d(1), d(3))), '0.33333333'); assert.equal(s(bps(d(100), 5.5)), '0.055');
  for (const x of ['1e5', 'abc', '', NaN, Infinity, '1.2.3']) assert.throws(() => d(x));
});
test('initial allocation is a balanced ledger entry', () => {
  const r = createAccount({ id: 'a', cash: '10000' }); assert.equal(r.entries[0].type, 'initial_allocation'); assert.equal(r.state.b['wallet:USD'], '10000'); assert.deepEqual(rebuild(r.entries), r.state.b);
});
test('spot round trip: hand-checked fees, cost basis and P&L', () => {
  let r = execute(fresh(), { type: 'market', side: 'buy', sym: 'BTC', qty: '0.1' }, { time: 1, quotes: Q(50000) }); // cost 5000, fee 5
  assert.equal(r.state.b['wallet:USD'], '4995'); assert.equal(r.state.cost.BTC, '5005');
  near(view(r.state, Q(55000)).unrealized, 495); near(view(r.state, Q(55000)).equity, 10495);
  r = execute(r.state, { type: 'market', side: 'sell', sym: 'BTC', qty: '0.1' }, { time: 2, quotes: Q(55000) }); // 5500 - 5.5 - 5005
  assert.equal(r.fills[0].pnl, '489.5'); assert.equal(r.state.b['wallet:USD'], '10489.5'); assert.equal(r.state.realized, '489.5'); assert.equal(r.state.b['wallet:BTC'], undefined);
});
test('spread and slippage come from the visible book; oversize orders fill partially', () => {
  const r = execute(fresh(), { type: 'market', side: 'buy', sym: 'BTC', usd: '1000' }, { time: 1, quotes: Q(50000, { spreadBps: 10 }) }); assert.equal(r.fills[0].price, '50025');
  const big = execute(fresh(), { type: 'market', side: 'buy', sym: 'BTC', usd: '9000' }, { time: 1, quotes: Q(50000, { spreadBps: 10, depthUsd: 3000 }) });
  assert.equal(big.result.status, 'partial'); near(num(d(big.fills[0].qty)) * Number(big.fills[0].price), 3000, 2); assert.ok(big.result.slippageBps > 40);
});
test('order validation', () => {
  const x = (c, q = Q(50000)) => () => execute(fresh(), { sym: 'BTC', ...c }, { time: 1, quotes: q });
  code(x({ type: 'market', side: 'buy', qty: '1' }), 'INSUFFICIENT'); code(x({ type: 'market', side: 'sell', qty: '1' }), 'INSUFFICIENT'); code(x({ type: 'market', side: 'buy', usd: '1' }), 'MIN_ORDER');
  code(x({ type: 'market', side: 'buy', usd: '-5' }), 'BAD_ORDER'); code(x({ type: 'market', side: 'buy', usd: '100' }, {}), 'NO_PRICE'); code(x({ type: 'market', side: 'buy', usd: '100', sl: '60000' }), 'BAD_STOP');
  assert.throws(x({ type: 'market', side: 'buy', usd: '1e9999' }));
});
test('limit order reserves cash, fills as maker, partial by volume, cancel releases', () => {
  let r = execute(fresh(), { type: 'limit', side: 'buy', sym: 'BTC', qty: '0.1', price: '49000' }, { time: 1, quotes: Q(50000) });
  assert.equal(r.state.b['hold:USD'], '4904.9'); const id = r.result.id;
  const part = advance(r.state, [bar(60, 50000, 50100, 48900, 49500, 0.5)]); // 10% of 0.5 BTC * 49500 / 49000
  near(Number(part.state.orders[0].filled), 0.0505102, 1e-6);
  const c = execute(part.state, { type: 'cancel', id }, { time: 61, quotes: Q(49500) }); assert.equal(c.state.b['hold:USD'], undefined); assert.equal(c.closed[0].status, 'cancelled');
  const full = advance(r.state, [bar(60, 50000, 50100, 48900, 49500)]); assert.equal(full.fills[0].liquidity, 'maker'); near(Number(full.state.b['wallet:USD']), 10000 - 4900 - 3.92); assert.equal(full.state.b['hold:USD'], undefined);
});
test('protective stop: executes at stop, and at the open when price gaps', () => {
  const r = execute(fresh(), { type: 'market', side: 'buy', sym: 'BTC', qty: '0.1', sl: '48000', tp: '56000' }, { time: 1, quotes: Q(50000) }); assert.equal(r.state.orders[0].type, 'bracket');
  assert.equal(advance(r.state, [bar(60, 50000, 50000, 47000, 47500)]).fills[0].price, '48000'); assert.equal(advance(r.state, [bar(60, 45000, 45500, 44000, 45000)]).fills[0].price, '45000');
  assert.equal(advance(r.state, [bar(60, 50000, 57000, 49000, 56500)]).fills[0].price, '56000'); assert.equal(advance(r.state, [bar(60, 50000, 57000, 47000, 56500)]).fills[0].price, '48000', 'ambiguous bar assumes the stop hit first');
});
test('futures formulas match hand calculations', () => {
  // 1 BTC long at 50,000, 10x isolated: margin 5,000; mmr 0.5% => liq = (50000-5000)/(1-0.005) = 45226.13
  near(num(F.liquidationPrice('long', d(1), d(50000), d(5000))), 45226.13065327); near(num(F.liquidationPrice('short', d(1), d(50000), d(5000))), 54726.36815920);
  assert.equal(num(F.initialMargin(d(1), d(50000), 10)), 5000); assert.equal(num(F.upnl('short', d(2), d(100), d(90))), 20);
  assert.equal(num(F.positionSize(d(10000), 100, d(50000), d(49000))), 0.1); assert.equal(num(F.fundingPayment(d(1), d(50000), 1)), 5); assert.equal(F.mmrBps(d(100000)), 100);
});
test('futures: open, profit, close', () => {
  let r = execute(fresh(), { type: 'futures', orderType: 'market', side: 'short', sym: 'BTC', qty: '0.1', leverage: 5 }, { time: 1, quotes: Q(50000) });
  assert.equal(r.state.b['margin:USD'], '1000'); near(Number(r.state.b['wallet:USD']), 9000 - 2.75); near(view(r.state, Q(48000)).positions[0].upnl, 200);
  r = execute(r.state, { type: 'close', sym: 'BTC' }, { time: 2, quotes: Q(48000) }); near(Number(r.state.b['wallet:USD']), 10000 + 200 - 2.75 - 2.64); assert.deepEqual(r.state.positions, {});
});
test('isolated liquidation loses exactly the margin; gaps liquidate before stops', () => {
  const o = execute(fresh(), { type: 'futures', orderType: 'market', side: 'long', sym: 'BTC', qty: '0.4', leverage: 20 }, { time: 1, quotes: Q(50000) }).state;
  const r = advance(o, [bar(60, 50000, 50000, 47000, 49900)]); assert.equal(r.fills[0].type, 'liquidation'); assert.equal(r.fills[0].pnl, '-1000'); assert.equal(r.state.stats.liquidations, 1); near(Number(r.state.b['wallet:USD']), 9000 - 11);
  const sl = execute(fresh(), { type: 'futures', orderType: 'market', side: 'long', sym: 'BTC', qty: '0.4', leverage: 20, sl: '49000' }, { time: 1, quotes: Q(50000) }).state;
  assert.equal(advance(sl, [bar(60, 50000, 50000, 47000, 49900)]).fills[0].type, 'stop_loss'); assert.equal(advance(sl, [bar(60, 46000, 46100, 45000, 46000)]).fills[0].type, 'liquidation');
});
test('cross margin uses the whole wallet and survives where isolated is liquidated', () => {
  const o = execute(fresh(), { type: 'futures', orderType: 'market', side: 'long', sym: 'BTC', qty: '0.4', leverage: 20, mode: 'cross' }, { time: 1, quotes: Q(50000) }).state;
  assert.equal(advance(o, [bar(60, 50000, 50000, 47000, 49900)]).fills.length, 0);
  const r = advance(o, [bar(60, 50000, 50000, 20000, 21000)]); assert.equal(r.fills[0].type, 'liquidation'); assert.ok(Number(r.state.b['wallet:USD'] || 0) >= 0 && view(r.state, Q(21000)).equity < 200);
});
test('funding: longs pay a positive rate every 8 hours', () => {
  const o = execute(fresh(), { type: 'futures', orderType: 'market', side: 'long', sym: 'BTC', qty: '0.1', leverage: 2 }, { time: 1, quotes: Q(50000) }).state; const b = bar(28800 * 2, 50000, 50000, 50000, 50000); b.env.BTC.fundingBps = 1;
  assert.equal(advance(o, [b]).state.funding, '-1');
});
test('futures guards: leverage cap, tier cap, one position per asset', () => {
  const x = (c, st = fresh()) => () => execute(st, { type: 'futures', orderType: 'market', side: 'long', sym: 'BTC', qty: '0.1', leverage: 5, ...c }, { time: 1, quotes: Q(50000) });
  code(x({ leverage: 50 }), 'LEVERAGE'); code(x({ leverage: 2.5 }), 'LEVERAGE'); code(x({ qty: '30' }), 'INSUFFICIENT'); code(x({ sl: '51000' }), 'BAD_STOP'); code(x({}, x({})().state), 'POSITION_EXISTS');
});
test('transfers confirm over time and staking respects lock-ups', () => {
  let r = createAccount({ id: 'a', cash: '1000', holdings: { ETH: '2' }, prices: { ETH: '3000' } }); const q = { ETH: { price: 3000 } };
  r = execute(r.state, { type: 'transfer', asset: 'ETH', qty: '1', speed: 'normal' }, { time: 10, quotes: q }); assert.equal(r.state.b['transit:ETH'], '1'); assert.equal(r.state.b['wallet:ETH'], '0.9994');
  r = advance(r.state, [{ time: 200, candles: {} }]); assert.equal(r.state.b['vault:ETH'], '1');
  r = execute(r.state, { type: 'stake', asset: 'ETH', qty: '0.5', plan: '30' }, { time: 300, quotes: q }); const id = r.result.id; code(() => execute(r.state, { type: 'unstake', id }, { time: 86400, quotes: q }), 'LOCKED');
  r = advance(r.state, [{ time: 86400 * 31, candles: {} }]); assert.ok(Number(r.state.stakes[0].rewards) > 0); r = execute(r.state, { type: 'unstake', id }, { time: 86400 * 31, quotes: q }); assert.ok(r.state.b['staked:ETH']); r = advance(r.state, [{ time: 86400 * 34, candles: {} }]); assert.equal(r.state.b['staked:ETH'], undefined);
});
test('property: 300 random sessions keep the ledger, P&L identity and solvency intact', () => {
  for (let k = 0; k < 300; k++) {
    const r = rng('fuzz' + k); let a = createAccount({ id: 'f', cash: '10000' }), st = a.state, all = [...a.entries], p = 50000, t = 1; const env = { spreadBps: 5, depthUsd: r.range(5e3, 5e6), fundingBps: r.range(-5, 5) };
    for (let i = 0; i < 40; i++) {
      const c = r.pick([() => ({ type: 'market', side: 'buy', usd: r.range(5, 6000).toFixed(2), sl: r.next() < .5 ? (p * .97).toFixed(2) : null }), () => ({ type: 'market', side: 'sell', qty: r.range(0, .1).toFixed(6) }), () => ({ type: 'limit', side: r.pick(['buy', 'sell']), qty: r.range(0, .1).toFixed(8), price: (p * r.range(.95, 1.05)).toFixed(2) }), () => ({ type: 'futures', orderType: r.pick(['market', 'limit']), price: (p * r.range(.97, 1.03)).toFixed(2), side: r.pick(['long', 'short']), qty: r.range(0, .5).toFixed(5), leverage: r.int(1, 20), mode: r.pick(['cross', 'isolated']) }), () => ({ type: 'close', fraction: r.pick([25, 50, 100]) }), () => ({ type: 'stop', side: 'buy', usd: '300', stop: (p * 1.01).toFixed(2) }), () => ({ type: 'cancel', id: st.orders[0]?.id }), () => ({ type: 'transfer', asset: 'BTC', qty: '0.001', speed: 'fast', from: r.pick(['vault', 'wallet']) })])();
      try { const x = execute(st, { sym: 'BTC', ...c }, { time: t, quotes: { BTC: { price: p, ...env } } }); st = x.state; all.push(...x.entries); } catch (e) { if (!(e instanceof SimError)) throw e; }
      const o = p; p = +(p * Math.exp(r.normal() * .02)).toFixed(2); t += 3600; const x = advance(st, [{ time: t, candles: { BTC: { o, h: Math.max(o, p) * 1.01, l: Math.min(o, p) * .99, c: p, v: r.range(.1, 100) } }, env: { BTC: env } }]); st = x.state; all.push(...x.entries);
      assert.deepEqual(rebuild(all), st.b); const v = view(st, { BTC: { price: p } }); near(v.realized + v.unrealized, v.pnl, 0.01); for (const q of Object.values(st.b)) assert.ok(d(q) > 0n);
    }
  }
});
