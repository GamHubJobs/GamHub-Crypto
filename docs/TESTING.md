# Testing

| Suite | Size | Covers |
|---|---|---|
| `npm test` | 47 tests | Decimal maths, orders, futures, liquidation, funding, ledger balance over random sequences, all missions for solvability and new numbers, unlocking, XP, pop-up timing and links, price validation and failover, tokens, encryption |
| `npm run test:integration` | 21 tests | The real API and PostgreSQL: one allocation, access rules, forged input, parallel orders, long absences, outages, events, certificates, admin, replay secrecy, deletion |
| `npm run test:e2e` | 17 tests | A real browser: sign up, mission, unlock, trade, transfer, sign out, sign in, progress kept; terminal, labs, competition, admin, pop-ups, guest, keyboard; every page on desktop, 390 px and small phones for errors, overflow and WCAG A/AA rules |

Run part of the browser suite by name: `npm run test:e2e -- journey pop-ups`. Screenshots go to `tests/e2e/shots`.

The tests start their own database. To use another, set `TEST_DATABASE_URL` to an **empty test database**, never production. Prices in tests are fixed and no outside site is contacted.

## Not covered by automated tests

- Real Supabase Auth emails and a real Vercel deployment
- Screen reader use by a person (automated rules find only part of the problems)
- Safari and Firefox
- Load on a deployed environment
- A paid AI request with a real key
