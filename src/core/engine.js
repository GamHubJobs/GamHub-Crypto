// GamHub Crypto Sim account engine. Deterministic, UI-free, no I/O.
// State is plain JSON (amounts are decimal strings). Every balance change goes through post(), which writes a
// balanced double-entry ledger record, so balances can always be rebuilt from the ledger.
import { d, s, mul, div, bps, min, max, abs, num } from './dec.js';
import { buildBook, walk } from './book.js';
import * as F from './futures.js';
import { rng } from './rng.js';

/** Prices in event text: enough digits for the size of the price, no more. */
const say = px => { const n = num(px); return n.toLocaleString('en-US', n >= 10 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : { maximumSignificantDigits: 5 }); };
export const DEFAULTS = { spotTaker: 10, spotMaker: 8, futTaker: 5.5, futMaker: 2, maxLeverage: 20, fundingBps: 1, minOrderUsd: 5 };
export const FUNDING_SECS = 28800, DAY = 86400;
export const NETWORK_FEES = { // simulated fee in the asset itself and confirmation time in seconds
  BTC: { slow: ['0.00001', 3600], normal: ['0.00004', 1200], fast: ['0.0001', 600] },
  ETH: { slow: ['0.0002', 900], normal: ['0.0006', 180], fast: ['0.0015', 30] },
  DEFAULT: { slow: ['0.001', 120], normal: ['0.002', 45], fast: ['0.005', 15] },
};
export const STAKE_PLANS = { flexible: { lockDays: 0, apr: 0.025 }, 30: { lockDays: 30, apr: 0.032 }, 90: { lockDays: 90, apr: 0.041 } };
export const STAKEABLE = ['ETH', 'SOL'];
export const UNBOND_DAYS = 2;

export class SimError extends Error { constructor(code, message) { super(message); this.code = code; } }
const fail = (c, m) => { throw new SimError(c, m); };

export function createAccount({ id, cash = '10000', time = 0, config = {}, holdings = {}, prices = {} }) {
  const state = {
    v: 1, id, time, seq: 0, config: { ...DEFAULTS, ...config }, b: {}, cost: {}, orders: [], positions: {}, transfers: [], stakes: [],
    realized: '0', fees: '0', funding: '0', start: '0', peak: 0, maxDD: 0,
    stats: { trades: 0, wins: 0, losses: 0, grossWin: 0, grossLoss: 0, liquidations: 0, maxLev: 0, maxRisk: 0, bars: 0, exposed: 0, protected: 0, maxConc: 0, stops: 0, limits: 0, cancels: 0, minCash: 1 },
  };
  const e = open(state, { time, quotes: {} });
  e.post('initial_allocation', [['wallet:USD', cash], ['ext:grant', '-' + s(d(cash))]], { note: 'Virtual starting capital. Not real money.' });
  let total = d(cash);
  for (const [a, q] of Object.entries(holdings)) {
    const v = mul(d(q), d(prices[a]));
    e.post('initial_allocation', [['wallet:' + a, s(d(q))], ['ext:grant', '-' + s(d(q)), a]], { note: 'Scenario starting holdings' });
    e.s.cost[a] = s(v); total += v;
  }
  e.s.start = s(total); e.s.peak = num(total);
  return e.done();
}

