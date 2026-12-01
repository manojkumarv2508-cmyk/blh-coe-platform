// node --env-file=.env.neon tests/neon-check.mjs check|wipe   (never prints the connection string)
import { Pool, neonConfig } from '@neondatabase/serverless';
import ws from 'ws';
neonConfig.webSocketConstructor = ws;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const mode = process.argv[2];
try {
  const t0 = Date.now();
  const info = (await pool.query("SELECT current_database() db, version() v, (SELECT count(*)::int FROM information_schema.tables WHERE table_schema='public') tables")).rows[0];
  console.log(`connected in ${Date.now() - t0} ms | database=${info.db} | public tables=${info.tables} | ${info.v.split(' ').slice(0, 2).join(' ')}`);
  if (mode === 'wipe') { await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;'); console.log('wiped: public schema recreated empty'); }
} catch (e) { console.log('FAILED:', e.message); process.exitCode = 1; } finally { await pool.end(); }
