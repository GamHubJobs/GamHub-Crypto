// Product configuration. Environment variables and the admin panel override these values (see docs/CONFIGURATION.md).
import { PROMO_DEFAULTS } from './core/promo.js';
export const CONFIG = {
  name: 'GamHub Crypto Sim', startCash: '10000', practiceCash: '10000', maxLeverage: 20,
  limits: { rpc: 180, order: 40, start: 30, mentor: 12, public: 240 }, // requests per minute
  quoteMaxAge: 60, // seconds; older reference prices cannot be traded on
  leaderboard: { minTrades: 10, minDays: 7, minMissions: 10 },
  promo: PROMO_DEFAULTS, // Bybit and Telegram links are intentionally blank until the owner sets them
};
