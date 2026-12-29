// The authoritative application service. The browser asks for actions; it never supplies balances, scores, XP or
// completion. The same code runs behind the API (PostgreSQL) and in guest mode (device storage).
import { MISSIONS } from '../content/index.js';
import { SimMarket } from '../core/market.js'; import { SimError } from '../core/engine.js'; import { ActionError } from '../core/mission.js';
import { CONFIG } from '../config.js'; import { mergePromo } from '../core/promo.js';
import * as P from '../core/progress.js';
import { AppError, fail } from './errors.js'; import { accountService, insertAccount } from './accounts.js'; import { simSource } from './market.js';
import learning from './handlers/learning.js'; import trading from './handlers/trading.js'; import labs from './handlers/labs.js'; import social from './handlers/social.js';

export function createService(opt) {
  const { store, live, now = () => Date.now() / 1000, uuid = () => crypto.randomUUID(), hmac, simSeed = 'gamhub-public-sim', guest = false, env = {}, extra = {} } = opt;
  const config = { ...CONFIG, ...opt.config }, sim = new SimMarket(simSeed), sources = { live, sim: simSource(sim, now) }, iso = () => new Date(now() * 1000).toISOString();
  const S = { store, sources, sim, now, iso, uuid, hmac, guest, env, config, accounts: accountService({ store, sources, now, uuid, config }) };
  const base = Object.fromEntries(MISSIONS.map(m => [m.id, m])); let over = { at: -1e9, map: {} }, appCfg = { at: -1e9, v: {} };
  /** Published admin edits replace bundled missions; refreshed at most every 20 seconds per instance. */
  S.missions = async () => { if (now() - over.at > 20) { const rows = await store.tx(t => t.all('content_overrides', { published: true })); over = { at: now(), map: Object.fromEntries(rows.map(r => [r.mission_id, r.data])) }; const keep = MISSIONS.map(m => over.map[m.id] || m), added = Object.values(over.map).filter(m => !base[m.id]); over.list = [...keep, ...added]; over.by = Object.fromEntries(over.list.map(m => [m.id, m])); } return over; };
  S.appConfig = async () => { if (now() - appCfg.at > 20) { const rows = await store.tx(t => t.all('app_config')); appCfg = { at: now(), v: Object.fromEntries(rows.map(r => [r.key, r.value])) }; } return appCfg.v; };
  S.promo = async () => { const e = { items: { bybit: env.BYBIT_AFFILIATE_URL ? { url: env.BYBIT_AFFILIATE_URL } : {}, telegram: env.TELEGRAM_COMMUNITY_URL ? { url: env.TELEGRAM_COMMUNITY_URL } : {} } }; const m = mergePromo(mergePromo(config.promo, e), (await S.appConfig()).promo || {}); for (const k in m.items) m.items[k].url ||= e.items[k].url || ''; return m; };
  S.bust = () => { over.at = appCfg.at = -1e9; };

  // ---- Learner facts ----
  S.attempts = (t, user) => t.all('mission_attempts', { user_id: user, status: 'done' }, { cols: 'id, mission_id, context, seed, stars, score, hints, finished_at', order: 'finished_at desc', limit: 1500 }).then(r => r.map(a => ({ id: a.id, mission: a.mission_id, context: a.context, seed: a.seed, stars: a.stars, score: Number(a.score), hints: a.hints, at: a.finished_at })));
  S.best = list => { const b = {}; for (const a of list) { const x = b[a.mission]; if (!x || a.stars > x.stars || (a.stars === x.stars && a.score > x.score)) b[a.mission] = { stars: a.stars, score: a.score }; } return b; };
  S.xp = async (t, user) => (await t.all('xp_events', { user_id: user }, { cols: 'amount', limit: 5000 })).reduce((n, r) => n + r.amount, 0);
  S.facts = async (t, user, M, list) => {
    const best = S.best(list), ids = Object.keys(best).filter(k => best[k].stars), by = M.by, sk = Object.values(P.skills(M.list, list)), first = {}; for (const a of [...list].reverse()) if (!a.context) (first[a.mission] ||= []).push(a.stars > 0);
    const main = await t.one('accounts', { user_id: user, kind: 'main' }), p = await t.one('profiles', { user_id: user }), strat = await t.all('strategies', { user_id: user }), st = main?.state.stats || {}, w = {}; for (const id of ids) if (by[id]?.world) (w[by[id].world] ||= []).push(id);
    return { best, done: ids.length, clean: new Set(list.filter(a => a.stars === 3 && !a.hints).map(a => a.mission)).size, bosses: ids.filter(i => by[i]?.stage === 'boss').length, comebacks: Object.values(first).filter(x => !x[0] && x.includes(true)).length, orders: main ? main.meta.orders || 0 : 0, stops: st.stops || 0, trades: st.trades || 0, transfers: main?.meta.transfers || 0, stakes: main?.meta.stakes || 0,
      journal: await t.count('journal_entries', { user_id: user }), replays: await t.count('accounts', { user_id: user, kind: 'replay', status: 'archived' }), backtests: await t.count('backtest_runs', { user_id: user }), autoTrades: strat.reduce((n, s) => Math.max(n, s.auto?.trades || 0), 0), streak: p?.streak || 0, worlds: Object.keys(w).length, worldsDone: Object.entries(w).filter(([k, v]) => v.length >= M.list.filter(m => m.world === +k).length).length,
      skill3: sk.filter(s => s.level >= 3).length, skill4: sk.filter(s => s.level >= 4).length, certs: await t.count('certificates', { user_id: user }), tournaments: list.filter(a => a.context?.startsWith('tournament:')).length, genesis: (best['hid-genesis']?.stars || 0) > 0 };
  };
  /** Award any newly met achievements. The primary key makes each one a single award. */
  S.achieve = async (t, user, M, list) => { const f = await S.facts(t, user, M, list || await S.attempts(t, user)), have = new Set((await t.all('user_achievements', { user_id: user })).map(a => a.achievement_id)), out = []; for (const a of P.ACHIEVEMENTS) if (!have.has(a.id) && a.test(f) && await t.insert('user_achievements', { user_id: user, achievement_id: a.id, earned_at: iso() }, { ignore: true })) out.push({ id: a.id, name: a.name, desc: a.desc, kind: a.kind }); return out; };
  S.grant = async (t, user, key, amount, reason) => (amount > 0 && await t.insert('xp_events', { user_id: user, key, amount, reason, created_at: iso() }, { ignore: true }) ? amount : 0);

  /** First visit: profile, one main account with the starting capital, one practice account. Safe to call repeatedly. */
  async function ensure(user) {
    const t0 = Math.floor(now());
    try {
      await store.tx(async t => {
        if (!await t.one('profiles', { user_id: user.id })) await t.insert('profiles', { user_id: user.id, username: 'learner-' + uuid().replace(/-/g, '').slice(0, 8), avatar: 0, is_admin: false, settings: {}, streak: 0, streak_day: null, grace_day: null, created_at: iso(), updated_at: iso() }, { ignore: true });
        const p = await t.one('profiles', { user_id: user.id }, { lock: true });
        if (!await t.one('accounts', { user_id: user.id, kind: 'main' })) await insertAccount(t, { id: uuid(), user: user.id, kind: 'main', cash: config.startCash, now: t0 });
        if (!await t.one('accounts', { user_id: user.id, kind: 'practice', status: 'active' })) await insertAccount(t, { id: uuid(), user: user.id, kind: 'practice', cash: config.practiceCash, now: t0 });
        await t.update('profiles', { user_id: user.id }, { ready: true }); return p;
      });
    } catch (e) { if (e.code === '23503') fail('AUTH', 'This account no longer exists.', 401); throw e; }
  }
  const H = { ...learning(S), ...trading(S), ...labs(S), ...social(S) }; for (const [k, f] of Object.entries(extra)) Object.assign(H, f(S)), k;
  const limitOf = (h, name) => h.limit || (name.includes('order') ? 'order' : 'rpc');
  async function call(name, params, user, meta = {}) {
    const h = Object.hasOwn(H, name) ? H[name] : null; if (!h) fail('NOT_FOUND', 'Unknown method.', 404); if (!params || typeof params !== 'object' || Array.isArray(params)) params = {};
    if (!h.open && !user) fail('AUTH', 'Please sign in.', 401);
    const g = h.open ? 'public' : limitOf(h, name), who = h.open ? meta.ip || user?.id || 'anon' : user.id;
    const { n, p } = await store.tx(async t => ({ n: await t.bump(`${g}|${who}`, Math.floor(now() / 60) * 60), p: h.open ? null : await t.one('profiles', { user_id: user.id }, { cols: 'ready, is_admin' }) }));
    if (n > config.limits[g]) fail('RATE_LIMIT', 'Too many requests. Please wait a minute.', 429);
    if (h.admin && (!p?.is_admin || guest)) fail('FORBIDDEN', 'Administrator access is required.', 403);
    if (!h.open && !p?.ready) await ensure(user);
    try { return await h.run(params, user?.id, meta); }
    catch (e) { if (e instanceof SimError || e instanceof ActionError) throw new AppError(e.code, e.message, 400); if (e instanceof RangeError && /decimal|finite|zero/.test(e.message)) throw new AppError('BAD_ORDER', 'Enter a valid number.', 400); throw e; }
  }
  return { call, S, handlers: H };
}
