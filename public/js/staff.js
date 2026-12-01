import { api } from './api.js';
import { h, mount, toast, modal, confirmBox, promptBox, confetti, beep, icon, bar, chip, statusChip, dueChip, fmtDate, fmtDateTime, DOW, pct, linkOut, avatar, addDaysStr } from './ui.js';
import { S, isAdmin, go } from './state.js';
import { proposeDeptTaskModal } from './workspace.js';
import { canSeeWt } from './weekly.js';

const wide = (...k) => h('div', { class: 'main wide' }, ...k);
const head = (title, sub, ...actions) => h('div', { class: 'rowf between wrap' }, h('div', null, h('h1', null, title), sub && h('p', { class: 'muted small', style: { marginTop: '4px', maxWidth: '62ch' } }, sub)), h('div', { class: 'rowf wrap' }, ...actions));
const empty = (emoji, text) => h('div', { class: 'card empty' }, h('div', { class: 'big' }, emoji), h('p', null, text));
const isForwarder = () => !!S.me.canForward;
const fmtDist = (m) => (m == null ? '' : m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m');
async function resetStudent(u) {
  if (!(await confirmBox(`Reset password for ${u.name}?`, 'They get a new temporary password and must choose their own at sign-in. The old password stops working.', 'Reset'))) return;
  try {
    const r = await api.post(`/api/staff/students/${u.id}/reset`);
    modal((close) => h('div', { class: 'stack center' }, h('h2', null, 'New temporary password'), h('div', { class: 'small muted' }, `${u.name}${r.usn ? ' · ' + r.usn : ''}`),
      h('div', { class: 'big-code', style: { fontSize: '28px', letterSpacing: '.08em', userSelect: 'all' } }, r.password), h('p', { class: 'small muted' }, 'Give it to them privately. It is shown only once.'), h('button', { class: 'btn block', onclick: close }, 'Done')));
  } catch (e) { toast(e.message, 'err'); }
}
const mapUrl = (lat, lng) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;

// =============== DASHBOARD ===============
async function homeView() {
  const [o, mine] = await Promise.all([api.get('/api/staff/overview'), S.me.role === 'council' ? api.get('/api/staff/reports') : Promise.resolve([])]);
  const st = o.students, today = o.today, info = S.boot.roleInfo;
  const counts = { lab: st.filter((s) => s.today?.mode === 'lab').length, remote: st.filter((s) => s.today?.mode === 'remote').length, missing: st.filter((s) => !s.today).length };
  const avgDone = st.length ? Math.round(st.reduce((a, s) => a + s.completed, 0) / st.length * 10) / 10 : 0;
  const pend = (emoji, n, label, to) => h('a', { href: '#' + to, style: { textDecoration: 'none' } }, h('div', { class: 'card tap rowf', style: n ? { borderColor: 'var(--fg)' } : null }, h('span', { style: { fontSize: '26px' } }, emoji), h('div', null, h('div', { style: { fontSize: '26px', fontWeight: 650, lineHeight: 1, letterSpacing: '-.03em' } }, n), h('div', { class: 'small muted' }, label))));
  const my = mine.filter((r) => r.author_id === S.me.id);
  const cnt = (k) => my.filter((r) => r.status === k).length;
  const reportTile = isAdmin() ? pend('📝', o.pending.reports, 'Proposals awaiting your decision', '/s/reports') : isForwarder() ? pend('📝', o.pending.reports, 'Proposals awaiting your review', '/s/reports') : pend('📝', cnt('changes'), 'Proposals needing your changes', '/s/reports');
  return wide(h('div', { class: 'stack-l' },
    head(`Hello, ${S.me.name.split(' ')[0]}`, `${isAdmin() ? 'Super Admin' : S.me.councilTitle} · Program day ${o.expectedDay || 0} of ${o.totalDays}`,
      ...(isAdmin() ? [h('button', { class: 'btn sm', onclick: () => taskModal(st, [], () => go('/s/tasks')) }, '+ Task'), h('button', { class: 'btn white sm', onclick: () => milestoneModal(() => go('/s/tasks')) }, '+ Milestone')] : [h('a', { class: 'btn white sm', href: '#/s/workspace' }, 'Workspace'), h('a', { class: 'btn sm', href: '#/s/reports/new' }, '+ New proposal')])),
    info ? h('div', { class: 'card stack' }, h('div', { class: 'rowf between wrap' }, h('div', null, h('div', { class: 'up' }, 'Your role'), h('h3', { style: { marginTop: '2px' } }, S.me.councilTitle), h('div', { class: 'small muted' }, info.dept)), info.gate ? chip('Reviews council proposals', 'green') : chip('Proposes to the President')),
      h('ul', { style: { margin: 0, paddingLeft: '18px' } }, info.duties.map((d) => h('li', { class: 'small', style: { marginBottom: '3px' } }, d))), info.authority ? h('div', { class: 'small muted' }, info.authority) : null,
      S.me.role === 'council' ? h('div', { class: 'rowf wrap', style: { gap: '6px', borderTop: '1px solid var(--line)', paddingTop: '10px' } }, h('span', { class: 'tiny muted' }, 'Your proposals'), chip(`${cnt("draft")} draft${cnt("draft") === 1 ? "" : "s"}`), chip(`${cnt('submitted')} with President`), chip(`${cnt('forwarded')} with Super Admin`), chip(`${cnt('approved')} approved`, cnt('approved') ? 'green' : ''), cnt('changes') ? chip(`${cnt('changes')} need changes`, 'orange') : null) : null) : null,
    h('div', { class: 'grid3' }, pend('🛠️', o.pending.builds, 'Daily builds to review', '/s/reviews'), pend('🎯', o.pending.tasks, 'Quest submissions to review', '/s/reviews'), reportTile),
    h('div', { class: 'grid2' },
      h('div', { class: 'card stack' }, h('div', { class: 'rowf between' }, h('h3', null, '📍 Today at a glance'), chip(today)),
        h('div', { class: 'grid3' }, [['🏫', counts.lab, 'At Lab'], ['🏠', counts.remote, 'Remote'], ['⏳', counts.missing, 'Not checked in']].map(([e, n, l]) => h('div', { class: 'center' }, h('div', { style: { fontSize: '24px' } }, e), h('div', { style: { fontSize: '26px', fontWeight: 650 } }, n), h('div', { class: 'tiny muted' }, l)))),
        h('a', { href: '#/s/attendance' }, 'Open attendance board →')),
      h('div', { class: 'card green stack-s center' }, h('div', { class: 'up', style: { color: 'rgba(255,255,255,.6)' } }, "Today's CoE Lab code"), h('div', { class: 'big-code' }, o.labCode), h('div', { class: 'small', style: { opacity: .8 } }, 'Tell students physically at the lab. It changes every day.'))),
    h('div', { class: 'stack' }, h('div', { class: 'rowf between wrap' }, h('h2', null, `Cohort (${st.length})`), h('div', { class: 'rowf' }, chip(`avg ${avgDone} days done`, 'green'), h('a', { class: 'btn white sm', href: '/api/staff/export.csv' }, '⬇ CSV'))),
      st.length ? st.map((s) => h('div', { class: 'card tap', onclick: () => go('/s/student/' + s.id), role: 'link', tabIndex: 0, onkeydown: (e) => e.key === 'Enter' && go('/s/student/' + s.id) }, h('div', { class: 'rowf' }, avatar(s), h('div', { class: 'grow stack-s' },
        h('div', { class: 'rowf between wrap' }, h('b', null, s.name, ' ', s.shift ? chip('Shift ' + s.shift) : null, s.usn ? h('span', { class: 'tiny muted' }, '  ' + s.usn) : null), h('div', { class: 'rowf wrap', style: { gap: '6px' } }, s.behind > 0 ? chip(`${s.behind} behind`, 'orange') : chip('on track', 'green'), s.today ? chip(s.today.mode === 'lab' ? '🏫 Lab' : '🏠 Remote') : chip(s.plannedToday ? `⏳ planned ${s.plannedToday}` : '— no plan'))),
        bar(pct(s.completed, o.totalDays), 'thin'), h('div', { class: 'rowf wrap tiny muted', style: { gap: '12px' } }, h('span', null, `Day ${s.currentDay}/${o.totalDays}`), h('span', null, `🔥 ${s.streak}`), h('span', null, `⚡ ${s.xp} XP · Lv ${s.level}`), h('span', null, `🎯 ${s.openTasks} open`), s.lastActive ? h('span', null, 'last active ' + fmtDate(s.lastActive)) : h('span', null, 'not started')))))) : empty('🎓', 'No students yet. The Super Admin can add them under People.'))));
}

// =============== STUDENT DETAIL ===============
async function studentView({ id }) {
  const d = await api.get('/api/staff/students/' + id); const s = d.snapshot;
  return wide(h('div', { class: 'stack-l' },
    h('div', { class: 'rowf' }, h('a', { class: 'iconbtn', href: '#/s', 'aria-label': 'Back' }, icon('back')), avatar(d.user, 'lg'), h('div', null, h('h1', null, d.user.name), h('p', { class: 'muted small' }, [d.user.usn, d.user.department, d.user.email].filter(Boolean).join(' · '), d.user.shift ? ' · Shift ' + d.user.shift : ''))),
    d.user.role === 'student' ? h('div', null, h('button', { class: 'btn white sm', onclick: () => resetStudent(d.user) }, 'Reset password')) : null,
    h('div', { class: 'grid3' }, [['⚡', s.xp + ' XP', `Level ${s.level}`], ['🔥', s.streak + ' days', 'streak'], ['✅', s.completed.length + '/45', 'days complete']].map(([e, a, b]) => h('div', { class: 'card' }, h('div', { style: { fontSize: '22px' } }, e), h('div', { style: { fontSize: '22px', fontWeight: 650 } }, a), h('div', { class: 'small muted' }, b)))),
    h('div', { class: 'card stack-s' }, h('h3', null, '45-day map'), h('div', { class: 'daygrid' }, Array.from({ length: 45 }, (_, i) => h('i', { class: (s.days[i + 1].complete ? 'd ' : '') + (i + 1 === s.currentDay && !s.finished ? 'c' : ''), title: `Day ${i + 1}: ${s.days[i + 1].done}/${s.days[i + 1].total} videos, build ${s.days[i + 1].build || 'none'}` }, i + 1))), h('div', { class: 'tiny muted' }, `Filled = complete · ringed = current day · 🏫 ${s.labDays} lab days · 🏠 ${s.remoteDays} remote days`)),
    h('div', { class: 'grid2' },
      h('div', { class: 'card stack-s' }, h('h3', null, '🎯 Quests'), d.tasks.length ? d.tasks.map((t) => h('div', { class: 'rowf between' }, h('span', { class: 'small' }, t.title), statusChip(t.status))) : h('p', { class: 'muted small' }, 'None assigned')),
      h('div', { class: 'card stack-s' }, h('h3', null, '📍 Recent check-ins'), d.checkins.length ? d.checkins.slice(0, 10).map((c) => h('div', { class: 'rowf between wrap small', style: { gap: '6px' } }, h('span', null, fmtDate(c.date), ' ', c.mode === 'lab' ? '🏫 Lab' : '🏠 Remote', c.distance_m != null ? h('span', { class: 'muted' }, ' · ' + fmtDist(c.distance_m) + ' from lab') : null),
        h('span', { class: 'rowf', style: { gap: '6px' } }, c.lat != null ? h('a', { class: 'tiny', href: mapUrl(c.lat, c.lng), target: '_blank', rel: 'noopener noreferrer' }, 'map') : null, c.off_plan ? chip('off plan', 'orange') : null))) : h('p', { class: 'muted small' }, 'No check-ins yet'))),
    d.takeaways?.length ? h('div', { class: 'card stack-s' }, h('h3', null, 'Written reflections'), d.takeaways.map((t) => h('div', { class: 'stack-s', style: { borderTop: '1px solid var(--line)', paddingTop: '8px' } }, h('div', { class: 'tiny muted' }, `Day ${t.day} · ${t.title || ''}`), h('p', { class: 'small review-text' }, t.text)))) : null,
    h('div', { class: 'card stack-s' }, h('h3', null, '⚡ Recent XP'), d.xpLog.length ? d.xpLog.map((x) => h('div', { class: 'rowf between small' }, h('span', null, x.reason), h('b', null, '+' + x.amount))) : h('p', { class: 'muted small' }, 'No XP yet'))));
}

// =============== ATTENDANCE BOARD ===============
async function attendanceBoard() {
  const minWeek = S.boot.startWeek || S.boot.weekStart;
  let week = S.boot.weekStart < minWeek ? minWeek : S.boot.weekStart;
  const root = wide();
  const detail = (r, d, c) => modal((close) => h('div', { class: 'stack' }, h('div', { class: 'rowf' }, avatar(r), h('div', null, h('h2', null, r.name), h('div', { class: 'small muted' }, `${DOW[d.dow]} ${fmtDate(d.date)}`))),
    h('div', { class: 'rowf wrap' }, chip(c.mode === 'lab' ? '🏫 Checked in at Lab' : '🏠 Checked in remote', 'green'), c.offPlan ? chip('off plan', 'orange') : null, c.distanceM != null ? chip(`${fmtDist(c.distanceM)} from the lab`) : null),
    c.note ? h('div', { class: 'card tint-blue small review-text' }, h('b', null, 'Stand-up: '), c.note) : null,
    c.lat != null ? h('div', { class: 'small' }, '📍 ', h('a', { href: mapUrl(c.lat, c.lng), target: '_blank', rel: 'noopener noreferrer' }, 'Open location in map'), h('span', { class: 'muted' }, `  (${c.lat.toFixed(5)}, ${c.lng.toFixed(5)})`)) : h('div', { class: 'small muted' }, 'No location was recorded.'),
    h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn', onclick: close }, 'Close'))));
  const load = async () => {
    const a = await api.get('/api/staff/attendance?week=' + week), sum = a.summary;
    mount(root, h('div', { class: 'stack-l' },
      head('Attendance', '3 Lab + 3 Remote days per student, every week. Tap a check-in for location and notes.', h('div', { class: 'seg' }, h('button', { disabled: week <= minWeek, onclick: () => { if (week > minWeek) { week = addDaysStr(week, -7); load(); } } }, '‹'), h('button', { class: 'on' }, `${fmtDate(week)} – ${fmtDate(addDaysStr(week, 5))}`), h('button', { onclick: () => { week = addDaysStr(week, 7); load(); } }, '›'))),
      h('div', { class: 'grid2' },
        h('div', { class: 'card green center stack-s' }, h('div', { class: 'up', style: { color: 'rgba(255,255,255,.6)' } }, `Lab code · ${a.today}`), h('div', { class: 'big-code' }, a.labCode), h('div', { class: 'small', style: { opacity: .8 } }, 'Share only with students physically at the CoE Lab')),
        h('div', { class: 'card stack-s' }, h('h3', null, 'Today'), h('div', { class: 'rowf wrap' }, chip(`🏫 ${sum.lab} at lab (${sum.planned.lab} planned)`), chip(`🏠 ${sum.remote} remote (${sum.planned.remote} planned)`), chip(`⏳ ${sum.missing} not yet`, 'orange')))),
      h('div', { class: 'card', style: { overflowX: 'auto' } }, h('div', { class: 'matrix', style: { gridTemplateColumns: 'minmax(120px,1.4fr) repeat(6, minmax(52px,1fr))', minWidth: '520px' } },
        h('div', { class: 'up' }, 'Student'), [1, 2, 3, 4, 5, 6].map((d) => h('div', { class: 'up center' }, DOW[d], h('div', { class: 'tiny' }, fmtDate(addDaysStr(week, d - 1))))),
        a.rows.flatMap((r) => [h('div', { class: 'rowf', style: { gap: '8px', cursor: 'pointer' }, onclick: () => go('/s/student/' + r.id) }, avatar(r, 'sm'), h('span', { class: 'small' }, r.name.split(' ')[0])),
          ...r.days.map((d) => {
            const c = r.checkins[d.date], p = r.plan[d.dow], past = d.date < a.today;
            if (c) return h('button', { class: 'cell in-' + c.mode + (c.offPlan ? ' off' : ''), style: { cursor: 'pointer', border: 0 }, title: c.distanceM != null ? `${fmtDist(c.distanceM)} from lab` : 'Checked in', onclick: () => detail(r, d, c) }, c.mode === 'lab' ? '🏫 ✓' : '🏠 ✓');
            if (past) return h('div', { class: 'cell miss', title: 'No check-in' }, p ? '✗' : '–');
            return h('div', { class: 'cell ' + (p || '') }, p ? (p === 'lab' ? '🏫' : '🏠') : '–');
          })]))),
      h('div', { class: 'rowf wrap tiny muted' }, chip('🏫 ✓ at lab', 'green'), chip('🏠 ✓ remote'), chip('🏫 / 🏠 planned'), chip('✗ missed', 'red'), chip('ringed = off plan', 'orange'))));
  };
  await load(); return root;
}

// =============== TASKS & MILESTONES ===============
export function milestoneModal(done) {
  modal((close) => {
    const title = h('input', { class: 'in', placeholder: 'e.g. Ship the first agent demo' }), desc = h('textarea', { class: 'in', placeholder: 'What does done look like?' });
    const due = h('input', { class: 'in', type: 'date' }), xp = h('input', { class: 'in', type: 'number', min: 0, max: 5000, value: 200 });
    return h('div', { class: 'stack' }, h('h2', null, '🚩 New milestone'), h('label', { class: 'f' }, 'Title', title), h('label', { class: 'f' }, 'Description', desc),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Due date', due), h('label', { class: 'f' }, 'Bonus XP when all tasks done', xp)),
      h('p', { class: 'hint' }, 'A milestone groups tasks. Add tasks to it from the Tasks page.'),
      h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn white', onclick: close }, 'Cancel'), h('button', { class: 'btn green', onclick: async (e) => {
        e.target.disabled = true;
        try { await api.post('/api/staff/milestones', { title: title.value, description: desc.value, due_date: due.value, xp: xp.value }); close(); toast('Milestone created 🚩', 'ok'); done?.(); } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
      } }, 'Create')));
  });
}
export async function taskModal(students, milestones, done, preset = {}) {
  if (!students?.length) students = (await api.get('/api/staff/overview')).students;
  if (!milestones?.length) milestones = await api.get('/api/staff/milestones');
  modal((close) => {
    const title = h('input', { class: 'in', placeholder: 'e.g. Write a 1-page summary of RAG', maxLength: 160 }), desc = h('textarea', { class: 'in', placeholder: 'Instructions, deliverable, how it will be judged' });
    const due = h('input', { class: 'in', type: 'date' }), xp = h('input', { class: 'in', type: 'number', min: 0, max: 1000, value: 50 }), link = h('input', { class: 'in', type: 'url', placeholder: 'https://… (optional)' });
    const ms = h('select', { class: 'in' }, h('option', { value: '' }, 'No milestone'), milestones.map((m) => h('option', { value: m.id, selected: preset.milestone_id === m.id }, m.title)));
    let all = true; const picks = new Set(students.map((s) => s.id));
    const list = h('div', { class: 'stack-s' });
    const paint = () => mount(list, h('div', { class: 'seg' }, h('button', { class: all ? 'on' : '', onclick: () => { all = true; paint(); } }, 'Everyone'), h('button', { class: !all ? 'on' : '', onclick: () => { all = false; paint(); } }, 'Pick students')),
      !all ? students.map((s) => h('label', { class: 'rowf item', style: { marginBottom: 0 } }, h('input', { type: 'checkbox', checked: picks.has(s.id), onchange: (e) => (e.target.checked ? picks.add(s.id) : picks.delete(s.id)), style: { width: '20px', height: '20px' } }), avatar(s, 'sm'), s.name)) : h('div', { class: 'small muted' }, `Will be assigned to all ${students.length} students (and anyone who joins later).`));
    paint();
    return h('div', { class: 'stack' }, h('h2', null, '🎯 New task'), h('label', { class: 'f' }, 'Title', title), h('label', { class: 'f' }, 'Details', desc),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Due date', due), h('label', { class: 'f' }, 'XP reward', xp)), h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Milestone', ms), h('label', { class: 'f' }, 'Reference link', link)),
      h('div', { class: 'stack-s' }, h('div', { class: 'up' }, 'Assign to'), list),
      h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn white', onclick: close }, 'Cancel'), h('button', { class: 'btn green', onclick: async (e) => {
        e.target.disabled = true;
        try { await api.post('/api/staff/tasks', { title: title.value, description: desc.value, due_date: due.value, xp: xp.value, link: link.value, milestone_id: ms.value || null, audience: all ? 'all' : 'selected', assignees: [...picks] }); close(); beep('ok'); toast('Task assigned 🎯', 'ok'); done?.(); } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
      } }, 'Assign')));
  }, { big: true });
}


