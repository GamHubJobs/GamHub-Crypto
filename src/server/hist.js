// Lazy access to the bundled historical data sets (real prices, see docs/MARKET_DATA.md).
const FILES = {
  'covid-2020': () => import('../../data/historical/covid-2020.json', { with: { type: 'json' } }), 'may-2021': () => import('../../data/historical/may-2021.json', { with: { type: 'json' } }), 'terra-2022': () => import('../../data/historical/terra-2022.json', { with: { type: 'json' } }),
  'ftx-2022': () => import('../../data/historical/ftx-2022.json', { with: { type: 'json' } }), 'bull-2020': () => import('../../data/historical/bull-2020.json', { with: { type: 'json' } }), daily: () => import('../../data/historical/daily.json', { with: { type: 'json' } }),
};
export const SETS = Object.keys(FILES);
const cache = {};
export async function loadSet(id) { if (!FILES[id]) throw new Error('Unknown data set'); return (cache[id] ||= (await FILES[id]()).default); }
export async function histFor(ids) { const got = Object.fromEntries(await Promise.all(ids.map(async i => [i, await loadSet(i)]))); return (set, sym) => got[set]?.series[sym]?.map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v })) || null; }