/** Open a working copy. ctx.quotes: { SYM: { price, spreadBps, depthUsd, fundingBps } } */
export function open(state, ctx) {
  const st = structuredClone(state), entries = [], fills = [], closed = [], events = [];
  if (ctx.time > st.time) st.time = ctx.time;
  const cfg = st.config;
  const bal = k => d(st.b[k] || '0');
  const quote = sym => ctx.quotes[sym] || fail('NO_PRICE', `No usable price for ${sym} right now.`);
  const id = p => p + (++st.seq);
  const event = (type, text, extra = {}) => events.push({ type, text, time: st.time, ...extra });

  function post(type, legs, meta = {}) {
    const sums = {}, out = [];
    for (const [acct, amount, assetOverride] of legs) {
      const n = d(amount); if (n === 0n) continue;
      const asset = assetOverride || (acct.startsWith('ext:') ? 'USD' : acct.split(':')[1]);
      sums[asset] = (sums[asset] || 0n) + n;
      if (!acct.startsWith('ext:')) {
        const nb = bal(acct) + n;
        if (nb < 0n) fail('INSUFFICIENT', `Not enough ${asset} available.`);
        if (nb === 0n) delete st.b[acct]; else st.b[acct] = s(nb);
      }
      out.push([acct, asset, s(n)]);
    }
    for (const a in sums) if (sums[a] !== 0n) throw new Error(`Unbalanced ledger entry ${type}: ${a} ${s(sums[a])}`);
    if (out.length) entries.push({ id: id('L'), time: st.time, type, legs: out, meta });
  }
  const units = a => ['wallet', 'hold', 'vault', 'transit', 'staked'].reduce((t, k) => t + bal(k + ':' + a), 0n);
  const priceOf = a => (a === 'USD' ? d(1) : ctx.quotes[a] ? d(ctx.quotes[a].price) : d(st.lastPx?.[a] || '0'));
  function equity() {
    let e = 0n;
    for (const k in st.b) { const a = k.split(':')[1]; e += a === 'USD' ? bal(k) : mul(bal(k), priceOf(a)); }
    for (const p of Object.values(st.positions)) e += F.upnl(p.side, d(p.qty), d(p.entry), priceOf(p.sym));
    return e;
  }
  const addNum = (k, n) => { st[k] = s(d(st[k]) + n); };
  function recordClose(pnl) {
    st.stats.trades++; const x = num(pnl);
    if (x > 0) { st.stats.wins++; st.stats.grossWin += x; } else { st.stats.losses++; st.stats.grossLoss -= x; }
    addNum('realized', pnl);
  }
  const risk = usd => { const e = num(equity()); if (e > 0) st.stats.maxRisk = Math.max(st.stats.maxRisk, num(usd) / e); };

  // ---- Spot -------------------------------------------------------------------------------------------------
  function settleSpot(o, side, qty, cost, maker, from) {
    const fee = bps(cost, maker ? cfg.spotMaker : cfg.spotTaker, 'up'), a = o.sym, px = div(cost, qty);
    let pnl = null;
    if (side === 'buy') {
      post('asset_purchase', [[from + ':USD', s(-cost)], ['ext:market', s(cost)], ['wallet:' + a, s(qty)], ['ext:market', s(-qty), a]], { sym: a, price: s(px), order: o.id });
      post('trading_fee', [[from + ':USD', s(-fee)], ['ext:fees', s(fee)]], { sym: a, order: o.id });
      st.cost[a] = s(d(st.cost[a] || '0') + cost + fee);
    } else {
      const had = units(a), basis = d(st.cost[a] || '0'), part = had > 0n ? min(basis, basis * qty / had) : 0n;
      post('asset_sale', [[from + ':' + a, s(-qty)], ['ext:market', s(qty), a], ['wallet:USD', s(cost)], ['ext:market', s(-cost)]], { sym: a, price: s(px), order: o.id });
      post('trading_fee', [['wallet:USD', s(-fee)], ['ext:fees', s(fee)]], { sym: a, order: o.id });
      if (basis - part > 0n && units(a) > 0n) st.cost[a] = s(basis - part); else delete st.cost[a];
      pnl = cost - fee - part; recordClose(pnl);
    }
    addNum('fees', fee);
    fills.push({ id: id('T'), time: st.time, market: 'spot', sym: a, side, qty: s(qty), price: s(px), fee: s(fee), pnl: pnl === null ? null : s(pnl), order: o.id, type: o.type, liquidity: maker ? 'maker' : 'taker' });
    return { qty, cost, px, pnl };
  }
  const feeUp = c => bps(c, cfg.spotTaker, 'up');

  function placeSpot(c) {
    const sym = c.sym, q = quote(sym), mid = d(q.price), side = c.side;
    if (!['buy', 'sell'].includes(side)) fail('BAD_ORDER', 'Choose buy or sell.');
    const qty = c.qty != null && c.qty !== '' ? d(c.qty) : null, usd = qty === null && c.usd != null ? d(c.usd) : null;
    if ((qty ?? usd ?? 0n) <= 0n) fail('BAD_ORDER', 'Enter an amount greater than zero.');
    const o = { id: id('O'), market: 'spot', sym, side, type: c.type, created: st.time, status: 'open' };
    const refUsd = usd ?? mul(qty, mid);
    if (refUsd < d(cfg.minOrderUsd)) fail('MIN_ORDER', `Minimum order value is $${cfg.minOrderUsd}.`);
    const sl = c.sl ? d(c.sl) : null, tp = c.tp ? d(c.tp) : null;

    if (c.type === 'market') {
      const book = buildBook(mid, q); let r;
      if (side === 'buy') {
        if (sl !== null && sl >= mid) fail('BAD_STOP', 'A protective stop on a buy must be below the current price.');
        if (tp !== null && tp <= mid) fail('BAD_TARGET', 'A take-profit on a buy must be above the current price.');
        const budget = usd !== null ? div(usd * 10000n, d(10000 + cfg.spotTaker), 'down') : null; // fee included in USD budget
        r = usd !== null ? walk(book, 'buy', { usd: budget }) : walk(book, 'buy', { qty });
        if (r.qty === 0n) fail('NO_LIQUIDITY', 'There is no liquidity to fill this order.');
        if (r.cost + feeUp(r.cost) > bal('wallet:USD')) fail('INSUFFICIENT', `This order needs $${(num(r.cost + feeUp(r.cost))).toFixed(2)} including fees, but only $${num(bal('wallet:USD')).toFixed(2)} is available.`);
      } else {
        const want = qty ?? div(usd, book.bids[0].price, 'down');
        if (want > bal('wallet:' + sym)) fail('INSUFFICIENT', `You only have ${s(bal('wallet:' + sym))} ${sym} available to sell.`);
        r = walk(book, 'sell', { qty: want });
        if (r.qty === 0n) fail('NO_LIQUIDITY', 'There is no liquidity to fill this order.');
      }
      const f = settleSpot(o, side, r.qty, r.cost, false, 'wallet');
      o.qty = s(qty ?? r.qty); o.filled = s(r.qty); o.avg = s(f.px); o.status = r.complete ? 'filled' : 'partial'; o.closedAt = st.time;
      o.slippageBps = +(Math.abs(num(f.px) / num(mid) - 1) * 1e4).toFixed(2); closed.push(o);
      if (!r.complete) event('partial', `Only ${s(r.qty)} ${sym} filled: the visible order book ran out of liquidity and the rest was cancelled.`);
      if (side === 'buy') {
        risk(sl !== null ? mul(r.qty, f.px - sl) : r.cost);
        if (sl !== null || tp !== null) protect(sym, r.qty, sl, tp);
      }
      return o;
    }
    const cap = side === 'sell' ? 'wallet:' + sym : 'wallet:USD';
    if (c.type === 'limit') {
      const price = d(c.price || 0); if (price <= 0n) fail('BAD_ORDER', 'Enter a limit price.');
      if (price > mid * 10n || price * 10n < mid) fail('BAD_ORDER', 'That limit price is too far from the market. Check for a typing mistake.');
      let q2 = qty ?? div(div(usd * 10000n, d(10000 + cfg.spotTaker), 'down'), price, 'down'), done = 0n;
      const need = side === 'buy' ? mul(q2, price, 'up') + feeUp(mul(q2, price, 'up')) : q2;
      if (need > bal(cap)) fail('INSUFFICIENT', side === 'buy' ? `This order reserves $${num(need).toFixed(2)} but only $${num(bal(cap)).toFixed(2)} is available.` : `You only have ${s(bal(cap))} ${sym} available.`);
      st.stats.limits++;
      if (side === 'buy') risk(sl !== null ? mul(q2, price - sl) : mul(q2, price));
      const r = walk(buildBook(mid, q), side, { qty: q2, limit: price });
      if (r.qty > 0n) { settleSpot(o, side, r.qty, r.cost, false, 'wallet'); done = r.qty; q2 -= r.qty; if (side === 'buy' && (sl || tp)) protect(sym, r.qty, sl, tp); }
      Object.assign(o, { price: s(price), qty: s(q2 + done), filled: s(done), sl: sl && side === 'buy' ? s(sl) : null, tp: tp && side === 'buy' ? s(tp) : null });
      if (q2 <= 0n) { o.status = 'filled'; o.closedAt = st.time; closed.push(o); return o; }
      const hold = side === 'buy' ? mul(q2, price, 'up') + feeUp(mul(q2, price, 'up')) : q2;
      reserve(o, side === 'buy' ? 'USD' : sym, hold); st.orders.push(o); return o;
    }
    if (c.type === 'stop' || c.type === 'bracket') {
      if (c.type === 'bracket') {
        if (side !== 'sell' || qty === null) fail('BAD_ORDER', 'A bracket order protects coins you already hold.');
        if (qty > bal('wallet:' + sym)) fail('INSUFFICIENT', `You only have ${s(bal('wallet:' + sym))} ${sym} available.`);
        return protect(sym, qty, sl, tp);
      }
      const stop = d(c.stop || 0); if (stop <= 0n) fail('BAD_ORDER', 'Enter a stop price.');
      if (side === 'sell' ? stop >= mid : stop <= mid) fail('BAD_STOP', side === 'sell' ? 'A sell stop must be below the current price, otherwise it would trigger at once.' : 'A buy stop must be above the current price, otherwise it would trigger at once.');
      if (side === 'sell') {
        if (qty === null) fail('BAD_ORDER', 'Enter the quantity to protect.');
        if (qty > bal('wallet:' + sym)) fail('INSUFFICIENT', `You only have ${s(bal('wallet:' + sym))} ${sym} available.`);
        return protect(sym, qty, stop, null);
      }
      const q2 = qty ?? div(div(usd * 10000n, d(10300), 'down'), stop, 'down'), hold = mul(q2, stop, 'up') * 103n / 100n; // 3% slippage buffer
      if (hold > bal('wallet:USD')) fail('INSUFFICIENT', 'Not enough virtual cash to reserve for this stop order (including a 3% slippage buffer).');
      Object.assign(o, { stop: s(stop), qty: s(q2), filled: '0' }); reserve(o, 'USD', hold); st.stats.stops++; st.orders.push(o); return o;
    }
    fail('BAD_ORDER', 'Unknown order type.');
  }
  function reserve(o, asset, amt) {
    o.hold = s(amt); o.holdAsset = asset;
    post('order_reserve', [['wallet:' + asset, s(-amt)], ['hold:' + asset, s(amt)]], { order: o.id });
  }
  function release(o) {
    const amt = d(o.hold || '0');
    if (amt > 0n) post('order_release', [['hold:' + o.holdAsset, s(-amt)], ['wallet:' + o.holdAsset, s(amt)]], { order: o.id });
    o.hold = '0';
  }
  function protect(sym, qty, sl, tp) {
    const mid = d(quote(sym).price);
    if (sl === null && tp === null) fail('BAD_ORDER', 'Set a stop-loss, a take-profit, or both.');
    if (sl !== null && (sl <= 0n || sl >= mid)) fail('BAD_STOP', 'The stop-loss must be below the current price.');
    if (tp !== null && tp <= mid) fail('BAD_TARGET', 'The take-profit must be above the current price.');
    const o = { id: id('O'), market: 'spot', sym, side: 'sell', type: sl !== null && tp !== null ? 'bracket' : sl !== null ? 'stop' : 'take-profit', created: st.time, status: 'open', qty: s(qty), filled: '0', stop: sl !== null ? s(sl) : null, tp: tp !== null ? s(tp) : null };
    if (sl !== null) st.stats.stops++;
    reserve(o, sym, qty); st.orders.push(o); return o;
  }
  function finish(o, status) { o.status = status; o.closedAt = st.time; release(o); st.orders = st.orders.filter(x => x !== o); closed.push(o); }
  function cancel(oid) {
    const o = st.orders.find(x => x.id === oid) || fail('NOT_FOUND', 'That order is no longer open.');
    st.stats.cancels++; finish(o, 'cancelled'); return o;
  }

  // ---- Futures ----------------------------------------------------------------------------------------------
  function backing(p) { // equity that stands behind a position
    if (p.mode === 'isolated') return d(p.margin);
    let b = bal('wallet:USD');
    for (const x of Object.values(st.positions)) if (x.mode === 'cross') {
      b += d(x.margin); if (x !== p) b += F.upnl(x.side, d(x.qty), d(x.entry), priceOf(x.sym)) - F.maintenance(d(x.qty), priceOf(x.sym));
    }
    return b;
  }
  const liqPrice = p => F.liquidationPrice(p.side, d(p.qty), d(p.entry), backing(p));

  function openFutures(c) {
    const sym = c.sym, q = quote(sym), mid = d(q.price), side = c.side, lev = Number(c.leverage || 1), mode = c.mode === 'cross' ? 'cross' : 'isolated';
    if (!['long', 'short'].includes(side)) fail('BAD_ORDER', 'Choose long or short.');
    if (!Number.isInteger(lev) || lev < 1 || lev > cfg.maxLeverage) fail('LEVERAGE', `Leverage must be a whole number from 1 to ${cfg.maxLeverage}.`);
    if (st.positions[sym] || st.orders.some(o => o.market === 'futures' && o.sym === sym)) fail('POSITION_EXISTS', `You already have a ${sym} futures position or order. Close it first.`);
    const type = c.type === 'limit' ? 'limit' : 'market', ref = type === 'limit' ? d(c.price || 0) : mid;
    if (ref <= 0n) fail('BAD_ORDER', 'Enter a limit price.');
    if (type === 'limit' && (side === 'long' ? ref >= mid : ref <= mid)) fail('BAD_ORDER', side === 'long' ? 'A long limit must be below the market; use a market order to enter now.' : 'A short limit must be above the market; use a market order to enter now.');
    const qty = c.qty != null && c.qty !== '' ? d(c.qty) : div(d(c.usd || 0), ref, 'down'), notional = mul(qty, ref);
    if (qty <= 0n || notional < d(cfg.minOrderUsd)) fail('MIN_ORDER', `Minimum position value is $${cfg.minOrderUsd}.`);
    if (lev > F.tier(notional)[2]) fail('LEVERAGE', `Positions of this size are limited to ${F.tier(notional)[2]}x.`);
    const sl = c.sl ? d(c.sl) : null, tp = c.tp ? d(c.tp) : null;
    checkExits(side, ref, sl, tp);
    const o = { id: id('O'), market: 'futures', sym, side, type, created: st.time, status: 'open', leverage: lev, mode, qty: s(qty), filled: '0', sl: sl && s(sl), tp: tp && s(tp) };
    if (type === 'limit') {
      const m = F.initialMargin(qty, ref, lev), hold = m + bps(notional, cfg.futTaker, 'up');
      if (hold > bal('wallet:USD')) fail('INSUFFICIENT', `This order needs $${num(hold).toFixed(2)} of margin and fees.`);
      o.price = s(ref); reserve(o, 'USD', hold); st.stats.limits++; st.orders.push(o); return o;
    }
    const r = walk(buildBook(mid, q), side === 'long' ? 'buy' : 'sell', { qty });
    if (!r.complete) fail('NO_LIQUIDITY', 'The order book is too thin for this size. Reduce the position.');
    checkExits(side, r.avg, sl, tp);
    enter(o, r.qty, r.avg, false); return o;
  }
  function checkExits(side, ref, sl, tp) {
    if (sl !== null && (side === 'long' ? sl >= ref : sl <= ref)) fail('BAD_STOP', side === 'long' ? 'A stop-loss on a long must be below the entry price.' : 'A stop-loss on a short must be above the entry price.');
    if (tp !== null && (side === 'long' ? tp <= ref : tp >= ref)) fail('BAD_TARGET', side === 'long' ? 'A take-profit on a long must be above the entry price.' : 'A take-profit on a short must be below the entry price.');
  }
  function enter(o, qty, px, maker) {
    const notional = mul(qty, px), margin = F.initialMargin(qty, px, o.leverage), fee = bps(notional, maker ? cfg.futMaker : cfg.futTaker, 'up');
    if (margin + fee > bal('wallet:USD')) fail('INSUFFICIENT', `This position needs $${num(margin + fee).toFixed(2)} of margin and fees, but only $${num(bal('wallet:USD')).toFixed(2)} is available.`);
    const p = { sym: o.sym, side: o.side, qty: s(qty), entry: s(px), margin: s(margin), leverage: o.leverage, mode: o.mode, sl: o.sl || null, tp: o.tp || null, opened: st.time, fees: s(fee), funding: '0' };
    if (p.sl && p.mode === 'isolated') { const lp = F.liquidationPrice(p.side, qty, px, margin); if (p.side === 'long' ? d(p.sl) <= lp : d(p.sl) >= lp) event('stop_beyond_liquidation', 'Your stop-loss sits beyond the liquidation price, so liquidation would happen first.'); }
    const eq = equity(), lev = num(notional) / Math.max(1e-9, num(eq));
    risk(p.sl ? mul(qty, abs(px - d(p.sl))) : p.mode === 'cross' ? eq : margin);
    st.stats.maxLev = Math.max(st.stats.maxLev, lev);
    post('margin_deposit', [['wallet:USD', s(-margin)], ['margin:USD', s(margin)]], { sym: o.sym, order: o.id });
    post('trading_fee', [['wallet:USD', s(-fee)], ['ext:fees', s(fee)]], { sym: o.sym, order: o.id });
    addNum('fees', fee); addNum('realized', -fee); st.positions[o.sym] = p;
    if (p.sl) st.stats.stops++;
    fills.push({ id: id('T'), time: st.time, market: 'futures', sym: o.sym, side: o.side, qty: s(qty), price: s(px), fee: s(fee), pnl: null, order: o.id, type: o.type, leverage: o.leverage, liquidity: maker ? 'maker' : 'taker' });
    o.status = 'filled'; o.filled = s(qty); o.avg = s(px); o.closedAt = st.time; closed.push(o);
  }
  function exitPosition(p, px, reason, fraction = null) {
    const all = d(p.qty), qty = fraction ? bps(all, fraction * 100, 'down') : all;
    if (qty <= 0n) fail('BAD_ORDER', 'Nothing to close.');
    const part = qty === all, margin = part ? d(p.margin) : d(p.margin) * qty / all, notional = mul(qty, px);
    let pnl = F.upnl(p.side, qty, d(p.entry), px); const fee = bps(notional, cfg.futTaker, 'up');
    const avail = margin + (p.mode === 'cross' ? bal('wallet:USD') : 0n);
    if (pnl - fee < -avail) pnl = fee - avail; // losses are capped at the collateral behind the position
    post('margin_release', [['margin:USD', s(-margin)], ['wallet:USD', s(margin)]], { sym: p.sym });
    post(pnl >= 0n ? 'realized_profit' : 'realized_loss', [['wallet:USD', s(pnl)], ['ext:pnl', s(-pnl)]], { sym: p.sym, price: s(px), reason });
    post('trading_fee', [['wallet:USD', s(-fee)], ['ext:fees', s(fee)]], { sym: p.sym });
    addNum('fees', fee); recordClose(pnl - fee);
    fills.push({ id: id('T'), time: st.time, market: 'futures', sym: p.sym, side: p.side === 'long' ? 'close-long' : 'close-short', qty: s(qty), price: s(px), fee: s(fee), pnl: s(pnl - fee), type: reason, leverage: p.leverage });
    if (part) delete st.positions[p.sym]; else { p.qty = s(all - qty); p.margin = s(d(p.margin) - margin); }
    event(reason, `${p.sym} ${p.side} ${part ? 'closed' : 'reduced'} at $${say(px)} (${reason.replace('_', ' ')}): ${num(pnl - fee) >= 0 ? '+' : '-'}$${Math.abs(num(pnl - fee)).toFixed(2)} after fees.`, { sym: p.sym, pnl: num(pnl - fee) });
  }
  function liquidate(p, px) {
    const qty = d(p.qty), margin = d(p.margin), lossAtPx = max(0n, -F.upnl(p.side, qty, d(p.entry), px));
    const total = p.mode === 'isolated' ? margin : min(margin + bal('wallet:USD'), lossAtPx + F.maintenance(qty, px));
    post('margin_release', [['margin:USD', s(-margin)], ['wallet:USD', s(margin)]], { sym: p.sym });
    post('liquidation', [['wallet:USD', s(-total)], ['ext:liquidation', s(total)]], { sym: p.sym, price: s(px), leverage: p.leverage });
    recordClose(-total); st.stats.liquidations++; delete st.positions[p.sym];
    fills.push({ id: id('T'), time: st.time, market: 'futures', sym: p.sym, side: 'liquidation', qty: p.qty, price: s(px), fee: '0', pnl: s(-total), type: 'liquidation', leverage: p.leverage });
    const move = Math.abs(num(px) / num(d(p.entry)) - 1) * 100;
    event('liquidation', `LIQUIDATED: ${p.sym} ${p.side} at ${p.leverage}x. A ${move.toFixed(1)}% move against you used up the margin. Loss: $${num(total).toFixed(2)}.`, { sym: p.sym, pnl: -num(total) });
  }

  // ---- Transfers and staking --------------------------------------------------------------------------------
  function transfer(c) {
    const a = c.asset, from = c.from === 'vault' ? 'vault' : 'wallet', to = from === 'vault' ? 'wallet' : 'vault';
    const [feeS, secs] = (NETWORK_FEES[a] || NETWORK_FEES.DEFAULT)[c.speed] || fail('BAD_ORDER', 'Choose a network fee level.');
    if (a === 'USD') fail('BAD_ORDER', 'Virtual cash cannot be sent on-chain. Send a crypto asset.');
    const qty = d(c.qty), fee = d(feeS); if (qty <= 0n) fail('BAD_ORDER', 'Enter an amount greater than zero.');
    if (qty + fee > bal(`${from}:${a}`)) fail('INSUFFICIENT', `You need ${s(qty + fee)} ${a} (amount plus the ${s(fee)} network fee) but have ${s(bal(`${from}:${a}`))}.`);
    const t = { id: id('X'), asset: a, qty: s(qty), fee: s(fee), from, to, sent: st.time, confirmAt: st.time + secs, need: 6, status: 'pending', hash: '0x' + rng(st.id + st.seq + a + s(qty)).hex(64) };
    post('portfolio_transfer', [[`${from}:${a}`, s(-qty)], [`transit:${a}`, s(qty)]], { tx: t.hash });
    const had = units(a), basis = d(st.cost[a] || '0'), lost = had > 0n ? basis * fee / had : 0n;
    post('network_fee', [[`${from}:${a}`, s(-fee)], ['ext:network', s(fee), a]], { tx: t.hash });
    st.cost[a] = s(basis - lost); addNum('realized', -lost); st.transfers.push(t); return t;
  }
  function stake(c) {
    const a = c.asset, plan = STAKE_PLANS[c.plan] || fail('BAD_ORDER', 'Choose a staking plan.'), qty = d(c.qty);
    if (!STAKEABLE.includes(a)) fail('BAD_ORDER', `${a} cannot be staked: it is not a proof-of-stake asset in this simulation.`);
    if (qty <= 0n || qty > bal('wallet:' + a)) fail('INSUFFICIENT', `You have ${s(bal('wallet:' + a))} ${a} available to stake.`);
    post('stake', [[`wallet:${a}`, s(-qty)], [`staked:${a}`, s(qty)]]);
    const k = { id: id('K'), asset: a, qty: s(qty), plan: String(c.plan), apr: plan.apr, start: st.time, unlockAt: st.time + plan.lockDays * DAY, day: Math.floor(st.time / DAY), rewards: '0', status: 'active' };
    st.stakes.push(k); return k;
  }
  function unstake(kid) {
    const k = st.stakes.find(x => x.id === kid && x.status === 'active') || fail('NOT_FOUND', 'Stake not found.');
    if (st.time < k.unlockAt) fail('LOCKED', `This stake is locked for ${Math.ceil((k.unlockAt - st.time) / DAY)} more day(s). Lock-ups are a real liquidity cost.`);
    k.status = 'unbonding'; k.releaseAt = st.time + UNBOND_DAYS * DAY; return k;
  }
  function settleTime() {
    for (const t of st.transfers) if (st.time >= t.confirmAt) { t.status = 'confirmed'; post('portfolio_transfer', [[`transit:${t.asset}`, '-' + t.qty], [`${t.to}:${t.asset}`, t.qty]], { tx: t.hash, confirmed: true }); event('transfer', `${t.qty} ${t.asset} confirmed in your ${t.to === 'vault' ? 'cold vault' : 'hot wallet'}.`); closed.push({ ...t, market: 'transfer' }); }
    st.transfers = st.transfers.filter(t => t.status === 'pending');
    for (const k of st.stakes) {
      const today = Math.floor((k.status === 'unbonding' ? Math.min(st.time, k.releaseAt - UNBOND_DAYS * DAY) : st.time) / DAY);
      if (today > k.day) {
        let r = 0n; for (let x = k.day + 1; x <= today && x - k.day <= 3650; x++) r += div(mul(d(k.qty), d(k.apr * (0.7 + 0.6 * rng(k.asset + x).next()))), d(365), 'down');
        k.day = today; if (r > 0n) { k.rewards = s(d(k.rewards) + r); post('staking_reward', [[`wallet:${k.asset}`, s(r)], ['ext:reward', s(-r), k.asset]], { stake: k.id }); }
      }
      if (k.status === 'unbonding' && st.time >= k.releaseAt) { k.status = 'done'; post('unstake', [[`staked:${k.asset}`, '-' + k.qty], [`wallet:${k.asset}`, k.qty]]); }
    }
    st.stakes = st.stakes.filter(k => k.status !== 'done');
  }

  // ---- Time -------------------------------------------------------------------------------------------------
  /** Advance one bar. Assumes the worst intrabar order: stops and liquidations are checked before targets. */
  function step(time, candles, env = {}) {
    const prevTime = st.time; st.time = Math.max(time, st.time);
    const near = (sym, px) => ({ ...env[sym], price: px });
    for (const [sym, k] of Object.entries(candles)) {
      const o = d(k.o), h = d(k.h), l = d(k.l), c = d(k.c);
      const slip = (px, side) => { const x = (env[sym]?.spreadBps ?? 4) / 2 + (env[sym]?.stopSlipBps ?? 5); return side === 'sell' ? px - bps(px, x) : px + bps(px, x); };
      const cap = k.v ? div(mul(d(k.v), c), d(10)) : null; // a resting order can take at most 10% of the bar's volume
      ctx.quotes[sym] = near(sym, s(c));
      for (const ord of [...st.orders]) {
        if (ord.sym !== sym || ord.created >= time || ord.created > k.t) continue; // never fill on prices from before the order existed
        if (ord.market === 'futures') {
          const px = d(ord.price); if (ord.side === 'long' ? l > px : h < px) continue;
          release(ord); st.orders = st.orders.filter(x => x !== ord);
          try { enter(ord, d(ord.qty), px, true); } catch (e) { if (!(e instanceof SimError)) throw e; ord.status = 'rejected'; ord.closedAt = st.time; closed.push(ord); }
          continue;
        }
        const left = d(ord.qty) - d(ord.filled);
        if (ord.type === 'limit') {
          const px = d(ord.price); if (ord.side === 'buy' ? l > px : h < px) continue;
          let q = left; if (cap !== null) q = min(q, max(1n, div(cap, px, 'down')));
          const cost = mul(q, px, ord.side === 'buy' ? 'up' : 'down');
          settleSpot(ord, ord.side, q, cost, true, 'hold');
          ord.hold = s(max(0n, d(ord.hold) - (ord.side === 'buy' ? cost + bps(cost, cfg.spotMaker, 'up') : q)));
          ord.filled = s(d(ord.filled) + q); ord.avg = s(px);
          event('fill', `Limit ${ord.side} ${q === left ? 'filled' : 'partially filled'}: ${s(q)} ${sym} at $${say(px)}.`);
          if (q === left) { finish(ord, 'filled'); if (ord.side === 'buy' && (ord.sl || ord.tp)) { ctx.quotes[sym] = near(sym, s(px)); try { protect(sym, min(d(ord.qty), bal('wallet:' + sym)), ord.sl ? d(ord.sl) : null, ord.tp ? d(ord.tp) : null); } catch (e) { if (!(e instanceof SimError)) throw e; } ctx.quotes[sym] = near(sym, s(c)); } }
          continue;
        }
        if (ord.side === 'buy') { // buy stop
          const px = d(ord.stop); if (h < px) continue;
          const fillPx = slip(max(px, o), 'buy'), afford = div(d(ord.hold) * 10000n, d(10000 + cfg.spotTaker), 'down'), q = min(left, div(afford, fillPx, 'down')), cost = mul(q, fillPx, 'up');
          settleSpot(ord, 'buy', q, cost, false, 'hold'); ord.hold = s(max(0n, d(ord.hold) - cost - feeUp(cost))); ord.filled = s(q); ord.avg = s(fillPx); finish(ord, 'filled'); continue;
        }
        const sl = ord.stop ? d(ord.stop) : null, tp = ord.tp ? d(ord.tp) : null;
        const hitSl = sl !== null && l <= sl, hitTp = !hitSl && tp !== null && h >= tp;
        if (hitSl || hitTp) {
          const px = hitSl ? slip(min(sl, o), 'sell') : max(tp, o), r = settleSpot({ ...ord, type: hitSl ? 'stop_loss' : 'take_profit' }, 'sell', left, mul(left, px, 'down'), !hitSl, 'hold');
          ord.hold = '0'; ord.filled = ord.qty; ord.avg = s(px); finish(ord, 'filled');
          event(hitSl ? 'stop_loss' : 'take_profit', `${sym} ${hitSl ? 'stop-loss' : 'take-profit'} executed at $${say(px)}: ${num(r.pnl) >= 0 ? '+' : '-'}$${Math.abs(num(r.pnl)).toFixed(2)}.${hitSl && o < sl ? ' Price gapped below your stop, so the fill was worse than the stop price.' : ''}`, { sym, pnl: num(r.pnl) });
        }
      }
      const p = st.positions[sym]?.opened > k.t ? null : st.positions[sym];
      if (p) {
        const long = p.side === 'long', liq = liqPrice(p), sl = p.sl ? d(p.sl) : null, tp = p.tp ? d(p.tp) : null;
        const past = (px, lvl) => (long ? px <= lvl : px >= lvl), adverse = long ? l : h, favour = long ? h : l, out = long ? 'sell' : 'buy';
        if (liq > 0n && past(o, liq)) liquidate(p, liq);
        else if (sl !== null && past(adverse, sl) && !(liq > 0n && past(sl, liq))) exitPosition(p, slip(past(o, sl) ? o : sl, out), 'stop_loss');
        else if (liq > 0n && past(adverse, liq)) liquidate(p, liq);
        else if (tp !== null && (long ? favour >= tp : favour <= tp)) exitPosition(p, tp, 'take_profit');
      }
    }
    const n = Math.floor(time / FUNDING_SECS) - Math.floor(prevTime / FUNDING_SECS);
    if (n > 0) for (const p of Object.values(st.positions)) {
      const rate = (env[p.sym]?.fundingBps ?? cfg.fundingBps) * n, pay = F.fundingPayment(d(p.qty), priceOf(p.sym), rate), out = p.side === 'long' ? pay : -pay;
      if (out > 0n) { const w = min(out, bal('wallet:USD')), m = min(out - w, d(p.margin)); post('funding_payment', [['wallet:USD', s(-w)], ['margin:USD', s(-m)], ['ext:funding', s(w + m)]], { sym: p.sym }); p.margin = s(d(p.margin) - m); addNum('realized', -(w + m)); addNum('funding', -(w + m)); p.funding = s(d(p.funding) - w - m); }
      else if (out < 0n) { post('funding_payment', [['wallet:USD', s(-out)], ['ext:funding', s(out)]], { sym: p.sym }); addNum('realized', -out); addNum('funding', -out); p.funding = s(d(p.funding) - out); }
    }
    settleTime(); observe();
  }
  /** Track drawdown, protection and concentration for risk-based scoring. */
  function observe() {
    const eq = num(equity()); if (!(eq > 0)) { st.maxDD = 1; return; }
    st.peak = Math.max(st.peak, eq); st.maxDD = Math.max(st.maxDD, 1 - eq / st.peak); st.stats.bars++;
    let top = 0, exposure = 0, guarded = 0;
    const assets = new Set(Object.keys(st.b).map(k => k.split(':')[1]).filter(a => a !== 'USD'));
    for (const a of assets) {
      const v = num(mul(units(a), priceOf(a))), stopQty = st.orders.filter(o => o.sym === a && o.side === 'sell' && o.stop).reduce((t, o) => t + d(o.qty) - d(o.filled), 0n);
      top = Math.max(top, v / eq); exposure += v; guarded += Math.min(v, num(mul(stopQty, priceOf(a))));
    }
    for (const p of Object.values(st.positions)) { const v = num(mul(d(p.qty), priceOf(p.sym))); exposure += v; if (p.sl) guarded += v; st.stats.maxLev = Math.max(st.stats.maxLev, v / eq); }
    st.stats.maxConc = Math.max(st.stats.maxConc, top); st.stats.minCash = Math.min(st.stats.minCash, num(bal('wallet:USD')) / eq);
    if (exposure > eq * 0.01) { st.stats.exposed++; if (guarded >= exposure * 0.9) st.stats.protected++; }
  }

  const api = {
    s: st, post, equity, bal, units, liqPrice, step, observe,
    exec(c) {
      switch (c.type) {
        case 'futures': return openFutures({ ...c, type: c.orderType });
        case 'close': { const p = st.positions[c.sym] || fail('NOT_FOUND', 'No open position.'); const q = quote(c.sym), f = c.fraction ? Number(c.fraction) : 100; if (!(f > 0 && f <= 100)) fail('BAD_ORDER', 'Close between 1% and 100%.'); const r = walk(buildBook(q.price, q), p.side === 'long' ? 'sell' : 'buy', { qty: f === 100 ? d(p.qty) : bps(d(p.qty), f * 100, 'down') }); if (!r.qty) fail('BAD_ORDER', 'Nothing to close.'); exitPosition(p, r.avg, 'manual_close', f === 100 ? null : f); return p; }
        case 'exits': { const p = st.positions[c.sym] || fail('NOT_FOUND', 'No open position.'); const m = d(quote(c.sym).price), sl = c.sl ? d(c.sl) : null, tp = c.tp ? d(c.tp) : null; checkExits(p.side, m, sl, tp); if (sl && !p.sl) st.stats.stops++; p.sl = sl && s(sl); p.tp = tp && s(tp); return p; }
        case 'margin': { const p = st.positions[c.sym] || fail('NOT_FOUND', 'No open position.'); const a = d(c.usd); if (a <= 0n) fail('BAD_ORDER', 'Enter an amount greater than zero.'); post('margin_deposit', [['wallet:USD', s(-a)], ['margin:USD', s(a)]], { sym: c.sym }); p.margin = s(d(p.margin) + a); return p; }
        case 'cancel': return cancel(c.id);
        case 'transfer': return transfer(c);
        case 'stake': return stake(c);
        case 'unstake': return unstake(c.id);
        default: return placeSpot(c);
      }
    },
    done() { st.lastPx = { ...st.lastPx }; for (const a in ctx.quotes) st.lastPx[a] = s(d(ctx.quotes[a].price)); return { state: st, entries, fills, closed, events }; },
  };
  return api;
}

