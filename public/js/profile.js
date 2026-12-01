import { api } from './api.js';
import { h, toast, mount, chip, avatar, bar, isMuted, setMuted, beep, icon } from './ui.js';
import { S, loadProgress } from './state.js';


function badgeList(p) {
  const w = (n) => p.completed.filter((d) => d <= n && d > n - 7).length;
  return [
    ['🌱', 'First steps', 'Complete Day 1', p.completed.includes(1)], ['🔥', '3-day streak', 'Streak of 3', p.streak >= 3], ['🔥', '7-day streak', 'Streak of 7', p.streak >= 7], ['🌋', '14-day streak', 'Streak of 14', p.streak >= 14],
    ['📈', 'Week 1', 'Finish week 1', w(7) === 7], ['🏆', 'Demo hero', 'Finish a demo day', [7, 14, 21, 28, 35, 42].some((d) => p.completed.includes(d))],
    ['🏫', 'Lab regular', '3 days at the lab', p.labDays >= 3], ['🏠', 'Remote pro', '3 remote days', p.remoteDays >= 3], ['⚡', '500 XP', 'Earn 500 XP', p.xp >= 500], ['💎', '2,000 XP', 'Earn 2,000 XP', p.xp >= 2000],
    ['🧩', 'Quiz whiz', 'Take a daily quiz', Object.values(p.days).some((d) => d.quiz)], ['🎓', 'Graduate', 'Finish all 45 days', p.finished]
  ];
}

export async function profileView() {
  const root = h('div', { class: 'main' });
  const me = S.me, learner = me.isLearner;
  const p = learner ? await loadProgress(true) : null;
  const meta = S.boot.meta;
  const cur = h('input', { class: 'in', type: 'password', autocomplete: 'current-password', placeholder: 'Current password' }), nw = h('input', { class: 'in', type: 'password', autocomplete: 'new-password', placeholder: 'New password (8+ characters)' });
  const emailIn = h('input', { class: 'in', type: 'email', value: me.email || '', placeholder: 'you@example.com' });
  mount(root, h('div', { class: 'stack-l' },
    h('div', { class: 'card center stack-s', style: { alignItems: 'center' } }, avatar(me, 'lg'), h('h1', null, me.name), h('div', { class: 'muted small' }, me.email), h('div', null, chip(me.role === 'admin' ? 'Super Admin' : me.role === 'council' ? (me.councilTitle || 'Council') : 'CoE Student', 'green'), me.shift ? ' ' : null, me.shift ? chip(meta.shifts[me.shift]) : null)),
    me.role !== 'student' && me.isLearner ? h('div', { class: 'card tap rowf', role: 'button', tabIndex: 0, onclick: () => S.switchMode(), onkeydown: (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), S.switchMode()) }, h('span', { style: { fontSize: '24px' } }, '🔁'), h('div', { class: 'grow' }, h('b', null, S.mode === 'staff' ? 'Switch to learner view' : 'Switch to council view'), h('div', { class: 'small muted' }, S.mode === 'staff' ? 'Do your own 45-day program' : 'Go back to council dashboard & workspace')), icon('fwd')) : null,
    learner ? h('div', { class: 'grid3' }, [['⚡', p.xp, 'Total XP'], ['🔥', p.streak, 'Day streak'], ['🏅', p.level, 'Level']].map(([e, n, l]) => h('div', { class: 'card center' }, h('div', { style: { fontSize: '26px' } }, e), h('div', { style: { fontSize: '26px', fontWeight: 900 } }, n), h('div', { class: 'small muted' }, l)))) : null,
    learner ? h('div', { class: 'card stack-s' }, h('div', { class: 'rowf between' }, h('b', null, `Level ${p.level}`), h('span', { class: 'small muted' }, `${p.xp - p.levelFloor} / ${p.levelNext - p.levelFloor} XP`)), bar(((p.xp - p.levelFloor) / (p.levelNext - p.levelFloor)) * 100)) : null,
    learner ? h('div', { class: 'stack' }, h('h2', null, '🏅 Badges'), h('div', { class: 'grid3', style: { gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))' } }, badgeList(p).map(([e, t, d, ok]) => h('div', { class: 'badge' + (ok ? '' : ' lock'), title: d }, h('div', { class: 'e' }, e), h('b', null, t), h('div', { class: 'tiny muted' }, d))))) : null,
    h('div', { class: 'card stack' }, h('h3', null, 'Sound'),
      h('label', { class: 'rowf' }, h('input', { type: 'checkbox', checked: !isMuted(), style: { width: '20px', height: '20px' }, onchange: (e) => { setMuted(!e.target.checked); if (e.target.checked) beep('ok'); } }), 'Sound effects')),
    h('div', { class: 'card stack' }, h('h3', null, 'Contact email'), h('p', { class: 'small muted' }, me.usn ? `You sign in with your USN (${me.usn}). Add an email so the council can reach you.` : 'Used to reach you.'), emailIn,
      h('div', null, h('button', { class: 'btn white sm', onclick: async () => { try { const u = await api.patch('/api/me', { email: emailIn.value }); S.me.email = u.email; toast('Email saved', 'ok'); } catch (e) { toast(e.message, 'err'); } } }, 'Save email'))),
    h('div', { class: 'card stack' }, h('h3', null, 'Change password'), cur, nw, h('button', { class: 'btn blue', onclick: async () => { try { await api.post('/api/me/password', { current: cur.value, next: nw.value }); cur.value = nw.value = ''; toast('Password updated 🔒', 'ok'); } catch (e) { toast(e.message, 'err'); } } }, 'Update password')),
    learner ? guide(meta) : null,
    h('button', { class: 'btn white danger block', onclick: () => S.logout() }, 'Sign out')));
  return root;
}

function guide(meta) {
  return h('div', { class: 'stack' }, h('h2', null, '📘 Program guide'), h('div', { class: 'card tint-green' }, h('b', null, 'Goal: '), meta.goal),
    h('div', { class: 'card stack-s' }, h('h3', null, '🕘 Daily schedule (6 hours)'), meta.schedule.map((s) => h('div', { class: 'rowf', style: { alignItems: 'flex-start' } }, h('span', { style: { fontSize: '22px' } }, s.icon), h('div', { class: 'grow' }, h('b', null, s.block), h('span', { class: 'tiny muted' }, ` · ${s.time} · ${s.dur}`), h('div', { class: 'small muted' }, s.what))))),
    h('div', { class: 'card stack-s' }, h('h3', null, '📜 Rules'), h('ol', { style: { margin: 0, paddingLeft: '20px' } }, meta.rules.map((r) => h('li', { class: 'small', style: { marginBottom: '6px' } }, r)))),
    h('div', { class: 'card stack-s' }, h('h3', null, '🗓 Weekly projects'), meta.weeks.map((w) => h('div', { class: 'small' }, h('b', null, `${w.emoji} Week ${w.week} (days ${w.days}): `), w.build))),
    h('div', { class: 'card stack-s' }, h('h3', null, '🔗 Useful links'), meta.links.map((l) => h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, l.name))));
}
