// Reference market data from public, keyless APIs, with validation, caching, retries and provider failover.
// Data that is missing or old is reported as such. It is never replaced by synthetic prices.
import { ASSETS, TF, tidy, envFor } from '../core/market.js';
import { AppError } from './errors.js';
const SYMS = Object.keys(ASSETS), okNum = x => Number.isFinite(x) && x > 0;
export const cleanCandles = (rows, step, now) => { const seen = new Set(); return rows.filter(k => okNum(k.o) && okNum(k.h) && okNum(k.l) && okNum(k.c) && k.v >= 0 && k.h >= Math.max(k.o, k.c, k.l) && k.l <= Math.min(k.o, k.c) && k.t % step === 0 && k.t <= now && !seen.has(k.t) && seen.add(k.t)).sort((a, b) => a.t - b.t); };
/** Merge candles into a larger timeframe. */
export function resample(c, step) { const out = []; for (const k of c) { const t = Math.floor(k.t / step) * step, p = out.at(-1); if (p?.t === t) { p.h = Math.max(p.h, k.h); p.l = Math.min(p.l, k.l); p.c = k.c; p.v += k.v; } else out.push({ ...k, t }); } return out; }
export const providers = {
  binance: { name: 'Binance public data (USDT pairs)', async quotes(get) { const r = await get(`https://data-api.binance.vision/api/v3/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(SYMS.map(s => s + 'USDT')))}`); return Object.fromEntries(r.map(x => [x.symbol.replace(/USDT$/, ''), { price: +x.lastPrice, change: +x.priceChangePercent / 100, high: +x.highPrice, low: +x.lowPrice, vol: +x.quoteVolume, t: Math.floor(x.closeTime / 1000) }])); },
    async candles(get, sym, tf, from, to) { const out = [], step = TF[tf]; for (let a = from, n = 0; a <= to && n < 6; n++) { const r = await get(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}USDT&interval=${tf}&startTime=${a * 1000}&endTime=${to * 1000}&limit=1000`); if (!r.length) break; out.push(...r.map(k => ({ t: k[0] / 1000, o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }))); a = out.at(-1).t + step; if (r.length < 1000) break; } return out; } },
  coinbase: { name: 'Coinbase Exchange (USD pairs)', async quotes(get) { const r = await Promise.all(SYMS.map(async s => { try { const x = await get(`https://api.exchange.coinbase.com/products/${s}-USD/stats`), t = await get(`https://api.exchange.coinbase.com/products/${s}-USD/ticker`); return [s, { price: +t.price, change: +x.last / +x.open - 1, high: +x.high, low: +x.low, vol: +x.volume * +t.price, t: Math.floor(Date.parse(t.time) / 1000) }]; } catch { return null; } })); return Object.fromEntries(r.filter(Boolean)); },
    async candles(get, sym, tf, from, to) { const base = tf === '4h' ? 3600 : TF[tf], out = []; for (let a = from, n = 0; a <= to && n < 12; a += 300 * base, n++) { const r = await get(`https://api.exchange.coinbase.com/products/${sym}-USD/candles?granularity=${base}&start=${new Date(a * 1000).toISOString()}&end=${new Date(Math.min(to, a + 299 * base) * 1000).toISOString()}`); out.push(...r.map(k => ({ t: k[0], l: k[1], h: k[2], o: k[3], c: k[4], v: k[5] }))); } out.sort((a, b) => a.t - b.t); return tf === '4h' ? resample(out, 14400) : out; } },
};
export function liveMarket({ fetch: f = fetch, now = () => Date.now() / 1000, order = ['binance', 'coinbase'], persist = null, timeout = 5000, src = providers } = {}) {
  const mem = new Map(), inflight = new Map(), down = {}; let last = null, caps = null;
  const get = async url => { for (let i = 0; ; i++) { try { const r = await f(url, { signal: AbortSignal.timeout(timeout), headers: { accept: 'application/json' } }); if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status }); return await r.json(); } catch (e) { if (i || (e.status && e.status < 500)) throw e; await new Promise(r => setTimeout(r, 150)); } } };
  const once = (key, ttl, fn) => { const h = mem.get(key); if (h && now() - h.at < ttl) return Promise.resolve(h.v); if (inflight.has(key)) return inflight.get(key); const p = fn().then(v => { mem.set(key, { v, at: now() }); if (mem.size > 400) mem.delete(mem.keys().next().value); return v; }).finally(() => inflight.delete(key)); inflight.set(key, p); return p; };
  const ordered = () => [...order].sort((a, b) => (down[a] > now()) - (down[b] > now()));
  const via = async (what, ok) => { let err; for (const id of ordered()) try { const v = await what(src[id]); if (!ok(v)) throw new Error('Unusable response'); down[id] = 0; return { v, id }; } catch (e) { down[id] = now() + 60; err = e; } throw new AppError('LIVE_UNAVAILABLE', 'Live reference prices are unavailable right now.', 503, { cause: err?.message }); };
  const sane = (q, prev, t) => Object.fromEntries(Object.entries(q).filter(([s, x]) => ASSETS[s] && okNum(x.price) && t - x.t < 900 && !(prev?.q[s] && t - prev.at < 600 && Math.abs(x.price / prev.q[s].price - 1) > 0.3)).map(([s, x]) => [s, { ...x, price: tidy(x.price) }]));
  const self = {
    mode: 'live',
    /** { at, source, stale, q: {SYM: {price, change, high, low, vol, t}} }. Falls back to the last good set, marked stale. */
    async quotes() {
      try { return last = await once('q', 8, async () => { const t = now(), r = await via(async p => sane(await p.quotes(get), last, t), v => Object.keys(v).length >= 4), x = { at: t, source: src[r.id].name, stale: false, q: r.v }; persist?.save('quotes', x); return x; }); }
      catch (e) { last ||= await persist?.load('quotes').catch(() => null); if (last) return { ...last, stale: true }; if (e.code !== 'LIVE_UNAVAILABLE') throw e; return { at: null, source: null, stale: true, q: {} }; }
    },
    async candles(sym, tf, from, to = now()) {
      if (!ASSETS[sym] || !TF[tf]) throw new AppError('BAD_REQUEST', 'Unknown market.'); const step = TF[tf], a = Math.floor(from / step) * step, b = Math.floor(to / step) * step, ttl = Math.min(30, step / 4);
      return once(`c|${sym}|${tf}|${a}|${b}`, ttl, async () => { const r = await via(async p => cleanCandles(await p.candles(get, sym, tf, a, b), step, now()), v => v.length > 0 || b - a < step * 3); return Object.assign(r.v, { source: src[r.id].name }); });
    },
    async caps() { try { return caps = await once('caps', 600, async () => { const ids = { BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', XRP: 'ripple', ADA: 'cardano', LINK: 'chainlink', AVAX: 'avalanche-2', DOGE: 'dogecoin' }, r = await get(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${Object.values(ids).join()}`), by = Object.fromEntries(r.map(x => [x.id, x])); return { source: 'CoinGecko', at: now(), q: Object.fromEntries(Object.entries(ids).filter(([, i]) => okNum(by[i]?.market_cap)).map(([s, i]) => [s, { cap: by[i].market_cap, circ: by[i].circulating_supply, max: by[i].max_supply, fdv: by[i].fully_diluted_valuation, ath: by[i].ath, rank: by[i].market_cap_rank }])) }; }); } catch { return caps ? { ...caps, stale: true } : null; } },
    env: sym => ({ ...envFor(sym), fundingBps: 1 }),
  };
  return self;
}
/** The always-on fictional market behind the same interface. */
export function simSource(sim, now) {
  return { mode: 'sim', async quotes() { const t = Math.floor(now()), q = {}; for (const s of sim.symbols()) { const day = sim.candles(s, '1h', t - 86400, t, t); q[s] = { ...sim.quote(s, t), change: sim.price(s, t) / day[0].o - 1, high: Math.max(...day.map(k => k.h)), low: Math.min(...day.map(k => k.l)), vol: day.reduce((a, k) => a + k.v * k.c, 0), t }; } return { at: t, source: 'GamHub synthetic market', stale: false, q }; },
    async candles(sym, tf, from, to = now()) { const t = Math.floor(now()); return Object.assign(sim.candles(sym, tf, from, Math.min(to, t), t), { source: 'GamHub synthetic market' }); }, env: sym => ({ ...envFor(sym), fundingBps: 1 }), news: t => sim.news(t) };
}
const HOUR = 3600, DAY = 86400;
/** Split an absence into candle requests: fine at both ends, coarse in the middle. Bars never span the start point. */
export function settlePlan(from, to) {
  const out = [], up = (x, s) => Math.ceil(x / s) * s, dn = (x, s) => Math.floor(x / s) * s, add = (tf, a, b) => { if (b > a) out.push({ tf, from: a, to: b }); }; from = up(from, 60); to = dn(to, 60);
  if (to - from <= 6 * HOUR) { add('1m', from, to); return out; }
  const h1 = up(from, HOUR), h2 = dn(to, HOUR); add('1m', from, h1);
  if (h2 - h1 <= 20 * DAY) add('1h', h1, h2); else { const d1 = up(h1, DAY), d2 = dn(h2, DAY); add('1h', h1, d1); add('1d', d1, d2); add('1h', d2, h2); }
  add('1m', h2, to); return out;
}
export async function settleBars(source, syms, from, to) {
  if (!syms.length) return []; const bars = new Map();
  await Promise.all(settlePlan(from, to).flatMap(p => syms.map(async s => { const step = TF[p.tf]; for (const k of await source.candles(s, p.tf, p.from, p.to - step)) if (k.t >= p.from && k.t + step <= p.to) { const e = k.t + step; if (!bars.has(e)) bars.set(e, { time: e, candles: {}, env: {} }); bars.get(e).candles[s] = k; bars.get(e).env[s] = source.env(s); } })));
  return [...bars.values()].sort((a, b) => a.time - b.time);
}
