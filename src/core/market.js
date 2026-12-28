// Synthetic markets. (1) scenario(): finite, authored, seeded paths for missions. (2) SimMarket: an always-on
// fictional market for the practice account and as the platform's outage-proof data source.
import { rng } from './rng.js';
export const ASSETS = {
  BTC: { name: 'Bitcoin', base: 62000, vol: 0.0052, beta: 1, depth: 6e6, spread: 1.5, supply: 19.8e6 },
  ETH: { name: 'Ethereum', base: 3100, vol: 0.0066, beta: 1.15, depth: 4e6, spread: 2, supply: 120.4e6 },
  SOL: { name: 'Solana', base: 148, vol: 0.0088, beta: 1.35, depth: 1.5e6, spread: 3, supply: 470e6 },
  XRP: { name: 'XRP', base: 0.62, vol: 0.0078, beta: 1, depth: 1.2e6, spread: 3, supply: 56e9 },
  ADA: { name: 'Cardano', base: 0.46, vol: 0.0084, beta: 1.2, depth: 8e5, spread: 4, supply: 35.5e9 },
  LINK: { name: 'Chainlink', base: 14.2, vol: 0.0088, beta: 1.2, depth: 6e5, spread: 5, supply: 608e6 },
  AVAX: { name: 'Avalanche', base: 29, vol: 0.0095, beta: 1.35, depth: 5e5, spread: 6, supply: 405e6 },
  DOGE: { name: 'Dogecoin', base: 0.13, vol: 0.0102, beta: 1.3, depth: 7e5, spread: 5, supply: 145e9 },
};
export const TF = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 };
/** Keep 6 significant digits so prices look natural and convert exactly to 8 decimals. */
export const tidy = p => (p >= 1e6 ? Math.round(p) : +p.toPrecision(6));
export const envFor = sym => ({ spreadBps: ASSETS[sym]?.spread ?? 8, depthUsd: ASSETS[sym]?.depth ?? 2e5 });

