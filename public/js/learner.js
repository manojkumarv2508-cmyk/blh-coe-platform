import { api } from './api.js';
import { h, mount, toast, modal, confetti, beep, xpPop, bar, chip, statusChip, dueChip, fmtDate, DOW, pct, linkOut, avatar, addDaysStr, icon, ring, num, mmss } from './ui.js';
import { S, loadPlan, loadProgress, setProgress, go } from './state.js';
import { weeklyTestCard } from './weekly.js';

function dayBuildText(d) {
  let clean = d.build.replace(/^WEEK\s+\d+\s+TEST[^.]*\.\s*/i, '').trim();
  const m = /(.*)\s+(Weekly demo:.*)$/i.exec(clean);
  if (m) clean = `${m[2]} — ${m[1]}`;
  return clean;
}

const BLOCKS = {
  'AI / ML (2 hrs)': ['🧠', '09:30-11:30'], 'Claude Code & Dev (1 hr)': ['💻', '14:00-15:00'],
  'Maths (35 min)': ['📐', '15:00-15:35'], 'System Design (15 min)': ['🏗️', '15:35-15:50']
};
// Ask the browser for the student's position. Rejects with a human-readable message.
function getLocation(required) {
  return new Promise((resolve, reject) => {
    const fail = (msg) => (required ? reject(new Error(msg)) : resolve(null));
    if (!('geolocation' in navigator)) return fail('This browser cannot share location. Try another browser.');
    if (!window.isSecureContext) return fail('Location needs a secure (https) connection. Open the site using its https address.');
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      (err) => fail(err.code === 1 ? 'Location is blocked. Allow location for this site in your browser settings, then try again.' : err.code === 3 ? 'Getting your location timed out. Move near a window or enable GPS and try again.' : 'Could not get your location. Check that location services are on.'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const head = (title, sub) => h('div', null, h('h1', null, title), sub && h('p', { class: 'muted small', style: { marginTop: '4px' } }, sub));

// =============== LEARN: hero + timeline ===============
async function learnView() {
  const [plan, p, att, tasks, board, ups] = await Promise.all([loadPlan(), loadProgress(false), api.get('/api/me/attendance'), api.get('/api/me/tasks'), api.get('/api/leaderboard'), api.get('/api/updates')]);
  const meta = S.boot.meta, exp = S.boot.expectedDay, cur = p.currentDay, total = S.boot.totalDays;
  const todayDow = new Date().getDay() || 7, checked = att.checkins[att.today], plannedToday = att.plan[todayDow];
  const day = plan.days[cur - 1], st = p.days[cur];
  const got = st.done + (st.build ? 1 : 0), todayPct = pct(got, st.total + 1), overall = pct(p.completed.length, total);
  const behind = Math.max(0, exp - p.completed.length);

  const r = ring(104, 7, overall, h('div', null, h('div', { style: { fontSize: '26px', fontWeight: 650, letterSpacing: '-.03em' } }, num(overall), '%'), h('div', { class: 'tiny', style: { opacity: .6 } }, `${p.completed.length}/${total} days`)));
  const hero = h('div', { class: 'hero' },
    h('div', { style: { position: 'relative', zIndex: 1, minWidth: 0 } }, h('div', { class: 'k' }, p.finished ? 'Program complete' : got > 0 ? 'Continue where you left off' : 'Up next'),
      h('h1', null, p.finished ? 'Graduated' : `Day ${cur}`), p.finished ? h('p', null, 'You completed all 45 days. Outstanding.') : h('p', null, day.build),
      !p.finished && h('div', { style: { margin: '14px 0 16px', maxWidth: '260px' } }, h('div', { class: 'rowf between tiny', style: { opacity: .7, marginBottom: '6px' } }, h('span', null, "Today's progress"), h('span', { class: 'num' }, `${got}/${st.total + 1}`)),
        h('div', { class: 'bar', style: { background: 'rgba(255,255,255,.18)' } }, h('i', { style: { width: todayPct + '%', background: '#fff' } }))),
      !p.finished && h('button', { class: 'btn inv', onclick: () => go('/day/' + cur) }, got > 0 ? 'Continue' : 'Start day', icon('fwd'))),
    h('div', { style: { position: 'relative', zIndex: 1 } }, r.el));

  const stat = (ic, value, label) => h('div', { class: 'card' }, h('div', { class: 'v' }, icon(ic), num(value)), h('div', { class: 'tiny muted' }, label));
  const attendCard = (() => {
    if (todayDow === 7) return h('div', { class: 'card rowf' }, icon('moon'), h('div', null, h('b', null, 'Sunday: rest day'), h('div', { class: 'small muted' }, 'Your streak is safe.')));
    if (checked) return h('div', { class: 'card rowf' }, icon(checked.mode === 'lab' ? 'building' : 'home'), h('div', null, h('b', null, `Checked in ${checked.mode === 'lab' ? 'at the CoE Lab' : 'remotely'}`), h('div', { class: 'small muted' }, '+10 XP earned today')));
    return h('a', { href: '#/attendance', style: { textDecoration: 'none' } }, h('div', { class: 'card tap rowf' }, icon('pin'),
      h('div', { class: 'grow' }, h('b', null, plannedToday ? `Today: ${plannedToday === 'lab' ? 'CoE Lab' : 'Remote'}. Check in` : 'Plan your week'), h('div', { class: 'small muted' }, plannedToday ? 'Keeps your streak alive' : '3 days at the lab, 3 remote')), icon('fwd')));
  })();

  const weeks = meta.weeks.map((w) => {
    const [a, b] = w.days.split('-').map(Number);
    const allDone = Array.from({ length: b - a + 1 }, (_, i) => p.completed.includes(a + i)).every(Boolean);
    let closed = allDone && !(cur >= a && cur <= b);
    const rows = h('div', { class: 'tl' + (closed ? ' closed' : '') });
    for (let n = a; n <= b; n++) {
      const d = plan.days[n - 1], s = p.days[n], done = s.complete, isCur = n === cur && !p.finished, locked = n > cur && !p.finished && !p.unlockAll;
      const nodeIc = done ? icon('check') : locked ? icon('lock') : d.kind === 'demo' ? icon('trophy') : d.kind === 'capstone' ? icon('rocket') : String(n);
      rows.append(h('button', { class: `trow ${done ? 'done' : ''} ${locked ? 'locked' : ''} ${isCur ? 'cur' : ''} ${d.kind === 'demo' ? 'demo' : ''} ${d.kind === 'capstone' ? 'cap' : ''}`, 'aria-label': `Day ${n}${done ? ', complete' : locked ? ', locked' : ''}`,
        onclick: () => (locked ? (beep('bad'), toast(`Finish Day ${cur} first`)) : go('/day/' + n)) },
      h('span', { class: 'node' }, nodeIc), h('span', { class: 'tx' }, h('span', { class: 'tt' }, `Day ${n}`, d.kind === 'demo' ? chip('Demo day') : d.kind === 'capstone' ? chip('Capstone') : null, isCur ? chip(`${s.done + (s.build ? 1 : 0)}/${s.total + 1}`, 'green') : null), h('span', { class: 'ts' }, dayBuildText(d))),
      locked ? null : h('span', { class: 'go' }, icon('fwd'))));
    }
    const tg = h('span', { class: 'tg' }, icon('fwd')); const paintTg = () => { tg.style.transform = closed ? 'rotate(0deg)' : 'rotate(90deg)'; }; paintTg();
    const head = h('div', { class: 'week-h' + (closed ? ' closed' : ''), role: 'button', tabIndex: 0, onclick: () => { closed = !closed; rows.classList.toggle('closed', closed); head.classList.toggle('closed', closed); paintTg(); } },
      h('div', { class: 'grow' }, h('div', { class: 'wk' }, `Week ${w.week} · Days ${w.days}`), h('h3', null, w.build)), allDone ? chip('Complete', 'green') : null, tg);
    return [head, rows];
  });

  const openTasks = tasks.filter((t) => t.status === 'todo' || t.status === 'rework');
  const rail = h('aside', { class: 'rail-col' },
    h('div', { class: 'card stack-s' }, h('h3', null, 'Quests'), openTasks.length ? openTasks.slice(0, 4).map((t) => h('a', { href: '#/tasks', style: { textDecoration: 'none' } }, h('div', { class: 'rowf small' }, icon('target'), h('div', { class: 'grow' }, h('b', null, t.title), h('div', { class: 'tiny muted' }, `+${t.xp} XP`)), dueChip(t.due_date)))) : h('p', { class: 'muted small' }, 'No open quests.'), h('a', { class: 'small', href: '#/tasks' }, 'See all')),
    h('div', { class: 'card stack-s' }, h('h3', null, 'This week'), board.slice(0, 5).map((x, i) => lbRow(x, i, true)), h('a', { class: 'small', href: '#/ranks' }, 'Full leaderboard')));

  return h('div', { class: 'layout rail' }, h('div', { class: 'main' }, h('div', { class: 'stack' },
    hero, h('div', { class: 'statrow' }, stat('flame', p.streak, 'Day streak'), stat('bolt', p.xp, 'XP'), stat('medal', p.level, `Level · ${p.levelNext - p.xp} to next`)),
    attendCard, ups.length ? h('a', { href: '#/updates', style: { textDecoration: 'none' } }, h('div', { class: 'card tap rowf' }, icon('sparkles'), h('b', { class: 'grow' }, `${ups.length} ${ups.length === 1 ? 'update' : 'updates'} from the council: opportunities and announcements`), icon('fwd'))) : null, behind > 0 ? h('div', { class: 'card tint-orange rowf small' }, icon('clock'), `You are ${behind} day${behind > 1 ? 's' : ''} behind the program calendar. Catch up at the weekend.`) : null,
    openTasks.length ? h('a', { href: '#/tasks', style: { textDecoration: 'none' } }, h('div', { class: 'card tap rowf' }, icon('target'), h('b', { class: 'grow' }, `${openTasks.length} open quest${openTasks.length > 1 ? 's' : ''} from the council`), icon('fwd'))) : null,
    h('div', null, weeks))), rail);
}
function lbRow(r, i, compact = false, weekly = true) {
  const me = r.id === S.me.id;
  return h('div', { class: 'lb' + (me ? ' me' : '') }, h('span', { class: 'rk' }, i + 1), avatar(r, 'sm'), h('div', { class: 'grow' }, h('b', null, r.name, me ? ' (you)' : ''), !compact && h('div', { class: 'tiny muted' }, `Lv ${r.level} · ${r.streak} day streak · ${r.days} days done`)), h('b', { class: 'num' }, `${weekly ? r.weekXp : r.xp} XP`));
}

// =============== DAY VIEW ===============
let tickId = null;
async function dayView({ n }) {
  n = Number(n);
  clearInterval(tickId);
  const plan = await loadPlan();
  if (!(n >= 1 && n <= plan.days.length)) { go('/learn'); return h('div'); }
  const root = h('div', { class: 'main' });
  const day = plan.days[n - 1], terms = plan.terms[n];
  let p = S.progress;
  if (!p.finished && !p.unlockAll && n > p.currentDay) {
    return h('div', { class: 'main' }, h('div', { class: 'card empty' }, h('div', { class: 'big' }, icon('lock')), h('h2', null, `Day ${n} is locked`), h('p', null, `Finish Day ${p.currentDay} to unlock it.`), h('div', { style: { marginTop: '16px' } }, h('a', { class: 'btn', href: `#/day/${p.currentDay}` }, `Go to Day ${p.currentDay}`))));
  }
  let sessions = {}, offset = 0, wtData = null;
  const [w, wtRes] = await Promise.all([api.get('/api/me/watch?day=' + n), api.get('/api/me/weekly-tests/day/' + n).catch(() => null)]);
  sessions = w.sessions; offset = w.serverNow - Date.now(); wtData = wtRes;
  const reloadWt = async () => { wtData = await api.get('/api/me/weekly-tests/day/' + n).catch(() => null); p = S.progress; draw(); };
  const nowS = () => Date.now() + offset;
  const remaining = (s) => (s ? Math.max(0, s.requiredS - (nowS() - s.startedAt) / 1000) : 0);
  const vstate = (idx) => { if ((p.doneKeys[n] || []).includes('v' + idx)) return 'done'; const s = sessions[idx]; if (!s) return 'idle'; return remaining(s) > 0 ? 'live' : 'ready'; };
  let last = {};

  const draw = () => {
    const y = scrollY, st = p.days[n], done = new Set(p.doneKeys[n] || []);
    const totalSteps = st.total + 1, got = st.done + (st.build ? 1 : 0);
    const groups = {};
    day.items.forEach((it, idx) => (groups[it.block] ||= []).push({ ...it, idx }));
    last = {}; day.items.forEach((_, i) => { last[i] = vstate(i); });
    mount(root,
      h('div', { class: 'dayhead' }, h('a', { class: 'iconbtn', href: '#/learn', 'aria-label': 'Back to path' }, icon('back')),
        h('div', { class: 'grow' }, h('div', { class: 'up' }, `Week ${day.week}${day.kind === 'demo' ? ' · Demo day' : day.kind === 'capstone' ? ' · Capstone' : ''}`), h('h1', null, `Day ${n}`)),
        st.complete ? chip('Complete', 'green') : chip(`${got}/${totalSteps}`)),
      bar(pct(got, totalSteps), 'big'),
      day.kind !== 'normal' ? h('div', { class: 'card tint-orange small', style: { marginTop: '14px' } }, h('b', null, day.kind === 'demo' ? 'Weekly project first, then Weekly MCQ Test. ' : 'Capstone. '), day.kind === 'demo' ? 'Ship your weekly project GitHub link below, then tap "Take weekly test" right underneath it.' : 'All 6 hours go to your capstone & final assessment.') : null,
      h('div', { style: { height: '14px' } }), buildCard(),
      wtData?.test ? h('div', { style: { marginTop: '12px' } }, weeklyTestCard(wtData, reloadWt)) : null,
      day.notes?.length ? h('div', { class: 'card tint-blue small', style: { marginTop: '12px' } }, day.notes.map((t) => h('div', null, t))) : null,
      h('div', { class: 'card tint-blue small rowf', style: { marginTop: '12px' } }, icon('hourglass'), h('span', null, 'Press ', h('b', null, 'Start'), ' on a video. A timer runs for its length, then a short quiz unlocks. Pass it to complete the video.')),
      ...Object.entries(groups).flatMap(([block, items]) => {
        const [ic, time] = BLOCKS[block] || ['📺', ''];
        return [h('div', { class: 'block-h' }, h('span', { class: 'ic' }, ic), h('div', { class: 'grow' }, h('h3', null, block.replace(/ \(.*\)/, '')), h('div', { class: 'tiny muted' }, `${time} · ${items.reduce((s, i) => s + i.min, 0)} min of video`)),
          chip(`${items.filter((i) => done.has('v' + i.idx)).length}/${items.length}`)), items.map((it, k) => videoRow(it, k))];
      }),
      terms ? termsCard() : null);
    window.scrollTo(0, y);
  };

  function videoRow(it, k) {
    const s = vstate(it.idx), sess = sessions[it.idx];
    const action = s === 'done' ? chip('Completed', 'green')
      : s === 'live' ? h('button', { class: 'tpill', 'data-t': it.idx, onclick: () => openSheet(it), 'aria-label': 'Open timer' }, mmss(remaining(sess)))
      : s === 'ready' ? h('button', { class: 'btn sm pulse', onclick: () => openSheet(it) }, 'Take quiz')
      : h('button', { class: 'btn sm', onclick: () => { window.open(it.url, '_blank', 'noopener,noreferrer'); startWatch(it); } }, icon('play'), 'Start');
    return h('div', { class: `vrow ${s}`, 'data-idx': it.idx, style: { animationDelay: k * 40 + 'ms' } },
      h('div', { class: 'vn' }, s === 'done' ? icon('check') : it.idx + 1), h('div', { class: 'grow' }, h('div', { class: 't' }, it.title), h('div', { class: 'meta' }, h('span', null, it.channel), h('span', null, `${it.min} min`), it.speed ? chip(it.speed) : null, s === 'done' ? null : s === 'idle' ? h('span', null, `timer ${mmss(Math.round(it.min * 60 / (parseFloat(it.speed) || 1) * 0.9))}`) : null)),
      action, s === 'done' ? h('a', { class: 'small', href: it.url, target: '_blank', rel: 'noopener noreferrer', title: 'Rewatch' }, icon('external')) : null);
  }

  async function startWatch(it) {
    try { const r = await api.post('/api/me/watch/start', { day: n, idx: it.idx }); offset = r.serverNow - Date.now(); sessions[it.idx] = r.session; draw(); openSheet(it); }
    catch (e) { toast(e.message, 'err'); }
  }

  function openSheet(it) {
    const sess = sessions[it.idx]; if (!sess) return;
    modal((close) => {
      const rem0 = remaining(sess);
      const time = h('div', { class: 'time' }, mmss(rem0));
      const r = ring(168, 7, 100 * (1 - rem0 / sess.requiredS), time);
      const quizBtn = h('button', { class: 'btn block' + (rem0 > 0 ? ' off' : ' pulse'), disabled: rem0 > 0, onclick: async (e) => { e.target.disabled = true; try { const q = await api.post('/api/me/watch/quiz', { day: n, idx: it.idx }); close(); openQuiz(it, q); } catch (er) { toast(er.message, 'err'); e.target.disabled = false; } } }, 'Take the quiz');
      const msg = h('div', { class: 'small muted' }, rem0 > 0 ? 'Watch the video. The quiz unlocks when the timer ends.' : 'Timer complete. You are ready for the quiz.');
      const box = h('div', { class: 'watch' }, h('div', { class: 'up' }, `${it.channel} · ${it.min} min at ${it.speed || '1x'}`), h('h3', { style: { maxWidth: '34ch' } }, it.title), r.el, msg,
        h('div', { class: 'rowf', style: { gap: '8px', width: '100%' } }, h('a', { class: 'btn white', style: { flex: 1 }, href: it.url, target: '_blank', rel: 'noopener noreferrer' }, icon('external'), 'Open video'), h('button', { class: 'btn ghost', onclick: close }, 'Close')), quizBtn,
        h('div', { class: 'tiny muted' }, 'You can close this. The timer keeps running, even if you leave the page.'));
      const iv = setInterval(() => {
        if (!box.isConnected) return clearInterval(iv);
        const rem = remaining(sess); time.textContent = mmss(rem); r.set(100 * (1 - rem / sess.requiredS));
        if (rem <= 0) { clearInterval(iv); quizBtn.disabled = false; quizBtn.classList.remove('off'); quizBtn.classList.add('pulse'); msg.textContent = 'Timer complete. You are ready for the quiz.'; beep('ok'); draw(); }
      }, 1000);
      return box;
    });
  }

  function openQuiz(it, q) {
    if (q.mode === 'takeaway') return takeaway(it, q);
    const qs = q.questions, answers = {}; let i = 0;
    const root2 = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Video quiz' }); document.body.append(root2);
    const quit = () => root2.remove();
    const draw2 = () => {
      const cq = qs[i], picked = answers[cq.id];
      mount(root2,
        h('div', { class: 'quiz-top' }, h('button', { class: 'iconbtn', 'aria-label': 'Close quiz', onclick: quit }, icon('x')), h('div', { class: 'grow' }, bar(pct(i, qs.length)))),
        h('div', { class: 'quiz-body', key: i }, h('div', { class: 'up' }, `Question ${i + 1} of ${qs.length} · pass mark ${q.passMark}/${qs.length}`), h('h2', null, cq.q), h('div', { class: 'stack-s' }, cq.options.map((o, k) => h('button', { class: 'opt' + (picked === o ? ' sel' : ''), onclick: () => { answers[cq.id] = o; draw2(); } }, h('span', { class: 'k' }, k + 1), o)))),
        h('div', { class: 'quiz-foot' }, h('div', { class: 'in-foot' }, h('span', { class: 'small muted' }, it.title.slice(0, 60)), h('button', { class: 'btn' + (picked ? '' : ' off'), disabled: !picked, style: { minWidth: '160px' }, onclick: async (e) => {
          if (i < qs.length - 1) { i++; draw2(); return; }
          e.target.disabled = true;
          try { const res = await api.post('/api/me/watch/submit', { day: n, idx: it.idx, answers: qs.map((x) => ({ id: x.id, answer: answers[x.id] })) }); result(res); } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
        } }, i < qs.length - 1 ? 'Next' : 'Submit answers'))));
    };
    const result = (res) => {
      if (res.passed) { setProgress(res.progress); p = res.progress; beep('win'); confetti(res.score === res.total ? 90 : 40); }
      else { sessions[it.idx] = res.session; offset = res.serverNow - Date.now(); beep('bad'); }
      mount(root2, h('div', { class: 'quiz-top' }, h('span', { class: 'grow' }), h('button', { class: 'iconbtn', 'aria-label': 'Close', onclick: () => { quit(); finishUp(); } }, icon('x'))),
        h('div', { class: 'quiz-body', style: { justifyContent: 'center', textAlign: 'center', alignItems: 'center' } },
          h('div', { style: { width: '84px', height: '84px', borderRadius: '50%', background: res.passed ? 'var(--fg)' : 'var(--danger-bg)', color: res.passed ? '#fff' : 'var(--danger)', display: 'grid', placeItems: 'center', fontSize: '38px' } }, icon(res.passed ? 'check' : 'x')),
          h('h1', null, res.passed ? (res.score === res.total ? 'Perfect score' : 'Quiz passed') : 'Not quite yet'),
          h('div', { class: 'rowf', style: { justifyContent: 'center' } }, chip(`${res.score}/${res.total} correct`, res.passed ? 'green' : 'red'), res.passed ? chip(`+${res.xp} XP`) : chip(`need ${res.need}`)),
          res.passed ? h('p', { class: 'muted' }, 'Video completed. Nicely done.') : h('p', { class: 'muted', style: { maxWidth: '36ch' } }, 'Go back to the video and revisit the parts you missed. The quiz unlocks again after a short re-watch.'),
          h('div', { class: 'stack-s', style: { width: '100%', textAlign: 'left' } }, qs.map((x, k) => h('div', { class: 'rowf small', style: { padding: '8px 0', borderBottom: '1px solid var(--line)' } }, icon(res.results[k].correct ? 'check' : 'x'), h('span', { class: 'grow' }, x.q), res.passed && !res.results[k].correct ? h('span', { class: 'tiny muted' }, 'Answer: ' + res.results[k].answer) : null))),
          h('button', { class: 'btn block', onclick: () => { quit(); finishUp(); } }, res.passed ? 'Continue' : 'Back to the video')));
      const before = S.progress;
      function finishUp() {
        const was = res.passed && res.progress.days[n].complete;
        draw(); if (res.passed) { xpPop(res.xp, root); if (was && !completedBefore) celebrate(); } else openSheet(it);
      }
    };
    const completedBefore = p.days[n].complete;
    draw2();
  }

  function takeaway(it, q) {
    modal((close) => {
      const ta = h('textarea', { class: 'in', placeholder: 'Two or three sentences: what are the key ideas and what would you apply?' });
      const cnt = h('span', { class: 'tiny muted' }, `0 / ${q.minChars}`);
      ta.oninput = () => { cnt.textContent = `${ta.value.trim().length} / ${q.minChars}`; };
      return h('div', { class: 'stack' }, h('div', { class: 'up' }, 'Reflection'), h('h2', null, 'What did you learn?'), h('p', { class: 'muted small' }, 'This video does not have a quiz yet. Write your key takeaways instead. Your mentor can read them.'), h('div', { class: 'small' }, it.title), ta, cnt,
        h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn white', onclick: close }, 'Cancel'), h('button', { class: 'btn', onclick: async (e) => {
          e.target.disabled = true;
          try { const was = p.days[n].complete; const res = await api.post('/api/me/watch/submit', { day: n, idx: it.idx, takeaway: ta.value }); p = res.progress; setProgress(p); close(); beep('win'); toast(`Video completed · +${res.xp} XP`, 'xp'); draw(); if (!was && p.days[n].complete) celebrate(); }
          catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
        } }, 'Submit')));
    });
  }

  function celebrate() {
    beep('win'); confetti(110);
    modal((close) => h('div', { class: 'stack center' }, h('div', { style: { width: '72px', height: '72px', borderRadius: '50%', background: 'var(--fg)', color: '#fff', display: 'grid', placeItems: 'center', margin: '0 auto', fontSize: '32px' } }, icon('check')),
      h('h1', null, `Day ${n} complete`), h('p', { class: 'muted' }, day.kind === 'demo' ? 'Demo day done. Great week.' : 'You learned, you shipped. Keep the streak going.'),
      h('div', { class: 'rowf', style: { justifyContent: 'center', gap: '22px' } }, h('span', { class: 'stat' }, icon('flame'), p.streak), h('span', { class: 'stat' }, icon('bolt'), p.xp + ' XP'), h('span', { class: 'stat' }, icon('medal'), 'Lv ' + p.level)),
      n < S.boot.totalDays ? h('button', { class: 'btn block', onclick: () => { close(); go('/day/' + (n + 1)); } }, `Continue to Day ${n + 1}`) : h('button', { class: 'btn block', onclick: () => { close(); go('/learn'); } }, 'Finish program'),
      h('button', { class: 'btn ghost', onclick: () => { close(); go('/learn'); } }, 'Back to the path')));
  }

  function buildCard() {
    const b = p.builds[n], st = b?.status;
    const url = h('input', { class: 'in', type: 'url', placeholder: 'https://github.com/you/intern-45-days/commit/…', value: b?.url || '' });
    const notes = h('textarea', { class: 'in', placeholder: 'What did you build? What did you learn? (optional)', style: { minHeight: '70px' } });
    const submit = h('button', { class: 'btn inv', onclick: async () => {
      submit.disabled = true;
      try {
        const before = p.days[n].complete;
        p = await api.post('/api/me/build', { day: n, url: url.value, notes: notes.value }); setProgress(p); beep('win'); confetti(40); if (!b) xpPop(75, submit); toast(b ? 'Updated' : 'Build shipped · +75 XP. You get +50 XP more when it is approved', 'xp');
        draw(); if (!before && p.days[n].complete) setTimeout(celebrate, 700);
      } catch (e) { toast(e.message, 'err'); submit.disabled = false; }
    } }, b ? 'Update link' : 'Ship it · +75 XP');
    return h('div', { class: 'build' },
      h('div', { class: 'rowf between wrap' }, h('div', { class: 'up' }, day.kind === 'normal' ? 'Build today · 90 min' : `Weekly project · Week ${day.week}`), st ? statusChip(st) : null), h('div', { class: 't' }, dayBuildText(day)),
      st === 'pending' ? h('div', { class: 'card small' }, 'Waiting for a council member to review it. You get +50 XP more when it is approved.') : null, st === 'approved' ? h('div', { class: 'card small' }, h('b', null, 'Approved · +50 XP')) : null,
      st === 'rework' && b.feedback ? h('div', { class: 'card small' }, h('b', null, 'Mentor feedback: '), b.feedback) : null, st === 'approved' && b.feedback ? h('div', { class: 'card small' }, h('b', null, 'Mentor: '), b.feedback) : null,
      h('label', { class: 'f' }, 'Link to your pushed code. No push = day not done', url), !b || st === 'rework' ? h('label', { class: 'f' }, 'Notes', notes) : null, submit);
  }

  function termsCard() {
    const st = p.days[n];
    return h('div', { class: 'stack', style: { marginTop: '26px' } },
      h('div', { class: 'block-h', style: { margin: '0 0 4px' } }, h('span', { class: 'ic' }, '🧩'), h('div', { class: 'grow' }, h('h3', null, 'Key terms: ' + terms.topic), h('div', { class: 'tiny muted' }, 'Plain-English system design vocabulary')), terms.video ? h('a', { class: 'btn white sm', href: terms.video, target: '_blank', rel: 'noopener noreferrer' }, 'Video') : null),
      terms.terms.map((t) => h('div', { class: 'term stack-s' }, h('b', null, t.term), h('div', null, t.meaning), t.example ? h('div', { class: 'small muted' }, 'Example: ' + t.example) : null)),
      h('button', { class: 'btn white block', onclick: () => startTermQuiz(n, plan, st.quiz, () => { p = S.progress; draw(); }) }, st.quiz ? 'Practice the terms again' : 'Terms quiz · up to +25 XP'));
  }

  draw();
  tickId = setInterval(() => {
    if (!root.isConnected) return clearInterval(tickId);
    let changed = false;
    day.items.forEach((_, i) => { const s = vstate(i); if (last[i] !== s) changed = true; });
    if (changed) { if (!document.querySelector('.modal-bg,.overlay')) draw(); return; }
    root.querySelectorAll('.tpill[data-t]').forEach((el) => { el.textContent = mmss(remaining(sessions[el.dataset.t])); });
  }, 1000);
  return root;
}

