// Council department workspaces, direct cross-department task proposals, and the students' Updates page.
import { api } from './api.js';
import { h, mount, toast, modal, confirmBox, promptBox, chip, avatar, icon, fmtDate, fmtDateTime, dueChip, linkOut, beep } from './ui.js';
import { S, isAdmin, go } from './state.js';
import { weeklyTestsSection, canSeeWt } from './weekly.js';

const wide = (...k) => h('div', { class: 'main wide' }, ...k);
let council = null;
const members = async () => (council ||= await api.get('/api/council'));
const canEdit = (dept) => isAdmin() || S.me.councilDept === dept || !!S.me.canForward;
const DEPT_TASKS_BOARD = { kind: 'dept_tasks', label: 'Dept tasks', icon: '📨', hint: 'Direct task proposals between council departments — goes straight to the target department with no approval gate.' };
const WEEKLY_TESTS_BOARD = { kind: 'weekly_tests', label: 'Weekly tests', icon: '📝', hint: 'Weekly 45-question / 60-min MCQ tests co-owned by Research & Innovation and AI Technical & Engineering, confirmed to Leadership & Administration.' };
const WT_DEPTS = new Set(['Leadership & Administration', 'Research & Innovation', 'AI Technical & Engineering']);
const boardsOf = (dept) => [...S.boot.workspaces[dept].boards, S.boot.discussion, DEPT_TASKS_BOARD, ...(WT_DEPTS.has(dept) && canSeeWt() ? [WEEKLY_TESTS_BOARD] : [])];
const isClosed = (board, status) => (board.closed || []).includes(status);
const metaChips = (board, it) => board.fields.filter((f) => it.meta?.[f.key]).slice(0, 3).map((f) => chip(it.meta[f.key]));

const DT_STATUS = {
  proposed: ['Proposed', 'orange'], accepted: ['Accepted', 'blue'],
  doing: ['In progress', 'blue'], done: ['Done', 'green'], declined: ['Declined', 'red']
};
const dtChip = (st) => chip(...(DT_STATUS[st] || [st, '']));
const dtPrio = (p) => (p && p !== 'medium' ? chip(p, p === 'critical' ? 'red' : p === 'high' ? 'orange' : '') : null);
const canRespondDt = (t) => isAdmin() || S.me.councilDept === t.to_dept || !!S.me.canForward;
const canEditBodyDt = (t) => canRespondDt(t) || ((S.me.id === t.created_by || (!!S.me.councilDept && S.me.councilDept === t.from_dept)) && ['proposed', 'declined'].includes(t.status));

