// Progression, pop-up scheduling, chain, coaching, contracts, live market data, token checks and key storage.
import test from 'node:test'; import assert from 'node:assert/strict'; import { createHmac, generateKeyPairSync, sign, randomUUID } from 'node:crypto';
import * as P from '../../src/core/progress.js'; import { PROMO_DEFAULTS, mergePromo, nextPromo, validPromoUrl, validatePromo } from '../../src/core/promo.js'; import * as Chain from '../../src/core/chain.js'; import { behaviour, intelligence, correlations } from '../../src/core/coach.js';
import { CONTRACTS, fresh, callFn } from '../../src/core/contracts.js'; import { liveMarket, providers, cleanCandles, resample, settlePlan } from '../../src/server/market.js'; import { ASSETS } from '../../src/core/market.js'; import { verifier } from '../../src/server/auth.js'; import { vault } from '../../src/server/mentor.js'; import { bundle } from '../../scripts/build.mjs'; import { html } from '../../src/client/lib.js'; import { MISSIONS } from '../../src/content/index.js';

test('levels, XP per star and streak forgiveness', () => {
  assert.equal(P.levelFor(0).level, 1); assert.equal(P.levelFor(99).level, 1); assert.equal(P.levelFor(100).level, 2); assert.equal(P.levelFor(300).level, 3);
  const d = MISSIONS[0], g = P.xpGrants(d, 3); assert.equal(g.length, 3); assert.equal(new Set(g.map(x => x.key)).size, 3); assert.deepEqual(P.xpGrants(d, 1), g.slice(0, 1), 'a better replay pays only the difference');
  const at = s => Date.parse(s) / 1000; let p = P.streak({}, at('2026-03-01T10:00Z')); assert.equal(p.streak, 1); p = P.streak(p, at('2026-03-02T01:00Z')); assert.equal(p.streak, 2); assert.equal(P.streak(p, at('2026-03-02T22:00Z')), null); p = P.streak(p, at('2026-03-04T10:00Z')); assert.equal(p.streak, 3, 'one missed day is forgiven'); assert.equal(P.streak(p, at('2026-03-06T10:00Z')).streak, 1, 'not twice in a week'); assert.equal(P.streak(p, at('2026-03-09T10:00Z')).streak, 1);
  assert.equal(P.weekOf(at('2027-01-01T00:00Z')), P.weekOf(at('2026-12-31T00:00Z')), 'a week can span two years'); assert.equal(P.weekEnds(at('2026-12-28T00:00Z')) - at('2026-12-28T00:00Z'), 7 * 86400);
});
test('missions unlock in order, worlds branch and tools open with their mission', () => {
  const now = Date.parse('2026-06-01') / 1000, by = id => MISSIONS.find(m => m.id === id), best = {}; assert.equal(P.access(by('w1-01'), best, now).state, 'open'); assert.equal(P.access(by('w1-02'), best, now).state, 'locked'); assert.equal(P.gates(best).spot.open, false); best['w1-01'] = { stars: 0, score: 0.4 }; assert.equal(P.access(by('w1-02'), best, now).state, 'locked', 'a failed attempt unlocks nothing'); best['w1-01'] = { stars: 1, score: 0.7 }; assert.equal(P.access(by('w1-02'), best, now).state, 'open'); assert.equal(P.gates(best).spot.open, true);
  assert.ok(MISSIONS.every(m => m.requires.every(by)), 'every prerequisite exists'); const all = {}; for (let i = 0; i < 40; i++) for (const m of MISSIONS) if (P.access(m, all, now).state === 'open') all[m.id] = { stars: 3, score: 1 }; assert.ok(MISSIONS.filter(m => !m.season).every(m => all[m.id]), 'everything can be reached');
});
const URLS = { items: { bybit: { url: 'https://www.bybit.com/invite?ref=X' }, telegram: { url: 'https://t.me/x' } } }, H = 3600000;
test('pop-ups: rotation, waiting times, caps and off switches', () => {
  const cfg = mergePromo(PROMO_DEFAULTS, URLS), t = 1e12, ctx = { now: t, startedAt: t - 60000, busy: false }, S = { shown: 0 }, ok = { sessions: 2 };
  assert.equal(nextPromo(PROMO_DEFAULTS, ok, S, ctx), null, 'nothing is shown without configured links'); assert.equal(nextPromo(cfg, ok, S, ctx), 'bybit'); assert.equal(nextPromo(cfg, { sessions: 1 }, S, ctx), null); assert.equal(nextPromo(cfg, ok, S, { ...ctx, busy: true }), null); assert.equal(nextPromo(cfg, ok, { shown: 1 }, ctx), null); assert.equal(nextPromo(cfg, ok, S, { ...ctx, startedAt: t - 1000 }), null);
  const m = { sessions: 3, last: t - 25 * H, lastId: 'bybit', seen: { bybit: t - 25 * H } }; assert.equal(nextPromo(cfg, m, S, ctx), 'telegram'); assert.equal(nextPromo(cfg, { ...m, last: t - H }, S, ctx), null); assert.equal(nextPromo(cfg, { ...m, seen: { bybit: t - 25 * H, telegram: t - 26 * H } }, S, ctx), null); assert.equal(nextPromo(cfg, { ...m, lastId: 'telegram', seen: { bybit: t - 169 * H, telegram: t - 25 * H } }, S, ctx), 'bybit');
  const off = id => mergePromo(cfg, { items: { [id]: { enabled: false } } }); assert.equal(nextPromo(off('bybit'), ok, S, ctx), 'telegram'); assert.equal(nextPromo(off('telegram'), m, S, ctx), null, 'one alone still respects its own cooldown'); assert.equal(nextPromo({ ...cfg, enabled: false }, ok, S, ctx), null);
});
test('pop-up links must be https on the official domains', () => {
  for (const u of ['https://www.bybit.com/x', 'https://partner.bybit.com/b/1', 'https://www.bybitglobal.com/invite']) assert.ok(validPromoUrl('bybit', u), u); for (const u of ['', 'http://bybit.com', 'https://bybit.evil.io', 'https://bybit.com.evil.io', 'https://notbybit.com', 'https://bybit.com@evil.io', 'javascript:alert(1)', 'https://t.me/x']) assert.ok(!validPromoUrl('bybit', u), u); assert.ok(validPromoUrl('telegram', 'https://t.me/+abc')); assert.ok(!validPromoUrl('telegram', 'https://t.me.evil.io/x'));
  assert.deepEqual(validatePromo(mergePromo(PROMO_DEFAULTS, URLS)), []); const c = mergePromo(PROMO_DEFAULTS, { items: { bybit: { disclosure: 'Great exchange' } } }); assert.match(validatePromo(c).join(), /affiliate/);
});
test('explorer: blocks are stable, linked and never from the future', () => {
  const now = Chain.GENESIS + 86400, b = Chain.block(500, now); assert.deepEqual(b, Chain.block(500, now)); assert.equal(b.parent, Chain.block(499, now).hash); assert.equal(Chain.block(Chain.height(now) + 1, now), null); const t = b.txs[0]; assert.equal(Chain.search(t.hash, { now }).tx.from, t.from); assert.equal(Chain.search('0x' + 'f'.repeat(64), { now }).kind, 'none'); assert.match(Chain.address('a', 'wallet'), /^sim:0x[0-9a-f]{40}$/, 'addresses cannot be mistaken for real ones'); assert.equal(Chain.search('<script>', { now }).kind, 'none');
});
test('coach: revenge trading is found, and few trades give no verdicts', () => {
  const T = []; let t = 1e9; for (let i = 0; i < 3; i++) { T.unshift({ time: t, sym: 'BTC', side: 'buy', qty: 1, price: 100, pnl: null }); T.unshift({ time: t + 600, sym: 'BTC', side: 'sell', qty: 1, price: 90, pnl: -10 }); T.unshift({ time: t + 900, sym: 'BTC', side: 'buy', qty: 3, price: 90, pnl: null }); T.unshift({ time: t + 9000, sym: 'BTC', side: 'sell', qty: 3, price: 91, pnl: 3 }); t += 86400; }
  const b = behaviour(T); assert.equal(b.flags.find(f => f.id === 'revenge').level, 'bad'); assert.equal(b.closed, 6); assert.equal(b.winRate, 0.5); assert.ok(Math.abs(b.expectancy - (9 - 30) / 6) < 1e-9); assert.deepEqual(behaviour([]).flags, []);
  const c = Array.from({ length: 90 }, (_, i) => ({ t: i * 86400, o: 100 + i, h: 101 + i, l: 99 + i, c: 100 + i, v: 1 })); assert.equal(intelligence(c).trend, 'Up'); assert.equal(intelligence(c.slice(0, 20)), null); assert.ok(Math.abs(correlations({ A: c, B: c }).m[0][1] - 1) < 1e-9);
});
test('contract lab: allowance theft, reentrancy, its fix, and reverts', () => {
  let a = fresh('token'); a = callFn(a, 'transferFrom', 'attacker', { from: 'you', amount: 10 }); assert.equal(a.log[0].ok, false); assert.equal(a.s.balances.you, 1000); a = callFn(a, 'approve', 'you', { spender: 'attacker', amount: 1000 }); a = callFn(a, 'transferFrom', 'attacker', { from: 'you', amount: 1000 }); assert.equal(a.s.balances.attacker, 1000);
  const attack = v => callFn(callFn(v, 'deposit', 'attacker', { amount: 1 }), 'withdraw', 'attacker', {}); let v = attack(fresh('vault')); assert.ok(v.s.balances.attacker > 20); assert.ok(v.log[0].broken); v = attack(callFn(fresh('vault'), 'deployFix', 'owner', {})); assert.equal(v.s.balances.attacker, 1); assert.equal(v.log[0].broken, null);
  const m = callFn(callFn(fresh('admin'), 'setSelling', 'owner', { on: false }), 'sell', 'you', { amount: 1 }); assert.match(m.log[0].text, /Selling is disabled/); assert.equal(callFn(m, 'mint', 'you', { amount: 5 }).log[0].ok, false); for (const bad of [-1, 'x', '', NaN]) assert.throws(() => callFn(a, 'approve', 'you', { spender: 'owner', amount: bad })); assert.throws(() => callFn(a, 'constructor', 'you', {})); assert.equal(Object.keys(CONTRACTS).length, 3);
});
const NOW = 1.8e9, SY = Object.keys(ASSETS), res = (x, status = 200) => ({ ok: status < 400, status, json: async () => x }), bin = (k = 1) => SY.map((s, i) => ({ symbol: s + 'USDT', lastPrice: String((i + 1) * 10 * k), priceChangePercent: '2', highPrice: '1', lowPrice: '1', quoteVolume: '5', closeTime: NOW * 1000 })), cbTick = { price: '11', time: new Date(NOW * 1000).toISOString(), last: '11', open: '10', high: '12', low: '9', volume: '3' };
test('live prices: provider formats, failover, and honest staleness', async () => {
  let binOk = true, cbOk = true, n = 0, t = NOW; const f = async u => { n++; if (u.includes('binance')) { if (!binOk) return res({}, 503); return res(u.includes('klines') ? [[NOW * 1000 - (NOW * 1000) % 3600000, '1', '3', '0.5', '2', '9']] : bin()); } if (!cbOk) throw new Error('network'); return res(cbTick); }, m = liveMarket({ fetch: f, now: () => t });
  let q = await m.quotes(); assert.equal(q.stale, false); assert.match(q.source, /Binance/); assert.equal(q.q.BTC.price, 10); assert.equal(q.q.BTC.change, 0.02); const c0 = n; await Promise.all([m.quotes(), m.quotes()]); assert.equal(n, c0, 'cached'); const k = await m.candles('BTC', '1h', NOW - 7200, NOW); assert.deepEqual({ ...k[0], t: 0 }, { t: 0, o: 1, h: 3, l: 0.5, c: 2, v: 9 });
  binOk = false; t += 60; const f2 = liveMarket({ fetch: f, now: () => NOW }); q = await f2.quotes(); assert.match(q.source, /Coinbase/); assert.equal(q.q.ETH.price, 11); cbOk = false; q = await m.quotes(); assert.equal(q.stale, true, 'the last good prices are kept and marked'); assert.equal(q.at, NOW); q = await liveMarket({ fetch: f, now: () => NOW }).quotes(); assert.deepEqual([q.at, q.stale, q.q], [null, true, {}], 'nothing is invented');
});
test('live prices: impossible or old values are dropped', async () => {
  let r = bin(), t = NOW; const m = liveMarket({ fetch: async () => res(r), now: () => t, order: ['binance'] }); await m.quotes(); t += 30; r = bin(); r[0].lastPrice = '900'; r[1].lastPrice = 'abc'; r[2].closeTime = (NOW - 5000) * 1000; const q = await m.quotes(); assert.ok(!q.q[SY[0]] && !q.q[SY[1]] && !q.q[SY[2]] && q.q[SY[3]]);
  const K = (o, h, l, c, t = 3600) => ({ t, o, h, l, c, v: 1 }); assert.equal(cleanCandles([K(1, 2, 1, 1), K(1, 2, 1, 1), K(1, 0.5, 1, 1, 7200), K(1, 2, 1, 1, 7201), K(1, 2, 1, 1, 9e9), K(-1, 2, 1, 1, 10800)], 3600, 1e6).length, 1); const c = resample([K(1, 5, 1, 2, 0), K(2, 9, 0.5, 3, 3600)], 14400); assert.deepEqual(c, [{ t: 0, o: 1, h: 9, l: 0.5, c: 3, v: 2 }]); assert.ok(providers.coinbase);
});
test('settlement plan covers an absence once, without gaps', () => { for (const [a, b] of [[NOW + 7, NOW + 4000], [NOW + 7, NOW + 9 * 3600], [NOW + 7, NOW + 90 * 86400 + 55]]) { const p = settlePlan(a, b); for (let i = 1; i < p.length; i++) assert.equal(p[i].from, p[i - 1].to); assert.equal(p[0].from, Math.ceil(a / 60) * 60); assert.equal(p.at(-1).to, Math.floor(b / 60) * 60); } });
test('tokens: only valid, current ones from this project are accepted', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }), other = generateKeyPairSync('ec', { namedCurve: 'P-256' }), url = 'https://p.supabase.co', b = x => Buffer.from(JSON.stringify(x)).toString('base64url'), sub = randomUUID(), base = { sub, aud: 'authenticated', iss: url + '/auth/v1', exp: NOW + 60 };
  const es = (c, key = privateKey, head = { alg: 'ES256', kid: 'k' }) => { const d = b(head) + '.' + b({ ...base, ...c }); return d + '.' + sign('sha256', Buffer.from(d), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url'); }, v = verifier({ url, now: () => NOW, fetch: async () => res({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k', alg: 'ES256' }] }) });
  assert.equal((await v(es({}))).id, sub); for (const t of [es({ exp: NOW - 60 }), es({ aud: 'x' }), es({ iss: 'https://evil/auth/v1' }), es({ sub: 'admin' }), es({}, other.privateKey), es({}, privateKey, { alg: 'none', kid: 'k' }), es({}, privateKey, { alg: 'ES256', kid: 'zz' }), 'a.b', '', null, es({}) + 'A.x']) assert.equal(await v(t), null);
  const pub = JSON.stringify(publicKey.export({ format: 'jwk' })), d = b({ alg: 'HS256', kid: 'k' }) + '.' + b(base); assert.equal(await v(d + '.' + createHmac('sha256', pub).update(d).digest('base64url')), null, 'no algorithm confusion'); const hs = verifier({ url, secret: 's'.repeat(32), now: () => NOW }); assert.equal((await hs(d + '.' + createHmac('sha256', 's'.repeat(32)).update(d).digest('base64url'))).id, sub);
});
test('stored AI keys are bound to one user and one secret', () => { const a = vault('one'), x = a.seal('sk-ant-secret', 'user1'); assert.ok(!x.includes('sk-ant')); assert.equal(a.open(x, 'user1'), 'sk-ant-secret'); assert.throws(() => a.open(x, 'user2')); assert.throws(() => vault('two').open(x, 'user1')); assert.notEqual(x, a.seal('sk-ant-secret', 'user1')); });
test('templates escape text and write boolean attributes in words', () => { assert.equal(html`<a b="${false}" c="${true}">${'<i>"&'}${false}${null}</a>`.s, '<a b="false" c="true">&lt;i&gt;&quot;&amp;</a>'); });
test('the build refuses a service-role key before writing anything', async () => { const jwt = 'x.' + Buffer.from('{"role":"service_role"}').toString('base64url') + '.y'; for (const key of [jwt, 'sb_secret_abc']) await assert.rejects(bundle({ outdir: '/nonexistent/never', url: 'https://p.supabase.co', key }), /secret/); });

