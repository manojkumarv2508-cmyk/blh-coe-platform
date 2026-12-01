import { api } from './api.js';
import { h, mount, toast, modal, confirmBox, promptBox, chip, avatar, icon, bar, pct, fmtDateTime, beep, confetti, xpPop, mmss } from './ui.js';
import { S, isAdmin, setProgress, go } from './state.js';

const wide = (...k) => h('div', { class: 'main wide' }, ...k);
const AUTHOR_DEPTS = ['Research & Innovation', 'AI Technical & Engineering'];
export const isWtAuthor = () => isAdmin() || AUTHOR_DEPTS.includes(S.me?.councilDept);
export const isWtAdmin = () => isAdmin() || !!S.me?.canForward || S.me?.councilDept === 'Leadership & Administration';
export const canSeeWt = () => isWtAuthor() || isWtAdmin();

const WT_STATUS = {
  draft: ['Mockup draft', ''],
  submitted: ['Sent to Administration', 'orange'],
  approved: ['Approved & live', 'green'],
  changes: ['Needs changes', 'red']
};
const wtChip = (st) => chip(...(WT_STATUS[st] || [st, '']));

// =============== COUNCIL AUTHORING & CONFIRMATION ===============
export async function weeklyTestsView(params = {}) {
  const root = wide();
  let selectedWeek = params.week ? Number(params.week) : null;
  const draw = async () => {
    const rows = await api.get('/api/staff/weekly-tests');
    if (selectedWeek && rows.some((r) => r.week === selectedWeek)) {
      const detail = await api.get('/api/staff/weekly-tests/' + selectedWeek);
      mount(root, renderDetail(detail, () => { selectedWeek = null; draw(); }, draw));
    } else {
      selectedWeek = null;
      mount(root, h('div', { class: 'stack-l' },
        h('div', { class: 'rowf between wrap' },
          h('div', null, h('h1', null, 'Weekly MCQ tests'),
            h('p', { class: 'muted small', style: { marginTop: '4px', maxWidth: '68ch' } }, 'Co-owned by Research & Innovation and AI Technical & Engineering. Review the curriculum mockups, edit up to 45 MCQs (60 min each), and send confirmation proposals to Leadership & Administration.')),
          h('div', { class: 'rowf wrap' }, chip('Research & Innovation'), chip('AI Technical & Engineering'), icon('fwd'), chip('Administration', 'green'))),
        renderCards(rows, (w) => { selectedWeek = w; draw(); })));
    }
  };
  await draw();
  return root;
}

export async function weeklyTestsSection(reloadParent) {
  const rows = await api.get('/api/staff/weekly-tests');
  return h('div', { class: 'stack' },
    renderCards(rows, (w) => go('/s/weekly-tests/' + w)));
}

function renderCards(rows, onOpen) {
  return h('div', { class: 'grid2' }, rows.map((w) => h('div', { class: 'card tap stack-s', onclick: () => onOpen(w.week) },
    h('div', { class: 'rowf between wrap' }, h('b', { style: { fontSize: '16px' } }, `Week ${w.week} · Day ${w.day}`), wtChip(w.status)),
    h('div', { class: 'small' }, h('b', null, w.title)),
    h('div', { class: 'tiny muted' }, 'Weekly project: ', w.project),
    h('div', { class: 'rowf wrap', style: { gap: '6px' } },
      chip(`${w.q_count}/${w.target_questions} MCQs`, w.q_count >= w.target_questions ? 'green' : 'blue'),
      chip(`⏱️ ${w.duration_min} min`),
      chip(`⚡ +${w.xp_per_q} XP/q`),
      w.research_ok_name ? chip('Research ✓', 'green') : chip('Research pending'),
      w.ai_ok_name ? chip('AI Tech ✓', 'green') : chip('AI Tech pending')),
    w.attempt_count ? h('div', { class: 'tiny muted' }, `${w.attempt_count} student attempt${w.attempt_count === 1 ? '' : 's'}`) : null)));
}

