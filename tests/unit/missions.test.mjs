import test from 'node:test'; import assert from 'node:assert/strict'; import { MISSIONS, WORLDS, CAREERS, SPECIALISMS, GATES, SKILLS } from '../../src/content/index.js'; import { validateMission, start, act, result, PRACTICAL, xpFor } from '../../src/core/mission.js'; import { solve } from '../helpers/solve.mjs';
const SEEDS = [...Array.from({ length: Number(process.env.SEEDS || 12) }, (_, i) => 's' + (i + 1))], by = Object.fromEntries(MISSIONS.map(m => [m.id, m]));
test('all missions are valid, unique, serialisable data with known skills and prerequisites', () => {
  assert.equal(new Set(MISSIONS.map(m => m.id)).size, MISSIONS.length);
  for (const m of MISSIONS) { assert.deepEqual(validateMission(m), [], m.id); assert.deepEqual(JSON.parse(JSON.stringify(m)), JSON.parse(JSON.stringify(structuredClone(m)))); for (const s of m.skills) assert.ok(SKILLS[s], `${m.id}: ${s}`); for (const r of m.requires) assert.ok(by[r], `${m.id} requires ${r}`); }
  for (const id of [...WORLDS.flatMap(w => w.requires), ...CAREERS.flatMap(c => [...c.missions, c.capstone]), ...SPECIALISMS.flatMap(c => c.missions), ...Object.values(GATES).map(g => g.mission)]) assert.ok(by[id], id);
});
test('prerequisites form no cycles and everything is reachable', () => { const done = new Set(); let n = -1; while (done.size !== n) { n = done.size; for (const m of MISSIONS) { const w = WORLDS.find(x => x.id === m.world); if ([...m.requires, ...(w?.requires || [])].every(r => done.has(r))) done.add(m.id); } } assert.deepEqual(MISSIONS.filter(m => !done.has(m.id)).map(m => m.id), []); });
test('every world ends with a multi-step boss and most missions are practical', () => { for (const w of WORLDS) { const l = MISSIONS.filter(m => m.world === w.id); assert.equal(l.at(-1).stage, 'boss'); assert.ok(l.at(-1).steps.length >= 4); } const pr = MISSIONS.filter(m => m.steps.some(s => PRACTICAL.has(s.k))); assert.ok(pr.length / MISSIONS.length > 0.55, `${pr.length}/${MISSIONS.length}`); });
test('a careful player can earn three stars on every mission, on every tested seed', () => { const bad = []; for (const m of MISSIONS) for (const s of SEEDS) { const x = solve(m, s); if (x.r.stars < 3) bad.push(`${s} ${m.id} ${x.r.stars}* ${x.r.score} ${x.r.failed || ''} :: ${x.log.join(' || ')}`); } assert.equal(bad.length, 0, '\n' + bad.join('\n')); });
test('a careless player never passes', () => { const bad = []; for (const m of MISSIONS) for (const s of SEEDS.slice(0, 3)) { const x = solve(m, s, 'worst'); if (x.r.stars > 0) bad.push(`${m.id} ${s} ${x.r.stars}* ${x.r.score}`); } assert.deepEqual(bad, []); });
test('attempts are reproducible from seed and actions', () => { for (const id of ['w3-10', 'w4-10', 'w5-07']) assert.deepEqual(solve(by[id], 'z').rt, solve(by[id], 'z').rt); });
test('public view never leaks answers, seeds or future prices', () => {
  for (const m of MISSIONS) solve(m, 'secret-seed-77', 'best', (v, s, rt) => {
    const t = JSON.stringify(v); assert.ok(!t.includes('secret-seed-77'), m.id); for (const k of ['"why"', '"ans"', '"demo"', '"bad"', '"p":', '"ok":', '"set"', '"reveal"', '"seed":']) assert.ok(!t.includes(k), `${m.id} step ${rt.i} leaks ${k}`);
    if (s.k === 'market') for (const c of Object.values(v.step.series)) assert.equal(c.length, (m.steps[rt.mkt.src].scn.warmup || 60) + rt.mkt.bar, 'only elapsed bars are visible');
  });
});
test('hints cap a mission at two stars; malformed actions are rejected without corrupting state', () => {
  const m = by['w1-04']; let rt = start(m, 'a'); act(m, rt, { type: 'next' }); act(m, rt, { type: 'hint' }); rt.status = 'done'; rt.scores = [{ cat: 'x', got: 1, of: 1 }]; assert.equal(result(m, rt).stars, 2); assert.ok(result(m, rt).capped);
  const c = by['w1-01']; rt = start(c, 'a'); act(c, rt, { type: 'next' }); for (const a of [{ pick: 99 }, { pick: -1 }, { pick: '0' }, { pick: null }, {}, { type: 'next' }, { type: 'finish' }, { score: 1, stars: 3 }]) assert.throws(() => act(c, rt, a)); assert.equal(rt.scores.length, 0); assert.equal(xpFor(c, 0), 0);
});
