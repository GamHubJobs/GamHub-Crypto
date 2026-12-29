// PostgreSQL store. Table and column names only ever come from code; every value is a bound parameter.
import pg from 'pg';
const T = pg.types, parsers = { 1184: v => new Date(v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')).toISOString(), 1082: v => v, 1700: v => v, 20: v => Number(v) };
const types = { getTypeParser: (oid, f) => (f !== 'binary' && parsers[oid]) || T.getTypeParser(oid, f) };
const id = n => { if (!/^[a-z_]+$/.test(n)) throw new Error('Bad identifier ' + n); return n; };
const val = v => (v !== null && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v);
function cond(where, args) {
  const c = Object.entries(where).map(([k, v]) => {
    id(k); if (v === null) return `${k} is null`; if (Array.isArray(v)) { args.push(v); return `${k} = any($${args.length})`; }
    if (typeof v === 'object') { const [op, x] = Object.entries(v)[0]; if (op === 'not' && x === null) return `${k} is not null`; args.push(x); return `${k} ${{ gte: '>=', lt: '<', like: 'like' }[op]} $${args.length}`; }
    args.push(v); return `${k} = $${args.length}`;
  }); return c.length ? ' where ' + c.join(' and ') : '';
}
const order = o => (o ? ' order by ' + o.split(',').map(p => { const [c, d] = p.trim().split(' '); return id(c) + (d === 'desc' ? ' desc nulls last' : ''); }).join(', ') : '');
export function pgStore(connectionString, { max = 5, ssl } = {}) {
  const pool = new pg.Pool({ connectionString, max, idleTimeoutMillis: 10000, connectionTimeoutMillis: 8000, types, ssl });
  pool.on('error', e => console.error('pg pool', e.message));
  const api = c => {
    const q = (text, args) => c.query(text, args);
    return {
      q: async (text, args) => (await q(text, args)).rows,
      async one(table, where, { lock, cols = '*', order: o } = {}) { const a = []; return (await q(`select ${cols} from ${id(table)}${cond(where, a)}${order(o)} limit 1${lock ? ' for update' : ''}`, a)).rows[0] || null; },
      async all(table, where = {}, { cols = '*', order: o, limit = 1000, offset = 0 } = {}) { const a = []; return (await q(`select ${cols} from ${id(table)}${cond(where, a)}${order(o)} limit ${+limit} offset ${+offset}`, a)).rows; },
      async count(table, where = {}) { const a = []; return Number((await q(`select count(*)::int n from ${id(table)}${cond(where, a)}`, a)).rows[0].n); },
      async insert(table, row, { ignore } = {}) { const k = Object.keys(row).map(id), a = k.map(x => val(row[x])); return (await q(`insert into ${id(table)} (${k}) values (${k.map((_, i) => '$' + (i + 1))})${ignore ? ' on conflict do nothing' : ''} returning *`, a)).rows[0] || null; },
      async many(table, rows) { for (let i = 0; i < rows.length; i += 200) { const part = rows.slice(i, i + 200), k = Object.keys(part[0]).map(id), a = []; await q(`insert into ${id(table)} (${k}) values ${part.map(r => `(${k.map(x => '$' + a.push(val(r[x])))})`)} on conflict do nothing`, a); } },
      async upsert(table, row, keys) { const k = Object.keys(row).map(id), a = k.map(x => val(row[x])); return (await q(`insert into ${id(table)} (${k}) values (${k.map((_, i) => '$' + (i + 1))}) on conflict (${keys.map(id)}) do update set ${k.filter(x => !keys.includes(x)).map(x => `${x} = excluded.${x}`)} returning *`, a)).rows[0]; },
      async update(table, where, patch) { const a = [], set = Object.keys(patch).map(k => `${id(k)} = $${a.push(val(patch[k]))}`); return (await q(`update ${id(table)} set ${set}${cond(where, a)} returning *`, a)).rows[0] || null; },
      async del(table, where) { const a = [], w = cond(where, a); if (!w) throw new Error('Refusing to delete a whole table'); return (await q(`delete from ${id(table)}${w}`, a)).rowCount; },
      async bump(key, bucket) { return (await q('insert into rate_limits (key, bucket) values ($1, $2) on conflict (key, bucket) do update set count = rate_limits.count + 1 returning count', [key, bucket])).rows[0].count; },
      /** Append engine ledger entries. Balances follow by trigger, and the database rejects any unbalanced entry. */
      async ledger(account, entries) {
        if (!entries.length) return;
        await q(`with e as (select x.*, row_number() over () as n from jsonb_to_recordset($2::jsonb) as x(id text, type text, time double precision, meta jsonb, legs jsonb)),
          i as (insert into ledger_entries (account_id, ref, type, sim_time, meta) select $1, id, type, to_timestamp(time), coalesce(meta, '{}') from e order by n returning id, ref)
          insert into ledger_legs (entry_id, account_id, bucket, asset, amount)
          select i.id, $1, case when l.v->>0 like 'ext:%' then l.v->>0 else split_part(l.v->>0, ':', 1) end, l.v->>1, (l.v->>2)::numeric from e join i on i.ref = e.id cross join lateral jsonb_array_elements(e.legs) with ordinality as l(v, o) order by e.n, l.o`, [account, JSON.stringify(entries)]);
      },
      async entries(account, limit = 100, offset = 0) { return (await q(`select e.id as seq, e.ref as id, e.type, extract(epoch from e.sim_time)::bigint as time, e.meta, (select jsonb_agg(jsonb_build_array(l.bucket, l.asset, l.amount::text)) from ledger_legs l where l.entry_id = e.id) as legs from ledger_entries e where e.account_id = $1 order by e.id desc limit $2 offset $3`, [account, limit, offset])).rows; },
      async balances(account) { return Object.fromEntries((await q('select bucket, asset, trim_scale(amount)::text as amount from balances where account_id = $1 and amount <> 0', [account])).rows.map(r => [`${r.bucket}:${r.asset}`, r.amount])); },
    };
  };
  return {
    pool,
    /** Settings are per transaction: Supabase's transaction pooler does not keep connection-wide ones. */
    async tx(fn) {
      const c = await pool.connect(); let broken;
      try { await c.query("begin; set local search_path = crypto_sim, public; set local statement_timeout = '15s'"); const r = await fn(api(c)); await c.query('commit'); return r; }
      catch (e) { try { await c.query('rollback'); } catch (x) { broken = x; } throw e; } finally { c.release(broken); }
    },
    end: () => pool.end(),
  };
}