function renderDetail(w, onBack, reload) {
  const author = isWtAuthor(), reviewer = isWtAdmin(), locked = w.status === 'approved' && !isAdmin();
  const editable = author && !locked;

  const titleIn = h('input', { class: 'in', value: w.title, maxLength: 160, disabled: !editable });
  const projIn = h('textarea', { class: 'in', value: w.project, style: { minHeight: '64px' }, disabled: !editable });
  const topicsIn = h('textarea', { class: 'in', value: (w.topics || []).join('\n'), style: { minHeight: '90px' }, placeholder: 'One topic per line', disabled: !editable });
  const durIn = h('input', { class: 'in', type: 'number', min: 5, max: 180, value: w.duration_min, disabled: !editable });
  const tgtIn = h('input', { class: 'in', type: 'number', min: 1, max: 60, value: w.target_questions, disabled: !editable });
  const xpIn = h('input', { class: 'in', type: 'number', min: 1, max: 100, value: w.xp_per_q, disabled: !editable });

  const saveSettings = async (e) => {
    e.target.disabled = true;
    try {
      await api.patch('/api/staff/weekly-tests/' + w.week, {
        title: titleIn.value, project: projIn.value, topics: topicsIn.value,
        duration_min: durIn.value, target_questions: tgtIn.value, xp_per_q: xpIn.value
      });
      toast('Saved weekly test settings', 'ok'); reload();
    } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
  };

  const confirmAction = async (action, label) => {
    try {
      await api.post(`/api/staff/weekly-tests/${w.week}/confirm`, { action });
      beep('ok'); toast(label, 'ok'); S.refreshBadges?.(); reload();
    } catch (er) { toast(er.message, 'err'); }
  };

  const revNote = h('textarea', { class: 'in', placeholder: 'Optional approval note, or feedback if requesting changes…', style: { minHeight: '64px' } });
  const reviewAction = async (decision) => {
    try {
      await api.post(`/api/staff/weekly-tests/${w.week}/review`, { decision, note: revNote.value });
      beep('ok'); toast(decision === 'approved' ? 'Approved & published to learners' : 'Sent back for changes', 'ok');
      S.refreshBadges?.(); reload();
    } catch (er) { toast(er.message, 'err'); }
  };

  return h('div', { class: 'stack-l' },
    h('div', { class: 'rowf between wrap' },
      h('div', { class: 'rowf' }, h('button', { class: 'iconbtn', onclick: onBack, 'aria-label': 'Back' }, icon('back')),
        h('div', null, h('div', { class: 'up' }, `Week ${w.week} · Day ${w.day}`), h('h1', null, w.title))),
      h('div', { class: 'rowf wrap' }, wtChip(w.status), chip(`${w.questions.length}/${w.target_questions} MCQs`, 'blue'), chip(`⏱️ ${w.duration_min} min`), chip(`⚡ +${w.xp_per_q} XP/q`))),

    w.review_note ? h('div', { class: 'card ' + (w.status === 'changes' ? 'tint-red' : 'tint-green') + ' small' }, h('b', null, 'Administration note: '), w.review_note) : null,

    h('div', { class: 'card stack' },
      h('div', { class: 'rowf between wrap' }, h('h3', null, 'Council confirmation & Administration approval'),
        h('div', { class: 'rowf wrap' },
          chip(`Research & Innovation: ${w.research_ok_name ? '✓ ' + w.research_ok_name : 'Pending'}`, w.research_ok_name ? 'green' : ''),
          chip(`AI Technical: ${w.ai_ok_name ? '✓ ' + w.ai_ok_name : 'Pending'}`, w.ai_ok_name ? 'green' : ''))),
      author && w.status !== 'approved' ? h('div', { class: 'rowf wrap' },
        AUTHOR_DEPTS.includes(S.me?.councilDept) ? h('button', { class: 'btn white sm', onclick: () => confirmAction('confirm', `Confirmed from ${S.me.councilDept}`) }, `✓ Confirm (${S.me.councilDept})`) : null,
        h('button', { class: 'btn sm', onclick: () => confirmAction('submit', 'Confirmation proposal sent to Administration') }, '📨 Send confirm proposal to Administration')) : null,
      reviewer && w.status !== 'approved' ? h('div', { class: 'stack-s', style: { borderTop: '1px solid var(--line)', paddingTop: '12px' } },
        h('div', { class: 'up' }, 'Administration decision'),
        revNote,
        h('div', { class: 'rowf wrap' },
          h('button', { class: 'btn sm', onclick: () => reviewAction('approved') }, '✓ Approve & publish to students'),
          h('button', { class: 'btn white danger sm', onclick: () => reviewAction('changes') }, 'Request changes'))) : null,
      w.status === 'approved' ? h('div', { class: 'small muted' }, `Approved by ${w.reviewed_by_name || 'Administration'}. Visible to learners under the GitHub build card on Day ${w.day}.`) : null),

    h('div', { class: 'card stack' },
      h('h3', null, 'Weekly project, topics & test format'),
      h('label', { class: 'f' }, 'Test title', titleIn),
      h('label', { class: 'f' }, 'Weekly project (placed first on Day ' + w.day + ')', projIn),
      h('label', { class: 'f' }, 'Weekly topics covered (one per line)', topicsIn),
      h('div', { class: 'grid3' },
        h('label', { class: 'f' }, 'Duration (minutes)', durIn),
        h('label', { class: 'f' }, 'Target MCQ count', tgtIn),
        h('label', { class: 'f' }, 'XP per question', xpIn)),
      editable ? h('div', null, h('button', { class: 'btn sm', onclick: saveSettings }, 'Save settings')) : null),

    h('div', { class: 'card stack' },
      h('div', { class: 'rowf between wrap' },
        h('div', null, h('h3', null, `MCQ Questions (${w.questions.length} / ${w.target_questions})`),
          h('div', { class: 'tiny muted' }, 'Pre-loaded mockup from weekly lectures & project. Edit, delete, or add up to 45 MCQs.')),
        editable ? h('div', { class: 'rowf wrap' },
          h('button', { class: 'btn white sm', onclick: () => bulkImportModal(w.week, reload) }, '📥 Bulk import'),
          h('button', { class: 'btn sm', onclick: () => questionEditModal(w.week, w.topics, null, reload) }, icon('plus'), 'Add MCQ')) : null),
      w.questions.length ? w.questions.map((q, idx) => h('div', { class: 'stack-s', style: { borderTop: '1px solid var(--line)', paddingTop: '12px' } },
        h('div', { class: 'rowf between wrap' },
          h('div', { class: 'rowf wrap' }, chip(`Q${idx + 1}`), q.topic ? chip(q.topic, 'blue') : null),
          editable ? h('div', { class: 'rowf' },
            h('button', { class: 'btn white sm', onclick: () => questionEditModal(w.week, w.topics, q, reload) }, 'Edit'),
            h('button', { class: 'btn white danger sm', onclick: async () => { if (await confirmBox('Delete this question?', '', 'Delete', true)) { await api.del(`/api/staff/weekly-tests/${w.week}/questions/${q.id}`); reload(); } } }, 'Delete')) : null),
        h('b', { class: 'small' }, q.q),
        q.options.map((o) => h('div', { class: 'small', style: { paddingLeft: '10px', color: o === q.answer ? 'var(--fg)' : 'var(--mut)', fontWeight: o === q.answer ? 600 : 450 } }, (o === q.answer ? '✓ ' : '· ') + o))))
        : h('p', { class: 'muted small' }, 'No questions yet.')),

    w.attempts?.length ? h('div', { class: 'card stack-s' },
      h('h3', null, `Student attempts (${w.attempts.length})`),
      w.attempts.map((a) => h('div', { class: 'rowf between wrap small', style: { borderTop: '1px solid var(--line)', paddingTop: '8px' } },
        h('span', null, h('b', null, a.name), a.usn ? ' · ' + a.usn : ''),
        h('div', { class: 'rowf wrap', style: { gap: '6px' } },
          chip(`${a.score}/${a.total}`, 'green'),
          chip(`+${a.xp_awarded} XP`),
          a.warnings ? chip(`⚠️ ${a.warnings}/3 warnings`, a.warnings >= 3 ? 'red' : 'orange') : null,
          a.terminated_reason ? chip('Auto-submitted', 'red') : null,
          h('span', { class: 'tiny muted' }, fmtDateTime(a.submitted_at)))))) : null);
}

