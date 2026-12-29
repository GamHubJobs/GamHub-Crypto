-- GamHub Crypto Sim: initial schema. Virtual funds only.
-- Everything lives in its own schema so the product stays independent inside a shared GamHub Supabase project.
-- Clients never write here: all writes go through the trusted API. RLS is defence in depth.
create schema if not exists crypto_sim;
set search_path = crypto_sim, public;

-- Identity -------------------------------------------------------------------------------------------------
create table profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (username ~ '^[A-Za-z0-9_-]{3,20}$'),
  avatar smallint not null default 0 check (avatar between 0 and 11),
  is_admin boolean not null default false, ready boolean not null default false,
  settings jsonb not null default '{}'::jsonb,
  streak int not null default 0 check (streak >= 0), streak_day date, grace_day date,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index profiles_username_key on profiles (lower(username));

-- Virtual finance --------------------------------------------------------------------------------------------
create table accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(user_id) on delete cascade,
  kind text not null check (kind in ('main','practice','replay')),
  status text not null default 'active' check (status in ('active','archived')),
  state jsonb not null, meta jsonb not null default '{}'::jsonb,
  version int not null default 1,
  ret numeric, max_dd numeric, trades int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
-- One main account per user, ever. This is what makes the $10,000 allocation impossible to repeat.
create unique index accounts_one_main on accounts (user_id) where kind = 'main';
create unique index accounts_one_active on accounts (user_id, kind) where status = 'active';
create index accounts_rank on accounts (kind, status, trades);

create table balances (
  account_id uuid not null references accounts(id) on delete cascade,
  bucket text not null, asset text not null,
  amount numeric(38,8) not null check (amount >= 0),
  primary key (account_id, bucket, asset)
);
create table ledger_entries (
  id bigint generated always as identity primary key,
  account_id uuid not null references accounts(id) on delete cascade,
  ref text not null, type text not null, sim_time timestamptz not null,
  meta jsonb not null default '{}'::jsonb, created_at timestamptz not null default now(),
  unique (account_id, ref)
);
create unique index ledger_one_allocation on ledger_entries (account_id) where type = 'initial_allocation' and ref = 'L1';
create table ledger_legs (
  entry_id bigint not null references ledger_entries(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  bucket text not null, asset text not null, amount numeric(38,8) not null check (amount <> 0)
);
create index ledger_legs_entry on ledger_legs (entry_id);
create index ledger_legs_account on ledger_legs (account_id);

create table trades (
  account_id uuid not null references accounts(id) on delete cascade, ref text not null,
  sim_time timestamptz not null, market text not null, sym text not null, side text not null, type text not null,
  qty numeric(38,8) not null, price numeric(38,8) not null, fee numeric(38,8) not null, pnl numeric(38,8), leverage int,
  primary key (account_id, ref)
);
create index trades_time on trades (account_id, sim_time desc);
create table orders ( -- closed orders and transfers; open ones live in accounts.state
  account_id uuid not null references accounts(id) on delete cascade, ref text not null,
  status text not null, closed_at timestamptz not null, data jsonb not null, primary key (account_id, ref)
);
create index orders_time on orders (account_id, closed_at desc);
create table snapshots (
  account_id uuid not null references accounts(id) on delete cascade, day date not null, equity numeric(38,8) not null, primary key (account_id, day)
);

-- Balances are maintained by the ledger only, and every entry must balance per asset.
create function apply_leg() returns trigger language plpgsql set search_path = crypto_sim as $$
begin
  if new.bucket not like 'ext%' then
    -- Update first: an upsert would test the non-negative check against the debit itself.
    update balances set amount = amount + new.amount where account_id = new.account_id and bucket = new.bucket and asset = new.asset;
    if not found then insert into balances (account_id, bucket, asset, amount) values (new.account_id, new.bucket, new.asset, new.amount); end if;
  end if;
  return new;
end $$;
create trigger ledger_legs_apply after insert on ledger_legs for each row execute function apply_leg();
create function check_balanced() returns trigger language plpgsql set search_path = crypto_sim as $$
begin
  if exists (select 1 from ledger_legs where entry_id = new.entry_id group by asset having sum(amount) <> 0) then
    raise exception 'Unbalanced ledger entry %', new.entry_id using errcode = 'check_violation';
  end if;
  return null;
end $$;
create constraint trigger ledger_balanced after insert on ledger_legs deferrable initially deferred for each row execute function check_balanced();
-- History is append-only. Deleting a whole account (GDPR erasure) still cascades.
create function append_only() returns trigger language plpgsql set search_path = crypto_sim as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from accounts where id = old.account_id) then return old; end if;
  raise exception 'Ledger and trade history is append-only' using errcode = 'restrict_violation';
end $$;
create trigger ledger_entries_immutable before update or delete on ledger_entries for each row execute function append_only();
create trigger ledger_legs_immutable before update or delete on ledger_legs for each row execute function append_only();
create trigger trades_immutable before update or delete on trades for each row execute function append_only();

