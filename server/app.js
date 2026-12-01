import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import compression from 'compression';
import { WORKSPACES, DISCUSSION, DEPARTMENTS } from './workspaces.js';
import plan from './data/plan.json' with { type: 'json' };
import meta from './data/meta.json' with { type: 'json' };
import weeklyTestsSeed from './data/weekly-tests.json' with { type: 'json' };
import { db, openDb, exportAll, hashPassword, verifyPassword, randomPassword, DATA_DIR, ASSET_DIR, IS_PROD, IS_SERVERLESS, SEED_DEMO, REQUIRE_PW_CHANGE, DEFAULT_PASSWORDS } from './db.js';
import { TRUST_NF_IP, DEMO_UNLOCK_ALL } from './config.js';
import { now as clockNow, localDate, addDays, dow, weekStartOf, isDate, parseDate } from './dates.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const TOTAL_DAYS = plan.days.length;
const DAY = (n) => plan.days[n - 1];

// ---------- secrets / sessions ----------
function loadSecret() {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET.trim();
  if (IS_SERVERLESS) throw new Error('Set SESSION_SECRET (a long random string) in the function environment: there is no writable disk to keep one.');
  const f = path.join(DATA_DIR, 'secret.key'); fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'));
  return fs.readFileSync(f, 'utf8').trim();
}
const SECRET = loadSecret();
const sign = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
const SESSION_DAYS = 14;
const pwTag = (hash) => crypto.createHash('sha256').update(String(hash)).digest('base64url').slice(0, 10);
function makeToken(u) {
  const body = Buffer.from(JSON.stringify({ uid: u.id, h: pwTag(u.password_hash), exp: Date.now() + SESSION_DAYS * 864e5 })).toString('base64url');
  return body + '.' + sign(body);
}
function readToken(tok) {
  if (!tok) return null;
  const [body, sig] = tok.split('.');
  if (!body || !sig || sign(body) !== sig) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.exp > Date.now() ? p : null; } catch { return null; }
}
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}

// ---------- small helpers ----------
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (msg) => new HttpError(400, msg);
const forbid = (msg = 'Not allowed') => new HttpError(403, msg);
const notFound = (msg = 'Not found') => new HttpError(404, msg);
const str = (v, max = 4000) => (v == null ? '' : String(v).trim().slice(0, max));
const int = (v, d = 0) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
const isUrl = (s) => { try { return ['http:', 'https:'].includes(new URL(s).protocol); } catch { return false; } };
const audit = async (uid, action, detail = '') => (await db.run('INSERT INTO audit(user_id,action,detail) VALUES(?,?,?)', uid, action, String(detail).slice(0, 500)));
const tx = (fn) => db.tx(fn);
const ah = (fn) => (req, res, next) => { Promise.resolve(fn(req, res, next)).catch(next); };
const setting = async (k) => (await db.get('SELECT value FROM settings WHERE key=?', k))?.value;

function expectedDay(start, today) {
  if (today < start) return 0;
  let n = 0;
  for (let d = start; d <= today && n < TOTAL_DAYS; d = addDays(d, 1)) if (dow(d) !== 7) n++;
  return n;
}
const labCode = (date) => String(crypto.createHmac('sha256', SECRET).update('lab:' + date).digest().readUInt32BE(0) % 10000).padStart(4, '0');

// ---------- XP / stats ----------
const XP = { video: 20, videoPerfect: 5, build: 75, buildBonus: 50, quizPerQ: 5, checkin: 10 };
const level = (xp) => Math.floor(Math.sqrt(xp / 100)) + 1;
async function addXp(uid, amount, reason, ref, date = localDate()) {
  (await db.run('INSERT OR IGNORE INTO xp_log(user_id,amount,reason,ref,at_date) VALUES(?,?,?,?,?)', uid, amount, reason, ref, date));
}
const removeXp = async (uid, ref) => (await db.run('DELETE FROM xp_log WHERE user_id=? AND ref=?', uid, ref));

function streakFor(dates, today) {
  const set = new Set(dates);
  let d = set.has(today) ? today : addDays(today, -1);
  let n = 0;
  for (let i = 0; i < 400; i++) {
    if (dow(d) === 7) { d = addDays(d, -1); continue; } // Sundays never break a streak
    if (!set.has(d)) break;
    n++; d = addDays(d, -1);
  }
  return n;
}

function buildSnapshot(prog, builds, xpRow, cis, today) {
  const buildBy = Object.fromEntries(builds.map((b) => [b.day, b]));
  const doneKeys = {};
  for (const p of prog) (doneKeys[p.day] ||= new Set()).add(p.item_key);
  const days = {}; const completed = []; let firstIncomplete = null;
  for (let n = 1; n <= TOTAL_DAYS; n++) {
    const total = DAY(n).items.length;
    const done = [...(doneKeys[n] || [])].filter((k) => k[0] === 'v').length;
    const b = buildBy[n];
    const complete = done >= total && !!b && b.status !== 'rework';
    days[n] = { done, total, build: b ? b.status : null, quiz: !!doneKeys[n]?.has('quiz'), complete };
    if (complete) completed.push(n); else if (firstIncomplete === null) firstIncomplete = n;
  }
  const xp = xpRow?.xp || 0, weekXp = xpRow?.week_xp || 0;
  const activeDates = [...prog.map((p) => p.done_date), ...cis.map((c) => c.date)];
  const lastActive = [...activeDates].sort().at(-1) || null;
  const lvl = level(xp);
  return { xp, weekXp, level: lvl, levelFloor: 100 * (lvl - 1) ** 2, levelNext: 100 * lvl ** 2, streak: streakFor(activeDates, today), completed, days,
    currentDay: firstIncomplete ?? TOTAL_DAYS, finished: firstIncomplete === null, unlockAll: DEMO_UNLOCK_ALL, lastActive,
    labDays: cis.filter((c) => c.mode === 'lab').length, remoteDays: cis.filter((c) => c.mode === 'remote').length,
    doneKeys: Object.fromEntries(Object.entries(doneKeys).map(([k, v]) => [k, [...v]])), builds: buildBy };
}
// Progress for many students in 4 queries (every query is a network round trip on Neon).
async function snapshots(ids) {
  const out = new Map(); if (!ids.length) return out;
  const today = localDate(), weekStart = weekStartOf(today);
  const [prog, builds, xps, cis] = await Promise.all([
    db.all('SELECT user_id,day,item_key,done_date FROM progress WHERE user_id = ANY(?::int[])', ids),
    db.all('SELECT user_id,day,status,url,feedback FROM builds WHERE user_id = ANY(?::int[])', ids),
    db.all('SELECT user_id, SUM(amount) xp, SUM(CASE WHEN at_date >= ? THEN amount ELSE 0 END) week_xp FROM xp_log WHERE user_id = ANY(?::int[]) GROUP BY user_id', weekStart, ids),
    db.all('SELECT user_id,date,mode FROM checkins WHERE user_id = ANY(?::int[])', ids)]);
  const by = (rows) => { const m = new Map(); for (const r of rows) { if (!m.has(r.user_id)) m.set(r.user_id, []); m.get(r.user_id).push(r); } return m; };
  const P = by(prog), Bd = by(builds), C = by(cis), X = new Map(xps.map((r) => [r.user_id, r]));
  for (const id of ids) out.set(id, buildSnapshot(P.get(id) || [], (Bd.get(id) || []).map(({ user_id, ...b }) => b), X.get(id), C.get(id) || [], today));
  return out;
}
const snapshot = async (uid) => (await snapshots([uid])).get(uid);
const unlockedUpTo = async (uid) => { if (DEMO_UNLOCK_ALL) return TOTAL_DAYS; const s = (await snapshot(uid)); return s.finished ? TOTAL_DAYS : s.currentDay; };


// ---------- one-time init (migrations, first-run seed, quiz bank). Awaited by every request and by index.js ----------
const init = async () => {
  await openDb();
await db.tx(async () => {
  await db.exec('SELECT pg_advisory_xact_lock(727275)');
  if ((await db.get('SELECT COUNT(*) c FROM video_questions')).c === 0) {
    const all = Object.entries(plan.terms).flatMap(([d, v]) => v.terms.filter((t) => t.meaning).map((t) => ({ ...t, day: +d })));
    const seen = new Set(); const rows = [];
    const sh = (a) => [...a].sort(() => Math.random() - 0.5);
    for (const d of plan.days) for (const it of d.items) {
      if (it.block !== 'System Design (15 min)' || !it.url || seen.has(it.url)) continue;
      seen.add(it.url);
      const pool = all.filter((t) => t.day === d.day);
      for (const t of sh(all.filter((t) => t.day < d.day))) { if (pool.length >= 5) break; pool.push(t); }
      for (const t of sh(all.filter((t) => t.day > d.day))) { if (pool.length >= 4) break; pool.push(t); }
      for (const t of pool.slice(0, 5)) {
        const wrong = sh(all.filter((x) => x.meaning !== t.meaning)).slice(0, 3).map((x) => x.meaning);
        rows.push([it.url, `In system design, what does "${t.term}" mean?`, JSON.stringify(sh([t.meaning, ...wrong])), t.meaning]);
      }
    }
    for (let i = 0; i < rows.length; i += 60) {
      const chunk = rows.slice(i, i + 60);
      await db.run("INSERT INTO video_questions(video_key,q,options,answer,source) VALUES " + chunk.map(() => "(?,?,?,?,'seed')").join(','), ...chunk.flat());
    }
  }
  if ((await db.get('SELECT COUNT(*) c FROM weekly_tests')).c === 0) {
    for (const w of weeklyTestsSeed) {
      await db.run('INSERT INTO weekly_tests(week,day,title,project,topics,duration_min,target_questions,xp_per_q) VALUES(?,?,?,?,?,?,?,?)',
        w.week, w.day, w.title, w.project, JSON.stringify(w.topics), w.duration_min || 60, w.target_questions || 45, w.xp_per_q || 10);
      for (let i = 0; i < w.questions.length; i += 50) {
        const chunk = w.questions.slice(i, i + 50);
        await db.run('INSERT INTO weekly_questions(week,topic,q,options,answer) VALUES ' + chunk.map(() => '(?,?,?,?,?)').join(','),
          ...chunk.flatMap((q) => [w.week, q.topic || '', q.q, JSON.stringify(q.options), q.answer]));
      }
    }
  }
  if (SEED_DEMO && (await db.get('SELECT COUNT(*) c FROM teams')).c === 0) {
    const byEmail = Object.fromEntries((await db.all('SELECT id,email FROM users WHERE email IS NOT NULL')).map((r) => [r.email, r.id]));
    const makeDemo = async (name, leaderEmail, memberEmails) => {
      const lid = byEmail[leaderEmail] || null;
      const tr = await db.run('INSERT INTO teams(name,leader_id) VALUES(?,?)', name, lid);
      const tid = Number(tr.lastInsertRowid);
      const mids = memberEmails.map((e) => byEmail[e]).filter(Boolean);
      if (mids.length) await db.run('UPDATE users SET team_id=? WHERE id = ANY(?::int[])', tid, mids);
      const w1 = meta.weeks?.[0];
      if (w1) await db.run('INSERT INTO team_projects(team_id,week,title,description) VALUES(?,?,?,?)',
        tid, w1.week, `Week ${w1.week}: ${w1.build}`, `Team deliverables (Days ${w1.days}): ${w1.build}`);
    };
    await makeDemo('Team Alpha', 'manoj@blh.local', ['manoj@blh.local', 'vp@blh.local', 'diya@blh.local', 'kiran@blh.local']);
    await makeDemo('Team Beta', 'ops@blh.local', ['ops@blh.local', 'tara@blh.local']);
  }
});
};
// A failed start-up (for example Neon waking from idle) must not be remembered: clear it so the next request retries.
let readyPromise = null;
const initWithRetry = async () => { for (let i = 0; ; i++) { try { return await init(); } catch (e) { if (i >= 2) throw e; await new Promise((ok) => setTimeout(ok, 800 * (i + 1))); } } }; // init is idempotent and advisory-locked, so re-running it is safe
const getReady = () => readyPromise ??= initWithRetry().catch((e) => { readyPromise = null; console.error('init failed, will retry on next request:', e.message); throw e; });
export const ready = getReady();
ready.catch(() => {});

// ---------- app ----------
const app = express();
app.disable('x-powered-by');
app.use((_req, _res, next) => { getReady().then(() => next(), next); });
if (IS_PROD || process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
const COOKIE_SECURE = process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === '1' : IS_PROD;
const cookieFlags = () => `HttpOnly; SameSite=Lax; Path=/${COOKIE_SECURE ? '; Secure' : ''}`;
app.use(compression());
app.use((req, res, next) => { // one JSON line per API request in production
  const t0 = process.hrtime.bigint();
  res.on('finish', () => { if (IS_PROD && (req.path.startsWith('/api') || res.statusCode >= 400)) console.log(JSON.stringify({ t: new Date().toISOString(), m: req.method, p: req.path, s: res.statusCode, ms: Math.round(Number(process.hrtime.bigint() - t0) / 1e6), ip: req.ip })); });
  next();
});
app.use(express.json({ limit: '300kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  if (IS_PROD) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  if (req.method !== 'GET' && req.path.startsWith('/api/') && !req.is('application/json')) return next(new HttpError(415, 'JSON only'));
  next();
});
function limiter(max, windowMs, msg = 'Too many requests. Please slow down.') {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.length || now - a.at(-1) > windowMs) hits.delete(k); }, windowMs).unref();
  return (req, _res, next) => { const now = Date.now(), a = (hits.get(req.ip) || []).filter((t) => now - t < windowMs); a.push(now); hits.set(req.ip, a); if (a.length > max) return next(new HttpError(429, msg)); next(); };
}
app.use('/api', limiter(6000, 5 * 60e3)); // per IP; a whole lab shares one public IP, so keep this generous
const clientIp = (req) => (TRUST_NF_IP && req.headers['x-nf-client-connection-ip']) || req.ip;
async function rateHit(key, windowMs) {
  const t = Date.now();
  const r = await db.get('INSERT INTO rate_limits(k,n,reset_at) VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN rate_limits.reset_at < ? THEN 1 ELSE rate_limits.n + 1 END, reset_at = CASE WHEN rate_limits.reset_at < ? THEN ? ELSE rate_limits.reset_at END RETURNING n', key, t + windowMs, t, t, t + windowMs);
  if (Math.random() < 0.05) await db.run('DELETE FROM rate_limits WHERE reset_at < ?', t);
  return r.n;
}
const loginLimiter = ah(async (req, _res, next) => { if ((await rateHit('ip:' + clientIp(req), 10 * 60e3)) > 300) return next(new HttpError(429, 'Too many sign-in attempts. Try again in a few minutes.')); next(); });
app.get('/healthz', ah(async (_req, res) => { try { (await db.get('SELECT 1')); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); } }));
app.get('/api/public', ah(async (_req, res) => {
  const rows = await db.all("SELECT name, council_title title, role FROM users WHERE active=1 AND (role='admin' OR (role='council' AND can_forward=1)) ORDER BY role, id");
  res.json({ demo: SEED_DEMO, contacts: rows.map((r) => ({ name: r.name, title: r.title || 'Super Admin' })) });
}));

const wrap = (fn) => (req, res, next) => { Promise.resolve().then(() => fn(req, res)).then((r) => { if (r !== undefined && !res.headersSent) res.json(r); }).catch(next); };

async function authImpl(req, _res, next) {
  const p = readToken(cookies(req).sid);
  const u = p && (await db.get('SELECT * FROM users WHERE id=? AND active=1', p.uid));
  if (!u || p.h !== pwTag(u.password_hash)) return next(new HttpError(401, 'Please sign in'));
  req.user = u; next();
}
const needRole = (...roles) => (req, _res, next) => (roles.includes(req.user.role) ? next() : next(forbid()));
const needLearner = (req, _res, next) => ((req.user.role === 'student' || req.user.is_learner) ? next() : next(forbid('Learner access only')));
const isStaff = (u) => u.role === 'council' || u.role === 'admin';
const publicUser = (u) => ({ id: u.id, name: u.name, usn: u.usn, department: u.department, email: u.email, role: u.role, councilTitle: u.council_title, councilDept: u.council_dept,
  isLearner: !!(u.role === 'student' || u.is_learner), canForward: u.role === 'council' && !!u.can_forward, shift: u.shift, avatar: u.avatar, teamId: u.team_id || null, mustChangePw: !!u.must_change_pw });

