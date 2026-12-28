// Analytics on plain numbers (charts and research only, never balances). Undefined warm-up values are null.
export const sma = (x, n) => { let t = 0; return x.map((v, i) => { t += v; if (i >= n) t -= x[i - n]; return i >= n - 1 ? t / n : null; }); };
export function ema(x, n) { const k = 2 / (n + 1), out = []; let e = null, t = 0; x.forEach((v, i) => { if (e === null) { t += v; if (i === n - 1) e = t / n; } else e = v * k + e * (1 - k); out.push(e); }); return out; }
export function rsi(x, n = 14) { // Wilder smoothing
  const out = [null]; let g = 0, l = 0;
  for (let i = 1; i < x.length; i++) {
    const c = x[i] - x[i - 1], up = Math.max(c, 0), dn = Math.max(-c, 0);
    if (i <= n) { g += up / n; l += dn / n; } else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n; }
    out.push(i < n ? null : l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l));
  }
  return out;
}
export function macd(x, f = 12, sl = 26, sig = 9) {
  const a = ema(x, f), b = ema(x, sl), line = x.map((_, i) => (b[i] === null ? null : a[i] - b[i])), from = line.findIndex(v => v !== null);
  const sg = from < 0 ? [] : ema(line.slice(from), sig), signal = x.map((_, i) => (from >= 0 && i >= from ? sg[i - from] : null));
  return { line, signal, hist: line.map((v, i) => (signal[i] === null ? null : v - signal[i])) };
}
export function atr(c, n = 14) { const tr = c.map((k, i) => (i ? Math.max(k.h - k.l, Math.abs(k.h - c[i - 1].c), Math.abs(k.l - c[i - 1].c)) : k.h - k.l)); let a = null; return tr.map((v, i) => { if (i === n - 1) a = tr.slice(0, n).reduce((p, q) => p + q) / n; else if (i >= n) a = (a * (n - 1) + v) / n; return a; }); }
export const highest = (x, n) => x.map((_, i) => (i >= n ? Math.max(...x.slice(i - n, i)) : null)); // prior n bars, excludes current
export const lowest = (x, n) => x.map((_, i) => (i >= n ? Math.min(...x.slice(i - n, i)) : null));

export const returns = x => x.slice(1).map((v, i) => v / x[i] - 1);
export const mean = x => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : 0);
export const stdev = x => { if (x.length < 2) return 0; const m = mean(x); return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1)); };
export function maxDrawdown(x) { let p = -Infinity, m = 0; for (const v of x) { p = Math.max(p, v); if (p > 0) m = Math.max(m, 1 - v / p); } return m; }
export const sharpe = (x, perYear) => { const r = returns(x), sd = stdev(r); return sd ? mean(r) / sd * Math.sqrt(perYear) : 0; };
export function sortino(x, perYear) { const r = returns(x), dn = Math.sqrt(mean(r.map(v => Math.min(v, 0) ** 2))); return dn ? mean(r) / dn * Math.sqrt(perYear) : 0; }
export function correlation(a, b) { const n = Math.min(a.length, b.length), x = a.slice(-n), y = b.slice(-n), mx = mean(x), my = mean(y); let p = 0, q = 0, r = 0; for (let i = 0; i < n; i++) { p += (x[i] - mx) * (y[i] - my); q += (x[i] - mx) ** 2; r += (y[i] - my) ** 2; } return q && r ? p / Math.sqrt(q * r) : 0; }