// =============== DIRECT DEPT TASK PROPOSALS (shared modal + board) ===============
export async function proposeDeptTaskModal(presetToDept, done) {
  const people = await members(), depts = S.boot.departments;
  const myDept = S.me.councilDept || (isAdmin() ? 'Super Admin' : '');
  const validTargets = depts.filter((d) => d !== myDept);
  const defTo = validTargets.includes(presetToDept) ? presetToDept : validTargets[0];
  modal((close) => {
    const fromSel = isAdmin() ? h('select', { class: 'in' }, ['Super Admin', ...depts].map((d) => h('option', { value: d, selected: d === 'Super Admin' }, d))) : null;
    const toSel = h('select', { class: 'in' }, validTargets.map((d) => h('option', { value: d, selected: d === defTo }, d)));
    const title = h('input', { class: 'in', maxLength: 160, placeholder: 'e.g. Design announcement poster for Friday hackathon' });
    const prio = h('select', { class: 'in' }, ['low', 'medium', 'high', 'critical'].map((p) => h('option', { value: p, selected: p === 'medium' }, p)));
    const due = h('input', { class: 'in', type: 'date' });
    const link = h('input', { class: 'in', type: 'url', placeholder: 'https://… (optional)' });
    const owner = h('select', { class: 'in' });
    const fillOwners = () => {
      const td = toSel.value;
      const ordered = [...people.filter((p) => p.dept === td), ...people.filter((p) => p.dept !== td)];
      owner.replaceChildren(h('option', { value: '' }, `Anyone in ${td}`), ...ordered.map((p) => h('option', { value: p.id }, `${p.name} · ${p.dept}`)));
    };
    fillOwners();
    const syncTargets = () => {
      if (!fromSel) return;
      const fd = fromSel.value, cur = toSel.value;
      const opts = depts.filter((d) => d !== fd);
      toSel.replaceChildren(...opts.map((d) => h('option', { value: d, selected: d === (opts.includes(cur) ? cur : opts[0]) }, d)));
      fillOwners();
    };
    fromSel && (fromSel.onchange = syncTargets);
    toSel.onchange = fillOwners;
    const desc = h('textarea', { class: 'in', placeholder: 'What needs to be done, deliverable, context…' });
    return h('div', { class: 'stack' },
      h('div', { class: 'up' }, 'Direct department task proposal'),
      h('h2', null, 'Propose task to a department'),
      h('div', { class: 'card tint-blue small' }, 'Goes straight to the receiving department and notifies its members immediately — no President or Admin approval needed.'),
      h('div', { class: 'grid2' },
        fromSel ? h('label', { class: 'f' }, 'From department', fromSel) : h('label', { class: 'f' }, 'From department', h('input', { class: 'in', value: myDept, disabled: true })),
        h('label', { class: 'f' }, 'To department', toSel)),
      h('label', { class: 'f' }, 'Task title *', title),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Priority', prio), h('label', { class: 'f' }, 'Due date', due)),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Suggested owner', owner), h('label', { class: 'f' }, 'Reference link', link)),
      h('label', { class: 'f' }, 'Details', desc),
      h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } },
        h('button', { class: 'btn white', onclick: close }, 'Cancel'),
        h('button', { class: 'btn', onclick: async (e) => {
          e.target.disabled = true;
          try {
            await api.post('/api/staff/dept-tasks', { from_dept: fromSel?.value, to_dept: toSel.value, title: title.value, description: desc.value, priority: prio.value, due_date: due.value, link: link.value, owner_id: owner.value ? Number(owner.value) : null });
            beep('ok'); toast(`Sent directly to ${toSel.value}`, 'ok'); close(); S.refreshBadges?.(); done?.();
          } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
        } }, 'Send to department')));
  }, { big: true });
}

