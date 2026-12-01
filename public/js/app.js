import { api, setUnauthedHandler } from './api.js';
import { h, $, mount, toast, modal, clear, icon, num, logoVit, logoBlh, fmtDateTime } from './ui.js';
import { S, loadProgress, isAdmin } from './state.js';
import { learnerRoutes } from './learner.js';
import { staffRoutes } from './staff.js';
import { adminRoutes } from './admin.js';
import { profileView } from './profile.js';
import { workspaceRoutes } from './workspace.js';
import { weeklyRoutes, canSeeWt } from './weekly.js';
import { teamRoutes, staffTeamRoutes } from './team.js';

const app = $('#app');
const routes = [...learnerRoutes, ...teamRoutes, ...staffRoutes, ...staffTeamRoutes, ...workspaceRoutes, ...weeklyRoutes, ...adminRoutes, { path: '/me', render: profileView, learner: false }];

// ---------- navigation model ----------
const inStaffMode = () => S.me.role !== 'student' && S.mode === 'staff';
function navItems() {
  if (!inStaffMode()) return [
    { to: '/learn', ic: '🗺️', label: 'Learn', match: /^\/(learn|day)/ }, { to: '/attendance', ic: '📍', label: 'Attend' },
    { to: '/tasks', ic: '🎯', label: 'Quests', badge: S.badges.openTasks }, { to: '/ranks', ic: '🏆', label: 'Ranks' },
    ...(S.me.role === 'student' ? [{ to: '/team', ic: '👥', label: 'Team' }] : []), // council members run the program and are not in teams
    { to: '/me', ic: '🙂', label: 'Me' }];
  const items = [
    { to: '/s', ic: '🏠', label: 'Home', match: /^\/s$|^\/s\/student/ }, { to: '/s/workspace', ic: '🗂️', label: 'Workspace', badge: S.badges.workspace, match: /^\/s\/workspace/ },
    { to: '/s/tasks', ic: '🎯', label: 'Tasks' }, { to: '/s/reports', ic: '📝', label: 'Proposals', badge: S.badges.reports, match: /^\/s\/(reports|dept-tasks)/ },
    { to: '/s/reviews', ic: '✅', label: 'Reviews', badge: S.badges.reviews }];
  const desk = [{ to: '/s/attendance', ic: '📍', label: 'Attendance' }, { to: '/s/teams', ic: '🤝', label: 'Teams' }, { to: '/s/quizzes', ic: '🧩', label: 'Quiz bank' }];
  if (canSeeWt()) desk.push({ to: '/s/weekly-tests', ic: '📝', label: 'Weekly tests', badge: S.badges.weeklyTests });
  desk.push({ to: '/s/council', ic: '🏛️', label: 'Council' });
  if (isAdmin()) desk.push({ to: '/s/people', ic: '👥', label: 'People' }, { to: '/s/settings', ic: '⚙️', label: 'Settings' });
  return { items, desk };
}

function renderChrome(path) {
  const staffMode = inStaffMode();
  const nav = navItems();
  const main = staffMode ? [...nav.items, ...nav.desk] : nav;
  const mobile = staffMode ? [...nav.items, { to: '/s/more', ic: '⋯', label: 'More', match: /^\/s\/(more|attendance|teams|council|people|settings|quizzes|weekly-tests)|^\/me/ }] : nav;
  const isOn = (i) => (i.match ? i.match.test(path) : path === i.to || path.startsWith(i.to + '/'));
  const link = (i) => h('a', { href: '#' + i.to, class: isOn(i) ? 'on' : '', 'aria-current': isOn(i) ? 'page' : null },
    h('span', { class: 'ic' }, i.ic === '⋯' ? icon('dots') : i.ic), h('span', null, i.label), i.badge ? h('span', { class: 'dot' }, i.badge > 99 ? '99+' : i.badge) : null);
  const side = h('aside', { class: 'side' },
    h('div', { class: 'brandbox' }, h('div', { class: 'row' }, logoVit(), logoBlh()), h('div', { class: 'prog-name' }, '45-Day AI Builder Program')),
    ...main.map(link),
    h('div', { class: 'sp' }),
    S.me.role !== 'student' && S.me.isLearner ? h('a', { href: '#', onclick: (e) => { e.preventDefault(); switchMode(); } }, h('span', { class: 'ic' }, '🔁'), h('span', null, S.mode === 'staff' ? 'Learner view' : 'Council view')) : null,
    link({ to: '/me', ic: '🙂', label: S.me.name.split(' ')[0] }));
  const bottom = h('nav', { class: 'nav', 'aria-label': 'Main' }, ...mobile.map(link));
  return { side, bottom };
}