// =============== TERMS QUIZ (daily bonus) ===============
function buildQuestions(n, plan) {
  const all = Object.entries(plan.terms).flatMap(([d, v]) => v.terms.map((t) => ({ ...t, day: +d }))).filter((t) => t.meaning);
  let pool = all.filter((t) => t.day === n);
  const earlier = shuffle(all.filter((t) => t.day < n));
  while (pool.length < 5 && earlier.length) pool.push(earlier.pop());
  pool = shuffle(pool).slice(0, 5);
  return pool.map((t) => {
    const wrong = shuffle(all.filter((x) => x.term !== t.term && x.meaning !== t.meaning)).slice(0, 3);
    return { q: `What does “${t.term}” mean?`, answer: t.meaning, options: shuffle([t.meaning, ...wrong.map((w) => w.meaning)]) };
  });
}
function startTermQuiz(n, plan, already, onDone) {
  const qs = buildQuestions(n, plan); let i = 0, score = 0, picked = null, checked = false;
  const root = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Terms quiz' });
  document.body.append(root);
  const quit = () => root.remove();
  const draw = () => {
    if (i >= qs.length) return finish();
    const q = qs[i], good = picked === q.answer;
    const opts = q.options.map((o, k) => h('button', { class: 'opt' + (picked === o && !checked ? ' sel' : '') + (checked && o === q.answer ? ' right' : '') + (checked && picked === o && o !== q.answer ? ' wrong shake' : ''), disabled: checked, onclick: () => { picked = o; draw(); } }, h('span', { class: 'k' }, k + 1), o));
    mount(root,
      h('div', { class: 'quiz-top' }, h('button', { class: 'iconbtn', 'aria-label': 'Quit quiz', onclick: quit }, icon('x')), h('div', { class: 'grow' }, bar(pct(i + (checked ? 1 : 0), qs.length)))),
      h('div', { class: 'quiz-body' }, h('div', { class: 'up' }, `Key terms · ${i + 1} of ${qs.length}`), h('h2', null, q.q), h('div', { class: 'stack-s' }, opts)),
      h('div', { class: 'quiz-foot ' + (checked ? (good ? 'good' : 'badx') : '') }, h('div', { class: 'in-foot' },
        checked ? h('div', { class: 'grow' }, h('b', null, good ? 'Correct' : 'Not quite'), !good && h('div', { class: 'small' }, 'Answer: ' + q.answer)) : h('span', null),
        h('button', { class: 'btn' + (picked || checked ? '' : ' off'), disabled: !picked && !checked, style: { minWidth: '150px' }, onclick: () => {
          if (!checked) { checked = true; if (picked === q.answer) { score++; beep('ok'); } else beep('bad'); draw(); } else { i++; picked = null; checked = false; draw(); }
        } }, checked ? 'Continue' : 'Check'))));
  };
  async function finish() {
    let xp = 0, err = null;
    try { const before = S.progress.xp; const p = await api.post('/api/me/quiz', { day: n, score, total: qs.length }); xp = p.xp - before; setProgress(p); } catch (e) { err = e.message; }
    const perfect = score === qs.length; beep('win'); if (perfect) confetti(70);
    mount(root, h('div', { class: 'quiz-body', style: { justifyContent: 'center', textAlign: 'center', alignItems: 'center' } }, h('h1', null, perfect ? 'Perfect' : score >= 3 ? 'Nice work' : 'Keep practicing'),
      h('div', { class: 'rowf', style: { justifyContent: 'center' } }, chip(`${score}/${qs.length} correct`, 'green'), chip(xp > 0 ? `+${xp} XP` : already ? 'XP already earned' : '+0 XP')), err && h('p', { class: 'muted' }, err),
      h('button', { class: 'btn block', onclick: () => { quit(); onDone?.(); } }, 'Continue')));
  }
  draw();
}