function questionEditModal(week, topics, existing, done) {
  modal((close) => {
    const topic = h('input', { class: 'in', value: existing?.topic || '', placeholder: topics?.[0] || 'Topic name' });
    const q = h('textarea', { class: 'in', value: existing?.q || '', placeholder: 'Enter the MCQ question…', style: { minHeight: '72px' } });
    const opts = [0, 1, 2, 3].map((i) => h('input', { class: 'in', value: existing?.options?.[i] || '', placeholder: `Option ${String.fromCharCode(65 + i)}` }));
    let correct = Math.max(0, existing ? existing.options.indexOf(existing.answer) : 0);
    const radios = opts.map((o, i) => h('label', { class: 'rowf' }, h('input', { type: 'radio', name: 'wt-correct', checked: i === correct, onchange: () => { correct = i; } }), o));
    radios.forEach((r) => { r.querySelector('.in').style.flex = 1; });
    return h('div', { class: 'stack' },
      h('h2', null, existing ? 'Edit MCQ' : 'Add MCQ'),
      h('label', { class: 'f' }, 'Topic', topic),
      h('label', { class: 'f' }, 'Question', q),
      h('div', { class: 'stack-s' }, h('div', { class: 'up' }, 'Options (select correct answer)'), radios),
      h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } },
        h('button', { class: 'btn white', onclick: close }, 'Cancel'),
        h('button', { class: 'btn', onclick: async (e) => {
          e.target.disabled = true;
          const payload = { topic: topic.value, q: q.value, options: opts.map((o) => o.value), answer: opts[correct].value };
          try {
            if (existing) await api.patch(`/api/staff/weekly-tests/${week}/questions/${existing.id}`, payload);
            else await api.post(`/api/staff/weekly-tests/${week}/questions`, payload);
            close(); toast(existing ? 'Question updated' : 'Question added', 'ok'); done();
          } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
        } }, 'Save')));
  });
}

