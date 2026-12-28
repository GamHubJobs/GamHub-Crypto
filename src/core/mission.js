// Mission runtime. Missions are plain data (see docs/MISSIONS.md). The runtime is deterministic given (definition, seed,
// actions), holds answers privately, and only ever exposes publicView() to the player.
import { rng } from './rng.js';
import { evaluate, compile, tpl } from './expr.js';
import { scenario } from './market.js';
import { createAccount, execute, advance, view, SimError } from './engine.js';
import { backtest, evaluateStrategy, validateStrategy } from './backtest.js';
import * as I from './indicators.js';

export const STARS = [0.6, 0.78, 0.92];
export const STAGES = { intro: 40, concept: 50, guided: 60, practice: 80, applied: 100, review: 90, special: 110, boss: 220, capstone: 320 };
export const PRACTICAL = new Set(['market', 'send', 'seed', 'sign', 'hunt', 'code', 'alloc', 'strat', 'tune', 'chart']);
const CAT = { choice: 'Decision quality', num: 'Accuracy', order: 'Accuracy', sort: 'Interpretation', sign: 'Risk management', send: 'Execution', seed: 'Execution', hunt: 'Investigation', code: 'Investigation', chart: 'Interpretation', tune: 'Risk management', alloc: 'Risk management', strat: 'Decision quality', market: 'Execution' };
export class ActionError extends Error { constructor(m) { super(m); this.code = 'BAD_ACTION'; } }
const bad = m => { throw new ActionError(m); };
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const deep = (o, v) => (typeof o === 'string' ? tpl(o, v) : Array.isArray(o) ? o.map(x => deep(x, v)) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, x]) => [k, deep(x, v)])) : o);
const WORDS = 'amber anchor basil beacon birch cabin candle canyon cedar cobalt comet coral cotton delta drift ember fable falcon fern flint forest galaxy garnet ginger glacier harbor hazel indigo island ivory jasper jungle lagoon lantern lemon lotus magnet maple marble meadow mosaic nectar nickel oasis olive onyx orbit orchid paddle pebble pepper pioneer planet prairie quartz raven ribbon river saddle saffron silver spruce summit timber topaz tulip tundra velvet violet walnut willow winter zephyr'.split(' ');

export function makeVars(def, seed) {
  const r = rng(seed + '|vars'), v = {};
  for (const [k, p] of Object.entries(def.params || {})) v[k] = Array.isArray(p) ? r.pick(p) : p && typeof p === 'object' ? r.range(p.lo, p.hi, p.step) : p;
  for (const k in v) if (typeof v[k] === 'number') v[k] = +v[k].toFixed(8);
  for (const [k, e] of Object.entries(def.derive || {})) v[k] = evaluate(e, v);
  return v;
}
/** Resolve "=expr" strings inside scenario definitions. */
const resolve = (o, v) => (typeof o === 'string' && o[0] === '=' ? evaluate(o.slice(1), v) : Array.isArray(o) ? o.map(x => resolve(x, v)) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, x]) => [k, resolve(x, v)])) : o);
const scnCache = new Map();
function getScn(rt, i, def) {
  const st = def.steps[i], raw = resolve(st.scn, rt.vars); raw.events = (raw.events || []).filter(e => e.if === undefined || (typeof e.if === 'string' ? evaluate(e.if, rt.vars) : e.if));
  const key = JSON.stringify(raw) + rt.seed + i; let x = scnCache.get(key);
  if (!x) { x = scenario(deep(raw, rt.vars), rt.seed + '|' + i); if (scnCache.size > 60) scnCache.clear(); scnCache.set(key, x); }
  return x;
}