// =============== ATTENDANCE ===============
async function attendanceView() {
  const minWeek = S.boot.startWeek || S.boot.weekStart;
  const thisWeek = S.boot.weekStart < minWeek ? minWeek : S.boot.weekStart;
  let week = thisWeek;
  const root = h('div', { class: 'main' });
  let att, draft;
  const load = async () => { att = await api.get('/api/me/attendance?week=' + week); draft = { ...att.plan }; draw(); };
  const labCount = () => Object.values(draft).filter((m) => m === 'lab').length, remCount = () => Object.values(draft).filter((m) => m === 'remote').length;
  const dirty = () => JSON.stringify(draft) !== JSON.stringify(att.plan);

  function draw() {
    const todayDow = new Date().getDay() || 7, today = att.today;
    const ready = labCount() === 3 && remCount() === 3, ci = att.checkins[today];
    mount(root, h('div', { class: 'stack' },
      head('Attendance', 'Every week: 3 days at the CoE Lab and 3 days remote.'),
      h('div', { class: 'seg', style: { alignSelf: 'flex-start' } }, h('button', { class: week === thisWeek ? 'on' : '', onclick: () => { week = thisWeek; load(); } }, S.boot.weekStart < minWeek ? 'Week 1' : 'This week'), h('button', { class: week !== thisWeek ? 'on' : '', onclick: () => { week = addDaysStr(thisWeek, 7); load(); } }, 'Next week')),
      att.days.some((d) => d.date === today) && todayDow !== 7 ? checkinCard(ci, att.plan[todayDow]) : null,
      h('div', { class: 'card stack' }, h('div', { class: 'rowf between wrap' }, h('h3', null, `Plan · ${fmtDate(week)} – ${fmtDate(addDaysStr(week, 5))}`), h('div', { class: 'rowf' }, chip(`Lab ${labCount()}/3`, labCount() === 3 ? 'green' : 'orange'), chip(`Remote ${remCount()}/3`, remCount() === 3 ? 'green' : 'orange'))),
        h('div', { class: 'rowf wrap' }, h('button', { class: 'btn white sm', onclick: () => preset([1, 3, 5]) }, 'Lab: Mon · Wed · Fri'), h('button', { class: 'btn white sm', onclick: () => preset([2, 4, 6]) }, 'Lab: Tue · Thu · Sat')),
        att.days.map((d) => {
          const c = att.checkins[d.date], locked = !!c || (d.date < today && att.plan[d.dow]), m = draft[d.dow];
          return h('div', { class: 'rowf', style: { padding: '10px 0', borderTop: '1px solid var(--line)' } }, h('div', { style: { width: '56px' } }, h('b', null, DOW[d.dow]), h('div', { class: 'tiny muted' }, fmtDate(d.date))),
            h('div', { class: 'grow' }, c ? h('div', { class: 'rowf wrap', style: { gap: '6px' } }, chip(c.mode === 'lab' ? '🏫 Checked in at Lab' : '🏠 Checked in remote', 'green'), c.offPlan ? chip('off plan', 'orange') : null) : d.date === today && !m ? chip('Not planned', 'orange') : null),
            h('div', { class: 'seg' }, ['lab', 'remote'].map((mode) => h('button', { class: m === mode ? 'on' : '', disabled: locked, 'aria-pressed': String(m === mode), onclick: () => { draft[d.dow] = mode; draw(); } }, mode === 'lab' ? '🏫 Lab' : '🏠 Remote'))));
        }),
        h('button', { class: 'btn block' + (ready && dirty() ? '' : ' off'), disabled: !(ready && dirty()), onclick: save }, !ready ? 'Choose exactly 3 Lab days' : dirty() ? 'Save my week' : 'Saved')),
      h('div', { class: 'grid2' }, stat('🏫', S.progress.labDays, 'Lab days attended'), stat('🏠', S.progress.remoteDays, 'Remote days attended'))));
  }
  const stat = (e, n, l) => h('div', { class: 'card' }, h('div', { style: { fontSize: '20px' } }, e), h('div', { style: { fontSize: '30px', fontWeight: 650, letterSpacing: '-.03em' } }, n), h('div', { class: 'small muted' }, l));
  function preset(labDays) { for (const d of [1, 2, 3, 4, 5, 6]) { if (att.checkins[att.days[d - 1].date]) continue; draft[d] = labDays.includes(d) ? 'lab' : 'remote'; } draw(); }
  async function save() { try { att = await api.put('/api/me/attendance', { weekStart: week, plan: draft }); draft = { ...att.plan }; toast('Week planned', 'ok'); beep('ok'); draw(); } catch (e) { toast(e.message, 'err'); } }
  function checkinCard(ci, planned) {
    if (ci) return h('div', { class: 'card rowf' }, icon(ci.mode === 'lab' ? 'building' : 'home'), h('div', null, h('h3', null, 'You are checked in today'), h('div', { class: 'small muted' }, ci.mode === 'lab' ? 'At the CoE Lab' : 'Working remotely' + (ci.note ? ': ' + ci.note : ''), ci.distanceM != null ? ` · ${ci.distanceM >= 1000 ? (ci.distanceM / 1000).toFixed(1) + ' km' : ci.distanceM + ' m'} from the lab` : '')));
    if (!planned) return h('div', { class: 'card tint-orange' }, h('b', null, 'Plan your week first'), h('div', { class: 'small' }, 'Choose your 3 Lab days below, then you can check in.'));
    let mode = planned; const code = h('input', { class: 'in', inputMode: 'numeric', maxLength: 4, placeholder: '0000', style: { fontSize: '26px', letterSpacing: '.4em', textAlign: 'center', fontWeight: 650 } });
    const note = h('textarea', { class: 'in', placeholder: 'Stand-up: what will you build today? (min 10 characters)' });
    const wrap = h('div', { class: 'stack' });
    const go2 = h('button', { class: 'btn block', onclick: async () => {
      go2.disabled = true;
      try { go2.textContent = 'Getting your location…'; const loc = await getLocation(S.boot.location.required); go2.textContent = 'Checking in…'; att = await api.post('/api/me/checkin', { mode, code: code.value, note: note.value, ...(loc || {}) }); S.progress = await api.get('/api/me/progress'); S.renderTop(); beep('win'); confetti(30); toast('Checked in · +10 XP', 'xp'); draft = { ...att.plan }; draw(); } catch (e) { toast(e.message, 'err'); go2.disabled = false; go2.textContent = 'Check in · +10 XP'; }
    } }, 'Check in · +10 XP');
    const paint = () => mount(wrap, h('div', { class: 'seg', style: { alignSelf: 'flex-start' } }, ['lab', 'remote'].map((m) => h('button', { class: mode === m ? 'on' : '', onclick: () => { mode = m; paint(); } }, m === 'lab' ? '🏫 At the CoE Lab' : '🏠 Remote'))),
      mode !== planned ? h('div', { class: 'chip orange' }, `Today you planned ${planned === 'lab' ? 'Lab' : 'Remote'}. This will be flagged as off plan.`) : null,
      mode === 'lab' ? h('label', { class: 'f' }, 'Lab code (ask a council member at the lab)', code) : h('label', { class: 'f' }, 'Stand-up update', note),
      h('div', { class: 'small muted rowf', style: { alignItems: 'flex-start' } }, icon('pin'), h('span', null, S.boot.location.required ? 'Your browser will ask to share your location. It is recorded only when you check in, and only council and the Super Admin can see it.' : 'Your location is optional.', mode === 'lab' && S.boot.location.labSet ? ` Lab check-in must be within ${S.boot.location.radius} m of the CoE Lab.` : '')), go2);
    paint();
    return h('div', { class: 'card stack', style: { borderColor: 'var(--fg)' } }, h('h3', null, "Today's check-in"), wrap);
  }
  await load();
  return root;
}