function bulkImportModal(week, done) {
  modal((close) => {
    const ta = h('textarea', { class: 'in', style: { minHeight: '180px', fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '12.5px' },
      placeholder: 'One per line:\nQuestion text | Option A | Option B | Option C | Option D | A (or exact option text) | Topic (optional)\n\nOr paste a JSON array: [{"q":"...","options":["a","b","c","d"],"answer":"a","topic":"..."}]' });
    const out = h('div', { class: 'stack-s' });
    return h('div', { class: 'stack' },
      h('h2', null, 'Bulk import MCQs'),
      h('p', { class: 'small muted' }, 'Add multiple questions quickly (up to 45+ per week). Use pipe-separated lines or a JSON array.'),
      ta, out,
      h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } },
        h('button', { class: 'btn white', onclick: close }, 'Close'),
        h('button', { class: 'btn', onclick: async (e) => {
          e.target.disabled = true;
          try {
            const r = await api.post(`/api/staff/weekly-tests/${week}/questions/import`, { text: ta.value });
            mount(out, h('div', { class: 'chip green' }, `Added ${r.added} question${r.added === 1 ? '' : 's'}`),
              r.errors?.length ? h('div', { class: 'card tint-red small stack-s' }, r.errors.map((x) => h('div', null, `Row ${x.row}: ${x.error}`))) : null);
            if (r.added) done();
          } catch (er) { toast(er.message, 'err'); }
          e.target.disabled = false;
        } }, 'Import')));
  }, { big: true });
}

