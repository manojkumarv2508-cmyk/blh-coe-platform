// Postgres access. Production: Neon (DATABASE_URL). Local dev / tests: PGlite (in-process Postgres, no install needed).
// The rest of the server talks to `db` only: db.get / db.all / db.run / db.tx. SQL is written with ? placeholders.
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATABASE_URL, DB_MEMORY, DATA_DIR, PGDATA_DIR, IS_PROD, IS_SERVERLESS, SEED_DEMO, REQUIRE_PW_CHANGE } from './config.js';
export { localDate } from './dates.js';
export { DATA_DIR, IS_PROD, IS_SERVERLESS, SEED_DEMO, REQUIRE_PW_CHANGE };

export const ASSET_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data'); // plan.json, meta.json ship with the code

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
export function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const h = crypto.scryptSync(pw, salt, 64);
  const b = Buffer.from(hash, 'hex');
  return b.length === h.length && crypto.timingSafeEqual(h, b);
}
export const DEFAULT_PASSWORDS = { admin: 'Admin@123', council: 'Council@123', student: 'Student@123' };
export const randomPassword = () => crypto.randomBytes(9).toString('base64url').slice(0, 12);

// ---------- driver ----------
const als = new AsyncLocalStorage(); // current transaction handle, so helpers called inside db.tx() join it automatically
let driver = null;
const ID_TABLES = new Set(['users', 'builds', 'xp_log', 'milestones', 'tasks', 'assignments', 'reports', 'video_questions', 'notifications', 'audit', 'ws_items', 'ws_comments', 'dept_tasks', 'dept_task_comments', 'weekly_questions', 'teams', 'team_projects', 'team_tasks']);
const NOW = "to_char(now() at time zone 'utc','YYYY-MM-DD HH24:MI:SS')";

function translate(sql) {
  let s = sql, ignore = false;
  if (/INSERT\s+OR\s+IGNORE\s+INTO/i.test(s)) { s = s.replace(/INSERT\s+OR\s+IGNORE\s+INTO/i, 'INSERT INTO'); ignore = true; }
  s = s.replace(/datetime\('now'\)/g, NOW);
  if (ignore) s = s.replace(/\s*;?\s*$/, '') + ' ON CONFLICT DO NOTHING';
  let n = 0;
  return s.replace(/\?/g, () => '$' + ++n);
}

