// Automated players used to prove that every mission is winnable and that carelessness is not rewarded.
import fs from 'node:fs'; import { act, start, result, publicView } from '../../src/core/mission.js'; import { evaluate } from '../../src/core/expr.js'; import { rng } from '../../src/core/rng.js';
const files = {}; export const hist = (set, sym) => (files[set] ||= JSON.parse(fs.readFileSync(new URL(`../../data/historical/${set}.json`, import.meta.url)))).series[sym].map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }));
const ctx = { hist };
export function solve(def, seed, mode = 'best', onView = null) {
  let rt = start(def, seed); const best = mode === 'best', log = [], r = rng(seed + mode); const go = a => { const x = act(def, rt, a, ctx); rt = JSON.parse(JSON.stringify(x.rt)); return x.feedback; };
  for (let guard = 0; rt.status === 'active' && guard < 80; guard++) {
    const s = def.steps[rt.i], st = rt.st, v = rt.vars; const pv = publicView(def, rt, ctx); if (onView && !st.done) onView(pv, s, rt); let fb = null;
    if (!st.done) switch (s.k) {
      case 'choice': if (s.multi) fb = go({ pick: st.ord.map((o, i) => [o, i]).filter(([o]) => !!s.opts[o].ok === best).map(x => x[1]) }); else { const p = s.opts.map(o => o.p ?? 0), t = best ? Math.max(...p) : Math.min(...p); fb = go({ pick: st.ord.indexOf(p.indexOf(t)) }); } break;
      case 'num': fb = go({ value: best ? evaluate(s.ans, v) : -12345 }); if (!best) fb = go({ value: -12345 }); break;
      case 'order': { const o = s.items.map((_, i) => st.ord.indexOf(i)); fb = go({ order: best ? o : o.reverse() }); break; }
      case 'sort': fb = go({ buckets: st.ord.map(i => (best ? s.items[i].b : (s.items[i].b + 1) % s.buckets.length)) }); break;
      case 'sign': while (!rt.st.done) fb = go({ approve: !!s.reqs[rt.st.ord[rt.st.pos]].ok === best }); break;
      case 'seed': go({ pick: s.store.findIndex(o => (best ? o.p === 1 : o.p === 0)) }); fb = go({ words: rt.st.ask.map(n => (best ? rt.st.words[n] : 'x')) }); break;
      case 'send': { const f = s.fees.map(x => x.p ?? 0); fb = go({ addr: st.ord.indexOf(s.to.findIndex(x => !!x.ok === best)), net: s.nets.findIndex(n => !!n.ok === best), fee: f.indexOf(best ? Math.max(...f) : Math.min(...f)), amount: evaluate(s.amount, v) }); break; }
      case 'hunt': fb = go({ flag: Object.keys(st.addr).filter(a => s.bad.includes(a) === best).map(a => st.addr[a]) }); break;
      case 'code': fb = go({ lines: best ? s.bad.map(b => b.l) : [0] }); break;
      case 'chart': { const c = publicView(def, rt, ctx).step.candles, cv = { ...v, hi: Math.max(...c.map(k => k.h)), lo: Math.min(...c.map(k => k.l)), last: c.at(-1).c, first: c[0].c }; fb = go({ answers: s.asks.map(q => (q.opts ? (best ? evaluate(q.ans, cv) : (evaluate(q.ans, cv) + 1) % q.opts.length) : best ? evaluate(q.ans, cv) : 1)) }); break; }
      case 'tune': fb = go({ values: Object.fromEntries(s.sliders.map(q => [q.id, best ? evaluate(s.demo[q.id], v) : evaluate(q.max, v)])) }); break;
      case 'alloc': fb = go({ weights: best ? s.demo : { [s.assets.find(a => a.risky)?.sym || 'BTC']: 100 } }); break;
      case 'strat': fb = go({ type: 'submit', strategy: best ? s.demo : { entry: [['close', '>', 1e9]], exit: [['close', '<', 1]] } }); break;
      case 'write': fb = go({ text: 'I planned the risk before the entry and followed the plan as written. '.repeat(3) }); break;
      case 'market': {
        const cmds = best ? (s.demo || []) : []; let done = false; const base = rt.mkt.bar;
        if (!best) { const p = publicView(def, rt, ctx).step, sym = r.pick(p.syms), fut = p.allow.includes('futures'); const usd = p.account.cash * 0.95; if (usd > 10) try { go({ type: 'order', cmd: fut ? { type: 'futures', orderType: 'market', side: 'long', sym, usd: (usd * 3).toFixed(2), leverage: 5 } : p.allow.includes('market') ? { type: 'market', side: 'buy', sym, usd: usd.toFixed(2) } : { type: 'limit', side: 'buy', sym, usd: usd.toFixed(2), price: (p.quotes[sym].price * 1.01).toFixed(6) } }); } catch { /* unaffordable */ } }
        while (!rt.st?.done) {
          const p = publicView(def, rt, ctx).step, at = rt.mkt.bar;
          for (const c of cmds.filter(c => c.at === at)) { const q = c.do, last = p.quotes[q.sym].price, a = p.account, xv = { ...v, last, eq: a.equity }; for (const k in p.quotes) { const h = a.assets.find(z => z.asset === k); xv['w' + k] = h ? h.weight : 0; xv['q' + k] = h ? Number(h.qty) : 0; } const cmd = { ...q }; for (const k of ['usd', 'qty', 'sl', 'tp', 'price', 'stop']) if (q[k]) cmd[k] = evaluate(q[k], xv).toFixed(8); try { go({ type: 'order', cmd }); } catch (e) { log.push(`${def.id} bar ${at}: ${e.message}`); } }
          const nextAt = Math.min(...cmds.filter(c => c.at > at).map(c => c.at)); fb = go(Number.isFinite(nextAt) ? { type: 'advance', bars: Math.min(24, nextAt - at) } : { type: 'finish' });
        }
      }
    }
    if (fb && best && fb.tone !== 'good') log.push(`${def.id} step ${rt.i + 1} ${s.k}: ${fb.title} | ${(fb.items || []).filter(i => !i.ok).map(i => i.text + ' ' + (i.why || '')).join('; ')} ${JSON.stringify(fb.metrics ? { ret: fb.metrics.ret, dd: fb.metrics.dd } : '')}`);
    go({ type: 'next' });
  }
  return { r: result(def, rt), log, rt };
}
