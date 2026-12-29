// Rule-based feedback on simulated trading. Deterministic and explainable: the optional AI mentor only comments on these facts.
import { mean, stdev, returns, sma, rsi, maxDrawdown, correlation } from './indicators.js';
/** trades: newest first [{time, sym, side, market, qty, price, pnl, type}] */
export function behaviour(trades, stats = {}) {
  const t = [...trades].reverse(), closed = t.filter(x => x.pnl !== null && x.pnl !== undefined), wins = closed.filter(x => +x.pnl > 0), losses = closed.filter(x => +x.pnl <= 0), opens = t.filter(x => ['buy', 'long', 'short'].includes(x.side)), size = x => x.qty * x.price, out = [];
  const add = (id, name, level, text, act) => out.push({ id, name, level, text, act });
  let revenge = 0; for (const l of losses) { const n = opens.find(o => o.time > l.time && o.time - l.time < 3600); if (n && size(n) > size(l) * 1.25) revenge++; }
  if (losses.length >= 2) add('revenge', 'Revenge trading', revenge >= 2 ? 'bad' : revenge ? 'warn' : 'good', revenge ? `${revenge} time(s) you opened a larger position within an hour of a loss.` : 'You did not increase size soon after losses.', 'After a loss, wait an hour or halve your size.');
  const days = {}; for (const o of opens) (days[Math.floor(o.time / 86400)] ||= []).push(o); const busiest = Math.max(0, ...Object.values(days).map(x => x.length));
  if (opens.length >= 5) add('over', 'Overtrading', busiest > 15 ? 'bad' : busiest > 8 ? 'warn' : 'good', `Your busiest day had ${busiest} new positions.`, 'Set a daily limit before you start.');
  const hold = list => { const h = []; for (const c of list) { const o = [...t].reverse().find(x => x.sym === c.sym && x.time <= c.time && ['buy', 'long', 'short'].includes(x.side)); if (o) h.push(c.time - o.time); } return mean(h); }, hw = hold(wins), hl = hold(losses);
  if (wins.length >= 3 && losses.length >= 3) add('disposition', 'Holding losers, selling winners', hl > hw * 2 ? 'bad' : hl > hw * 1.3 ? 'warn' : 'good', `Losers were held for ${dur(hl)} on average and winners for ${dur(hw)}.`, 'Decide the exit for both cases before you enter.');
  const sizes = opens.map(size), cv = sizes.length > 4 ? stdev(sizes) / mean(sizes) : 0; if (sizes.length > 4) add('sizing', 'Consistent sizing', cv > 1 ? 'warn' : 'good', cv > 1 ? 'Your position sizes vary a lot, so one trade can decide your result.' : 'Your position sizes are reasonably consistent.', 'Size from the distance to your stop, not from confidence.');
  if (stats.exposed > 5) { const c = stats.protected / stats.exposed; add('stops', 'Protection', c < 0.3 ? 'bad' : c < 0.7 ? 'warn' : 'good', `Your exposure was covered by a stop ${Math.round(c * 100)}% of the time.`, 'Add a stop when you enter, not when you are worried.'); }
  if (stats.maxConc) add('conc', 'Concentration', stats.maxConc > 0.6 ? 'bad' : stats.maxConc > 0.4 ? 'warn' : 'good', `Your largest single asset reached ${Math.round(stats.maxConc * 100)}% of the account.`, 'Pick a cap per asset and rebalance when it is crossed.');
  if (stats.liquidations) add('liq', 'Liquidations', 'bad', `${stats.liquidations} position(s) were liquidated.`, 'Keep the liquidation price at least twice as far away as your stop.');
  const gw = wins.reduce((a, x) => a + +x.pnl, 0), gl = -losses.reduce((a, x) => a + +x.pnl, 0);
  return { flags: out, closed: closed.length, winRate: closed.length ? wins.length / closed.length : null, avgWin: wins.length ? gw / wins.length : 0, avgLoss: losses.length ? gl / losses.length : 0, pf: gl ? gw / gl : gw ? 99 : 0, expectancy: closed.length ? (gw - gl) / closed.length : 0 };
}
const dur = s => (s > 172800 ? `${Math.round(s / 86400)} days` : s > 5400 ? `${Math.round(s / 3600)} hours` : `${Math.max(1, Math.round(s / 60))} minutes`);
/** Descriptive statistics for a daily series. Describes the past; makes no prediction. */
export function intelligence(candles) {
  const c = candles.map(k => k.c), n = c.length; if (n < 60) return null; const r = returns(c), last = c[n - 1], vol = x => stdev(x) * Math.sqrt(365), s20 = sma(c, 20)[n - 1], s50 = sma(c, 50)[n - 1], RSI = rsi(c)[n - 1], v30 = vol(r.slice(-30)), vAll = vol(r);
  const trend = last > s20 && s20 > s50 ? 'Up' : last < s20 && s20 < s50 ? 'Down' : 'Mixed';
  return { last, d7: last / c[n - 8] - 1, d30: last / c[n - 31] - 1, vol30: v30, volRegime: v30 > vAll * 1.25 ? 'Higher than usual' : v30 < vAll * 0.75 ? 'Lower than usual' : 'Typical', trend, rsi: RSI, dd: 1 - last / Math.max(...c), maxDD: maxDrawdown(c), hi: Math.max(...candles.slice(-30).map(k => k.h)), lo: Math.min(...candles.slice(-30).map(k => k.l)) };
}
export const correlations = series => { const k = Object.keys(series), r = Object.fromEntries(k.map(s => [s, returns(series[s].map(x => x.c))])); return { syms: k, m: k.map(a => k.map(b => (a === b ? 1 : correlation(r[a], r[b])))) }; };
/** Mentor notes without AI. */
export function tips({ skill, recent, behaviour: b, account, best }) {
  const out = [], done = Object.values(best).filter(x => x.stars).length;
  if (!done) return [{ title: 'Start with one small purchase', text: 'The first mission takes about four minutes and opens spot trading on your main account.', link: '#/mission/w1-01' }];
  for (const f of (b?.flags || []).filter(x => x.level !== 'good').slice(0, 2)) out.push({ title: f.name, text: `${f.text} ${f.act}`, link: '#/insights' });
  const weak = Object.values(skill).filter(s => s.level && s.avg < 0.75).sort((x, y) => x.avg - y.avg)[0]; if (weak) out.push({ title: `Work on ${weak.name}`, text: `You average ${Math.round(weak.avg * 100)}% here. ${weak.next}`, link: '#/worlds' });
  const hints = recent.slice(0, 8).filter(a => a.hints).length; if (hints >= 4) out.push({ title: 'Try the next one without hints', text: `You used hints in ${hints} of your last 8 missions. Three stars need an unassisted run.`, link: '#/worlds' });
  if (account && account.maxDD > 0.2) out.push({ title: 'Your drawdown is the thing to fix', text: `Your main account has fallen ${Math.round(account.maxDD * 100)}% from its peak. Recovering needs a ${Math.round((1 / (1 - account.maxDD) - 1) * 100)}% gain.`, link: '#/portfolio' });
  if (!out.length) out.push({ title: 'Solid work so far', text: 'No clear weakness in your recent results. Move on to the next world, or repeat a mission under new conditions to reach Consistent.', link: '#/worlds' }); return out.slice(0, 4);
}
