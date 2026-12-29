// SimChain: the simulated blockchain behind the wallet and explorer. Background activity is generated from the block
// height; the learner's own transfers are placed into blocks by time. Nothing here touches a real network, and
// addresses carry a "sim:" prefix so nobody can send real funds to them.
import { rng } from './rng.js';
import { ASSETS } from './market.js';
export const GENESIS = Date.UTC(2026, 0, 1) / 1000, BLOCK_SECS = 12, NET = 'SimChain (educational network)';
export const height = t => Math.max(0, Math.floor((t - GENESIS) / BLOCK_SECS)), timeOf = h => GENESIS + h * BLOCK_SECS;
const hx = (n, w) => n.toString(16).padStart(w, '0'), POOL = 240, SY = Object.keys(ASSETS);
export const address = (account, bucket) => 'sim:0x' + rng(`addr|${account}|${bucket}`).hex(40);
const poolAddr = i => 'sim:0x' + hx(i, 4) + rng('pool|' + i).hex(36);
export const label = a => { const i = parseInt(a.slice(6, 10), 16); return i < POOL && poolAddr(i) === a ? (i < 3 ? ['Exchange hot wallet', 'Bridge contract', 'Lending pool'][i] : null) : undefined; };
export function block(h, now) {
  if (!(Number.isInteger(h) && h >= 0) || timeOf(h) > now) return null; const r = rng('blk|' + h), n = 2 + r.int(0, 5), txs = [];
  for (let i = 0; i < n; i++) { const a = r.int(0, POOL - 1), b = (a + 1 + r.int(0, POOL - 2)) % POOL, sym = r.pick(SY), usd = Math.exp(r.range(2, 11)); txs.push({ hash: '0x' + hx(h, 8) + hx(i, 2) + r.hex(54), height: h, time: timeOf(h), from: poolAddr(a), to: poolAddr(b), asset: sym, amount: +(usd / ASSETS[sym].base).toPrecision(4), fee: +(0.0004 * r.range(0.5, 3)).toFixed(6), status: 'confirmed', method: a === 2 || b === 2 ? 'supply' : a === 1 || b === 1 ? 'bridge' : 'transfer' }); }
  return { height: h, time: timeOf(h), hash: '0x' + rng('bh|' + h).hex(64), parent: h ? '0x' + rng('bh|' + (h - 1)).hex(64) : '0x' + '0'.repeat(64), producer: 'sim-validator-' + r.int(1, 64), txs };
}
/** A learner transfer as an explorer record. */
export function ownTx(accountId, t, now) { const h = height(t.confirmAt), done = now >= t.confirmAt, conf = done ? Math.max(1, height(now) - h + 1) : 0; return { hash: t.hash, height: done ? h : null, time: t.sent, from: address(accountId, t.from), to: address(accountId, t.to), asset: t.asset, amount: Number(t.qty), fee: Number(t.fee), status: done ? 'confirmed' : 'pending', confirmations: conf, eta: done ? 0 : Math.max(0, t.confirmAt - now), method: 'transfer', mine: true, direction: `${t.from === 'vault' ? 'Cold vault' : 'Hot wallet'} to ${t.to === 'vault' ? 'cold vault' : 'hot wallet'}` }; }
export function search(q, { now, own = [], addresses = {} }) {
  q = String(q || '').trim(); const tip = height(now);
  if (/^\d{1,9}$/.test(q)) { const b = block(+q, now); if (!b) return { kind: 'none', message: `Block ${q} does not exist yet. The latest is ${tip}.` }; b.txs = [...own.filter(t => t.height === b.height), ...b.txs]; return { kind: 'block', block: b, tip }; }
  if (/^0x[0-9a-f]{64}$/i.test(q)) { const mine = own.find(t => t.hash === q); if (mine) return { kind: 'tx', tx: mine, tip }; const b = block(parseInt(q.slice(2, 10), 16), now), t = b?.txs.find(x => x.hash === q.toLowerCase()); return t ? { kind: 'tx', tx: { ...t, confirmations: tip - t.height + 1 }, tip } : { kind: 'none', message: 'No transaction with that hash. A real explorer says the same for a mistyped hash or one on another network.' }; }
  if (/^sim:0x[0-9a-f]{40}$/i.test(q)) {
    const mine = Object.entries(addresses).find(([, a]) => a === q); if (mine) return { kind: 'address', address: q, label: mine[0], mine: true, txs: own.filter(t => t.from === q || t.to === q), tip };
    const l = label(q); if (l === undefined) return { kind: 'address', address: q, label: null, txs: [], tip, note: 'No activity. An empty history is normal for a new address, and it is also what a mistyped address looks like.' };
    const txs = []; for (let h = tip; h > tip - 1500 && h >= 0 && txs.length < 25; h--) for (const t of block(h, now).txs) if (t.from === q || t.to === q) txs.push(t); return { kind: 'address', address: q, label: l, txs, tip };
  }
  return { kind: 'none', message: 'Enter a block number, a transaction hash (0x…) or a SimChain address (sim:0x…).' };
}