export function start(def, seed) {
  const rt = { v: 1, mission: def.id, seed: String(seed), vars: makeVars(def, seed), i: -1, st: null, scores: [], hints: 0, status: 'active', failed: null, mkt: null, notes: [], log: [], acts: 0 };
  next(def, rt); return rt;
}
function next(def, rt) {
  do rt.i++; while (rt.i < def.steps.length && def.steps[rt.i].when && !evaluate(def.steps[rt.i].when, rt.vars));
  if (rt.i >= def.steps.length) { rt.status = 'done'; rt.st = null; return; }
  const s = def.steps[rt.i], r = rng(`${rt.seed}|step|${rt.i}`), st = rt.st = { done: false, hint: false };
  if (s.k === 'brief') st.done = true;
  if (s.k === 'choice') st.ord = r.shuffle(s.opts.map((_, i) => i));
  if (s.k === 'order' || s.k === 'sort') { st.ord = r.shuffle(s.items.map((_, i) => i)); if (s.k === 'order' && st.ord.every((x, i) => x === i)) st.ord.reverse(); }
  if (s.k === 'sign') { st.pos = 0; st.ans = []; st.ord = r.shuffle(s.reqs.map((_, i) => i)); }
  if (s.k === 'seed') { st.words = r.shuffle(WORDS).slice(0, 12); st.phase = 'store'; st.ask = r.shuffle([...Array(12).keys()]).slice(0, 3).sort((a, b) => a - b); }
  if (s.k === 'send') { const h = r.hex(40), mk = (a) => '0x' + (a.mimic ? h.slice(0, 5) + r.hex(31) + h.slice(-4) : a.ok ? h : r.hex(40)); st.addrs = s.to.map(mk); st.ord = r.shuffle(s.to.map((_, i) => i)); }
  if (s.k === 'hunt') { st.addr = {}; for (const a of new Set(s.txs.flatMap(t => [t[0], t[1]]))) st.addr[a] = '0x' + r.hex(40); st.hash = s.txs.map(() => '0x' + r.hex(64)); }
  if (s.k === 'strat') st.runs = [];
  if (s.k === 'market') { if (!s.cont) openMarket(def, rt, rt.i, s); st.evs = []; }
}
function openMarket(def, rt, i, s) {
  const x = getScn(rt, i, def), p = Object.fromEntries(Object.entries(x.series).map(([k, c]) => [k, String(c[x.warm - 1].c)]));
  const a = resolve(s.acct || {}, rt.vars), hold = Object.fromEntries(Object.entries(a.hold || {}).map(([k, q]) => [k, String(q)]));
  rt.mkt = { src: i, bar: 0, cmds: [], buys: { q: 0, c: 0 }, syms: [], slip: [], acct: createAccount({ id: 'mission', cash: String(a.cash ?? 10000), time: x.series[Object.keys(x.series)[0]][x.warm - 1].t, config: { maxLeverage: a.lev ?? 20 }, holdings: hold, prices: p }).state };
  rt.mkt.init = rt.mkt.acct;
}
const quotesAt = (x, bar) => Object.fromEntries(Object.entries(x.series).map(([k, c]) => [k, { price: c[x.warm + bar - 1].c, ...x.env[x.warm + bar - 1][k] }]));
const barAt = (x, b) => ({ time: x.series[Object.keys(x.series)[0]][x.warm + b].t, candles: Object.fromEntries(Object.entries(x.series).map(([k, c]) => [k, c[x.warm + b]])), env: x.env[x.warm + b] });
const total = x => x.n - x.warm;
const untilOf = (s, x) => Math.min(s.until ?? total(x), total(x));

export function marketMetrics(acct, x, bar) {
  const w = view(acct, quotesAt(x, bar)), S = w.stats, syms = Object.keys(x.series), hold = syms.reduce((t, k) => t + x.series[k][x.warm + bar - 1].c / x.series[k][x.warm - 1].c - 1, 0) / syms.length;
  const basket = Array.from({ length: bar + 1 }, (_, i) => syms.reduce((t, k) => t + x.series[k][x.warm + i - 1].c / x.series[k][x.warm - 1].c, 0) / syms.length);
  const last = {}, qty = {}, weight = {}; for (const k of syms) { last[k] = x.series[k][x.warm + bar - 1].c; const a = w.assets.find(z => z.asset === k); qty[k] = a ? Number(a.qty) : 0; weight[k] = a ? a.weight : 0; }
  return { ret: w.ret, pnl: w.pnl, equity: w.equity, dd: w.maxDD, fees: w.fees, funding: w.funding, trades: S.trades, wins: S.wins, risk: S.maxRisk, lev: S.maxLev, liq: S.liquidations, conc: S.maxConc, minCash: S.minCash, cash: w.equity ? w.cash / w.equity : 0, cover: S.exposed ? S.protected / S.exposed : 0, exposed: S.bars ? S.exposed / S.bars : 0, stops: S.stops, limits: S.limits, cancels: S.cancels, open: w.positions.length, orders: w.orders.length, hold, holdDD: I.maxDrawdown(basket), last, qty, weight, pf: S.grossLoss ? S.grossWin / S.grossLoss : S.grossWin ? 99 : 0 };
}
const noteFills = (rt, fills) => { for (const f of fills) if (!rt.mkt.syms.includes(f.sym)) rt.mkt.syms.push(f.sym); for (const f of fills) if (f.side === 'buy') { rt.mkt.buys.q += Number(f.qty); rt.mkt.buys.c += Number(f.qty) * Number(f.price); } };
function stepBars(rt, x, n, evs) {
  const bars = []; for (let k = 0; k < n; k++) bars.push(barAt(x, rt.mkt.bar + k));
  const r = advance(rt.mkt.acct, bars); rt.mkt.acct = r.state; rt.mkt.bar += n; noteFills(rt, r.fills); evs.push(...r.events.map(e => ({ type: e.type, text: e.text }))); return r;
}
/** Re-run the same market with altered decisions. Hypothetical by construction. */
export function counterfactuals(rt, x) {
  const run = f => { let a = rt.mkt.init; for (let b = 0; b <= rt.mkt.bar; b++) { for (const c of rt.mkt.cmds.filter(q => q.bar === b)) { const y = f(c.cmd); if (y) try { a = execute(a, y, { time: a.time, quotes: quotesAt(x, b) }).state; } catch (e) { if (!(e instanceof SimError)) throw e; } } if (b < rt.mkt.bar) a = advance(a, [barAt(x, b)]).state; } const m = marketMetrics(a, x, rt.mkt.bar); return { ret: m.ret, dd: m.dd }; };
  const half = v => (v == null || v === '' ? v : String(+(Number(v) / 2).toFixed(8))), out = [{ label: 'Your decisions', ...run(c => c) }];
  if (rt.mkt.cmds.length) {
    out.push({ label: 'Same trades at half size', ...run(c => (['cancel', 'close', 'exits'].includes(c.type) ? c : { ...c, qty: half(c.qty), usd: half(c.usd) })) });
    if (rt.mkt.cmds.some(c => c.cmd.sl || c.cmd.stop)) out.push({ label: 'Same trades without stop-losses', ...run(c => (c.type === 'stop' || c.type === 'bracket' || c.type === 'cancel' ? null : { ...c, sl: null })) });
  }
  if (!Object.keys(rt.mkt.init.cost).length) out.push({ label: 'Buying everything at the start and holding', ret: marketMetrics(rt.mkt.init, x, rt.mkt.bar).hold, dd: Math.max(0, ...Object.values(x.series).map(c => I.maxDrawdown(c.slice(x.warm - 1, x.warm + rt.mkt.bar).map(k => k.c)))) });
  out.push({ label: 'Making no decisions at all', ...run(() => null) }); return out;
}