// =============== QUESTS ===============
async function tasksView() {
  const root = h('div', { class: 'main' }); let list = await api.get('/api/me/tasks'), tab = 'todo';
  const draw = () => {
    const f = { todo: (t) => t.status === 'todo' || t.status === 'rework', submitted: (t) => t.status === 'submitted', approved: (t) => t.status === 'approved' };
    const counts = Object.fromEntries(Object.keys(f).map((k) => [k, list.filter(f[k]).length]));
    const ms = {};
    for (const t of list) if (t.milestone_id) { const m = (ms[t.milestone_id] ||= { title: t.milestone_title, n: 0, done: 0 }); m.n++; if (t.status === 'approved') m.done++; }
    mount(root, h('div', { class: 'stack' }, head('Quests', 'Tasks and milestones from the Student Council and Super Admin.'),
      Object.keys(ms).length ? h('div', { class: 'grid2' }, Object.values(ms).map((m) => h('div', { class: 'card stack-s' }, h('div', { class: 'up' }, 'Milestone'), h('b', null, m.title), bar(pct(m.done, m.n)), h('div', { class: 'tiny muted' }, `${m.done}/${m.n} quests approved`)))) : null,
      h('div', { class: 'tabs' }, [['todo', 'To do'], ['submitted', 'In review'], ['approved', 'Done']].map(([k, l]) => h('button', { class: 'tab' + (tab === k ? ' on' : ''), onclick: () => { tab = k; draw(); } }, `${l} (${counts[k]})`))),
      list.filter(f[tab]).length ? list.filter(f[tab]).map(taskCard) : h('div', { class: 'card empty' }, h('div', { class: 'big' }, icon(tab === 'todo' ? 'sparkles' : 'inbox')), h('p', null, tab === 'todo' ? 'All caught up. New quests will appear here.' : 'Nothing here yet.'))));
  };
  const taskCard = (t) => h('div', { class: 'card stack-s' + (t.status === 'rework' ? ' tint-red' : '') },
    h('div', { class: 'rowf between wrap' }, h('b', { style: { fontSize: '16px' } }, t.title), h('div', { class: 'rowf wrap' }, statusChip(t.status), chip('⚡ ' + t.xp + ' XP'))),
    h('div', { class: 'rowf wrap' }, t.milestone_title ? chip('🚩 ' + t.milestone_title) : null, dueChip(t.due_date, t.status === 'approved'), h('span', { class: 'tiny muted' }, 'from ' + (t.created_by_name || 'Council'))),
    t.description ? h('p', { class: 'review-text small' }, t.description) : null, t.link ? h('div', { class: 'small' }, '📎 ', linkOut(t.link, 'Reference material')) : null,
    t.feedback ? h('div', { class: 'card tint-orange small' }, h('b', null, 'Feedback: '), t.feedback) : null,
    t.proof_url || t.note ? h('div', { class: 'small muted' }, 'Your submission: ', t.proof_url ? linkOut(t.proof_url, 'link') : null, t.note ? ` ${t.note}` : '') : null,
    t.status !== 'approved' ? h('div', null, h('button', { class: 'btn sm' + (t.status === 'submitted' ? ' white' : ''), onclick: () => submitModal(t) }, t.status === 'submitted' ? 'Edit submission' : t.status === 'rework' ? 'Resubmit' : 'Submit work')) : null);
  const submitModal = (t) => modal((close) => {
    const link = h('input', { class: 'in', type: 'url', placeholder: 'https://… (GitHub, doc, demo video)', value: t.proof_url || '' }), note = h('textarea', { class: 'in', placeholder: 'What did you do?', value: t.note || '' });
    return h('div', { class: 'stack' }, h('h2', null, t.title), h('label', { class: 'f' }, 'Proof link', link), h('label', { class: 'f' }, 'Notes', note),
      h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn white', onclick: close }, 'Cancel'), h('button', { class: 'btn', onclick: async (e) => {
        e.target.disabled = true;
        try { const r = await api.post(`/api/me/tasks/${t.id}/submit`, { proof_url: link.value, note: note.value }); list = list.map((x) => (x.id === t.id ? r : x)); close(); tab = 'submitted'; beep('ok'); toast('Sent for review', 'ok'); draw(); S.refreshBadges?.(); } catch (er) { toast(er.message, 'err'); e.target.disabled = false; }
      } }, 'Submit')));
  });
  draw(); return root;
}