// ---- auth routes ----
app.post('/api/login', loginLimiter, wrap(async (req, res) => {
  const idRaw = str(req.body.login ?? req.body.email, 200).replace(/\s+/g, ''), pw = String(req.body.password || '');
  const byEmail = idRaw.includes('@'), email = idRaw.toLowerCase(), usn = idRaw.toUpperCase();
  const key = 'login:' + clientIp(req) + ':' + email;
  const row = await db.get('SELECT n, reset_at FROM rate_limits WHERE k=?', key);
  if (row && Number(row.reset_at) > Date.now() && row.n >= 8) throw new HttpError(429, 'Too many attempts. Try again in a minute.');
  const u = await db.get(byEmail ? 'SELECT * FROM users WHERE email=?' : 'SELECT * FROM users WHERE usn=?', byEmail ? email : usn);
  if (u && u.active && !u.claimed) throw new HttpError(403, 'This account is not set up yet. Tap "First time here? Set up your account" and choose your password.');
  if (!u || !u.active || !verifyPassword(pw, u.password_hash)) { await rateHit(key, 60000); throw new HttpError(401, 'Wrong email or password'); }
  if (row) await db.run('DELETE FROM rate_limits WHERE k=?', key);
  res.setHeader('Set-Cookie', `sid=${makeToken(u)}; ${cookieFlags()}; Max-Age=${SESSION_DAYS * 86400}`);
  return { user: publicUser(u) };
}));
// First-time setup: a person on the roster enters their USN and chooses their own password. Works once per account; resets by admin/council still work afterwards.
app.post('/api/claim', loginLimiter, wrap(async (req, res) => {
  const usn = str(req.body.usn, 60).replace(/\s+/g, '').toUpperCase(), pw = String(req.body.password || '');
  if (!usn) throw bad('Enter your USN');
  if (pw.length < 8) throw bad('Choose a password of at least 8 characters');
  if (pw.toUpperCase() === usn) throw bad('Your password cannot be your USN');
  const key = 'claim:' + clientIp(req) + ':' + usn, hits = await db.get('SELECT n, reset_at FROM rate_limits WHERE k=?', key);
  if (hits && Number(hits.reset_at) > Date.now() && hits.n >= 8) throw new HttpError(429, 'Too many attempts. Try again in a minute.');
  const fail = async () => { await rateHit(key, 60000); throw new HttpError(409, 'We could not set this up. Check your USN. If you already set a password, sign in instead, or ask the admin or a council member to reset it.'); };
  const u = await db.get("SELECT * FROM users WHERE usn=? AND active=1 AND claimed=0 AND role<>'admin'", usn);
  if (!u) return fail();
  await db.run('UPDATE users SET password_hash=?, claimed=1, must_change_pw=0 WHERE id=? AND claimed=0', hashPassword(pw), u.id);
  const now = await db.get('SELECT * FROM users WHERE id=?', u.id);
  if (!verifyPassword(pw, now.password_hash)) return fail(); // someone else claimed it first
  await audit(u.id, 'account.claim', usn);
  res.setHeader('Set-Cookie', `sid=${makeToken(now)}; ${cookieFlags()}; Max-Age=${SESSION_DAYS * 86400}`);
  return { user: publicUser(now) };
}));
app.post('/api/logout', wrap((_req, res) => { res.setHeader('Set-Cookie', `sid=; ${cookieFlags()}; Max-Age=0`); return { ok: true }; }));

app.get('/api/plan', (_req, res) => { res.setHeader('Cache-Control', 'private, max-age=300'); res.json(plan); });

app.use('/api', ah(authImpl));

const defaultAttWeek = (today, start) => {
  const w = weekStartOf(today), sw = start ? weekStartOf(start) : w;
  return w < sw ? sw : w;
};

app.get('/api/bootstrap', wrap(async (req) => {
  const today = localDate(), start = (await setting('start_date'));
  return { me: publicUser(req.user), meta, today, startDate: start, expectedDay: expectedDay(start, today), totalDays: TOTAL_DAYS,
    weekStart: weekStartOf(today), startWeek: start ? weekStartOf(start) : weekStartOf(today), reportTemplate: REPORT_TEMPLATE, requirePwChange: REQUIRE_PW_CHANGE, workspaces: WORKSPACES, discussion: DISCUSSION, departments: DEPARTMENTS, roleInfo: meta.roles[req.user.council_title] || null,
    location: { required: (await setting('location_required')) !== '0', labSet: !!(await labPoint()), radius: Number((await setting('lab_radius_m'))) || 150 }, councilDepts: [...new Set((await db.all("SELECT council_dept d FROM users WHERE council_dept IS NOT NULL")).map((r) => r.d))] };
}));

app.post('/api/me/password', wrap(async (req, res) => {
  const next = String(req.body.next || '');
  if (!verifyPassword(String(req.body.current || ''), req.user.password_hash)) throw bad('Current password is wrong');
  if (next.length < 8) throw bad('New password must be at least 8 characters');
  (await db.run('UPDATE users SET password_hash=?, must_change_pw=0 WHERE id=?', hashPassword(next), req.user.id));
  res.setHeader('Set-Cookie', `sid=${makeToken((await db.get('SELECT * FROM users WHERE id=?', req.user.id)))}; ${cookieFlags()}; Max-Age=${SESSION_DAYS * 86400}`);
  return { ok: true };
}));
app.patch('/api/me', wrap(async (req) => {
  const avatar = str(req.body.avatar, 8);
  if (avatar) await db.run('UPDATE users SET avatar=? WHERE id=?', avatar, req.user.id);
  if (req.body.email !== undefined) {
    const email = str(req.body.email, 200).toLowerCase();
    if (email && !/^\S+@\S+\.\S+$/.test(email)) throw bad('Enter a valid email address');
    if (email && (await db.get('SELECT 1 FROM users WHERE email=? AND id<>?', email, req.user.id))) throw new HttpError(409, 'That email is already used by someone else');
    await db.run('UPDATE users SET email=? WHERE id=?', email || null, req.user.id);
  }
  return publicUser(await db.get('SELECT * FROM users WHERE id=?', req.user.id));
}));

// ---------- notifications ----------
async function notify(userIds, title, body = '', link = '') {
  const ids = [...new Set(await userIds)]; if (!ids.length) return;
  await db.run('INSERT INTO notifications(user_id,title,body,link) VALUES ' + ids.map(() => '(?,?,?,?)').join(','), ...ids.flatMap((id) => [id, String(title).slice(0, 160), String(body).slice(0, 400), link]));
}
const idsWhere = async (sql, ...a) => (await db.all(sql, ...a)).map((r) => r.id);
const adminIds = async () => (await idsWhere("SELECT id FROM users WHERE role='admin' AND active=1"));
const forwarderIds = async () => (await idsWhere("SELECT id FROM users WHERE role='council' AND can_forward=1 AND active=1"));
const learnerIds = async () => (await idsWhere("SELECT id FROM users WHERE active=1 AND (role='student' OR is_learner=1)"));
app.get('/api/notifications', wrap(async (req) => ({
  unread: (await db.get('SELECT COUNT(*) c FROM notifications WHERE user_id=? AND read=0', req.user.id)).c,
  items: (await db.all('SELECT id,title,body,link,read,created_at FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 40', req.user.id)) })));
app.post('/api/notifications/read', wrap(async (req) => {
  if (req.body.id) (await db.run('UPDATE notifications SET read=1 WHERE id=? AND user_id=?', int(req.body.id), req.user.id));
  else (await db.run('UPDATE notifications SET read=1 WHERE user_id=?', req.user.id));
  return { ok: true };
}));

// ---------- learner: progress ----------
app.get('/api/me/progress', needLearner, wrap(async (req) => (await snapshot(req.user.id))));

// ----- watch sessions: Start -> timer -> quiz (the only way to complete a video) -----
const TIMER_SCALE = Number(process.env.TIMER_SCALE) > 0 ? Number(process.env.TIMER_SCALE) : 1; // e.g. 0.02 to demo quickly
const QUIZ_PASS = 0.75, QUIZ_MAX = 5, QUIZ_MIN_BANK = 4, TAKEAWAY_MIN = 40;
const requiredSeconds = (it) => Math.max(5, Math.round(((it.min * 60) / (parseFloat(it.speed) || 1)) * 0.9 * TIMER_SCALE));
async function watchItem(uid, day, idx) {
  if (!(day >= 1 && day <= TOTAL_DAYS)) throw bad('Bad day');
  const it = DAY(day).items[idx];
  if (!it || !it.url) throw bad('Bad item');
  if (day > (await unlockedUpTo(uid))) throw forbid('Finish the previous days first');
  return it;
}
const sessionState = (r, now = Date.now()) => r && { idx: r.idx, startedAt: r.started_at, requiredS: r.required_s, passed: !!r.passed, attempts: r.attempts,
  remainingS: Math.max(0, Math.ceil(r.required_s - (now - r.started_at) / 1000)), lastScore: r.score };
app.get('/api/me/watch', needLearner, wrap(async (req) => {
  const day = int(req.query.day), now = Date.now();
  const rows = (await db.all('SELECT * FROM watch_sessions WHERE user_id=? AND day=?', req.user.id, day));
  return { serverNow: now, sessions: Object.fromEntries(rows.map((r) => [r.idx, sessionState(r, now)])) };
}));
app.post('/api/me/watch/start', needLearner, wrap(async (req) => {
  const day = int(req.body.day), idx = int(req.body.idx, -1), uid = req.user.id, it = (await watchItem(uid, day, idx)), now = Date.now();
  (await db.run('INSERT OR IGNORE INTO watch_sessions(user_id,day,idx,started_at,required_s) VALUES(?,?,?,?,?)', uid, day, idx, now, requiredSeconds(it)));
  const r = (await db.get('SELECT * FROM watch_sessions WHERE user_id=? AND day=? AND idx=?', uid, day, idx));
  return { serverNow: now, session: sessionState(r, now) };
}));
const bankFor = async (url) => (await db.all('SELECT id,q,options,answer FROM video_questions WHERE video_key=?', url)).map((r) => ({ ...r, options: JSON.parse(r.options) }));
const shuf = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
app.post('/api/me/watch/quiz', needLearner, wrap(async (req) => {
  const day = int(req.body.day), idx = int(req.body.idx, -1), uid = req.user.id, it = (await watchItem(uid, day, idx)), now = Date.now();
  const r = (await db.get('SELECT * FROM watch_sessions WHERE user_id=? AND day=? AND idx=?', uid, day, idx));
  if (!r) throw bad('Press Start on the video first');
  if (r.passed) throw bad('You already completed this video');
  const left = Math.ceil(r.required_s - (now - r.started_at) / 1000);
  if (left > 0) throw new HttpError(403, `Keep watching: the quiz unlocks in ${Math.floor(left / 60)}m ${left % 60}s`);
  const bank = (await bankFor(it.url));
  if (bank.length < QUIZ_MIN_BANK) return { mode: 'takeaway', minChars: TAKEAWAY_MIN, title: it.title };
  const picked = shuf(bank).slice(0, QUIZ_MAX);
  (await db.run('UPDATE watch_sessions SET served=? WHERE user_id=? AND day=? AND idx=?', JSON.stringify(picked.map((q) => q.id)), uid, day, idx));
  return { mode: 'quiz', title: it.title, passMark: Math.ceil(picked.length * QUIZ_PASS), questions: picked.map((q) => ({ id: q.id, q: q.q, options: shuf(q.options) })) };
}));
app.post('/api/me/watch/submit', needLearner, wrap(async (req) => {
  const day = int(req.body.day), idx = int(req.body.idx, -1), uid = req.user.id, it = (await watchItem(uid, day, idx)), now = Date.now();
  const r = (await db.get('SELECT * FROM watch_sessions WHERE user_id=? AND day=? AND idx=?', uid, day, idx));
  if (!r) throw bad('Press Start on the video first');
  if (r.passed) throw bad('You already completed this video');
  if (Math.ceil(r.required_s - (now - r.started_at) / 1000) > 0) throw forbid('The timer is still running');
  const complete = async (score, total, takeaway) => {
    const xp = XP.video + (total && score === total ? XP.videoPerfect : 0);
    (await tx(async () => {
      (await db.run('UPDATE watch_sessions SET passed=1, attempts=attempts+1, score=?, takeaway=? WHERE user_id=? AND day=? AND idx=?', score, takeaway || null, uid, day, idx));
      (await db.run('INSERT OR IGNORE INTO progress(user_id,day,item_key,done_date) VALUES(?,?,?,?)', uid, day, 'v' + idx, localDate()));
      (await addXp(uid, xp, `Day ${day}: ${it.title.slice(0, 60)}`, `v:${day}:${idx}`));
    }));
    return xp;
  };
  if (typeof req.body.takeaway === 'string') {
    if ((await bankFor(it.url)).length >= QUIZ_MIN_BANK) throw bad('This video has a quiz');
    const t = str(req.body.takeaway, 1500);
    if (t.length < TAKEAWAY_MIN) throw bad(`Write at least ${TAKEAWAY_MIN} characters about what you learned`);
    const xp = (await complete(0, 0, t)); return { passed: true, xp, progress: (await snapshot(uid)) };
  }
  const served = JSON.parse(r.served || '[]'), answers = Array.isArray(req.body.answers) ? req.body.answers : [];
  if (!served.length) throw bad('Open the quiz first');
  const bank = Object.fromEntries((await bankFor(it.url)).map((q) => [q.id, q]));
  const given = Object.fromEntries(answers.map((a) => [int(a.id), String(a.answer ?? '')]));
  const results = served.map((id) => ({ id, correct: bank[id] ? given[id] === bank[id].answer : false }));
  const score = results.filter((x) => x.correct).length, total = served.length, need = Math.ceil(total * QUIZ_PASS);
  if (score >= need) {
    const xp = (await complete(score, total));
    return { passed: true, score, total, xp, results: results.map((x) => ({ ...x, answer: bank[x.id]?.answer })), progress: (await snapshot(uid)) };
  }
  // failed: the quiz unlocks again only after re-watching half of the video
  (await db.run('UPDATE watch_sessions SET attempts=attempts+1, score=?, started_at=?, served=NULL WHERE user_id=? AND day=? AND idx=?', score, now - Math.floor(r.required_s * 500), uid, day, idx));
  return { passed: false, score, total, need, results, session: sessionState((await db.get('SELECT * FROM watch_sessions WHERE user_id=? AND day=? AND idx=?', uid, day, idx))), serverNow: now };
}));

app.post('/api/me/build', needLearner, wrap(async (req) => {
  const day = int(req.body.day), url = str(req.body.url, 500), notes = str(req.body.notes, 2000), uid = req.user.id;
  if (day < 1 || day > TOTAL_DAYS) throw bad('Bad day');
  if (!isUrl(url)) throw bad('Paste a valid link to your GitHub repo or commit (https://...)');
  if (day > (await unlockedUpTo(uid))) throw forbid('Finish the previous days first');
  (await db.run(`INSERT INTO builds(user_id,day,url,notes,status) VALUES(?,?,?,?,'pending')
    ON CONFLICT(user_id,day) DO UPDATE SET url=excluded.url, notes=excluded.notes, status='pending', feedback=NULL, submitted_at=datetime('now')`, uid, day, url, notes));
  (await db.run('INSERT OR IGNORE INTO progress(user_id,day,item_key,done_date) VALUES(?,?,?,?)', uid, day, 'build', localDate()));
  (await addXp(uid, XP.build, `Day ${day} build shipped`, `b:${day}`));
  return (await snapshot(uid));
}));

app.post('/api/me/quiz', needLearner, wrap(async (req) => {
  const day = int(req.body.day), score = int(req.body.score), total = int(req.body.total, 1), uid = req.user.id;
  if (day < 1 || day > TOTAL_DAYS || total < 1 || total > 10 || score < 0 || score > total) throw bad('Bad quiz result');
  if (day > (await unlockedUpTo(uid))) throw forbid('Finish the previous days first');
  (await db.run('INSERT OR IGNORE INTO progress(user_id,day,item_key,done_date) VALUES(?,?,?,?)', uid, day, 'quiz', localDate()));
  (await addXp(uid, score * XP.quizPerQ, `Day ${day} quiz`, `q:${day}`));
  return (await snapshot(uid));
}));

