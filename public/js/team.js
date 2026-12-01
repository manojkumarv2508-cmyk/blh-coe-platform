import { api } from './api.js';
import { h, mount, toast, modal, confirmBox, promptBox, beep, confetti, icon, chip, dueChip, fmtDate, fmtDateTime, linkOut, avatar } from './ui.js';
import { S, isAdmin } from './state.js';

const PRIO = { low: ['', 'Low'], medium: ['orange', 'Medium'], high: ['red', 'High'] };
const TASK_ST = { proposed: ['orange', 'Proposed'], todo: ['', 'To do'], doing: ['blue', 'In progress'], done: ['green', 'Done'], declined: ['red', 'Declined'] };
const PROJ_ST = { assigned: ['', 'Assigned'], submitted: ['orange', 'Submitted'], approved: ['green', 'Approved'], rework: ['red', 'Needs rework'] };

const stChip = (map, k) => { const [c, t] = map[k] || ['', k]; return chip(t, c); };

function teamTaskModal(mode, members, defaults, done) {
  const isAssign = mode === 'assigned';
  const titleText = defaults?.modeTitle || (isAssign ? 'Assign team task' : 'Propose a task for your team');
  const picked = new Set(defaults?.assignees || []);
  modal((close) => {
    const title = h('input', { class: 'in', placeholder: isAssign ? 'e.g. Build baseline RAG pipeline' : 'e.g. Add evaluation test cases for Day 12', value: defaults?.title || '', maxLength: 160 });
    const desc = h('textarea', { class: 'in', placeholder: 'What needs to be built or checked? Any acceptance notes.', value: defaults?.description || '' });
    const prio = h('select', { class: 'in' }, [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']].map(([v, l]) => h('option', { value: v, selected: (defaults?.priority || 'medium') === v }, l)));
    const due = h('input', { class: 'in', type: 'date', value: defaults?.due_date || '' });
    const link = h('input', { class: 'in', type: 'url', placeholder: 'https://… (optional)', value: defaults?.link || '' });
    const pickBox = h('div', { class: 'rowf wrap', style: { gap: '8px' } });
    const drawPicks = () => mount(pickBox,
      members.map((m) => {
        const on = picked.has(m.id);
        return h('button', { type: 'button', class: 'tab' + (on ? ' on' : ''), onclick: () => { on ? picked.delete(m.id) : picked.add(m.id); drawPicks(); } }, m.name);
      }));
    drawPicks();
    const hint = isAssign
      ? (picked.size ? `Assigned to ${picked.size} selected member(s). Visible to the entire team.` : 'Leave unselected to assign to all team members.')
      : 'Every member in your team can see proposed tasks. The Team Leader can accept and assign them.';
    return h('div', { class: 'stack' },
      h('h2', null, titleText),
      h('p', { class: 'small muted' }, hint),
      h('label', { class: 'f' }, 'Task title', title),
      h('label', { class: 'f' }, 'Details', desc),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Priority', prio), h('label', { class: 'f' }, 'Due date (optional)', due)),
      h('label', { class: 'f' }, 'Reference link (optional)', link),
      h('div', { class: 'stack-s' }, h('div', { class: 'up' }, isAssign ? 'Assign to team member(s)' : 'Suggest owner(s) (optional)'), pickBox),
      h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } },
        h('button', { class: 'btn white', onclick: close }, 'Cancel'),
        h('button', { class: 'btn', onclick: async (e) => {
          e.target.disabled = true;
          try {
            const payload = { title: title.value, description: desc.value, priority: prio.value, due_date: due.value, link: link.value, assignees: [...picked] };
            if (defaults?.decideProposalId) await api.post(`/api/me/team/tasks/${defaults.decideProposalId}/decide`, { decision: 'accept', assignees: [...picked] });
            else await api.post(isAssign ? '/api/me/team/tasks' : '/api/me/team/proposals', payload);
            close(); beep('ok'); toast(isAssign ? 'Task assigned to team' : 'Task proposed to your team', 'ok'); done();
          } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
        } }, isAssign ? 'Assign task' : 'Propose task')));
  });
}