/** Run one command against current quotes. */
export function execute(state, cmd, ctx) { const a = open(state, { ...ctx, quotes: { ...ctx.quotes } }); const result = a.exec(cmd); a.observe(); a.s.stats.bars--; return { ...a.done(), result: structuredClone(result) }; }
/** Feed bars: [{ time, candles: {SYM: candle}, env }] */
export function advance(state, bars) { const a = open(state, { time: state.time, quotes: {} }); for (const b of bars) a.step(b.time, b.candles, b.env); return a.done(); }

/** Read model for UI and scoring. */
export function view(state, quotes) {
  const a = open(state, { time: state.time, quotes: { ...quotes } }), st = a.s, eq = num(a.equity());
  const px = x => (quotes[x] ? Number(quotes[x].price) : Number(st.lastPx?.[x] || 0));
  const assets = [...new Set(Object.keys(st.b).map(k => k.split(':')[1]))].filter(x => x !== 'USD').map(x => {
    const qty = num(a.units(x)), value = qty * px(x), cost = Number(st.cost[x] || 0);
    return { asset: x, qty: s(a.units(x)), free: s(a.bal('wallet:' + x)), held: s(a.bal('hold:' + x)), vault: s(a.bal('vault:' + x)), transit: s(a.bal('transit:' + x)), staked: s(a.bal('staked:' + x)), price: px(x), value, cost, avg: qty ? cost / qty : 0, upnl: value - cost, weight: eq > 0 ? value / eq : 0 };
  }).sort((x, y) => y.value - x.value);
  const positions = Object.values(st.positions).map(p => {
    const mark = px(p.sym), u = num(F.upnl(p.side, d(p.qty), d(p.entry), d(mark))), liq = num(a.liqPrice(p));
    return { ...p, mark, upnl: u, roe: u / Number(p.margin), liq, notional: Number(p.qty) * mark, liqDistance: liq ? Math.abs(mark - liq) / mark : 1 };
  });
  const start = Number(st.start), cash = num(a.bal('wallet:USD')), upnl = assets.reduce((t, x) => t + x.upnl, 0) + positions.reduce((t, p) => t + p.upnl, 0);
  return { equity: eq, cash, held: num(a.bal('hold:USD')), margin: num(a.bal('margin:USD')), start, pnl: eq - start, ret: start ? eq / start - 1 : 0, realized: Number(st.realized), unrealized: upnl, fees: Number(st.fees), funding: Number(st.funding), maxDD: st.maxDD, assets, positions, orders: st.orders, transfers: st.transfers, stakes: st.stakes, stats: st.stats, time: st.time, config: st.config };
}
/** Rebuild balances from ledger entries; used by tests and audits. */
export function rebuild(entries) {
  const b = {}; for (const e of entries) for (const [k, , n] of e.legs) if (!k.startsWith('ext:')) { const v = d(b[k] || '0') + d(n); if (v === 0n) delete b[k]; else b[k] = s(v); } return b;
}
