// Plays missions through the real interface in a browser. The private definition and saved state are read only to
// choose answers; every action is a click or a keystroke.
import { evaluate } from '../../src/core/expr.js';
const split = o => (typeof o === 'number' ? ['num', String(o)] : o.split(':'));
export function uiPlayer(p, { pool, defs, userId }) {
  const main = '#main ', click = (s, o) => p.click(main + s, o), rt = async id => (await pool.query("select state from crypto_sim.mission_attempts where user_id=$1 and mission_id=$2 and status='active' order by started_at desc limit 1", [userId, id])).rows[0]?.state.rt;
  /** Wait until the server has answered the last action and the page has redrawn. */
  const settle = async (f) => { const r = p.waitForResponse(x => x.url().endsWith('/api/rpc') && /mission\.act/.test(x.request().postData() || '')); await f(); const x = await r; if (!x.ok()) throw new Error('mission.act ' + x.status() + ' ' + await x.text()); await p.waitForTimeout(30); };
  const range = (s, v) => p.locator(main + s).evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, String(v));
  const rules = async r => { for (const k of ['entry', 'exit']) { for (let g = 0; g < 8; g++) { const n = await p.locator(`${main}[data-rule=${k}]`).count(); if (n === r[k].length) break; await p.locator(n < r[k].length ? `${main}[data-add=${k}]` : `${main}[data-del="${k}:${n - 1}"]`).click(); } for (const [i, x] of r[k].entries()) { const [a, an] = split(x[0]), [b, bn] = split(x[2]); await p.selectOption(`${main}[name=${k}${i}a]`, a); if (an) await p.fill(`${main}[name=${k}${i}an]`, an); await p.selectOption(`${main}[name=${k}${i}o]`, x[1]); await p.selectOption(`${main}[name=${k}${i}b]`, b); if (bn) await p.fill(`${main}[name=${k}${i}bn]`, bn); } } for (const k of ['sl', 'tp', 'size']) await p.fill(`${main}#rf [name=${k}]`, r[k] === undefined ? (k === 'size' ? '100' : '') : String(r[k])); };
  const order = async (cmd) => {
    const T = main + '#tk '; if (cmd.type === 'close') { await click(`#hold [data-d=close][data-sym=${cmd.sym}]`); await p.fill('dialog[open] [name=n]', String(cmd.fraction)); return settle(() => p.click('dialog[open] .btn:not(.ghost)')); } if (cmd.type === 'exits') { await click(`#hold [data-d=exits][data-sym=${cmd.sym}]`); await p.fill('dialog[open] [name=sl]', cmd.sl || ''); if (cmd.tp) await p.fill('dialog[open] [name=tp]', cmd.tp); return settle(() => p.click('dialog[open] .btn:not(.ghost)')); }
    if (await p.locator(`${main}[data-a=sym][data-v=${cmd.sym}]`).count()) await click(`[data-a=sym][data-v=${cmd.sym}]`); const fut = cmd.type === 'futures', t = fut ? cmd.orderType : cmd.type, side = ['buy', 'long'].includes(cmd.side) ? 'buy' : 'sell';
    for (const [k, v] of [['mkt', fut ? 'futures' : 'spot'], ['side', side], ['type', t]]) { const b = p.locator(`${T}[data-t=${k}][data-v=${v}]`); if (await b.count()) await b.click(); } const unit = p.locator(`${T}[data-t=unit]`), isUsd = async () => (await unit.count()) && /USD/.test(await unit.innerText()); if ((await unit.count()) && (await isUsd()) !== !!cmd.usd) await unit.click();
    await p.fill(T + '#tk-amt', cmd.usd || cmd.qty); for (const k of ['price', 'stop', 'sl', 'tp']) if (cmd[k]) await p.fill(`${T}#tk-${k}`, cmd[k]); if (fut) await range(`#tk [data-k=lev]`, cmd.leverage); await settle(() => p.click(T + 'button.btn.wide'));
  };
  async function step(def, r) {
    const s = def.steps[r.i], st = r.st, v = r.vars, submit = () => settle(() => click('[data-a=submit]')), pick = i => click(`[data-a=pick][data-i="${i}"]`);
    switch (s.k) {
      case 'choice': if (s.multi) { for (const [i, o] of st.ord.entries()) if (s.opts[o].ok) await pick(i); } else { const z = s.opts.map(o => o.p ?? 0); await pick(st.ord.indexOf(z.indexOf(Math.max(...z)))); } return submit();
      case 'num': await p.fill(main + '#numv', String(evaluate(s.ans, v))); return settle(() => click('[data-a=num] button'));
      case 'order': { const cur = [...st.ord]; for (let i = 0; i < cur.length; i++) for (let j = cur.indexOf(i); j > i; j--) { await click(`[data-a=mv][data-i="${j}"][data-d="-1"]`); [cur[j - 1], cur[j]] = [cur[j], cur[j - 1]]; } return submit(); }
      case 'sort': for (const [i, o] of st.ord.entries()) await click(`[data-a=bk][data-i="${i}"][data-k="${s.items[o].b}"]`); return submit();
      case 'sign': return settle(() => click(`[data-a=sign][data-v="${s.reqs[st.ord[st.pos]].ok ? 1 : 0}"]`));
      case 'seed': if (st.ask && await p.locator(main + '[data-a=words]').count()) { for (const n of st.ask) await p.fill(`${main}[name=w${n + 1}]`, st.words[n]); return settle(() => click('[data-a=words] button')); } await pick(s.store.findIndex(o => o.p === 1)); return submit();
      case 'send': { const f = s.fees.map(x => x.p ?? 0); await p.check(`${main}[name=addr][value="${st.ord.indexOf(s.to.findIndex(x => x.ok))}"]`); await p.selectOption(main + '[name=net]', String(s.nets.findIndex(n => n.ok))); await p.selectOption(main + '[name=fee]', String(f.indexOf(Math.max(...f)))); await p.fill(main + '[name=amount]', String(evaluate(s.amount, v))); await click('[data-a=send] button.btn'); return settle(() => p.click('dialog[open] .btn:not(.ghost)')); }
      case 'hunt': for (const b of s.bad) await p.locator(`${main}[data-a=flag][data-x="${st.addr[b]}"]`).first().click(); return submit();
      case 'code': for (const b of s.bad) await click(`[data-a=line][data-i="${b.l}"]`); return submit();
      case 'chart': { const c = st.candles || await p.evaluate(() => window.__candles), cv = { ...v, hi: Math.max(...c.map(k => k.h)), lo: Math.min(...c.map(k => k.l)), last: c.at(-1).c, first: c[0].c }; for (const [i, q] of s.asks.entries()) { const a = String(evaluate(q.ans, cv)); if (q.opts) await p.selectOption(`${main}[name=a${i}]`, a); else await p.fill(`${main}[name=a${i}]`, a); } return settle(() => click('[data-a=chartq] button')); }
      case 'tune': for (const q of s.sliders) await range(`[data-a=sl][data-id=${q.id}]`, evaluate(s.demo[q.id], v)); return submit();
      case 'alloc': for (const [k, x] of Object.entries(s.demo)) await range(`[data-a=wt][data-id=${k}]`, x); return submit();
      case 'strat': await rules(s.demo); if (st.runs?.length === 0 || !st.runs) { await settle(() => click('[data-a=run]')); await rules(s.demo); } return settle(() => click('[data-a=strat]'));
      case 'write': await p.fill(main + '#wr', 'I planned the risk before the entry and followed the plan as written. '.repeat(3)); return settle(() => click('[data-a=write] button'));
      case 'market': {
        for (const c of s.demo || []) { for (let g = 0; g < 200; g++) { const now = await rt(def.id); if (now.st?.done || now.mkt.bar >= c.at) break; const n = [24, 12, 6, 4, 1].find(k => k <= c.at - now.mkt.bar); const b = p.locator(`${main}[data-a=adv]`), have = (await b.evaluateAll(l => l.map(e => +e.dataset.n))).filter(k => k <= c.at - now.mkt.bar); await settle(() => click(`[data-a=adv][data-n="${Math.max(...have) || n}"]`)); }
          const now = await rt(def.id); if (now.st?.done) break; const q = c.do, pv = await view(def.id), last = pv.quotes[q.sym].price, xv = { ...v, last, eq: pv.account.equity }; for (const k in pv.quotes) { const h = pv.account.assets.find(z => z.asset === k); xv['w' + k] = h ? h.weight : 0; xv['q' + k] = h ? Number(h.qty) : 0; } const cmd = { ...q }; for (const k of ['usd', 'qty', 'sl', 'tp', 'price', 'stop']) if (q[k]) cmd[k] = String(+evaluate(q[k], xv).toFixed(k === 'usd' ? 2 : 6)); await order(cmd); }
        const now = await rt(def.id); if (now.st?.done) return; const a = (await view(def.id)).account; if (!a.orders.length && !a.positions.length && !a.assets.length) { await click('[data-a=fin]'); return settle(() => p.click('dialog[open] .btn:not(.ghost)')); } return settle(() => click('[data-a=fin]'));
      }
    }
    throw new Error('No interface driver for step ' + s.k);
  }
  const seen = {}; p.on('response', r => { if (r.url().endsWith('/api/rpc') && /mission\.(start|act)/.test(r.request().postData() || '')) seen.reading = r.json().then(j => { if (j?.data?.view) seen.view = j.data.view.step; }, () => {}); });
  /** What the last mission reply showed. Waits for that reply to be read, so a decision never uses an older account. */
  const view = async () => { await seen.reading; return seen.view; };
  /** Open a mission and play it to the result screen. Returns the result text. */
  return async function play(id, { context, onStep } = {}) {
    const def = defs.find(d => d.id === id); if (/#\/mission\//.test(p.url())) { await p.goto(p.url().split('#')[0] + '#/home'); await p.waitForSelector(main + 'h1:not(.play h1)'); } const started = p.waitForResponse(x => /mission\.start/.test(x.request().postData() || '')); await p.goto(p.url().split('#')[0] + '#/mission/' + id + (context ? '?context=' + encodeURIComponent(context) : '')); await started; await p.waitForSelector(`${main}.play .steps`);
    for (let g = 0; g < 80; g++) { if (await p.locator(main + '#rh').count()) return p.innerText(main + '.result'); const r = await rt(id); if (!r) { await p.waitForSelector(main + '#rh'); continue; } if (await p.locator(main + '[data-a=next]').count()) { await settle(() => click('[data-a=next]')); continue; } if (def.steps[r.i].k === 'chart') await p.evaluate(c => { window.__candles = c; }, (await view()).candles); await onStep?.(def.steps[r.i], r); await step(def, r); }
    throw new Error(id + ' did not finish in the interface');
  };
}