// ----- weekly MCQ tests (proctored 60 min, up to 45 MCQs, 3 warnings max) -----
const shapeWt = (t, qCount = 0) => ({ ...t, topics: safeJsonArray(t.topics), qCount: Number(qCount) });
function safeJsonArray(s) { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
const wtAttemptClient = (a, now = Date.now()) => a && {
  startedAt: a.started_at, durationS: a.duration_s,
  remainingS: a.submitted_at ? 0 : Math.max(0, Math.ceil(a.duration_s - (now - a.started_at) / 1000)),
  warnings: a.warnings, submitted: !!a.submitted_at, submittedAt: a.submitted_at,
  score: a.score, total: a.total, xpAwarded: a.xp_awarded, terminatedReason: a.terminated_reason
};
async function loadServedQuestions(week, ids) {
  const rows = await db.all('SELECT id,topic,q,options FROM weekly_questions WHERE week=?', week);
  const by = Object.fromEntries(rows.map((r) => [r.id, { id: r.id, topic: r.topic, q: r.q, options: shuf(JSON.parse(r.options)) }]));
  return ids.map((id) => by[id]).filter(Boolean);
}

// The 60-minute limit is enforced here, not only in the browser. A submission is accepted for WT_GRACE_MS after time is up (slow networks);
// after that the attempt is closed with no score and no XP. No extra reads: the attempt row already holds started_at and duration_s.
const WT_GRACE_MS = 120000;
const wtExpired = (a, now = Date.now()) => !a.submitted_at && now > Number(a.started_at) + a.duration_s * 1000 + WT_GRACE_MS;
async function wtCloseExpired(a) {
  await db.run("UPDATE weekly_attempts SET answers='{}', score=0, total=?, xp_awarded=0, terminated_reason='Time expired', submitted_at=datetime('now') WHERE user_id=? AND week=? AND submitted_at IS NULL", safeJsonArray(a.served).length, a.user_id, a.week);
  return db.get('SELECT * FROM weekly_attempts WHERE user_id=? AND week=?', a.user_id, a.week);
}
app.get('/api/me/weekly-tests/day/:day', needLearner, wrap(async (req) => {
  const t = await db.get('SELECT * FROM weekly_tests WHERE day=?', int(req.params.day));
  if (!t) return { test: null };
  const qCount = (await db.get('SELECT COUNT(*) c FROM weekly_questions WHERE week=?', t.week)).c;
  const available = t.status === 'approved' || req.user.role !== 'student';
  const base = { week: t.week, day: t.day, title: t.title, project: t.project, topics: safeJsonArray(t.topics),
    durationMin: t.duration_min, targetQuestions: t.target_questions, xpPerQ: t.xp_per_q, qCount, status: t.status, available };
  if (!available) return { test: base };
  let a = await db.get('SELECT * FROM weekly_attempts WHERE user_id=? AND week=?', req.user.id, t.week);
  const now = Date.now();
  if (a && wtExpired(a, now)) a = await wtCloseExpired(a);
  let questions = null, results = null;
  if (a && !a.submitted_at) questions = await loadServedQuestions(t.week, safeJsonArray(a.served));
  if (a && a.submitted_at) {
    const bank = Object.fromEntries((await db.all('SELECT id,q,answer FROM weekly_questions WHERE week=?', t.week)).map((r) => [r.id, r]));
    const given = safeJson(a.answers);
    results = safeJsonArray(a.served).map((id) => ({ id, q: bank[id]?.q || '', given: given[id] ?? '', correct: bank[id] ? given[id] === bank[id].answer : false, answer: bank[id]?.answer || '' }));
  }
  return { serverNow: now, test: base, attempt: wtAttemptClient(a, now), questions, results };
}));

app.post('/api/me/weekly-tests/:week/start', needLearner, wrap(async (req) => {
  const t = await db.get('SELECT * FROM weekly_tests WHERE week=?', int(req.params.week));
  if (!t) throw notFound();
  if (req.user.role === 'student' && t.status !== 'approved') throw forbid('This weekly test is not published yet');
  if (t.day > (await unlockedUpTo(req.user.id))) throw forbid('Finish the previous days first');
  let a = await db.get('SELECT * FROM weekly_attempts WHERE user_id=? AND week=?', req.user.id, t.week);
  if (a && wtExpired(a)) a = await wtCloseExpired(a);
  if (a?.submitted_at) throw bad('You have already submitted this weekly test');
  const now = Date.now();
  if (!a) {
    const qs = await db.all('SELECT id FROM weekly_questions WHERE week=? ORDER BY id', t.week);
    if (!qs.length) throw bad('No questions in this weekly test yet');
    const picked = shuf(qs).slice(0, t.target_questions).map((x) => x.id);
    await db.run('INSERT INTO weekly_attempts(user_id,week,started_at,duration_s,served) VALUES(?,?,?,?,?)',
      req.user.id, t.week, now, t.duration_min * 60, JSON.stringify(picked));
    a = await db.get('SELECT * FROM weekly_attempts WHERE user_id=? AND week=?', req.user.id, t.week);
  }
  return { serverNow: now, attempt: wtAttemptClient(a, now), questions: await loadServedQuestions(t.week, safeJsonArray(a.served)) };
}));

app.post('/api/me/weekly-tests/:week/warn', needLearner, wrap(async (req) => {
  const week = int(req.params.week);
  const a = await db.get('SELECT * FROM weekly_attempts WHERE user_id=? AND week=?', req.user.id, week);
  if (!a || a.submitted_at) return { warnings: a?.warnings || 0 };
  const next = Math.min(3, a.warnings + 1);
  await db.run('UPDATE weekly_attempts SET warnings=? WHERE user_id=? AND week=?', next, req.user.id, week);
  await audit(req.user.id, 'weekly_test.warn', `week ${week} #${next}: ${str(req.body.reason, 120)}`);
  return { warnings: next };
}));

app.post('/api/me/weekly-tests/:week/submit', needLearner, wrap(async (req) => {
  const t = await db.get('SELECT * FROM weekly_tests WHERE week=?', int(req.params.week));
  if (!t) throw notFound();
  const a = await db.get('SELECT * FROM weekly_attempts WHERE user_id=? AND week=?', req.user.id, t.week);
  if (!a) throw bad('Start the weekly test first');
  if (wtExpired(a)) { await wtCloseExpired(a); throw bad('Time is up. This attempt was closed because it was submitted after the time limit, so it has no score.'); }
  if (a.submitted_at) throw bad('You already submitted this weekly test');
  const served = safeJsonArray(a.served);
  const bank = Object.fromEntries((await db.all('SELECT id,q,answer FROM weekly_questions WHERE week=?', t.week)).map((r) => [r.id, r]));
  const rawAns = req.body.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
  const cleanAns = {};
  for (const id of served) if (rawAns[id] != null) cleanAns[id] = String(rawAns[id]);
  const results = served.map((id) => ({ id, q: bank[id]?.q || '', given: cleanAns[id] ?? '', correct: bank[id] ? cleanAns[id] === bank[id].answer : false, answer: bank[id]?.answer || '' }));
  const score = results.filter((r) => r.correct).length, total = served.length, xp = score * t.xp_per_q;
  const warnings = Math.min(3, Math.max(a.warnings, int(req.body.warnings, a.warnings)));
  const reason = str(req.body.reason, 200) || null;
  await tx(async () => {
    await db.run("UPDATE weekly_attempts SET answers=?, score=?, total=?, xp_awarded=?, warnings=?, terminated_reason=?, submitted_at=datetime('now') WHERE user_id=? AND week=?",
      JSON.stringify(cleanAns), score, total, xp, warnings, reason, req.user.id, t.week);
    await db.run('INSERT OR IGNORE INTO progress(user_id,day,item_key,done_date) VALUES(?,?,?,?)', req.user.id, t.day, 'wt', localDate());
    if (xp > 0) await addXp(req.user.id, xp, `Week ${t.week} MCQ Test (${score}/${total})`, `wt:${t.week}`);
  });
  return { score, total, xpAwarded: xp, warnings, terminatedReason: reason, results, progress: await snapshot(req.user.id) };
}));

app.delete('/api/me/weekly-tests/:week/preview-attempt', needLearner, wrap(async (req) => {
  const t = await db.get('SELECT * FROM weekly_tests WHERE week=?', int(req.params.week));
  if (!t) throw notFound();
  if (req.user.role === 'student' || t.status === 'approved') throw forbid('Published attempts cannot be reset');
  await tx(async () => {
    await db.run('DELETE FROM weekly_attempts WHERE user_id=? AND week=?', req.user.id, t.week);
    await db.run('DELETE FROM progress WHERE user_id=? AND day=? AND item_key=?', req.user.id, t.day, 'wt');
    await removeXp(req.user.id, `wt:${t.week}`);
  });
  return { ok: true, progress: await snapshot(req.user.id) };
}));

app.get('/api/leaderboard', wrap(async () => {
  const people = await db.all("SELECT id,name,avatar FROM users WHERE active=1 AND (role='student' OR is_learner=1)");
  const snaps = await snapshots(people.map((u) => u.id));
  const rows = people.map((u) => { const s = snaps.get(u.id); return { id: u.id, name: u.name, avatar: u.avatar, xp: s.xp, weekXp: s.weekXp, level: s.level, streak: s.streak, days: s.completed.length }; });
  return rows.sort((a, b) => b.weekXp - a.weekXp || b.xp - a.xp);
}));

// ---------- attendance + location ----------
const settingNum = async (k) => { const v = (await setting(k)); return v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null; };
const labPoint = async () => { const lat = (await settingNum('lab_lat')), lng = (await settingNum('lab_lng')); return lat != null && lng != null ? { lat, lng } : null; };
function haversine(a, b) {
  const R = 6371000, rad = (x) => (x * Math.PI) / 180, dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const fmtDist = (m) => (m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m');
function shapeAttendance(week, planRows, cis) {
  return { weekStart: week, plan: Object.fromEntries(planRows.map((r) => [r.dow, r.mode])),
    checkins: Object.fromEntries(cis.map((c) => [c.date, { mode: c.mode, note: c.note, offPlan: !!c.off_plan, lat: c.lat, lng: c.lng, distanceM: c.distance_m }])),
    days: [1, 2, 3, 4, 5, 6].map((d) => ({ dow: d, date: addDays(week, d - 1) })), today: localDate() };
}
async function attendanceFor(uid, week) {
  const [planRows, cis] = await Promise.all([
    db.all('SELECT dow,mode FROM attendance_plan WHERE user_id=? AND week_start=?', uid, week),
    db.all('SELECT date,mode,note,off_plan,lat,lng,accuracy,distance_m FROM checkins WHERE user_id=? AND date BETWEEN ? AND ?', uid, week, addDays(week, 6))]);
  return shapeAttendance(week, planRows, cis);
}
app.get('/api/me/attendance', needLearner, wrap(async (req) => {
  const today = localDate(), start = await setting('start_date');
  const week = isDate(req.query.week) ? weekStartOf(req.query.week) : defaultAttWeek(today, start);
  return (await attendanceFor(req.user.id, week));
}));
app.put('/api/me/attendance', needLearner, wrap(async (req) => {
  const week = str(req.body.weekStart, 10), today = localDate(), start = await setting('start_date'), uid = req.user.id;
  if (!isDate(week) || dow(week) !== 1) throw bad('weekStart must be a Monday');
  if (start && week < weekStartOf(start)) throw bad('The program starts on ' + start);
  if (week < weekStartOf(today)) throw bad('You cannot change a past week');
  if (week > addDays(weekStartOf(today), 14)) throw bad('Too far ahead');
  const p = req.body.plan || {};
  const modes = [1, 2, 3, 4, 5, 6].map((d) => p[d]);
  if (modes.some((m) => m !== 'lab' && m !== 'remote')) throw bad('Choose Lab or Remote for every day Mon-Sat');
  if (modes.filter((m) => m === 'lab').length !== 3) throw bad('Pick exactly 3 CoE Lab days and 3 Remote days');
  const locked = (await db.all('SELECT date,mode FROM checkins WHERE user_id=? AND date BETWEEN ? AND ?', uid, week, addDays(week, 6)));
  for (const c of locked) if (modes[dow(c.date) - 1] !== c.mode) throw bad(`${c.date} already has a ${c.mode} check-in and cannot be changed`);
  (await tx(async () => {
    (await db.run('DELETE FROM attendance_plan WHERE user_id=? AND week_start=?', uid, week));
    for (let i = 0; i < modes.length; i++) (await db.run('INSERT INTO attendance_plan(user_id,week_start,dow,mode) VALUES(?,?,?,?)', uid, week, i + 1, modes[i]));
  }));
  return (await attendanceFor(uid, week));
}));
app.post('/api/me/checkin', needLearner, wrap(async (req) => {
  const uid = req.user.id, today = localDate(), mode = str(req.body.mode, 10), note = str(req.body.note, 500);
  if (dow(today) === 7) throw bad('Sunday is a rest day');
  if (mode !== 'lab' && mode !== 'remote') throw bad('Pick Lab or Remote');
  if ((await db.get('SELECT 1 FROM checkins WHERE user_id=? AND date=?', uid, today))) throw new HttpError(409, 'You already checked in today');
  const planned = (await db.get('SELECT mode FROM attendance_plan WHERE user_id=? AND week_start=? AND dow=?', uid, weekStartOf(today), dow(today)));
  if (!planned) throw bad('Plan your week first (3 Lab + 3 Remote days)');
  // location
  const lat = Number(req.body.lat), lng = Number(req.body.lng), acc = Number(req.body.accuracy);
  const hasLoc = req.body.lat != null && req.body.lng != null && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  if ((await setting('location_required')) !== '0' && !hasLoc) throw bad('Location is required to check in. Allow location access for this site in your browser and try again.');
  const lab = (await labPoint()), radius = (await settingNum('lab_radius_m')) || 150;
  const dist = hasLoc && lab ? Math.round(haversine({ lat, lng }, lab)) : null;
  if (mode === 'lab') {
    if (lab && hasLoc && dist - Math.min(Math.max(acc || 0, 0), 150) > radius) throw bad(`You are about ${fmtDist(dist)} from the CoE Lab (limit ${radius} m). Lab check-in only works at the lab. Choose Remote if you are working elsewhere.`);
    if (str(req.body.code, 10) !== labCode(today)) throw bad("That lab code is wrong. Ask a council member at the CoE Lab for today's code.");
  }
  if (mode === 'remote' && note.length < 10) throw bad('Add a short stand-up update (what you will build today)');
  (await db.run('INSERT INTO checkins(user_id,date,mode,note,off_plan,lat,lng,accuracy,distance_m) VALUES(?,?,?,?,?,?,?,?,?)', uid, today, mode, note, planned.mode !== mode ? 1 : 0, hasLoc ? lat : null, hasLoc ? lng : null, hasLoc && Number.isFinite(acc) ? Math.round(acc) : null, dist));
  (await addXp(uid, XP.checkin, `${mode === 'lab' ? 'Lab' : 'Remote'} check-in`, `c:${today}`));
  return (await attendanceFor(uid, weekStartOf(today)));
}));

// ---------- tasks (learner side) ----------
const assignmentRows = async (where, ...args) => (await db.all(`
  SELECT a.id, a.status, a.proof_url, a.note, a.feedback, a.submitted_at, a.user_id, u.name user_name, u.avatar user_avatar,
         t.id task_id, t.title, t.description, t.due_date, t.xp, t.link, t.milestone_id, m.title milestone_title, c.name created_by_name
  FROM assignments a JOIN tasks t ON t.id=a.task_id JOIN users u ON u.id=a.user_id
  LEFT JOIN milestones m ON m.id=t.milestone_id LEFT JOIN users c ON c.id=t.created_by WHERE ${where} ORDER BY t.due_date IS NULL, t.due_date, t.id DESC`, ...args));

app.get('/api/me/tasks', needLearner, wrap(async (req) => (await assignmentRows('a.user_id=?', req.user.id))));
app.post('/api/me/tasks/:id/submit', needLearner, wrap(async (req) => {
  const a = (await db.get('SELECT * FROM assignments WHERE id=? AND user_id=?', int(req.params.id), req.user.id));
  if (!a) throw notFound();
  if (a.status === 'approved') throw bad('Already approved');
  const proof = str(req.body.proof_url, 500), note = str(req.body.note, 2000);
  if (proof && !isUrl(proof)) throw bad('Proof link must start with https://');
  if (!proof && note.length < 5) throw bad('Add a link or a short note describing what you did');
  (await db.run("UPDATE assignments SET status='submitted', proof_url=?, note=?, submitted_at=datetime('now'), feedback=NULL WHERE id=?", proof || null, note, a.id));
  return (await assignmentRows('a.id=?', a.id))[0];
}));

// ---------- teams (learner side + team leader powers) ----------
const teamMembers = (teamId) => db.all('SELECT id,name,usn,department,avatar,shift,email FROM users WHERE team_id=? AND active=1 ORDER BY name', teamId);
const teamProjects = (teamId) => db.all(`SELECT tp.*, sub.name submitted_by_name, rev.name reviewed_by_name
  FROM team_projects tp LEFT JOIN users sub ON sub.id=tp.submitted_by LEFT JOIN users rev ON rev.id=tp.reviewed_by
  WHERE tp.team_id=? ORDER BY tp.week, tp.id DESC`, teamId);
const teamTasks = async (teamId) => (await db.all(`SELECT tt.*, c.name creator_name, c.avatar creator_avatar, d.name decider_name
  FROM team_tasks tt LEFT JOIN users c ON c.id=tt.created_by LEFT JOIN users d ON d.id=tt.decided_by
  WHERE tt.team_id=? ORDER BY CASE WHEN tt.status='proposed' THEN 0 WHEN tt.status='todo' THEN 1 WHEN tt.status='doing' THEN 2 WHEN tt.status='done' THEN 3 ELSE 4 END, tt.id DESC`, teamId))
  .map((t) => ({ ...t, assignees: safeJsonArray(t.assignees) }));

async function requireMyTeam(user, requireLeader = false) {
  if (!user.team_id) throw bad('You are not assigned to a team yet');
  const t = await db.get('SELECT * FROM teams WHERE id=?', user.team_id);
  if (!t) throw notFound('Team not found');
  if (requireLeader && t.leader_id !== user.id) throw forbid('Only your Team Leader can do this');
  return t;
}
function cleanTeamTaskBody(b, validMemberIds) {
  const title = str(b.title, 160);
  if (!title) throw bad('Give the task a title');
  const description = str(b.description, 2000);
  const priority = ['low', 'medium', 'high'].includes(b.priority) ? b.priority : 'medium';
  const due = str(b.due_date, 10) || null;
  if (due && !isDate(due)) throw bad('Pick a valid due date');
  const link = str(b.link, 500) || null;
  if (link && !isUrl(link)) throw bad('Reference link must start with https://');
  const rawIds = Array.isArray(b.assignees) ? b.assignees : [];
  const assignees = [...new Set(rawIds.map(int).filter((id) => validMemberIds.has(id)))];
  return { title, description, priority, due, link, assignees };
}

app.get('/api/me/team', needLearner, wrap(async (req) => {
  if (!req.user.team_id) return { team: null, members: [], projects: [], tasks: [] };
  const t = await db.get('SELECT t.*, l.name leader_name FROM teams t LEFT JOIN users l ON l.id=t.leader_id WHERE t.id=?', req.user.team_id);
  if (!t) return { team: null, members: [], projects: [], tasks: [] };
  const [members, projects, tasks] = await Promise.all([teamMembers(t.id), teamProjects(t.id), teamTasks(t.id)]);
  return {
    team: { id: t.id, name: t.name, leaderId: t.leader_id, leaderName: t.leader_name || 'Unassigned', isLeader: t.leader_id === req.user.id },
    members, projects, tasks
  };
}));

app.post('/api/me/team/projects/:id/submit', needLearner, wrap(async (req) => {
  const t = await requireMyTeam(req.user, true);
  const p = await db.get('SELECT * FROM team_projects WHERE id=? AND team_id=?', int(req.params.id), t.id);
  if (!p) throw notFound();
  if (p.status === 'approved') throw bad('This project is already approved');
  const repo = str(req.body.repo_url, 500), notes = str(req.body.notes, 2000);
  if (!isUrl(repo)) throw bad('Paste a valid GitHub repo link (https://...)');
  await db.run("UPDATE team_projects SET repo_url=?, notes=?, status='submitted', submitted_by=?, submitted_at=datetime('now'), feedback=NULL WHERE id=?",
    repo, notes, req.user.id, p.id);
  const mates = (await teamMembers(t.id)).map((m) => m.id).filter((id) => id !== req.user.id);
  await notify(mates, `${req.user.name} submitted ${t.name}'s Week ${p.week} GitHub repo`, p.title, '/team');
  await audit(req.user.id, 'team.project.submit', `${t.name} week ${p.week}`);
  return { ok: true };
}));

async function createTeamTask(user, kind, body) {
  const t = await requireMyTeam(user, kind === 'assigned');
  const members = await teamMembers(t.id);
  const memberIds = new Set(members.map((m) => m.id));
  const clean = cleanTeamTaskBody(body, memberIds);
  const assignees = kind === 'assigned' && !clean.assignees.length ? [...memberIds] : clean.assignees;
  const status = kind === 'assigned' ? 'todo' : 'proposed';
  const r = await db.run('INSERT INTO team_tasks(team_id,kind,title,description,priority,due_date,link,assignees,status,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)',
    t.id, kind, clean.title, clean.description, clean.priority, clean.due, clean.link, JSON.stringify(assignees), status, user.id);
  const targets = kind === 'assigned' ? assignees.filter((id) => id !== user.id) : members.map((m) => m.id).filter((id) => id !== user.id);
  await notify(targets, kind === 'assigned' ? `Team task assigned: ${clean.title}` : `${user.name} proposed a team task: ${clean.title}`,
    clean.description.slice(0, 140), '/team');
  return { id: Number(r.lastInsertRowid) };
}

app.post('/api/me/team/tasks', needLearner, wrap((req) => createTeamTask(req.user, 'assigned', req.body)));
app.post('/api/me/team/proposals', needLearner, wrap((req) => createTeamTask(req.user, 'proposal', req.body)));

app.patch('/api/me/team/tasks/:id/status', needLearner, wrap(async (req) => {
  const t = await requireMyTeam(req.user, false);
  const task = await db.get('SELECT * FROM team_tasks WHERE id=? AND team_id=?', int(req.params.id), t.id);
  if (!task || task.kind !== 'assigned') throw bad('Only active assigned tasks can change status');
  const assignees = safeJsonArray(task.assignees);
  if (t.leader_id !== req.user.id && !assignees.includes(req.user.id)) throw forbid('Only an assignee or the Team Leader can update this task');
  const st = str(req.body.status, 20);
  if (!['todo', 'doing', 'done'].includes(st)) throw bad('Invalid status');
  await db.run("UPDATE team_tasks SET status=?, updated_at=datetime('now') WHERE id=?", st, task.id);
  return { ok: true };
}));

app.post('/api/me/team/tasks/:id/decide', needLearner, wrap(async (req) => {
  const t = await requireMyTeam(req.user, true);
  const task = await db.get('SELECT * FROM team_tasks WHERE id=? AND team_id=?', int(req.params.id), t.id);
  if (!task || task.status !== 'proposed') throw bad('Only pending proposed tasks can be decided');
  const decision = str(req.body.decision, 15), note = str(req.body.note, 500);
  if (!['accept', 'decline'].includes(decision)) throw bad('Decision must be accept or decline');
  if (decision === 'accept') {
    const memberIds = new Set((await teamMembers(t.id)).map((m) => m.id));
    let assignees = Array.isArray(req.body.assignees) ? req.body.assignees.map(int).filter((id) => memberIds.has(id)) : safeJsonArray(task.assignees).filter((id) => memberIds.has(id));
    if (!assignees.length) assignees = [...memberIds];
    await db.run("UPDATE team_tasks SET kind='assigned', status='todo', assignees=?, decision_note=?, decided_by=?, updated_at=datetime('now') WHERE id=?",
      JSON.stringify([...new Set(assignees)]), note || null, req.user.id, task.id);
    await notify([...new Set([task.created_by, ...assignees])].filter((id) => id !== req.user.id), `Team proposal accepted: ${task.title}`, note || 'Assigned under Team Tasks', '/team');
  } else {
    await db.run("UPDATE team_tasks SET status='declined', decision_note=?, decided_by=?, updated_at=datetime('now') WHERE id=?", note || null, req.user.id, task.id);
    if (task.created_by !== req.user.id) await notify([task.created_by], `Team proposal declined: ${task.title}`, note || '', '/team');
  }
  return { ok: true };
}));

app.delete('/api/me/team/tasks/:id', needLearner, wrap(async (req) => {
  const t = await requireMyTeam(req.user, false);
  const task = await db.get('SELECT * FROM team_tasks WHERE id=? AND team_id=?', int(req.params.id), t.id);
  if (!task) throw notFound();
  if (!(t.leader_id === req.user.id || (task.created_by === req.user.id && task.status === 'proposed'))) throw forbid('Only the Team Leader or proposer (while pending) can delete this');
  await db.run('DELETE FROM team_tasks WHERE id=?', task.id);
  return { ok: true };
}));

// ---------- staff ----------
const staff = express.Router();
staff.use(needRole('council', 'admin'));

staff.get('/labcode', wrap(() => ({ date: localDate(), code: labCode(localDate()) })));

const learners = async () => (await db.all("SELECT u.id,u.name,u.usn,u.department,u.avatar,u.shift,u.email,u.team_id,t.name team_name,(t.leader_id=u.id) is_team_lead FROM users u LEFT JOIN teams t ON t.id=u.team_id WHERE u.active=1 AND (u.role='student' OR u.is_learner=1) ORDER BY u.name"));

staff.get('/overview', wrap(async (req) => {
  const today = localDate(), exp = expectedDay(await setting('start_date'), today);
  const people = await learners(), ids = people.map((u) => u.id);
  const [cis, plans, opens, pc] = await Promise.all([
    db.all('SELECT user_id,mode,off_plan FROM checkins WHERE date=?', today),
    db.all('SELECT user_id,mode FROM attendance_plan WHERE week_start=? AND dow=?', weekStartOf(today), dow(today)),
    db.all("SELECT user_id, COUNT(*) c FROM assignments WHERE status IN ('todo','rework') GROUP BY user_id"),
    db.get("SELECT (SELECT COUNT(*) FROM builds WHERE status='pending') builds, (SELECT COUNT(*) FROM assignments WHERE status='submitted') tasks, (SELECT COUNT(*) FROM reports WHERE status='forwarded') fwd, (SELECT COUNT(*) FROM reports WHERE status='submitted') sub, (SELECT COUNT(*) FROM dept_tasks WHERE status='proposed') dt_all, (SELECT COUNT(*) FROM weekly_tests WHERE status='submitted') wt_sub, (SELECT COUNT(*) FROM weekly_tests WHERE status IN ('draft','changes')) wt_draft, (SELECT COUNT(*) FROM team_projects WHERE status='submitted') tp_sub")]);
  const snaps = await snapshots(ids);
  const ciBy = new Map(cis.map((r) => [r.user_id, r])), planBy = new Map(plans.map((r) => [r.user_id, r])), openBy = new Map(opens.map((r) => [r.user_id, r]));
  const rows = people.map((u) => {
    const s = snaps.get(u.id), ci = ciBy.get(u.id);
    return { ...u, xp: s.xp, level: s.level, streak: s.streak, completed: s.completed.length, currentDay: s.currentDay, finished: s.finished,
      behind: Math.max(0, exp - s.completed.length), lastActive: s.lastActive, today: ci ? { mode: ci.mode, offPlan: !!ci.off_plan } : null,
      plannedToday: planBy.get(u.id)?.mode || null, openTasks: openBy.get(u.id)?.c || 0, labDays: s.labDays, remoteDays: s.remoteDays };
  });
  const deptTasks = req.user.role === 'admin' ? pc.dt_all : req.user.council_dept ? (await db.get("SELECT COUNT(*) c FROM dept_tasks WHERE status='proposed' AND to_dept=?", req.user.council_dept)).c : 0;
  const weeklyTests = isWtAdmin(req.user) ? pc.wt_sub : isWtAuthor(req.user) ? pc.wt_draft : 0;
  const pending = { builds: pc.builds, tasks: pc.tasks, teamProjects: pc.tp_sub, reports: req.user.role === 'admin' ? pc.fwd : req.user.can_forward ? pc.sub : 0, deptTasks, weeklyTests };
  return { today, expectedDay: exp, totalDays: TOTAL_DAYS, students: rows, pending, labCode: labCode(today) };
}));

staff.get('/students/:id', wrap(async (req) => {
  const u = (await db.get("SELECT id,name,usn,department,role,avatar,shift,email FROM users WHERE id=? AND (role='student' OR is_learner=1)", int(req.params.id)));
  if (!u) throw notFound();
  return { user: u, snapshot: (await snapshot(u.id)), tasks: (await assignmentRows('a.user_id=?', u.id)),
    checkins: (await db.all('SELECT date,mode,note,off_plan,lat,lng,distance_m FROM checkins WHERE user_id=? ORDER BY date DESC LIMIT 30', u.id)),
    xpLog: (await db.all('SELECT amount,reason,at_date FROM xp_log WHERE user_id=? ORDER BY id DESC LIMIT 15', u.id)),
    takeaways: (await db.all('SELECT day,idx,takeaway FROM watch_sessions WHERE user_id=? AND takeaway IS NOT NULL ORDER BY day DESC, idx DESC LIMIT 20', u.id)).map((t) => ({ day: t.day, title: DAY(t.day).items[t.idx]?.title, text: t.takeaway })) };
}));

staff.post('/students/:id/reset', wrap(async (req) => {
  const u = await db.get("SELECT id,name,usn FROM users WHERE id=? AND role='student' AND active=1", int(req.params.id));
  if (!u) throw notFound('Only student accounts can be reset here. Ask the Super Admin to reset council accounts.');
  const pw = randomPassword();
  await db.run('UPDATE users SET password_hash=?, must_change_pw=1, claimed=1 WHERE id=?', hashPassword(pw), u.id);
  await audit(req.user.id, 'student.reset', u.usn || u.name);
  return { password: pw, usn: u.usn, name: u.name };
}));
staff.get('/attendance', wrap(async (req) => {
  const today = localDate(), start = await setting('start_date');
  const week = isDate(req.query.week) ? weekStartOf(req.query.week) : defaultAttWeek(today, start);
  const people = await learners(), ids = people.map((u) => u.id);
  const [plans, cis] = await Promise.all([
    db.all('SELECT user_id,dow,mode FROM attendance_plan WHERE week_start=? AND user_id = ANY(?::int[])', week, ids),
    db.all('SELECT user_id,date,mode,note,off_plan,lat,lng,accuracy,distance_m FROM checkins WHERE date BETWEEN ? AND ? AND user_id = ANY(?::int[])', week, addDays(week, 6), ids)]);
  const rows = people.map((u) => ({ ...u, ...shapeAttendance(week, plans.filter((r) => r.user_id === u.id), cis.filter((r) => r.user_id === u.id)) }));
  const sum = { lab: 0, remote: 0, missing: 0, planned: { lab: 0, remote: 0 } };
  for (const r of rows) {
    const c = r.checkins[today]; if (c) sum[c.mode]++; else if (dow(today) !== 7) sum.missing++;
    const p = r.plan[dow(today)]; if (p) sum.planned[p]++;
  }
  return { weekStart: week, today, labCode: labCode(today), rows, summary: sum };
}));

// build reviews
staff.get('/builds', wrap(async (req) => {
  const st = str(req.query.status, 10);
  return (await db.all(`SELECT b.*, u.name user_name, u.avatar user_avatar FROM builds b JOIN users u ON u.id=b.user_id
    WHERE (? = '' OR b.status=?) ORDER BY b.submitted_at DESC LIMIT 200`, st, st)).map((b) => ({ ...b, task: DAY(b.day)?.build }));
}));
staff.post('/builds/:id/review', wrap(async (req) => {
  const b = (await db.get('SELECT * FROM builds WHERE id=?', int(req.params.id)));
  if (!b) throw notFound();
  const status = str(req.body.status, 10), feedback = str(req.body.feedback, 1000);
  if (!['approved', 'rework'].includes(status)) throw bad('Decision must be approved or rework');
  if (status === 'rework' && !feedback) throw bad('Tell the student what to fix');
  (await db.run("UPDATE builds SET status=?, feedback=?, reviewer_id=?, reviewed_at=datetime('now') WHERE id=?", status, feedback, req.user.id, b.id));
  if (status === 'approved') (await addXp(b.user_id, XP.buildBonus, `Day ${b.day} build approved`, `bb:${b.day}`));
  else (await removeXp(b.user_id, `bb:${b.day}`));
  (await notify([b.user_id], status === 'approved' ? `Day ${b.day} build approved` : `Day ${b.day} build needs rework`, feedback, `/day/${b.day}`));
  (await audit(req.user.id, 'build.review', `${b.id} ${status}`));
  return { ok: true };
}));

// milestones
const milestoneProgress = async (m) => {
  const tasks = (await db.all('SELECT id FROM tasks WHERE milestone_id=?', m.id));
  const a = (await db.all(`SELECT a.status, COUNT(*) c FROM assignments a JOIN tasks t ON t.id=a.task_id WHERE t.milestone_id=? GROUP BY a.status`, m.id));
  const total = a.reduce((s, r) => s + r.c, 0), approved = a.find((r) => r.status === 'approved')?.c || 0, submitted = a.find((r) => r.status === 'submitted')?.c || 0;
  return { ...m, taskCount: tasks.length, total, approved, submitted, pct: total ? Math.round((approved / total) * 100) : 0 };
};
staff.get('/milestones', wrap(async () => (await db.all('SELECT m.*, u.name created_by_name FROM milestones m LEFT JOIN users u ON u.id=m.created_by ORDER BY m.due_date IS NULL, m.due_date, m.id DESC')).map(milestoneProgress)));
staff.post('/milestones', needRole('admin'), wrap(async (req) => {
  const title = str(req.body.title, 160);
  if (!title) throw bad('Milestone needs a title');
  const due = str(req.body.due_date, 10);
  if (due && !isDate(due)) throw bad('Bad due date');
  const r = (await db.run('INSERT INTO milestones(title,description,due_date,xp,created_by) VALUES(?,?,?,?,?)', title, str(req.body.description), due || null, Math.max(0, int(req.body.xp)), req.user.id));
  (await audit(req.user.id, 'milestone.create', title));
  return (await milestoneProgress((await db.get('SELECT * FROM milestones WHERE id=?', r.lastInsertRowid))));
}));
staff.delete('/milestones/:id', needRole('admin'), wrap(async (req) => {
  const m = (await db.get('SELECT * FROM milestones WHERE id=?', int(req.params.id)));
  if (!m) throw notFound();
  if (req.user.role !== 'admin' && m.created_by !== req.user.id) throw forbid('Only the creator or the Super Admin can delete this');
  (await db.run('DELETE FROM milestones WHERE id=?', m.id)); // tasks keep existing, milestone_id -> NULL
  (await audit(req.user.id, 'milestone.delete', m.title));
  return { ok: true };
}));

// tasks
async function createTask(creatorId, b) {
  const title = str(b.title, 160);
  if (!title) throw bad('Task needs a title');
  const due = str(b.due_date, 10);
  if (due && !isDate(due)) throw bad('Bad due date');
  if (b.link && !isUrl(str(b.link, 500))) throw bad('Reference link must start with https://');
  const mid = b.milestone_id ? int(b.milestone_id) : null;
  if (mid && !(await db.get('SELECT 1 FROM milestones WHERE id=?', mid))) throw bad('Unknown milestone');
  const ids = b.audience === 'all' || !Array.isArray(b.assignees) ? (await learners()).map((u) => u.id) : b.assignees.map(int);
  const valid = (await learners()).map((u) => u.id).filter((id) => ids.includes(id));
  if (!valid.length) throw bad('Pick at least one student');
  return (await tx(async () => {
    const r = (await db.run('INSERT INTO tasks(title,description,due_date,xp,link,milestone_id,created_by,audience) VALUES(?,?,?,?,?,?,?,?)', title, str(b.description), due || null, Math.min(1000, Math.max(0, int(b.xp, 50))), str(b.link, 500) || null, mid, creatorId, b.audience === 'all' ? 'all' : 'selected'));
    for (const id of valid) (await db.run('INSERT INTO assignments(task_id,user_id) VALUES(?,?)', r.lastInsertRowid, id));
    return r.lastInsertRowid;
  }));
}
staff.get('/tasks', wrap(async () => (await db.all(`
  SELECT t.*, m.title milestone_title, u.name created_by_name,
    (SELECT COUNT(*) FROM assignments WHERE task_id=t.id) total,
    (SELECT COUNT(*) FROM assignments WHERE task_id=t.id AND status='approved') approved,
    (SELECT COUNT(*) FROM assignments WHERE task_id=t.id AND status='submitted') submitted
  FROM tasks t LEFT JOIN milestones m ON m.id=t.milestone_id LEFT JOIN users u ON u.id=t.created_by ORDER BY t.id DESC`))));
staff.post('/tasks', needRole('admin'), wrap(async (req) => {
  const id = (await createTask(req.user.id, req.body)); (await audit(req.user.id, 'task.create', str(req.body.title, 80)));
  (await notify((await idsWhere('SELECT user_id id FROM assignments WHERE task_id=?', id)), `New quest: ${str(req.body.title, 100)}`, str(req.body.description, 200), '/tasks'));
  return { id };
}));
staff.get('/tasks/:id/assignments', wrap(async (req) => (await assignmentRows('t.id=?', int(req.params.id)))));
staff.delete('/tasks/:id', needRole('admin'), wrap(async (req) => {
  const t = (await db.get('SELECT * FROM tasks WHERE id=?', int(req.params.id)));
  if (!t) throw notFound();
  if (req.user.role !== 'admin' && t.created_by !== req.user.id) throw forbid('Only the creator or the Super Admin can delete this');
  (await tx(async () => {
    for (const a of (await db.all('SELECT id,user_id FROM assignments WHERE task_id=?', t.id))) (await removeXp(a.user_id, `t:${a.id}`));
    (await db.run('DELETE FROM tasks WHERE id=?', t.id));
  }));
  (await audit(req.user.id, 'task.delete', t.title));
  return { ok: true };
}));
staff.get('/review-queue', wrap(async () => (await assignmentRows("a.status='submitted'"))));
staff.post('/assignments/:id/review', wrap(async (req) => {
  const a = (await db.get('SELECT a.*, t.xp, t.title FROM assignments a JOIN tasks t ON t.id=a.task_id WHERE a.id=?', int(req.params.id)));
  if (!a) throw notFound();
  const status = str(req.body.status, 10), feedback = str(req.body.feedback, 1000);
  if (!['approved', 'rework'].includes(status)) throw bad('Decision must be approved or rework');
  if (status === 'rework' && !feedback) throw bad('Tell the student what to fix');
  (await tx(async () => {
    (await db.run("UPDATE assignments SET status=?, feedback=?, reviewed_by=?, reviewed_at=datetime('now') WHERE id=?", status, feedback, req.user.id, a.id));
    if (status === 'approved') {
      (await addXp(a.user_id, a.xp, `Task: ${a.title}`, `t:${a.id}`));
      const t = (await db.get('SELECT milestone_id FROM tasks WHERE id=?', a.task_id));
      if (t.milestone_id) { // milestone bonus once a student has finished every task in it
        const open = (await db.get("SELECT COUNT(*) c FROM assignments a JOIN tasks t ON t.id=a.task_id WHERE t.milestone_id=? AND a.user_id=? AND a.status<>'approved'", t.milestone_id, a.user_id)).c;
        const m = (await db.get('SELECT * FROM milestones WHERE id=?', t.milestone_id));
        if (!open && m.xp > 0) (await addXp(a.user_id, m.xp, `Milestone: ${m.title}`, `m:${m.id}`));
      }
    } else (await removeXp(a.user_id, `t:${a.id}`));
  }));
  (await notify([a.user_id], status === 'approved' ? `Quest approved: ${a.title}` : `Quest needs rework: ${a.title}`, feedback, '/tasks'));
  return { ok: true };
}));

// ---------- proposals & research reports ----------
// Flow: council member -> President / VP (gate) -> Super Admin -> students
const REPORT_TEMPLATE = {
  kinds: [{ id: 'research', label: 'Research report' }, { id: 'milestone', label: 'Milestone proposal' }, { id: 'task', label: 'Task proposal' }, { id: 'weekly', label: 'Weekly council update' }],
  priorities: ['low', 'medium', 'high', 'critical'],
  efforts: ['< 1 week', '1-2 weeks', '2-4 weeks', '1+ month'],
  sections: [
    { key: 'title', label: 'Title', type: 'text', required: true, hint: 'One line, e.g. "Using RAG for government grievance routing"' },
    { key: 'theme', label: 'Theme / area', type: 'text', required: true, hint: 'Domain or area (AI governance, agents, MLOps, outreach...)' },
    { key: 'problem', label: '1. Problem / opportunity', type: 'textarea', required: true, hint: 'What gap or opportunity did you find? Who is affected?' },
    { key: 'findings', label: '2. Key findings', type: 'textarea', required: true, hint: 'What did the research show? Facts, numbers, examples, what others are doing.' },
    { key: 'proposed_title', label: '3. What you propose', type: 'text', required: true, hint: 'The milestone or task the CoE should take on' },
    { key: 'proposed_desc', label: '   What done looks like', type: 'textarea', required: true, hint: 'Deliverables and success criteria' },
    { key: 'proposed_tasks', label: '   Suggested tasks (one per line)', type: 'textarea', required: false, hint: 'Optional breakdown the Super Admin can turn into student tasks' },
    { key: 'impact', label: '4. Expected impact', type: 'textarea', required: true, hint: 'Benefit to students, the CoE, the institution, BLH' },
    { key: 'effort', label: '5. Effort estimate', type: 'select', options: 'efforts', required: true },
    { key: 'priority', label: '6. Priority', type: 'select', options: 'priorities', required: true },
    { key: 'risks', label: '7. Risks & dependencies', type: 'textarea', required: false, hint: 'What could block this? What do you need?' },
    { key: 'resources', label: '8. Sources & references', type: 'textarea', required: true, hint: 'Links, papers, interviews. One per line.' },
    { key: 'recommendation', label: '9. Recommendation', type: 'textarea', required: true, hint: 'Your clear ask to the President' }
  ]
};
const REPORT_FIELDS = REPORT_TEMPLATE.sections.map((s) => s.key);
const isForwarder = (u) => u.role === 'council' && !!u.can_forward;
const reportRow = async (id) => (await db.get(`SELECT r.*, u.name author_name, u.council_title author_title, u.council_dept author_dept, p.name president_name
  FROM reports r JOIN users u ON u.id=r.author_id LEFT JOIN users p ON p.id=r.president_id WHERE r.id=?`, id));
const canSeeReport = (u, r) => (u.role === 'admin' ? r.status !== 'draft' : r.author_id === u.id || (isForwarder(u) && r.status !== 'draft'));

staff.get('/reports', wrap(async (req) => {
  const u = req.user;
  const where = u.role === 'admin' ? "r.status<>'draft'" : isForwarder(u) ? "(r.status<>'draft' OR r.author_id=?)" : 'r.author_id=?';
  return (await db.all(`SELECT r.id,r.title,r.kind,r.theme,r.priority,r.status,r.created_at,r.submitted_at,r.forwarded_at,r.reviewed_at,r.milestone_id,r.author_id,
      u.name author_name,u.council_title author_title
    FROM reports r JOIN users u ON u.id=r.author_id WHERE ${where} ORDER BY COALESCE(r.forwarded_at,r.submitted_at,r.created_at) DESC`, ...(u.role === 'admin' ? [] : [u.id])));
}));
staff.get('/reports/:id', wrap(async (req) => {
  const r = (await reportRow(int(req.params.id)));
  if (!r) throw notFound();
  if (!canSeeReport(req.user, r)) throw forbid();
  return r;
}));
staff.post('/reports', needRole('council'), wrap(async (req) => {
  const b = req.body, id = int(b.id);
  const kind = REPORT_TEMPLATE.kinds.some((k) => k.id === b.kind) ? b.kind : 'research';
  const vals = REPORT_FIELDS.map((k) => str(b[k], 6000));
  if (!vals[0]) throw bad('Give it a title (you can save the rest later)');
  if (id) {
    const r = (await db.get('SELECT * FROM reports WHERE id=?', id));
    if (!r || r.author_id !== req.user.id) throw notFound();
    if (!['draft', 'changes'].includes(r.status)) throw bad('This proposal has already been sent');
    (await db.run(`UPDATE reports SET kind=?, ${REPORT_FIELDS.map((k) => k + '=?').join(',')} WHERE id=?`, kind, ...vals, id));
    return { id };
  }
  const r = (await db.run(`INSERT INTO reports(author_id,kind,${REPORT_FIELDS.join(',')}) VALUES(?,?,${REPORT_FIELDS.map(() => '?').join(',')})`, req.user.id, kind, ...vals));
  return { id: Number(r.lastInsertRowid) };
}));
// step 1: author sends it up. President/VP proposals skip their own gate and go straight to the Super Admin.
staff.post('/reports/:id/submit', needRole('council'), wrap(async (req) => {
  const r = (await db.get('SELECT * FROM reports WHERE id=? AND author_id=?', int(req.params.id), req.user.id));
  if (!r) throw notFound();
  if (!['draft', 'changes'].includes(r.status)) throw bad('Already sent');
  const missing = REPORT_TEMPLATE.sections.filter((s) => s.required && !String(r[s.key] || '').trim()).map((s) => s.label.replace(/^\s*\d+\.\s*/, '').trim());
  if (missing.length) throw bad('Please complete: ' + missing.join(', '));
  const direct = isForwarder(req.user);
  (await db.run(`UPDATE reports SET status=?, submitted_at=datetime('now'), forwarded_at=${direct ? "datetime('now')" : 'NULL'}, president_id=${direct ? '?' : 'NULL'}, president_note=NULL, admin_feedback=NULL WHERE id=?`, ...(direct ? ['forwarded', req.user.id, r.id] : ['submitted', r.id])));
  if (direct) (await notify((await adminIds()), `Proposal awaiting approval: ${r.title}`, `From ${req.user.name}`, `/s/reports/${r.id}`));
  else (await notify((await forwarderIds()).filter((i) => i !== req.user.id), `New proposal to review: ${r.title}`, `From ${req.user.name} (${req.user.council_title})`, `/s/reports/${r.id}`));
  (await audit(req.user.id, 'report.submit', r.title));
  return { ok: true, status: direct ? 'forwarded' : 'submitted' };
}));
// step 2: President / VP decides
staff.post('/reports/:id/president', needRole('council'), wrap(async (req) => {
  if (!isForwarder(req.user)) throw forbid('Only the President or Vice President can review proposals');
  const r = (await db.get('SELECT * FROM reports WHERE id=?', int(req.params.id)));
  if (!r || r.status !== 'submitted') throw bad('This proposal is not waiting for your review');
  if (r.author_id === req.user.id) throw forbid('You cannot review your own proposal');
  const decision = str(req.body.decision, 10), note = str(req.body.note, 2000);
  if (!['forward', 'changes', 'rejected'].includes(decision)) throw bad('Bad decision');
  if (decision !== 'forward' && !note) throw bad('Add a note so the author knows what to do next');
  if (decision === 'forward') {
    (await db.run("UPDATE reports SET status='forwarded', president_id=?, president_note=?, forwarded_at=datetime('now') WHERE id=?", req.user.id, note || null, r.id));
    (await notify((await adminIds()), `Proposal awaiting approval: ${r.title}`, `Forwarded by ${req.user.name}`, `/s/reports/${r.id}`));
    (await notify([r.author_id], `Your proposal was forwarded to the Super Admin`, r.title, `/s/reports/${r.id}`));
  } else {
    (await db.run('UPDATE reports SET status=?, president_id=?, president_note=?, reviewed_at=datetime(\'now\') WHERE id=?', decision, req.user.id, note, r.id));
    (await notify([r.author_id], decision === 'changes' ? `Changes requested: ${r.title}` : `Proposal declined: ${r.title}`, note, `/s/reports/${r.id}`));
  }
  (await audit(req.user.id, 'report.president', `${r.id} ${decision}`));
  return { ok: true };
}));
staff.delete('/reports/:id', needRole('council'), wrap(async (req) => {
  const r = (await db.get('SELECT * FROM reports WHERE id=? AND author_id=?', int(req.params.id), req.user.id));
  if (!r) throw notFound();
  if (r.status !== 'draft') throw bad('Only drafts can be deleted');
  (await db.run('DELETE FROM reports WHERE id=?', r.id));
  return { ok: true };
}));
// step 3: Super Admin decides. Approval creates the milestone / task and assigns it to students.
staff.post('/reports/:id/review', needRole('admin'), wrap(async (req) => {
  const r = (await db.get('SELECT * FROM reports WHERE id=?', int(req.params.id)));
  if (!r || r.status === 'draft') throw notFound();
  if (r.status !== 'forwarded') throw bad(r.status === 'submitted' ? 'The President / VP has not forwarded this proposal yet' : 'This proposal has already been decided');
  const decision = str(req.body.decision, 10), feedback = str(req.body.feedback, 2000);
  if (!['approved', 'changes', 'rejected'].includes(decision)) throw bad('Bad decision');
  if (decision !== 'approved' && !feedback) throw bad('Add feedback so the author knows what to do next');
  const due = str(req.body.due_date, 10);
  if (due && !isDate(due)) throw bad('Bad due date');
  let milestoneId = r.milestone_id; const taskIds = [];
  (await tx(async () => {
    if (decision === 'approved') {
      const all = (await learnerIds());
      const mkTask = async (title, desc, xp, mid) => {
        const tr = (await db.run('INSERT INTO tasks(title,description,due_date,xp,milestone_id,created_by,audience,report_id) VALUES(?,?,?,?,?,?,?,?)', title.slice(0, 160), desc, due || null, xp, mid, req.user.id, 'all', r.id));
        for (const id of all) (await db.run('INSERT INTO assignments(task_id,user_id) VALUES(?,?)', tr.lastInsertRowid, id));
        taskIds.push(Number(tr.lastInsertRowid));
      };
      if (r.kind === 'task' || req.body.createTask) (await mkTask(r.proposed_title || r.title, r.proposed_desc || '', Math.min(1000, Math.max(0, int(req.body.taskXp, 50))), null));
      if (r.kind !== 'task' && req.body.createMilestone && !milestoneId) {
        const mr = (await db.run('INSERT INTO milestones(title,description,due_date,xp,created_by,report_id) VALUES(?,?,?,?,?,?)', r.proposed_title || r.title, r.proposed_desc || '', due || null, Math.max(0, int(req.body.xp, 200)), req.user.id, r.id));
        milestoneId = Number(mr.lastInsertRowid);
        if (req.body.createTasks && r.proposed_tasks) {
          for (const line of r.proposed_tasks.split('\n').map((l) => l.replace(/^[-*\d.\s]+/, '').trim()).filter(Boolean).slice(0, 20)) (await mkTask(line, `From proposal: ${r.title}`, 50, milestoneId));
        }
      }
    }
    (await db.run("UPDATE reports SET status=?, admin_feedback=?, reviewed_by=?, reviewed_at=datetime('now'), milestone_id=? WHERE id=?", decision, feedback || null, req.user.id, milestoneId, r.id));
  }));
  const label = { approved: 'approved', changes: 'sent back for changes', rejected: 'declined' }[decision];
  (await notify([r.author_id, ...(r.president_id ? [r.president_id] : [])], `Proposal ${label}: ${r.title}`, feedback, `/s/reports/${r.id}`));
  if (taskIds.length) (await notify((await learnerIds()), milestoneId ? `New milestone: ${r.proposed_title || r.title}` : `New quest: ${r.proposed_title || r.title}`, 'Assigned to you', '/tasks'));
  (await audit(req.user.id, 'report.review', `${r.id} ${decision}`));
  return { ok: true, milestoneId, taskIds };
}));

// ---------- video quiz bank (staff edit, admin can draft with AI) ----------
staff.get('/quiz-bank', wrap(async (req) => {
  const day = int(req.query.day, 1);
  if (!DAY(day)) throw bad('Bad day');
  return (await Promise.all(DAY(day).items.map(async (it, idx) => ({ idx, title: it.title, block: it.block, min: it.min, url: it.url,
    questions: it.url ? (await db.all('SELECT id,q,options,answer,source FROM video_questions WHERE video_key=?', it.url)).map((q) => ({ ...q, options: JSON.parse(q.options) })) : [] })))).filter((v) => v.url);
}));
const questionOk = (b) => {
  const q = str(b.q, 400), options = Array.isArray(b.options) ? b.options.map((o) => str(o, 300)) : [], answer = str(b.answer, 300);
  if (!q) throw bad('Write the question');
  if (options.length !== 4 || options.some((o) => !o) || new Set(options).size !== 4) throw bad('Give 4 different options');
  if (!options.includes(answer)) throw bad('The correct answer must be one of the options');
  return { q, options, answer };
};
staff.post('/quiz-bank', wrap(async (req) => {
  const key = str(req.body.video_key, 500);
  if (!plan.days.some((d) => d.items.some((i) => i.url === key))) throw bad('Unknown video');
  const { q, options, answer } = questionOk(req.body);
  const r = (await db.run("INSERT INTO video_questions(video_key,q,options,answer,source,created_by) VALUES(?,?,?,?,'manual',?)", key, q, JSON.stringify(options), answer, req.user.id));
  return { id: Number(r.lastInsertRowid) };
}));
staff.delete('/quiz-bank/:id', wrap(async (req) => { (await db.run('DELETE FROM video_questions WHERE id=?', int(req.params.id))); return { ok: true }; }));
staff.post('/quiz-bank/generate', needRole('admin'), ah(async (req, res, next) => {
  try {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw bad('AI drafting is off. Start the server with ANTHROPIC_API_KEY set, or write the questions by hand.');
    const day = int(req.body.day), idx = int(req.body.idx, -1), it = DAY(day)?.items[idx];
    if (!it?.url) throw bad('Unknown video');
    const prompt = `Write 5 multiple-choice questions to check that a student actually watched this video.\nVideo: "${it.title}"\nChannel: ${it.channel}\nTopic: ${it.topic}\n\nRules: test concrete ideas this video teaches (not trivia about the channel or title); 4 distinct options each; exactly one correct; keep options short. If you are not confident about the video's content, ask about the core concepts of the topic it covers.\nReply with ONLY JSON: [{"q":"...","options":["a","b","c","d"],"answer":"<exact text of the correct option>"}]`;
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: process.env.QUIZ_MODEL || 'claude-haiku-5-5', max_tokens: 1800, messages: [{ role: 'user', content: prompt }] }) });
    const j = await r.json();
    if (!r.ok) throw new HttpError(502, 'AI service error: ' + (j?.error?.message || r.status));
    const text = (j.content || []).map((c) => c.text || '').join('');
    const arr = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
    let added = 0;
    for (const x of arr.slice(0, 6)) { try { const { q, options, answer } = questionOk(x); (await db.run("INSERT INTO video_questions(video_key,q,options,answer,source,created_by) VALUES(?,?,?,?,'ai',?)", it.url, q, JSON.stringify(options), answer, req.user.id)); added++; } catch {} }
    (await audit(req.user.id, 'quiz.generate', `day ${day} #${idx} +${added}`));
    res.json({ added });
  } catch (e) { next(e); }
}));

