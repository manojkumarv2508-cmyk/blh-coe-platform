// End-to-end API tests. `npm test` boots its own servers (temp database, random port) and tears them down.
import { spawn } from 'node:child_process';
import { setClock, localDate } from '../server/dates.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NEON = process.env.E2E_NEON === '1'; // run the demo suite against the real database in DATABASE_URL (see tests/neon-check.mjs)
let fails = 0, passes = 0;
const ok = (n, c, x = '') => { if (c) passes++; else { fails++; console.log('FAIL ' + n + ' ' + JSON.stringify(x)); } };

async function withServer(env, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'blh-test-'));
  const port = 4100 + Math.floor(Math.random() * 800), B = `http://127.0.0.1:${port}`;
  const proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port), DATA_DIR: dir, TIMER_SCALE: '0.001', ...(NEON ? {} : { DB_MEMORY: '1' }), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; proc.stdout.on('data', (d) => (log += d)); proc.stderr.on('data', (d) => (log += d));
  try {
    for (let i = 0; i < 400; i++) { try { if ((await fetch(B + '/healthz')).ok) break; } catch {} await sleep(250); if (proc.exitCode != null) throw new Error('server exited: ' + log); }
    await fn({ B, dir, log: () => log });
  } finally { proc.kill(); await sleep(500); try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} }
}
async function client(B, email, pw) {
  let ck = '';
  const call = async (m, u, b) => {
    const r = await fetch(B + u, { method: m, headers: { 'Content-Type': 'application/json', cookie: ck }, body: b ? JSON.stringify(b) : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0];
    return { s: r.status, j: await r.json().catch(() => null), h: r.headers };
  };
  const login = await call('POST', '/api/login', { email, password: pw });
  return { login, get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b) => call('PUT', u, b), patch: (u, b) => call('PATCH', u, b), del: (u) => call('DELETE', u, {}) };
}

