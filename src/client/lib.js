// Small view toolkit: escaped templates, delegated events, formatting, dialogs, toasts.
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v).replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' })[c]);
const part = v => (v === null || v === undefined || v === false || v === true ? '' : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : esc(v));
/** Tagged template. Every interpolated value is escaped unless it is itself an html`` result. */
export const html = (s, ...v) => new Safe(s.reduce((o, x, i) => o + x + (i < v.length ? part(typeof v[i] === 'boolean' && x.endsWith('="') ? String(v[i]) : v[i]) : ''), ''));
export const raw = s => new Safe(s);
/** Mission text supports **bold** only. */
export const md = t => new Safe(esc(t ?? '').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/`(.+?)`/g, '<code>$1</code>'));
export const mdc = t => new Safe(String(t ?? '').split(/\n{2,}/).map(p => (/^\s*[-*] /m.test(p) ? '<ul>' + p.split('\n').filter(Boolean).map(l => `<li>${md(l.replace(/^\s*[-*] /, '')).s}</li>`).join('') + '</ul>' : `<p>${md(p.replace(/^#+ /, '')).s}</p>`)).join(''));
export const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)];
export const put = (el, t) => { el.innerHTML = part(t); return el; };
/** Delegated events: elements carry data-a="name"; handlers receive (element, event). */
export function on(root, h) {
  const run = ev => { const el = ev.target.closest?.('[data-a]'); if (!el || !root.contains(el) || !h[el.dataset.a] || el.getAttribute('aria-disabled') === 'true') return; const t = el.tagName, want = t === 'FORM' ? 'submit' : t === 'SELECT' || (t === 'INPUT' && ['checkbox', 'radio'].includes(el.type)) ? 'change' : t === 'INPUT' || t === 'TEXTAREA' ? 'input' : 'click'; if (ev.type !== want) return; if (want === 'submit' || (want === 'click' && t !== 'A')) ev.preventDefault(); h[el.dataset.a](el, ev); };
  root.onclick = root.onsubmit = root.onchange = root.oninput = run;
}
export const form = el => Object.fromEntries([...new FormData(el)].map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]));

