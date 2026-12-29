// Fixed-point decimal arithmetic on BigInt, 8 decimal places. All ledger money and quantities use this;
// floats are only allowed in analytics (indicators, metrics, charts), never in balances.
export const SCALE = 8;
export const ONE = 10n ** 8n;

export function d(v) {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new RangeError('Not a finite number');
    v = Math.abs(v) < 1e21 ? v.toFixed(SCALE) : String(v);
  }
  const m = /^([+-]?)(\d{1,24})(?:\.(\d*))?$/.exec(String(v).trim());
  if (!m) throw new RangeError('Invalid decimal: ' + String(v).slice(0, 40));
  const n = BigInt(m[2]) * ONE + BigInt((m[3] || '').slice(0, SCALE).padEnd(SCALE, '0'));
  return m[1] === '-' ? -n : n;
}
/** Canonical string without trailing zeros. */
export function s(n) {
  const neg = n < 0n; if (neg) n = -n;
  const f = (n % ONE).toString().padStart(SCALE, '0').replace(/0+$/, '');
  return (neg ? '-' : '') + (n / ONE) + (f ? '.' + f : '');
}
export const num = n => Number(typeof n === 'bigint' ? s(n) : n);
const divRound = (a, b, mode) => {            // truncated division then adjust; b > 0
  if (b < 0n) { a = -a; b = -b; }
  const q = a / b, r = a % b;
  if (r === 0n || mode === 'down') return q;  // toward zero
  const sign = a < 0n ? -1n : 1n;
  if (mode === 'up') return q + sign;         // away from zero (fees)
  const twice = (r < 0n ? -r : r) * 2n;       // half-even
  return twice > b || (twice === b && q % 2n !== 0n) ? q + sign : q;
};
export const mul = (a, b, mode = 'even') => divRound(a * b, ONE, mode);
export const div = (a, b, mode = 'even') => { if (b === 0n) throw new RangeError('Division by zero'); return divRound(a * ONE, b, mode); };
export const bps = (a, n, mode = 'even') => divRound(a * BigInt(Math.round(n * 1000)), 10000n * 1000n, mode);
export const min = (a, b) => (a < b ? a : b);
export const max = (a, b) => (a > b ? a : b);
export const abs = a => (a < 0n ? -a : a);