async function tasksAdminView() {
  const root = wide(); let tab = 'tasks', open = null;
  const load = async () => {
    const [tasks, ms, ov] = await Promise.all([api.get('/api/staff/tasks'), api.get('/api/staff/milestones'), api.get('/api/staff/overview')]);
    const canDel = () => isAdmin();
    const taskCard = (t) => {
      const box = h('div', { class: 'card stack-s' }, h('div', { class: 'rowf between wrap' }, h('b', { style: { fontSize: '17px' } }, t.title), h('div', { class: 'rowf wrap' }, chip('⚡ ' + t.xp, 'gold'), dueChip(t.due_date))),
        h('div', { class: 'rowf wrap' }, t.milestone_title ? chip('🚩 ' + t.milestone_title, 'purple') : null, chip(t.audience === 'all' ? 'Everyone' : 'Selected students'), h('span', { class: 'tiny muted' }, 'by ' + (t.created_by_name || '?'))),
        bar(pct(t.approved, t.total), 'thin'), h('div', { class: 'rowf between wrap small muted' }, h('span', null, `${t.approved}/${t.total} approved` + (t.submitted ? ` · ${t.submitted} awaiting review` : '')),
          h('div', { class: 'rowf' }, h('button', { class: 'btn white sm', onclick: () => { open = open === t.id ? null : t.id; load(); } }, open === t.id ? 'Hide' : 'Progress'), canDel() ? h('button', { class: 'btn white danger sm', onclick: async () => { if (await confirmBox('Delete this task?', 'Student submissions and XP from it will be removed.', 'Delete', true)) { try { await api.del('/api/staff/tasks/' + t.id); toast('Deleted'); load(); } catch (e) { toast(e.message, 'err'); } } } }, 'Delete') : null)));
      if (open === t.id) { const holder = h('div', { class: 'stack-s' }, h('div', { class: 'skeleton', style: { height: '40px' } })); box.append(holder); api.get(`/api/staff/tasks/${t.id}/assignments`).then((rows) => mount(holder, rows.map((r) => h('div', { class: 'rowf item', style: { marginBottom: 0 } }, avatar({ name: r.user_name }, 'sm'), h('div', { class: 'grow small' }, h('b', null, r.user_name), r.proof_url || r.note ? h('div', { class: 'tiny muted' }, r.proof_url ? linkOut(r.proof_url, 'proof') : null, r.note ? ' ' + r.note : '') : null), statusChip(r.status), r.status === 'submitted' ? reviewButtons('/api/staff/assignments/' + r.id + '/review', load) : null)))); }
      return box;
    };
    mount(root, h('div', { class: 'stack-l' }, head('Tasks & milestones', isAdmin() ? 'Assign work to students and track it end to end' : 'Assigned by the Super Admin once a proposal is approved. Have an idea? Send a proposal.', ...(isAdmin() ? [h('button', { class: 'btn sm', onclick: () => taskModal(ov.students, ms, load) }, '+ Task'), h('button', { class: 'btn white sm', onclick: () => milestoneModal(load) }, '+ Milestone')] : [h('a', { class: 'btn sm', href: '#/s/reports/new' }, '+ Proposal')])),
      h('div', { class: 'tabs' }, [['tasks', `Tasks (${tasks.length})`], ['ms', `Milestones (${ms.length})`]].map(([k, l]) => h('button', { class: 'tab' + (tab === k ? ' on' : ''), onclick: () => { tab = k; load(); } }, l))),
      tab === 'tasks' ? (tasks.length ? h('div', { class: 'stack' }, tasks.map(taskCard)) : empty('🎯', 'No tasks yet. Create the first one!'))
        : (ms.length ? h('div', { class: 'grid2' }, ms.map((m) => h('div', { class: 'card stack-s' }, h('div', { class: 'rowf between' }, h('b', { style: { fontSize: '17px' } }, '🚩 ' + m.title), dueChip(m.due_date)), m.description ? h('p', { class: 'small review-text' }, m.description) : null, bar(m.pct, 'blue'),
          h('div', { class: 'small muted' }, `${m.pct}% · ${m.taskCount} task${m.taskCount === 1 ? '' : 's'} · ${m.approved}/${m.total} approved · bonus ${m.xp} XP`, m.report_id ? ' · from council research' : ''),
          tasks.filter((t) => t.milestone_id === m.id).map((t) => h('div', { class: 'tiny' }, '• ' + t.title)),
          h('div', { class: 'rowf' }, isAdmin() ? h('button', { class: 'btn white sm', onclick: () => taskModal(ov.students, ms, load, { milestone_id: m.id }) }, '+ Add task') : null, isAdmin() ? h('button', { class: 'btn white danger sm', onclick: async () => { if (await confirmBox('Delete milestone?', 'Its tasks stay, but are no longer grouped.', 'Delete', true)) { await api.del('/api/staff/milestones/' + m.id); load(); } } }, 'Delete') : null)))) : empty('🚩', 'No milestones yet.'))));
  };
  await load(); return root;
}