// =============== LEARNER WEEKLY TEST CARD + PROCTORED EXAM ===============
export function weeklyTestCard(wtData, onRefresh) {
  if (!wtData?.test) return null;
  const t = wtData.test, a = wtData.attempt;
  const maxXp = t.qCount * t.xpPerQ;
  const isPreview = t.status !== 'approved';
  const topics = (t.topics || []).slice(0, 6);

  if (!t.available) {
    return h('div', { class: 'card stack-s' },
      h('div', { class: 'rowf between wrap' }, h('div', { class: 'up' }, `Week ${t.week} MCQ Test`), chip('Preparing by Research & AI Technical')),
      h('b', null, t.title),
      h('p', { class: 'small muted' }, `${t.durationMin} min · up to ${t.targetQuestions} MCQs · +${t.xpPerQ} XP per correct answer. Will unlock once Administration approves.`));
  }

  let body;
  if (a?.submitted) {
    body = h('div', { class: 'stack-s' },
      h('div', { class: 'rowf wrap' },
        chip(`Score: ${a.score}/${a.total}`, 'green'),
        chip(`⚡ +${a.xpAwarded} XP`, 'gold'),
        a.warnings ? chip(`⚠️ ${a.warnings}/3 warnings`, a.warnings >= 3 ? 'red' : 'orange') : chip('0 warnings', 'green')),
      a.terminatedReason ? h('div', { class: 'small muted' }, a.terminatedReason) : null,
      h('div', { class: 'rowf wrap' },
        h('button', { class: 'btn white sm', onclick: () => showReviewModal(t, wtData) }, 'Review answers'),
        isPreview && S.me.role !== 'student' ? h('button', { class: 'btn white sm', onclick: async () => {
          const r = await api.del(`/api/me/weekly-tests/${t.week}/preview-attempt`);
          setProgress(r.progress); toast('Preview attempt cleared', 'ok'); onRefresh();
        } }, 'Reset preview') : null));
  } else {
    body = h('div', { class: 'stack-s' },
      h('div', { class: 'card tint-orange small' },
        h('b', null, 'Exam rules: '), `${t.durationMin} minutes · No tab switching or leaving window · No screenshots or copy/print · `, h('b', null, '3 warnings = automatic submission'), '.'),
      h('div', { class: 'rowf wrap' },
        h('button', { class: 'btn', onclick: () => confirmStartExam(t, a?.startedAt ? wtData : null, onRefresh) }, a?.startedAt ? `Resume weekly test (${mmss(a.remainingS)} left)` : 'Take weekly test')));
  }

  return h('div', { class: 'card stack' },
    h('div', { class: 'rowf between wrap' },
      h('div', { class: 'up' }, `Week ${t.week} MCQ Test`),
      h('div', { class: 'rowf wrap', style: { gap: '6px' } },
        isPreview ? chip('Draft preview', 'orange') : null,
        chip(`📝 ${t.qCount} MCQs`),
        chip(`⏱️ ${t.durationMin} min`),
        chip(`⚡ +${t.xpPerQ} XP/q (max +${maxXp})`))),
    h('h3', null, t.title),
    topics.length ? h('div', { class: 'rowf wrap', style: { gap: '6px' } }, topics.map((x) => chip(x))) : null,
    body);
}

function confirmStartExam(t, resumeData, onDone) {
  if (resumeData) { launchExamOverlay(t, resumeData, onDone); return; }
  modal((close) => h('div', { class: 'stack' },
    h('div', { class: 'up' }, `Week ${t.week} MCQ Test`),
    h('h2', null, t.title),
    h('div', { class: 'rowf wrap' }, chip(`📝 ${t.qCount} MCQs`), chip(`⏱️ ${t.durationMin} minutes`), chip(`⚡ +${t.xpPerQ} XP per correct answer`)),
    h('div', { class: 'card tint-orange stack-s small' },
      h('b', null, 'Strict Proctoring Rules (3-Warning Limit):'),
      h('div', null, '1. Do not switch tabs, minimize, or leave the test screen.'),
      h('div', null, '2. Screenshots, printing, copying, and right-click are blocked.'),
      h('div', null, '3. You get up to 3 warnings. On the 3rd warning your test automatically submits.')),
    h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } },
      h('button', { class: 'btn white', onclick: close }, 'Cancel'),
      h('button', { class: 'btn', onclick: async (e) => {
        e.target.disabled = true;
        try {
          try { await document.documentElement.requestFullscreen?.(); } catch {}
          const data = await api.post(`/api/me/weekly-tests/${t.week}/start`, {});
          close();
          launchExamOverlay(t, data, onDone);
        } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
      } }, 'Start weekly test'))));
}

