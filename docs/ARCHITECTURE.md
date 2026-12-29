# Architecture

```
Browser (vanilla JS, hash routes, code-split)
   |  sign-in: Supabase Auth          |  everything else: POST /api/rpc {m, p}
   v                                  v
Supabase Auth                    Vercel function  -> verifies the token locally
                                      |  service (src/server) -> pure core (src/core) + missions (src/content)
                                      v
                                 PostgreSQL, schema crypto_sim (row locks, ledger triggers, RLS)
                                      ^
                 public price APIs ---+  (validated, cached, never invented)
```

| Folder | Responsibility |
|---|---|
| `src/core` | Pure logic with no input or output: engine, order book, futures, missions, progression, indicators, backtests, SimChain, contract sandbox, pop-up scheduler |
| `src/content` | Worlds, missions, lessons, glossary, careers, skills |
| `src/server` | Service methods, PostgreSQL store, price providers, token checks, AI mentor |
| `src/client` | App shell, views, charts, styles, guest mode |
| `api` | Two thin Vercel functions: `rpc` and `health` |
| `supabase/migrations` | Schema, triggers, policies |
| `data/historical` | Real historical prices used by replays and backtests |

## How a request is handled

1. The token signature, issuer, audience and expiry are checked.
2. A per-minute counter in the database limits each user (or hashed address when signed out).
3. The method runs. Admin methods first check `profiles.is_admin` in the database.
4. For money: prices are fetched, the account row is locked, time that has passed is settled (stops, funding, transfers, staking), the command runs, and state, ledger, trades and response are saved in one transaction.
5. Repeating a request with the same key returns the first response and does nothing else.

## Accounts are isolated

`main` (live reference prices, one per user, never reset), `practice` (synthetic market, resettable) and `replay` (one per run). Mission trading happens in a private scenario account inside the attempt.

## Guest mode

The same service runs in the browser with storage on the device. It has no leaderboards, friend challenges, certificates that can be verified by others, admin or AI. Guest progress is only as trustworthy as the device and is never merged into an account.

## Background work

There are no scheduled jobs that move money. An account is settled when it is next opened, using candles for the period missed, so the result is the same as if it had been watched. Paper automations run the same way.
