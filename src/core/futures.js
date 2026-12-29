// Linear (USD-margined) perpetual formulas. Pure functions on fixed-point BigInt.
// Teaching model: single maintenance rate per notional tier, no maintenance-amount deduction. Real venues differ.
import { mul, div, bps, d, ONE } from './dec.js';
export const TIERS = [[50_000, 50, 50], [250_000, 100, 25], [1_000_000, 250, 10], [Infinity, 500, 5]]; // [max notional $, maintenance bps, max leverage]
export const tier = notional => TIERS.find(([m]) => m === Infinity || notional <= d(m));
export const mmrBps = notional => tier(notional)[1];
export const initialMargin = (qty, price, lev) => div(mul(qty, price), BigInt(lev) * ONE, 'up');
export const upnl = (side, qty, entry, mark) => mul(qty, side === 'long' ? mark - entry : entry - mark);
export const maintenance = (qty, price) => { const n = mul(qty, price); return bps(n, mmrBps(n)); };
/** Price at which margin + uPnL equals maintenance margin. `backing` is isolated margin, or margin + shared equity for cross. */
export function liquidationPrice(side, qty, entry, backing) {
  const notional = mul(qty, entry), r = BigInt(mmrBps(notional)) * ONE / 10000n;
  const p = side === 'long' ? div(notional - backing, mul(qty, ONE - r)) : div(notional + backing, mul(qty, ONE + r));
  return p > 0n ? p : 0n;
}
export const fundingPayment = (qty, mark, rateBps) => bps(mul(qty, mark), rateBps); // positive: longs pay shorts
/** Size so that hitting the stop loses riskPct of equity (before costs). */
export const positionSize = (equity, riskBps, entry, stop) => div(bps(equity, riskBps), entry > stop ? entry - stop : stop - entry, 'down');