function reviewButtons(url, reload) {
  return h('div', { class: 'rowf' }, h('button', { class: 'btn green sm', onclick: async () => { try { await api.post(url, { status: 'approved' }); beep('ok'); toast('Approved ✅', 'ok'); reload(); S.refreshBadges?.(); } catch (e) { toast(e.message, 'err'); } } }, 'Approve'),
    h('button', { class: 'btn white danger sm', onclick: async () => { const fb = await promptBox('What needs to change?', 'Feedback for the student', { okLabel: 'Send back' }); if (fb) { try { await api.post(url, { status: 'rework', feedback: fb }); toast('Sent back for rework'); reload(); S.refreshBadges?.(); } catch (e) { toast(e.message, 'err'); } } } }, 'Rework'));
}

// =============== REVIEW QUEUE ===============
async function reviewsView() {
  const root = wide(); let tab = 'tasks';
  const load = async () => {
    const [q, builds, tp] = await Promise.all([api.get('/api/staff/review-queue'), api.get('/api/staff/builds?status=pending'), api.get('/api/staff/team-projects?status=submitted')]);
    mount(root, h('div', { class: 'stack-l' }, head('Reviews', 'Approve work to award XP, or send it back with feedback'),
      h('div', { class: 'tabs' }, [['tasks', `🎯 Quest submissions (${q.length})`], ['builds', `🛠️ Daily builds (${builds.length})`], ['teamProjects', `👥 Team projects (${tp.length})`]].map(([k, l]) => h('button', { class: 'tab' + (tab === k ? ' on' : ''), onclick: () => { tab = k; load(); } }, l))),
      tab === 'tasks' ? (q.length ? q.map((r) => h('div', { class: 'card stack-s' }, h('div', { class: 'rowf' }, avatar({ name: r.user_name }, 'sm'), h('div', { class: 'grow' }, h('b', null, r.user_name), h('div', { class: 'tiny muted' }, `${r.title} · ⚡${r.xp} XP · ${fmtDateTime(r.submitted_at)}`))),
        r.proof_url ? h('div', { class: 'small' }, '🔗 ', linkOut(r.proof_url)) : null, r.note ? h('p', { class: 'review-text small' }, r.note) : null, reviewButtons('/api/staff/assignments/' + r.id + '/review', load))) : empty('🎉', 'No quest submissions waiting.'))
        : tab === 'builds' ? (builds.length ? builds.map((b) => h('div', { class: 'card stack-s' }, h('div', { class: 'rowf' }, avatar({ name: b.user_name }, 'sm'), h('div', { class: 'grow' }, h('b', null, b.user_name, ' · Day ', b.day), h('div', { class: 'tiny muted' }, fmtDateTime(b.submitted_at)))),
          h('div', { class: 'small muted' }, 'Task: ' + b.task), h('div', { class: 'small' }, '🔗 ', linkOut(b.url)), b.notes ? h('p', { class: 'review-text small' }, b.notes) : null, reviewButtons(`/api/staff/builds/${b.id}/review`, load))) : empty('🛠️', 'No builds waiting for review.'))
        : (tp.length ? tp.map((p) => h('div', { class: 'card stack-s' }, h('div', { class: 'rowf between wrap' }, h('div', null, h('b', null, `${p.team_name} · Week ${p.week}`), h('div', { class: 'tiny muted' }, `Submitted by ${p.submitted_by_name || p.leader_name || 'Team Lead'} · ${fmtDateTime(p.submitted_at)}`)), chip(`Week ${p.week}`, 'purple')),
          h('div', { class: 'small muted' }, 'Project: ' + p.title), p.repo_url ? h('div', { class: 'small' }, '🔗 ', linkOut(p.repo_url)) : null, p.notes ? h('p', { class: 'review-text small' }, p.notes) : null, reviewButtons(`/api/staff/team-projects/${p.id}/review`, load))) : empty('👥', 'No team projects waiting for review.'))));
  };
  await load(); return root;
}