export async function deptTaskModal(id, reload) {
  let t;
  try { t = await api.get('/api/staff/dept-tasks/' + id); } catch (e) { return toast(e.message, 'err'); }
  const people = await members(), depts = S.boot.departments;
  const responder = canRespondDt(t), bodyEditable = canEditBodyDt(t), isSender = S.me.id === t.created_by || (!!S.me.councilDept && S.me.councilDept === t.from_dept);
  modal((close) => {
    const toSel = h('select', { class: 'in', disabled: !bodyEditable }, depts.filter((d) => d !== t.from_dept).map((d) => h('option', { value: d, selected: d === t.to_dept }, d)));
    const title = h('input', { class: 'in', value: t.title, maxLength: 160, disabled: !bodyEditable });
    const status = h('select', { class: 'in', disabled: !responder }, Object.entries(DT_STATUS).map(([k, [lbl]]) => h('option', { value: k, selected: k === t.status }, lbl)));
    const prio = h('select', { class: 'in', disabled: !bodyEditable }, ['low', 'medium', 'high', 'critical'].map((p) => h('option', { value: p, selected: p === t.priority }, p)));
    const due = h('input', { class: 'in', type: 'date', value: t.due_date || '', disabled: !bodyEditable });
    const link = h('input', { class: 'in', type: 'url', value: t.link || '', placeholder: 'https://…', disabled: !bodyEditable });
    const ordered = [...people.filter((p) => p.dept === t.to_dept), ...people.filter((p) => p.dept !== t.to_dept)];
    const owner = h('select', { class: 'in', disabled: !bodyEditable }, h('option', { value: '' }, 'Unassigned'), ordered.map((p) => h('option', { value: p.id, selected: p.id === t.owner_id }, `${p.name} · ${p.dept}`)));
    const desc = h('textarea', { class: 'in', value: t.description || '', placeholder: 'Details, deliverables…', disabled: !bodyEditable });
    const decNote = h('textarea', { class: 'in', value: t.decision_note || '', placeholder: 'Optional acceptance note, or reason if declined…', style: { minHeight: '64px' }, disabled: !responder });

    const thread = h('div', { class: 'stack-s' });
    const paintThread = (comments) => mount(thread, comments.length ? comments.map((c) => h('div', { class: 'stack-s', style: { borderTop: '1px solid var(--line)', paddingTop: '8px' } },
      h('div', { class: 'tiny muted' }, h('b', null, c.user_name || 'Someone'), c.user_title ? ' · ' + c.user_title : '', c.user_dept ? ' (' + c.user_dept + ')' : '', ' · ' + fmtDateTime(c.created_at)),
      h('div', { class: 'small review-text' }, c.body))) : h('div', { class: 'small muted' }, 'No comments yet.'));
    paintThread(t.comments || []);

    const note = h('textarea', { class: 'in', placeholder: 'Write a comment…', style: { minHeight: '64px' } });
    const sendComment = h('button', { class: 'btn white sm', onclick: async (e) => {
      if (!note.value.trim()) return; e.target.disabled = true;
      try { await api.post(`/api/staff/dept-tasks/${t.id}/comments`, { body: note.value }); note.value = ''; const fresh = await api.get('/api/staff/dept-tasks/' + t.id); paintThread(fresh.comments); reload?.(); } catch (er) { toast(er.message, 'err'); }
      e.target.disabled = false;
    } }, 'Comment');

    const patch = async (payload, msg) => {
      try { await api.patch('/api/staff/dept-tasks/' + t.id, payload); beep('ok'); toast(msg, 'ok'); close(); S.refreshBadges?.(); reload?.(); }
      catch (er) { toast(er.message, 'err'); }
    };
    const quickBar = responder ? h('div', { class: 'rowf wrap' },
      t.status === 'proposed' ? [
        h('button', { class: 'btn sm', onclick: () => patch({ status: 'accepted', owner_id: owner.value ? Number(owner.value) : null, decision_note: decNote.value }, 'Task accepted') }, 'Accept'),
        h('button', { class: 'btn white sm', onclick: () => patch({ status: 'doing', owner_id: owner.value ? Number(owner.value) : null, decision_note: decNote.value }, 'Started') }, 'Accept & start'),
        h('button', { class: 'btn white danger sm', onclick: async () => { const why = decNote.value.trim() || await promptBox('Decline task proposal?', 'Tell the proposing department why', { okLabel: 'Decline' }); if (why) patch({ status: 'declined', decision_note: why }, 'Declined'); } }, 'Decline')
      ] : t.status === 'accepted' ? [
        h('button', { class: 'btn sm', onclick: () => patch({ status: 'doing' }, 'In progress') }, 'Start work'),
        h('button', { class: 'btn sm', onclick: () => patch({ status: 'done' }, 'Marked done') }, 'Mark done')
      ] : t.status === 'doing' ? [
        h('button', { class: 'btn sm', onclick: () => patch({ status: 'done' }, 'Marked done') }, 'Mark done')
      ] : null) : null;

    const canDelete = t.created_by === S.me.id || isAdmin() || !!S.me.canForward;
    const collect = () => ({ to_dept: toSel.value, title: title.value, description: desc.value, priority: prio.value, due_date: due.value, link: link.value, owner_id: owner.value ? Number(owner.value) : null, ...(responder ? { status: status.value, decision_note: decNote.value } : {}) });

    return h('div', { class: 'stack' },
      h('div', { class: 'rowf wrap' }, dtChip(t.status), chip(`${t.from_dept} → ${t.to_dept}`), dtPrio(t.priority), t.due_date ? dueChip(t.due_date, t.status === 'done') : null),
      h('h2', null, t.title),
      h('div', { class: 'tiny muted' }, `Proposed by ${t.creator_name || '?'} (${t.creator_title || t.from_dept}) · ${fmtDateTime(t.created_at)}`),
      quickBar,
      t.decision_note && !responder ? h('div', { class: 'card tint-orange small' }, h('b', null, `${t.to_dept} note: `), t.decision_note) : null,
      h('label', { class: 'f' }, 'Title', title),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'To department', toSel), h('label', { class: 'f' }, 'Status', status)),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Owner', owner), h('label', { class: 'f' }, 'Priority', prio)),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Due date', due), h('label', { class: 'f' }, 'Link', link)),
      t.link ? h('div', { class: 'small' }, '🔗 ', linkOut(t.link)) : null,
      h('label', { class: 'f' }, 'Details', desc),
      responder || t.decision_note ? h('label', { class: 'f' }, 'Response note', decNote) : null,
      h('div', { class: 'stack-s' }, h('div', { class: 'up' }, `Discussion (${t.comments?.length || 0})`), thread, note, h('div', null, sendComment)),
      h('div', { class: 'rowf wrap', style: { justifyContent: 'space-between' } },
        canDelete ? h('button', { class: 'btn white danger sm', onclick: async () => { if (await confirmBox('Delete this dept task?', '', 'Delete', true)) { await api.del('/api/staff/dept-tasks/' + t.id); close(); S.refreshBadges?.(); reload?.(); } } }, 'Delete') : h('span'),
        h('div', { class: 'rowf wrap' },
          h('button', { class: 'btn white', onclick: close }, 'Close'),
          isSender && !responder && t.status === 'declined' ? h('button', { class: 'btn', onclick: () => patch({ ...collect(), status: 'proposed' }, 'Re-proposed to ' + toSel.value) }, 'Edit & re-propose') : null,
          bodyEditable || responder ? h('button', { class: 'btn', onclick: () => patch(collect(), 'Saved') }, 'Save') : null)));
  }, { big: true });
}