export function renderTop() {
  const t = $('#topstats'); if (!t || !S.me) return;
  clear(t);
  const learnerView = S.me.role === 'student' || S.mode === 'learner';
  if (learnerView) {
    if (S.progress) {
      const p = S.progress;
      t.append(h('span', { class: 'stat', title: 'Day streak' }, icon('flame'), num(p.streak)), h('span', { class: 'stat', title: 'Total XP' }, icon('bolt'), num(p.xp)), h('span', { class: 'stat stat-lv', title: 'Level' }, icon('medal'), 'Lv ', num(p.level)));
    }
    if (S.me.role !== 'student' && S.me.isLearner) {
      t.append(h('button', { type: 'button', class: 'btn white sm mob-only', style: { minHeight: '32px', padding: '4px 10px', fontSize: '12px', borderRadius: '999px', whiteSpace: 'nowrap' }, onclick: switchMode, 'aria-label': 'Switch to council view' }, '🔁 Council'));
    }
  } else t.append(h('span', { class: 'chip' }, isAdmin() ? 'Super Admin' : (S.me.councilTitle || 'Council')));
}
S.renderTop = renderTop;

// ---------- notifications ----------
S.unread = 0;
function bellButton() {
  return h('button', { class: 'iconbtn bell', id: 'bell', 'aria-label': `Notifications${S.unread ? ` (${S.unread} unread)` : ''}`, onclick: openInbox }, icon('bell'), S.unread ? h('span', { class: 'bdot' }, S.unread > 9 ? '9+' : S.unread) : null);
}
const paintBell = () => $('#bell')?.replaceWith(bellButton());
async function openInbox() {
  let data; try { data = await api.get('/api/notifications'); } catch (e) { return toast(e.message, 'err'); }
  modal((close) => h('div', { class: 'stack' }, h('div', { class: 'rowf between' }, h('h2', null, 'Notifications'), data.items.length ? h('button', { class: 'btn ghost sm', onclick: async () => { await api.post('/api/notifications/read', {}); S.unread = 0; paintBell(); close(); } }, 'Mark all read') : null),
    data.items.length ? data.items.map((n) => h('button', { class: 'card tap stack-s', style: { textAlign: 'left', width: '100%', background: n.read ? 'var(--bg)' : 'var(--soft)' }, onclick: async () => { await api.post('/api/notifications/read', { id: n.id }).catch(() => {}); close(); S.unread = Math.max(0, S.unread - (n.read ? 0 : 1)); paintBell(); if (n.link) location.hash = n.link; } },
      h('div', { class: 'rowf between' }, h('b', { class: 'small' }, n.title), n.read ? null : h('span', { class: 'chip green' }, 'new')), n.body ? h('div', { class: 'small muted' }, n.body) : null, h('div', { class: 'tiny muted' }, fmtDateTime(n.created_at))))
      : h('div', { class: 'empty' }, h('div', { class: 'big' }, icon('bell')), h('p', null, 'You are all caught up.'))), { big: false });
}

export function switchMode() {
  S.mode = S.mode === 'staff' ? 'learner' : 'staff';
  try { localStorage.setItem('mode', S.mode); } catch {}
  location.hash = S.mode === 'staff' ? '/s' : '/learn';
  render();
}
S.switchMode = switchMode;

