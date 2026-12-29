// Promotional pop-up scheduler. Pure: (config, memory, context) -> which promo to show, if any.
export const PROMO_DEFAULTS = {
  enabled: true, order: ['bybit', 'telegram'], minMinutesBetween: 1440, maxPerSession: 1, firstDelaySeconds: 45, minSessions: 2,
  items: {
    // Leave url empty until the owner supplies the real links. A promotion with no valid URL is never shown.
    bybit: { enabled: true, url: '', cooldownHours: 168, headline: 'Looking at real exchanges next?', body: 'Bybit is a cryptocurrency exchange. If you decide to explore one after practising here, you can visit it through our link.', points: ['Compare fees, products and terms before you register anywhere', 'Practise here for as long as you like: nothing in this simulator needs an exchange account', 'Real trading can lose real money, including everything you put in'], cta: 'Visit Bybit', disclosure: 'Affiliate link. GamHub may earn a commission if you register through it. GamHub is independent and not endorsed by or partnered with Bybit. 18+ only, and not available in every country.' },
    telegram: { enabled: true, url: '', cooldownHours: 168, headline: 'Learn alongside other people', body: 'Join the GamHub community on Telegram.', points: ['Talk through missions and simulated trades', 'Learning resources and study groups', 'Announcements and platform updates', 'Market discussion, for education only'], cta: 'Join Telegram Community', disclosure: 'Opens Telegram in a new tab. Admins will never message you first, ask for a recovery phrase, or ask for money.' },
  },
};
const HOSTS = { bybit: /(^|\.)(bybit|bybitglobal)\.(com|eu|nl|kz|ae|ge|com\.tr|com\.hk)$/, telegram: /(^|\.)(t\.me|telegram\.(me|org|dog))$/ };
/** Only https links on the expected host are accepted, so a mis-edited config cannot send people elsewhere. */
export function validPromoUrl(id, url) { try { const u = new URL(url); return u.protocol === 'https:' && !u.username && HOSTS[id].test(u.hostname); } catch { return false; } }
export const mergePromo = (base, over = {}) => ({ ...base, ...over, items: Object.fromEntries(Object.entries(base.items).map(([k, v]) => [k, { ...v, ...(over.items?.[k] || {}) }])) });
/**
 * memory: { last: ms, lastId, seen: {id: ms}, sessions } persisted on the device; session: { shown } for this visit.
 * ctx: { now (ms), startedAt (ms), busy }
 */
export function nextPromo(cfg, memory, session, ctx) {
  if (!cfg?.enabled || ctx.busy || session.shown >= cfg.maxPerSession) return null;
  if ((memory.sessions || 1) < cfg.minSessions || ctx.now - ctx.startedAt < cfg.firstDelaySeconds * 1000) return null;
  if (memory.last && ctx.now - memory.last < cfg.minMinutesBetween * 60000) return null;
  const list = cfg.order.filter(id => cfg.items[id]?.enabled && validPromoUrl(id, cfg.items[id].url)); if (!list.length) return null;
  const at = cfg.order.indexOf(memory.lastId), turn = [...cfg.order.slice(at + 1), ...cfg.order.slice(0, at + 1)].filter(id => list.includes(id));
  return turn.find(id => !memory.seen?.[id] || ctx.now - memory.seen[id] >= cfg.items[id].cooldownHours * 3600000) || null;
}
export function validatePromo(p) {
  const e = [], int = (v, lo, hi, n) => { if (!(Number.isFinite(v) && v >= lo && v <= hi)) e.push(`${n} must be between ${lo} and ${hi}`); }, str = (v, max, n) => { if (typeof v !== 'string' || !v.trim() || v.length > max) e.push(`${n} is required (max ${max} characters)`); };
  if (!p || typeof p !== 'object' || !p.items) return ['Invalid configuration']; int(p.minMinutesBetween, 30, 43200, 'Minutes between pop-ups'); int(p.maxPerSession, 0, 3, 'Pop-ups per session'); int(p.firstDelaySeconds, 10, 3600, 'First delay'); int(p.minSessions, 1, 50, 'Minimum visits');
  if (!Array.isArray(p.order) || [...p.order].sort().join() !== 'bybit,telegram') e.push('Rotation order must list both promotions once');
  for (const id of ['bybit', 'telegram']) { const i = p.items[id] || {}; int(i.cooldownHours, 1, 8760, `${id} cooldown`); str(i.headline, 80, `${id} headline`); str(i.body, 300, `${id} description`); str(i.cta, 40, `${id} button label`); str(i.disclosure, 400, `${id} disclosure`); if (!Array.isArray(i.points) || i.points.length > 6 || i.points.some(x => typeof x !== 'string' || x.length > 140)) e.push(`${id} points are invalid`); if (i.url && !validPromoUrl(id, i.url)) e.push(`${id} link must be an https link on the official ${id === 'bybit' ? 'Bybit' : 'Telegram'} domain`); }
  if (!/affiliate/i.test(p.items.bybit?.disclosure || '')) e.push('The Bybit disclosure must say that it is an affiliate link'); return e;
}