// ---------- department workspaces (council) + updates feed (everyone) ----------
const safeJson = (t) => { try { return JSON.parse(t || '{}'); } catch { return {}; } };
const wsBoard = (dept, kind) => (kind === 'discussion' ? DISCUSSION : WORKSPACES[dept]?.boards.find((b) => b.kind === kind));
const canEditWs = (u, dept) => u.role === 'admin' || u.council_dept === dept || !!u.can_forward;
const isPublicStatus = (board, status) => (board.public || []).includes(status);
const WS_SELECT = 'SELECT i.*, o.name owner_name, c.name creator_name, (SELECT COUNT(*) FROM ws_comments WHERE item_id=i.id) comments FROM ws_items i LEFT JOIN users o ON o.id=i.owner_id LEFT JOIN users c ON c.id=i.created_by';
const wsShape = (r) => ({ ...r, meta: safeJson(r.meta) });
function wsClean(b, board) {
  const title = str(b.title, 160); if (!title) throw bad('Give it a title');
  const status = str(b.status, 30) || board.statuses[0].id;
  if (!board.statuses.some((x) => x.id === status)) throw bad('Unknown status');
  const link = str(b.link, 500); if (link && !isUrl(link)) throw bad('The link must start with https://');
  const due = str(b.due_date, 10); if (due && !isDate(due)) throw bad('Bad date');
  const meta = {};
  for (const f of board.fields) {
    const v = str(b.meta?.[f.key], 300); if (!v) continue;
    if (f.type === 'select' && !f.options.includes(v)) throw bad(`${f.label}: pick one of the options`);
    meta[f.key] = v;
  }
  return { title, body: str(b.body, 4000), link: link || null, status, due: due || null, meta: JSON.stringify(meta) };
}
async function wsOwner(id) {
  if (!id) return null;
  const o = await db.get("SELECT id FROM users WHERE id=? AND role='council' AND active=1", int(id));
  if (!o) throw bad('Pick an owner from the council');
  return o.id;
}
app.get('/api/updates', wrap(async () => (await db.all(`SELECT i.id,i.kind,i.title,i.body,i.link,i.status,i.due_date,i.meta,i.updated_at,c.name author FROM ws_items i LEFT JOIN users c ON c.id=i.created_by
  WHERE (i.kind='announce' AND i.status='published') OR (i.kind='program' AND i.status IN ('announced','running')) ORDER BY i.updated_at DESC LIMIT 60`)).map(wsShape)));
