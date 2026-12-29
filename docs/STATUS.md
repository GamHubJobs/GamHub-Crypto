# Status report

Version 1.0.0, 29 December 2026. This compares the product with the original brief.

**In short:** the application is built and passes its own tests on a local PostgreSQL database and with real public prices. It has **not** been deployed, connected to a real Supabase project, or reviewed by an independent security specialist. Do those three things before you call it production-ready.

## Completion matrix

"Tested" means covered by automated tests that ran and passed, unless the notes say otherwise.

### Fully implemented and tested

| Area | What works |
|---|---|
| Virtual capital and ledger | $10,000 allocated once, double-entry ledger, decimal arithmetic, request keys against duplicates |
| Spot trading | Market, limit, stop and stop + target orders, modelled book, fees, slippage, partial fills, cancelling, history |
| Futures | Long and short, isolated and cross margin, funding, liquidation, partial close, exits, margin alerts |
| Portfolio and DCA lab | Allocation, targets, drawdown, volatility, comparison with holding; DCA on real daily history |
| Wallet and explorer | Hot wallet and cold vault, simulated transfers with confirmations, blocks, transactions, addresses |
| Mission engine | 141 missions as data, 16 step types, new numbers on every attempt, hints, stars, recovery after interruption |
| Curriculum | 129 levels in ten worlds, 20 bosses, seven capstones, a campaign, behaviour, seasonal, daily, weekly and hidden missions |
| Progression | Prerequisites, XP, levels, skills passport, achievements, specialisms, seven careers, verifiable certificates |
| Security, contract, DeFi and research labs | Working exercises and adjustable simulations |
| Strategy Lab | Rule builder, backtest with costs and unseen data, paper automation with logs, pause and stop |
| Market replay | Five real historical periods, blind mode, later prices never sent to the browser |
| Social | Four leaderboards, weekly tournament, friend challenges |
| Journal, behaviour analysis, rule-based mentor | Work without any AI service |
| Pop-ups | Two separate full-screen pop-ups, rotation, waiting times, admin settings, never during tasks |
| Administration | Mission editor with checks, mission quality figures, pop-ups, notice, ledger check |
| Interface | Every page checked at desktop, 390 px and 320 px for overflow, script errors and automated WCAG A/AA rules |
| Guest mode | The learning product without an account |

### Implemented, waiting for your configuration

| Area | What it needs | Checked so far |
|---|---|---|
| Accounts and database | A Supabase project | Local PostgreSQL and a local stand-in for sign-in |
| Hosting | A Vercel project | Production build only |
| Bybit pop-up | Your affiliate link | Test link |
| Telegram pop-up | Your community link | Test link |
| AI mentor with a learner's own key | `AI_KEY_ENCRYPTION_SECRET` and a paid key | Encryption and failures; no paid request was made |
| First administrator | One SQL statement, see [Deployment](DEPLOYMENT.md) | Tested locally |
| Security contact | An address in [Security](SECURITY.md) | Placeholder |

### Partially implemented

| Area | Present | Missing |
|---|---|---|
| Levels per world | 12 to 15 in worlds 1 to 9, eight in world 10 | The brief suggests 20 to 30. It also asks for no superficial levels, so none were added to reach a number |
| Administration | Missions, pop-ups, notice | Worlds, achievements, careers and schedules are edited in code, not on a page |
| Learning analytics | Pass rate, score, hints, early exits and time per mission | Retention over time, common wrong answers, improvement by group |
| Leaderboards | Learning, mastery, risk-adjusted, tournament | Separate rankings for bosses and consistency |
| Staking | Rewards, lock-up, exit delay | Slashing is taught in missions, but never happens to your own stake |
| DCA lab | Real daily history | Synthetic markets |
| Long crisis campaigns | One eight-stage campaign, crisis bosses and replays | Several separate crisis campaigns |
| Monitoring | Error and request logs, health check, ledger check | No alerting service is connected |

### Not implemented

| Area | Reason |
|---|---|
| Decisions against a real-time clock | Market missions move bar by bar. A clock would disadvantage people who read slowly or use assistive technology |
| Email or phone notifications | Not in the brief; notices appear in the app |

### Blocked by something outside the project

| Area | Blocked by |
|---|---|
| Pushing to GitHub from the build session | The Claude GitHub App has no access to this repository |
| Tests in Safari and Firefox, and on real phones | Not available in the build environment |

## Test results

| Check | Result |
|---|---|
| Unit tests | 46 of 46 |
| Integration tests, real PostgreSQL | 20 of 20 |
| Browser tests | 16 of 16, including every non-event mission played through the interface |
| Mission fairness | On about 92,000 fresh random markets, the disciplined plan missed three stars 3 times, and reckless play never passed |
| Live prices | Binance and Coinbase returned all eight assets on six timeframes; CoinGecko returned market values |

## Known limitations

- Fills, order book depth, funding and staking rates are models. Live prices are a reference, not an exchange feed.
- Main-account orders pause when live prices cannot be fetched. Missions and the practice account continue.
- Tournament players share one market, so one could tell another what happens. Do not offer prizes of value.
- Opening several accounts is possible until you require confirmed email and add a CAPTCHA.
- No capacity figure is claimed. Local results are in [Performance](PERFORMANCE.md), and nothing has been load-tested after deployment.
- Learning content was written with the product and has not been reviewed by an outside expert.
- Market data providers have their own terms for commercial use. Check them before launch.

## Remaining work, in order

1. Give the Claude GitHub App access, or move the code yourself, so the work is stored outside the build session.
2. Create separate preview and production Supabase projects, then follow [Deployment](DEPLOYMENT.md).
3. Add the two pop-up links and the security contact.
4. Have someone else review sign-in, ledger and access rules.
5. Test on real phones, Safari and Firefox, and with a screen reader.
6. Run a load test on the preview deployment.
7. Watch the mission quality figures with real learners and adjust difficulty.