// =============== PROPOSALS (council -> President/VP -> Super Admin -> students) ===============
const tpl = () => S.boot.reportTemplate;
const kindLabel = (k) => tpl().kinds.find((x) => x.id === k)?.label || k;
const prioChip = (p) => chip(p, { low: '', medium: '', high: 'orange', critical: 'red' }[p] || '');
function reportChip(st) {
  const m = { draft: ['Draft', ''], submitted: ['With President / VP', 'orange'], forwarded: ['With Super Admin', 'orange'], approved: ['Approved', 'green'], changes: ['Changes requested', 'orange'], rejected: ['Declined', 'red'] };
  const [t, c] = m[st] || [st, '']; return chip(t, c);
}
function pipeline(r) {
  const fromPresident = (r.status === 'changes' || r.status === 'rejected') && !r.forwarded_at;
  const steps = [
    { t: 'Council member', s: r.author_name, st: r.status === 'draft' ? 'active' : 'done' },
    { t: 'President / VP', s: r.president_name || 'Review', st: r.status === 'submitted' ? 'active' : fromPresident ? 'fail' : ['forwarded', 'approved'].includes(r.status) || r.forwarded_at ? 'done' : 'todo' },
    { t: 'Super Admin', s: 'Approval', st: r.status === 'forwarded' ? 'active' : r.status === 'approved' ? 'done' : (r.status === 'changes' || r.status === 'rejected') && r.forwarded_at ? 'fail' : 'todo' },
    { t: 'Students', s: 'Assigned', st: r.status === 'approved' ? 'done' : 'todo' }
  ];
  return h('div', { class: 'pipe', role: 'list', 'aria-label': 'Approval progress' }, steps.map((x, i) => h('div', { class: 'pstep ' + x.st, role: 'listitem' }, h('span', { class: 'pdot' }, x.st === 'done' ? icon('check') : x.st === 'fail' ? icon('x') : i + 1), h('div', { class: 'ptx' }, h('b', null, x.t), h('span', null, x.s)))));
}