staff.get('/ws/items', wrap(async (req) => {
  const dept = str(req.query.dept, 100); if (!WORKSPACES[dept]) throw bad('Unknown department');
  return (await db.all(`${WS_SELECT} WHERE i.dept=? ORDER BY i.pinned DESC, i.updated_at DESC, i.id DESC LIMIT 300`, dept)).map(wsShape);
}));
staff.get('/ws/overview', wrap(async () => {
  const today = localDate();
  const [items, recent, pend, dts] = await Promise.all([
    db.all('SELECT dept,kind,status,due_date FROM ws_items'),
    db.all(`${WS_SELECT} ORDER BY i.updated_at DESC, i.id DESC LIMIT 10`),
    db.get("SELECT (SELECT COUNT(*) FROM reports WHERE status='submitted') submitted, (SELECT COUNT(*) FROM reports WHERE status='forwarded') forwarded, (SELECT COUNT(*) FROM dept_tasks WHERE status='proposed') dept_tasks"),
    db.all("SELECT to_dept,status FROM dept_tasks WHERE status NOT IN ('done','declined')")]);
  const depts = DEPARTMENTS.map((dept) => {
    let open = 0, overdue = 0, discussions = 0, total = 0;
    for (const i of items.filter((x) => x.dept === dept)) {
      total++; const closed = (wsBoard(dept, i.kind)?.closed || []).includes(i.status);
      if (i.kind === 'discussion') { if (!closed) discussions++; } else if (!closed) { open++; if (i.due_date && i.due_date < today) overdue++; }
    }
    return { dept, open, overdue, discussions, total, incomingTasks: dts.filter((x) => x.to_dept === dept).length };
  });
  return { depts, recent: recent.map(wsShape), proposals: { submitted: pend.submitted, forwarded: pend.forwarded, deptTasks: pend.dept_tasks } };
}));
staff.get('/ws/items/:id', wrap(async (req) => {
  const it = await db.get(`${WS_SELECT} WHERE i.id=?`, int(req.params.id)); if (!it) throw notFound();
  const comments = await db.all('SELECT m.id,m.body,m.created_at,m.user_id,u.name user_name,u.council_title user_title FROM ws_comments m LEFT JOIN users u ON u.id=m.user_id WHERE m.item_id=? ORDER BY m.id', it.id);
  return { ...wsShape(it), comments };
}));
staff.post('/ws/items', wrap(async (req) => {
  const b = req.body, dept = str(b.dept, 100), kind = str(b.kind, 30), board = wsBoard(dept, kind);
  if (!WORKSPACES[dept] || !board) throw bad('Unknown board');
  if (!canEditWs(req.user, dept)) throw forbid('Only members of this department can add items here. You can comment on existing ones.');
  const c = wsClean(b, board), owner = await wsOwner(b.owner_id);
  const r = await db.run('INSERT INTO ws_items(dept,kind,title,body,link,status,owner_id,due_date,meta,pinned,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?)', dept, kind, c.title, c.body, c.link, c.status, owner, c.due, c.meta, b.pinned ? 1 : 0, req.user.id);
  if (owner && owner !== req.user.id) await notify([owner], `${req.user.name} gave you an item: ${c.title}`, board.label, `/s/workspace/item/${r.lastInsertRowid}`);
  if (isPublicStatus(board, c.status)) await notify(await learnerIds(), `${kind === 'program' ? 'New opportunity' : 'New announcement'}: ${c.title}`, c.body.slice(0, 140), '/updates');
  return { id: r.lastInsertRowid };
}));
staff.patch('/ws/items/:id', wrap(async (req) => {
  const it = await db.get('SELECT * FROM ws_items WHERE id=?', int(req.params.id)); if (!it) throw notFound();
  if (!canEditWs(req.user, it.dept)) throw forbid('Only members of this department can change this item. You can comment on it.');
  const board = wsBoard(it.dept, it.kind), b = req.body;
  const c = wsClean({ title: b.title ?? it.title, body: b.body ?? it.body, link: b.link ?? it.link, status: b.status ?? it.status, due_date: b.due_date ?? it.due_date, meta: b.meta ?? safeJson(it.meta) }, board);
  const owner = b.owner_id === undefined ? it.owner_id : await wsOwner(b.owner_id);
  await db.run("UPDATE ws_items SET title=?, body=?, link=?, status=?, owner_id=?, due_date=?, meta=?, pinned=?, updated_at=datetime('now') WHERE id=?", c.title, c.body, c.link, c.status, owner, c.due, c.meta, b.pinned === undefined ? it.pinned : b.pinned ? 1 : 0, it.id);
  if (owner && owner !== it.owner_id && owner !== req.user.id) await notify([owner], `${req.user.name} gave you an item: ${c.title}`, board.label, `/s/workspace/item/${it.id}`);
  if (isPublicStatus(board, c.status) && !isPublicStatus(board, it.status)) await notify(await learnerIds(), `${it.kind === 'program' ? 'New opportunity' : 'New announcement'}: ${c.title}`, c.body.slice(0, 140), '/updates');
  return { ok: true };
}));
staff.delete('/ws/items/:id', wrap(async (req) => {
  const it = await db.get('SELECT * FROM ws_items WHERE id=?', int(req.params.id)); if (!it) throw notFound();
  if (!canEditWs(req.user, it.dept) || !(it.created_by === req.user.id || req.user.role === 'admin' || req.user.can_forward)) throw forbid('Only the person who added it, the President/VP or the Super Admin can delete this');
  await db.run('DELETE FROM ws_items WHERE id=?', it.id);
  return { ok: true };
}));
staff.post('/ws/items/:id/comments', wrap(async (req) => {
  const it = await db.get('SELECT * FROM ws_items WHERE id=?', int(req.params.id)); if (!it) throw notFound();
  const body = str(req.body.body, 2000); if (!body) throw bad('Write a comment first');
  await db.run('INSERT INTO ws_comments(item_id,user_id,body) VALUES(?,?,?)', it.id, req.user.id, body);
  await db.run("UPDATE ws_items SET updated_at=datetime('now') WHERE id=?", it.id);
  const talked = (await db.all('SELECT DISTINCT user_id FROM ws_comments WHERE item_id=? AND user_id IS NOT NULL', it.id)).map((r) => r.user_id);
  await notify([it.owner_id, it.created_by, ...talked].filter((id) => id && id !== req.user.id), `${req.user.name} commented on: ${it.title}`, body.slice(0, 140), `/s/workspace/item/${it.id}`);
  return { ok: true };
}));
// an idea worth pursuing becomes a draft proposal that follows the normal approval chain
staff.post('/ws/items/:id/proposal', needRole('council'), wrap(async (req) => {
  const it = await db.get('SELECT * FROM ws_items WHERE id=?', int(req.params.id)); if (!it) throw notFound();
  const meta = safeJson(it.meta);
  const r = await db.run('INSERT INTO reports(author_id,kind,title,theme,problem,proposed_title,resources) VALUES(?,?,?,?,?,?,?)', req.user.id, 'research', it.title.slice(0, 160), meta.category || it.dept, it.body || '', it.title.slice(0, 160), it.link || '');
  await db.run('INSERT INTO ws_comments(item_id,user_id,body) VALUES(?,?,?)', it.id, req.user.id, `Turned into a draft proposal (#${r.lastInsertRowid}).`);
  return { id: r.lastInsertRowid };
}));