// =============== LEARNER TEAM SECTION ===============
async function teamView() {
  const root = h('div', { class: 'main' });
  let filter = 'all';

  const load = async () => {
    const data = await api.get('/api/me/team');
    if (!data.team) {
      mount(root, h('div', { class: 'stack' },
        h('div', null, h('h1', null, 'Your Team'), h('p', { class: 'muted small', style: { marginTop: '4px' } }, 'Weekly team projects, teammates, and shared tasks.')),
        h('div', { class: 'card empty' }, h('div', { class: 'big' }, icon('users')), h('h3', null, 'No team assigned yet'), h('p', { class: 'small muted', style: { marginTop: '6px' } }, 'The Student Council or Super Admin will assign you to your team and Team Leader soon.'))));
      return;
    }

    const { team, members, projects, tasks } = data;
    const byId = new Map(members.map((m) => [m.id, m]));
    const leader = team.isLeader;
    const counts = {
      all: tasks.length,
      assigned: tasks.filter((t) => t.kind === 'assigned' && t.status !== 'done').length,
      proposed: tasks.filter((t) => t.status === 'proposed').length,
      done: tasks.filter((t) => t.status === 'done' || t.status === 'declined').length
    };
    const matchTask = (t) => {
      if (filter === 'assigned') return t.kind === 'assigned' && t.status !== 'done';
      if (filter === 'proposed') return t.status === 'proposed';
      if (filter === 'done') return t.status === 'done' || t.status === 'declined';
      return true;
    };
    const shown = tasks.filter(matchTask);

    const projectCard = (p) => {
      const box = h('div', { class: 'card stack' + (p.status === 'rework' ? ' tint-red' : '') },
        h('div', { class: 'rowf between wrap' },
          h('div', { class: 'rowf wrap' }, chip(`Week ${p.week}`, 'purple'), stChip(PROJ_ST, p.status), dueChip(p.due_date, p.status === 'approved')),
          leader ? chip('👑 Leader submit', 'green') : null),
        h('div', null, h('h3', null, p.title), p.description ? h('p', { class: 'small muted review-text', style: { marginTop: '4px' } }, p.description) : null),
        p.feedback ? h('div', { class: 'card tint-orange small' }, h('b', null, 'Mentor feedback: '), h('span', { class: 'review-text' }, p.feedback)) : null,
        p.repo_url ? h('div', { class: 'card tint-blue small stack-s' },
          h('div', { class: 'rowf between wrap' }, h('b', null, 'Submitted GitHub Repo'), p.submitted_at ? h('span', { class: 'tiny muted' }, `${p.submitted_by_name || team.leaderName} · ${fmtDateTime(p.submitted_at)}`) : null),
          linkOut(p.repo_url, p.repo_url),
          p.notes ? h('div', { class: 'muted review-text' }, p.notes) : null) : null);

      if (leader && p.status !== 'approved') {
        const repoIn = h('input', { class: 'in', type: 'url', placeholder: 'https://github.com/your-team/weekly-project', value: p.repo_url || '' });
        const notesIn = h('textarea', { class: 'in', placeholder: 'Optional submission notes (architecture, demo steps, teammate contributions)', style: { minHeight: '64px' }, value: p.notes || '' });
        const btn = h('button', { class: 'btn', onclick: async () => {
          btn.disabled = true;
          try { await api.post(`/api/me/team/projects/${p.id}/submit`, { repo_url: repoIn.value, notes: notesIn.value }); beep('win'); confetti(40); toast('GitHub repo submitted for your team', 'ok'); load(); }
          catch (e) { toast(e.message, 'err'); btn.disabled = false; }
        } }, p.repo_url ? 'Update GitHub Repo' : 'Submit GitHub Repo');
        box.append(h('div', { class: 'stack-s', style: { borderTop: '1px solid var(--line)', paddingTop: '12px' } },
          h('label', { class: 'f' }, 'Team Leader · GitHub Repo Link', repoIn),
          h('label', { class: 'f' }, 'Notes (optional)', notesIn),
          h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } }, btn)));
      } else if (!leader) {
        box.append(h('div', { class: 'small muted rowf' }, icon('lock'), h('span', null, `Only Team Lead (${team.leaderName}) can submit or update the GitHub repo link.`)));
      }
      return box;
    };

    const taskCard = (t) => {
      const owners = t.assignees.map((id) => byId.get(id)).filter(Boolean);
      const isMine = t.assignees.includes(S.me.id);
      const canToggle = t.kind === 'assigned' && (leader || isMine);
      const canDel = leader || (t.created_by === S.me.id && t.status === 'proposed');
      return h('div', { class: 'card stack-s' + (t.status === 'declined' ? ' tint-red' : '') },
        h('div', { class: 'rowf between wrap' },
          h('div', { class: 'rowf wrap' }, chip(t.kind === 'proposal' ? '💡 Proposed' : '🎯 Assigned', t.kind === 'proposal' ? 'blue' : ''), stChip(TASK_ST, t.status), chip(PRIO[t.priority]?.[1] || t.priority, PRIO[t.priority]?.[0] || '')),
          dueChip(t.due_date, t.status === 'done')),
        h('b', { style: { fontSize: '15.5px' } }, t.title),
        t.description ? h('p', { class: 'small muted review-text' }, t.description) : null,
        t.link ? h('div', { class: 'small' }, '🔗 ', linkOut(t.link, 'Reference link')) : null,
        h('div', { class: 'rowf wrap tiny muted', style: { gap: '8px' } },
          h('span', null, `${t.kind === 'proposal' ? 'Proposed' : 'Added'} by `, h('b', null, t.creator_name || 'Member')),
          owners.length ? h('span', null, `· ${t.kind === 'proposal' ? 'Suggested for' : 'Assigned to'}: `, owners.map((o) => o.name.split(' ')[0]).join(', ')) : null,
          t.decision_note ? h('span', null, `· Leader note: ${t.decision_note}`) : null),
        h('div', { class: 'rowf between wrap', style: { marginTop: '4px' } },
          canToggle ? h('div', { class: 'seg' }, [['todo', 'To do'], ['doing', 'Doing'], ['done', 'Done']].map(([k, l]) =>
            h('button', { class: t.status === k ? 'on' : '', onclick: async () => { await api.patch(`/api/me/team/tasks/${t.id}/status`, { status: k }); toast('Updated', 'ok'); load(); } }, l))) : h('span'),
          h('div', { class: 'rowf wrap' },
            leader && t.status === 'proposed' ? [
              h('button', { class: 'btn sm', onclick: () => teamTaskModal('assigned', members, { decideProposalId: t.id, modeTitle: `Accept & Assign: ${t.title}`, assignees: t.assignees }, load) }, 'Accept & Assign'),
              h('button', { class: 'btn white danger sm', onclick: async () => { const note = await promptBox('Decline proposal?', 'Optional feedback for your teammate', { okLabel: 'Decline' }); if (note !== null) { await api.post(`/api/me/team/tasks/${t.id}/decide`, { decision: 'decline', note }); toast('Declined'); load(); } } }, 'Decline')
            ] : null,
            canDel ? h('button', { class: 'iconbtn', style: { width: '34px', height: '34px' }, 'aria-label': 'Delete task', onclick: async () => { if (await confirmBox('Delete this team task?', '', 'Delete', true)) { await api.del(`/api/me/team/tasks/${t.id}`); toast('Removed'); load(); } } }, icon('x')) : null)));
    };

    mount(root, h('div', { class: 'stack-l' },
      h('div', { class: 'card green stack-s' },
        h('div', { class: 'rowf between wrap' },
          h('div', { class: 'up', style: { color: 'rgba(255,255,255,.65)' } }, 'Your team'),
          leader ? chip('👑 Team Leader View · Extra Powers', 'inv') : chip(`${members.length} members`)),
        h('h1', null, team.name),
        h('div', { class: 'rowf wrap', style: { gap: '10px', opacity: .9 } },
          h('span', { class: 'small' }, 'Team Lead: ', h('b', null, team.leaderName, leader ? ' (you)' : '')),
          h('span', { class: 'small' }, `· ${members.length} member${members.length === 1 ? '' : 's'}`),
          h('span', { class: 'small' }, `· ${projects.length} weekly project${projects.length === 1 ? '' : 's'}`)),
        leader ? h('div', { class: 'tiny', style: { opacity: .75 } }, 'Extra powers enabled: submit weekly project GitHub repo links, assign tasks to teammates, and accept or decline member task proposals.') : null),

      h('div', { class: 'card stack-s' },
        h('div', { class: 'rowf between wrap' }, h('h3', null, `Team members (${members.length})`), h('span', { class: 'tiny muted' }, `Team Lead: ${team.leaderName}`)),
        h('div', { class: 'grid2' }, members.map((m) => h('div', { class: 'rowf', style: { padding: '8px 10px', borderRadius: '12px', background: m.id === team.leaderId ? 'var(--soft)' : 'var(--bg)', border: '1px solid var(--line)' } },
          avatar(m, 'sm'),
          h('div', { class: 'grow', style: { minWidth: 0 } },
            h('div', { class: 'rowf wrap', style: { gap: '6px' } }, h('b', { class: 'small' }, m.name, m.id === S.me.id ? ' (you)' : ''), m.id === team.leaderId ? chip('👑 Team Lead', 'green') : null),
            h('div', { class: 'tiny muted' }, [m.usn, m.department, m.shift ? 'Shift ' + m.shift : null].filter(Boolean).join(' · ') || 'Team member')))))),

      h('div', { class: 'stack' },
        h('div', { class: 'rowf between wrap' }, h('h2', null, `Assigned weekly projects (${projects.length})`), h('span', { class: 'tiny muted' }, leader ? 'Only you (Team Lead) can submit repos' : `Submitted by Team Lead (${team.leaderName})`)),
        projects.length ? projects.map(projectCard) : h('div', { class: 'card empty' }, h('div', { class: 'big' }, '📦'), h('p', null, 'No weekly project has been assigned to your team yet.'))),

      h('div', { class: 'stack' },
        h('div', { class: 'rowf between wrap' },
          h('div', null, h('h2', null, 'Team tasks & proposals'), h('p', { class: 'tiny muted' }, `Visible to all ${members.length} members in ${team.name}`)),
          h('div', { class: 'rowf wrap' },
            h('button', { class: 'btn white sm', onclick: () => teamTaskModal('proposal', members, null, load) }, '+ Propose task'),
            leader ? h('button', { class: 'btn sm', onclick: () => teamTaskModal('assigned', members, null, load) }, '+ Assign task') : null)),
        h('div', { class: 'tabs' }, [['all', 'All'], ['assigned', 'Assigned'], ['proposed', 'Proposed'], ['done', 'Done']].map(([k, l]) =>
          h('button', { class: 'tab' + (filter === k ? ' on' : ''), onclick: () => { filter = k; load(); } }, `${l} (${counts[k]})`))),
        shown.length ? shown.map(taskCard) : h('div', { class: 'card empty' }, h('div', { class: 'big' }, '🎯'), h('p', null, filter === 'proposed' ? 'No pending task proposals.' : 'No tasks here yet. Any member can propose a task!')))));
  };

  await load();
  return root;
}

