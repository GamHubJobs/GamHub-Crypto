// HTTP entry point shared by the Vercel function and the local server.
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { AppError } from './errors.js'; import { createService } from './service.js'; import { pgStore } from './store-pg.js'; import { liveMarket } from './market.js'; import { verifier } from './auth.js'; import { mentorModule } from './mentor.js';
const MAX = 200_000;
async function body(req) { if (req.body !== undefined) { const b = req.body; return Buffer.isBuffer(b) ? JSON.parse(b.toString('utf8') || '{}') : typeof b === 'string' ? JSON.parse(b || '{}') : b || {}; } const parts = []; let n = 0; for await (const c of req) { n += c.length; if (n > MAX) throw new AppError('TOO_LARGE', 'Request is too large.', 413); parts.push(c); } return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); }
export const sslFor = (url, env) => (/@(localhost|127\.0\.0\.1)/.test(url) || env.PGSSL === 'off' ? false : { rejectUnauthorized: env.PGSSL_VERIFY !== 'off', ...(env.PGSSL_CA && { ca: env.PGSSL_CA.replace(/\\n/g, '\n') }) });
export function buildApp(env = process.env, over = {}) {
  const missing = ['DATABASE_URL', 'SUPABASE_URL', 'APP_SECRET'].filter(k => !env[k]); if (missing.length) return { missing };
  if (env.APP_SECRET.length < 32) return { missing: ['APP_SECRET (at least 32 characters)'] };
  const store = over.store || pgStore(env.DATABASE_URL, { max: Number(env.PG_POOL_MAX) || 3, ssl: sslFor(env.DATABASE_URL, env) }), secret = env.APP_SECRET, hmac = s => createHmac('sha256', secret).update(s).digest('hex').slice(0, 40);
  const persist = { save: (k, v) => store.tx(t => t.upsert('market_cache', { key: k, data: v, fetched_at: new Date().toISOString() }, ['key'])).catch(() => {}), load: k => store.tx(t => t.one('market_cache', { key: k })).then(r => r?.data || null) };
  const live = over.live || liveMarket({ persist }), app = createService({ store, live, uuid: randomUUID, hmac, simSeed: hmac('sim-market'), env, extra: { ...(env.AI_KEY_ENCRYPTION_SECRET?.length >= 32 && { mentor: mentorModule({ secret: env.AI_KEY_ENCRYPTION_SECRET, client: over.aiClient }) }) }, ...over.service });
  return { app, store, verify: over.verify || verifier({ url: env.SUPABASE_URL, secret: env.SUPABASE_JWT_SECRET }), ipHash: ip => createHash('sha256').update(secret + '|' + ip).digest('hex').slice(0, 24) };
}
export function rpcHandler(built, env = process.env) {
  return async (req, res) => {
    const send = (status, data) => { res.statusCode = status; res.setHeader('content-type', 'application/json; charset=utf-8'); res.setHeader('cache-control', 'no-store'); res.setHeader('x-content-type-options', 'nosniff'); res.end(JSON.stringify(data)); }, t0 = Date.now(); let method = '-';
    try {
      if (req.method !== 'POST') return send(405, { error: { code: 'METHOD', message: 'Use POST.' } });
      if (!/^application\/json/i.test(req.headers['content-type'] || '')) return send(415, { error: { code: 'TYPE', message: 'Use application/json.' } });
      if (Number(req.headers['content-length']) > MAX) return send(413, { error: { code: 'TOO_LARGE', message: 'Request is too large.' } });
      if (built.missing) { console.error('Missing configuration:', built.missing.join(', ')); return send(503, { error: { code: 'NOT_CONFIGURED', message: 'The server is not configured yet.' } }); }
      let q; try { q = await body(req); } catch (e) { if (e instanceof AppError) throw e; throw new AppError('BAD_JSON', 'Invalid JSON.'); } if (!q || typeof q !== 'object') throw new AppError('BAD_JSON', 'Invalid JSON.');
      method = typeof q.m === 'string' ? q.m.slice(0, 40) : '-'; const auth = /^Bearer (.+)$/.exec(req.headers.authorization || ''), user = auth ? await built.verify(auth[1]) : null; if (auth && !user) throw new AppError('AUTH', 'Your session has expired. Please sign in again.', 401);
      const ip = String(req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip'] || req.socket?.remoteAddress || '').split(',')[0].trim(); return send(200, { data: await built.app.call(method, q.p, user, { ip: built.ipHash(ip) }) });
    } catch (e) {
      if (e instanceof AppError) return send(e.status, { error: { code: e.code, message: e.message, ...(e.extra?.mission && { mission: e.extra.mission }), ...(e.extra?.why && { why: e.extra.why }) } });
      const ref = randomUUID().slice(0, 8); console.error(JSON.stringify({ level: 'error', ref, method, code: e.code, message: e.message, stack: String(e.stack).split('\n').slice(1, 5).map(s => s.trim()) })); return send(500, { error: { code: 'INTERNAL', message: `Something went wrong on our side. Reference: ${ref}` } });
    } finally { const ms = Date.now() - t0; if (ms > 1500 || env.LOG_REQUESTS) console.log(JSON.stringify({ level: 'info', method, status: res.statusCode, ms })); }
  };
}
export function healthHandler(built) { return async (req, res) => { const out = { ok: false, configured: !built.missing, database: false }; if (!built.missing) try { await built.store.tx(t => t.count('app_config')); out.database = true; out.ok = true; } catch (e) { console.error('health', e.message); } res.statusCode = out.ok ? 200 : 503; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(out)); }; }
