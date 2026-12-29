// Rule-based strategies and an honest backtester: signals use closed bars only and execute at the NEXT bar's open,
// with fees and slippage on every fill. Analytics use floats; results are hypothetical.
import * as I from './indicators.js';
export const PRESETS = {
  smaCross: { name: 'Moving-average crossover', entry: [['sma:20', 'xup', 'sma:50']], exit: [['sma:20', 'xdn', 'sma:50']] },
  rsiRevert: { name: 'RSI mean reversion', entry: [['rsi:14', '<', 30]], exit: [['rsi:14', '>', 55]], sl: 8 },
  trend: { name: 'Trend following', entry: [['close', '>', 'ema:50'], ['ema:20', '>', 'ema:50']], exit: [['close', '<', 'ema:50']] },
  breakout: { name: 'Breakout', entry: [['close', '>', 'high:20']], exit: [['close', '<', 'low:10']], sl: 10 },
};
export const OPERANDS = ['close', 'sma', 'ema', 'rsi', 'high', 'low', 'macd', 'macdsig'];
const OPS = ['>', '<', 'xup', 'xdn'];
export function validateStrategy(x) {
  const e = [], opnd = v => typeof v === 'number' ? Number.isFinite(v) : typeof v === 'string' && (([k, n]) => OPERANDS.includes(k) && (['close', 'macd', 'macdsig'].includes(k) ? n === undefined : /^\d+$/.test(n) && +n >= 2 && +n <= 200))(v.split(':'));
  for (const k of ['entry', 'exit']) { const r = x?.[k]; if (!Array.isArray(r) || r.length < 1 || r.length > 4) { e.push(`Add 1 to 4 ${k} rules.`); continue; } for (const q of r) if (!Array.isArray(q) || q.length !== 3 || !opnd(q[0]) || !OPS.includes(q[1]) || !opnd(q[2])) e.push(`Invalid ${k} rule.`); }
  for (const [k, lo, hi] of [['sl', 0, 90], ['tp', 0, 1000], ['size', 1, 100], ['fee', 0, 200], ['slip', 0, 500]]) if (x?.[k] != null && !(typeof x[k] === 'number' && x[k] >= lo && x[k] <= hi)) e.push(`${k} must be between ${lo} and ${hi}.`);
  return e;
}
export function compileRules(strategy, candles) {
  const c = candles.map(k => k.c), memo = {}, md = () => (memo.md ||= I.macd(c));
  const get = o => typeof o === 'number' ? c.map(() => o) : (memo[o] ||= (([k, n]) => ({ close: () => c, sma: () => I.sma(c, +n), ema: () => I.ema(c, +n), rsi: () => I.rsi(c, +n), high: () => I.highest(candles.map(x => x.h), +n), low: () => I.lowest(candles.map(x => x.l), +n), macd: () => md().line, macdsig: () => md().signal })[k]())(o.split(':')));
  const test = ([a, op, b], i) => { const x = get(a), y = get(b); if (x[i] == null || y[i] == null) return false; if (op === '>') return x[i] > y[i]; if (op === '<') return x[i] < y[i]; if (i < 1 || x[i - 1] == null || y[i - 1] == null) return false; return op === 'xup' ? x[i - 1] <= y[i - 1] && x[i] > y[i] : x[i - 1] >= y[i - 1] && x[i] < y[i]; };
  return { entry: i => strategy.entry.every(r => test(r, i)), exit: i => strategy.exit.some(r => test(r, i)) };
}
export function backtest(strategy, candles, { cash = 10000, from = 0, to = candles.length, perYear = 365 } = {}) {
  const errs = validateStrategy(strategy); if (errs.length) throw new Error(errs[0]);
  const { sl = 0, tp = 0, size = 100, fee = 10, slip = 5 } = strategy, sig = compileRules(strategy, candles), f = fee / 1e4, sp = slip / 1e4;
  let usd = cash, qty = 0, entry = null, costs = 0, bars = 0; const eq = [], trades = [];
  const sell = (px, i, why) => { const p = px * (1 - sp), v = qty * p, c = v * f; costs += c + qty * px * sp; usd += v - c; trades.push({ in: entry.t, out: candles[i].t, entry: entry.px, exit: p, pnl: v - c - entry.cost, ret: (v - c) / entry.cost - 1, why }); qty = 0; entry = null; };
  for (let i = from; i < to; i++) {
    const k = candles[i];
    if (i > from) {
      if (qty && sig.exit(i - 1)) sell(k.o, i, 'exit rule');
      else if (!qty && sig.entry(i - 1)) { const spend = usd * size / 100, p = k.o * (1 + sp); qty = spend / (1 + f) / p; costs += spend - spend / (1 + f) + qty * k.o * sp; usd -= spend; entry = { t: k.t, px: p, cost: spend }; }
      if (qty) { const s = sl ? entry.px * (1 - sl / 100) : 0, t = tp ? entry.px * (1 + tp / 100) : Infinity; if (k.l <= s) sell(Math.min(s, k.o), i, 'stop-loss'); else if (k.h >= t) sell(Math.max(t, k.o), i, 'take-profit'); }
    }
    if (qty) bars++; eq.push({ t: k.t, v: usd + qty * k.c });
  }
  if (qty) sell(candles[to - 1].c, to - 1, 'end of test');
  if (eq.length) eq[eq.length - 1].v = usd;
  const v = [cash, ...eq.map(x => x.v)], win = trades.filter(t => t.pnl > 0), lose = trades.filter(t => t.pnl <= 0), gw = win.reduce((a, t) => a + t.pnl, 0), gl = -lose.reduce((a, t) => a + t.pnl, 0);
  const hold = from < to ? candles[to - 1].c / candles[from].o - 1 : 0;
  return { equity: eq, trades, m: { ret: usd / cash - 1, hold, holdDD: I.maxDrawdown(candles.slice(from, to).map(k => k.c)), trades: trades.length, winRate: trades.length ? win.length / trades.length : 0, maxDD: I.maxDrawdown(v), pf: gl ? gw / gl : gw ? 99 : 0, avgWin: win.length ? gw / win.length : 0, avgLoss: lose.length ? -gl / lose.length : 0, sharpe: I.sharpe(v, perYear), sortino: I.sortino(v, perYear), costs, exposure: eq.length ? bars / eq.length : 0 } };
}
/** Split-sample evaluation: the split is what exposes overfitting. */
export function evaluateStrategy(strategy, candles, split = 0.7, opts = {}) {
  const cut = Math.floor(candles.length * split), all = backtest(strategy, candles, opts), is = backtest(strategy, candles, { ...opts, to: cut }), oos = backtest(strategy, candles, { ...opts, from: cut }), warnings = [];
  if (all.m.trades < 20) warnings.push(`Only ${all.m.trades} trades. That is too few to separate skill from luck.`);
  if (is.m.sharpe > 0.5 && oos.m.sharpe < is.m.sharpe * 0.4) warnings.push('Results fall sharply on data the rules were not tuned on. This is a classic sign of overfitting.');
  if (all.m.ret < all.m.hold) warnings.push('Buying and holding earned more over this period. Compare the drawdowns before deciding whether the strategy adds value.');
  if (all.m.costs > Math.abs(all.m.ret * 10000) && all.m.trades > 10) warnings.push('Trading costs are larger than the net result.');
  return { all, is, oos, cut, warnings };
}
