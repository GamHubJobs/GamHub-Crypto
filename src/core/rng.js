// Deterministic randomness. Same seed string => same scenario, on every platform.
export function hash32(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}
export function rng(seed) {
  let a = hash32(String(seed)), b = hash32(seed + '|b'), c = hash32(seed + '|c'), e = 1;
  const next = () => {                         // sfc32
    const t = (((a + b) | 0) + e) | 0; e = (e + 1) | 0;
    a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) next();
  const r = {
    next,
    normal() { let u = 0; while (u === 0) u = next(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next()); },
    range: (lo, hi, step = 0) => { const v = lo + next() * (hi - lo); return step ? Math.min(hi, lo + Math.round((v - lo) / step) * step) : v; },
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: arr => arr[Math.floor(next() * arr.length)],
    shuffle: arr => { const x = [...arr]; for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; },
    hex: n => { let o = ''; while (o.length < n) o += Math.floor(next() * 16).toString(16); return o; },
  };
  return r;
}
