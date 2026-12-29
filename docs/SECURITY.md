# Security

## Design

| Risk | Protection |
|---|---|
| Invented balances, scores or XP | The browser sends actions only. The server calculates and stores results |
| Acting as someone else | Token signature, issuer, audience and expiry checked on every call; the user id comes from the token |
| Reading other people's data | Every query is limited to the caller; Row Level Security as a second layer |
| Double orders, overspending | Request keys, row locks, database checks |
| Becoming an administrator | Read from the database on each admin call; cannot be set through the API |
| Seeing mission answers or the future | Answers and later candles stay on the server |
| Script injection | Templates escape text, a strict Content Security Policy blocks inline scripts |
| Stolen AI keys | AES-256-GCM, bound to the user; never returned or logged |
| Flooding | Per-user, per-minute limits kept in the database |
| Mission formulas running code | A small expression language with no access to JavaScript |
| Sending real funds | No wallet connection exists; simulated addresses start with `sim:` |

## Audit of this version

Reviewed by the builder of the code, with automated tests. It has **not** had an independent review or penetration test.

| Check | Result |
|---|---|
| Forged, expired, foreign and algorithm-swapped tokens | Refused (tests) |
| Forged completion, stars, balances and fills | Refused (tests) |
| Parallel orders and first visits | No overspending, one allocation (tests) |
| Balances against ledger after 200 parallel orders | No differences |
| Row Level Security, read and write | Own rows only, no writes (tests) |
| Known vulnerabilities in production packages | None reported by `npm audit` |
| Secret patterns in the repository and its history | None found |

## Known limits

| Limit | Effect | Suggested action |
|---|---|---|
| Someone can open several accounts | More starting capital, more tournament tries | Require confirmed email; add CAPTCHA in Supabase |
| Tournament players share one market | One player could tell another what happens | Do not attach prizes of value |
| `style-src 'unsafe-inline'` | Weaker protection for styles, not scripts | Needed for chart and layout positions |
| Signed-out requests are limited by address | Shared networks share a limit | Raise `limits.public` if needed |
| Guest mode trusts the device | Guests can edit their own progress | None; guests never reach shared features |

## Before launch

Turn on email confirmation and leaked-password protection in Supabase, use separate projects for preview and production, turn on backups, and have someone else review the authentication and ledger code.

## Reporting

Set a contact address here before launch: **PLACEHOLDER: security contact**.
