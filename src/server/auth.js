// Verifies Supabase access tokens locally (ES256/RS256 through JWKS, or HS256 with the project's legacy secret).
import { createHmac, createPublicKey, timingSafeEqual, verify } from 'node:crypto';
const dec = s => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
export function verifier({ url, secret, fetch: f = fetch, now = () => Date.now() / 1000 }) {
  let keys = {}, at = 0; const iss = url ? url.replace(/\/$/, '') + '/auth/v1' : null;
  let loading = null;
  const load = async () => { const r = await f(iss + '/.well-known/jwks.json', { signal: AbortSignal.timeout(5000) }); if (!r.ok) throw new Error('JWKS ' + r.status); keys = Object.fromEntries((await r.json()).keys.map(k => [k.kid, { alg: k.alg, key: createPublicKey({ key: k, format: 'jwk' }) }])); at = now(); };
  /** Requests that arrive while the keys are loading share one fetch. Unknown key ids refetch at most every 30 seconds. */
  async function key(kid) { if (!keys[kid] && (loading || now() - at > 30)) await (loading ||= load().finally(() => { loading = null; })); return keys[kid]; }
  /** @returns {{id, anon}} or null when the token is not valid. */
  return async token => {
    try {
      const [h, p, s, more] = String(token).split('.'); if (!s || more !== undefined) return null; const head = dec(h), data = Buffer.from(`${h}.${p}`), sig = Buffer.from(s, 'base64url'); let ok = false;
      if (head.alg === 'HS256' && secret) { const m = createHmac('sha256', secret).update(data).digest(); ok = m.length === sig.length && timingSafeEqual(m, sig); }
      else if ((head.alg === 'ES256' || head.alg === 'RS256') && iss) { const k = await key(head.kid); ok = !!k && (!k.alg || k.alg === head.alg) && verify('sha256', data, head.alg === 'ES256' ? { key: k.key, dsaEncoding: 'ieee-p1363' } : k.key, sig); }
      if (!ok) return null; const c = dec(p); if (!(c.exp > now() - 5) || c.aud !== 'authenticated' || (iss && c.iss !== iss) || !/^[0-9a-f-]{36}$/i.test(c.sub || '')) return null; return { id: c.sub, anon: !!c.is_anonymous };
    } catch (e) { if (/JWKS|fetch|timeout/i.test(e.message)) console.error('auth keys', e.message); return null; }
  };
}
