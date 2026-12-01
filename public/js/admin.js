import { api } from './api.js';
import { h, mount, toast, modal, confirmBox, chip, fmtDate, fmtDateTime, avatar, icon } from './ui.js';
import { S } from './state.js';

const wide = (...k) => h('div', { class: 'main wide' }, ...k);
const ROLE = { student: ['🎓 Student', 'green'], council: ['🏛️ Council', 'purple'], admin: ['👑 Admin', 'red'] };

async function peopleView() {
  const root = wide(); let q = '', role = 'all';
  const load = async () => {
    const [users, teamData] = await Promise.all([api.get('/api/admin/users'), api.get('/api/staff/teams')]);
    const teams = teamData.teams || [];
    const shown = users.filter((u) => (role === 'all' || u.role === role) && (u.name + (u.email || '') + (u.usn || '') + (u.team_name || '')).toLowerCase().includes(q.toLowerCase()));
    const search = h('input', { class: 'in', placeholder: 'Search name, USN, email or team', value: q, oninput: (e) => { q = e.target.value; clearTimeout(load.t); load.t = setTimeout(() => { load().then(() => root.querySelector('input.in')?.focus()); }, 250); } });
    mount(root, h('div', { class: 'stack-l' },
      h('div', { class: 'rowf between wrap' }, h('div', null, h('h1', null, 'People'), h('p', { class: 'muted small' }, `${users.length} accounts · students, council and admins`)), h('div', { class: 'rowf' }, h('button', { class: 'btn white sm', onclick: () => importModal(load) }, 'Import CSV'), h('button', { class: 'btn sm', onclick: () => userModal(null, teams, load) }, '+ Add person'))),
      search, h('div', { class: 'tabs' }, ['all', 'student', 'council', 'admin'].map((r) => h('button', { class: 'tab' + (role === r ? ' on' : ''), onclick: () => { role = r; load(); } }, r === 'all' ? 'Everyone' : ROLE[r][0]))),
      shown.map((u) => h('div', { class: 'card rowf wrap', style: { opacity: u.active ? 1 : 0.55 } }, avatar(u), h('div', { class: 'grow' }, h('b', null, u.name), h('div', { class: 'tiny muted' }, [u.usn, u.email, u.department, u.council_title].filter(Boolean).join(' · '))),
        h('div', { class: 'rowf wrap', style: { gap: '6px' } }, chip(...ROLE[u.role]), u.is_learner && u.role !== 'student' ? chip('also learner', 'blue') : null, u.team_name ? chip((u.is_team_lead ? '👑 ' : '👥 ') + u.team_name, u.is_team_lead ? 'green' : '') : null, u.shift ? chip('Shift ' + u.shift) : null, !u.active ? chip('deactivated', 'red') : null),
        h('button', { class: 'btn white sm', onclick: () => userModal(u, teams, load) }, 'Edit')))));
  };
  await load(); return root;
}