function grade(s, rt, goals, extra) {
  const v = { ...rt.vars, ...extra }; let got = 0, w = 0;
  const items = goals.map(g => { const ok = !!evaluate(g.if, v); const gw = g.w ?? 1; w += gw; if (ok) got += gw; rt.scores.push({ i: rt.i, cat: g.cat || CAT[s.k], got: ok ? gw : 0, of: gw }); return { ok, text: tpl(g.t, v), why: tpl(ok ? g.yes || '' : g.no || g.why || '', v) }; });
  return { frac: w ? got / w : 1, items };
}
const score = (s, rt, frac) => { const of = s.w ?? 1; if (of) rt.scores.push({ i: rt.i, cat: s.cat || CAT[s.k], got: of * clamp(frac), of }); return clamp(frac); };
const tone = f => (f >= 0.85 ? 'good' : f >= 0.45 ? 'part' : 'bad');
const setVars = (rt, set) => { for (const [k, e] of Object.entries(set || {})) rt.vars[k] = evaluate(e, rt.vars); };
function finishMarket(s, rt, x) {
  const m = marketMetrics(rt.mkt.acct, x, rt.mkt.bar), B = rt.mkt.buys, vars = { m, last: m.last, opened: rt.mkt.syms.length, spent: B.c, avgPx: B.q ? B.c / B.q : 0, avgSlip: rt.mkt.slip.length ? I.mean(rt.mkt.slip) : 0 }; rt.vars.m = m;
  for (const f of s.fail || []) if (evaluate(f.if, { ...rt.vars, ...vars })) { rt.failed = tpl(f.t, rt.vars); }
  const g = grade(s, rt, s.goals || [], vars); setVars(rt, s.set);
  return { tone: rt.failed ? 'bad' : tone(g.frac), title: rt.failed || (g.frac >= 0.85 ? 'Objectives met' : 'Some objectives were missed'), items: g.items, why: tpl(s.why || '', rt.vars), metrics: m, cf: s.cont || s.until ? null : counterfactuals(rt, x) };
}

