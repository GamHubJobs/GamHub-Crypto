// Local stand-in for Supabase Auth, for development and tests ONLY. It implements the few endpoints the app uses and
// signs real ES256 tokens, so the production verification path is exercised. Never deploy this.
import { generateKeyPairSync, randomBytes, randomUUID, scryptSync, sign, timingSafeEqual } from 'node:crypto';
export function mockAuth({ pool, issuer }) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }), kid = 'local-1', refresh = new Map(), b = x => Buffer.from(JSON.stringify(x)).toString('base64url');
  const token = (sub, claims = {}) => { const now = Math.floor(Date.now() / 1000), head = b({ alg: 'ES256', typ: 'JWT', kid }) + '.' + b({ sub, aud: 'authenticated', role: 'authenticated', iss: issuer, iat: now, exp: now + 3600, ...claims }); return head + '.' + sign('sha256', Buffer.from(head), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url'); };
  const userOf = r => ({ id: r.id, aud: 'authenticated', role: 'authenticated', email: r.email, created_at: r.created_at, app_metadata: { provider: 'email' }, user_metadata: {}, identities: [] });
  const session = r => { const rt = randomBytes(24).toString('base64url'); refresh.set(rt, r.id); return { access_token: token(r.id), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: rt, user: userOf(r) }; };
  const hash = (p, s = randomBytes(16).toString('hex')) => s + ':' + scryptSync(p, s, 32).toString('hex'), same = (p, h) => { const [s, x] = h.split(':'); return timingSafeEqual(Buffer.from(x, 'hex'), scryptSync(p, s, 32)); };
  async function handle(req, res) {
    const u = new URL(req.url, 'http://x'), path = u.pathname.replace(/^\/auth\/v1/, ''), out = (s, d) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(d === undefined ? '' : JSON.stringify(d)); }, err = (s, c, m) => out(s, { code: s, error_code: c, msg: m });
    let q = {}; if (req.method !== 'GET') { let t = ''; for await (const c of req) t += c; try { q = JSON.parse(t || '{}'); } catch { return err(400, 'bad_json', 'Bad JSON'); } }
    if (path === '/.well-known/jwks.json') return out(200, { keys: [{ ...publicKey.export({ format: 'jwk' }), kid, alg: 'ES256', use: 'sig' }] });
    const mail = String(q.email || '').trim().toLowerCase();
    if (path === '/signup') { if (!/^\S+@\S+\.\S+$/.test(mail)) return err(422, 'validation_failed', 'Unable to validate email address: invalid format'); if (String(q.password || '').length < 8) return err(422, 'weak_password', 'Password should be at least 8 characters.'); const r = await pool.query('insert into auth.users (id, email, password) values ($1,$2,$3) on conflict (email) do nothing returning *', [randomUUID(), mail, hash(q.password)]); return r.rowCount ? out(200, session(r.rows[0])) : err(422, 'user_already_exists', 'User already registered'); }
    if (path === '/token') { if (u.searchParams.get('grant_type') === 'refresh_token') { const id = refresh.get(q.refresh_token), r = id && (await pool.query('select * from auth.users where id=$1', [id])).rows[0]; if (!r) return err(400, 'refresh_token_not_found', 'Invalid Refresh Token'); return out(200, session(r)); } const r = (await pool.query('select * from auth.users where email=$1', [mail])).rows[0]; return r && same(String(q.password || ''), r.password) ? out(200, session(r)) : err(400, 'invalid_credentials', 'Invalid login credentials'); }
    if (path === '/user') { const sub = JSON.parse(Buffer.from((req.headers.authorization || '..').split('.')[1] || 'e30', 'base64url')).sub, r = (await pool.query('select * from auth.users where id=$1', [sub])).rows[0]; if (!r) return err(401, 'bad_jwt', 'Invalid'); if (req.method === 'PUT' && q.password) await pool.query('update auth.users set password=$2 where id=$1', [r.id, hash(q.password)]); return out(200, userOf(r)); }
    if (path === '/recover') return out(200, {}); if (path === '/logout') return out(204); return err(404, 'not_found', 'Not found');
  }
  return { handle, token };
}