function userModal(u, teams, done) {
  const edit = !!u;
  const pwBox = (title, line, pw) => modal((c2) => h('div', { class: 'stack center' }, h('h2', null, title), h('p', null, line), h('div', { class: 'big-code', style: { fontSize: '28px', letterSpacing: '.08em', userSelect: 'all' } }, pw), h('p', { class: 'small muted' }, 'Give it to them privately. It is shown only once, and they must change it at first sign-in.'), h('button', { class: 'btn block', onclick: c2 }, 'Done')));
  modal((close) => {
    const f = (v, ph = '') => h('input', { class: 'in', value: v || '', placeholder: ph });
    const name = f(u?.name), usn = f(u?.usn, '1VK23CS001'), email = f(u?.email, 'optional'), branch = f(u?.department, 'CSE, ISE, AIML, ECE');
    const role = h('select', { class: 'in' }, Object.keys(ROLE).map((r) => h('option', { value: r, selected: u?.role === r }, ROLE[r][0])));
    const title = f(u?.council_title, 'e.g. Research Lead'), cdept = h('select', { class: 'in' }, h('option', { value: '' }, 'Choose'), (S.boot?.departments || []).map((d) => h('option', { value: d, selected: u?.council_dept === d }, d)));
    const shift = h('select', { class: 'in' }, h('option', { value: '' }, 'No shift'), ['A', 'B'].map((x) => h('option', { value: x, selected: u?.shift === x }, x === 'A' ? 'A · 9:00-14:00' : 'B · 14:00-19:00')));
    const teamSel = h('select', { class: 'in' }, h('option', { value: '' }, 'No team'), teams.map((t) => h('option', { value: t.id, selected: u?.team_id === t.id }, t.name)));
    const chk = (v) => h('input', { type: 'checkbox', checked: v, style: { width: '20px', height: '20px' } });
    const learner = chk(!!u?.is_learner), fwd = chk(!!u?.can_forward), teamLead = chk(!!u?.is_team_lead), active = chk(u ? !!u.active : true);
    const pw = h('input', { class: 'in', placeholder: 'Leave blank for a random one' });
    const councilBox = h('div', { class: 'stack' }, h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Council role', title), h('label', { class: 'f' }, 'Council department', cdept)),
      h('label', { class: 'rowf' }, learner, 'Also does the 45-day program'), h('label', { class: 'rowf' }, fwd, 'Can review and forward proposals (President / Vice President)'));
    const sync = () => councilBox.classList.toggle('hide', role.value !== 'council'); role.onchange = sync; sync();
    return h('div', { class: 'stack' }, h('h2', null, edit ? 'Edit person' : 'Add person'), h('label', { class: 'f' }, 'Name', name),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'USN (sign-in ID)', usn), h('label', { class: 'f' }, 'Branch', branch)), h('label', { class: 'f' }, 'Email (optional)', email),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Role', role), h('label', { class: 'f' }, 'Shift', shift)),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Team', teamSel), h('label', { class: 'rowf', style: { alignSelf: 'end', paddingBottom: '10px' } }, teamLead, 'Team Leader')), councilBox,
      edit ? h('label', { class: 'rowf' }, active, 'Account active') : h('label', { class: 'f' }, 'Starter password', pw),
      h('div', { class: 'rowf wrap', style: { justifyContent: 'space-between' } },
        edit ? h('button', { class: 'btn white sm', onclick: async () => { if (await confirmBox('Reset password?', `A new temporary password will be generated for ${u.name}.`, 'Reset')) { try { const r = await api.post(`/api/admin/users/${u.id}/reset`, {}); close(); pwBox('New password', u.name, r.password); } catch (e) { toast(e.message, 'err'); } } } }, 'Reset password') : h('span'),
        h('div', { class: 'rowf' }, h('button', { class: 'btn white', onclick: close }, 'Cancel'), h('button', { class: 'btn', onclick: async (e) => {
          e.target.disabled = true;
          const body = { name: name.value, usn: usn.value, email: email.value, department: branch.value, role: role.value, shift: shift.value || null, council_title: role.value === 'council' ? title.value : null, council_dept: role.value === 'council' ? cdept.value : null, is_learner: learner.checked, can_forward: fwd.checked, team_id: teamSel.value || '', team_lead: teamLead.checked, active: active.checked, password: pw.value };
          try {
            if (edit) { await api.patch('/api/admin/users/' + u.id, body); close(); toast('Saved', 'ok'); done(); }
            else { const r = await api.post('/api/admin/users', body); close(); pwBox('Account created', body.usn || body.email, r.password); done(); }
          } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
        } }, edit ? 'Save' : 'Create'))));
  });
}

function importModal(done) {
  modal((close) => {
    const ta = h('textarea', { class: 'in', style: { minHeight: '170px', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '13px' }, placeholder: 'name,usn,department,role,title,dept,learner,forward,shift,email,password\nAsha Rao,1VK24CS001,CSE,student,,,,,,,DemoPass#001\nRahul S,1VK23IS010,ISE,council,Research Lead,Research & Innovation,yes,,,,' });
    const out = h('div', { class: 'stack' });
    const run = h('button', { class: 'btn', onclick: async (e) => {
      e.target.disabled = true;
      try {
        const r = await api.post('/api/admin/users/import', { csv: ta.value });
        done();
        mount(out, h('div', { class: 'chip green' }, `${r.created.length} created`), r.errors.length ? h('div', { class: 'card tint-red small stack-s' }, h('b', null, `${r.errors.length} skipped`), r.errors.map((x) => h('div', null, `Row ${x.row}${x.id ? ' (' + x.id + ')' : ''}: ${x.error}`))) : null,
          r.created.length ? h('div', { class: 'stack-s' }, h('div', { class: 'small muted' }, 'Starter passwords are shown only now. Download them and hand each one over privately. Everyone must choose their own at first sign-in.'), h('div', { class: 'card small', style: { maxHeight: '180px', overflow: 'auto' } }, r.created.map((c) => h('div', { class: 'rowf between' }, h('span', null, c.name, ' · ', c.usn || c.email), h('code', null, c.password)))),
            h('button', { class: 'btn white sm', onclick: () => { const csv = 'name,usn,email,role,password\n' + r.created.map((c) => [c.name, c.usn, c.email, c.role, c.password].map((v) => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\n'); const a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv' })), download: 'new-accounts.csv' }); document.body.append(a); a.click(); a.remove(); } }, icon('down'), 'Download credentials')) : null);
      } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
    } }, 'Import');
    return h('div', { class: 'stack' }, h('h2', null, 'Import people from CSV'), h('p', { class: 'small muted' }, 'Columns: name and usn (required; email optional); department = branch; role = student | council | admin; title and dept for council; learner = yes for council members who also do the 45-day program; forward = yes for the President and VP; shift = A or B; team and team_lead = optional team name & yes/no for Team Leader; password = optional starter password (otherwise random). Up to 80 people at a time.'), ta, out,
      h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn white', onclick: close }, 'Close'), run));
  }, { big: true });
}

