// Simulated accounts: settlement, orders and persistence. The engine decides every number; this file only supplies
// prices and time, takes the row lock and saves the result.
import { createAccount, execute, advance, view } from '../core/engine.js';
import { settleBars } from './market.js';
import { isoDay } from '../core/progress.js';
import { fail } from './errors.js';
export const persistRows = (id, r) => ({ trades: r.fills.map(f => ({ account_id: id, ref: f.id, sim_time: new Date(f.time * 1000).toISOString(), market: f.market, sym: f.sym, side: f.side, type: f.type, qty: f.qty, price: f.price, fee: f.fee, pnl: f.pnl, leverage: f.leverage || null })), orders: r.closed.map(o => ({ account_id: id, ref: o.id, status: o.status, closed_at: new Date((o.closedAt || o.confirmAt || r.state.time) * 1000).toISOString(), data: o })) });
export async function insertAccount(t, { id, user, kind, cash, now, meta = {}, config, ignore }) {
  const e = createAccount({ id, cash, time: now, config }), row = await t.insert('accounts', { id, user_id: user, kind, status: 'active', state: e.state, meta: { settled: Math.floor(now / 60) * 60, events: [], ...meta }, version: 1, ret: 0, max_dd: 0, trades: 0, created_at: new Date(now * 1000).toISOString(), updated_at: new Date(now * 1000).toISOString() }, { ignore });
  if (row) await t.ledger(id, e.entries); return row;
}
export function accountService({ store, sources, now, uuid, config }) {
  const symsOf = s => [...new Set([...Object.keys(s.b).map(k => k.split(':')[1]).filter(a => a !== 'USD'), ...s.orders.map(o => o.sym), ...Object.keys(s.positions)])];
  const engineQuotes = (src, set) => Object.fromEntries(Object.entries(set.q).map(([s, q]) => [s, { ...src.env(s), ...(q.spreadBps && { spreadBps: q.spreadBps, depthUsd: q.depthUsd }), price: q.price }]));
  /** Persist an engine result. */
  async function save(t, row, r, meta, quotes) {
    const v = view(r.state, quotes), rows = persistRows(row.id, r), at = new Date(now() * 1000).toISOString();
    await t.ledger(row.id, r.entries); if (rows.trades.length) await t.many('trades', rows.trades); if (rows.orders.length) await t.many('orders', rows.orders);
    const m = { ...row.meta, ...meta }; if (r.events.length) { m.seq = (m.seq || 0) + r.events.length; m.events = [...(m.events || []), ...r.events.map((e, i) => ({ n: m.seq - r.events.length + i + 1, time: e.time, type: e.type, text: e.text }))].slice(-40); }
    const saved = await t.update('accounts', { id: row.id }, { state: r.state, meta: m, version: row.version + 1, ret: +v.ret.toFixed(6), max_dd: +v.maxDD.toFixed(6), trades: r.state.stats.trades, updated_at: at });
    if (row.kind !== 'replay') await t.upsert('snapshots', { account_id: row.id, day: isoDay(now()), equity: v.equity.toFixed(8) }, ['account_id', 'day']);
    return saved;
  }
  const merge = (a, b) => (a ? { state: b.state, entries: [...a.entries, ...b.entries], fills: [...a.fills, ...b.fills], closed: [...a.closed, ...b.closed], events: [...a.events, ...b.events] } : b);
  /**
   * Bring an account up to date and optionally run a command, atomically.
   * Network calls happen before the lock; if the account moved meanwhile, prices are fetched again.
   */
  async function run(user, kind, { cmd = null, key = null, check = null, after = null } = {}) {
    const src = sources[kind === 'main' ? 'live' : 'sim'];
    for (let attempt = 0; attempt < 4; attempt++) {
      const peek = await store.tx(t => t.one('accounts', { user_id: user, kind, status: 'active' })); if (!peek) fail('NO_ACCOUNT', 'Account not found.', 404);
      const time = Math.floor(now()), set = await src.quotes(), quotes = engineQuotes(src, set), from = peek.meta.settled || peek.state.time, to = Math.floor((time - (src.mode === 'live' ? 5 : 0)) / 60) * 60;
      let bars = [], settled = true; const syms = symsOf(peek.state), pending = peek.state.transfers.length || peek.state.stakes.length;
      if (to > from) try { bars = await settleBars(src, syms, from, to); } catch (e) { if (e.code !== 'LIVE_UNAVAILABLE') throw e; settled = false; }
      if (settled && (pending || to > from) && !set.stale) bars.push({ time, candles: {}, env: {} });
      const out = await store.tx(async t => {
        const row = await t.one('accounts', { id: peek.id }, { lock: true }); if (!row || row.status !== 'active') fail('NO_ACCOUNT', 'Account not found.', 404);
        if (key) { const seen = await t.one('idempotency_keys', { user_id: user, key }); if (seen) return { replay: seen.response }; }
        if (row.version !== peek.version) return null;
        let r = bars.length ? advance(row.state, bars) : null, result = null, state = r?.state || row.state;
        if (cmd) {
          const need = cmd.sym && quotes[cmd.sym];
          if (['cancel', 'stake', 'unstake', 'transfer'].includes(cmd.type) || need) { if (src.mode === 'live' && cmd.sym && cmd.type !== 'cancel' && (set.stale || time - set.at > config.quoteMaxAge || !settled)) fail('LIVE_UNAVAILABLE', 'Live reference prices are out of date, so orders on your main account are paused. Your practice account still works.', 503); }
          else if (cmd.sym) fail(set.stale ? 'LIVE_UNAVAILABLE' : 'BAD_ORDER', set.stale ? 'Live reference prices are unavailable, so orders on your main account are paused. Your practice account still works.' : 'Unknown asset.', set.stale ? 503 : 400);
          check?.(state); const x = execute(state, cmd, { time, quotes }); result = x.result; r = merge(r, x); state = x.state;
        }
        let saved = row; if (r) saved = await save(t, row, r, settled ? { settled: Math.max(to, from) } : {}, quotes);
        const extra = after ? await after(t, saved, r) : null, answer = { account: present(saved, set, quotes), result, fills: r?.fills || [], events: r?.events || [], ...(extra || {}) };
        if (key) await t.insert('idempotency_keys', { user_id: user, key, response: answer, created_at: new Date(now() * 1000).toISOString() });
        return answer;
      });
      if (out?.replay) return { ...out.replay, replayed: true }; if (out) return out;
    }
    fail('BUSY', 'Your account changed while this was being processed. Please try again.', 409);
  }
  function present(row, set, quotes) { const v = view(row.state, quotes); return { id: row.id, kind: row.kind, version: row.version, mode: row.kind === 'main' ? 'live' : 'sim', data: { mode: row.kind === 'main' ? 'live' : 'sim', at: set.at, source: set.source, stale: !!set.stale && v.assets.length + v.positions.length > 0 }, events: (row.meta.events || []).slice(-12).reverse(), created: row.created_at, ...v }; }
  async function reset(user) {
    return store.tx(async t => { const row = await t.one('accounts', { user_id: user, kind: 'practice', status: 'active' }, { lock: true }); if (row) await t.update('accounts', { id: row.id }, { status: 'archived' }); return insertAccount(t, { id: uuid(), user, kind: 'practice', cash: config.practiceCash, now: Math.floor(now()) }); });
  }
  return { run, reset, symsOf, save };
}
const num = (v, name) => { if (v === undefined || v === null || v === '') return undefined; const s = String(v).trim(); if (!/^\d{1,15}(\.\d{1,12})?$/.test(s)) fail('BAD_ORDER', `${name} must be a positive number.`); return s; };
/** Whitelist and normalise a client command. Prices, fees and results are never accepted from the client. */
export function cleanCmd(c) {
  if (!c || typeof c !== 'object') fail('BAD_ORDER', 'Missing order.'); const o = { type: String(c.type || '') };
  if (!['market', 'limit', 'stop', 'bracket', 'futures', 'close', 'exits', 'margin', 'cancel', 'transfer', 'stake', 'unstake'].includes(o.type)) fail('BAD_ORDER', 'Unknown order type.');
  for (const k of ['side', 'sym', 'asset', 'orderType', 'mode', 'speed', 'from', 'plan', 'id']) if (c[k] != null) { const v = String(c[k]); if (!/^[A-Za-z0-9_-]{1,24}$/.test(v)) fail('BAD_ORDER', `Invalid ${k}.`); o[k] = v; }
  for (const k of ['qty', 'usd', 'price', 'stop', 'sl', 'tp']) { const v = num(c[k], { qty: 'Quantity', usd: 'Amount', price: 'Price', stop: 'Stop price', sl: 'Stop-loss', tp: 'Take-profit' }[k]); if (v !== undefined) o[k] = v; }
  if (c.leverage != null) o.leverage = Number(c.leverage); if (c.fraction != null) o.fraction = Number(c.fraction); return o;
}