// ====================== DEMO-MODE SUITE ======================
await withServer({ SEED_DEMO: '1', REQUIRE_PW_CHANGE: '1', APP_FAKE_NOW: '2026-11-18T08:00:00Z' }, async ({ B, dir }) => {
  const plan = await (await fetch(B + '/api/plan')).json();
  const st = await client(B, 'tara@blh.local', 'Student@123'), st2 = await client(B, 'kiran@blh.local', 'Student@123');
  const research = await client(B, 'research@blh.local', 'Council@123'), ops = await client(B, 'ops@blh.local', 'Council@123');
  const pres = await client(B, 'manoj@blh.local', 'Council@123'), vp = await client(B, 'vp@blh.local', 'Council@123'), ad = await client(B, 'admin@blh.local', 'Admin@123');

  const bank = {}; for (const v of (await ad.get('/api/staff/quiz-bank?day=1')).j) for (const q of v.questions) bank[q.id] = q.answer;
  // ---- access control ----
  ok('student blocked from staff', (await st.get('/api/staff/overview')).s === 403);
  ok('council blocked from admin', (await research.get('/api/admin/users')).s === 403);
  ok('unauthenticated blocked', (await (await client(B, 'x@x.x', 'y')).get('/api/me/progress')).s === 401);
  ok('council cannot create tasks directly', (await research.post('/api/staff/tasks', { title: 'x', audience: 'all' })).s === 403);
  ok('president cannot create tasks directly', (await pres.post('/api/staff/tasks', { title: 'x', audience: 'all' })).s === 403);
  ok('council cannot create milestones', (await pres.post('/api/staff/milestones', { title: 'x' })).s === 403);

  // ---- admin creates + students submit + council reviews ----
  const t = await ad.post('/api/staff/tasks', { title: 'Summarise RAG', audience: 'all', xp: 60 }); ok('admin creates task', t.s === 200, t);
  let mine = (await st.get('/api/me/tasks')).j; ok('student sees task', mine.length === 1 && mine[0].status === 'todo');
  ok('student notified of new task', (await st.get('/api/notifications')).j.unread >= 1);
  ok('empty submission rejected', (await st.post(`/api/me/tasks/${mine[0].id}/submit`, {})).s === 400);
  ok('submit', (await st.post(`/api/me/tasks/${mine[0].id}/submit`, { proof_url: 'https://github.com/x/y', note: 'done it' })).s === 200);
  ok('rework needs feedback', (await ops.post(`/api/staff/assignments/${mine[0].id}/review`, { status: 'rework' })).s === 400);
  ok('council approves quest', (await ops.post(`/api/staff/assignments/${mine[0].id}/review`, { status: 'approved' })).s === 200);
  await ops.post(`/api/staff/assignments/${mine[0].id}/review`, { status: 'approved' });
  ok('xp awarded once', (await st.get('/api/me/progress')).j.xp === 60);

  // ---- watch gate: Start -> timer -> quiz ----
  ok('old direct-complete endpoint gone', (await st.post('/api/me/item', { day: 1, key: 'v0', done: true })).s === 404);
  ok('quiz refused before Start', (await st.post('/api/me/watch/quiz', { day: 1, idx: 0 })).s === 400);
  ok('start', (await st.post('/api/me/watch/start', { day: 1, idx: 0 })).j?.session?.remainingS > 0);
  ok('quiz locked while timer runs', (await st.post('/api/me/watch/quiz', { day: 1, idx: 0 })).s === 403);
  ok('locked day cannot start', (await st.post('/api/me/watch/start', { day: 5, idx: 0 })).s === 403);
  const sdIdx = plan.days[0].items.findIndex((i) => i.block.startsWith('System Design'));
  await st.post('/api/me/watch/start', { day: 1, idx: sdIdx }); await sleep(6000);
  const qq = await st.post('/api/me/watch/quiz', { day: 1, idx: sdIdx });
  ok('4-5 question quiz', qq.j.mode === 'quiz' && qq.j.questions.length >= 4 && qq.j.questions.length <= 5, qq.j);
  ok('answers not leaked', !JSON.stringify(qq.j).includes('"answer"'));
  ok('wrong answers fail', (await st.post('/api/me/watch/submit', { day: 1, idx: sdIdx, answers: qq.j.questions.map((x) => ({ id: x.id, answer: 'nope' })) })).j.passed === false);
  ok('fail re-locks quiz', NEON || (await st.post('/api/me/watch/quiz', { day: 1, idx: sdIdx })).s === 403);
  await sleep(6000);
  ok('reflection fallback', (await st.post('/api/me/watch/quiz', { day: 1, idx: 0 })).j.mode === 'takeaway');
  ok('short reflection rejected', (await st.post('/api/me/watch/submit', { day: 1, idx: 0, takeaway: 'too short' })).s === 400);
  const items = plan.days[0].items;
  for (let i = 0; i < items.length; i++) await st.post('/api/me/watch/start', { day: 1, idx: i });
  await sleep(6000);
  for (let i = 0; i < items.length; i++) {
    const q = await st.post('/api/me/watch/quiz', { day: 1, idx: i });
    if (q.j.mode === 'takeaway') await st.post('/api/me/watch/submit', { day: 1, idx: i, takeaway: 'I learned the key ideas of this lecture and how they connect to the project.' });
    else await st.post('/api/me/watch/submit', { day: 1, idx: i, answers: q.j.questions.map((x) => ({ id: x.id, answer: bank[x.id] })) });
  }
  ok('day not complete without build', !(await st.get('/api/me/progress')).j.days[1].complete);
  ok('bad build url rejected', (await st.post('/api/me/build', { day: 1, url: 'javascript:alert(1)' })).s === 400);
  await st.post('/api/me/build', { day: 1, url: 'https://github.com/a/b' });
  let p = (await st.get('/api/me/progress')).j; ok('day 1 complete, day 2 unlocked', p.days[1].complete && p.currentDay === 2, p.currentDay);
  const b = (await ops.get('/api/staff/builds?status=pending')).j; ok('build in queue', b.length === 1);
  await ops.post(`/api/staff/builds/${b[0].id}/review`, { status: 'rework', feedback: 'add README' });
  ok('rework re-opens the day', !(await st.get('/api/me/progress')).j.days[1].complete);

  // ---- attendance + location ----
  const wk = (await st.get('/api/me/attendance')).j.weekStart;
  const plan2 = {}; for (let d = 1; d <= 6; d++) plan2[d] = d % 2 ? 'lab' : 'remote';
  ok('2 lab days rejected', (await st.put('/api/me/attendance', { weekStart: wk, plan: { 1: 'lab', 2: 'lab', 3: 'remote', 4: 'remote', 5: 'remote', 6: 'remote' } })).s === 400);
  ok('check-in needs a plan', (await st.post('/api/me/checkin', { mode: 'remote', note: 'building things today', lat: 12.97, lng: 77.59 })).s === 400);
  ok('plan saved', (await st.put('/api/me/attendance', { weekStart: wk, plan: plan2 })).s === 200);
  await st2.put('/api/me/attendance', { weekStart: wk, plan: plan2 });
  const code = (await ops.get('/api/staff/labcode')).j.code;
  ok('check-in without location refused', (await st.post('/api/me/checkin', { mode: 'lab', code })).s === 400);
  ok('bad coordinates refused', (await st.post('/api/me/checkin', { mode: 'lab', code, lat: 999, lng: 0 })).s === 400);
  ok('lab radius setting validated', (await ad.put('/api/admin/settings', { lab_radius_m: 5 })).s === 400);
  ok('lab location saved', (await ad.put('/api/admin/settings', { lab_lat: '12.9716', lab_lng: '77.5946', lab_radius_m: 150 })).s === 200);
  const far = await st.post('/api/me/checkin', { mode: 'lab', code, lat: 13.1, lng: 77.6, accuracy: 20 }); ok('lab check-in from far away refused', far.s === 400 && /from the CoE Lab/.test(far.j.error), far.j);
  ok('wrong lab code refused', (await st.post('/api/me/checkin', { mode: 'lab', code: '0000', lat: 12.9716, lng: 77.5946, accuracy: 10 })).s === 400);
  const near = await st.post('/api/me/checkin', { mode: 'lab', code, lat: 12.9717, lng: 77.5947, accuracy: 10 }); ok('lab check-in at the lab works', near.s === 200, near.j);
  const row = near.j.checkins[near.j.today]; ok('distance recorded', row.distanceM != null && row.distanceM < 50, row);
  ok('double check-in blocked', (await st.post('/api/me/checkin', { mode: 'lab', code, lat: 12.9716, lng: 77.5946 })).s === 409);
  const rem = await st2.post('/api/me/checkin', { mode: 'remote', note: 'working from home on the NumPy task', lat: 13.1, lng: 77.6, accuracy: 30 }); ok('remote check-in far away works + records distance', rem.s === 200 && rem.j.checkins[rem.j.today].distanceM > 10000, rem.j);
  const board = (await ops.get('/api/staff/attendance')).j; ok('staff sees location data', board.rows.some((r) => Object.values(r.checkins).some((c) => c.lat != null)) && board.summary.lab === 1 && board.summary.remote === 1, board.summary);
  ok('location can be made optional', (await ad.put('/api/admin/settings', { location_required: false })).s === 200);

  // ---- proposals: member -> president/VP -> admin -> students ----
  const rep = await research.post('/api/staff/reports', { title: 'RAG for grievances', kind: 'milestone' }); ok('draft saved', rep.s === 200, rep);
  ok('incomplete submit blocked', (await research.post(`/api/staff/reports/${rep.j.id}/submit`)).s === 400);
  const full = { id: rep.j.id, kind: 'milestone', title: 'RAG for grievances', theme: 'AI governance', problem: 'p', findings: 'f', proposed_title: 'Build grievance RAG bot', proposed_desc: 'd', proposed_tasks: '- Collect data\n- Build index', impact: 'i', effort: '1-2 weeks', priority: 'high', risks: '', resources: 'https://x.y', recommendation: 'do it' };
  ok('save full', (await research.post('/api/staff/reports', full)).s === 200);
  const sub = await research.post(`/api/staff/reports/${rep.j.id}/submit`); ok('submit goes to the President first', sub.s === 200 && sub.j.status === 'submitted', sub.j);
  ok('President and VP are notified', (await pres.get('/api/notifications')).j.unread >= 1 && (await vp.get('/api/notifications')).j.unread >= 1);
  ok('admin cannot approve before it is forwarded', (await ad.post(`/api/staff/reports/${rep.j.id}/review`, { decision: 'approved' })).s === 400);
  ok('plain council member cannot forward', (await ops.post(`/api/staff/reports/${rep.j.id}/president`, { decision: 'forward' })).s === 403);
  ok('other members cannot read it', (await ops.get('/api/staff/reports/' + rep.j.id)).s === 403);
  ok('president needs a note to decline', (await pres.post(`/api/staff/reports/${rep.j.id}/president`, { decision: 'rejected' })).s === 400);
  ok('edit after submit blocked', (await research.post('/api/staff/reports', full)).s === 400);
  const fw = await pres.post(`/api/staff/reports/${rep.j.id}/president`, { decision: 'forward', note: 'Strong idea, aligns with BLH goals' }); ok('president forwards', fw.s === 200, fw.j);
  ok('admin now has it', (await ad.get('/api/staff/reports')).j.some((r) => r.id === rep.j.id && r.status === 'forwarded') && (await ad.get('/api/notifications')).j.unread >= 1);
  ok('admin sees the president note', (await ad.get('/api/staff/reports/' + rep.j.id)).j.president_note.includes('Strong idea'));
  ok('decline needs feedback', (await ad.post(`/api/staff/reports/${rep.j.id}/review`, { decision: 'rejected' })).s === 400);
  const rv = await ad.post(`/api/staff/reports/${rep.j.id}/review`, { decision: 'approved', feedback: 'great', createMilestone: true, createTasks: true, xp: 150 }); ok('admin approves + milestone + tasks', rv.s === 200 && rv.j.milestoneId && rv.j.taskIds.length === 2, rv);
  ok('author notified of approval', (await research.get('/api/notifications')).j.items.some((n) => /approved/.test(n.title)));
  ok('students got the work', (await st2.get('/api/me/tasks')).j.length === 3);
  ok('cannot decide twice', (await ad.post(`/api/staff/reports/${rep.j.id}/review`, { decision: 'rejected', feedback: 'x' })).s === 400);
  // task proposal approved by admin, VP can forward, president proposals skip own gate
  const tp = await research.post('/api/staff/reports', { ...full, id: undefined, kind: 'task', title: 'Write the CoE brochure' }); await research.post(`/api/staff/reports/${tp.j.id}/submit`);
  ok('VP can forward too', (await vp.post(`/api/staff/reports/${tp.j.id}/president`, { decision: 'forward' })).s === 200);
  const tr = await ad.post(`/api/staff/reports/${tp.j.id}/review`, { decision: 'approved', taskXp: 80 }); ok('task proposal becomes a task', tr.s === 200 && tr.j.taskIds.length === 1 && !tr.j.milestoneId, tr);
  const pp = await pres.post('/api/staff/reports', { ...full, id: undefined, title: 'President idea' }); const ps = await pres.post(`/api/staff/reports/${pp.j.id}/submit`); ok("president's own proposal goes straight to admin", ps.j.status === 'forwarded', ps.j);
  const cp = await research.post('/api/staff/reports', { ...full, id: undefined, title: 'Needs work' }); await research.post(`/api/staff/reports/${cp.j.id}/submit`);
  await pres.post(`/api/staff/reports/${cp.j.id}/president`, { decision: 'changes', note: 'Add numbers' });
  ok('president can send back for changes; author can resubmit', (await research.get('/api/staff/reports/' + cp.j.id)).j.status === 'changes' && (await research.post(`/api/staff/reports/${cp.j.id}/submit`)).s === 200);

  // ---- admin: people, import, settings, backup ----
  const u = await ad.post('/api/admin/users', { name: 'New Kid', email: 'kid@blh.local', role: 'student', shift: 'B' }); ok('create user', u.s === 200, u);
  ok('new student gets existing tasks', (await (await client(B, 'kid@blh.local', u.j.password)).get('/api/me/tasks')).j.length === 4);
  ok('duplicate email rejected', (await ad.post('/api/admin/users', { name: 'x', email: 'kid@blh.local', role: 'student' })).s === 409);
  ok('cannot demote yourself', (await ad.patch('/api/admin/users/1', { role: 'student' })).s === 400);
  const imp = await ad.post('/api/admin/users/import', { csv: 'name,email,role,title,dept,shift,learner,forward\nAsha Rao,asha@x.edu,student,,,A,,\n"Rao, Rahul",rahul@x.edu,council,Research Lead,Research & Innovation,,,\nBad Row,not-an-email,student,,,,,\nDup,kid@blh.local,student,,,,,' });
  ok('CSV import creates 2, reports 2 errors, handles quoted commas', imp.j.created.length === 2 && imp.j.errors.length === 2 && imp.j.created[1].name === 'Rao, Rahul', imp.j);
  ok('imported user can sign in', (await client(B, 'asha@x.edu', imp.j.created[0].password)).login.s === 200);
  const pwUser = await client(B, 'asha@x.edu', imp.j.created[0].password);
  ok('password change keeps this session', (await pwUser.post('/api/me/password', { current: imp.j.created[0].password, next: 'a-much-better-pass1' })).s === 200 && (await pwUser.get('/api/me/progress')).s === 200);
  ok('old password no longer works', (await client(B, 'asha@x.edu', imp.j.created[0].password)).login.s === 401);
  const reset = await ad.post(`/api/admin/users/${u.j.id}/reset`, {}); const kid = await client(B, 'kid@blh.local', reset.j.password); ok('reset password works', kid.login.s === 200);
  ok('admin password reset signs the user out elsewhere', (await (async () => { const c = await client(B, 'kid@blh.local', reset.j.password); await ad.post(`/api/admin/users/${u.j.id}/reset`, { password: 'another-pass-99' }); return c.get('/api/me/progress'); })()).s === 401);
  const ex = await ad.get('/api/admin/export.json'); ok('data export works and leaks no password hashes', ex.s === 200 && ex.j.tables.users.length > 10 && !JSON.stringify(ex.j).includes('password_hash') && !JSON.stringify(ex.j).includes('scrypt'), ex.s);
  ok('data export is admin only', (await research.get('/api/admin/export.json')).s === 403);
  ok('csv export needs auth', (await fetch(B + '/api/staff/export.csv')).status === 401);
  ok('settings readable', (await ad.get('/api/admin/settings')).j.lab_radius_m === '150');

  // ---- USN sign-in, roster import, password resets ----
  const imp2 = await ad.post('/api/admin/users/import', { csv: 'name,usn,department,role,title,dept,learner,forward,shift,email,password\nTest Student,1vk99cs059,CSE,student,,,,,,,DemoPass#026\nBharath R,1VK99AI001,AIML,council,Research Lead,Research & Innovation,yes,,,,\nDup,1VK99CS059,CSE,student,,,,,,,DemoPass#027\nShort,1VK99CS060,CSE,student,,,,,,,abc' });
  ok('import by USN: normalises, rejects duplicate USN and short password', imp2.j.created.length === 2 && imp2.j.errors.length === 2 && imp2.j.created[0].usn === '1VK99CS059', imp2.j);
  const stu = await client(B, '1VK99CS059', 'DemoPass#026');
  ok('student signs in with USN + starter password', stu.login.s === 200 && stu.login.j.user.usn === '1VK99CS059' && stu.login.j.user.department === 'CSE', stu.login);
  ok('USN is case and space tolerant', (await client(B, ' 1vk99cs059 ', 'DemoPass#026')).login.s === 200);
  ok('wrong password refused', (await client(B, '1VK99CS059', 'DemoPass#999')).login.s === 401);
  ok('accounts can exist without an email', stu.login.j.user.email === null);
  const cm = imp2.j.created[1]; ok('council gets a random password and signs in by USN', cm.password.length >= 10 && (await client(B, '1VK99AI001', cm.password)).login.s === 200, cm);
  ok('starter password must be changed at first sign-in', stu.login.j.user.mustChangePw === true);
  ok('student can add their own email', (await stu.patch('/api/me', { email: 'student@x.edu' })).j.email === 'student@x.edu');
  ok('email must be unique', (await stu.patch('/api/me', { email: 'kid@blh.local' })).s === 409);
  ok('sign-in page shows who to contact', (await (await fetch(B + '/api/public')).json()).contacts.some((c) => /President/.test(c.title)));
  const sid = (await ad.get('/api/staff/students/' + stu.login.j.user.id)).j; ok('staff see USN + department', sid.user.usn === '1VK99CS059' && sid.user.department === 'CSE');
  const rs = await ops.post(`/api/staff/students/${stu.login.j.user.id}/reset`); ok('council can reset a student password', rs.s === 200 && rs.j.password.length >= 10, rs);
  ok('old password stops, new works and must be changed', (await client(B, '1VK99CS059', 'DemoPass#026')).login.s === 401 && (await client(B, '1VK99CS059', rs.j.password)).login.j.user.mustChangePw === true);
  ok('council cannot reset council accounts', (await ops.post(`/api/staff/students/${(await client(B, 'research@blh.local', 'Council@123')).login.j.user.id}/reset`)).s === 404);
  ok('students cannot reset passwords', (await st.post(`/api/staff/students/${st2.login.j.user.id}/reset`)).s === 403);

  // ---- department workspaces ----
  const boot = (await ad.get('/api/bootstrap')).j; ok('bootstrap carries the workspace definitions', Object.keys(boot.workspaces).length === 5 && boot.departments.length === 5);
  const rid = (await research.get('/api/bootstrap')).j.me.id;
  const idea = await research.post('/api/staff/ws/items', { dept: 'Research & Innovation', kind: 'idea', title: 'MCP servers for e-governance', body: 'Citizen services via agents', status: 'researching', owner_id: rid, meta: { category: 'Government use case', handoff: 'Yes, hand to BLH' }, due_date: '2026-12-15' });
  ok('member adds an item in own department', idea.s === 200, idea);
  ok('member cannot add in another department', (await research.post('/api/staff/ws/items', { dept: 'Operations', kind: 'program', title: 'x' })).s === 403);
  ok('invalid status / option / board rejected', (await research.post('/api/staff/ws/items', { dept: 'Research & Innovation', kind: 'idea', title: 'x', status: 'nope' })).s === 400 && (await research.post('/api/staff/ws/items', { dept: 'Research & Innovation', kind: 'idea', title: 'x', meta: { category: 'Bogus' } })).s === 400 && (await research.post('/api/staff/ws/items', { dept: 'Research & Innovation', kind: 'nope', title: 'x' })).s === 400);
  ok('President can add anywhere', (await pres.post('/api/staff/ws/items', { dept: 'Operations', kind: 'program', title: 'Draft hackathon plan', status: 'planning', meta: { type: 'Hackathon', cost: 'Free' } })).s === 200);
  const wl = (await vp.get('/api/staff/ws/items?dept=Research%20%26%20Innovation')).j; ok('any council member can read a department board', wl.length === 1 && wl[0].owner_name === 'Rohan Mehta' && wl[0].meta.category === 'Government use case', wl);
  ok('other council can comment and the owner is notified', (await ops.post(`/api/staff/ws/items/${idea.j.id}/comments`, { body: 'We could pilot this with the district office.' })).s === 200 && (await research.get('/api/notifications')).j.items.some((n) => /commented/.test(n.title)));
  const det = (await research.get(`/api/staff/ws/items/${idea.j.id}`)).j; ok('item detail has the thread', det.comments.length === 1 && det.comments[0].user_name === 'Ananya Deshmukh');
  ok('non-members cannot edit', (await ops.patch(`/api/staff/ws/items/${idea.j.id}`, { status: 'poc' })).s === 403);
  ok('members can move items along', (await research.patch(`/api/staff/ws/items/${idea.j.id}`, { status: 'poc' })).s === 200 && (await research.get(`/api/staff/ws/items/${idea.j.id}`)).j.status === 'poc');
  const pr2 = await research.post(`/api/staff/ws/items/${idea.j.id}/proposal`); ok('an idea becomes a draft proposal', pr2.s === 200 && (await research.get('/api/staff/reports/' + pr2.j.id)).j.status === 'draft');
  const prog = await ops.post('/api/staff/ws/items', { dept: 'Operations', kind: 'program', title: 'AWS free credits for students', status: 'idea', body: 'Apply via the educate programme', meta: { type: 'Free credits', cost: 'Free' } });
  ok('students do not see unpublished programs', (await st.get('/api/updates')).j.length === 0);
  await ops.patch(`/api/staff/ws/items/${prog.j.id}`, { status: 'announced' });
  const feed = (await st.get('/api/updates')).j; ok('announced program reaches students and notifies them', feed.length === 1 && feed[0].meta.type === 'Free credits' && (await st.get('/api/notifications')).j.items.some((n) => /New opportunity/.test(n.title)), feed);
  const comms = await client(B, 'comms@blh.local', 'Council@123');
  const an = await comms.post('/api/staff/ws/items', { dept: 'Communications & Outreach', kind: 'announce', title: 'CoE kick-off', status: 'draft', meta: { audience: 'Students' } });
  ok('draft announcements stay hidden', an.s === 200 && (await st.get('/api/updates')).j.length === 1);
  ok('students cannot use the council workspace', (await st.get('/api/staff/ws/items?dept=Operations')).s === 403 && (await st.post('/api/staff/ws/items', {})).s === 403);
  const ov = (await pres.get('/api/staff/ws/overview')).j; ok('leadership overview counts per department', ov.depts.length === 5 && ov.depts.find((d) => d.dept === 'Research & Innovation').open === 1 && ov.recent.length >= 3 && typeof ov.proposals.submitted === 'number', ov);
  ok('only the creator, President/VP or admin can delete', (await ops.del(`/api/staff/ws/items/${idea.j.id}`)).s === 403 && (await research.del(`/api/staff/ws/items/${idea.j.id}`)).s === 200);

  // ---- direct task proposals between council departments ----
  ok('cannot propose dept task to own dept', (await research.post('/api/staff/dept-tasks', { to_dept: 'Research & Innovation', title: 'x' })).s === 400);
  ok('student cannot create dept task', (await st.post('/api/staff/dept-tasks', { to_dept: 'Operations', title: 'x' })).s === 403);
  const dt = await research.post('/api/staff/dept-tasks', { to_dept: 'Operations', title: 'Schedule tool showcase', description: 'Friday 3pm', priority: 'high', due_date: '2026-12-05' });
  ok('dept proposes task directly to another dept', dt.s === 200 && dt.j.id > 0, dt);
  ok('receiving dept notified and overview badge counts it', (await ops.get('/api/notifications')).j.items.some((n) => /Task proposal from Research/.test(n.title)) && (await ops.get('/api/staff/overview')).j.pending.deptTasks === 1 && (await pres.get('/api/staff/ws/overview')).j.proposals.deptTasks === 1);
  ok('unrelated dept cannot accept another depts task', (await comms.patch(`/api/staff/dept-tasks/${dt.j.id}`, { status: 'accepted' })).s === 403);
  ok('any council member can comment on dept task', (await comms.post(`/api/staff/dept-tasks/${dt.j.id}/comments`, { body: 'We can announce it once scheduled' })).s === 200);
  ok('decline requires decision note', (await ops.patch(`/api/staff/dept-tasks/${dt.j.id}`, { status: 'declined' })).s === 400);
  ok('receiving dept can decline and sender can re-propose', (await ops.patch(`/api/staff/dept-tasks/${dt.j.id}`, { status: 'declined', decision_note: 'Lab booked Friday' })).s === 200 && (await research.patch(`/api/staff/dept-tasks/${dt.j.id}`, { status: 'proposed', description: 'Saturday 11am' })).s === 200);
  ok('receiving dept accepts and completes directly', (await ops.patch(`/api/staff/dept-tasks/${dt.j.id}`, { status: 'accepted' })).s === 200 && (await ops.patch(`/api/staff/dept-tasks/${dt.j.id}`, { status: 'done' })).s === 200 && (await research.get('/api/staff/dept-tasks/' + dt.j.id)).j.status === 'done');
  ok('dept tasks exported in backup', (await ad.get('/api/admin/export.json')).j.tables.dept_tasks.length === 1);

  // ---- weekly MCQ tests (Research & AI Technical -> Administration -> Day 7/14/... learners) ----
  const ai = await client(B, 'aitech@blh.local', 'Council@123');
  const opsWt = await client(B, 'ops@blh.local', 'Council@123');
  const commsWt = await client(B, 'comms@blh.local', 'Council@123');
  ok('Operations & Comms blocked (403) from weekly test APIs',
    (await opsWt.get('/api/staff/weekly-tests')).s === 403 &&
    (await opsWt.get('/api/staff/weekly-tests/1')).s === 403 &&
    (await commsWt.get('/api/staff/weekly-tests')).s === 403 &&
    (await commsWt.get('/api/staff/weekly-tests/1')).s === 403);
  ok('Research, AI, President & Admin can view weekly test APIs',
    (await research.get('/api/staff/weekly-tests/1')).s === 200 &&
    (await ai.get('/api/staff/weekly-tests/1')).s === 200 &&
    (await pres.get('/api/staff/weekly-tests/1')).s === 200 &&
    (await ad.get('/api/staff/weekly-tests/1')).s === 200);
  const wts = (await research.get('/api/staff/weekly-tests')).j;
  ok('7 weekly test mockups seeded (60 min, 45 target)', wts.length === 7 && wts[0].duration_min === 60 && wts[0].target_questions === 45 && wts[0].q_count === 45, wts[0]);
  ok('non-author council cannot edit weekly tests', (await ops.patch('/api/staff/weekly-tests/1', { xp_per_q: 20 })).s === 403);
  ok('student cannot start unpublished weekly test', (await st.get('/api/me/weekly-tests/day/7')).j.test.available === false && (await st.post('/api/me/weekly-tests/1/start')).s === 403);
  ok('AI Technical edits settings and bulk imports MCQs', (await ai.patch('/api/staff/weekly-tests/1', { xp_per_q: 10 })).s === 200
    && (await ai.post('/api/staff/weekly-tests/1/questions/import', { text: 'What is gradient descent?|An optimization algorithm|A CSS rule|A DNS record|A database lock|A|Optimization' })).j.added === 1);
  ok('AI Technical confirms and Research sends proposal to Administration',
    (await ai.post('/api/staff/weekly-tests/1/confirm', { action: 'confirm' })).s === 200
    && (await research.post('/api/staff/weekly-tests/1/confirm', { action: 'submit' })).j.status === 'submitted'
    && (await pres.get('/api/notifications')).j.items.some((n) => /Weekly test proposal: Week 1/.test(n.title)));
  ok('Research cannot self-approve weekly test', (await research.post('/api/staff/weekly-tests/1/review', { decision: 'approved' })).s === 403);
  ok('Administration approves Week 1 and notifies learners',
    (await pres.post('/api/staff/weekly-tests/1/review', { decision: 'approved', note: 'Good set' })).s === 200
    && (await st.get('/api/notifications')).j.items.some((n) => /Week 1 MCQ Test ready/.test(n.title)));
  ok('Day 7 blocked until days 1-6 complete', (await st.post('/api/me/weekly-tests/1/start')).s === 403);
  for (let d = 1; d <= 6; d++) {
    const its = plan.days[d - 1].items;
    for (let i = 0; i < its.length; i++) await st2.post('/api/me/watch/start', { day: d, idx: i });
    await sleep(5200);
    for (let i = 0; i < its.length; i++) {
      const q = await st2.post('/api/me/watch/quiz', { day: d, idx: i });
      if (q.j.mode === 'takeaway') await st2.post('/api/me/watch/submit', { day: d, idx: i, takeaway: 'I learned the key concepts from this lecture and applied them in code.' });
      else {
        const b2 = Object.fromEntries((await ad.get('/api/staff/quiz-bank?day=' + d)).j.flatMap((v) => v.questions).map((x) => [x.id, x.answer]));
        await st2.post('/api/me/watch/submit', { day: d, idx: i, answers: q.j.questions.map((x) => ({ id: x.id, answer: b2[x.id] })) });
      }
    }
    await st2.post('/api/me/build', { day: d, url: 'https://github.com/a/b' });
  }
  const w1d = (await st2.get('/api/me/weekly-tests/day/7')).j;
  ok('Day 7 weekly test visible to unlocked student', w1d.test.available === true && w1d.test.qCount === 46);
  const wStart = await st2.post('/api/me/weekly-tests/1/start');
  ok('weekly test starts without leaking answers', wStart.s === 200 && wStart.j.questions.length === 45 && !JSON.stringify(wStart.j).includes('"answer"'));
  const w1 = await st2.post('/api/me/weekly-tests/1/warn', { reason: 'tab switch' });
  const w2 = await st2.post('/api/me/weekly-tests/1/warn', { reason: 'screenshot' });
  const w3 = await st2.post('/api/me/weekly-tests/1/warn', { reason: 'blur' });
  ok('warnings persist and cap at 3', w1.j.warnings === 1 && w2.j.warnings === 2 && w3.j.warnings === 3);
  const fullW1 = (await ai.get('/api/staff/weekly-tests/1')).j.questions;
  const bankAns = Object.fromEntries(fullW1.map((q) => [q.id, q.answer]));
  const ansMap = Object.fromEntries(wStart.j.questions.slice(0, 5).map((q) => [q.id, bankAns[q.id]])); // only questions that were actually served (45 of 46 are picked at random)
  const xpBefore = (await st2.get('/api/me/progress')).j.xp;
  const wSub = await st2.post('/api/me/weekly-tests/1/submit', { answers: ansMap, warnings: 3, reason: '3 warnings' });
  ok('weekly test awards XP per correct question and blocks retake', wSub.s === 200 && wSub.j.score === 5 && wSub.j.xpAwarded === 50 && wSub.j.progress.xp === xpBefore + 50 && (await st2.post('/api/me/weekly-tests/1/submit', { answers: {} })).s === 400, wSub.j);

  // ---- teams, team leader powers & member task proposals ----
  const tmLead = await st2.get('/api/me/team');
  const leadView = await pres.get('/api/me/team');
  ok('team seeded with Team Lead, members & Week 1 project',
    leadView.s === 200 && leadView.j.team.name === 'Team Alpha' && leadView.j.team.isLeader === true &&
    tmLead.j.team.leaderName === 'Manoj Kumar V' && tmLead.j.team.isLeader === false &&
    tmLead.j.members.length === 4 && tmLead.j.projects.length === 1);
  const projId = tmLead.j.projects[0].id;
  ok('non-leader member blocked from submitting team repo (403)',
    (await st2.post(`/api/me/team/projects/${projId}/submit`, { repo_url: 'https://github.com/org/repo' })).s === 403);
  ok('non-leader member blocked from directly assigning team task (403)',
    (await st2.post('/api/me/team/tasks', { title: 'Sneaky assign' })).s === 403);
  ok('Team Leader submits GitHub repo link and staff reviews it',
    (await pres.post(`/api/me/team/projects/${projId}/submit`, { repo_url: 'https://github.com/blh/team-alpha-w1', notes: 'Clean PR' })).s === 200 &&
    (await ad.post(`/api/staff/team-projects/${projId}/review`, { status: 'approved', feedback: 'Solid weekly repo' })).s === 200);
  const lt = await pres.post('/api/me/team/tasks', { title: 'Draft architecture doc', priority: 'high', assignees: [st2.login.j.user.id] });
  ok('Team Leader assigns task and assignee updates status',
    lt.s === 200 && (await st2.patch(`/api/me/team/tasks/${lt.j.id}/status`, { status: 'doing' })).s === 200 &&
    (await st2.patch(`/api/me/team/tasks/${lt.j.id}/status`, { status: 'done' })).s === 200);
  const prop = await st2.post('/api/me/team/proposals', { title: 'Add unit tests for classifier', description: 'Cover edge cases', priority: 'medium' });
  const betaView = await st.get('/api/me/team');
  ok('member task proposal visible to all teammates in team, isolated from other teams',
    prop.s === 200 &&
    (await vp.get('/api/me/team')).j.tasks.some((x) => x.id === prop.j.id && x.kind === 'proposal') &&
    (await pres.get('/api/me/team')).j.tasks.some((x) => x.id === prop.j.id) &&
    !betaView.j.tasks.some((x) => x.id === prop.j.id));
  ok('only Team Leader can accept or decline team proposals',
    (await st2.post(`/api/me/team/tasks/${prop.j.id}/decide`, { decision: 'accept' })).s === 403 &&
    (await pres.post(`/api/me/team/tasks/${prop.j.id}/decide`, { decision: 'accept', assignees: [st2.login.j.user.id] })).s === 200 &&
    (await vp.get('/api/me/team')).j.tasks.find((x) => x.id === prop.j.id).kind === 'assigned');
  const tImp = await ad.post('/api/admin/users/import', {
    csv: 'name,usn,department,role,shift,team,team_lead\nM1,1VK99T1001,CSE,student,A,Team Gamma,yes\nM2,1VK99T1002,CSE,student,A,Team Gamma,no\nM3,1VK99T1003,CSE,student,A,Team Gamma,\nM4,1VK99T1004,CSE,student,B,Team Gamma,\nM5,1VK99T1005,CSE,student,B,Team Gamma,\nM6,1VK99T1006,CSE,student,B,Team Gamma,'
  });
  const gamma = (await ad.get('/api/staff/teams')).j.teams.find((x) => x.name === 'Team Gamma');
  ok('CSV import creates 6-member team with Team Leader',
    tImp.j.created.length === 6 && gamma && gamma.members.length === 6 && gamma.leader_name === 'M1');

  // ---- attendance calendar starts at start_date week ----
  await ad.put('/api/admin/settings', { start_date: '2026-11-30' });
  ok('bootstrap exposes startWeek from start_date', (await ad.get('/api/bootstrap')).j.startWeek === '2026-11-30');
  ok('attendance defaults to startWeek when today is before start_date', (await st.get('/api/me/attendance')).j.weekStart === '2026-11-30' && (await ops.get('/api/staff/attendance')).j.weekStart === '2026-11-30');
  ok('cannot plan attendance before start_date week', (await st.put('/api/me/attendance', { weekStart: '2026-11-16', plan: plan2 })).s === 400);
});