// =============== STAFF / COUNCIL: TEAMS & WEEKLY PROJECTS ===============
function teamEditorModal(team, allLearners, done) {
  const edit = !!team;
  const memberSet = new Set(team ? team.members.map((m) => m.id) : []);
  let leaderId = team?.leader_id || '';
  modal((close) => {
    const nameIn = h('input', { class: 'in', placeholder: 'e.g. Team 1 · Neural Builders', value: team?.name || '', maxLength: 80 });
    const leadSel = h('select', { class: 'in', onchange: (e) => {
      leaderId = e.target.value ? Number(e.target.value) : '';
      if (leaderId) memberSet.add(leaderId);
      paintList();
    } });
    const countEl = h('span', { class: 'chip' });
    const listBox = h('div', { class: 'stack-s', style: { maxHeight: '260px', overflow: 'auto', border: '1px solid var(--line)', borderRadius: '12px', padding: '10px' } });
    const paintSelect = () => mount(leadSel, h('option', { value: '' }, 'No Team Lead yet'),
      allLearners.map((u) => h('option', { value: u.id, selected: u.id === leaderId }, `${u.name}${u.team_name && u.team_id !== team?.id ? ` (${u.team_name})` : ''}`)));
    const paintList = () => {
      countEl.textContent = `${memberSet.size} selected`;
      mount(listBox, allLearners.map((u) => {
        const checked = memberSet.has(u.id);
        return h('label', { class: 'rowf small', style: { cursor: 'pointer', padding: '4px 0' } },
          h('input', { type: 'checkbox', checked, style: { width: '18px', height: '18px' }, onchange: (e) => {
            if (e.target.checked) memberSet.add(u.id);
            else { memberSet.delete(u.id); if (leaderId === u.id) { leaderId = ''; paintSelect(); } }
            countEl.textContent = `${memberSet.size} selected`;
          } }),
          avatar(u, 'sm'),
          h('span', { class: 'grow' }, u.name, u.usn ? ` · ${u.usn}` : ''),
          u.id === leaderId ? chip('👑 Lead', 'green') : u.team_name && u.team_id !== team?.id ? chip(u.team_name) : null);
      }));
    };
    paintSelect(); paintList();
    return h('div', { class: 'stack' },
      h('h2', null, edit ? `Edit ${team.name}` : 'Create team'),
      h('label', { class: 'f' }, 'Team name', nameIn),
      h('label', { class: 'f' }, 'Team Leader (gets GitHub repo submit & task assignment powers)', leadSel),
      h('div', { class: 'rowf between' }, h('span', { class: 'up' }, 'Team members'), countEl),
      listBox,
      h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } },
        h('button', { class: 'btn white', onclick: close }, 'Cancel'),
        h('button', { class: 'btn', onclick: async (e) => {
          e.target.disabled = true;
          try {
            const payload = { name: nameIn.value, leaderId: leaderId || null, memberIds: [...memberSet] };
            if (edit) await api.patch(`/api/staff/teams/${team.id}`, payload);
            else await api.post('/api/staff/teams', payload);
            close(); beep('ok'); toast(edit ? 'Team saved' : 'Team created', 'ok'); done();
          } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
        } }, edit ? 'Save team' : 'Create team')));
  }, { big: true });
}

