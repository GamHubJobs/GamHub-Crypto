// Synthetic order book. The book shown to the learner is the same book that market orders execute against,
// so spread, slippage and partial fills are explainable rather than arbitrary.
import { d, mul, div, bps, min } from './dec.js';
export const LEVELS = 20;
const W = LEVELS * (LEVELS + 1) / 2;
/** @returns {{bids:{price:bigint,qty:bigint}[], asks:{price:bigint,qty:bigint}[]}} */
export function buildBook(mid, { spreadBps = 4, depthUsd = 2_000_000 } = {}) {
  mid = d(mid); const depth = d(Math.max(1, Math.round(depthUsd))); const bids = [], asks = [];
  for (let i = 0; i < LEVELS; i++) {
    const off = bps(mid, spreadBps * (0.5 + i * 0.6)), usd = depth * BigInt(i + 1) / BigInt(W);
    if (mid - off > 0n) bids.push({ price: mid - off, qty: div(usd, mid - off, 'down') });
    asks.push({ price: mid + off, qty: div(usd, mid + off, 'down') });
  }
  return { bids, asks };
}
/** Walk the book. Pass qty (base) or usd (quote). Optional limit price. Returns filled qty, quote value and VWAP. */
export function walk(book, side, { qty = null, usd = null, limit = null }) {
  let left = qty ?? usd, got = 0n, cost = 0n;
  for (const l of side === 'buy' ? book.asks : book.bids) {
    if (limit !== null && (side === 'buy' ? l.price > limit : l.price < limit)) break;
    const take = min(l.qty, qty !== null ? left : div(left, l.price, 'down'));
    if (take <= 0n) break;
    const c = mul(take, l.price, side === 'buy' ? 'up' : 'down');
    got += take; cost += c; left -= qty !== null ? take : min(c, left);
    if (left <= 0n) break;
  }
  return { qty: got, cost, avg: got ? div(cost, got) : 0n, complete: qty !== null ? left <= 0n : usd - cost < 100000n * 100n || left <= 0n };
}