// ---------- router ----------
function match(path) {
  for (const r of routes) {
    const keys = [];
    const re = new RegExp('^' + r.path.replace(/:([a-z]+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    const m = re.exec(path);
    if (m) return { r, params: Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return null;
}
let renderToken = 0;
async function render() {
  if (!S.me) return;
  const path = location.hash.slice(1) || '';
  const staffMode = inStaffMode();
  if (!path || path === '/') { location.replace('#' + (staffMode ? '/s' : '/learn')); return; }
  const m = match(path);
  const allowed = m && (!m.r.admin || isAdmin()) && (m.r.staff ? S.me.role !== 'student' : true) && (m.r.learner ? S.me.isLearner : true) && (!m.r.studentOnly || S.me.role === 'student') && (!m.r.wtOnly || canSeeWt());
  if (!allowed) { location.replace('#' + (staffMode ? '/s' : '/learn')); return; }
  if (S.me.role !== 'student' && S.me.isLearner) { const want = m.r.learner ? 'learner' : m.r.staff ? 'staff' : S.mode; if (want !== S.mode) { S.mode = want; try { localStorage.setItem('mode', want); } catch {} } }
  const tok = ++renderToken;
  const { side, bottom } = renderChrome(path);
  const view = h('div', { id: 'view' }, h('div', { class: 'main' }, h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' })));
  mount(app,
    h('header', { class: 'topbar' }, h('div', { class: 'brand' }, logoVit(), h('span', { class: 'sep' }), logoBlh()), h('div', { class: 'rowf', id: 'topstats', style: { gap: '16px' } }), bellButton()),
    side, h('div', { class: 'shellbody' }, view), bottom);
  renderTop();
  window.scrollTo(0, 0);
  try {
    if (S.me.isLearner && (S.me.role === 'student' || S.mode === 'learner')) await loadProgress(true).then(() => renderTop());
    const node = await m.r.render(m.params);
    if (tok !== renderToken) return;
    mount(view, node);
    document.title = (m.r.title || 'BLH CoE') + ' · BLH CoE';
  } catch (e) {
    if (tok !== renderToken) return;
    mount(view, h('div', { class: 'main' }, h('div', { class: 'card empty' }, h('h3', null, 'That did not load'), h('p', null, e.message),
      h('div', { style: { marginTop: '14px' } }, h('button', { class: 'btn', onclick: render }, 'Try again')))));
  }
  refreshBadges();
}
S.rerender = render;

async function refreshBadges() {
  try {
    const b = {};
    if (S.me.role !== 'student') {
      const o = await api.get('/api/staff/overview');
      b.reviews = o.pending.builds + o.pending.tasks + (o.pending.teamProjects || 0); b.reports = isAdmin() ? o.pending.reports : 0; b.workspace = o.pending.deptTasks || 0; b.weeklyTests = o.pending.weeklyTests || 0;
    }
    if (S.me.isLearner) b.openTasks = (await api.get('/api/me/tasks')).filter((t) => t.status === 'todo' || t.status === 'rework').length;
    const changed = JSON.stringify(b) !== JSON.stringify(S.badges);
    S.badges = b;
    try { const n = await api.get('/api/notifications'); if (n.unread !== S.unread) { S.unread = n.unread; paintBell(); } } catch {}
    if (changed && S.me) { const { side, bottom } = renderChrome(location.hash.slice(1)); $('.side')?.replaceWith(side); $('.nav')?.replaceWith(bottom); }
  } catch {}
}
S.refreshBadges = refreshBadges;

// password box with a show/hide eye button
function pwBox(input) {
  const label = (show) => (show ? 'Hide password' : 'Show password');
  const btn = h('button', { type: 'button', class: 'btn ghost sm', 'aria-label': label(false), title: label(false), style: { position: 'absolute', right: '4px', top: '50%', transform: 'translateY(-50%)', minHeight: '36px', width: '40px', padding: '0' } }, icon('eye'));
  btn.onclick = () => {
    const show = input.type === 'password'; input.type = show ? 'text' : 'password';
    btn.replaceChildren(icon(show ? 'eyeoff' : 'eye')); btn.setAttribute('aria-label', label(show)); btn.title = label(show);
  };
  input.style.paddingRight = '48px';
  return h('div', { style: { position: 'relative' } }, input, btn);
}

// ---------- login ----------
async function loginView() {
  const pub = await api.get('/api/public').catch(() => ({ demo: false }));
  const email = h('input', { class: 'in', type: 'text', placeholder: '1VK23CS001 or your email', autocomplete: 'username', autocapitalize: 'characters', spellcheck: false, required: true });
  const pw = h('input', { class: 'in', type: 'password', placeholder: 'Password', autocomplete: 'current-password', required: true });
  const err = h('div', { class: 'chip red hide', role: 'alert' });
  const btn = h('button', { class: 'btn block', type: 'submit' }, 'Sign in');
  const contactsBox = h('div', { class: 'card tint-blue small stack-s hide' }, h('b', null, 'Lost your password?'), h('div', null, 'Ask one of these people to reset it. You will get a temporary password and be asked to choose your own.'),
    ...(pub.contacts || []).map((c) => h('div', null, '• ', h('b', null, c.name), h('span', { class: 'muted' }, ' · ' + c.title))), h('div', { class: 'muted' }, 'Any Student Council member can also reset a student password.'));
  const forgot = h('div', { class: 'stack-s' }, h('button', { type: 'button', class: 'btn ghost sm', style: { alignSelf: 'flex-start', padding: '0 2px', minHeight: '28px' }, onclick: () => contactsBox.classList.toggle('hide') }, 'Forgot or lost your password?'), contactsBox);
  const form = h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault(); btn.disabled = true; err.classList.add('hide');
    try { await api.post('/api/login', { login: email.value, password: pw.value }); await start(); }
    catch (x) { err.textContent = x.message; err.classList.remove('hide'); btn.disabled = false; }
  } }, h('label', { class: 'f' }, 'USN or email', email), h('label', { class: 'f' }, 'Password', pwBox(pw)), forgot, err, btn);
  // first-time setup: the person enters their USN and chooses their own password
  const usnIn = h('input', { class: 'in', type: 'text', placeholder: '1VK23CS001', autocomplete: 'username', autocapitalize: 'characters', spellcheck: false, required: true });
  const np = h('input', { class: 'in', type: 'password', placeholder: 'At least 8 characters', autocomplete: 'new-password', required: true, minlength: 8 });
  const np2 = h('input', { class: 'in', type: 'password', placeholder: 'Type it again', autocomplete: 'new-password', required: true });
  const cerr = h('div', { class: 'chip red hide', role: 'alert' });
  const cbtn = h('button', { class: 'btn block', type: 'submit' }, 'Set password and sign in');
  const claimForm = h('form', { class: 'stack hide', onsubmit: async (e) => {
    e.preventDefault(); cerr.classList.add('hide');
    if (np.value !== np2.value) { cerr.textContent = 'The two passwords do not match'; cerr.classList.remove('hide'); return; }
    cbtn.disabled = true;
    try { await api.post('/api/claim', { usn: usnIn.value, password: np.value }); await start(); }
    catch (x) { cerr.textContent = x.message; cerr.classList.remove('hide'); cbtn.disabled = false; }
  } }, h('label', { class: 'f' }, 'Your USN', usnIn), h('label', { class: 'f' }, 'Choose a password', pwBox(np)), h('label', { class: 'f' }, 'Confirm password', pwBox(np2)), cerr, cbtn);
  const toggle = h('button', { type: 'button', class: 'btn ghost sm', style: { alignSelf: 'flex-start', padding: '0 2px', minHeight: '28px' }, onclick: () => {
    const showing = !claimForm.classList.contains('hide');
    claimForm.classList.toggle('hide', showing); form.classList.toggle('hide', !showing);
    toggle.textContent = showing ? 'First time here? Set up your account' : 'Already set up? Sign in';
  } }, 'First time here? Set up your account');
  mount(app, h('div', { class: 'login' },
    h('div', { class: 'panel' }, h('div', { class: 'up', style: { color: 'rgba(255,255,255,.6)' } }, 'Centre of Excellence'),
      h('div', null, h('h2', null, 'Build. Ship. Repeat.'), h('p', null, '45 days to go from fundamentals to shipping AI agents with Claude Code. Show up, learn, and prove it.')),
      h('div', { class: 'facts' }, h('div', null, h('b', null, '45'), h('span', null, 'Days')), h('div', null, h('b', null, '7'), h('span', null, 'Projects')), h('div', null, h('b', null, '6h'), h('span', null, 'Per day')))),
    h('div', { class: 'formside' }, h('div', { class: 'box' },
      h('div', { class: 'logos' }, logoVit(), h('span', { class: 'sep' }), logoBlh()),
      h('div', { class: 'stack-s' }, h('h1', null, '45-Day AI Builder Program'), h('p', { class: 'muted' }, 'Sign in to continue your journey.')),
      form, claimForm, toggle))));
}

function forcePasswordChange() {
  modal((close) => {
    const cur = h('input', { class: 'in', type: 'password', autocomplete: 'current-password' }), nw = h('input', { class: 'in', type: 'password', autocomplete: 'new-password', placeholder: 'At least 8 characters' });
    const err = h('div', { class: 'chip red hide' });
    return h('div', { class: 'stack' }, h('h2', null, 'Set your own password'), h('p', { class: 'muted' }, 'You are using a starter password. Choose a new one to keep your account safe.'),
      h('label', { class: 'f' }, 'Current password', cur), h('label', { class: 'f' }, 'New password', nw), err,
      h('button', { class: 'btn block', onclick: async () => {
        try { await api.post('/api/me/password', { current: cur.value, next: nw.value }); S.me.mustChangePw = false; close(); toast('Password updated', 'ok'); }
        catch (x) { err.textContent = x.message; err.classList.remove('hide'); }
      } }, 'Save password'));
  }, { dismiss: false });
}

export async function logout() { try { await api.post('/api/logout'); } catch {} S.me = null; S.progress = null; S.badges = {}; loginView(); }
S.logout = logout;

async function start() {
  const boot = await api.get('/api/bootstrap');
  Object.assign(S, { boot, me: boot.me });
  let saved = null; try { saved = localStorage.getItem('mode'); } catch {}
  S.mode = S.me.role === 'student' ? 'learner' : S.me.isLearner && saved === 'learner' ? 'learner' : 'staff';
  if (location.hash === '' || location.hash === '#/') location.hash = S.mode === 'staff' && S.me.role !== 'student' ? '/s' : '/learn';
  await render();
  if (S.me.mustChangePw) forcePasswordChange();
  if (!start.poll) start.poll = setInterval(() => { if (S.me) refreshBadges(); }, 60000);
}

setUnauthedHandler(() => { if (S.me) { S.me = null; toast('Your session expired. Please sign in again.', 'err'); loginView(); } });
window.addEventListener('hashchange', render);
(async () => { try { await start(); } catch { loginView(); } })();