/** Apply one player action. Mutates and returns rt plus feedback. */
export function act(def, rt, a, ctx = {}) {
  if (rt.status !== 'active') bad('This attempt has already finished.');
  if (++rt.acts > 600) bad('Too many actions in one attempt.');
  const s = def.steps[rt.i], st = rt.st, v = rt.vars;
  if (a.type === 'next') { if (!st.done) bad('Complete this step first.'); const fin = rt.failed && s.k !== 'market' ? true : rt.failed; if (fin) { rt.status = 'done'; rt.st = null; } else next(def, rt); return { rt, feedback: null }; }
  if (a.type === 'hint') { if (!s.hint) bad('There is no hint for this step.'); if (!st.hint) { st.hint = true; rt.hints++; } return { rt, feedback: null }; }
  if (st.done) bad('This step is already complete.');
  const end = fb => { st.done = true; setVars(rt, s.then); if (s.failIf && evaluate(s.failIf.if, v)) { rt.failed = tpl(s.failIf.t, v); fb.tone = 'bad'; } st.fb = fb; rt.log.push({ i: rt.i, k: s.k, tone: fb.tone }); return { rt, feedback: fb }; };
  const idx = (n, len) => (Number.isInteger(n) && n >= 0 && n < len ? n : bad('Invalid selection.'));
  const set = (arr, len) => { if (!Array.isArray(arr) || arr.length > len) bad('Invalid selection.'); const u = new Set(arr.map(n => idx(n, len))); return u; };

  switch (s.k) {
    case 'choice': {
      if (s.multi) {
        const pick = new Set([...set(a.pick, s.opts.length)].map(p => st.ord[p])), good = s.opts.filter(o => o.ok).length; if (!pick.size) bad('Select at least one option.');
        let hit = 0, wrong = 0; s.opts.forEach((o, i) => { if (pick.has(i)) o.ok ? hit++ : wrong++; }); const f = clamp((hit - wrong) / good); score(s, rt, f); st.pick = [...pick];
        s.opts.forEach((o, i) => { if (pick.has(i)) setVars(rt, o.set); });
        return end({ tone: tone(f), title: f === 1 ? 'Exactly right' : `${hit} of ${good} identified${wrong ? `, ${wrong} incorrect` : ''}`, items: st.ord.map(i => ({ ok: !!s.opts[i].ok === pick.has(i), text: tpl(s.opts[i].t, v), why: tpl(s.opts[i].why || '', v) })), why: tpl(s.why || '', v) });
      }
      const i = st.ord[idx(a.pick, s.opts.length)], o = s.opts[i], best = s.opts.find(q => (q.p ?? 0) === 1); st.pick = [i]; score(s, rt, o.p ?? 0); setVars(rt, o.set);
      return end({ tone: tone(o.p ?? 0), title: o.p === 1 ? 'Sound decision' : (o.p ?? 0) >= 0.45 ? 'Partly right' : 'That had a cost', why: tpl(o.why, v), extra: tpl(s.why || '', v), better: o.p === 1 || !best ? null : { text: tpl(best.t, v), why: tpl(best.why, v) } });
    }
    case 'num': {
      const x = Number(a.value), ans = evaluate(s.ans, v), ok = Number.isFinite(x) && a.value !== '' && a.value !== null && Math.abs(x - ans) <= Math.max(Math.abs(ans) * (s.tol ?? 0.01), s.abs ?? 1e-9);
      if (a.value === '' || a.value == null || !Number.isFinite(x)) bad('Enter a number.');
      st.tries = (st.tries || 0) + 1;
      if (!ok && st.tries < 2) { st.lastWrong = x; return { rt, feedback: { retry: true, tone: 'part', title: 'Not quite. One more try for half credit.', why: s.hint ? tpl(s.hint, v) : x > ans ? 'Your value is too high.' : 'Your value is too low.' } }; }
      score(s, rt, ok ? (st.tries === 1 ? 1 : 0.5) : 0);
      return end({ tone: ok ? 'good' : 'bad', title: ok ? 'Correct' : `The answer is ${tpl(`{{${s.fmt || ''}${s.ans}}}`, v)}`, why: tpl(s.why, v) });
    }
    case 'order': {
      const p = a.order; if (!Array.isArray(p) || new Set(p).size !== s.items.length || p.length !== s.items.length) bad('Place every item.'); const seq = p.map(n => st.ord[idx(n, s.items.length)]);
      let ok = 0, n = 0; for (let i = 0; i < seq.length; i++) for (let j = i + 1; j < seq.length; j++) { n++; if (seq[i] < seq[j]) ok++; } const f = ok === n ? 1 : clamp((ok / n - 0.5) * 1.6); score(s, rt, f);
      return end({ tone: tone(f), title: f === 1 ? 'Correct sequence' : 'The sequence needs work', items: s.items.map((t, i) => ({ ok: seq[i] === i, text: `${i + 1}. ${tpl(t, v)}` })), why: tpl(s.why, v) });
    }
    case 'sort': {
      if (!Array.isArray(a.buckets) || a.buckets.length !== s.items.length) bad('Sort every item.'); let ok = 0; const items = st.ord.map((i, pos) => { const it = s.items[i], b = idx(a.buckets[pos], s.buckets.length), y = b === it.b; if (y) ok++; return { ok: y, text: `${tpl(it.t, v)}: ${s.buckets[it.b]}`, why: tpl(it.why || '', v) }; }); const f = ok / s.items.length; score(s, rt, clamp((f - 0.3) / 0.7));
      return end({ tone: tone(f), title: `${ok} of ${s.items.length} sorted correctly`, items, why: tpl(s.why || '', v) });
    }
    case 'sign': {
      if (typeof a.approve !== 'boolean') bad('Approve or reject the request.'); const q = s.reqs[st.ord[st.pos]], ok = a.approve === !!q.ok; if (a.approve) setVars(rt, q.set); st.ans.push({ ok, approve: a.approve }); st.pos++;
      const fb = { tone: ok ? 'good' : 'bad', title: ok ? (a.approve ? 'Safe to sign' : 'Correctly rejected') : a.approve ? 'You signed something harmful' : 'You rejected a legitimate request', why: tpl(q.why, v) };
      if (st.pos < s.reqs.length) { st.last = fb; return { rt, feedback: { ...fb, retry: true } }; }
      const f = st.ans.filter(q => q.ok).length / s.reqs.length; score(s, rt, clamp((f - 0.34) / 0.66)); return end({ ...fb, title: `${fb.title}. ${st.ans.filter(q => q.ok).length} of ${s.reqs.length} handled correctly.`, extra: tpl(s.why || '', v) });
    }
    case 'seed': {
      if (st.phase === 'store') { const o = s.store[idx(a.pick, s.store.length)]; st.phase = 'verify'; score({ ...s, w: 1, cat: 'Risk management' }, rt, o.p); setVars(rt, o.set); st.last = { tone: tone(o.p), title: o.p === 1 ? 'Good backup choice' : 'Risky backup choice', why: tpl(o.why, v) }; return { rt, feedback: { ...st.last, retry: true } }; }
      const w = Array.isArray(a.words) ? a.words.map(x => String(x).trim().toLowerCase()) : [], ok = st.ask.every((n, i) => w[i] === st.words[n]); score(s, rt, ok ? 1 : 0);
      return end({ tone: ok ? 'good' : 'bad', title: ok ? 'Backup verified' : 'Backup check failed', why: tpl(ok ? s.why : 'The words did not match. In real life this means the backup is unusable, and you would only find out when you need it. ' + s.why, v) });
    }
    case 'send': {
      const to = s.to[st.ord[idx(a.addr, s.to.length)]], net = s.nets[idx(a.net, s.nets.length)], fee = s.fees[idx(a.fee, s.fees.length)], amt = Number(a.amount), want = evaluate(s.amount, v), items = []; if (!(amt > 0)) bad('Enter an amount.');
      const okA = !!to.ok, okN = !!net.ok, okF = fee.p ?? 0, okQ = Math.abs(amt - want) <= want * 0.0001;
      items.push({ ok: okA, text: okA ? 'Recipient address verified' : 'Wrong recipient address', why: tpl(to.why || '', v) }, { ok: okN, text: `Network: ${net.t}`, why: tpl(net.why || '', v) }, { ok: okF >= 0.85, text: `Fee: ${tpl(fee.t, v)}`, why: tpl(fee.why || '', v) }, { ok: okQ, text: `Amount: ${amt} ${s.asset}`, why: okQ ? '' : `The request was for ${want} ${s.asset}.` });
      score(s, rt, okA && okN ? 0.6 + 0.25 * okF + (okQ ? 0.15 : 0) : 0); const lost = !okA || !okN; if (lost) setVars(rt, s.lost); st.hash = '0x' + rng(rt.seed + 'tx' + rt.i).hex(64);
      return end({ tone: lost ? 'bad' : tone(0.6 + 0.25 * okF + (okQ ? 0.15 : 0)), title: lost ? 'Funds lost. Blockchain transfers cannot be reversed.' : okF >= 0.85 ? 'Transaction confirmed' : 'Transaction sent, with a poor fee choice', items, why: tpl(s.why || '', v), tx: { hash: st.hash, status: lost ? 'Confirmed to an address you do not control' : 'Confirmed' } });
    }
    case 'hunt': {
      const keys = Object.keys(st.addr), pick = new Set((Array.isArray(a.flag) ? a.flag : bad('Flag at least one address.')).map(h => keys.find(k => st.addr[k] === h) || bad('Unknown address.'))); if (!pick.size) bad('Flag at least one address.');
      const hit = s.bad.filter(b => pick.has(b)).length, wrong = pick.size - hit, f = clamp((hit - wrong * 0.75) / s.bad.length); score(s, rt, f);
      return end({ tone: tone(f), title: `${hit} of ${s.bad.length} suspicious addresses found${wrong ? `, ${wrong} false accusation${wrong > 1 ? 's' : ''}` : ''}`, items: [...new Set([...s.bad, ...pick])].map(b => ({ ok: s.bad.includes(b) === pick.has(b), text: `${st.addr[b].slice(0, 10)}… ${s.bad.includes(b) ? 'suspicious' : 'legitimate'}`, why: tpl(s.notes?.[b] || '', v) })), why: tpl(s.why, v) });
    }
    case 'code': {
      const pick = set(a.lines, s.code.length); if (!pick.size) bad('Select at least one line.'); const badL = new Set(s.bad.map(b => b.l)), hit = [...badL].filter(l => pick.has(l)).length, wrong = pick.size - hit, f = clamp((hit - wrong * 0.5) / badL.size); score(s, rt, f);
      return end({ tone: tone(f), title: `${hit} of ${badL.size} risky lines found${wrong ? `, ${wrong} harmless line${wrong > 1 ? 's' : ''} flagged` : ''}`, items: s.bad.map(b => ({ ok: pick.has(b.l), text: `Line ${b.l + 1}: ${s.code[b.l].trim()}`, why: tpl(b.why, v) })), why: tpl(s.why || '', v) });
    }
    case 'chart': {
      const x = getScn(rt, rt.i, def), c = Object.values(x.series)[0], cv = { ...v, hi: Math.max(...c.map(k => k.h)), lo: Math.min(...c.map(k => k.l)), last: c.at(-1).c, first: c[0].c, rsi: I.rsi(c.map(k => k.c)).at(-1) }; let sum = 0;
      const items = s.asks.map((q, i) => { let ok, text; if (q.opts) { const p = idx(a.answers?.[i], q.opts.length), right = q.ans !== undefined ? evaluate(q.ans, cv) : 0; ok = p === right; text = `${tpl(q.q, cv)} ${q.opts[right]}`; } else { const n = Number(a.answers?.[i]), right = evaluate(q.ans, cv); if (!Number.isFinite(n) || a.answers?.[i] === '' || a.answers?.[i] == null) bad('Answer every question.'); ok = Math.abs(n / right - 1) <= (q.tol ?? 0.02); text = `${tpl(q.q, cv)} about ${tpl('{{$x}}', { x: +right.toPrecision(5) })}`; } if (ok) sum++; return { ok, text, why: tpl(q.why || '', cv) }; });
      const f = sum / s.asks.length; score(s, rt, f); return end({ tone: tone(f), title: `${sum} of ${s.asks.length} readings correct`, items, why: tpl(s.why || '', cv) });
    }
    case 'tune': {
      const val = {}; for (const q of s.sliders) { const n = Number(a.values?.[q.id]), lo = evaluate(q.min, v), hi = evaluate(q.max, v); if (!Number.isFinite(n) || n < lo - 1e-9 || n > hi + 1e-9) bad(`${q.label} must be between ${lo} and ${hi}.`); val[q.id] = n; }
      Object.assign(rt.vars, val); setVars(rt, s.reveal?.set); const g = grade(s, rt, s.goals, {});
      return end({ tone: tone(g.frac), title: g.frac === 1 ? 'Your settings held up' : 'Your settings had weaknesses', items: g.items, extra: tpl(s.reveal?.t || '', rt.vars), why: tpl(s.why || '', rt.vars) });
    }
    case 'alloc': {
      const W = {}; let sum = 0; for (const q of s.assets) { const n = Number(a.weights?.[q.sym] ?? 0); if (!(n >= 0 && n <= 100)) bad('Weights must be between 0 and 100.'); W[q.sym] = n; sum += n; } if (sum > 100.001) bad('Weights add up to more than 100%.');
      const cash = 100 - sum, w = { ...W, cash, max: Math.max(...Object.values(W)), n: Object.values(W).filter(q => q >= 3).length, stable: cash + s.assets.reduce((t, q) => t + (q.stable ? W[q.sym] : 0), 0), risky: s.assets.reduce((t, q) => t + (q.risky ? W[q.sym] : 0), 0) }; rt.vars.w = w; let m = null, series = null;
      if (s.scn) { openMarket(def, rt, rt.i, s); const x = getScn(rt, rt.i, def), eq0 = Number(rt.mkt.acct.start); for (const q of s.assets) if (W[q.sym] > 0 && !q.stable) { const cmd = { type: 'market', side: 'buy', sym: q.sym, usd: (eq0 * W[q.sym] / 100 * 0.998).toFixed(2) }; try { rt.mkt.acct = execute(rt.mkt.acct, cmd, { time: rt.mkt.acct.time, quotes: quotesAt(x, 0) }).state; rt.mkt.cmds.push({ bar: 0, cmd }); } catch (e) { if (!(e instanceof SimError)) throw e; } } if (s.run) { series = []; for (let b = 0; b < Math.min(s.run, total(x)); b++) { stepBars(rt, x, 1, []); series.push(+view(rt.mkt.acct, quotesAt(x, rt.mkt.bar)).equity.toFixed(2)); } } m = marketMetrics(rt.mkt.acct, x, rt.mkt.bar); rt.vars.m = m; }
      const g = grade(s, rt, s.goals, { w, m }); return end({ tone: tone(g.frac), title: g.frac === 1 ? 'Portfolio meets the brief' : 'Portfolio misses part of the brief', items: g.items, why: tpl(s.why || '', rt.vars), series, metrics: s.run ? { ret: m.ret, dd: m.dd } : null });
    }
    case 'strat': {
      const c = stratData(s, rt, def, ctx), cut = Math.floor(c.length * 0.7), str = a.strategy; const errs = validateStrategy(str); if (errs.length) bad(errs[0]); const clean = { entry: str.entry, exit: str.exit, sl: str.sl || 0, tp: str.tp || 0, size: str.size ?? 100, fee: 10, slip: 5 };
      if (a.type === 'run') { if (st.runs.length >= (s.maxRuns || 8)) bad('No practice runs left. Submit your strategy.'); const r = backtest(clean, c, { to: cut }); st.runs.push({ ret: r.m.ret, dd: r.m.maxDD, trades: r.m.trades, sharpe: r.m.sharpe }); st.draft = clean; return { rt, feedback: { retry: true, tone: 'part', title: `Practice run ${st.runs.length} of ${s.maxRuns || 8}`, why: '', bt: { m: r.m, equity: r.equity.filter((_, i) => i % Math.ceil(r.equity.length / 200) === 0) } } }; }
      const r = evaluateStrategy(clean, c), g = grade(s, rt, s.goals, { all: r.all.m, is: r.is.m, oos: r.oos.m, runs: st.runs.length, stops: clean.sl > 0 }); return end({ tone: tone(g.frac), title: 'Unseen-data result revealed', items: g.items, warnings: r.warnings, bt: { m: r.oos.m, is: r.is.m, equity: r.oos.equity.filter((_, i) => i % Math.ceil(r.oos.equity.length / 200) === 0) }, why: tpl(s.why || '', { ...v, oos: r.oos.m, is: r.is.m }) });
    }
    case 'write': { const t = String(a.text || '').trim().slice(0, 2000); if (t.length < (s.min || 40)) bad(`Write at least ${s.min || 40} characters.`); rt.notes.push({ q: tpl(s.q, v), a: t }); return end({ tone: 'good', title: 'Saved to your journal', why: tpl(s.why || 'Written reasoning is stored for your own review. It is not graded automatically.', v) }); }
    case 'market': {
      const x = getScn(rt, rt.mkt.src, def), lim = untilOf(s, x), evs = [];
      if (a.type === 'advance' || a.type === 'finish') {
        const n = a.type === 'finish' ? lim - rt.mkt.bar : clamp(Math.floor(Number(a.bars) || 1), 1, 24); stepBars(rt, x, Math.min(n, lim - rt.mkt.bar), evs); st.evs = [...st.evs, ...evs].slice(-30);
        if (rt.mkt.bar >= lim || rt.mkt.acct.stats.liquidations && s.stopOnLiq) return end({ ...finishMarket(s, rt, x), events: evs }); return { rt, feedback: evs.length ? { live: true, tone: evs.some(e => /LIQ|stop/.test(e.type + e.text)) ? 'bad' : 'good', events: evs } : null };
      }
      if (a.type === 'order') { const c = a.cmd || {}, kind = c.type === 'futures' || c.type === 'close' || c.type === 'exits' || c.type === 'margin' ? 'futures' : c.type; const allow = s.allow || ['market']; if (['transfer', 'stake', 'unstake'].includes(c.type) || (kind !== 'cancel' && !allow.includes(kind === 'bracket' ? 'stop' : kind))) bad('That order type is not available in this mission.'); if (c.sym && !x.series[c.sym]) bad('Unknown asset.'); const r = execute(rt.mkt.acct, c, { time: rt.mkt.acct.time, quotes: quotesAt(x, rt.mkt.bar) }); rt.mkt.acct = r.state; noteFills(rt, r.fills); if (r.result?.slippageBps !== undefined) rt.mkt.slip.push(r.result.slippageBps); rt.mkt.cmds.push({ bar: rt.mkt.bar, cmd: c }); st.evs = [...st.evs, ...r.events.map(e => ({ type: e.type, text: e.text }))].slice(-30); return { rt, feedback: { live: true, tone: 'good', title: 'Order accepted', events: r.events, fills: r.fills } }; }
      return bad('Unknown action.');
    }
    default: return bad('Unknown step.');
  }
}
function stratData(s, rt, def, ctx) { if (s.hist) { const c = ctx.hist?.(s.hist[0], s.hist[1]); if (!c) bad('Historical data is unavailable.'); return c; } const x = getScn(rt, rt.i, def); return Object.values(x.series)[0]; }