if (!NEON) {
// ====================== PRODUCTION-MODE SUITE ======================
await withServer({ NODE_ENV: 'production', ADMIN_EMAIL: 'boss@college.edu', ADMIN_PASSWORD: 'a-long-first-pass', COOKIE_SECURE: '1', SEED_DEMO: '' }, async ({ B, dir }) => {
  ok('health check', (await (await fetch(B + '/healthz')).json()).ok === true);
  ok('demo logins hidden in production', (await (await fetch(B + '/api/public')).json()).demo === false);
  ok('demo accounts not created', (await client(B, 'admin@blh.local', 'Admin@123')).login.s === 401);
  const ad = await client(B, 'boss@college.edu', 'a-long-first-pass'); ok('first admin can sign in', ad.login.s === 200, ad.login);
  const sc = (await fetch(B + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'boss@college.edu', password: 'a-long-first-pass' }) })).headers.get('set-cookie');
  ok('session cookie is HttpOnly + Secure + SameSite', /HttpOnly/.test(sc) && /Secure/.test(sc) && /SameSite=Lax/.test(sc), sc);
  const h = (await fetch(B + '/')).headers;
  ok('security headers present', /default-src 'self'/.test(h.get('content-security-policy')) && /max-age=/.test(h.get('strict-transport-security')) && h.get('x-frame-options') === 'DENY' && /geolocation=\(self\)/.test(h.get('permissions-policy')));
  ok('responses are compressed', (await fetch(B + '/api/plan', { headers: { 'accept-encoding': 'gzip' } })).headers.get('content-encoding') === 'gzip');
  ok('only the admin exists', (await ad.get('/api/admin/users')).j.length === 1);
  ok('non-JSON writes rejected', (await fetch(B + '/api/login', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' })).status === 415);
  const nu = await ad.post('/api/admin/users', { name: 'Prod Student', usn: '1VK99CS999', department: 'CSE', role: 'student' }); ok('production: new accounts must change the starter password', nu.s === 200 && (await client(B, '1VK99CS999', nu.j.password)).login.j.user.mustChangePw === true, nu);
  let limited = 0; for (let i = 0; i < 35; i++) if ((await fetch(B + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'a@b.co', password: 'x' }) })).status === 429) limited++;
  ok('sign-in is rate limited', limited > 0, limited);
});
await withServer({ NODE_ENV: 'production', ADMIN_EMAIL: '' }, async () => {}).then(() => ok('production refuses to start without ADMIN_EMAIL', false), () => ok('production refuses to start without ADMIN_EMAIL', true));

}
// ====================== TIMEZONE ======================
setClock(() => new Date('2026-03-10T20:00:00Z'));  // 01:30 IST on the 11th
ok('calendar day is IST, not UTC (20:00Z -> next day)', localDate() === '2026-03-11', localDate());
setClock(() => new Date('2026-03-10T18:29:00Z')); ok('18:29Z is still the 10th in IST', localDate() === '2026-03-10', localDate());
setClock(() => new Date('2026-03-10T18:31:00Z')); ok('18:31Z is the 11th in IST', localDate() === '2026-03-11', localDate());
setClock();

console.log(fails ? `\n${fails} FAILED, ${passes} passed` : `\nALL ${passes} CHECKS PASSED`);
process.exit(fails ? 1 : 0);
