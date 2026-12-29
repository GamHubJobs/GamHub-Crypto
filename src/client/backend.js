// Where actions go: the API for signed-in learners, or the same service running on this device for guests.
/* global __SUPABASE_URL__, __SUPABASE_KEY__, __GUEST__ */
export const HAS_AUTH = !!(__SUPABASE_URL__ && __SUPABASE_KEY__), HAS_GUEST = __GUEST__; const GKEY = 'gcs.guest';
let auth = null, session = null, guest = null; const listeners = new Set(); export const onAuth = f => listeners.add(f);
const url = () => (__SUPABASE_URL__ === 'local' ? location.origin : __SUPABASE_URL__);
/** Only `apikey` goes here. The library adds the user's own token as `Authorization`; a second one would be joined to it and refused. */
export async function authClient() { if (auth) return auth; const { AuthClient } = await import('@supabase/auth-js'); auth = new AuthClient({ url: url() + '/auth/v1', headers: { apikey: __SUPABASE_KEY__ }, storageKey: 'gcs.auth', autoRefreshToken: true, persistSession: true, detectSessionInUrl: true, flowType: 'pkce' }); auth.onAuthStateChange((ev, s) => { session = s; for (const f of listeners) f(ev, s); }); return auth; }
const fail = (e, status) => Object.assign(new Error(e?.message || 'Something went wrong.'), { code: e?.code, status, mission: e?.mission, why: e?.why });
export async function rpc(m, p, token) { let r; try { r = await fetch('/api/rpc', { method: 'POST', headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) }, body: JSON.stringify({ m, p }) }); } catch { throw fail({ code: 'OFFLINE', message: 'You appear to be offline. Nothing was changed.' }); } let j = null; try { j = await r.json(); } catch { /* not JSON */ } if (!r.ok || !j) throw fail(j?.error || { message: 'The server is unavailable. Please try again.' }, r.status); return j.data; }
export const isGuest = () => !!guest;
export async function startGuest() { if (!__GUEST__) throw new Error('Guest mode is not available.'); const { createGuest } = await import('./guest.js'); guest = createGuest(GKEY, rpc); localStorage.setItem(GKEY + '.on', '1'); }
/** Restore whichever identity was used last. */
export async function restore() { if (HAS_AUTH && (localStorage.getItem('gcs.auth') || /[?&]code=/.test(location.search))) { const a = await authClient(), { data } = await a.getSession(); session = data.session; if (session) return 'user'; } if (__GUEST__ && localStorage.getItem(GKEY + '.on')) { await startGuest(); return 'guest'; } return null; }
export async function signOut() { if (guest) { guest = null; localStorage.removeItem(GKEY + '.on'); return; } if (auth) await auth.signOut().catch(() => {}); session = null; }
export async function call(m, p = {}) { if (guest) return guest(m, p); if (session && session.expires_at * 1000 < Date.now() + 15000) { const { data } = await (await authClient()).getSession(); session = data.session; } try { return await rpc(m, p, session?.access_token); } catch (e) { if (e.code === 'AUTH' && session) { session = null; for (const f of listeners) f('EXPIRED', null); } throw e; } }
export const recovery = () => /type=recovery|reset=1/.test(location.href);