async function reportsList() {
  const rows = await api.get('/api/staff/reports'); const admin = isAdmin(), fwd = isForwarder();
  const needs = (r) => (admin ? r.status === 'forwarded' : fwd ? r.status === 'submitted' && r.author_id !== S.me.id : ['changes', 'draft'].includes(r.status));
  const mineOnly = (r) => r.author_id === S.me.id;
  let f = rows.some(needs) ? 'needs' : 'all';
  const tabs = [['needs', admin ? 'Awaiting my decision' : fwd ? 'Awaiting my review' : 'Needs my action'], ['all', 'All'], ...(fwd ? [['mine', 'My proposals']] : []), ['approved', 'Approved'], ['rejected', 'Declined']];
  const pick = { needs, all: () => true, mine: mineOnly, approved: (r) => r.status === 'approved', rejected: (r) => r.status === 'rejected' };
  const root = wide();
  const draw = () => {
    const shown = rows.filter(pick[f]);
    mount(root, h('div', { class: 'stack-l' }, head(admin ? 'Proposals' : 'Proposals & reports', admin ? 'Approved proposals become milestones or tasks and are assigned to students.' : fwd ? 'Review what your council sends up, forward the good ones to the Super Admin. You can also send your own.' : 'Send tasks, milestones and research to the President. If it is forwarded and approved, it is assigned to students.',
      h('div', { class: 'rowf wrap' }, h('button', { class: 'btn white sm', onclick: () => proposeDeptTaskModal(null, () => go('/s/dept-tasks')) }, '📨 Propose to dept'), S.me.role === 'council' ? h('a', { class: 'btn sm', href: '#/s/reports/new' }, '+ New proposal') : null)),
    h('div', { class: 'seg', style: { alignSelf: 'flex-start' } }, h('button', { class: 'on', onclick: () => go('/s/reports') }, 'Student proposals'), h('button', { onclick: () => go('/s/dept-tasks') }, '📨 Direct dept tasks')),
    h('div', { class: 'card rowf wrap small', style: { gap: '6px' } }, S.boot.meta.approval.flatMap((t, i) => [i ? icon('fwd') : null, h('span', null, t)])),
    h('div', { class: 'tabs' }, tabs.map(([k, l]) => h('button', { class: 'tab' + (f === k ? ' on' : ''), onclick: () => { f = k; draw(); } }, `${l} (${rows.filter(pick[k]).length})`))),
    shown.length ? shown.map((r) => h('a', { href: `#/s/reports/${r.id}`, style: { textDecoration: 'none' } }, h('div', { class: 'card tap rowf' }, avatar({ name: r.author_name }), h('div', { class: 'grow stack-s' }, h('b', null, r.title), h('div', { class: 'tiny muted' }, `${r.author_name} · ${r.author_title || ''} · ${kindLabel(r.kind)} · ${fmtDate(r.forwarded_at || r.submitted_at || r.created_at)}`)), h('div', { class: 'stack-s', style: { alignItems: 'flex-end' } }, reportChip(r.status), prioChip(r.priority)))))
      : empty('📝', f === 'needs' ? 'Nothing waiting for you.' : 'No proposals here yet.')));
  };
  draw(); return root;
}