// Fictional event catalogue. Impact is total log move spread over `len` bars.
export const EVENT_TYPES = {
  bull: { label: 'Bull run', impact: 0.28, len: 24, vol: 1.2, liq: 1.2 }, bear: { label: 'Bear market', impact: -0.3, len: 24, vol: 1.3, liq: 0.8 },
  crash: { label: 'Flash crash', impact: -0.24, len: 2, vol: 3, liq: 0.15, rebound: 0.6 }, spike: { label: 'Volatility spike', impact: 0, len: 8, vol: 3, liq: 0.6 },
  dry: { label: 'Liquidity shortage', impact: -0.02, len: 12, vol: 1.4, liq: 0.08 }, exchange: { label: 'Exchange failure', impact: -0.22, len: 10, vol: 2.4, liq: 0.3 },
  regulation: { label: 'Regulatory announcement', impact: -0.1, len: 6, vol: 1.8, liq: 0.7 }, launch: { label: 'Token launch', impact: 0.12, len: 6, vol: 2, liq: 0.8 },
  protocol: { label: 'Protocol incident', impact: -0.3, len: 6, vol: 2.5, liq: 0.3 }, breach: { label: 'Security breach', impact: -0.18, len: 5, vol: 2.2, liq: 0.4 },
  euphoria: { label: 'Sentiment shift: euphoria', impact: 0.18, len: 10, vol: 1.6, liq: 1.1 }, fear: { label: 'Sentiment shift: fear', impact: -0.14, len: 10, vol: 1.7, liq: 0.7 },
};
export function scenario(def, seed) {
  const r = rng(seed + '|scn'), n = (def.warmup || 60) + def.bars, tf = TF[def.tf || '1h'], t0 = def.t0 || 1_700_006_400, warm = def.warmup || 60;
  const evs = (def.events || []).map(e => ({ ...EVENT_TYPES[e.type], ...e, at: warm + e.at + (e.jitter ? r.int(-e.jitter, e.jitter) : 0) }));
  const mk = Array.from({ length: n * 4 }, () => r.normal()), series = {}, env = [];
  for (const a of def.symbols) {
    const q = rng(seed + '|' + a.sym), vol = a.vol ?? 0.012, beta = a.beta ?? 0.6, idio = Math.sqrt(Math.max(0, 1 - Math.min(beta, 0.98) ** 2));
    let p = Math.log(a.start), out = [];
    for (let i = 0; i < n; i++) {
      let mu = i < warm ? (a.warmDrift ?? 0) : (a.drift ?? 0), vm = 1;
      for (const e of evs) if (!e.syms || e.syms.includes(a.sym)) {
        if (i >= e.at && i < e.at + e.len) { mu += e.impact / e.len; vm *= e.vol; }
        else if (e.rebound && i >= e.at + e.len && i < e.at + e.len * 4) mu += -e.impact * e.rebound / (e.len * 3);
      }
      let hi = p, lo = p; const o = p;
      for (let k = 0; k < 4; k++) {
        const z = beta * mk[i * 4 + k] + idio * q.normal();
        if (a.range) { const c = (Math.log(a.range[0]) + Math.log(a.range[1])) / 2, half = (Math.log(a.range[1]) - Math.log(a.range[0])) / 2, wave = c + half * 0.86 * Math.sin((i + k / 4) * 2 * Math.PI / (a.period || 24) + (a.phase || 0)); p += (wave - p) * 0.45 + z * vol / 5; p = Math.min(Math.max(p, c - half), c + half); }
        else p += mu / 4 + z * vol * vm / 2;
        hi = Math.max(hi, p); lo = Math.min(lo, p);
      }
      const vv = (a.volume ?? 4e6) / Math.exp(p) * (0.6 + 0.8 * q.next()) * (1 + Math.abs(p - o) / vol) * vm;
      out.push({ t: t0 + i * tf, o: tidy(Math.exp(o)), h: tidy(Math.exp(hi)), l: tidy(Math.exp(lo)), c: tidy(Math.exp(p)), v: +vv.toPrecision(5) });
    }
    series[a.sym] = out;
  }
  for (let i = 0; i < n; i++) {
    env.push(Object.fromEntries(def.symbols.map(a => {
      let liq = 1; for (const e of evs) if ((!e.syms || e.syms.includes(a.sym)) && i >= e.at && i < e.at + e.len) liq *= e.liq;
      return [a.sym, { spreadBps: +((a.spread ?? 5) / Math.max(liq, 0.05)).toFixed(2), depthUsd: Math.round((a.depth ?? 1.5e6) * liq), fundingBps: a.funding ?? 1 }];
    })));
  }
  const news = [...evs.filter(e => e.headline).map(e => ({ bar: e.at - (e.lead || 0), text: e.headline, src: e.src || 'SimWire', kind: e.kind || 'report', type: e.type })), ...(def.news || []).map(x => ({ src: 'SimWire', kind: 'report', ...x, bar: warm + x.at }))].sort((a, b) => a.bar - b.bar);
  return { warm, n, tf, series, env, news };
}