/** What the player may see: never answers, future bars, seeds or scoring internals. */
export function publicView(def, rt, ctx = {}) {
  const base = { mission: def.id, title: def.title, i: rt.i, of: def.steps.length, status: rt.status, hints: rt.hints, failed: rt.failed, acts: rt.acts };
  if (rt.status !== 'active') return base; const s = def.steps[rt.i], st = rt.st, v = rt.vars, T = o => deep(o, v);
  const p = { k: s.k, t: T(s.t), q: T(s.q), body: T(s.body), ev: T(s.ev), done: st.done, hasHint: !!s.hint, hint: st.hint ? T(s.hint) : null, fb: st.fb || null };
  switch (s.k) {
    case 'choice': p.multi = !!s.multi; p.opts = st.ord.map(i => T(s.opts[i].t)); p.picked = st.pick?.map(i => st.ord.indexOf(i)); break;
    case 'num': p.unit = s.unit; p.tries = st.tries || 0; break;
    case 'order': p.items = st.ord.map(i => T(s.items[i])); break;
    case 'sort': p.buckets = s.buckets; p.items = st.ord.map(i => T(s.items[i].t)); break;
    case 'sign': { const q = s.reqs[st.ord[Math.min(st.pos, s.reqs.length - 1)]]; p.req = T({ app: q.app, url: q.url, method: q.method, rows: q.rows }); p.pos = st.pos; p.n = s.reqs.length; p.last = st.last; break; }
    case 'seed': p.phase = st.phase; p.words = st.phase === 'store' ? st.words : null; p.store = s.store.map(o => T(o.t)); p.ask = st.ask.map(n => n + 1); p.last = st.last; break;
    case 'send': Object.assign(p, { asset: s.asset, to: st.ord.map(i => ({ addr: st.addrs[i], src: T(s.to[i].t) })), nets: s.nets.map(n => T(n.t)), fees: s.fees.map(f => T(f.t)), real: s.showReal === false ? null : st.addrs[s.to.findIndex(q => q.ok)] }); break;
    case 'hunt': p.txs = s.txs.map((t, i) => ({ hash: st.hash[i], from: st.addr[t[0]], to: st.addr[t[1]], amount: tpl(String(t[2]), v), asset: t[3], ago: t[4], note: T(t[5] || '') })); p.labels = Object.fromEntries(Object.entries(s.labels || {}).map(([k, l]) => [st.addr[k], T(l)])); break;
    case 'code': p.code = s.code; break;
    case 'chart': { const x = getScn(rt, rt.i, def); p.candles = Object.values(x.series)[0]; p.sym = Object.keys(x.series)[0]; p.ind = s.ind || []; p.asks = s.asks.map(q => ({ q: T(q.q), opts: q.opts || null })); break; }
    case 'tune': p.sliders = s.sliders.map(q => ({ ...q, min: evaluate(q.min, v), max: evaluate(q.max, v), init: evaluate(q.init ?? q.min, v) })); p.out = s.out; p.vars = Object.fromEntries(Object.entries(v).filter(([k, x]) => (typeof x === 'number' || typeof x === 'string') && !(s.hide || []).includes(k))); p.goals = s.goals.filter(g => !g.secret).map(g => T(g.t)); break;
    case 'alloc': p.assets = T(s.assets); p.goals = s.goals.filter(g => !g.secret).map(g => T(g.t)); p.capital = resolve(s.acct?.cash ?? 10000, v); break;
    case 'strat': { const c = stratData(s, rt, def, ctx), cut = Math.floor(c.length * 0.7); p.candles = c.slice(0, cut).filter((_, i) => cut < 500 || i % Math.ceil(cut / 500) === 0); p.sym = s.hist ? s.hist[1] : Object.keys(getScn(rt, rt.i, def).series)[0]; p.runs = st.runs; p.maxRuns = s.maxRuns || 8; p.draft = st.draft || s.draft || null; p.goals = s.goals.filter(g => !g.secret).map(g => T(g.t)); p.mode = s.hist ? 'historical' : 'synthetic'; break; }
    case 'write': p.min = s.min || 40; break;
    case 'market': { const x = getScn(rt, rt.mkt.src, def), b = rt.mkt.bar; Object.assign(p, { syms: Object.keys(x.series), series: Object.fromEntries(Object.entries(x.series).map(([k, c]) => [k, c.slice(0, x.warm + b)])), quotes: quotesAt(x, b), account: view(rt.mkt.acct, quotesAt(x, b)), bar: b, bars: untilOf(s, x), tf: x.tf, allow: s.allow || ['market'], news: x.news.filter(n => n.bar - x.warm < b || (n.bar - x.warm <= 0)).map(n => ({ text: n.text, src: n.src, kind: n.kind, bar: n.bar - x.warm })), goals: (s.goals || []).filter(g => !g.secret).map(g => T(g.t)), limits: (s.fail || []).map(f => T(f.t)), evs: st.evs, mode: 'scenario' }); break; }
  }
  return { ...base, step: p };
}