function launchExamOverlay(t, initData, onDone) {
  const qs = initData.questions || [];
  let offset = (initData.serverNow || Date.now()) - Date.now();
  const endAt = initData.attempt.startedAt + initData.attempt.durationS * 1000;
  let warnings = initData.attempt.warnings || 0;
  let i = 0, submitted = false, blurred = false, lastWarnAt = 0;
  const answers = {};

  const wmText = `${S.me.name} · ${S.me.usn || S.me.email || ''} · BLH CoE`;
  const overlay = h('div', { class: 'overlay exam-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': t.title });
  const shield = h('div', { class: 'exam-shield hide' },
    h('div', { class: 'card stack center', style: { maxWidth: '420px' } },
      h('h2', null, 'Screen protected'),
      h('p', { class: 'small muted' }, 'Stay inside the weekly test window. Tab exits and screenshot attempts are logged.'),
      h('button', { class: 'btn', onclick: () => { blurred = false; shield.classList.add('hide'); bodyWrap.classList.remove('exam-blur'); try { document.documentElement.requestFullscreen?.(); } catch {} } }, 'Return to test')));
  const bodyWrap = h('div', { class: 'stack', style: { flex: 1, display: 'flex', flexDirection: 'column' } });
  const wm = h('div', { class: 'exam-wm', 'aria-hidden': 'true' }, Array.from({ length: 18 }, () => h('span', null, wmText)));
  overlay.append(wm, bodyWrap, shield);
  document.body.append(overlay);

  const remS = () => Math.max(0, Math.ceil((endAt - (Date.now() + offset)) / 1000));

  async function doSubmit(reason = '') {
    if (submitted) return;
    submitted = true;
    cleanup();
    try { if (document.fullscreenElement) await document.exitFullscreen?.(); } catch {}
    try {
      const res = await api.post(`/api/me/weekly-tests/${t.week}/submit`, { answers, warnings, reason });
      setProgress(res.progress);
      if (res.xpAwarded > 0) beep('win');
      if (res.score >= Math.ceil(res.total * 0.75)) confetti(60);
      mount(bodyWrap,
        h('div', { class: 'quiz-top' }, h('b', null, t.title), h('span', { class: 'grow' }), h('button', { class: 'iconbtn', onclick: () => { overlay.remove(); onDone(); } }, icon('x'))),
        h('div', { class: 'quiz-body', style: { justifyContent: 'center', textAlign: 'center', alignItems: 'center' } },
          h('h1', null, reason ? 'Test auto-submitted' : 'Weekly test submitted'),
          h('div', { class: 'rowf wrap', style: { justifyContent: 'center' } },
            chip(`${res.score}/${res.total} correct`, 'green'),
            chip(`+${res.xpAwarded} XP`, 'gold'),
            chip(`${res.warnings}/3 warnings`, res.warnings >= 3 ? 'red' : '')),
          reason ? h('p', { class: 'small muted' }, reason) : null,
          h('button', { class: 'btn block', style: { maxWidth: '320px' }, onclick: () => { overlay.remove(); onDone(); } }, 'Back to Day ' + t.day)));
    } catch (er) { toast(er.message, 'err'); overlay.remove(); onDone(); }
  }

  async function triggerWarning(reason) {
    if (submitted) return;
    const now = Date.now();
    if (now - lastWarnAt < 900) return;
    lastWarnAt = now;
    blurred = true;
    shield.classList.remove('hide');
    bodyWrap.classList.add('exam-blur');
    beep('bad');
    try {
      const r = await api.post(`/api/me/weekly-tests/${t.week}/warn`, { reason });
      warnings = r.warnings;
    } catch { warnings = Math.min(3, warnings + 1); }
    drawExam();
    if (warnings >= 3) {
      doSubmit(`Auto-submitted after 3 warnings (${reason})`);
    } else {
      toast(`Warning ${warnings}/3: ${reason}`, 'err');
    }
  }

  let hadFs = !!document.fullscreenElement;
  const onVis = () => { if (document.hidden) triggerWarning('Switched tab or minimized window'); };
  const onBlur = () => triggerWarning('Left test window / screen capture focus');
  const onFs = () => { const nowFs = !!document.fullscreenElement; if (hadFs && !nowFs && !submitted) triggerWarning('Exited fullscreen test mode'); hadFs = nowFs; };
  const onKey = (e) => {
    const k = String(e.key || '').toLowerCase();
    const ss = k === 'printscreen' || ((e.ctrlKey || e.metaKey) && k === 'p') || ((e.ctrlKey || e.metaKey) && e.shiftKey && ['s', 'i', 'j', 'c', '3', '4', '5'].includes(k)) || (e.metaKey && e.shiftKey && ['3', '4', '5'].includes(k)) || e.key === 'F12';
    if (ss) {
      e.preventDefault();
      try { navigator.clipboard?.writeText?.(''); } catch {}
      triggerWarning('Screenshot, print, or DevTools shortcut blocked');
    }
  };
  const onBlock = (e) => e.preventDefault();

  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('blur', onBlur);
  document.addEventListener('fullscreenchange', onFs);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);
  overlay.addEventListener('contextmenu', onBlock);
  overlay.addEventListener('copy', onBlock);
  overlay.addEventListener('cut', onBlock);
  overlay.addEventListener('selectstart', onBlock);

  const timerEl = h('span', { class: 'tpill' }, mmss(remS()));
  const iv = setInterval(() => {
    if (submitted || !overlay.isConnected) return clearInterval(iv);
    const left = remS();
    timerEl.textContent = mmss(left);
    if (left <= 0) doSubmit('Time expired (60 minutes)');
  }, 1000);

  function cleanup() {
    clearInterval(iv);
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('fullscreenchange', onFs);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKey, true);
  }

  function drawExam() {
    if (submitted) return;
    const cq = qs[i];
    if (!cq) return;
    const picked = answers[cq.id];
    mount(bodyWrap,
      h('div', { class: 'quiz-top' },
        h('div', { class: 'grow' }, h('b', { class: 'small' }, `Week ${t.week} MCQ Test`), h('div', { class: 'tiny muted' }, `${Object.keys(answers).length}/${qs.length} answered · +${t.xpPerQ} XP/q`)),
        chip(`⚠️ ${warnings}/3`, warnings >= 2 ? 'red' : warnings ? 'orange' : ''),
        timerEl),
      h('div', { class: 'quiz-body' },
        h('div', { class: 'qnav' }, qs.map((qItem, idx) => h('button', {
          type: 'button',
          class: 'qpill' + (idx === i ? ' on' : '') + (answers[qItem.id] ? ' ans' : ''),
          onclick: () => { i = idx; drawExam(); }
        }, idx + 1))),
        h('div', { class: 'up' }, `Question ${i + 1} of ${qs.length}${cq.topic ? ' · ' + cq.topic : ''}`),
        h('h2', null, cq.q),
        h('div', { class: 'stack-s' }, cq.options.map((o, k) => h('button', {
          class: 'opt' + (picked === o ? ' sel' : ''),
          onclick: () => { answers[cq.id] = o; drawExam(); }
        }, h('span', { class: 'k' }, String.fromCharCode(65 + k)), o)))),
      h('div', { class: 'quiz-foot' },
        h('div', { class: 'in-foot' },
          h('button', { class: 'btn white sm', disabled: i === 0, onclick: () => { i--; drawExam(); } }, 'Previous'),
          h('div', { class: 'rowf' },
            i < qs.length - 1 ? h('button', { class: 'btn sm', onclick: () => { i++; drawExam(); } }, 'Next') : null,
            h('button', { class: 'btn sm', onclick: async () => {
              const unanswered = qs.length - Object.keys(answers).length;
              const ok = await confirmBox('Submit weekly test?', unanswered ? `You still have ${unanswered} unanswered question${unanswered === 1 ? '' : 's'}. You cannot retake it.` : 'Ready to submit your answers?', 'Submit test');
              if (ok) doSubmit('');
            } }, 'Submit test')))));
    if (blurred) bodyWrap.classList.add('exam-blur');
  }
  drawExam();
}

