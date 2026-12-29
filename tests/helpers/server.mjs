// Builds the real application against a real PostgreSQL database, with a controllable clock and mocked price providers.
import http from 'node:http'; import pg from 'pg'; import { randomUUID } from 'node:crypto';
import { buildApp, rpcHandler } from '../../src/server/http.js'; import { mockAuth } from '../../scripts/mock-auth.mjs'; import { SimMarket } from '../../src/core/market.js'; import { simSource, liveMarket, cleanCandles } from '../../src/server/market.js'; import { verifier } from '../../src/server/auth.js';
/** A "live" provider for tests: deterministic prices, no network, and a switch to simulate an outage. */
export function fixtureLive(now, clock) {
  const ref = simSource(new SimMarket('reference-fixture'), now), wrap = f => async (...a) => { if (clock.down) throw new Error('provider down'); return f(...a); };
  return liveMarket({ now, order: ['fix'], fetch: async () => { throw new Error('no network in tests'); }, src: { fix: { name: 'Test fixture', quotes: wrap(async () => (await ref.quotes()).q), candles: wrap(async (_g, s, tf, a, b) => cleanCandles(await ref.candles(s, tf, a, b), 1, now())) } } });
}
export async function boot({ ai } = {}) {
  const url = process.env.DATABASE_URL, pool = new pg.Pool({ connectionString: url, max: 4 }), clock = { skew: 0, down: false, bump: 0 }, now = () => Date.now() / 1000 + clock.skew;
  const srv = http.createServer((q, s) => (q.url.startsWith('/auth/') ? auth.handle(q, s) : rpc(q, s))); await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`, auth = mockAuth({ pool, issuer: base + '/auth/v1' });
  const live = fixtureLive(now, clock);
  const env = { DATABASE_URL: url, SUPABASE_URL: base, APP_SECRET: 'test-secret-'.repeat(4), AI_KEY_ENCRYPTION_SECRET: 'k'.repeat(40) }, built = buildApp(env, { live, verify: verifier({ url: base, now: () => Date.now() / 1000 }), aiClient: ai, service: { now, config: { limits: { rpc: 1e6, order: 1e6, start: 1e6, mentor: 5, public: 1e6 } } } }); if (built.missing) throw new Error(built.missing.join());
  const rpc = rpcHandler(built, env);
  const raw = (m, p, token, headers = {}) => fetch(base + '/api/rpc', { method: 'POST', headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }), ...headers }, body: JSON.stringify({ m, p }) });
  const call = async (m, p, token) => { const r = await raw(m, p, token), j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error.message), { code: j.error.code, status: r.status }); return j.data; };
  const user = async (name = randomUUID().slice(0, 8)) => { const r = await (await fetch(base + '/auth/v1/signup', { method: 'POST', headers: { apikey: 'local-development' }, body: JSON.stringify({ email: `${name}@example.test`, password: 'correct-horse' }) })).json(); return { id: r.user.id, token: r.access_token, call: (m, p) => call(m, p, r.access_token) }; };
  /** Mark missions as passed directly in the database, to test later content quickly. */
  const pass = async (u, ids, stars = 3) => { await u.call('me'); for (const id of ids) await pool.query(`insert into crypto_sim.mission_attempts (user_id, mission_id, seed, status, state, score, stars, rank, finished_at) values ($1,$2,$3,'done','{}',0.95,$4,9500,now())`, [u.id, id, randomUUID(), stars]); };
  return { base, pool, clock, now, built, call, raw, user, pass, auth, live, close: async () => { srv.closeAllConnections(); srv.close(); await pool.end(); await built.store.end(); } };
}
/** Play a mission through the public API only, using the private definition to pick answers. */
export async function play(u, def, startParams, mode = 'best') {
  const { evaluate } = await import('../../src/core/expr.js'); let s = await u.call('mission.start', { id: def.id, ...startParams }); const best = mode === 'best', go = async action => { const r = await u.call('mission.act', { attempt: s.attempt, version: s.version, action }); if (!r.done) s = r; return r; };
  for (let g = 0; g < 200; g++) {
    const v = s.view, p = v.step, d = def.steps[v.i]; let r; if (p.done) { r = await go({ type: 'next' }); if (r.done) return r.done; continue; }
    if (p.k === 'choice') { const t = o => d.opts.find(x => x.t === o || x.t.includes('{{')); r = p.multi ? await go({ pick: p.opts.map((o, i) => [t(o)?.ok, i]).filter(x => !!x[0] === best).map(x => x[1]) }) : await go({ pick: p.opts.findIndex(o => (best ? t(o)?.p === 1 : (t(o)?.p ?? 0) === 0)) }); }
    else if (p.k === 'market') { for (const c of best ? d.demo || [] : []) if (c.at === p.bar) { const last = p.quotes[c.do.sym]?.price, cmd = { ...c.do }; for (const k of ['usd', 'qty', 'sl', 'tp', 'price', 'stop']) if (cmd[k]) cmd[k] = evaluate(cmd[k], { last, eq: s.view.step.account.equity }).toFixed(8); await go({ type: 'order', cmd }); } await go({ type: 'finish' }); }
    else if (p.k === 'order') r = await go({ order: (best ? d.items : [...d.items].reverse()).map(t => p.items.indexOf(t)) });
    else if (p.k === 'num') { await go({ value: -1 }); if (!s.view.step.done) await go({ value: -1 }); } else throw new Error('play(): unsupported step ' + p.k);
  }
  throw new Error('did not finish');
}
