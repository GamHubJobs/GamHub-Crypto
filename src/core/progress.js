// Progression rules: unlocks, levels, skills, achievements, careers and recommendations. Pure functions over facts,
// so the server, the guest mode and the tests all apply exactly the same rules.
import { WORLDS, SKILLS, CAREERS, SPECIALISMS, LEVEL_NAMES, GATES } from '../content/worlds.js';
import { PRACTICAL, xpFor } from './mission.js';

export const DAY = 86400;
export const dayOf = t => Math.floor(t / DAY);
export const isoDay = t => new Date(t * 1000).toISOString().slice(0, 10);
/** ISO week id, for example 2026-W53. */
export function weekOf(t) { const x = new Date(dayOf(t) * DAY * 1000), wd = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - wd + 3); const y = x.getUTCFullYear(), j4 = new Date(Date.UTC(y, 0, 4)); return `${y}-W${String(1 + Math.round(((x - j4) / 864e5 - 3 + (j4.getUTCDay() + 6) % 7) / 7)).padStart(2, '0')}`; }
export const weekEnds = t => { const d = dayOf(t), wd = (new Date(d * DAY * 1000).getUTCDay() + 6) % 7; return (d - wd + 7) * DAY; };

export const threshold = level => 50 * (level - 1) * level; // XP needed to reach a level: 0, 100, 300, 600, 1000 ...
export function levelFor(xp) { let l = 1; while (l < 99 && xp >= threshold(l + 1)) l++; const lo = threshold(l), hi = threshold(l + 1); return { level: l, xp, into: xp - lo, need: hi - lo, pct: (xp - lo) / (hi - lo) }; }
/** XP is granted per star tier, so a replay only ever pays the improvement. */
export const xpGrants = (def, stars) => Array.from({ length: stars }, (_, i) => ({ key: `m:${def.id}:s${i + 1}`, amount: xpFor(def, i + 1) - (i ? xpFor(def, i) : 0) })).filter(g => g.amount > 0);

export const isPractical = def => def.steps.some(s => PRACTICAL.has(s.k));
export const inSeason = (def, now) => { if (!def.season) return true; const d = isoDay(now).slice(5), { from, to } = def.season; return from <= to ? d >= from && d <= to : d >= from || d <= to; };
const passed = (best, id) => (best[id]?.stars || 0) > 0;
/** @param best { missionId: { stars, score } } @returns {{state:'locked'|'open'|'done', why:string[]}} */
export function access(def, best, now, title = id => id) {
  if (passed(best, def.id)) return { state: 'done', why: [] };
  const why = [];
  if (def.world) { const w = WORLDS[def.world - 1]; if (w.requires.some(r => !passed(best, r))) why.push(w.needs); }
  for (const r of def.requires) if (!passed(best, r)) why.push(`Complete "${title(r)}"`);
  if (def.hidden?.mission3) { const n = Object.values(best).filter(b => b.stars === 3).length; if (n < def.hidden.mission3) why.push('Hidden mission'); }
  if (!inSeason(def, now)) why.push('Out of season');
  return { state: why.length ? 'locked' : 'open', why };
}
export function gates(best) { return Object.fromEntries(Object.entries(GATES).map(([k, g]) => [k, { open: passed(best, g.mission), mission: g.mission, label: g.label }])); }

export function worldMap(missions, best, now, attempts = {}) {
  const title = id => missions.find(m => m.id === id)?.title || id;
  const node = m => { const a = access(m, best, now, title); return { id: m.id, level: m.level, chapter: m.chapter || 1, title: m.title, desc: m.desc, stage: m.stage, difficulty: m.difficulty, minutes: m.minutes, skills: m.skills, state: a.state, why: a.why, stars: best[m.id]?.stars || 0, xp: xpFor(m, 3), active: !!attempts[m.id], boss: m.stage === 'boss' || m.stage === 'capstone' }; };
  const worlds = WORLDS.map(w => { const nodes = missions.filter(m => m.world === w.id).sort((a, b) => a.level - b.level).map(node), done = nodes.filter(n => n.state === 'done').length, open = w.requires.every(r => passed(best, r)); return { id: w.id, name: w.name, blurb: w.blurb, needs: w.needs, open, done, total: nodes.length, stars: nodes.reduce((t, n) => t + n.stars, 0), nodes }; });
  const extras = missions.filter(m => !m.world && ['campaign', 'behaviour', 'season', 'hidden'].includes(m.group)).filter(m => (m.group !== 'hidden' || access(m, best, now).state !== 'locked') && inSeason(m, now)).map(m => ({ ...node(m), group: m.group }));
  return { worlds, extras };
}