-- Learning and progression -------------------------------------------------------------------------------------
create table mission_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(user_id) on delete cascade,
  mission_id text not null, context text, seed text not null,
  status text not null default 'active' check (status in ('active','done','abandoned')),
  state jsonb not null, version int not null default 1,
  score numeric check (score between 0 and 1), stars smallint check (stars between 0 and 3), hints smallint not null default 0,
  points int not null default 0, rank numeric, stage text, result jsonb,
  started_at timestamptz not null default now(), updated_at timestamptz not null default now(), finished_at timestamptz,
  check (status <> 'done' or (score is not null and stars is not null and finished_at is not null))
);
create unique index attempts_one_active on mission_attempts (user_id, mission_id, coalesce(context, '')) where status = 'active';
create unique index attempts_one_per_event on mission_attempts (user_id, context) where context is not null;
create index attempts_user on mission_attempts (user_id, status, finished_at desc);
create index attempts_context on mission_attempts (context, rank desc) where context is not null and status = 'done';
create index attempts_mission on mission_attempts (mission_id, status);
create table xp_events (
  user_id uuid not null references profiles(user_id) on delete cascade, key text not null,
  amount int not null check (amount > 0 and amount <= 1000), reason text not null, created_at timestamptz not null default now(),
  primary key (user_id, key) -- a reward can be issued once
);
create table user_achievements (user_id uuid not null references profiles(user_id) on delete cascade, achievement_id text not null, earned_at timestamptz not null default now(), primary key (user_id, achievement_id));
create table certificates (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references profiles(user_id) on delete cascade,
  career_id text not null, code text not null unique, holder text not null, evidence jsonb not null, issued_at timestamptz not null default now(), unique (user_id, career_id)
);
create table journal_entries (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references profiles(user_id) on delete cascade,
  ref text, data jsonb not null check (pg_column_size(data) < 20000), created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (user_id, ref)
);
create index journal_user on journal_entries (user_id, created_at desc);
create table strategies (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references profiles(user_id) on delete cascade,
  name text not null check (length(name) between 1 and 60), rules jsonb not null,
  status text not null default 'draft' check (status in ('draft','running','paused')), auto jsonb not null default '{}'::jsonb, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index strategies_user on strategies (user_id, updated_at desc);
create table backtest_runs (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references profiles(user_id) on delete cascade,
  data_ref text not null, rules jsonb not null, metrics jsonb not null, created_at timestamptz not null default now()
);
create index backtests_user on backtest_runs (user_id, created_at desc);
create table challenges (code text primary key, mission_id text not null, seed text not null, created_by uuid not null references profiles(user_id) on delete cascade, created_at timestamptz not null default now(), expires_at timestamptz not null);

-- Operations ----------------------------------------------------------------------------------------------------
create table content_overrides (mission_id text primary key, data jsonb not null, published boolean not null default false, updated_by uuid, updated_at timestamptz not null default now());
create table app_config (key text primary key, value jsonb not null, updated_by uuid, updated_at timestamptz not null default now());
create table promo_events (day date not null default current_date, promo text not null, event text not null check (event in ('impression','click','close')), count bigint not null default 0, primary key (day, promo, event)); -- aggregate counts only, no user data
create table user_secrets (user_id uuid not null references profiles(user_id) on delete cascade, provider text not null, ciphertext text not null, updated_at timestamptz not null default now(), primary key (user_id, provider));
create table market_cache (key text primary key, data jsonb not null, fetched_at timestamptz not null default now());
create table rate_limits (key text not null, bucket bigint not null, count int not null default 1, primary key (key, bucket));
create table idempotency_keys (user_id uuid not null references profiles(user_id) on delete cascade, key text not null, response jsonb not null, created_at timestamptz not null default now(), primary key (user_id, key));
create table audit_log (id bigint generated always as identity primary key, actor uuid, action text not null, target text, data jsonb, created_at timestamptz not null default now());

-- Housekeeping: call daily (pg_cron, or `select crypto_sim.cleanup()`).
create function cleanup() returns void language sql security definer set search_path = crypto_sim as $$
  delete from rate_limits where bucket < extract(epoch from now())::bigint - 86400;
  delete from idempotency_keys where created_at < now() - interval '2 days';
  delete from market_cache where fetched_at < now() - interval '14 days';
$$;

-- Row Level Security: users may read their own records; nobody but the API may write. ---------------------------------
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'crypto_sim' loop execute format('alter table crypto_sim.%I enable row level security', t); end loop;
  foreach t in array array['profiles','accounts','mission_attempts','xp_events','user_achievements','certificates','journal_entries','strategies','backtest_runs'] loop
    execute format('create policy own_select on crypto_sim.%I for select to authenticated using (user_id = (select auth.uid()))', t);
  end loop;
  foreach t in array array['balances','ledger_entries','ledger_legs','trades','orders','snapshots'] loop
    execute format('create policy own_select on crypto_sim.%I for select to authenticated using (exists (select 1 from crypto_sim.accounts a where a.id = account_id and a.user_id = (select auth.uid())))', t);
  end loop;
end $$;
revoke all on all tables in schema crypto_sim from anon, authenticated;
revoke all on all functions in schema crypto_sim from public, anon, authenticated;
grant usage on schema crypto_sim to authenticated;
-- mission_attempts.state and seed hold answers, so only safe columns are readable. accounts.meta holds no secrets.
grant select on profiles, accounts, balances, ledger_entries, ledger_legs, trades, orders, snapshots, xp_events, user_achievements, certificates, journal_entries, strategies, backtest_runs to authenticated;
grant select (id, user_id, mission_id, context, status, score, stars, hints, started_at, finished_at) on mission_attempts to authenticated;