// ---------- direct task proposals between council departments ----------
const DEPT_TASK_STATUSES = ['proposed', 'accepted', 'doing', 'done', 'declined'];
const DEPT_TASK_PRIOS = ['low', 'medium', 'high', 'critical'];
const DEPT_TASK_LABELS = { proposed: 'proposed', accepted: 'accepted', doing: 'started', done: 'completed', declined: 'declined' };
const DEPT_TASK_SELECT = `SELECT t.*, o.name owner_name, c.name creator_name, c.council_title creator_title, d.name decider_name,
  (SELECT COUNT(*) FROM dept_task_comments WHERE task_id=t.id) comments
  FROM dept_tasks t LEFT JOIN users o ON o.id=t.owner_id LEFT JOIN users c ON c.id=t.created_by LEFT JOIN users d ON d.id=t.decided_by`;
const deptMemberIds = async (dept, ...exclude) => (await idsWhere("SELECT id FROM users WHERE role='council' AND council_dept=? AND active=1", dept)).filter((id) => !exclude.includes(id));

function cleanDeptTask(b, cur = {}) {
  const title = str(b.title ?? cur.title, 160); if (!title) throw bad('Give the task a title');
  const priority = str(b.priority ?? cur.priority ?? 'medium', 20).toLowerCase();
  if (!DEPT_TASK_PRIOS.includes(priority)) throw bad('Pick a valid priority');
  const due = str(b.due_date ?? cur.due_date, 10); if (due && !isDate(due)) throw bad('Bad date');
  const link = str(b.link ?? cur.link, 500); if (link && !isUrl(link)) throw bad('The link must start with https://');
  return { title, description: str(b.description ?? cur.description, 4000) || null, priority, due: due || null, link: link || null };
}

staff.get('/dept-tasks', wrap(async (req) => {
  const dept = str(req.query.dept, 100);
  if (dept && !WORKSPACES[dept]) throw bad('Unknown department');
  return dept
    ? db.all(`${DEPT_TASK_SELECT} WHERE t.from_dept=? OR t.to_dept=? ORDER BY (t.status='proposed') DESC, t.updated_at DESC, t.id DESC LIMIT 300`, dept, dept)
    : db.all(`${DEPT_TASK_SELECT} ORDER BY (t.status='proposed') DESC, t.updated_at DESC, t.id DESC LIMIT 300`);
}));

staff.get('/dept-tasks/:id', wrap(async (req) => {
  const t = await db.get(`${DEPT_TASK_SELECT} WHERE t.id=?`, int(req.params.id));
  if (!t) throw notFound();
  const comments = await db.all('SELECT m.id,m.body,m.created_at,m.user_id,u.name user_name,u.council_title user_title,u.council_dept user_dept FROM dept_task_comments m LEFT JOIN users u ON u.id=m.user_id WHERE m.task_id=? ORDER BY m.id', t.id);
  return { ...t, comments };
}));

staff.post('/dept-tasks', wrap(async (req) => {
  const b = req.body, toDept = str(b.to_dept, 100);
  if (!WORKSPACES[toDept]) throw bad('Pick a target department');
  const fromDept = req.user.role === 'admin'
    ? (WORKSPACES[str(b.from_dept, 100)] ? str(b.from_dept, 100) : 'Super Admin')
    : req.user.council_dept;
  if (!fromDept) throw bad('Your account has no department assigned');
  if (toDept === fromDept) throw bad('Pick another department to propose this task to');
  const c = cleanDeptTask(b), owner = await wsOwner(b.owner_id);
  const r = await db.run('INSERT INTO dept_tasks(from_dept,to_dept,title,description,priority,due_date,link,owner_id,created_by) VALUES(?,?,?,?,?,?,?,?,?)',
    fromDept, toDept, c.title, c.description, c.priority, c.due, c.link, owner, req.user.id);
  const id = Number(r.lastInsertRowid);
  const targets = await deptMemberIds(toDept, req.user.id);
  if (owner && owner !== req.user.id) targets.push(owner);
  await notify(targets, `Task proposal from ${fromDept}: ${c.title}`, `For ${toDept} · ${c.priority} priority`, `/s/dept-tasks/${id}`);
  await audit(req.user.id, 'dept_task.create', `${fromDept} -> ${toDept}: ${c.title}`);
  return { id };
}));

staff.patch('/dept-tasks/:id', wrap(async (req) => {
  const t = await db.get('SELECT * FROM dept_tasks WHERE id=?', int(req.params.id));
  if (!t) throw notFound();
  const b = req.body;
  const isTarget = req.user.role === 'admin' || req.user.council_dept === t.to_dept || !!req.user.can_forward;
  const isSender = req.user.id === t.created_by || (!!req.user.council_dept && req.user.council_dept === t.from_dept);
  if (!isTarget && !isSender) throw forbid('Only the proposing or receiving department can update this task');

  const nextStatus = b.status === undefined ? t.status : str(b.status, 20);
  if (!DEPT_TASK_STATUSES.includes(nextStatus)) throw bad('Unknown status');
  const reproposing = !isTarget && t.status === 'declined' && nextStatus === 'proposed';
  if (nextStatus !== t.status && !isTarget && !reproposing) throw forbid('Only the receiving department can change this status');

  const touchesBody = ['title', 'description', 'priority', 'due_date', 'link', 'to_dept', 'owner_id'].some((k) => b[k] !== undefined);
  if (touchesBody && !isTarget && !['proposed', 'declined'].includes(t.status)) throw forbid('This task has already been accepted; discuss changes in comments');

  const toDept = b.to_dept === undefined ? t.to_dept : str(b.to_dept, 100);
  if (!WORKSPACES[toDept] || toDept === t.from_dept) throw bad('Pick another target department');
  const note = b.decision_note === undefined ? t.decision_note : str(b.decision_note, 1000) || null;
  if (nextStatus === 'declined' && !note) throw bad('Add a short note explaining why this was declined');

  const c = cleanDeptTask(b, t);
  const owner = b.owner_id === undefined ? t.owner_id : await wsOwner(b.owner_id);
  const decider = nextStatus !== t.status ? (isTarget ? req.user.id : null) : t.decided_by;

  await db.run("UPDATE dept_tasks SET to_dept=?, title=?, description=?, priority=?, due_date=?, link=?, status=?, owner_id=?, decision_note=?, decided_by=?, updated_at=datetime('now') WHERE id=?",
    toDept, c.title, c.description, c.priority, c.due, c.link, nextStatus, owner, reproposing ? null : note, decider, t.id);

  if (nextStatus !== t.status) {
    if (nextStatus === 'proposed') {
      await notify(await deptMemberIds(toDept, req.user.id), `Task proposal updated from ${t.from_dept}: ${c.title}`, `For ${toDept}`, `/s/dept-tasks/${t.id}`);
    } else if (t.created_by !== req.user.id) {
      await notify([t.created_by], `${toDept} ${DEPT_TASK_LABELS[nextStatus]} your task: ${c.title}`, note || '', `/s/dept-tasks/${t.id}`);
    }
  }
  if (owner && owner !== t.owner_id && owner !== req.user.id) {
    await notify([owner], `${req.user.name} assigned you a dept task: ${c.title}`, `${t.from_dept} → ${toDept}`, `/s/dept-tasks/${t.id}`);
  }
  return { ok: true };
}));

staff.delete('/dept-tasks/:id', wrap(async (req) => {
  const t = await db.get('SELECT * FROM dept_tasks WHERE id=?', int(req.params.id));
  if (!t) throw notFound();
  if (!(t.created_by === req.user.id || req.user.role === 'admin' || req.user.can_forward)) throw forbid('Only the creator, President/VP or Super Admin can delete this');
  await db.run('DELETE FROM dept_tasks WHERE id=?', t.id);
  return { ok: true };
}));

staff.post('/dept-tasks/:id/comments', wrap(async (req) => {
  const t = await db.get('SELECT * FROM dept_tasks WHERE id=?', int(req.params.id));
  if (!t) throw notFound();
  const body = str(req.body.body, 2000); if (!body) throw bad('Write a comment first');
  await db.run('INSERT INTO dept_task_comments(task_id,user_id,body) VALUES(?,?,?)', t.id, req.user.id, body);
  await db.run("UPDATE dept_tasks SET updated_at=datetime('now') WHERE id=?", t.id);
  const talked = (await db.all('SELECT DISTINCT user_id FROM dept_task_comments WHERE task_id=? AND user_id IS NOT NULL', t.id)).map((r) => r.user_id);
  const targets = [t.created_by, t.owner_id, ...talked, ...(t.status === 'proposed' ? await deptMemberIds(t.to_dept) : [])].filter((id) => id && id !== req.user.id);
  await notify(targets, `${req.user.name} commented on dept task: ${t.title}`, body.slice(0, 140), `/s/dept-tasks/${t.id}`);
  return { ok: true };
}));