function assignProjectModal(teams, presets, defaultTeamId, done) {
  modal((close) => {
    const teamSel = h('select', { class: 'in' },
      h('option', { value: 'all', selected: defaultTeamId === 'all' }, `All teams (${teams.length})`),
      teams.map((t) => h('option', { value: t.id, selected: String(defaultTeamId) === String(t.id) }, `${t.name} (${t.members.length} members)`)));
    const weekSel = h('select', { class: 'in' }, [1, 2, 3, 4, 5, 6, 7].map((w) => h('option', { value: w }, `Week ${w}`)));
    const titleIn = h('input', { class: 'in', maxLength: 180 });
    const descIn = h('textarea', { class: 'in' });
    const dueIn = h('input', { class: 'in', type: 'date' });
    const fillPreset = () => {
      const p = presets.find((x) => Number(x.week) === Number(weekSel.value));
      if (p) { titleIn.value = `Week ${p.week}: ${p.build}`; descIn.value = `Team weekly project (Days ${p.days}): ${p.build}`; }
    };
    weekSel.onchange = fillPreset;
    fillPreset();
    return h('div', { class: 'stack' },
      h('h2', null, 'Assign weekly project'),
      h('p', { class: 'small muted' }, 'Only each team’s Team Leader will be able to submit the GitHub Repo link.'),
      h('div', { class: 'grid2' }, h('label', { class: 'f' }, 'Target team', teamSel), h('label', { class: 'f' }, 'Week', weekSel)),
      h('label', { class: 'f' }, 'Project title', titleIn),
      h('label', { class: 'f' }, 'Description & deliverables', descIn),
      h('label', { class: 'f' }, 'Due date (optional)', dueIn),
      h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } },
        h('button', { class: 'btn white', onclick: close }, 'Cancel'),
        h('button', { class: 'btn', onclick: async (e) => {
          e.target.disabled = true;
          try { await api.post('/api/staff/teams/projects', { teamId: teamSel.value, week: weekSel.value, title: titleIn.value, description: descIn.value, due_date: dueIn.value }); close(); beep('ok'); toast('Weekly project assigned', 'ok'); done(); }
          catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
        } }, 'Assign project')));
  });
}

