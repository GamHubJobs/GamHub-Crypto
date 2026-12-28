// DeFi, DCA and planning calculators used by the labs, missions and tests.
import { rng } from './rng.js';
export const amm = { // constant product x*y=k
  swap(x, y, dx, feeBps = 30) { const dIn = dx * (1 - feeBps / 1e4), out = y * dIn / (x + dIn), spot = y / x; return { out, price: out / dx, slip: 1 - out / dx / (spot * (1 - feeBps / 1e4)), fee: dx * feeBps / 1e4, x: x + dx, y: y - out }; },
  il: ratio => 2 * Math.sqrt(ratio) / (1 + ratio) - 1, // relative to holding; ratio = price change multiple
  lp({ usd, ratio, apr = 0, days = 0 }) { const hold = usd / 2 * ratio + usd / 2, pool = usd * Math.sqrt(ratio), fees = pool * apr * days / 365; return { hold, pool, fees, il: pool / hold - 1, net: pool + fees, vsHold: pool + fees - hold }; },
};
export const lending = {
  health: (collUsd, debtUsd, liqThreshold) => (debtUsd ? collUsd * liqThreshold / debtUsd : 99),
  liqPrice: (qty, debtUsd, liqThreshold) => debtUsd / (qty * liqThreshold),
  liquidate({ qty, price, debt, threshold, bonus = 0.05, closeFactor = 0.5 }) { const hf = lending.health(qty * price, debt, threshold); if (hf >= 1) return { liquidated: false, qty, debt, hf }; const repay = debt * closeFactor, seize = Math.min(qty, repay * (1 + bonus) / price); return { liquidated: true, repay, seize, penalty: seize * price - repay, qty: qty - seize, debt: debt - repay, hf }; },
  rate: (util, { base = 0.01, kink = 0.8, slope1 = 0.05, slope2 = 0.75 } = {}) => (util <= kink ? base + util / kink * slope1 : base + slope1 + (util - kink) / (1 - kink) * slope2),
};
/** closes: [{t,c}] daily. Buys `amount` every `every` days; compares with a lump sum of the same total. */
export function dca(closes, { amount, every, feeBps = 10 }) {
  let units = 0, invested = 0, low = 0, peak = 0; const curve = [], total = Math.ceil(closes.length / every) * amount, lumpUnits = total * (1 - feeBps / 1e4) / closes[0].c;
  closes.forEach((k, i) => { if (i % every === 0) { units += amount * (1 - feeBps / 1e4) / k.c; invested += amount; } const v = units * k.c; low = Math.min(low, v / invested - 1); peak = Math.max(peak, v); curve.push({ t: k.t, dca: v + total - invested, invested, value: v, lump: lumpUnits * k.c }); });
  const last = curve.at(-1); return { curve, units, invested, avg: invested / units, value: last.value, pnl: last.value - invested, ret: last.value / invested - 1, lump: last.lump, lumpRet: last.lump / total - 1, worst: low, total };
}
export function stakingProjection({ qty, price, apr, days, priceChange = 0, slashPct = 0, seed = 'stake' }) { const r = rng(seed); let rewards = 0; for (let i = 0; i < days; i++) rewards += (qty + rewards) * apr / 365 * (0.7 + 0.6 * r.next()); const slashed = qty * slashPct / 100, end = qty + rewards - slashed, p = price * (1 + priceChange / 100); return { rewards, slashed, end, value: end * p, startValue: qty * price, pnl: end * p - qty * price }; }
/** Probability of losing `ruin` of the account, by seeded simulation. */
export function riskOfRuin({ win, rr, risk, trades = 200, ruin = 0.5, runs = 1500, seed = 'ror' }) { const r = rng(seed); let bad = 0; for (let k = 0; k < runs; k++) { let e = 1; for (let i = 0; i < trades; i++) { e *= r.next() < win ? 1 + risk * rr : 1 - risk; if (e <= 1 - ruin) { bad++; break; } } } return bad / runs; }
