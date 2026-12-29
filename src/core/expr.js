// Small safe expression language used by data-driven missions and scoring rules. No access to JS globals.
const FN = {
  min: Math.min, max: Math.max, abs: Math.abs, sqrt: Math.sqrt, floor: Math.floor, ceil: Math.ceil, pow: Math.pow, log: Math.log,
  round: (x, p = 0) => Math.round(x * 10 ** p) / 10 ** p, if: (c, a, b) => (c ? a : b),
};
const cache = new Map();
function tokenize(src) {
  const out = [], re = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z_][\w.]*)|'([^']*)'|(<=|>=|==|!=|&&|\|\||[-+*/%()<>,!]))/y;
  let last = 0, m;
  while (last < src.length && (re.lastIndex = last, m = re.exec(src))) {
    last = re.lastIndex;
    out.push(m[1] !== undefined ? { n: +m[1] } : m[2] !== undefined ? { id: m[2] } : m[3] !== undefined ? { str: m[3] } : { op: m[4] });
  }
  if (src.slice(last).trim()) throw new SyntaxError(`Bad expression near "${src.slice(last, last + 12)}" in "${src}"`);
  return out;
}
const PREC = [['||'], ['&&'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']];
const OPS = {
  '||': (a, b) => a || b, '&&': (a, b) => a && b, '==': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '>': (a, b) => a > b,
  '<=': (a, b) => a <= b, '>=': (a, b) => a >= b, '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => a / b, '%': (a, b) => a % b,
};
export function compile(src) {
  src = String(src);
  if (cache.has(src)) return cache.get(src);
  const t = tokenize(src); let i = 0;
  const eat = op => { if (t[i]?.op !== op) throw new SyntaxError(`Expected "${op}" in "${src}"`); i++; };
  const bin = lvl => {
    if (lvl === PREC.length) return unary();
    let l = bin(lvl + 1);
    while (PREC[lvl].includes(t[i]?.op)) { const f = OPS[t[i++].op], a = l, b = bin(lvl + 1); l = v => f(a(v), b(v)); }
    return l;
  };
  const unary = () => {
    if (t[i]?.op === '-') { i++; const u = unary(); return v => -u(v); }
    if (t[i]?.op === '!') { i++; const u = unary(); return v => !u(v); }
    const k = t[i++];
    if (!k) throw new SyntaxError(`Unexpected end of "${src}"`);
    if (k.n !== undefined) return () => k.n;
    if (k.str !== undefined) return () => k.str;
    if (k.op === '(') { const e = bin(0); eat(')'); return e; }
    if (k.id === 'true') return () => true;
    if (k.id === 'false') return () => false;
    if (k.id) {
      if (t[i]?.op === '(') {
        if (!Object.hasOwn(FN, k.id)) throw new SyntaxError(`Unknown function ${k.id}`);
        i++; const args = [];
        if (t[i]?.op !== ')') { do args.push(bin(0)); while (t[i]?.op === ',' && ++i); }
        eat(')'); const f = FN[k.id]; return v => f(...args.map(a => a(v)));
      }
      const path = k.id.split('.');
      return v => { let o = v; for (const p of path) o = o != null && typeof o === 'object' && Object.hasOwn(o, p) ? o[p] : undefined; return o === undefined ? 0 : o; };
    }
    throw new SyntaxError(`Unexpected token in "${src}"`);
  };
  const root = bin(0);
  if (i < t.length) throw new SyntaxError(`Trailing input in "${src}"`);
  if (cache.size > 5000) cache.clear();
  cache.set(src, root);
  return root;
}
export const evaluate = (src, vars) => (typeof src === 'number' || typeof src === 'boolean' ? src : compile(src)(vars));

const fmtNum = n => (Math.abs(n) >= 1000 ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(+n.toFixed(n !== 0 && Math.abs(n) < 1 ? 6 : 4)));
/** "Risk {{entry - stop}} per coin" -> values substituted. {{$x}} formats as dollars, {{%x}} as percent. */
export function tpl(text, vars) {
  return typeof text !== 'string' || !text.includes('{{') ? text : text.replace(/\{\{([$%]?)(.+?)\}\}/g, (_, f, e) => {
    const v = evaluate(e, vars);
    if (typeof v !== 'number') return String(v);
    if (f === '$') return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: Math.abs(v) < 1000 && v % 1 ? 2 : 0, maximumFractionDigits: Math.abs(v) < 1 ? 6 : 2 });
    if (f === '%') return +(v * 100).toFixed(2) + '%';
    return fmtNum(v);
  });
}
