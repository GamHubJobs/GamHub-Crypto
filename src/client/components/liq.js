import * as F from '../../core/futures.js'; import { d, num } from '../../core/dec.js';
/** Estimated isolated liquidation price per unit of notional at a given leverage. */
export const liquidationPrice = (side, px, lev, notional = 1000) => { const q = d((notional / px).toFixed(8)); if (q <= 0n) return 0; return num(F.liquidationPrice(side, q, d(px), F.initialMargin(q, d(px), lev))); };
