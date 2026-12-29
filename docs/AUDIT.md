# Phase 0: starting-point audit

| Question | Finding |
|---|---|
| Existing application code | None. The repository held one empty `.gitkeep`. |
| Existing database, migrations, deployment settings | None in the repository. |
| Bybit or Telegram links in existing configuration | None, so both are left as named placeholders. |
| Branding assets | None. The name is used as text with an original mark. |
| Secrets in history | None found. |

**Consequence:** nothing could be reused or broken, so the product was built new. The only original file removed was `.gitkeep`.

**Not visible from here:** the live GamHub Supabase and Vercel projects. If this product will share a Supabase project with other GamHub products, all its tables live in their own `crypto_sim` schema, and the only shared table it touches is `auth.users`.

## Decisions taken

| Decision | Why |
|---|---|
| One API endpoint in front of the database; the browser never writes to tables | Balances, scores and XP cannot be trusted from a browser |
| The same pure calculation code runs on the server and in guest mode | One implementation to test, and guests get the real product |
| Decimal arithmetic on integers, eight places | Ordinary floating-point numbers lose cents |
| Missions are data, not pages | New missions need no new code, and administrators can edit them |
| No UI framework | Required by the brief, and it keeps the first load small |