async function staffTeamsView() {
  const root = h('div', { class: 'main wide' });
  const load = async () => {
    const d = await api.get('/api/staff/teams');
    const review = async (p, decision) => {
      const fb = decision === 'rework' ? await promptBox('Request rework', 'Tell the Team Leader what to fix', { okLabel: 'Send back' }) : '';
      if (decision === 'rework' && !fb) return;
      await api.post(`/api/staff/team-projects/${p.id}/review`, { status: decision, feedback: fb });
      toast(decision === 'approved' ? 'Approved' : 'Sent back for rework', 'ok');
      S.refreshBadges?.();
      load();
    };
    mount(root, h('div', { class: 'stack-l' },
      h('div', { class: 'rowf between wrap' },
        h('div', null, h('h1', null, 'Teams'), h('p', { class: 'muted small', style: { marginTop: '4px', maxWidth: '64ch' } }, 'Organize students into teams, appoint Team Leaders (repo submit + task assignment), and assign weekly projects.')),
        h('div', { class: 'rowf wrap' },
          d.teams.length ? h('button', { class: 'btn white sm', onclick: () => assignProjectModal(d.teams, d.weekPresets, 'all', load) }, '+ Assign weekly project') : null,
          h('button', { class: 'btn sm', onclick: () => teamEditorModal(null, d.learners, load) }, '+ New team'))),

      d.unassigned.length ? h('div', { class: 'card tint-orange stack-s' },
        h('div', { class: 'rowf between wrap' }, h('b', { class: 'small' }, `${d.unassigned.length} unassigned learner${d.unassigned.length === 1 ? '' : 's'}`), h('span', { class: 'tiny muted' }, 'Click Edit team or + New team to place them')),
        h('div', { class: 'rowf wrap', style: { gap: '6px' } }, d.unassigned.map((u) => chip(`${u.name}${u.usn ? ' · ' + u.usn : ''}`)))) : null,

      d.teams.length ? h('div', { class: 'stack' }, d.teams.map((t) => h('div', { class: 'card stack' },
        h('div', { class: 'rowf between wrap' },
          h('div', null,
            h('div', { class: 'rowf wrap' }, h('h2', null, t.name), chip(`${t.members.length} members`, 'green'), t.leader_name ? chip(`👑 Lead: ${t.leader_name}`) : chip('No Team Lead', 'orange')),
            h('div', { class: 'tiny muted', style: { marginTop: '4px' } }, `${t.tasks.total} team tasks (${t.tasks.proposed} proposed)`)),
          h('div', { class: 'rowf wrap' },
            h('button', { class: 'btn white sm', onclick: () => assignProjectModal(d.teams, d.weekPresets, t.id, load) }, '+ Project'),
            h('button', { class: 'btn white sm', onclick: () => teamEditorModal(t, d.learners, load) }, 'Edit team'),
            h('button', { class: 'btn white danger sm', onclick: async () => { if (await confirmBox(`Delete ${t.name}?`, 'Members stay in the cohort and become unassigned.', 'Delete', true)) { await api.del('/api/staff/teams/' + t.id); toast('Team deleted'); load(); } } }, 'Delete'))),
        h('div', { class: 'rowf wrap', style: { gap: '6px' } }, t.members.length ? t.members.map((m) => chip((m.id === t.leader_id ? '👑 ' : '') + m.name, m.id === t.leader_id ? 'green' : '')) : h('span', { class: 'small muted' }, 'No members assigned yet.')),
        t.projects.length ? h('div', { class: 'stack-s', style: { borderTop: '1px solid var(--line)', paddingTop: '10px' } },
          h('div', { class: 'up' }, 'Assigned weekly projects'),
          t.projects.map((p) => h('div', { class: 'rowf between wrap small', style: { padding: '8px 10px', borderRadius: '10px', background: 'var(--soft)' } },
            h('div', { class: 'grow stack-s' },
              h('div', { class: 'rowf wrap' }, chip(`Week ${p.week}`), h('b', null, p.title), stChip(PROJ_ST, p.status), dueChip(p.due_date, p.status === 'approved')),
              p.repo_url ? h('div', { class: 'tiny' }, '🔗 ', linkOut(p.repo_url, p.repo_url), p.submitted_by_name ? ` · by ${p.submitted_by_name}` : '') : h('div', { class: 'tiny muted' }, 'Awaiting GitHub repo from Team Lead'),
              p.feedback ? h('div', { class: 'tiny muted' }, 'Feedback: ' + p.feedback) : null),
            h('div', { class: 'rowf' },
              p.status === 'submitted' ? [h('button', { class: 'btn green sm', onclick: () => review(p, 'approved') }, 'Approve'), h('button', { class: 'btn white danger sm', onclick: () => review(p, 'rework') }, 'Rework')] : null,
              h('button', { class: 'iconbtn', style: { width: '32px', height: '32px' }, 'aria-label': 'Remove project', onclick: async () => { if (await confirmBox('Remove assigned project?', '', 'Remove', true)) { await api.del('/api/staff/team-projects/' + p.id); load(); } } }, icon('x')))))) : null)))
        : h('div', { class: 'card empty' }, h('div', { class: 'big' }, icon('users')), h('p', null, 'No teams created yet. Click + New team to form your first team.'))));
  };
  await load();
  return root;
}

export const teamRoutes = [{ path: '/team', render: teamView, learner: true, studentOnly: true, title: 'Team' }];
export const staffTeamRoutes = [{ path: '/s/teams', render: staffTeamsView, staff: true, title: 'Teams' }];
export { stChip, PROJ_ST };