const WT_AUTHOR_DEPTS = ['Research & Innovation', 'AI Technical & Engineering'];
const isWtAuthor = (u) => u.role === 'admin' || (u.role === 'council' && WT_AUTHOR_DEPTS.includes(u.council_dept));
const isWtAdmin = (u) => u.role === 'admin' || (u.role === 'council' && (!!u.can_forward || u.council_dept === 'Leadership & Administration'));
const canSeeWt = (u) => isWtAuthor(u) || isWtAdmin(u);
const wtAdminIds = async () => [...new Set([...(await adminIds()), ...(await deptMemberIds('Leadership & Administration'))])];
const wtAuthorIds = async (...exclude) => [...(await deptMemberIds('Research & Innovation', ...exclude)), ...(await deptMemberIds('AI Technical & Engineering', ...exclude))];

const WT_SELECT = `SELECT w.*, r.name research_ok_name, a.name ai_ok_name, s.name submitted_by_name, rv.name reviewed_by_name,
  (SELECT COUNT(*) FROM weekly_questions WHERE week=w.week) q_count,
  (SELECT COUNT(*) FROM weekly_attempts WHERE week=w.week AND submitted_at IS NOT NULL) attempt_count
  FROM weekly_tests w
  LEFT JOIN users r ON r.id=w.research_ok_by LEFT JOIN users a ON a.id=w.ai_ok_by
  LEFT JOIN users s ON s.id=w.submitted_by LEFT JOIN users rv ON rv.id=w.reviewed_by`;

function parseBulkMcq(raw) {
  const text = String(raw || '').trim();
  if (!text) return [];
  if (text.startsWith('[')) {
    const arr = JSON.parse(text);
    if (!Array.isArray(arr)) throw bad('JSON must be an array');
    return arr;
  }
  const out = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const parts = line.split('|').map((p) => p.trim());
    if (parts.length < 6) { out.push({ _err: 'Need at least 6 pipe-separated fields: Question | Opt A | Opt B | Opt C | Opt D | Answer | Topic(optional)', raw: line }); continue; }
    const [q, o1, o2, o3, o4, ansRaw, topic = ''] = parts;
    const opts = [o1, o2, o3, o4];
    const letter = { A: o1, B: o2, C: o3, D: o4 }[ansRaw.toUpperCase()];
    out.push({ q, options: opts, answer: letter || ansRaw, topic });
  }
  return out;
}

staff.get('/weekly-tests', wrap(async (req) => {
  if (!canSeeWt(req.user)) throw forbid('Weekly tests are restricted to Research & Innovation, AI Technical & Engineering, and Administration');
  return (await db.all(`${WT_SELECT} ORDER BY w.week`)).map((w) => ({ ...w, topics: safeJsonArray(w.topics) }));
}));

staff.get('/weekly-tests/:week', wrap(async (req) => {
  if (!canSeeWt(req.user)) throw forbid('Weekly tests are restricted to Research & Innovation, AI Technical & Engineering, and Administration');
  const w = await db.get(`${WT_SELECT} WHERE w.week=?`, int(req.params.week));
  if (!w) throw notFound();
  const [questions, attempts] = await Promise.all([
    db.all('SELECT q.*, u.name creator_name FROM weekly_questions q LEFT JOIN users u ON u.id=q.created_by WHERE q.week=? ORDER BY q.id', w.week),
    db.all('SELECT a.user_id,u.name,u.usn,a.score,a.total,a.xp_awarded,a.warnings,a.terminated_reason,a.submitted_at FROM weekly_attempts a JOIN users u ON u.id=a.user_id WHERE a.week=? AND a.submitted_at IS NOT NULL ORDER BY a.submitted_at DESC LIMIT 100', w.week)
  ]);
  return { ...w, topics: safeJsonArray(w.topics), questions: questions.map((q) => ({ ...q, options: JSON.parse(q.options) })), attempts };
}));

staff.patch('/weekly-tests/:week', wrap(async (req) => {
  if (!isWtAuthor(req.user)) throw forbid('Only Research & Innovation, AI Technical & Engineering, or Admin can edit weekly tests');
  const w = await db.get('SELECT * FROM weekly_tests WHERE week=?', int(req.params.week));
  if (!w) throw notFound();
  if (w.status === 'approved' && req.user.role !== 'admin') throw bad('Already approved by Administration; ask Administration to request changes first');
  const b = req.body;
  const title = str(b.title ?? w.title, 160); if (!title) throw bad('Give the test a title');
  const project = str(b.project ?? w.project, 600); if (!project) throw bad('Describe the weekly project');
  const topics = Array.isArray(b.topics) ? b.topics.map((x) => str(x, 120)).filter(Boolean)
    : typeof b.topics === 'string' ? b.topics.split(/\r?\n|,/).map((x) => str(x, 120)).filter(Boolean)
    : safeJsonArray(w.topics);
  if (!topics.length) throw bad('Add at least one weekly topic');
  const dur = Math.min(180, Math.max(5, int(b.duration_min ?? w.duration_min, 60)));
  const tgt = Math.min(60, Math.max(1, int(b.target_questions ?? w.target_questions, 45)));
  const xp = Math.min(100, Math.max(1, int(b.xp_per_q ?? w.xp_per_q, 10)));
  await db.run("UPDATE weekly_tests SET title=?, project=?, topics=?, duration_min=?, target_questions=?, xp_per_q=?, status=CASE WHEN status='approved' THEN status ELSE 'draft' END, research_ok_by=NULL, ai_ok_by=NULL, updated_at=datetime('now') WHERE week=?",
    title, project, JSON.stringify(topics), dur, tgt, xp, w.week);
  return { ok: true };
}));

staff.post('/weekly-tests/:week/questions', wrap(async (req) => {
  if (!isWtAuthor(req.user)) throw forbid('Only Research & Innovation, AI Technical & Engineering, or Admin can add questions');
  const w = await db.get('SELECT * FROM weekly_tests WHERE week=?', int(req.params.week));
  if (!w) throw notFound();
  if (w.status === 'approved' && req.user.role !== 'admin') throw bad('Already approved by Administration');
  const cnt = (await db.get('SELECT COUNT(*) c FROM weekly_questions WHERE week=?', w.week)).c;
  if (cnt >= Math.max(w.target_questions, 60)) throw bad('Question limit reached');
  const { q, options, answer } = questionOk(req.body);
  const r = await db.run('INSERT INTO weekly_questions(week,topic,q,options,answer,created_by) VALUES(?,?,?,?,?,?)',
    w.week, str(req.body.topic, 120), q, JSON.stringify(options), answer, req.user.id);
  await db.run("UPDATE weekly_tests SET status=CASE WHEN status='approved' THEN status ELSE 'draft' END, research_ok_by=NULL, ai_ok_by=NULL, updated_at=datetime('now') WHERE week=?", w.week);
  return { id: Number(r.lastInsertRowid) };
}));

staff.patch('/weekly-tests/:week/questions/:id', wrap(async (req) => {
  if (!isWtAuthor(req.user)) throw forbid('Only Research & Innovation, AI Technical & Engineering, or Admin can edit questions');
  const w = await db.get('SELECT * FROM weekly_tests WHERE week=?', int(req.params.week));
  if (!w) throw notFound();
  if (w.status === 'approved' && req.user.role !== 'admin') throw bad('Already approved by Administration');
  const existing = await db.get('SELECT * FROM weekly_questions WHERE id=? AND week=?', int(req.params.id), w.week);
  if (!existing) throw notFound();
  const { q, options, answer } = questionOk({ q: req.body.q ?? existing.q, options: req.body.options ?? JSON.parse(existing.options), answer: req.body.answer ?? existing.answer });
  await db.run('UPDATE weekly_questions SET topic=?, q=?, options=?, answer=? WHERE id=?',
    str(req.body.topic ?? existing.topic, 120), q, JSON.stringify(options), answer, existing.id);
  await db.run("UPDATE weekly_tests SET status=CASE WHEN status='approved' THEN status ELSE 'draft' END, research_ok_by=NULL, ai_ok_by=NULL, updated_at=datetime('now') WHERE week=?", w.week);
  return { ok: true };
}));

staff.delete('/weekly-tests/:week/questions/:id', wrap(async (req) => {
  if (!isWtAuthor(req.user)) throw forbid('Only Research & Innovation, AI Technical & Engineering, or Admin can delete questions');
  const w = await db.get('SELECT * FROM weekly_tests WHERE week=?', int(req.params.week));
  if (!w) throw notFound();
  if (w.status === 'approved' && req.user.role !== 'admin') throw bad('Already approved by Administration');
  await db.run('DELETE FROM weekly_questions WHERE id=? AND week=?', int(req.params.id), w.week);
  await db.run("UPDATE weekly_tests SET status=CASE WHEN status='approved' THEN status ELSE 'draft' END, research_ok_by=NULL, ai_ok_by=NULL, updated_at=datetime('now') WHERE week=?", w.week);
  return { ok: true };
}));

staff.post('/weekly-tests/:week/questions/import', wrap(async (req) => {
  if (!isWtAuthor(req.user)) throw forbid('Only Research & Innovation, AI Technical & Engineering, or Admin can import questions');
  const w = await db.get('SELECT * FROM weekly_tests WHERE week=?', int(req.params.week));
  if (!w) throw notFound();
  if (w.status === 'approved' && req.user.role !== 'admin') throw bad('Already approved by Administration');
  const items = parseBulkMcq(req.body.text);
  if (!items.length) throw bad('Paste questions first');
  let added = 0; const errors = [];
  let cnt = (await db.get('SELECT COUNT(*) c FROM weekly_questions WHERE week=?', w.week)).c;
  const maxAllowed = Math.max(w.target_questions, 60);
  for (const [i, item] of items.entries()) {
    if (cnt >= maxAllowed) { errors.push({ row: i + 1, error: 'Reached max question limit' }); break; }
    if (item._err) { errors.push({ row: i + 1, error: item._err }); continue; }
    try {
      const { q, options, answer } = questionOk(item);
      await db.run('INSERT INTO weekly_questions(week,topic,q,options,answer,created_by) VALUES(?,?,?,?,?,?)',
        w.week, str(item.topic, 120), q, JSON.stringify(options), answer, req.user.id);
      added++; cnt++;
    } catch (e) { errors.push({ row: i + 1, error: e.message }); }
  }
  if (added) await db.run("UPDATE weekly_tests SET status=CASE WHEN status='approved' THEN status ELSE 'draft' END, research_ok_by=NULL, ai_ok_by=NULL, updated_at=datetime('now') WHERE week=?", w.week);
  return { added, errors };
}));

staff.post('/weekly-tests/:week/confirm', wrap(async (req) => {
  if (!isWtAuthor(req.user)) throw forbid('Only Research & Innovation, AI Technical & Engineering, or Admin can confirm weekly tests');
  const w = await db.get('SELECT * FROM weekly_tests WHERE week=?', int(req.params.week));
  if (!w) throw notFound();
  if (w.status === 'approved') throw bad('Already approved');
  const qCount = (await db.get('SELECT COUNT(*) c FROM weekly_questions WHERE week=?', w.week)).c;
  if (!qCount) throw bad('Add at least one MCQ before confirming');
  const action = str(req.body.action || 'submit', 20);
  const resOk = req.user.council_dept === 'Research & Innovation' ? req.user.id : w.research_ok_by;
  const aiOk = req.user.council_dept === 'AI Technical & Engineering' ? req.user.id : w.ai_ok_by;
  const submit = action === 'submit';
  if (submit) {
    await db.run("UPDATE weekly_tests SET research_ok_by=?, ai_ok_by=?, status='submitted', submitted_by=?, submitted_at=datetime('now'), updated_at=datetime('now') WHERE week=?",
      resOk, aiOk, req.user.id, w.week);
    const by = req.user.council_dept || req.user.name;
    await notify(await wtAdminIds(), `Weekly test proposal: Week ${w.week} (${w.title})`,
      `Confirmed by ${by} · ${qCount}/${w.target_questions} MCQs · ${w.duration_min} min · +${w.xp_per_q} XP/q`, `/s/weekly-tests/${w.week}`);
    await audit(req.user.id, 'weekly_test.submit', `week ${w.week} (${qCount} Qs)`);
  } else {
    await db.run("UPDATE weekly_tests SET research_ok_by=?, ai_ok_by=?, updated_at=datetime('now') WHERE week=?", resOk, aiOk, w.week);
  }
  return { ok: true, status: submit ? 'submitted' : w.status };
}));

staff.post('/weekly-tests/:week/review', wrap(async (req) => {
  if (!isWtAdmin(req.user)) throw forbid('Only Leadership & Administration or Super Admin can approve weekly tests');
  const w = await db.get('SELECT * FROM weekly_tests WHERE week=?', int(req.params.week));
  if (!w) throw notFound();
  const decision = str(req.body.decision, 20), note = str(req.body.note, 1000);
  if (!['approved', 'changes'].includes(decision)) throw bad('Decision must be approved or changes');
  if (decision === 'changes' && !note) throw bad('Add feedback explaining what needs to change');
  await db.run("UPDATE weekly_tests SET status=?, review_note=?, reviewed_by=?, reviewed_at=datetime('now'), updated_at=datetime('now') WHERE week=?",
    decision, note || null, req.user.id, w.week);
  const qCount = (await db.get('SELECT COUNT(*) c FROM weekly_questions WHERE week=?', w.week)).c;
  if (decision === 'approved') {
    await notify(await wtAuthorIds(), `Week ${w.week} MCQ Test approved & live`, note || `${qCount} MCQs published for Day ${w.day}`, `/s/weekly-tests/${w.week}`);
    await notify(await learnerIds(), `Week ${w.week} MCQ Test ready (Day ${w.day})`, `${qCount} MCQs · ${w.duration_min} min · +${w.xp_per_q} XP per correct answer`, `/day/${w.day}`);
  } else {
    await notify(await wtAuthorIds(), `Week ${w.week} MCQ Test needs changes`, note, `/s/weekly-tests/${w.week}`);
  }
  await audit(req.user.id, 'weekly_test.review', `week ${w.week} ${decision}`);
  return { ok: true };
}));

// ---------- teams & assigned weekly projects (staff / council management) ----------
async function saveTeamRoster(tid, leaderRaw, memberRaw) {
  const valid = new Set((await learners()).map((u) => u.id));
  const leaderId = leaderRaw ? int(leaderRaw) : null;
  if (leaderId && !valid.has(leaderId)) throw bad('Team Leader must be an active learner');
  const members = [...new Set([...(Array.isArray(memberRaw) ? memberRaw.map(int) : []), ...(leaderId ? [leaderId] : [])].filter((id) => valid.has(id)))];
  await db.run('UPDATE users SET team_id=NULL WHERE team_id=?', tid);
  if (members.length) {
    await db.run('UPDATE teams SET leader_id=NULL WHERE id<>? AND leader_id = ANY(?::int[])', tid, members);
    await db.run('UPDATE users SET team_id=? WHERE id = ANY(?::int[])', tid, members);
  }
  await db.run('UPDATE teams SET leader_id=? WHERE id=?', leaderId, tid);
}

staff.get('/teams', wrap(async () => {
  const [teams, people, projects, taskCounts] = await Promise.all([
    db.all('SELECT t.*, l.name leader_name FROM teams t LEFT JOIN users l ON l.id=t.leader_id ORDER BY t.name'),
    learners(),
    db.all('SELECT tp.*, sub.name submitted_by_name, rev.name reviewed_by_name FROM team_projects tp LEFT JOIN users sub ON sub.id=tp.submitted_by LEFT JOIN users rev ON rev.id=tp.reviewed_by ORDER BY tp.week, tp.id DESC'),
    db.all("SELECT team_id, COUNT(*) total, SUM(CASE WHEN status='proposed' THEN 1 ELSE 0 END) proposed FROM team_tasks GROUP BY team_id")
  ]);
  const cntBy = new Map(taskCounts.map((r) => [r.team_id, { total: Number(r.total), proposed: Number(r.proposed) }]));
  return {
    teams: teams.map((t) => ({
      ...t,
      members: people.filter((p) => p.team_id === t.id),
      projects: projects.filter((p) => p.team_id === t.id),
      tasks: cntBy.get(t.id) || { total: 0, proposed: 0 }
    })),
    unassigned: people.filter((p) => !p.team_id),
    learners: people,
    weekPresets: meta.weeks || []
  };
}));

staff.post('/teams', wrap(async (req) => {
  const name = str(req.body.name, 80);
  if (!name) throw bad('Give the team a name');
  if (await db.get('SELECT 1 FROM teams WHERE LOWER(name)=LOWER(?)', name)) throw new HttpError(409, 'A team with that name already exists');
  const id = await tx(async () => {
    const r = await db.run('INSERT INTO teams(name) VALUES(?)', name);
    const tid = Number(r.lastInsertRowid);
    await saveTeamRoster(tid, req.body.leaderId, req.body.memberIds);
    return tid;
  });
  await audit(req.user.id, 'team.create', name);
  return { id };
}));