// ---- Formatting ----
const nf = (o, l = 'en-US') => new Intl.NumberFormat(l, o), f0 = nf({ maximumFractionDigits: 0 }), f2 = nf({ minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const dp = p => (p >= 1000 ? 2 : p >= 10 ? 2 : p >= 1 ? 3 : p >= 0.01 ? 5 : 8);
export const usd = (x, d = 2) => (x == null || !Number.isFinite(+x) ? '–' : `${x < 0 ? '−' : ''}$${nf({ minimumFractionDigits: Math.min(d, 2), maximumFractionDigits: d }).format(Math.abs(x))}`);
export const price = x => (x == null ? '–' : usd(x, dp(Math.abs(x))));
export const big = x => (x == null ? '–' : '$' + nf({ notation: 'compact', maximumFractionDigits: 2 }).format(x));
export const signed = x => (x == null ? '–' : `${x > 0 ? '+' : x < 0 ? '−' : ''}$${f2.format(Math.abs(x))}`);
export const pct = (x, d = 1) => (x == null || !Number.isFinite(+x) ? '–' : `${(x * 100).toFixed(d).replace('-', '−')}%`);
export const spct = (x, d = 2) => (x == null || !Number.isFinite(+x) ? '–' : (x > 0 ? '+' : '') + pct(x, d));
export const qty = x => (x == null ? '–' : nf({ maximumSignificantDigits: 7, maximumFractionDigits: 8 }).format(+x));
export const int = x => f0.format(x);
/** Direction is always shown with a symbol and sign as well as colour. */
export const delta = (x, f = spct) => html`<span class="${x > 0 ? 'up' : x < 0 ? 'dn' : 'mut'}">${x > 0 ? '▲ ' : x < 0 ? '▼ ' : ''}${f(x)}</span>`;
export const when = t => new Date(typeof t === 'number' ? t * 1000 : t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const day = t => new Date(typeof t === 'number' ? t * 1000 : t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const ago = t => { const s = Math.max(0, Date.now() / 1000 - (typeof t === 'number' ? t : Date.parse(t) / 1000)); return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`; };
/** Bar length: 3600 becomes "1h". */
export const barLen = s => (typeof s !== 'number' ? s : s >= 86400 ? `${s / 86400}d` : s >= 3600 ? `${s / 3600}h` : `${s / 60}m`);
export const left = t => { const s = Math.max(0, t - Date.now() / 1000); return s < 3600 ? `${Math.ceil(s / 60)} min` : s < 172800 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} days`; };
export const short = a => (a && a.length > 20 ? `${a.slice(0, a.startsWith('sim:') ? 12 : 8)}…${a.slice(-6)}` : a);

// ---- Icons (original, 24px stroke) ----
const I = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', map: 'M4 18c4 0 3-6 8-6s4-6 8-6M4 18h.01M12 12h.01M20 6h.01', chart: 'M4 20V4M4 20h16M8 16v-4M8 9V7M12 14V8M16 12V6M16 16v-1', wallet: 'M4 7h14a2 2 0 012 2v8a2 2 0 01-2 2H6a2 2 0 01-2-2zM4 7l11-3v3M16 13h.01', pie: 'M12 3v9h9A9 9 0 1112 3zM16 3.9A9 9 0 0120.1 8H16z', blocks: 'M4 4h6v6H4zM14 14h6v6h-6zM10 7h4a3 3 0 013 3v4',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.500-1-8-4-8-9V6zM9 12l2 2 4-4', drop: 'M12 3c4 5 6 8 6 11a6 6 0 01-12 0c0-3 2-6 6-11zM9 15a3 3 0 003 3', cpu: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4', replay: 'M4 12a8 8 0 108-8H7M10 1L7 4l3 3M12 8v4l3 2', search: 'M11 4a7 7 0 110 14 7 7 0 010-14zM16 16l5 5', book: 'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v13c-3-1-6-1-8 1-2-2-5-2-8-1zM12 6v13', case: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16', trophy: 'M8 4h8v6a4 4 0 01-8 0zM8 6H4c0 4 2 5 4 5M16 6h4c0 4-2 5-4 5M12 14v4M8 20h8', pen: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4', pulse: 'M3 12h4l3-7 4 14 3-7h4', chat: 'M4 5h16v11H10l-5 4v-4H4z', user: 'M12 4a4 4 0 110 8 4 4 0 010-8zM4 21c1-5 4-7 8-7s7 2 8 7',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3', check: 'M5 13l4 4L19 7', x: 'M6 6l12 12M18 6L6 18', alert: 'M12 4l9 16H3zM12 10v4M12 17h.01', bell: 'M6 17V11a6 6 0 0112 0v6l2 1H4zM10 21h4', more: 'M5 6h14M5 12h14M5 18h14', arrow: 'M5 12h14M13 6l6 6-6 6', back: 'M19 12H5M11 6l-6 6 6 6', flag: 'M6 21V4h11l-2 4 2 4H6', clock: 'M12 4a8 8 0 110 16 8 8 0 010-16zM12 8v4l3 2', copy: 'M8 8h11v12H8zM5 16V4h11', ext: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6', plus: 'M12 5v14M5 12h14', crown: 'M4 18h16l1-11-5 4-4-6-4 6-5-4z', send: 'M4 12l16-8-5 16-3-6z', info: 'M12 4a8 8 0 110 16 8 8 0 010-16zM12 11v5M12 8h.01', gear: 'M12 9a3 3 0 110 6 3 3 0 010-6zM12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.200 2.200M16.200 16.200l2.200 2.200M18.400 5.600l-2.200 2.200M7.800 16.200l-2.200 2.200', bulb: 'M9 17h6M10 21h4M8 14a6 6 0 118 0c-1 1-1 2-1 3H9c0-1 0-2-1-3z', play: 'M8 5l11 7-11 7z', pause: 'M8 5v14M16 5v14', fire: 'M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 1-3-1-5 1-9z', out: 'M10 4H4v16h6M14 8l4 4-4 4M18 12H9',
};
export const icon = (n, cls = '') => new Safe(`<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${I[n] || I.info}"/></svg>`);
const STAR = 'M12 2.500l2.900 6.200 6.800.8-5 4.700 1.300 6.700L12 17.600l-6 3.300 1.300-6.700-5-4.700 6.800-.8z';
export const stars = (n, cls = '') => html`<span class="stars ${cls}" role="img" aria-label="${n} of 3 stars">${[1, 2, 3].map(i => raw(`<svg viewBox="0 0 24 24" aria-hidden="true" class="${i <= n ? 'on' : ''}"><path d="${STAR}"/></svg>`))}</span>`;
export const bar = (v, cls = '', label = '') => html`<div class="bar ${cls}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(v * 100)}" aria-label="${label || 'Progress'}"><i style="width:${Math.max(0, Math.min(100, v * 100)).toFixed(1)}%"></i></div>`;
/** Data provenance. Every market figure in the product carries one of these. */
export const MODES = { live: ['Live reference', 'Real market prices from a public source, used as a reference. Your trades stay simulated.'], sim: ['Synthetic market', 'Prices generated by GamHub. They are not real market prices.'], scenario: ['Scenario', 'A fictional market written for this lesson.'], historical: ['Historical', 'Real past prices.'], stale: ['Out of date', 'The last known live price. It cannot be traded on.'] };
export const badge = (mode, extra = '') => html`<span class="mode ${mode}" title="${MODES[mode][1]}"><i></i>${MODES[mode][0]}${extra ? html`<em>${extra}</em>` : ''}</span>`;
export const dataBadge = d => (!d.at && !d.stale ? '' : badge(d.stale ? 'stale' : d.mode === 'live' ? 'live' : 'sim', d.at ? `${d.mode === 'live' ? 'as of ' : ''}${new Date(d.at * 1000).toLocaleTimeString('en-GB')}` : 'no price yet'));
export const empty = (t, sub, act = '') => html`<div class="empty"><strong>${t}</strong><p>${sub}</p>${act}</div>`;
const AV = ['#2fc6b0', '#e9b44c', '#338ced', '#e76624', '#9887ef', '#e24d8b'];
/** Avatars are generated geometry, no image uploads. */
export const avatar = (n = 0, s = 32) => { const a = AV[n % 6], b = AV[(n + 2) % 6], k = n >= 6; return raw(`<svg class="av" width="${s}" height="${s}" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#16252c"/>${k ? `<path d="M6 24L16 6l10 18z" fill="${a}"/><circle cx="16" cy="19" r="4" fill="${b}"/>` : `<rect x="7" y="7" width="11" height="11" rx="2" fill="${a}"/><circle cx="20" cy="20" r="6" fill="${b}"/>`}</svg>`); };

// ---- Overlays ----
let toastBox; export function toast(text, tone = '') { toastBox ||= document.body.appendChild(Object.assign(document.createElement('div'), { className: 'toasts', role: 'status', ariaLive: 'polite' })); const el = document.createElement('div'); el.className = 'toast ' + tone; put(el, html`${icon(tone === 'bad' ? 'alert' : tone === 'win' ? 'trophy' : 'check')}<span>${text}</span>`); toastBox.append(el); setTimeout(() => el.classList.add('out'), 4200); setTimeout(() => el.remove(), 4600); }
/** Modal built on <dialog>: focus trap, Escape and background inertness come from the browser. Returns {el, close, done}. */
export function dialog(content, { cls = '', handlers = {}, label = 'Dialog' } = {}) {
  const el = document.createElement('dialog'), last = document.activeElement; el.className = 'dlg ' + cls; el.setAttribute('aria-label', label); put(el, content); document.body.append(el); let res; const done = new Promise(r => (res = r)), close = v => { if (!el.isConnected) return; el.close(); el.remove(); document.documentElement.classList.toggle('locked', !!$('dialog[open]')); last?.focus?.(); res(v); };
  on(el, { close: () => close(null), ...Object.fromEntries(Object.entries(handlers).map(([k, f]) => [k, (e, ev) => f(e, ev, close)])) }); el.addEventListener('cancel', e => { e.preventDefault(); close(null); }); el.addEventListener('mousedown', e => { if (e.target === el && !cls.includes('full')) close(null); }); el.showModal(); document.documentElement.classList.add('locked'); return { el, close, done };
}
export const confirmBox = (title, body, yes = 'Confirm', tone = '') => dialog(html`<h2>${title}</h2><div class="stack">${body}</div><div class="row end"><button class="btn ghost" data-a="close">Cancel</button><button class="btn ${tone}" data-a="ok" autofocus>${yes}</button></div>`, { label: title, handlers: { ok: (_, __, c) => c(true) } }).done;
export async function copy(t) { try { await navigator.clipboard.writeText(t); toast('Copied'); } catch { toast('Could not copy. Select the text instead.', 'bad'); } }
/** Run an async action with the button disabled and errors shown. */
export async function busy(btn, fn) { if (btn?.dataset.busy) return; if (btn) { btn.dataset.busy = 1; btn.setAttribute('aria-disabled', 'true'); } try { return await fn(); } catch (e) { if (!e.quiet) toast(e.message, 'bad'); } finally { if (btn) { delete btn.dataset.busy; btn.removeAttribute('aria-disabled'); } } }