async function settingsView() {
  const [cfg, audit] = await Promise.all([api.get('/api/admin/settings'), api.get('/api/admin/audit')]);
  const date = h('input', { class: 'in', type: 'date', value: cfg.start_date });
  const lat = h('input', { class: 'in', inputMode: 'decimal', value: cfg.lab_lat, placeholder: 'e.g. 12.9716' }), lng = h('input', { class: 'in', inputMode: 'decimal', value: cfg.lab_lng, placeholder: 'e.g. 77.5946' });
  const rad = h('input', { class: 'in', type: 'number', min: 20, max: 5000, value: cfg.lab_radius_m || 150 });
  const req = h('input', { type: 'checkbox', checked: cfg.location_required !== '0', style: { width: '20px', height: '20px' } });
  const save = async (body, msg) => { try { await api.put('/api/admin/settings', body); S.boot = await api.get('/api/bootstrap'); toast(msg, 'ok'); } catch (e) { toast(e.message, 'err'); } };
  return wide(h('div', { class: 'stack-l', style: { maxWidth: '760px', margin: '0 auto' } }, h('h1', null, 'Settings'),
    h('div', { class: 'card stack' }, h('h3', null, 'Program start date'), h('p', { class: 'small muted' }, 'Day 1 of the 45-day program (Mon-Sat are working days). Drives the "on track / behind" indicators.'), date,
      h('div', null, h('button', { class: 'btn', onclick: () => save({ start_date: date.value }, 'Start date saved') }, 'Save'))),
    h('div', { class: 'card stack' }, h('h3', null, 'Attendance location'), h('p', { class: 'small muted' }, 'Students share their location at check-in. Lab check-ins are only accepted within the radius below (and still need the daily lab code). Leave the coordinates empty to skip the distance check.'),
      h('label', { class: 'rowf' }, req, 'Require location to check in'),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'CoE Lab latitude', lat), h('label', { class: 'f' }, 'CoE Lab longitude', lng)),
      h('div', { class: 'rowf wrap' }, h('button', { class: 'btn white sm', onclick: () => { if (!navigator.geolocation || !window.isSecureContext) return toast('Location needs https (or localhost) in this browser', 'err'); navigator.geolocation.getCurrentPosition((p) => { lat.value = p.coords.latitude.toFixed(6); lng.value = p.coords.longitude.toFixed(6); toast('Filled from your current position. Stand inside the lab when you do this.', 'ok'); }, () => toast('Could not read your location', 'err'), { enableHighAccuracy: true, timeout: 15000 }); } }, icon('pin'), 'Use my current location'), lat.value && lng.value ? h('a', { class: 'small', href: `https://www.openstreetmap.org/?mlat=${lat.value}&mlon=${lng.value}#map=17/${lat.value}/${lng.value}`, target: '_blank', rel: 'noopener noreferrer' }, 'Check on the map') : null),
      h('label', { class: 'f' }, 'Allowed distance from the lab (metres)', rad),
      h('div', null, h('button', { class: 'btn', onclick: () => save({ lab_lat: lat.value.trim(), lab_lng: lng.value.trim(), lab_radius_m: rad.value, location_required: req.checked }, 'Location settings saved') }, 'Save'))),
    h('div', { class: 'card stack' }, h('h3', null, 'Data & backups'), h('p', { class: 'small muted' }, 'The database is hosted on Neon, which keeps point-in-time history you can restore from its dashboard. You can also download a full copy of the data (without passwords) to keep somewhere else.'),
      h('div', null, h('a', { class: 'btn white sm', href: '/api/admin/export.json' }, icon('down'), 'Download data export'))),
    h('div', { class: 'card stack-s' }, h('h3', null, 'Recent activity'), audit.length ? audit.map((a) => h('div', { class: 'rowf between small', style: { borderBottom: '1px solid var(--line)', padding: '4px 0' } }, h('span', null, h('b', null, a.name || 'system'), ' · ', a.action, a.detail ? ' · ' + a.detail : ''), h('span', { class: 'tiny muted' }, fmtDateTime(a.at)))) : h('p', { class: 'muted small' }, 'Nothing yet.'))));
}

export const adminRoutes = [
  { path: '/s/people', render: peopleView, staff: true, admin: true, title: 'People' },
  { path: '/s/settings', render: settingsView, staff: true, admin: true, title: 'Settings' }
];