function dtCard(t, reload, showRoute = true) {
  return h('div', { class: 'card tap stack-s', onclick: () => deptTaskModal(t.id, reload) },
    h('div', { class: 'rowf between wrap' }, h('b', { style: { fontSize: '16px' } }, t.title), h('div', { class: 'rowf wrap', style: { gap: '6px' } }, dtChip(t.status), dtPrio(t.priority), t.due_date ? dueChip(t.due_date, t.status === 'done') : null)),
    showRoute ? h('div', { class: 'rowf wrap small' }, chip(`${t.from_dept} → ${t.to_dept}`)) : null,
    t.description ? h('p', { class: 'small muted review-text', style: { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' } }, t.description) : null,
    h('div', { class: 'rowf between wrap tiny muted' },
      h('span', null, `By ${t.creator_name || '?'}${t.owner_name ? ' · Owner: ' + t.owner_name : ''}`),
      h('span', null, t.comments ? `💬 ${t.comments} · ` : '', fmtDate(t.updated_at))));
}

function deptTasksBoard(items, dept, reload) {
  const incoming = items.filter((x) => x.to_dept === dept);
  const outgoing = items.filter((x) => x.from_dept === dept);
  const sec = (label, list, emptyMsg) => h('div', { class: 'stack-s' },
    h('div', { class: 'up' }, `${label} (${list.length})`),
    list.length ? list.map((t) => dtCard(t, reload, true)) : h('div', { class: 'card empty small' }, emptyMsg));
  return h('div', { class: 'stack-l' },
    sec(`Incoming to ${dept}`, incoming, `No task proposals sent to ${dept} yet.`),
    sec(`Sent by ${dept}`, outgoing, `${dept} has not proposed tasks to other departments yet.`));
}

async function deptTasksPage(params) {
  const root = wide();
  const depts = S.boot.departments, myDept = S.me.councilDept;
  let filter = myDept ? 'mine' : 'all', deptPick = '';
  const draw = async () => {
    const rows = await api.get('/api/staff/dept-tasks');
    const needs = (t) => (myDept ? (t.to_dept === myDept && t.status === 'proposed') : t.status === 'proposed');
    const pick = {
      needs,
      in: (t) => (myDept ? t.to_dept === myDept : true),
      out: (t) => (myDept ? t.from_dept === myDept : true),
      mine: (t) => (myDept ? t.to_dept === myDept || t.from_dept === myDept : true),
      all: () => true
    };
    const tabs = [
      ['needs', myDept ? 'Needs dept response' : 'Pending proposals'],
      ...(myDept ? [['in', 'Incoming'], ['out', 'Sent by my dept'], ['mine', 'My dept']] : []),
      ['all', 'All']
    ];
    if (!pick[filter]) filter = 'all';
    const shown = rows.filter(pick[filter]).filter((t) => !deptPick || t.from_dept === deptPick || t.to_dept === deptPick);
    const deptSel = h('select', { class: 'in', style: { width: 'auto', minWidth: '210px' }, onchange: (e) => { deptPick = e.target.value; draw(); } },
      h('option', { value: '' }, 'All departments'), depts.map((d) => h('option', { value: d, selected: deptPick === d }, d)));
    mount(root, h('div', { class: 'stack-l' },
      h('div', { class: 'rowf between wrap' },
        h('div', null, h('h1', null, 'Direct department tasks'), h('p', { class: 'muted small', style: { marginTop: '4px', maxWidth: '64ch' } }, 'Propose tasks directly between council departments — notifies the target department immediately with no approval gate.')),
        h('button', { class: 'btn sm', onclick: () => proposeDeptTaskModal(null, draw) }, '📨 Propose task to dept')),
      h('div', { class: 'seg', style: { alignSelf: 'flex-start' } },
        h('button', { onclick: () => go('/s/reports') }, 'Student proposals'),
        h('button', { class: 'on', onclick: () => go('/s/dept-tasks') }, '📨 Direct dept tasks')),
      h('div', { class: 'rowf between wrap' },
        h('div', { class: 'tabs' }, tabs.map(([k, l]) => h('button', { class: 'tab' + (filter === k ? ' on' : ''), onclick: () => { filter = k; draw(); } }, `${l} (${rows.filter(pick[k]).length})`))),
        deptSel),
      shown.length ? h('div', { class: 'stack' }, shown.map((t) => dtCard(t, draw, true)))
        : h('div', { class: 'card empty' }, h('div', { class: 'big' }, '📨'), h('p', null, 'No cross-department task proposals here yet.'))));
  };
  await draw();
  if (params.id && !draw.opened) { draw.opened = true; deptTaskModal(params.id, draw); }
  return root;
}

// =============== WORKSPACE ===============
async function workspaceView(params) {
  const depts = S.boot.departments;
  const openItem = params.id ? await api.get('/api/staff/ws/items/' + params.id) : null;
  let idx = params.idx != null ? Number(params.idx) : openItem ? depts.indexOf(openItem.dept) : Math.max(0, depts.indexOf(S.me.councilDept));
  let boardIdx = openItem ? Math.max(0, boardsOf(openItem.dept).findIndex((b) => b.kind === openItem.kind)) : 0;
  const root = wide();
  const draw = async () => {
    const dept = depts[idx], ws = S.boot.workspaces[dept], boards = boardsOf(dept), board = boards[Math.min(boardIdx, boards.length - 1)];
    const [items, deptTasks, people, pulse, wtNode] = await Promise.all([
      api.get('/api/staff/ws/items?dept=' + encodeURIComponent(dept)),
      api.get('/api/staff/dept-tasks?dept=' + encodeURIComponent(dept)),
      members(),
      idx === 0 ? api.get('/api/staff/ws/overview') : null,
      board.kind === 'weekly_tests' ? weeklyTestsSection(draw) : null]);
    const mine = people.filter((p) => p.dept === dept), editable = canEdit(dept);
    const inBoard = items.filter((i) => i.kind === board.kind);
    const duties = [...new Set(mine.map((m) => m.title))].map((t) => ({ title: t, info: S.boot.meta.roles[t] })).filter((x) => x.info);
    const reload = () => draw();
    mount(root, h('div', { class: 'stack-l' },
      h('div', { class: 'rowf between wrap', style: { alignItems: 'flex-start' } },
        h('div', null, h('div', { class: 'rowf' }, h('span', { style: { fontSize: '26px' } }, ws.icon), h('h1', null, dept)), h('p', { class: 'muted small', style: { marginTop: '6px', maxWidth: '70ch' } }, ws.tagline)),
        h('button', { class: 'btn white sm', onclick: () => proposeDeptTaskModal(dept !== S.me.councilDept ? dept : null, reload) }, '📨 Propose task to dept')),
      h('div', { class: 'tabs' }, depts.map((d, i) => h('button', { class: 'tab' + (i === idx ? ' on' : ''), onclick: () => { idx = i; boardIdx = 0; draw(); } }, S.boot.workspaces[d].icon + ' ' + d + (d === S.me.councilDept ? ' (yours)' : '')))),
      !editable && board.kind !== 'dept_tasks' ? h('div', { class: 'card tint-blue small' }, `You can read and comment here. Only ${dept} members and the President/VP can add or change items — or use "Propose task to dept" above to send them a task directly.`) : null,
      h('div', { class: 'card stack' }, h('div', { class: 'rowf wrap' }, h('div', { class: 'up', style: { marginRight: '4px' } }, 'People'), mine.map((m) => h('span', { class: 'rowf', style: { gap: '6px' } }, avatar(m, 'sm'), h('span', { class: 'small' }, h('b', null, m.name), h('span', { class: 'muted' }, ' · ' + m.title))))),
        duties.length ? h('details', null, h('summary', { class: 'small', style: { cursor: 'pointer', fontWeight: 600 } }, 'Responsibilities'), h('div', { class: 'grid2', style: { marginTop: '10px' } }, duties.map((d) => h('div', { class: 'stack-s' }, h('b', { class: 'small' }, d.title), h('ul', { style: { margin: 0, paddingLeft: '18px' } }, d.info.duties.map((x) => h('li', { class: 'small muted' }, x))), d.info.authority ? h('div', { class: 'tiny muted' }, d.info.authority) : null)))) : null),
      pulse ? pulseCard(pulse, (i) => { idx = i; boardIdx = 0; draw(); }) : null,
      h('div', { class: 'tabs' }, boards.map((b, i) => h('button', { class: 'tab' + (i === boardIdx ? ' on' : ''), onclick: () => { boardIdx = i; draw(); } }, `${b.icon} ${b.label}${b.kind === 'weekly_tests' ? '' : ` (${b.kind === 'dept_tasks' ? deptTasks.length : items.filter((x) => x.kind === b.kind).length})`}`))),
      h('div', { class: 'rowf between wrap' }, h('p', { class: 'muted small', style: { maxWidth: '70ch' } }, board.hint, (board.public || []).length ? ` Items marked ${board.statuses.filter((s) => board.public.includes(s.id)).map((s) => s.label).join(' / ')} are shown to students.` : ''),
        board.kind === 'weekly_tests' ? h('a', { class: 'btn white sm', href: '#/s/weekly-tests' }, 'Open full view')
          : board.kind === 'dept_tasks' ? h('button', { class: 'btn sm', onclick: () => proposeDeptTaskModal(dept !== S.me.councilDept ? dept : null, reload) }, icon('plus'), 'Propose task')
          : editable ? h('button', { class: 'btn sm', onclick: () => itemModal(dept, board, null, reload) }, icon('plus'), 'New') : null),
      board.kind === 'weekly_tests' ? wtNode
        : board.kind === 'dept_tasks' ? deptTasksBoard(deptTasks, dept, reload) : h('div', { class: 'kanban' }, board.statuses.map((s) => { const col = inBoard.filter((i) => i.status === s.id);
        return h('div', { class: 'kcol' }, h('div', { class: 'khead' }, h('span', null, s.label, (board.public || []).includes(s.id) ? ' · visible to students' : ''), chip(col.length)),
          col.length ? col.map((it) => card(it, board, () => openFull(it.id, dept, board, reload))) : h('div', { class: 'tiny muted', style: { padding: '4px 6px 8px' } }, 'Nothing here')); }))));
    if (openItem && !draw.opened) { draw.opened = true; openFull(openItem.id, openItem.dept, boardsOf(openItem.dept).find((b) => b.kind === openItem.kind), reload); }
  };
  await draw(); return root;
}

const card = (it, board, onOpen) => h('button', { class: 'wscard', onclick: onOpen },
  h('div', { class: 't' }, it.pinned ? icon('pin') : null, it.title),
  h('div', { class: 'rowf wrap', style: { gap: '6px' } }, ...metaChips(board, it), it.due_date ? dueChip(it.due_date, isClosed(board, it.status)) : null, it.comments ? chip('💬 ' + it.comments) : null),
  it.owner_name ? h('div', { class: 'tiny muted' }, 'Owner: ' + it.owner_name) : null);

function pulseCard(p, pick) {
  return h('div', { class: 'card stack' }, h('div', { class: 'rowf between wrap' }, h('h3', null, 'Council pulse'), h('div', { class: 'rowf wrap', style: { gap: '6px' } }, chip(`${p.proposals.submitted} proposals with the President/VP`, p.proposals.submitted ? 'orange' : ''), chip(`${p.proposals.forwarded} with the Super Admin`, p.proposals.forwarded ? 'orange' : ''), p.proposals.deptTasks ? chip(`${p.proposals.deptTasks} pending dept tasks`, 'blue') : null, h('a', { class: 'small', href: '#/s/dept-tasks' }, 'Dept tasks'), h('a', { class: 'small', href: '#/s/reports' }, 'Proposals'))),
    h('div', { class: 'grid3', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' } }, p.depts.map((d, i) => h('button', { class: 'wscard', onclick: () => pick(i) }, h('b', null, S.boot.workspaces[d.dept].icon + ' ' + d.dept),
      h('div', { class: 'rowf wrap', style: { gap: '6px' } }, chip(`${d.open} open`), d.incomingTasks ? chip(`${d.incomingTasks} dept tasks`, 'blue') : null, d.overdue ? chip(`${d.overdue} overdue`, 'red') : null, d.discussions ? chip(`${d.discussions} discussions`) : null)))),
    p.recent.length ? h('div', { class: 'stack-s' }, h('div', { class: 'up' }, 'Latest activity'), p.recent.map((r) => h('a', { href: `#/s/workspace/item/${r.id}`, class: 'small', style: { textDecoration: 'none' } }, h('span', { class: 'muted' }, fmtDate(r.updated_at) + ' · ' + r.dept + ' · '), h('b', null, r.title)))) : null);
}

async function openFull(id, dept, board, reload) {
  try { itemModal(dept, board, await api.get('/api/staff/ws/items/' + id), reload); } catch (e) { toast(e.message, 'err'); }
}

// create / edit / discuss one item
async function itemModal(dept, board, item, reload) {
  const people = await members(), editable = canEdit(dept), isNew = !item;
  modal((close) => {
    const val = (k) => item?.[k] ?? '';
    const title = h('input', { class: 'in', value: val('title'), maxLength: 160, placeholder: board.kind === 'discussion' ? 'What do you want to talk about?' : 'Title', disabled: !editable });
    const status = h('select', { class: 'in', disabled: !editable }, board.statuses.map((s) => h('option', { value: s.id, selected: (item?.status || board.statuses[0].id) === s.id }, s.label)));
    const owner = h('select', { class: 'in', disabled: !editable }, h('option', { value: '' }, 'No owner'), people.map((p) => h('option', { value: p.id, selected: item?.owner_id === p.id }, `${p.name} (${p.title})`)));
    const due = h('input', { class: 'in', type: 'date', value: val('due_date') || '', disabled: !editable });
    const link = h('input', { class: 'in', type: 'url', placeholder: 'https://…', value: val('link') || '', disabled: !editable });
    const body = h('textarea', { class: 'in', value: val('body') || '', placeholder: 'Details, links, what you found, what is needed…', disabled: !editable });
    const metaEls = Object.fromEntries(board.fields.map((f) => [f.key, f.type === 'select'
      ? h('select', { class: 'in', disabled: !editable }, h('option', { value: '' }, '—'), f.options.map((o) => h('option', { value: o, selected: item?.meta?.[f.key] === o }, o)))
      : h('input', { class: 'in', value: item?.meta?.[f.key] || '', disabled: !editable, maxLength: 300 })]));
    const thread = h('div', { class: 'stack-s' });
    const paintThread = (comments) => mount(thread, comments.length ? comments.map((c) => h('div', { class: 'stack-s', style: { borderTop: '1px solid var(--line)', paddingTop: '8px' } }, h('div', { class: 'tiny muted' }, h('b', null, c.user_name || 'Someone'), c.user_title ? ' · ' + c.user_title : '', ' · ' + fmtDateTime(c.created_at)), h('div', { class: 'small review-text' }, c.body))) : h('div', { class: 'small muted' }, 'No comments yet. Start the conversation.'));
    if (item) paintThread(item.comments || []);
    const note = h('textarea', { class: 'in', placeholder: 'Write a comment…', style: { minHeight: '64px' } });
    const send = h('button', { class: 'btn white sm', onclick: async (e) => {
      if (!note.value.trim()) return; e.target.disabled = true;
      try { await api.post(`/api/staff/ws/items/${item.id}/comments`, { body: note.value }); note.value = ''; const fresh = await api.get('/api/staff/ws/items/' + item.id); paintThread(fresh.comments); reload(); } catch (er) { toast(er.message, 'err'); }
      e.target.disabled = false;
    } }, 'Comment');
    const save = h('button', { class: 'btn', onclick: async (e) => {
      e.target.disabled = true;
      const payload = { dept, kind: board.kind, title: title.value, body: body.value, link: link.value, status: status.value, owner_id: owner.value ? Number(owner.value) : null, due_date: due.value, meta: Object.fromEntries(Object.entries(metaEls).map(([k, el]) => [k, el.value])) };
      try { if (isNew) await api.post('/api/staff/ws/items', payload); else await api.patch('/api/staff/ws/items/' + item.id, payload); beep('ok'); toast(isNew ? 'Added' : 'Saved', 'ok'); close(); reload(); } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
    } }, isNew ? 'Add' : 'Save changes');
    const canDelete = item && editable && (item.created_by === S.me.id || isAdmin() || S.me.canForward);
    return h('div', { class: 'stack' }, h('div', { class: 'up' }, `${dept} · ${board.label}`), h('h2', null, isNew ? `New: ${board.label.toLowerCase()}` : item.title),
      h('label', { class: 'f' }, 'Title', title), h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Status', status), h('label', { class: 'f' }, 'Owner', owner)),
      board.fields.length ? h('div', { class: 'grid2' }, board.fields.map((f) => h('label', { class: 'f' }, f.label, metaEls[f.key]))) : null,
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Date / deadline', due), h('label', { class: 'f' }, 'Link', link)), h('label', { class: 'f' }, 'Details', body),
      item ? h('div', { class: 'stack-s' }, h('div', { class: 'up' }, `Discussion (${item.comments?.length || 0})`), thread, note, h('div', null, send)) : null,
      h('div', { class: 'rowf wrap', style: { justifyContent: 'space-between' } },
        h('div', { class: 'rowf wrap' }, canDelete ? h('button', { class: 'btn white danger sm', onclick: async () => { if (await confirmBox('Delete this item?', 'Its comments go with it.', 'Delete', true)) { try { await api.del('/api/staff/ws/items/' + item.id); close(); reload(); } catch (er) { toast(er.message, 'err'); } } } }, 'Delete') : null,
          item && board.kind === 'idea' && S.me.role === 'council' ? h('button', { class: 'btn white sm', onclick: async () => { try { const r = await api.post(`/api/staff/ws/items/${item.id}/proposal`); close(); toast('Draft proposal created', 'ok'); go(`/s/reports/${r.id}/edit`); } catch (er) { toast(er.message, 'err'); } } }, 'Turn into proposal') : null),
        h('div', { class: 'rowf' }, h('button', { class: 'btn white', onclick: close }, 'Close'), editable ? save : null)));
  }, { big: true });
}

// =============== UPDATES (students) ===============
async function updatesView() {
  const rows = await api.get('/api/updates');
  return h('div', { class: 'main' }, h('div', { class: 'stack' }, h('div', null, h('h1', null, 'Updates'), h('p', { class: 'muted small', style: { marginTop: '4px' } }, 'Opportunities and announcements from the Student Council: hackathons, certifications, free credits, workshops and news.')),
    rows.length ? rows.map((r) => h('div', { class: 'card stack-s' }, h('div', { class: 'rowf between wrap' }, h('b', { style: { fontSize: '16px' } }, r.title), h('div', { class: 'rowf wrap', style: { gap: '6px' } }, chip(r.kind === 'program' ? (r.meta.type || 'Opportunity') : 'Announcement', 'green'), r.meta.cost ? chip(r.meta.cost) : null, r.status === 'running' ? chip('Happening now', 'orange') : null, r.due_date ? dueChip(r.due_date) : null)),
      r.body ? h('p', { class: 'review-text small' }, r.body) : null, r.meta.organiser || r.meta.eligibility ? h('div', { class: 'tiny muted' }, [r.meta.organiser && `By ${r.meta.organiser}`, r.meta.eligibility && `Open to: ${r.meta.eligibility}`].filter(Boolean).join(' · ')) : null,
      h('div', { class: 'rowf between wrap' }, r.link ? h('a', { class: 'btn sm', href: r.link, target: '_blank', rel: 'noopener noreferrer' }, 'Open', icon('external')) : h('span'), h('span', { class: 'tiny muted' }, `Posted ${fmtDate(r.updated_at)}${r.author ? ' by ' + r.author : ''}`))))
      : h('div', { class: 'card empty' }, h('div', { class: 'big' }, icon('inbox')), h('p', null, 'Nothing yet. New opportunities and announcements will appear here.'))));
}

export const workspaceRoutes = [
  { path: '/s/workspace', render: workspaceView, staff: true, title: 'Workspace' },
  { path: '/s/workspace/d/:idx', render: workspaceView, staff: true, title: 'Workspace' },
  { path: '/s/workspace/item/:id', render: workspaceView, staff: true, title: 'Workspace' },
  { path: '/s/dept-tasks', render: deptTasksPage, staff: true, title: 'Department tasks' },
  { path: '/s/dept-tasks/:id', render: deptTasksPage, staff: true, title: 'Department task' },
  { path: '/updates', render: updatesView, learner: true, title: 'Updates' }
];
