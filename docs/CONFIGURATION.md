# Configuration

## Environment variables

| Name | Needed | Purpose |
|---|---|---|
| `DATABASE_URL` | Server | PostgreSQL connection. Use Supabase's transaction pooler (port 6543) |
| `SUPABASE_URL` | Server and build | Checks tokens and signs users in |
| `SUPABASE_ANON_KEY` | Build | Public browser key. The build refuses a service-role key |
| `APP_SECRET` | Server | 32+ random characters. Keep it stable |
| `SUPABASE_JWT_SECRET` | Older projects | Only if tokens are still signed with the shared secret |
| `AI_KEY_ENCRYPTION_SECRET` | Optional | Turns on the AI mentor. 32+ random characters |
| `BYBIT_AFFILIATE_URL` | Optional | **Placeholder: you supply it** |
| `TELEGRAM_COMMUNITY_URL` | Optional | **Placeholder: you supply it** |
| `PGSSL_CA` | Optional | Database certificate. Supabase's is built in, so set this only for another host |
| `GUEST_MODE` | Optional | `off` removes guest mode |
| `PG_POOL_MAX`, `LOG_REQUESTS` | Optional | Connections per instance; request timing logs |

Product values such as starting cash, rate limits and leaderboard minimums are in `src/config.js`. Changing the starting cash affects new users only.

## Promotional pop-ups

Set them in **Admin > Pop-ups**, which overrides the environment. Neither pop-up appears until it has a valid link.

| Setting | Default |
|---|---|
| Pop-ups per visit | 1 |
| Time between any two pop-ups | 24 hours |
| Wait after opening the app | 45 seconds |
| First shown on visit number | 2 |
| Before the same one returns | 7 days |
| Order | Bybit, then Telegram, alternating |

- Each has its own switch, link, text, button label, disclosure and waiting time.
- Links must be `https` on the official Bybit or Telegram domains.
- The Bybit text must say that it is an affiliate link.
- They never appear during a mission, an order, a replay, an open dialog, sign-up, or on admin and trading pages.
- Closing always works at once: button, Escape or "Not now". There are no countdowns.
- Only daily totals of views, clicks and closes are stored. Timing is remembered on the device, not in a profile.

## First administrator

Sign up in the app, then run this in the Supabase SQL editor:

```sql
update crypto_sim.profiles set is_admin = true where username = 'YOUR-USERNAME';
```

There is deliberately no way to become an administrator from the app. Administrators can edit and publish missions, manage pop-ups, post a notice and see totals. Every change is written to `audit_log`.

## AI mentor

Off unless `AI_KEY_ENCRYPTION_SECRET` is set. Each learner connects their own Anthropic API key and pays Anthropic directly. The key is encrypted for that user, used only on the server and never sent back. The mentor gets a short summary of results, not an email address. It has no tools and cannot affect scores or balances. If a model declines a question, Anthropic's server-side fallback may answer with another model.