export function result(def, rt) {
  const cats = {}; let got = 0, of = 0; for (const s of rt.scores) { const c = (cats[s.cat] ||= { got: 0, of: 0 }); c.got += s.got; c.of += s.of; got += s.got; of += s.of; }
  const pct = of ? got / of : 1, th = def.stars || STARS; let stars = rt.failed ? 0 : th.filter(t => pct >= t - 1e-9).length; const capped = stars === 3 && rt.hints > 0; if (capped) stars = 2;
  return { mission: def.id, score: +pct.toFixed(4), stars, passed: stars > 0, hints: rt.hints, independent: rt.hints === 0, failed: rt.failed, capped, cats: Object.entries(cats).map(([name, c]) => ({ name, pct: +(c.got / c.of).toFixed(4), weight: +(c.of / of).toFixed(4) })), thresholds: th, recap: tpl(def.recap || '', rt.vars), weak: rt.log.filter(l => l.tone !== 'good').map(l => ({ i: l.i, title: tpl(def.steps[l.i].t || def.steps[l.i].q || '', rt.vars) })) };
}
export const xpFor = (def, stars) => (stars ? Math.round((def.xp || STAGES[def.stage] || 50) * [0, 0.6, 0.8, 1][stars]) : 0);

/** Structural validation for authored or admin-submitted missions. */
export function validateMission(def) {
  const e = [], need = (c, m) => { if (!c) e.push(m); }, ex = (x, w) => { if (x !== undefined && typeof x === 'string') try { compile(x); } catch (q) { e.push(`${w}: ${q.message}`); } };
  need(def && typeof def === 'object' && JSON.stringify(def).length < 60000, 'Mission must be an object under 60 KB'); if (e.length) return e;
  need(/^[a-z0-9-]{3,24}$/.test(def.id || ''), 'Invalid id'); for (const k of ['title', 'desc', 'stage']) need(typeof def[k] === 'string' && def[k], `Missing ${k}`); need(STAGES[def.stage], 'Unknown stage'); need(Number.isInteger(def.world) && Number.isInteger(def.level), 'world and level must be integers'); need(def.difficulty >= 1 && def.difficulty <= 5, 'difficulty 1-5');
  for (const k of ['objectives', 'skills', 'requires', 'steps']) need(Array.isArray(def[k]), `${k} must be a list`); if (e.length) return e; need(def.objectives.length && def.skills.length && def.steps.length, 'objectives, skills and steps cannot be empty'); for (const [k, x] of Object.entries(def.derive || {})) ex(x, `derive.${k}`);
  def.steps.forEach((s, i) => { const w = `step ${i + 1}`; need(s.k === 'brief' || s.k === 'write' || CAT[s.k], `${w}: unknown kind ${s.k}`); ex(s.when, w); ex(s.ans, w); for (const g of s.goals || []) { ex(g.if, w); need(g.t, `${w}: goal text missing`); } for (const f of s.fail || []) ex(f.if, w); if (s.k === 'choice') { need(Array.isArray(s.opts) && s.opts.length >= 2, `${w}: needs options`); need(s.multi ? s.opts?.some(o => o.ok) : s.opts?.some(o => o.p === 1), `${w}: needs a correct option`); if (!s.multi) need(s.opts?.every(o => o.why), `${w}: every option needs a consequence`); } if (['market', 'alloc', 'strat', 'tune'].includes(s.k)) need(s.goals?.length || s.k === 'market', `${w}: needs goals`); });
  if (!e.length) for (const seed of ['a', 'b', 'c']) try { publicView(def, start(def, seed), { hist: () => null }); } catch (q) { if (q.message !== 'Historical data is unavailable.') e.push('Runtime: ' + q.message); }
  return e;
}