function showReviewModal(t, wtData) {
  modal((close) => h('div', { class: 'stack' },
    h('h2', null, `${t.title} — Results`),
    h('div', { class: 'rowf wrap' }, chip(`${wtData.attempt.score}/${wtData.attempt.total} correct`, 'green'), chip(`+${wtData.attempt.xpAwarded} XP`, 'gold')),
    (wtData.results || []).map((r, idx) => h('div', { class: 'stack-s', style: { borderTop: '1px solid var(--line)', paddingTop: '8px' } },
      h('div', { class: 'rowf between' }, h('b', { class: 'small' }, `Q${idx + 1}. ${r.q}`), chip(r.correct ? '✓' : '✗', r.correct ? 'green' : 'red')),
      h('div', { class: 'tiny muted' }, 'Your answer: ', r.given || '—'),
      !r.correct ? h('div', { class: 'tiny' }, h('b', null, 'Correct: '), r.answer) : null)),
    h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn', onclick: close }, 'Close'))), { big: true });
}

export const weeklyRoutes = [
  { path: '/s/weekly-tests', render: weeklyTestsView, staff: true, wtOnly: true, title: 'Weekly tests' },
  { path: '/s/weekly-tests/:week', render: weeklyTestsView, staff: true, wtOnly: true, title: 'Weekly test' }
];
