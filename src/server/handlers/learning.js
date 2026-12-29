import * as R from '../../core/mission.js'; import * as P from '../../core/progress.js'; import { hash32 } from '../../core/rng.js'; import { fail } from '../errors.js'; import { histFor } from '../hist.js';
import { SKILLS, LEVEL_NAMES } from '../../content/worlds.js';
const DAILY = ['ev-scam', 'ev-risk', 'ev-value', 'ev-chart'];
export default S => {
  const { store, now, iso, uuid } = S, histOf = async def => { const need = [...new Set(def.steps.filter(s => s.hist).map(s => s.hist[0]))]; return need.length ? { hist: await histFor(need) } : {}; }, ver = def => hash32(JSON.stringify(def));
  const events = (M, best) => {
    const t = now(), day = P.isoDay(t), wk = P.weekOf(t), k = P.dayOf(t), pool = DAILY.map((_, i) => DAILY[(k + i) % DAILY.length]), daily = pool.find(id => P.access(M.by[id], best, t).state !== 'locked');
    return { daily: { ctx: `daily:${day}`, mission: daily, ends: (k + 1) * P.DAY }, weekly: { ctx: `weekly:${wk}`, mission: 'ev-port', ends: P.weekEnds(t) }, tournament: { ctx: `tournament:${wk}`, mission: 'ev-trade', ends: P.weekEnds(t) } };
  };
  S.events = events;
  const present = (row, def, rt, ctx, extra = {}) => ({ attempt: row.id, version: row.version, context: row.context, view: R.publicView(def, rt, ctx), world: def.world, level: def.level, stage: def.stage, objectives: def.objectives, ...extra });
  /** Which seed a shared event uses. Derived with a server secret, so nobody can compute it in advance. */
  async function contextFor(t, user, id, context, M, best) {
    const [kind, ref] = String(context).split(':'), ev = events(M, best)[kind];
    if (ev) { if (ev.ctx !== context) fail('CLOSED', 'That event has ended.'); if (ev.mission !== id) fail('BAD_REQUEST', 'That mission is not part of this event.'); return S.hmac(`${context}|${id}`); }
    if (kind === 'friend') { const c = await t.one('challenges', { code: ref || '' }); if (!c || c.expires_at < iso()) fail('NOT_FOUND', 'That challenge does not exist or has expired.', 404); if (c.mission_id !== id) fail('BAD_REQUEST', 'Wrong mission for this challenge.'); return c.seed; }
    return fail('BAD_REQUEST', 'Unknown event.');
  }
  const load = async (t, user, p) => { const row = await t.one('mission_attempts', { id: String(p.attempt || ''), user_id: user }, { lock: true }); if (!row) fail('NOT_FOUND', 'Attempt not found.', 404); return row; };
  const isId = v => /^[0-9a-f-]{36}$/i.test(String(v || ''));

  async function complete(t, user, row, def, rt, M) {
    const before = await S.attempts(t, user), bestB = S.best(before), xpB = await S.xp(t, user), r = R.result(def, rt), rank = Math.round(r.score * 10000) - r.hints * 200;
    await t.update('mission_attempts', { id: row.id }, { status: 'done', state: { h: row.state.h }, version: row.version + 1, score: r.score, stars: r.stars, hints: r.hints, rank, stage: def.stage, result: r, finished_at: iso(), updated_at: iso() });
    for (const n of rt.notes) await t.insert('journal_entries', { id: uuid(), user_id: user, ref: null, data: { type: 'mission', title: def.title, mission: def.id, prompt: n.q, text: n.a }, created_at: iso(), updated_at: iso() });
    let xp = 0; if (row.context) { if (!row.context.startsWith('friend:')) xp += await S.grant(t, user, `e:${row.context}`, R.xpFor(def, r.stars), def.title); } else for (const g of P.xpGrants(def, r.stars)) xp += await S.grant(t, user, g.key, g.amount, def.title);
    const prof = await t.one('profiles', { user_id: user }, { lock: true }), st = r.passed ? P.streak(prof, now()) : null; if (st) await t.update('profiles', { user_id: user }, { ...st, updated_at: iso() });
    const after = [{ id: row.id, mission: def.id, context: row.context, seed: row.seed, stars: r.stars, score: r.score, hints: r.hints, at: iso() }, ...before], bestA = S.best(after);
    const unlocked = M.list.filter(m => m.group !== 'event' && P.access(m, bestB, now()).state === 'locked' && P.access(m, bestA, now()).state === 'open').map(m => ({ id: m.id, title: m.title, world: m.world, level: m.level })), g0 = P.gates(bestB), g1 = P.gates(bestA), tools = Object.keys(g1).filter(k => g1[k].open && !g0[k].open);
    const s0 = P.skills(M.list, before), s1 = P.skills(M.list, after), skillUps = Object.values(s1).filter(s => s.level > s0[s.id].level).map(s => ({ name: s.name, label: s.label })), ach = await S.achieve(t, user, M, after);
    return { ...r, xp, before: P.levelFor(xpB), after: P.levelFor(xpB + xp), prevStars: bestB[def.id]?.stars || 0, unlocked, tools, skillUps, achievements: ach, streak: st ? st.streak : null, next: P.recommend(M.list, bestA, after, now(), 1)[0] || null, title: def.title, id: def.id, world: def.world, context: row.context };
  }

  return {
    map: { async run(_, user) { const M = await S.missions(); return store.tx(async t => { const list = await S.attempts(t, user), act = await t.all('mission_attempts', { user_id: user, status: 'active' }, { cols: 'id, mission_id, context' }); return P.worldMap(M.list, S.best(list), now(), Object.fromEntries(act.filter(a => !a.context).map(a => [a.mission_id, a.id]))); }); } },
    'mission.info': { async run({ id }, user) { const M = await S.missions(), def = Object.hasOwn(M.by, String(id)) ? M.by[id] : null; if (!def) fail('NOT_FOUND', 'Mission not found.', 404); return store.tx(async t => { const list = await S.attempts(t, user), best = S.best(list), a = P.access(def, best, now(), i => M.by[i]?.title || i), mine = list.filter(x => x.mission === id); if (def.hidden && a.state === 'locked') fail('NOT_FOUND', 'Mission not found.', 404); return { id: def.id, world: def.world, level: def.level, title: def.title, desc: def.desc, stage: def.stage, difficulty: def.difficulty, minutes: def.minutes, objectives: def.objectives, skills: def.skills.map(s => SKILLS[s]), steps: def.steps.length, xp: [1, 2, 3].map(n => R.xpFor(def, n)), thresholds: def.stars || R.STARS, state: a.state, why: a.why, best: best[id] || null, tries: mine.length, last: mine.slice(0, 5).map(x => ({ stars: x.stars, score: x.score, hints: x.hints, at: x.at })), active: (await t.one('mission_attempts', { user_id: user, mission_id: id, status: 'active', context: null }, { cols: 'id' }))?.id || null }; }); } },
    'mission.start': { limit: 'start', async run({ id, context = null, restart = false }, user) {
      const M = await S.missions(); context = context ? String(context).slice(0, 60) : null;
      const old = context && await store.tx(t => t.one('mission_attempts', { user_id: user, context }, { cols: 'mission_id' })); if (old) id = old.mission_id; // an event keeps the mission it was started with
      const def = Object.hasOwn(M.by, String(id)) ? M.by[id] : null; if (!def) fail('NOT_FOUND', 'Mission not found.', 404); const ctx = await histOf(def);
      return store.tx(async t => {
        await t.one('profiles', { user_id: user }, { lock: true }); const best = S.best(await S.attempts(t, user)), a = P.access(def, best, now(), i => M.by[i]?.title || i);
        if (def.group === 'event' && !context) fail('BAD_REQUEST', 'This mission is only played as part of an event.'); if (a.state === 'locked') fail('LOCKED', a.why[0] || 'This mission is locked.', 403, { why: a.why });
        const seed = !context ? uuid() : old ? null : await contextFor(t, user, id, context, M, best); let row = await t.one('mission_attempts', context ? { user_id: user, context } : { user_id: user, mission_id: id, status: 'active', context: null });
        if (row && context && row.status !== 'active') fail('ALREADY', 'You have already used your one attempt for this event.', 409);
        if (row && (row.state.h !== ver(def) || (restart && !context))) { if (context) fail('CONTENT_CHANGED', 'This event was updated while you were playing.', 409); await t.update('mission_attempts', { id: row.id }, { status: 'abandoned', updated_at: iso() }); row = null; }
        if (!row) { const rt = R.start(def, seed); row = await t.insert('mission_attempts', { id: uuid(), user_id: user, mission_id: id, context, seed, status: 'active', state: { h: ver(def), rt }, version: 1, stars: null, score: null, hints: 0, points: 0, rank: null, stage: def.stage, result: null, started_at: iso(), updated_at: iso(), finished_at: null }); }
        return present(row, def, row.state.rt, ctx);
      }); } },
    'mission.act': { async run(p, user) {
      if (!isId(p.attempt)) fail('NOT_FOUND', 'Attempt not found.', 404); const M = await S.missions(), peek = await store.tx(t => t.one('mission_attempts', { id: p.attempt, user_id: user }, { cols: 'mission_id' })); if (!peek) fail('NOT_FOUND', 'Attempt not found.', 404); const def = M.by[peek.mission_id], ctx = await histOf(def);
      return store.tx(async t => {
        const row = await load(t, user, p); if (row.status !== 'active') fail('FINISHED', 'This attempt has already finished.', 409); if (p.version !== undefined && p.version !== row.version) fail('STALE', 'This step was already answered in another tab. Reloading.', 409);
        if (row.state.h !== ver(def)) { await t.update('mission_attempts', { id: row.id }, { status: 'abandoned', updated_at: iso() }); return { changed: true }; }
        const { rt, feedback } = R.act(def, row.state.rt, p.action && typeof p.action === 'object' ? p.action : {}, ctx);
        if (rt.status === 'done') return { done: await complete(t, user, row, def, rt, M) };
        const saved = await t.update('mission_attempts', { id: row.id }, { state: { h: row.state.h, rt }, version: row.version + 1, hints: rt.hints, updated_at: iso() }); return present(saved, def, rt, ctx, { feedback });
      }); } },
    'mission.abandon': { async run(p, user) { if (!isId(p.attempt)) fail('NOT_FOUND', 'Attempt not found.', 404); return store.tx(async t => { const row = await load(t, user, p); if (row.context) fail('BAD_REQUEST', 'Event attempts cannot be restarted.'); if (row.status === 'active') await t.update('mission_attempts', { id: row.id }, { status: 'abandoned', updated_at: iso() }); return { ok: true }; }); } },
    passport: { async run(_, user) { const M = await S.missions(); return store.tx(async t => { const list = await S.attempts(t, user), best = S.best(list), skill = P.skills(M.list, list), certs = await t.all('certificates', { user_id: user }), got = Object.fromEntries((await t.all('user_achievements', { user_id: user })).map(a => [a.achievement_id, a.earned_at])); return { skills: Object.values(skill), levels: LEVEL_NAMES, careers: P.careers(best, skill, certs, M.list), achievements: P.ACHIEVEMENTS.map(a => ({ id: a.id, name: a.name, desc: a.desc, kind: a.kind, at: got[a.id] || null })), certificates: certs, level: P.levelFor(await S.xp(t, user)), history: list.slice(0, 30).map(a => ({ mission: a.mission, title: M.by[a.mission]?.title || a.mission, stars: a.stars, score: a.score, at: a.at, context: a.context })) }; }); } },
    'career.claim': { async run({ career }, user) { if (S.guest) fail('NEEDS_ACCOUNT', 'Certificates need an account, because each one can be verified by others.', 403); const M = await S.missions(); return store.tx(async t => { const prof = await t.one('profiles', { user_id: user }, { lock: true }), list = await S.attempts(t, user), best = S.best(list), skill = P.skills(M.list, list), certs = await t.all('certificates', { user_id: user }), c = P.careers(best, skill, certs, M.list).find(x => x.id === career); if (!c) fail('NOT_FOUND', 'Unknown career path.', 404); if (c.cert) return { code: c.cert.code }; if (!c.ready) fail('NOT_READY', 'Some requirements for this certificate are not met yet.'); const code = 'GCS-' + uuid().replace(/-/g, '').slice(0, 12).toUpperCase(); await t.insert('certificates', { id: uuid(), user_id: user, career_id: c.id, code, holder: prof.username, evidence: { career: c.name, missions: c.missions.map(m => ({ title: m.title, stars: best[m.id].stars, score: best[m.id].score })), skills: c.skills.map(s => ({ name: s.name, level: s.haveLabel })) }, issued_at: iso() }); return { code, achievements: await S.achieve(t, user, M, list) }; }); } },
    'cert.verify': { open: true, async run({ code }) { if (!/^GCS-[0-9A-F]{12}$/.test(String(code || '').toUpperCase())) return { valid: false }; const c = await store.tx(t => t.one('certificates', { code: String(code).toUpperCase() })); return c ? { valid: true, code: c.code, holder: c.holder, career: c.evidence.career, issued: c.issued_at, evidence: c.evidence } : { valid: false }; } },
  };
};