/** attempts: completed [{mission, stars, hints, seed}]. Reading or guessing alone never goes past Exposure. */
export function skills(missions, attempts) {
  const by = Object.fromEntries(missions.map(m => [m.id, m])), out = {};
  for (const id of Object.keys(SKILLS)) {
    const rel = attempts.filter(a => by[a.mission]?.skills.includes(id)), ok = rel.filter(a => a.stars > 0), prac = ok.filter(a => isPractical(by[a.mission])), distinct = f => new Set(prac.filter(f).map(a => a.mission)).size;
    const solid = distinct(a => a.stars >= 2), best3 = distinct(a => a.stars === 3 && !a.hints), again = {}; for (const a of prac) if (a.stars >= 2) (again[a.mission] ||= new Set()).add(a.seed);
    const repeated = Object.values(again).filter(s => s.size > 1).length;
    const level = best3 >= 3 && solid >= 3 || best3 >= 2 && repeated >= 1 ? 4 : solid >= 2 ? 3 : prac.length ? 2 : ok.length ? 1 : 0;
    const total = missions.filter(m => m.skills.includes(id) && isPractical(m)).length;
    out[id] = { id, name: SKILLS[id], level, label: LEVEL_NAMES[level] || 'Not started', solid, best3, practical: new Set(prac.map(a => a.mission)).size, total, avg: rel.length ? rel.reduce((t, a) => t + a.score, 0) / rel.length : 0, next: ['Pass any mission that teaches this skill.', 'Pass a practical mission: reading and quizzes alone do not count.', 'Earn two stars on two different practical missions.', 'Earn three stars without hints on three practical missions, or on two plus a repeat under new conditions.', 'Highest level reached.'][level] };
  }
  return out;
}

export const ACHIEVEMENTS = [
  ['first-step', 'First step', 'Complete your first mission', f => f.done >= 1], ['ten', 'Finding your feet', 'Complete 10 missions', f => f.done >= 10], ['fifty', 'Deep in it', 'Complete 50 missions', f => f.done >= 50],
  ['clean', 'Clean sheet', 'Earn three stars without a hint', f => f.clean >= 1], ['clean20', 'Unassisted', 'Three stars without hints on 20 missions', f => f.clean >= 20], ['boss1', 'First gatekeeper', 'Beat a boss', f => f.bosses >= 1], ['boss5', 'Boss tamer', 'Beat five bosses', f => f.bosses >= 5],
  ['retry', 'Came back stronger', 'Turn a failed mission into a pass', f => f.comebacks >= 1], ['retry5', 'Persistent', 'Turn five failed missions into passes', f => f.comebacks >= 5],
  ['trade1', 'On the tape', 'Place an order on your main account', f => f.orders >= 1], ['stop', 'Seatbelt on', 'Place a stop-loss on your main account', f => f.stops >= 1], ['trades25', 'Seasoned', 'Close 25 simulated trades', f => f.trades >= 25],
  ['vault', 'Cold storage', 'Move assets into your cold vault', f => f.transfers >= 1], ['stake', 'Patient capital', 'Stake an asset', f => f.stakes >= 1], ['journal5', 'Reflective', 'Write five journal entries', f => f.journal >= 5], ['replay', 'Time traveller', 'Finish a market replay', f => f.replays >= 1],
  ['bt', 'Evidence first', 'Run a backtest', f => f.backtests >= 1], ['quant', 'Hands off', 'Run a paper automation for ten closed trades', f => f.autoTrades >= 10], ['streak7', 'Steady week', 'Seven-day learning streak', f => f.streak >= 7], ['streak30', 'Habit formed', 'Thirty-day learning streak', f => f.streak >= 30],
  ['worlds5', 'Well travelled', 'Pass at least one mission in five worlds', f => f.worlds >= 5], ['world', 'World complete', 'Pass every mission in a world', f => f.worldsDone >= 1], ['skill3', 'Competent', 'Reach Competent in a skill', f => f.skill3 >= 1], ['skill4x3', 'Consistent performer', 'Reach Consistent in three skills', f => f.skill4 >= 3],
  ['cert', 'Certified', 'Earn a career certificate', f => f.certs >= 1], ['tour', 'Competitor', 'Finish a weekly tournament', f => f.tournaments >= 1], ['genesis', 'Archaeologist', 'Find and pass the hidden mission', f => f.genesis],
  ...SPECIALISMS.map(s => [s.id, s.name, `Two stars or better on ${s.missions.length} security assessments`, f => s.missions.every(m => (f.best[m]?.stars || 0) >= 2), 'specialist']),
].map(([id, name, desc, test, kind = 'badge']) => ({ id, name, desc, test, kind }));

