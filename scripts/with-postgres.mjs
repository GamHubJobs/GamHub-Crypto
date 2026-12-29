// Starts a throwaway PostgreSQL cluster, applies migrations with a minimal Supabase `auth` shim, then runs a command.
// Set TEST_DATABASE_URL to use an existing EMPTY test database instead. Never point this at production.
import { execFileSync, spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createServer } from 'node:net'; import { migrate } from './migrate.mjs';
let url = process.env.TEST_DATABASE_URL, stop = () => {};
if (!url) {
  const root = ['/usr/lib/postgresql', '/opt/homebrew/opt', '/usr/local/opt'].flatMap(d => { try { return fs.readdirSync(d).map(v => path.join(d, v, 'bin')); } catch { return []; } }).filter(d => fs.existsSync(path.join(d, 'initdb'))).sort().at(-1);
  if (!root) { console.error('PostgreSQL binaries not found. Install PostgreSQL 15+ or set TEST_DATABASE_URL.'); process.exit(1); }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamhub-pg-')), asRoot = process.getuid?.() === 0, port = await new Promise(r => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const run = (bin, args) => (asRoot ? execFileSync('runuser', ['-u', 'postgres', '--', path.join(root, bin), ...args], { stdio: 'ignore' }) : execFileSync(path.join(root, bin), args, { stdio: 'ignore' }));
  if (asRoot) execFileSync('chown', ['postgres', dir]); const data = path.join(dir, 'data');
  run('initdb', ['-D', data, '-U', 'postgres', '--auth=trust', '-E', 'UTF8']); run('pg_ctl', ['-D', data, '-w', '-l', path.join(dir, 'log'), '-o', `-p ${port} -c listen_addresses=127.0.0.1 -c fsync=off -k ${dir}`, 'start']);
  stop = () => { try { run('pg_ctl', ['-D', data, '-m', 'immediate', 'stop']); } catch { /* already stopped */ } fs.rmSync(dir, { recursive: true, force: true }); };
  url = `postgres://postgres@127.0.0.1:${port}/postgres`;
}
let code = 1; try { await migrate(url, { shim: true }); code = await new Promise(r => spawn(process.argv[2], process.argv.slice(3), { stdio: 'inherit', env: { ...process.env, DATABASE_URL: url } }).on('exit', c => r(c ?? 1))); } finally { stop(); } process.exit(code);
