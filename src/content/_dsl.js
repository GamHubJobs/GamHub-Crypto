// Authoring shorthand. Everything these helpers return is plain JSON-serialisable data.
export const B = (t, ...body) => ({ k: 'brief', t, body });
export const C = (q, opts, x = {}) => ({ k: 'choice', q, opts: opts.map(([p, t, why, set]) => ({ p, t, why, ...(set && { set }) })), ...x });
export const M = (q, opts, x = {}) => ({ k: 'choice', multi: true, q, opts: opts.map(([ok, t, why]) => ({ ok: !!ok, t, why })), ...x });
export const N = (q, ans, why, x = {}) => ({ k: 'num', q, ans, why, ...x });
export const O = (q, items, why, x = {}) => ({ k: 'order', q, items, why, ...x });
export const S = (q, buckets, items, x = {}) => ({ k: 'sort', q, buckets, items: items.map(([t, b, why]) => ({ t, b, why })), ...x });
export const W = (q, x = {}) => ({ k: 'write', q, ...x });
export const G = (t, cond, x = {}) => ({ t, if: cond, ...x });
export const MK = (t, body, scn, x = {}) => ({ k: 'market', t, body, scn, ...x });
export const world = (n, list) => list.map(([stage, title, desc, meta, steps], i) => ({
  id: `w${n}-${String(i + 1).padStart(2, '0')}`, world: n, level: i + 1, stage, title, desc, difficulty: meta.d, minutes: meta.min || 5, skills: meta.sk, objectives: meta.obj,
  requires: meta.only || [...(i ? [`w${n}-${String(i).padStart(2, '0')}`] : []), ...(meta.req || [])], ...(meta.p && { params: meta.p }), ...(meta.dv && { derive: meta.dv }), ...(meta.stars && { stars: meta.stars }), recap: meta.recap || '', steps,
}));
/** Extra levels for a world, numbered from `start`. The first one opens after `after`. */
export const chapter = (n, start, after, list) => { const id = i => `w${n}-${String(start + i).padStart(2, '0')}`; return world(n, list).map((m, i) => ({ ...m, id: id(i), level: start + i, chapter: 2, requires: i ? [id(i - 1)] : after })); };
