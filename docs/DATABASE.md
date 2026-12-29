# Database

One schema, `crypto_sim`, created by `supabase/migrations`. Apply with `DATABASE_URL=... npm run migrate`. Each file runs once, in a transaction.

| Area | Tables |
|---|---|
| Identity | `profiles` |
| Virtual finance | `accounts`, `balances`, `ledger_entries`, `ledger_legs`, `trades`, `orders`, `snapshots` |
| Learning | `mission_attempts`, `xp_events`, `user_achievements`, `certificates`, `journal_entries` |
| Strategy | `strategies`, `backtest_runs` |
| Social | `challenges` |
| Operations | `content_overrides`, `app_config`, `promo_events`, `user_secrets`, `market_cache`, `rate_limits`, `idempotency_keys`, `audit_log` |

## Rules the database itself enforces

| Rule | How |
|---|---|
| The $10,000 is granted once per account holder | One `main` account per user, one allocation entry per account (unique indexes) |
| Every ledger entry adds up to zero for each asset | Deferred constraint trigger |
| A balance equals the sum of its ledger lines and never goes below zero | Trigger applies each line; check constraint |
| Ledger and trades cannot be edited or deleted | Append-only triggers (deleting the whole account still works) |
| XP for one achievement is paid once | Primary key (user, reward key) |
| One attempt per event | Unique index (user, event) |

## Who can read and write

Row Level Security is on for every table. Signed-in users may read only their own rows; `anon` has no access; no browser role can write. `mission_attempts.state` and `seed` contain answers and are not readable at all. `user_secrets`, `audit_log`, `content_overrides`, `app_config`, `challenges`, `rate_limits`, `idempotency_keys`, `market_cache` and `promo_events` have no browser access.

## Housekeeping

Run daily, for example with Supabase pg_cron:

```sql
select cron.schedule('crypto-sim-cleanup', '17 3 * * *', 'select crypto_sim.cleanup()');
```

## Useful checks

Balances that disagree with the ledger (should return no rows):

```sql
select b.* from crypto_sim.balances b join (select account_id, bucket, asset, sum(amount) x from crypto_sim.ledger_legs where bucket not like 'ext%' group by 1,2,3) l using (account_id, bucket, asset) where l.x <> b.amount;
```