test('second chapters never come before a new world', () => {
  const best = Object.fromEntries(MISSIONS.filter(m => m.world === 1 && !m.chapter).map(m => [m.id, { stars: 3, score: 1 }]));
  const recs = P.recommend(MISSIONS, best, [], 1.8e9, 5), path = recs.filter(r => r.kind === 'path');
  assert.equal(path[0].world, 2);
  const open = P.worldMap(MISSIONS, best, 1.8e9).worlds[0].nodes.find(n => n.state === 'open');
  assert.equal(open.id, 'w1-10');
  assert.equal(open.chapter, 2);
});

test('a margin alert appears when a position nears liquidation, not when it opens', async () => {
  const { holdings } = await import('../../src/client/components/desk.js');
  const at = (leverage, liqDistance) => String(holdings({ assets: [], orders: [], positions: [{ sym: 'BTC', side: 'long', leverage, mode: 'isolated', notional: 1000, entry: '60000', mark: 60000, liq: 57000, liqDistance, upnl: 0, roe: 0 }] }));
  for (const [lev, open, near] of [[20, 0.045, 0.02], [10, 0.095, 0.04], [2, 0.49, 0.2]]) { assert.doesNotMatch(at(lev, open), /close to liquidation/); assert.match(at(lev, near), /role="alert"[^]*close to liquidation/); }
});

test('database TLS: Supabase hosts verify against the bundled certificate, look-alikes do not', async () => {
  const { sslFor, SUPABASE_CA } = await import('../../src/server/db-ssl.js'), { X509Certificate } = await import('node:crypto'), at = (h, env = {}) => sslFor(`postgresql://postgres.ref:pw@${h}/postgres`, env);
  const cert = new X509Certificate(SUPABASE_CA); assert.match(cert.subject, /Supabase Root 2021 CA/); assert.ok(cert.ca && new Date(cert.validTo) > new Date('2031-01-01'));
  for (const h of ['aws-0-eu-central-1.pooler.supabase.com:6543', 'db.ref.supabase.co:5432']) assert.deepEqual(at(h), { rejectUnauthorized: true, ca: SUPABASE_CA });
  for (const h of ['db.example.com', 'supabase.com.example.org', 'evilsupabase.com']) assert.deepEqual(at(h), { rejectUnauthorized: true });
  assert.equal(at('db.ref.supabase.co', { PGSSL_CA: 'a\\nb' }).ca, 'a\nb'); assert.equal(at('localhost:5432'), false); assert.equal(at('localhost.example.com').rejectUnauthorized, true);
});