export function careers(best, skill, certs = [], missions = []) {
  const title = id => missions.find(m => m.id === id)?.title || id;
  return CAREERS.map(c => { const ms = [...c.missions, c.capstone].map(id => ({ id, title: title(id), ok: passed(best, id), capstone: id === c.capstone })), sk = Object.entries(c.skills).map(([id, need]) => ({ id, name: SKILLS[id], need, needLabel: LEVEL_NAMES[need], have: skill[id].level, haveLabel: skill[id].label, ok: skill[id].level >= need })), n = [...ms, ...sk], cert = certs.find(x => x.career_id === c.id); return { id: c.id, name: c.name, blurb: c.blurb, missions: ms, skills: sk, pct: n.filter(x => x.ok).length / n.length, ready: n.every(x => x.ok), cert: cert ? { code: cert.code, issued: cert.issued_at } : null }; });
}

/** Next missions, each with the reason it was chosen. Weaknesses come before novelty. */
export function recommend(missions, best, attempts, now, limit = 3) {
  const open = missions.filter(m => m.group !== 'event' && access(m, best, now).state !== 'locked'), out = [], add = (m, why, kind) => { if (m && out.length < limit && !out.some(x => x.id === m.id)) out.push({ id: m.id, title: m.title, world: m.world, level: m.level, minutes: m.minutes, difficulty: m.difficulty, why, kind }); };
  const recent = attempts.slice(0, 12), fail = recent.find(a => !a.stars && !passed(best, a.mission)); if (fail) add(open.find(m => m.id === fail.mission), 'You did not pass this one yet. It will have new numbers this time.', 'retry');
  const sk = skills(missions, attempts), weak = Object.values(sk).filter(s => s.level && s.avg < 0.7).sort((a, b) => a.avg - b.avg)[0];
  // Second chapters go deeper into a world that is already passed, so new worlds come first.
  const next = open.filter(m => m.world && !passed(best, m.id)).sort((a, b) => (a.chapter || 1) - (b.chapter || 1) || a.world - b.world || a.level - b.level);
  add(next[0], next[0]?.level === 1 ? 'Start of a new world.' : 'Next on your path.', 'path');
  if (weak) add(open.filter(m => m.skills.includes(weak.id) && (best[m.id]?.stars || 0) < 3).sort((a, b) => (best[a.id]?.stars || 0) - (best[b.id]?.stars || 0))[0], `${weak.name} is your weakest area right now (${Math.round(weak.avg * 100)}% average).`, 'weak');
  const other = next.find(m => m.world !== next[0]?.world); add(other, other && `Opens a different track: ${WORLDS[other.world - 1].name}.`, 'branch');
  add(open.filter(m => best[m.id] && best[m.id].stars < 3).sort((a, b) => a.minutes - b.minutes)[0], 'Improve this result to three stars.', 'improve'); add(next[1], 'Coming up next.', 'path'); return out;
}

/** Gentle streaks: one missed day per week is forgiven, and nothing is ever taken away. */
export function streak({ streak: n = 0, streak_day: last, grace_day: grace }, now) {
  const today = dayOf(now), toDay = d => (d ? dayOf(Date.parse(d + 'T00:00:00Z') / 1000) : null), l = toDay(last), g = toDay(grace);
  if (l === today) return null; const gap = l === null ? 99 : today - l;
  if (gap === 1) return { streak: n + 1, streak_day: isoDay(now), grace_day: grace || null };
  if (gap === 2 && (g === null || today - g >= 7)) return { streak: n + 1, streak_day: isoDay(now), grace_day: isoDay(now) };
  return { streak: 1, streak_day: isoDay(now), grace_day: grace || null };
}
export const streakAlive = ({ streak_day: last }, now) => !!last && dayOf(now) - dayOf(Date.parse(last + 'T00:00:00Z') / 1000) <= 2;
