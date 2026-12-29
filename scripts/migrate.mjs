// Applies supabase/migrations/*.sql once each, in order. Usage: DATABASE_URL=... npm run migrate
import fs from 'node:fs'; import pg from 'pg'; import { fileURLToPath } from 'node:url';
const DIR = new URL('../supabase/migrations/', import.meta.url);
const SHIM = `do $$ begin create role anon nologin; exception when duplicate_object then null; end $$; do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth; create table if not exists auth.users (id uuid primary key default gen_random_uuid(), email text unique, password text, created_at timestamptz default now());
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$; grant usage on schema auth to anon, authenticated;`;
export async function migrate(url, { shim = false } = {}) {
  const c = new pg.Client({ connectionString: url, ssl: /localhost|127\.0\.0\.1/.test(url) || process.env.PGSSL === 'off' ? false : { rejectUnauthorized: process.env.PGSSL_VERIFY !== 'off', ca: process.env.PGSSL_CA || undefined } }); await c.connect();
  try {
    if (shim) await c.query(SHIM); await c.query('create table if not exists public.crypto_sim_migrations (name text primary key, applied_at timestamptz default now())'); await c.query('alter table public.crypto_sim_migrations enable row level security');
    for (const f of fs.readdirSync(DIR).filter(f => f.endsWith('.sql')).sort()) {
      if ((await c.query('select 1 from public.crypto_sim_migrations where name=$1', [f])).rowCount) continue;
      await c.query('begin'); try { await c.query(fs.readFileSync(new URL(f, DIR), 'utf8')); await c.query('insert into public.crypto_sim_migrations(name) values($1)', [f]); await c.query('commit'); console.log('applied', f); } catch (e) { await c.query('rollback'); throw e; }
    }
  } finally { await c.end(); }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { if (!process.env.DATABASE_URL) { console.error('Set DATABASE_URL first.'); process.exit(1); } migrate(process.env.DATABASE_URL).catch(e => { console.error(e.message); process.exit(1); }); }