// =============== LEADERBOARD ===============
async function ranksView() {
  const rows = await api.get('/api/leaderboard'); let weekly = true;
  const root = h('div', { class: 'main' });
  const draw = () => {
    const sorted = [...rows].sort((a, b) => (weekly ? b.weekXp - a.weekXp : b.xp - a.xp) || b.xp - a.xp);
    mount(root, h('div', { class: 'stack' }, head('Leaderboard', 'Weekly XP resets every Monday. Learn, build, check in, repeat.'),
      h('div', { class: 'seg', style: { alignSelf: 'flex-start' } }, h('button', { class: weekly ? 'on' : '', onclick: () => { weekly = true; draw(); } }, 'This week'), h('button', { class: !weekly ? 'on' : '', onclick: () => { weekly = false; draw(); } }, 'All time')),
      h('div', { class: 'card stack-s' }, sorted.map((r, i) => lbRow(r, i, false, weekly)))));
  };
  draw(); return root;
}

export const learnerRoutes = [
  { path: '/learn', render: learnView, learner: true, title: 'Learn' }, { path: '/day/:n', render: dayView, learner: true, title: 'Day' },
  { path: '/attendance', render: attendanceView, learner: true, title: 'Attendance' }, { path: '/tasks', render: tasksView, learner: true, title: 'Quests' },
  { path: '/ranks', render: ranksView, learner: true, title: 'Leaderboard' }
];