const EPOCH = Date.UTC(2026, 0, 1) / 1000, HEAD = {
  bull: 'Large funds report rising allocations to {A}', crash: 'Cascading liquidations hit {A} order books', spike: 'Options expiry brings heavy two-way trading in {A}', dry: 'Market makers reduce {A} quotes over a holiday period',
  regulation: 'Regulator opens consultation on {A} custody rules', breach: 'Bridge holding wrapped {A} pauses withdrawals after an incident', euphoria: 'Social mentions of {A} reach a monthly high', fear: 'Traders cut {A} exposure ahead of macro data',
};
export class SimMarket {
  constructor(seed = 'gamhub-public-sim') { this.seed = seed; this.log = {}; this.ev = new Map(); this.min = new Map(); }
  symbols() { return Object.keys(ASSETS); }
  /** Fictional events for a day. */
  dayEvents(day) {
    if (this.ev.has(day)) return this.ev.get(day);
    const r = rng(`${this.seed}|ev|${day}`), out = [];
    if (r.next() < 0.34) {
      const type = r.pick(Object.keys(HEAD)), sym = r.next() < 0.4 ? 'BTC' : r.pick(this.symbols()), base = EVENT_TYPES[type], h = r.int(0, 23);
      out.push({ type, sym, all: sym === 'BTC', at: day * 24 + h, len: base.len, impact: base.impact * r.range(0.2, 0.5), vol: Math.min(base.vol, 2.2), liq: base.liq, headline: HEAD[type].replace('{A}', ASSETS[sym].name), label: base.label });
    }
    this.ev.set(day, out); return out;
  }
  active(sym, hour) { const day = Math.floor(hour / 24), out = []; for (let k = Math.max(0, day - 1); k <= day; k++) for (const e of this.dayEvents(k)) if ((e.all || e.sym === sym) && hour >= e.at && hour < e.at + e.len) out.push(e); return out; }
  hourly(sym, upto) { // cumulative log prices per hour since EPOCH
    const a = ASSETS[sym], L = (this.log[sym] ||= [Math.log(a.base)]);
    for (let i = L.length; i <= upto; i++) {
      const m = rng(`${this.seed}|m|${i}`).normal(), z = rng(`${this.seed}|${sym}|${i}`).normal(); let mu = 0.000015, v = 1;
      for (const e of this.active(sym, i)) { mu += e.impact / e.len; v *= e.vol; }
      L.push(L[i - 1] + mu - 0.0006 * (L[i - 1] - L[0]) + v * (0.0045 * a.beta * m + a.vol * 0.55 * z));
    }
    return L;
  }
  minutes(sym, hour) { // Brownian bridge inside the hour: 61 log prices
    const key = sym + hour; if (this.min.has(key)) return this.min.get(key);
    const L = this.hourly(sym, hour + 1), r = rng(`${this.seed}|${sym}|min|${hour}`), sd = ASSETS[sym].vol / 9, w = [0]; for (let i = 1; i <= 60; i++) w.push(w[i - 1] + r.normal() * sd);
    const out = w.map((x, i) => L[hour] + (L[hour + 1] - L[hour]) * i / 60 + x - w[60] * i / 60);
    if (this.min.size > 40000) this.min.clear(); this.min.set(key, out); return out;
  }
  price(sym, t) { const h = Math.floor((t - EPOCH) / 3600), m = this.minutes(sym, Math.max(0, h)), x = Math.max(0, (t - EPOCH) - h * 3600) / 60, i = Math.floor(x); return tidy(Math.exp(m[i] + (m[Math.min(60, i + 1)] - m[i]) * (x - i))); }
  /** Bars covering [from, to]; the last bar may be in progress (only data up to `now` is revealed). */
  candles(sym, tf, from, to, now = to) {
    if (!ASSETS[sym]) return []; const step = TF[tf], out = [];
    for (let t = Math.max(EPOCH, Math.floor(from / step) * step); t <= to; t += step) {
      if (t > now) break;
      const end = Math.min(t + step, now), o = this.price(sym, t); let h = o, l = o;
      for (let hr = Math.floor((t - EPOCH) / 3600); hr * 3600 + EPOCH < end; hr++) { const m = this.minutes(sym, hr); for (let i = 0; i <= 60; i++) { const mt = EPOCH + hr * 3600 + i * 60; if (mt >= t && mt <= end) { const p = tidy(Math.exp(m[i])); if (p > h) h = p; if (p < l) l = p; } } }
      const c = this.price(sym, end); h = Math.max(h, c); l = Math.min(l, c);
      const q = rng(`${this.seed}|v|${sym}|${t}|${step}`).next(), v = ASSETS[sym].depth * 2.2 * (step / 3600) / c * (0.5 + q) * (1 + Math.abs(c / o - 1) * 60) * Math.max(0.02, (end - t) / step);
      out.push({ t, o, h, l, c, v: +v.toPrecision(5) });
    }
    return out;
  }
  quote(sym, t) { const h = Math.floor((t - EPOCH) / 3600), e = envFor(sym); let liq = 1; for (const x of this.active(sym, h)) liq *= x.liq; return { price: this.price(sym, t), spreadBps: +(e.spreadBps / Math.max(liq, 0.1)).toFixed(2), depthUsd: Math.round(e.depthUsd * liq), fundingBps: 1 }; }
  news(now, days = 4) { const d1 = Math.floor((now - EPOCH) / 86400), out = []; for (let k = Math.max(0, d1 - days); k <= d1; k++) for (const e of this.dayEvents(k)) { const t = EPOCH + e.at * 3600; if (t <= now) out.push({ t, text: e.headline, sym: e.sym, label: e.label }); } return out.reverse(); }
}