async function reportEditor({ id }) {
  let r = { kind: 'research', priority: 'medium', effort: tpl().efforts[1] };
  if (id) r = await api.get('/api/staff/reports/' + id);
  if (id && !['draft', 'changes'].includes(r.status)) { go('/s/reports/' + id); return h('div'); }
  const T = tpl(); const fields = {};
  const kind = h('select', { class: 'in' }, T.kinds.map((k) => h('option', { value: k.id, selected: k.id === r.kind }, k.label)));
  const form = T.sections.map((s) => {
    let el;
    if (s.type === 'select') el = h('select', { class: 'in' }, T[s.options].map((o) => h('option', { value: o, selected: (r[s.key] || (s.key === 'priority' ? 'medium' : '')) === o }, o)));
    else if (s.type === 'textarea') el = h('textarea', { class: 'in', value: r[s.key] || '', placeholder: s.hint || '' });
    else el = h('input', { class: 'in', value: r[s.key] || '', placeholder: s.hint || '', maxLength: 200 });
    fields[s.key] = el;
    return h('label', { class: 'f' }, s.label, s.required ? ' *' : '', el);
  });
  if (!r.theme && S.boot.roleInfo?.dept) fields.theme.value = S.boot.roleInfo.dept;
  const collect = () => ({ id: r.id, kind: kind.value, ...Object.fromEntries(Object.entries(fields).map(([k, el]) => [k, el.value])) });
  const save = async (andSubmit) => {
    try {
      const { id: rid } = await api.post('/api/staff/reports', collect()); r.id = rid;
      if (andSubmit) { const res = await api.post(`/api/staff/reports/${rid}/submit`); beep('win'); confetti(40); toast(res.status === 'forwarded' ? 'Sent to the Super Admin' : 'Sent to the President for review', 'ok'); } else toast('Draft saved', 'ok');
      go(andSubmit ? '/s/reports' : `/s/reports/${rid}/edit`);
    } catch (e) { toast(e.message, 'err'); }
  };
  const fb = r.president_note || r.admin_feedback;
  return wide(h('div', { class: 'stack-l', style: { maxWidth: '760px', margin: '0 auto' } },
    h('div', { class: 'rowf' }, h('a', { class: 'iconbtn', href: '#/s/reports', 'aria-label': 'Back' }, icon('back')), h('h1', null, r.id ? 'Edit proposal' : 'New proposal')),
    r.status === 'changes' ? h('div', { class: 'card tint-orange' }, h('b', null, `Changes requested${r.admin_feedback ? ' by the Super Admin' : ' by ' + (r.president_name || 'the President')}: `), fb) : null,
    h('div', { class: 'card tint-blue small' }, isForwarder() ? 'Your proposals go straight to the Super Admin for approval.' : 'This goes to the President / VP first. If they forward it and the Super Admin approves, it is assigned to students.', ' Fields marked * are required to send.'),
    h('div', { class: 'card stack' }, h('label', { class: 'f' }, 'Type', kind), form),
    h('div', { class: 'rowf wrap', style: { justifyContent: 'flex-end' } }, r.id && r.status === 'draft' ? h('button', { class: 'btn white danger', onclick: async () => { if (await confirmBox('Delete draft?', '', 'Delete', true)) { await api.del('/api/staff/reports/' + r.id); go('/s/reports'); } } }, 'Delete') : null,
      h('button', { class: 'btn white', onclick: () => save(false) }, 'Save draft'), h('button', { class: 'btn', onclick: () => save(true) }, isForwarder() ? 'Send to Super Admin' : 'Send to President'))));
}