staff.patch('/teams/:id', wrap(async (req) => {
  const tid = int(req.params.id);
  const t = await db.get('SELECT * FROM teams WHERE id=?', tid);
  if (!t) throw notFound();
  const name = req.body.name != null ? str(req.body.name, 80) : t.name;
  if (!name) throw bad('Give the team a name');
  if (await db.get('SELECT 1 FROM teams WHERE LOWER(name)=LOWER(?) AND id<>?', name, tid)) throw new HttpError(409, 'A team with that name already exists');
  await tx(async () => {
    await db.run('UPDATE teams SET name=? WHERE id=?', name, tid);
    const curMembers = req.body.memberIds !== undefined ? req.body.memberIds : (await teamMembers(tid)).map((m) => m.id);
    const leaderId = req.body.leaderId !== undefined ? req.body.leaderId : t.leader_id;
    await saveTeamRoster(tid, leaderId, curMembers);
  });
  await audit(req.user.id, 'team.update', name);
  return { ok: true };
}));

staff.delete('/teams/:id', wrap(async (req) => {
  const t = await db.get('SELECT * FROM teams WHERE id=?', int(req.params.id));
  if (!t) throw notFound();
  await db.run('DELETE FROM teams WHERE id=?', t.id);
  await audit(req.user.id, 'team.delete', t.name);
  return { ok: true };
}));

staff.post('/teams/projects', wrap(async (req) => {
  const b = req.body, week = Math.min(7, Math.max(1, int(b.week, 1))), title = str(b.title, 180), desc = str(b.description, 2000), due = str(b.due_date, 10) || null;
  if (!title) throw bad('Give the weekly project a title');
  if (due && !isDate(due)) throw bad('Pick a valid due date');
  const allTargets = b.teamId === 'all' ? await db.all('SELECT id,name FROM teams ORDER BY name') : await db.all('SELECT id,name FROM teams WHERE id=?', int(b.teamId));
  if (!allTargets.length) throw bad('Pick at least one team');
  for (const tm of allTargets) {
    await db.run('INSERT INTO team_projects(team_id,week,title,description,due_date,created_by) VALUES(?,?,?,?,?,?)',
      tm.id, week, title, desc, due, req.user.id);
    const mids = (await teamMembers(tm.id)).map((m) => m.id);
    await notify(mids, `New team project assigned (Week ${week}): ${title}`, 'Only your Team Leader can submit the GitHub repo', '/team');
  }
  await audit(req.user.id, 'team.project.assign', `week ${week} -> ${allTargets.length} team(s)`);
  return { count: allTargets.length };
}));

staff.get('/team-projects', wrap(async (req) => {
  const st = str(req.query.status, 15);
  return db.all(`SELECT tp.*, t.name team_name, l.name leader_name, sub.name submitted_by_name, rev.name reviewed_by_name
    FROM team_projects tp JOIN teams t ON t.id=tp.team_id LEFT JOIN users l ON l.id=t.leader_id
    LEFT JOIN users sub ON sub.id=tp.submitted_by LEFT JOIN users rev ON rev.id=tp.reviewed_by
    WHERE (? = '' OR tp.status=?) ORDER BY tp.submitted_at DESC NULLS LAST, tp.id DESC LIMIT 200`, st, st);
}));

staff.post('/team-projects/:id/review', wrap(async (req) => {
  const p = await db.get('SELECT * FROM team_projects WHERE id=?', int(req.params.id));
  if (!p) throw notFound();
  const status = str(req.body.status, 10), feedback = str(req.body.feedback, 1000);
  if (!['approved', 'rework'].includes(status)) throw bad('Decision must be approved or rework');
  if (status === 'rework' && !feedback) throw bad('Tell the team what to fix');
  await db.run("UPDATE team_projects SET status=?, feedback=?, reviewed_by=?, reviewed_at=datetime('now') WHERE id=?",
    status, feedback || null, req.user.id, p.id);
  const mids = (await teamMembers(p.team_id)).map((m) => m.id);
  await notify(mids, status === 'approved' ? `Week ${p.week} team project approved` : `Week ${p.week} team project needs rework`, feedback, '/team');
  await audit(req.user.id, 'team.project.review', `${p.id} ${status}`);
  return { ok: true };
}));

staff.delete('/team-projects/:id', wrap(async (req) => {
  const p = await db.get('SELECT * FROM team_projects WHERE id=?', int(req.params.id));
  if (!p) throw notFound();
  await db.run('DELETE FROM team_projects WHERE id=?', p.id);
  return { ok: true };
}));

staff.get('/export.csv', ah(async (req, res) => {
  const esc = (v) => { v = String(v ?? ''); return /^[=+\-@]/.test(v) ? "'" + v : v; };
  const q = (v) => '"' + esc(v).replace(/"/g, '""') + '"';
  const head = ['Name', 'Email', 'Shift', 'XP', 'Level', 'Streak', 'Days completed', 'Current day', 'Lab days', 'Remote days', 'Last active'];
  const lines = [head.join(',')];
  const people = await learners(), snaps = await snapshots(people.map((u) => u.id));
  for (const u of people) { const s = snaps.get(u.id); lines.push([u.name, u.email, u.shift, s.xp, s.level, s.streak, s.completed.length, s.currentDay, s.labDays, s.remoteDays, s.lastActive].map(q).join(',')); }
  res.setHeader('Content-Type', 'text/csv'); res.setHeader('Content-Disposition', 'attachment; filename="cohort-progress.csv"');
  res.send(lines.join('\n'));
}));
app.get('/api/council', wrap(async () => (await db.all("SELECT id,name,council_title title,council_dept dept,avatar FROM users WHERE role='council' AND active=1 ORDER BY id"))));
app.use('/api/staff', staff);

// ---------- admin ----------
const admin = express.Router();
admin.use(needRole('admin'));
admin.get('/users', wrap(async () => (await db.all('SELECT u.id,u.name,u.usn,u.email,u.department,u.role,u.council_title,u.council_dept,u.can_forward,u.is_learner,u.shift,u.avatar,u.team_id,t.name team_name,(t.leader_id=u.id) is_team_lead,u.active,u.must_change_pw,u.created_at FROM users u LEFT JOIN teams t ON t.id=u.team_id ORDER BY u.role, u.name'))));
async function resolveTeamId(teamName, explicitId) {
  if (explicitId != null && explicitId !== '') return int(explicitId) || null;
  const name = str(teamName, 80);
  if (!name) return null;
  const existing = await db.get('SELECT id FROM teams WHERE LOWER(name)=LOWER(?)', name);
  if (existing) return existing.id;
  const r = await db.run('INSERT INTO teams(name) VALUES(?)', name);
  return Number(r.lastInsertRowid);
}
async function setUserTeam(uid, tid, makeLead) {
  if (tid && !(await db.get('SELECT 1 FROM teams WHERE id=?', tid))) throw bad('Unknown team');
  const prev = await db.get('SELECT team_id FROM users WHERE id=?', uid);
  if (prev?.team_id && (prev.team_id !== tid || !tid)) await db.run('UPDATE teams SET leader_id=NULL WHERE id=? AND leader_id=?', prev.team_id, uid);
  await db.run('UPDATE users SET team_id=? WHERE id=?', tid || null, uid);
  if (tid) {
    if (makeLead === true) await db.run('UPDATE teams SET leader_id=? WHERE id=?', uid, tid);
    else if (makeLead === false) await db.run('UPDATE teams SET leader_id=NULL WHERE id=? AND leader_id=?', tid, uid);
  }
}
async function backfillAssignments(uid) {
  for (const t of (await db.all("SELECT id FROM tasks WHERE audience='all'"))) (await db.run('INSERT OR IGNORE INTO assignments(task_id,user_id) VALUES(?,?)', t.id, uid));
}
const USN_RE = /^[A-Z0-9]{6,16}$/;
function cleanIds(b) {
  const usn = str(b.usn, 30).replace(/\s+/g, '').toUpperCase() || null, email = str(b.email, 200).toLowerCase() || null;
  if (usn && !USN_RE.test(usn)) throw bad('That USN looks wrong (letters and digits only)');
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw bad('That email looks wrong');
  return { usn, email };
}
async function idTaken(usn, email, exceptId = 0) {
  if (usn && (await db.get('SELECT 1 FROM users WHERE usn=? AND id<>?', usn, exceptId))) return 'That USN is already registered';
  if (email && (await db.get('SELECT 1 FROM users WHERE email=? AND id<>?', email, exceptId))) return 'That email is already registered';
  return null;
}
admin.post('/users', wrap(async (req) => {
  const b = req.body, name = str(b.name, 100), role = str(b.role, 10), { usn, email } = cleanIds(b);
  if (!name || (!usn && !email)) throw bad('A name and a USN (or email) are required');
  if (!['student', 'council', 'admin'].includes(role)) throw bad('Bad role');
  const clash = await idTaken(usn, email); if (clash) throw new HttpError(409, clash);
  const pw = str(b.password, 100) || (SEED_DEMO ? DEFAULT_PASSWORDS[role] : randomPassword());
  if (pw.length < 8) throw bad('Password must be at least 8 characters');
  const tid = await resolveTeamId(b.team, b.team_id);
  const r = await db.run('INSERT INTO users(name,usn,email,department,password_hash,role,council_title,council_dept,can_forward,is_learner,shift,must_change_pw) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    name, usn, email, str(b.department, 60) || null, hashPassword(pw), role, str(b.council_title, 100) || null, str(b.council_dept, 100) || null, role === 'council' && b.can_forward ? 1 : 0, role === 'student' || b.is_learner ? 1 : 0, str(b.shift, 1) || null, REQUIRE_PW_CHANGE ? 1 : 0);
  if (tid) await setUserTeam(r.lastInsertRowid, tid, !!b.team_lead);
  if (role === 'student' || b.is_learner) await backfillAssignments(r.lastInsertRowid);
  await audit(req.user.id, 'user.create', `${usn || email} ${role}`);
  return { id: r.lastInsertRowid, password: pw };
}));
admin.patch('/users/:id', wrap(async (req) => {
  const u = await db.get('SELECT * FROM users WHERE id=?', int(req.params.id));
  if (!u) throw notFound();
  const b = req.body, role = b.role ?? u.role;
  if (!['student', 'council', 'admin'].includes(role)) throw bad('Bad role');
  const active = b.active == null ? u.active : b.active ? 1 : 0;
  if (u.id === req.user.id && (role !== 'admin' || !active)) throw bad('You cannot demote or deactivate yourself');
  const learner = role === 'student' ? 1 : b.is_learner == null ? u.is_learner : b.is_learner ? 1 : 0;
  const fwd = role === 'council' ? (b.can_forward == null ? u.can_forward : b.can_forward ? 1 : 0) : 0;
  const { usn, email } = cleanIds({ usn: b.usn ?? u.usn, email: b.email ?? u.email });
  if (!usn && !email) throw bad('Keep at least a USN or an email so this person can sign in');
  const clash = await idTaken(usn, email, u.id); if (clash) throw new HttpError(409, clash);
  await db.run('UPDATE users SET name=?, usn=?, email=?, department=?, role=?, council_title=?, council_dept=?, can_forward=?, is_learner=?, shift=?, active=? WHERE id=?',
    str(b.name ?? u.name, 100), usn, email, b.department ?? u.department, role, b.council_title ?? u.council_title, b.council_dept ?? u.council_dept, fwd, learner, b.shift ?? u.shift, active, u.id);
  if (b.team_id !== undefined || b.team !== undefined || b.team_lead !== undefined) {
    const tid = b.team_id !== undefined || b.team !== undefined ? await resolveTeamId(b.team, b.team_id) : u.team_id;
    await setUserTeam(u.id, tid, b.team_lead === undefined ? undefined : !!b.team_lead);
  }
  if (learner) await backfillAssignments(u.id);
  await audit(req.user.id, 'user.update', u.usn || u.email);
  return { ok: true };
}));
admin.post('/users/:id/reset', wrap(async (req) => {
  const u = (await db.get('SELECT * FROM users WHERE id=?', int(req.params.id)));
  if (!u) throw notFound();
  const pw = str(req.body.password, 100) || crypto.randomBytes(5).toString('hex');
  if (pw.length < 8) throw bad('Password must be at least 8 characters');
  (await db.run('UPDATE users SET password_hash=?, must_change_pw=1, claimed=1 WHERE id=?', hashPassword(pw), u.id));
  (await audit(req.user.id, 'user.reset', u.usn || u.email));
  return { password: pw };
}));
const SETTING_KEYS = ['start_date', 'lab_lat', 'lab_lng', 'lab_radius_m', 'location_required'];
admin.get('/settings', wrap(async () => {
  const m = Object.fromEntries((await db.all('SELECT key,value FROM settings')).map((r) => [r.key, r.value]));
  return Object.fromEntries(SETTING_KEYS.map((k) => [k, m[k] ?? '']));
}));
admin.put('/settings', wrap(async (req) => {
  const b = req.body, put = async (k, v) => (await db.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v));
  if (b.start_date != null) { if (!isDate(str(b.start_date, 10))) throw bad('Pick a valid start date'); (await put('start_date', str(b.start_date, 10))); }
  for (const [k, lim] of [['lab_lat', 90], ['lab_lng', 180]]) if (b[k] != null) {
    if (b[k] === '') (await put(k, '')); else { const n = Number(b[k]); if (!Number.isFinite(n) || Math.abs(n) > lim) throw bad(`${k === 'lab_lat' ? 'Latitude' : 'Longitude'} must be between -${lim} and ${lim}`); (await put(k, String(n))); }
  }
  if (b.lab_radius_m != null) { const n = int(b.lab_radius_m); if (n < 20 || n > 5000) throw bad('Lab radius must be between 20 and 5000 metres'); (await put('lab_radius_m', String(n))); }
  if (b.location_required != null) (await put('location_required', b.location_required ? '1' : '0'));
  (await audit(req.user.id, 'settings', JSON.stringify(Object.fromEntries(Object.entries(b).filter(([k]) => SETTING_KEYS.includes(k))))));
  return { ok: true };
}));
// bulk-create people from CSV text: name,email,role,title,dept,shift,learner,forward   (role = student | council | admin)
function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}
admin.post('/users/import', wrap(async (req) => {
  const rows = parseCsv(String(req.body.csv || ''));
  if (rows.length < 2) throw bad('Paste a CSV with a header row and at least one person');
  const head = rows[0].map((h) => h.trim().toLowerCase());
  if (!head.includes('name') || !(head.includes('usn') || head.includes('email'))) throw bad('The first row must include the columns: name and usn (or email)');
  if (rows.length > 81) throw bad('Import at most 80 people at a time');
  const get = (r, k) => (r[head.indexOf(k)] ?? '').trim(), yes = (v) => /^(1|y|yes|true)$/i.test(v);
  const created = [], errors = [];
  for (const [i, r] of rows.slice(1).entries()) {
    const name = get(r, 'name'), role = (get(r, 'role') || 'student').toLowerCase();
    try {
      if (!name) throw new Error('needs a name');
      if (!['student', 'council', 'admin'].includes(role)) throw new Error('role must be student, council or admin');
      const { usn, email } = cleanIds({ usn: get(r, 'usn'), email: get(r, 'email') });
      if (!usn && !email) throw new Error('needs a USN or an email');
      const clash = await idTaken(usn, email); if (clash) throw new Error(clash.toLowerCase());
      const unset = !!req.body.unclaimed && !get(r, 'password'); // people choose their own password at first sign-in
      const pw = get(r, 'password') || randomPassword();
      if (pw.length < 8) throw new Error('password must be at least 8 characters');
      const learner = role === 'student' || yes(get(r, 'learner')), shift = get(r, 'shift').toUpperCase();
      const ins = await db.run('INSERT INTO users(name,usn,email,department,password_hash,role,council_title,council_dept,can_forward,is_learner,shift,must_change_pw,claimed) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        name.slice(0, 100), usn, email, get(r, 'department').slice(0, 60) || null, hashPassword(pw), role, get(r, 'title').slice(0, 100) || null, get(r, 'dept').slice(0, 100) || null,
        role === 'council' && yes(get(r, 'forward')) ? 1 : 0, learner ? 1 : 0, ['A', 'B'].includes(shift) ? shift : null, unset ? 0 : (REQUIRE_PW_CHANGE ? 1 : 0), unset ? 0 : 1);
      const tid = await resolveTeamId(get(r, 'team'));
      if (tid) await setUserTeam(ins.lastInsertRowid, tid, yes(get(r, 'team_lead')) ? true : undefined);
      if (learner) await backfillAssignments(ins.lastInsertRowid);
      created.push({ name, usn, email, role, password: unset ? '' : pw });
    } catch (e) { errors.push({ row: i + 2, id: get(r, 'usn') || get(r, 'email'), error: e.message }); }
  }
  await audit(req.user.id, 'user.import', `${created.length} created, ${errors.length} failed`);
  return { created, errors };
}));
// data export (Neon also keeps point-in-time history; this is a copy you can keep elsewhere)
admin.get('/export.json', wrap(async (req, res) => {
  const data = await exportAll(); await audit(req.user.id, 'export');
  res.setHeader('Content-Type', 'application/json'); res.setHeader('Content-Disposition', `attachment; filename="blh-coe-export-${localDate()}.json"`);
  res.send(JSON.stringify(data, null, 1));
}));
admin.get('/audit', wrap(async () => (await db.all('SELECT a.*, u.name FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.id DESC LIMIT 100'))));
app.use('/api/admin', admin);

// ---------- static + errors ----------
app.use('/api', (_req, _res, next) => next(notFound('Unknown API route')));
app.use(express.static(path.join(here, '..', 'public'), { extensions: ['html'], setHeaders: (res, f) => { res.setHeader('Cache-Control', /\.(png|jpg|svg|woff2?)$/.test(f) ? 'public, max-age=604800' : 'no-cache'); } }));
app.use((err, _req, res, _next) => {
  if (!(err instanceof HttpError)) console.error(err);
  const status = err instanceof HttpError ? err.status : err.type === 'entity.parse.failed' ? 400 : 500;
  res.status(status).json({ error: status === 500 ? 'Something went wrong' : err.message });
});


export { app, db };