async function makeDriver() {
  if (DATABASE_URL) {
    const neon = await import('@neondatabase/serverless');
    const { Pool, neonConfig } = neon;
    neonConfig.webSocketConstructor = (await import('ws')).default;
    for (const oid of [20, 1700]) neon.types.setTypeParser(oid, Number); // bigint / numeric -> JS number
    const pool = new Pool({ connectionString: DATABASE_URL, max: IS_SERVERLESS ? 1 : 5, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000 });
    pool.on('error', () => {});
    // Neon closes idle connections and a frozen function can wake up holding a dead one: retry once (outside transactions) on connection-level errors only.
    const deadConn = (e) => /Connection terminated|ECONNRESET|socket hang up|Client has encountered a connection error|timeout exceeded when trying to connect|WebSocket/i.test(String(e && e.message));
    const run1 = async (sql, p) => { try { return await pool.query(sql, p); } catch (e) { if (!deadConn(e)) throw e; await new Promise((ok) => setTimeout(ok, 400)); return pool.query(sql, p); } };
    return {
      query: (sql, p) => run1(sql, p),
      exec: (sql) => run1(sql),
      async tx(fn) {
        const c = await pool.connect();
        try { await c.query('BEGIN'); const r = await fn({ query: (s, p) => c.query(s, p), exec: (s) => c.query(s) }); await c.query('COMMIT'); return r; }
        catch (e) { try { await c.query('ROLLBACK'); } catch {} throw e; }
        finally { c.release(); }
      },
      close: () => pool.end()
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  if (!DB_MEMORY) fs.mkdirSync(DATA_DIR, { recursive: true });
  const pg = new PGlite(DB_MEMORY ? undefined : PGDATA_DIR, { parsers: { 20: Number, 1700: Number } });
  await pg.waitReady;
  const wrap = (h) => ({ query: (s, p) => h.query(s, p), exec: (s) => h.exec(s) });
  return { ...wrap(pg), tx: (fn) => pg.transaction((t) => fn(wrap(t))), close: () => pg.close() };
}
const cur = () => als.getStore() || driver;

export const db = {
  async all(sql, ...p) { return (await cur().query(translate(sql), p)).rows; },
  async get(sql, ...p) { return (await db.all(sql, ...p))[0]; },
  async run(sql, ...p) {
    let s = translate(sql), wantId = false;
    const t = /^\s*INSERT\s+INTO\s+(\w+)/i.exec(s)?.[1];
    if (t && ID_TABLES.has(t) && !/RETURNING/i.test(s)) { s += ' RETURNING id'; wantId = true; }
    const r = await cur().query(s, p);
    return { changes: r.affectedRows ?? r.rowCount ?? 0, lastInsertRowid: wantId ? Number(r.rows[0]?.id) || 0 : 0 };
  },
  exec: (sql) => cur().exec(sql),
  tx: (fn) => (als.getStore() ? fn() : driver.tx((h) => als.run(h, fn))),
  close: async () => { await driver?.close(); driver = null; }
};

// ---------- schema (Postgres). Append new migrations; never edit old ones. ----------
const ID = 'INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY';
const TS = `TEXT NOT NULL DEFAULT (${NOW})`;
const MIGRATIONS = [`
  CREATE TABLE users(
    id ${ID}, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('student','council','admin')),
    council_title TEXT, council_dept TEXT, can_forward INTEGER NOT NULL DEFAULT 0, is_learner INTEGER NOT NULL DEFAULT 0,
    shift TEXT, avatar TEXT, active INTEGER NOT NULL DEFAULT 1, must_change_pw INTEGER NOT NULL DEFAULT 0, created_at ${TS});
  CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE progress(
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day INTEGER NOT NULL, item_key TEXT NOT NULL,
    done_date TEXT NOT NULL, done_at ${TS}, PRIMARY KEY(user_id, day, item_key));
  CREATE TABLE builds(
    id ${ID}, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day INTEGER NOT NULL,
    url TEXT NOT NULL, notes TEXT, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rework')),
    feedback TEXT, reviewer_id INTEGER, submitted_at ${TS}, reviewed_at TEXT, UNIQUE(user_id, day));
  CREATE TABLE xp_log(
    id ${ID}, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, amount INTEGER NOT NULL,
    reason TEXT, ref TEXT NOT NULL, at_date TEXT NOT NULL, created_at ${TS}, UNIQUE(user_id, ref));
  CREATE TABLE attendance_plan(
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, week_start TEXT NOT NULL, dow INTEGER NOT NULL,
    mode TEXT NOT NULL CHECK(mode IN ('lab','remote')), PRIMARY KEY(user_id, week_start, dow));
  CREATE TABLE checkins(
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, date TEXT NOT NULL,
    mode TEXT NOT NULL CHECK(mode IN ('lab','remote')), note TEXT, off_plan INTEGER NOT NULL DEFAULT 0,
    lat DOUBLE PRECISION, lng DOUBLE PRECISION, accuracy DOUBLE PRECISION, distance_m INTEGER,
    created_at ${TS}, PRIMARY KEY(user_id, date));
  CREATE TABLE milestones(
    id ${ID}, title TEXT NOT NULL, description TEXT, due_date TEXT, xp INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id), report_id INTEGER, created_at ${TS});
  CREATE TABLE tasks(
    id ${ID}, title TEXT NOT NULL, description TEXT, due_date TEXT, xp INTEGER NOT NULL DEFAULT 50,
    link TEXT, milestone_id INTEGER REFERENCES milestones(id) ON DELETE SET NULL, created_by INTEGER REFERENCES users(id),
    audience TEXT NOT NULL DEFAULT 'all', report_id INTEGER, created_at ${TS});
  CREATE TABLE assignments(
    id ${ID}, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','submitted','approved','rework')),
    proof_url TEXT, note TEXT, feedback TEXT, submitted_at TEXT, reviewed_by INTEGER, reviewed_at TEXT, UNIQUE(task_id, user_id));
  CREATE TABLE reports(
    id ${ID}, author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'research', title TEXT NOT NULL, theme TEXT, problem TEXT, findings TEXT,
    proposed_title TEXT, proposed_desc TEXT, proposed_tasks TEXT, resources TEXT, impact TEXT, effort TEXT, risks TEXT,
    recommendation TEXT, priority TEXT DEFAULT 'medium',
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','forwarded','approved','changes','rejected')),
    president_id INTEGER, president_note TEXT, forwarded_at TEXT,
    admin_feedback TEXT, reviewed_by INTEGER, milestone_id INTEGER,
    created_at ${TS}, submitted_at TEXT, reviewed_at TEXT);
  CREATE TABLE watch_sessions(
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, day INTEGER NOT NULL, idx INTEGER NOT NULL,
    started_at BIGINT NOT NULL, required_s INTEGER NOT NULL, passed INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
    score INTEGER, served TEXT, takeaway TEXT, PRIMARY KEY(user_id, day, idx));
  CREATE TABLE video_questions(
    id ${ID}, video_key TEXT NOT NULL, q TEXT NOT NULL, options TEXT NOT NULL, answer TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'manual', created_by INTEGER, created_at ${TS});
  CREATE INDEX idx_vq_key ON video_questions(video_key);
  CREATE TABLE notifications(
    id ${ID}, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, body TEXT, link TEXT,
    read INTEGER NOT NULL DEFAULT 0, created_at ${TS});
  CREATE INDEX idx_notif_user ON notifications(user_id, read, id);
  CREATE INDEX idx_checkins_date ON checkins(date);
  CREATE INDEX idx_assign_user ON assignments(user_id, status);
  CREATE TABLE audit(id ${ID}, user_id INTEGER, action TEXT, detail TEXT, at ${TS});
  CREATE TABLE rate_limits(k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset_at BIGINT NOT NULL);
`, `
  ALTER TABLE users ADD COLUMN usn TEXT;
  ALTER TABLE users ADD COLUMN department TEXT;
  ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
  CREATE UNIQUE INDEX users_usn_key ON users(usn);
  CREATE TABLE ws_items(
    id ${ID}, dept TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT, link TEXT, status TEXT NOT NULL,
    owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL, due_date TEXT, meta TEXT, pinned INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at ${TS}, updated_at ${TS});
  CREATE INDEX idx_ws_dept ON ws_items(dept, kind, status);
  CREATE TABLE ws_comments(
    id ${ID}, item_id INTEGER NOT NULL REFERENCES ws_items(id) ON DELETE CASCADE, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    body TEXT NOT NULL, created_at ${TS});
  CREATE INDEX idx_ws_comments ON ws_comments(item_id, id);
`, `
  ALTER TABLE users ADD COLUMN claimed INTEGER NOT NULL DEFAULT 1;
`, `
  CREATE TABLE dept_tasks(
    id ${ID}, from_dept TEXT NOT NULL, to_dept TEXT NOT NULL,
    title TEXT NOT NULL, description TEXT,
    priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low','medium','high','critical')),
    due_date TEXT, link TEXT,
    status TEXT NOT NULL DEFAULT 'proposed' CHECK(status IN ('proposed','accepted','doing','done','declined')),
    owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decision_note TEXT,
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at ${TS}, updated_at ${TS});
  CREATE INDEX idx_dept_tasks_depts ON dept_tasks(to_dept, from_dept, status);
  CREATE TABLE dept_task_comments(
    id ${ID}, task_id INTEGER NOT NULL REFERENCES dept_tasks(id) ON DELETE CASCADE, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    body TEXT NOT NULL, created_at ${TS});
  CREATE INDEX idx_dept_task_comments ON dept_task_comments(task_id, id);
`, `
  CREATE TABLE weekly_tests(
    week INTEGER PRIMARY KEY, day INTEGER NOT NULL UNIQUE,
    title TEXT NOT NULL, project TEXT NOT NULL, topics TEXT NOT NULL,
    duration_min INTEGER NOT NULL DEFAULT 60, target_questions INTEGER NOT NULL DEFAULT 45, xp_per_q INTEGER NOT NULL DEFAULT 10,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','approved','changes')),
    research_ok_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    ai_ok_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    submitted_by INTEGER REFERENCES users(id) ON DELETE SET NULL, submitted_at TEXT,
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL, review_note TEXT, reviewed_at TEXT,
    updated_at ${TS});
  CREATE TABLE weekly_questions(
    id ${ID}, week INTEGER NOT NULL REFERENCES weekly_tests(week) ON DELETE CASCADE,
    topic TEXT, q TEXT NOT NULL, options TEXT NOT NULL, answer TEXT NOT NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at ${TS});
  CREATE INDEX idx_wq_week ON weekly_questions(week, id);
  CREATE TABLE weekly_attempts(
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    week INTEGER NOT NULL REFERENCES weekly_tests(week) ON DELETE CASCADE,
    started_at BIGINT NOT NULL, duration_s INTEGER NOT NULL, served TEXT NOT NULL,
    answers TEXT, score INTEGER, total INTEGER, xp_awarded INTEGER NOT NULL DEFAULT 0,
    warnings INTEGER NOT NULL DEFAULT 0, terminated_reason TEXT, submitted_at TEXT,
    PRIMARY KEY(user_id, week));
`, `
  CREATE TABLE teams(
    id ${ID}, name TEXT NOT NULL UNIQUE,
    leader_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at ${TS});
  ALTER TABLE users ADD COLUMN team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL;
  CREATE INDEX idx_users_team ON users(team_id);
  CREATE TABLE team_projects(
    id ${ID}, team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    week INTEGER NOT NULL, title TEXT NOT NULL, description TEXT, due_date TEXT,
    repo_url TEXT, notes TEXT,
    status TEXT NOT NULL DEFAULT 'assigned' CHECK(status IN ('assigned','submitted','approved','rework')),
    feedback TEXT,
    submitted_by INTEGER REFERENCES users(id) ON DELETE SET NULL, submitted_at TEXT,
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL, reviewed_at TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at ${TS});
  CREATE INDEX idx_tp_team ON team_projects(team_id, week);
  CREATE TABLE team_tasks(
    id ${ID}, team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('assigned','proposal')),
    title TEXT NOT NULL, description TEXT,
    priority TEXT NOT NULL DEFAULT 'medium' CHECK(priority IN ('low','medium','high')),
    due_date TEXT, link TEXT,
    assignees TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('proposed','todo','doing','done','declined')),
    decision_note TEXT,
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at ${TS}, updated_at ${TS});
  CREATE INDEX idx_tt_team ON team_tasks(team_id, kind, status);
`];

export async function openDb() {
  if (driver) return db;
  driver = await makeDriver();
  try {
  // one transaction holding an advisory lock: concurrent cold starts cannot double-migrate or double-seed
  await db.tx(async () => {
    await db.exec('SELECT pg_advisory_xact_lock(727274)');
    await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY)');
    const have = Number((await db.get('SELECT COALESCE(MAX(version),0) v FROM schema_migrations')).v);
    for (let v = have; v < MIGRATIONS.length; v++) { await db.exec(MIGRATIONS[v]); await db.run('INSERT INTO schema_migrations(version) VALUES(?)', v + 1); }
    await seed();
  });
  } catch (e) { const d = driver; driver = null; try { await d.close(); } catch {} throw e; }
  return db;
}

// JSON dump of every table (password hashes left out) for the admin "data export"
export async function exportAll() {
  const out = { exported_at: new Date().toISOString(), tables: {} };
  const tables = ['users', 'teams', 'team_projects', 'team_tasks', 'ws_items', 'ws_comments', 'dept_tasks', 'dept_task_comments', 'weekly_tests', 'weekly_questions', 'weekly_attempts', 'settings', 'progress', 'builds', 'xp_log', 'attendance_plan', 'checkins', 'milestones', 'tasks', 'assignments', 'reports', 'watch_sessions', 'video_questions', 'notifications', 'audit'];
  for (const t of tables) out.tables[t] = await db.all(t === 'users' ? 'SELECT id,name,usn,email,department,role,council_title,council_dept,can_forward,is_learner,shift,active,created_at FROM users ORDER BY id' : `SELECT * FROM ${t}`);
  return out;
}

// [name, email-prefix, title, department, also-a-learner, can-forward]
const COUNCIL = [
  ['Manoj Kumar V', 'manoj', 'President', 'Leadership & Administration', 1, 1],
  ['Aarav Sharma', 'vp', 'Vice President', 'Leadership & Administration', 1, 1],
  ['Ananya Deshmukh', 'ops', 'Operations Lead', 'Operations', 1, 0],
  ['Vikram Rao', 'events', 'Program & Events Coordinator', 'Operations', 0, 0],
  ['Rohan Mehta', 'research', 'Research Lead', 'Research & Innovation', 0, 0],
  ['Kavya Nair', 'innovation', 'Innovation & R&D Lead', 'Research & Innovation', 0, 0],
  ['Siddharth Verma', 'aitech', 'AI Technical Lead', 'AI Technical & Engineering', 0, 0],
  ['Meera Menon', 'mlops', 'AI Engineering & MLOps Lead', 'AI Technical & Engineering', 0, 0],
  ['Neha Kulkarni', 'comms', 'Communications & PR Lead', 'Communications & Outreach', 0, 0],
  ['Arjun Joshi', 'outreach', 'Business Analysis & Outreach Lead', 'Communications & Outreach', 0, 0]
];
const STUDENTS = [['Diya Kapoor', 'diya', 'A'], ['Kiran Patel', 'kiran', 'A'], ['Tara Sen', 'tara', 'B']];

async function seed() {
  if (Number((await db.get('SELECT COUNT(*) c FROM users')).c)) return;
  const { localDate } = await import('./dates.js');
  const must = REQUIRE_PW_CHANGE ? 1 : 0;
  const ins = (n, e, pw, role, title, dept, fwd, learner, shift) => db.run(
    'INSERT INTO users(name,email,password_hash,role,council_title,council_dept,can_forward,is_learner,shift,must_change_pw) VALUES(?,?,?,?,?,?,?,?,?,?)', n, e, hashPassword(pw), role, title, dept, fwd, learner, shift, must);
  const put = (k, v) => db.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING', k, v);
  await put('start_date', localDate()); await put('lab_radius_m', '150'); await put('location_required', '1');
  if (SEED_DEMO) {
    await ins('Super Admin', 'admin@blh.local', DEFAULT_PASSWORDS.admin, 'admin', 'Super Admin', null, 0, 0, null);
    for (const [n, e, t, d, l, f] of COUNCIL) await ins(n, e + '@blh.local', DEFAULT_PASSWORDS.council, 'council', t, d, f, l, null);
    for (const [n, e, s] of STUDENTS) await ins(n, e + '@blh.local', DEFAULT_PASSWORDS.student, 'student', null, null, 0, 1, s);
    return;
  }
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('First start in production: set ADMIN_EMAIL (and ADMIN_PASSWORD) to create the Super Admin account.');
  const pw = process.env.ADMIN_PASSWORD || randomPassword();
  if (pw.length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters.');
  await db.run('INSERT INTO users(name,email,password_hash,role,council_title) VALUES(?,?,?,?,?)', process.env.ADMIN_NAME || 'Super Admin', email, hashPassword(pw), 'admin', 'Super Admin');
  if (!process.env.ADMIN_PASSWORD) console.log(`\n  FIRST-RUN ADMIN PASSWORD (shown once): ${pw}\n  Sign in as ${email} and change it under Me.\n`);
}