async function reportDetail({ id }) {
  const r = await api.get('/api/staff/reports/' + id);
  const T = tpl(); const mine = r.author_id === S.me.id;
  const body = T.sections.filter((s) => s.key !== 'title').map((s) => r[s.key] ? h('div', null, h('h4', null, s.label.replace(/^\s+/, '').replace(/^\d+\.\s*/, '')), h('p', { class: 'review-text' }, r[s.key])) : null);
  let panel = null;
  if (isForwarder() && r.status === 'submitted' && !mine) {
    let kindSel = 'forward'; const note = h('textarea', { class: 'in', placeholder: 'Note (required unless you are forwarding). The Super Admin will see a forwarding note.' }); const opts = h('div');
    const paint = () => mount(opts, h('div', { class: 'seg' }, [['forward', 'Forward to Super Admin'], ['changes', 'Request changes'], ['rejected', 'Decline']].map(([k, l]) => h('button', { class: kindSel === k ? 'on' : '', onclick: () => { kindSel = k; paint(); } }, l))));
    paint();
    panel = h('div', { class: 'card stack', style: { borderColor: 'var(--fg)' } }, h('h3', null, 'Your review'), opts, h('label', { class: 'f' }, 'Note', note), h('button', { class: 'btn', onclick: async (e) => {
      e.target.disabled = true;
      try { await api.post(`/api/staff/reports/${r.id}/president`, { decision: kindSel, note: note.value }); beep('ok'); toast(kindSel === 'forward' ? 'Forwarded to the Super Admin' : 'Sent back to the author', 'ok'); S.refreshBadges?.(); go('/s/reports'); } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
    } }, 'Send decision'));
  } else if (isAdmin() && r.status === 'forwarded') {
    let kindSel = 'approved'; const fb = h('textarea', { class: 'in', placeholder: 'Feedback for the author (required unless approving)' });
    const isTask = r.kind === 'task';
    const mk = h('input', { type: 'checkbox', checked: true, style: { width: '20px', height: '20px' } }), mkTasks = h('input', { type: 'checkbox', checked: !!r.proposed_tasks, style: { width: '20px', height: '20px' } }), mkTask = h('input', { type: 'checkbox', checked: false, style: { width: '20px', height: '20px' } });
    const due = h('input', { class: 'in', type: 'date' }), xp = h('input', { class: 'in', type: 'number', value: 200, min: 0 }), txp = h('input', { class: 'in', type: 'number', value: 50, min: 0, max: 1000 });
    const opts = h('div', { class: 'stack-s' });
    const paint = () => mount(opts, h('div', { class: 'seg' }, [['approved', 'Approve'], ['changes', 'Request changes'], ['rejected', 'Decline']].map(([k, l]) => h('button', { class: kindSel === k ? 'on' : '', onclick: () => { kindSel = k; paint(); } }, l))),
      kindSel === 'approved' ? h('div', { class: 'card tint-green stack-s' }, h('div', { class: 'small' }, h('b', null, 'On approval'), ' this is assigned to all students and they are notified.'),
        isTask ? h('div', { class: 'small' }, 'A task will be created from this proposal.') : [h('label', { class: 'rowf' }, mk, 'Create a milestone from this proposal'), h('label', { class: 'rowf' }, mkTasks, 'Also create tasks from the suggested list'), h('label', { class: 'rowf' }, mkTask, 'Also create one task for the main deliverable')],
        h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Due date', due), isTask ? h('label', { class: 'f' }, 'Task XP', txp) : h('label', { class: 'f' }, 'Milestone bonus XP', xp)), isTask ? null : h('label', { class: 'f' }, 'XP for the single task (if ticked)', txp)) : null);
    paint();
    panel = h('div', { class: 'card stack', style: { borderColor: 'var(--fg)' } }, h('h3', null, 'Your decision'), opts, h('label', { class: 'f' }, 'Feedback', fb), h('button', { class: 'btn', onclick: async (e) => {
      e.target.disabled = true;
      try { const res = await api.post(`/api/staff/reports/${r.id}/review`, { decision: kindSel, feedback: fb.value, createMilestone: !isTask && mk.checked, createTasks: !isTask && mkTasks.checked, createTask: !isTask && mkTask.checked, due_date: due.value, xp: xp.value, taskXp: txp.value }); beep('ok'); toast(res.taskIds?.length || res.milestoneId ? 'Approved and assigned to students' : 'Decision saved', 'ok'); S.refreshBadges?.(); go('/s/reports'); } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
    } }, 'Send decision'));
  } else if (isAdmin() && r.status === 'submitted') panel = h('div', { class: 'card tint-orange small' }, 'Waiting for the President / VP to review and forward this proposal.');
  const notes = [];
  if (r.president_note) notes.push(h('div', { class: 'card tint-blue small' }, h('b', null, `${r.president_name || 'President'}${r.status === 'changes' || r.status === 'rejected' ? (r.admin_feedback ? ' (forwarded with note)' : ' (decision)') : ' (forwarding note)'}: `), h('span', { class: 'review-text' }, r.president_note)));
  if (r.admin_feedback) notes.push(h('div', { class: 'card ' + (r.status === 'rejected' ? 'tint-red' : 'tint-green') }, h('b', null, 'Super Admin: '), h('span', { class: 'review-text' }, r.admin_feedback)));
  return wide(h('div', { class: 'stack-l', style: { maxWidth: '760px', margin: '0 auto' } },
    h('div', { class: 'rowf wrap' }, h('a', { class: 'iconbtn', href: '#/s/reports', 'aria-label': 'Back' }, icon('back')), h('div', { class: 'grow' }), h('button', { class: 'btn white sm', onclick: () => window.print() }, icon('print'), 'Print / PDF'), mine && ['draft', 'changes'].includes(r.status) ? h('a', { class: 'btn sm', href: `#/s/reports/${r.id}/edit` }, 'Edit') : null),
    pipeline(r),
    h('div', { class: 'card doc' }, h('div', { class: 'up' }, kindLabel(r.kind) + ' · ' + (r.theme || '')), h('h1', { style: { margin: '6px 0 10px' } }, r.title),
      h('div', { class: 'rowf wrap' }, avatar({ name: r.author_name }, 'sm'), h('span', { class: 'small' }, `${r.author_name} · ${r.author_title || ''}`), reportChip(r.status), prioChip(r.priority), chip('⏱ ' + (r.effort || '?'))),
      r.submitted_at ? h('div', { class: 'tiny muted' }, 'Sent ' + fmtDateTime(r.submitted_at)) : null, body),
    ...notes, r.milestone_id ? h('a', { class: 'btn white', href: '#/s/tasks' }, '🚩 View the milestone created from this proposal') : null, panel));
}

// =============== COUNCIL ROSTER / MORE ===============
async function councilView() {
  const rows = await api.get('/api/council'); const m = S.boot.meta.council, roles = S.boot.meta.roles;
  const depts = [...new Set(rows.map((r) => r.dept))];
  return wide(h('div', { class: 'stack-l' }, h('div', { class: 'card green stack-s' }, h('h1', null, m.name), h('div', { style: { opacity: .8 } }, m.tagline), h('div', { class: 'small', style: { opacity: .6 } }, m.structure)),
    h('div', { class: 'card stack-s' }, h('h3', null, 'How work reaches students'), h('div', { class: 'rowf wrap small', style: { gap: '8px' } }, S.boot.meta.approval.flatMap((t, i) => [i ? icon('fwd') : null, chip(`${i + 1}. ${t}`)]))),
    depts.map((d) => h('div', { class: 'stack' }, h('div', { class: 'unit' }, h('h3', null, d)), h('div', { class: 'grid2' }, rows.filter((r) => r.dept === d).map((r) => h('div', { class: 'card stack-s' }, h('div', { class: 'rowf' }, avatar(r), h('div', { class: 'grow' }, h('b', null, r.name), h('div', { class: 'small muted' }, r.title)), roles[r.title]?.gate ? chip('Gate', 'green') : null),
      h('ul', { style: { margin: 0, paddingLeft: '18px' } }, (roles[r.title]?.duties || []).map((x) => h('li', { class: 'small muted' }, x)))))))),
    h('div', { class: 'card center small muted' }, m.committee)));
}
async function moreView() {
  const link = (to, e, t, d) => h('a', { href: '#' + to, style: { textDecoration: 'none' } }, h('div', { class: 'card tap rowf' }, h('span', { style: { fontSize: '24px' } }, e), h('div', { class: 'grow' }, h('b', null, t), h('div', { class: 'small muted' }, d)), icon('fwd')));
  return h('div', { class: 'main' }, h('div', { class: 'stack' }, h('h1', null, 'More'), link('/s/attendance', '📍', 'Attendance', 'Board, plans and the daily lab code'), link('/s/teams', '🤝', 'Teams', 'Teams, Team Leaders & assigned weekly projects'), ...(canSeeWt() ? [link('/s/weekly-tests', '📝', 'Weekly tests', 'Create, review & approve weekly MCQ tests')] : []), link('/s/quizzes', '🧩', 'Quiz bank', 'Questions students answer after each video'), link('/s/council', '🏛️', 'Student Council', 'Roles, responsibilities and approval chain'),
    isAdmin() ? link('/s/people', '👥', 'People', 'Add or import people, change roles') : null, isAdmin() ? link('/s/settings', '⚙️', 'Settings', 'Start date, lab location, backups') : null, link('/me', '🙂', 'My profile', 'Password and sound'),
    S.me.isLearner ? h('div', { class: 'card tap rowf', onclick: () => S.switchMode() }, h('span', { style: { fontSize: '24px' } }, '🔁'), h('div', { class: 'grow' }, h('b', null, 'Switch to learner view'), h('div', { class: 'small muted' }, 'Do your own 45-day program')), icon('fwd')) : null,
    h('button', { class: 'btn white danger block', onclick: () => S.logout() }, 'Sign out')));
}

// =============== QUIZ BANK ===============
async function quizzesView() {
  const root = wide(); let day = 1; const open = new Set();
  const load = async () => {
    const vids = await api.get('/api/staff/quiz-bank?day=' + day);
    const short = vids.filter((v) => v.questions.length < 4);
    const draftAI = async (v) => { try { const r = await api.post('/api/staff/quiz-bank/generate', { day, idx: v.idx }); toast(`Drafted ${r.added} questions. Please review them.`, 'ok'); return true; } catch (e) { toast(e.message, 'err'); return false; } };
    mount(root, h('div', { class: 'stack-l' },
      h('div', { class: 'rowf between wrap' }, head('Quiz bank', 'After the timer ends, students get 4-5 random questions from here. They must score 75% to complete the video. Videos with fewer than 4 questions fall back to a written reflection.'),
        h('div', { class: 'rowf' }, h('button', { class: 'iconbtn', 'aria-label': 'Previous day', disabled: day <= 1, onclick: () => { day--; load(); } }, icon('back')), h('select', { class: 'in', style: { width: '120px' }, onchange: (e) => { day = +e.target.value; load(); } }, Array.from({ length: 45 }, (_, i) => h('option', { value: i + 1, selected: i + 1 === day }, 'Day ' + (i + 1)))), h('button', { class: 'iconbtn', 'aria-label': 'Next day', disabled: day >= 45, onclick: () => { day++; load(); } }, icon('fwd')))),
      isAdmin() && short.length ? h('div', { class: 'card rowf wrap between' }, h('div', null, h('b', null, `${short.length} video${short.length > 1 ? 's' : ''} need questions`), h('div', { class: 'small muted' }, 'AI drafts are written from the video title and topic. Review them before students see them. Needs ANTHROPIC_API_KEY on the server.')), h('button', { class: 'btn sm', onclick: async (e) => { e.target.disabled = true; for (const v of short) { if (!(await draftAI(v))) break; } load(); } }, icon('sparkles'), 'Draft all with AI')) : null,
      vids.map((v) => {
        const n = v.questions.length, isOpen = open.has(v.idx);
        return h('div', { class: 'card stack' }, h('div', { class: 'rowf wrap', style: { cursor: 'pointer' }, onclick: () => { isOpen ? open.delete(v.idx) : open.add(v.idx); load(); } }, h('div', { class: 'grow' }, h('b', null, v.title), h('div', { class: 'tiny muted' }, `${v.block.replace(/ \(.*\)/, '')} · ${v.min} min`)), chip(n >= 4 ? `${n} questions` : n ? `${n} (needs 4+)` : 'No questions', n >= 4 ? 'green' : 'orange'), icon(isOpen ? 'back' : 'fwd')),
          isOpen ? h('div', { class: 'stack' }, v.questions.map((q) => h('div', { class: 'stack-s', style: { borderTop: '1px solid var(--line)', paddingTop: '10px' } }, h('div', { class: 'rowf between' }, h('b', { class: 'small' }, q.q), h('div', { class: 'rowf' }, q.source !== 'manual' ? chip(q.source === 'ai' ? 'AI draft' : 'auto', 'blue') : null, h('button', { class: 'iconbtn', style: { width: '32px', height: '32px' }, 'aria-label': 'Delete question', onclick: async () => { if (await confirmBox('Delete this question?', '', 'Delete', true)) { await api.del('/api/staff/quiz-bank/' + q.id); load(); } } }, icon('x')))),
            q.options.map((o) => h('div', { class: 'small', style: { paddingLeft: '10px', color: o === q.answer ? 'var(--fg)' : 'var(--mut)', fontWeight: o === q.answer ? 600 : 450 } }, (o === q.answer ? '✓ ' : '· ') + o)))),
            h('div', { class: 'rowf wrap' }, h('button', { class: 'btn white sm', onclick: () => questionModal(v, load) }, icon('plus'), 'Add question'), isAdmin() ? h('button', { class: 'btn white sm', onclick: async (e) => { e.target.disabled = true; await draftAI(v); load(); } }, icon('sparkles'), 'Draft with AI') : null, h('a', { class: 'small', href: v.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open video'))) : null);
      })));
  };
  await load(); return root;
}
function questionModal(v, done) {
  modal((close) => {
    const q = h('textarea', { class: 'in', placeholder: 'Question about something this video teaches', style: { minHeight: '70px' } });
    const opts = [0, 1, 2, 3].map((i) => h('input', { class: 'in', placeholder: `Option ${i + 1}` })); let correct = 0;
    const radios = opts.map((o, i) => h('label', { class: 'rowf' }, h('input', { type: 'radio', name: 'correct', checked: i === 0, onchange: () => { correct = i; } }), o));
    radios.forEach((r) => { r.querySelector('.in').style.flex = 1; });
    return h('div', { class: 'stack' }, h('h2', null, 'Add a question'), h('div', { class: 'small muted' }, v.title), h('label', { class: 'f' }, 'Question', q), h('div', { class: 'stack-s' }, h('div', { class: 'up' }, 'Options. Select the correct one'), radios),
      h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn white', onclick: close }, 'Cancel'), h('button', { class: 'btn', onclick: async (e) => {
        e.target.disabled = true;
        try { await api.post('/api/staff/quiz-bank', { video_key: v.url, q: q.value, options: opts.map((o) => o.value), answer: opts[correct].value }); close(); toast('Question added', 'ok'); done(); } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
      } }, 'Save')));
  });
}


export const staffRoutes = [
  { path: '/s', render: homeView, staff: true, title: 'Dashboard' }, { path: '/s/student/:id', render: studentView, staff: true, title: 'Student' },
  { path: '/s/attendance', render: attendanceBoard, staff: true, title: 'Attendance' }, { path: '/s/tasks', render: tasksAdminView, staff: true, title: 'Tasks' },
  { path: '/s/reviews', render: reviewsView, staff: true, title: 'Reviews' }, { path: '/s/reports', render: reportsList, staff: true, title: 'Proposals' },
  { path: '/s/reports/new', render: () => reportEditor({}), staff: true, title: 'New proposal' }, { path: '/s/reports/:id/edit', render: reportEditor, staff: true, title: 'Edit proposal' },
  { path: '/s/reports/:id', render: reportDetail, staff: true, title: 'Proposal' }, { path: '/s/council', render: councilView, staff: true, title: 'Council' },
  { path: '/s/more', render: moreView, staff: true, title: 'More' }, { path: '/s/quizzes', render: quizzesView, staff: true, title: 'Quiz bank' }
];
