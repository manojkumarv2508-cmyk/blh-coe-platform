// Tiny UI toolkit: hyperscript, icons, toasts, modals, motion helpers. No innerHTML with user data anywhere.

// ---------- line icons (24px grid, stroke) ----------
const ICONS = {
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M9.9 4.2A10.5 10.5 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="m2 2 20 20"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  medal: '<circle cx="12" cy="8" r="6"/><path d="m15.5 13 1.5 9-5-3-5 3 1.5-9"/>',
  map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.7V17c0 .6-.5 1-2 1.2-.2.5-1 2-1 3.8M14 14.7V17c0 .6.5 1 2 1.2.2.5 1 2 1 3.8M18 2H6v7a6 6 0 0 0 12 0z"/>',
  home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
  building: '<path d="M4 22V4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v18zM9 22v-4h6v4"/><path d="M8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01"/>',
  check: '<path d="M20 6 9 17l-5-5"/>', 'check-circle': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  landmark: '<path d="M3 22h18M6 18v-7M10 18v-7M14 18v-7M18 18v-7M12 2 3 7v3h18V7z"/>',
  repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"/>',
  cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  sigma: '<path d="M18 7V5a1 1 0 0 0-1-1H6.5a.5.5 0 0 0-.4.8l4.5 6a2 2 0 0 1 0 2.4l-4.5 6a.5.5 0 0 0 .4.8H17a1 1 0 0 0 1-1v-2"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  play: '<path d="m6 3 14 9-14 9z"/>',
  chart: '<path d="M3 3v18h18"/><path d="m7 14 4-4 4 4 5-6"/>',
  activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="2"/><path d="M12 8V4M2 14h2M20 14h2M9 13v2M15 13v2"/><circle cx="12" cy="3" r="1"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  rocket: '<path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2a2.2 2.2 0 0 0-.1-2.9 2.2 2.2 0 0 0-2.9-.1z"/><path d="m12 15-3-3a22 22 0 0 1 2-4A13 13 0 0 1 22 2c0 2.7-.8 7.5-6 11a22 22 0 0 1-4 2zM9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0M12 15v5s3-.6 4-2c1.1-1.6 0-5 0-5"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  cap: '<path d="M22 10 12 5 2 10l10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5M22 10v6"/>',
  sparkles: '<path d="m12 3 1.9 5.8L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z"/><path d="M19 3v4M17 5h4M5 17v4M3 19h4"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="m5.5 5.1-3.5 6.9v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  hourglass: '<path d="M5 22h14M5 2h14M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4A2 2 0 0 0 17 6.2V2"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  clip: '<path d="m21.4 11-9.2 9.2a6 6 0 0 1-8.5-8.5l8.6-8.6A4 4 0 1 1 18 8.8l-8.6 8.6a2 2 0 0 1-2.8-2.8l8.5-8.5"/>',
  clipboard: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 7L2 7"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7"/>',
  gem: '<path d="M6 3h12l4 6-10 13L2 9z"/><path d="M11 3 8 9l4 13 4-13-3-6M2 9h20"/>',
  sprout: '<path d="M7 20h10M10 20c5.5-2.5.8-6.4 3-10"/><path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8zM14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z"/>',
  coffee: '<path d="M17 8h1a4 4 0 1 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM6 2v2M10 2v2M14 2v2"/>',
  compass: '<circle cx="12" cy="12" r="10"/><path d="m16.2 7.8-2.1 6.3-6.3 2.1 2.1-6.3z"/>',
  bulb: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5M9 18h6M10 22h4"/>',
  book: '<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>',
  megaphone: '<path d="m3 11 18-5v12L3 14z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
  cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9z"/>',
  crown: '<path d="m2 4 3 12h14l3-12-6 7-4-7-4 7z"/><path d="M5 20h14"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  star: '<path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  flask: '<path d="M10 2v7.5L4 20a1 1 0 0 0 .9 1.5h14.2A1 1 0 0 0 20 20l-6-10.5V2M8.5 2h7"/>',
  down: '<path d="M12 5v14M5 12l7 7 7-7"/>', print: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  external: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>', edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', back: '<path d="m15 18-6-6 6-6"/>', fwd: '<path d="m9 18 6-6-6-6"/>', dots: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'
};
const EMOJI = {
  '🔥': 'flame', '🌋': 'flame', '⚡': 'bolt', '🏅': 'medal', '🗺': 'map', '📍': 'pin', '🎯': 'target', '🏆': 'trophy', '🏠': 'home', '🏫': 'building', '✅': 'check-circle', '✓': 'check',
  '✗': 'x', '❌': 'x', '✕': 'x', '📝': 'file', '⚙': 'sliders', '👥': 'users', '🏛': 'landmark', '🔁': 'repeat', '🔄': 'repeat', '😴': 'moon', '🛠': 'wrench', '🧠': 'cpu', '💻': 'code', '📐': 'sigma',
  '🏗': 'layers', '🧩': 'grid', '📺': 'play', '📈': 'chart', '🧬': 'activity', '🖼': 'image', '🤖': 'bot', '🔎': 'search', '🛡': 'shield', '🚀': 'rocket', '🔒': 'lock', '🎓': 'cap', '🎉': 'sparkles',
  '📭': 'inbox', '📅': 'calendar', '🗓': 'calendar', '⏳': 'hourglass', '🔗': 'link', '📎': 'clip', '📋': 'clipboard', '📨': 'mail', '🚩': 'flag', '💎': 'gem', '🌱': 'sprout', '🍱': 'coffee',
  '🧭': 'compass', '💡': 'bulb', '📚': 'book', '📣': 'megaphone', '☁': 'cloud', '👑': 'crown', '🙂': 'user', '😀': 'user', '🤝': 'users', '🌟': 'star', '★': 'star', '⬇': 'down', '🖨': 'print',
  '🧾': 'file', '🗂': 'layers', '💬': 'chat', '🧪': 'flask', '📌': 'pin', '⏱': 'clock', '🔓': 'lock', '📺️': 'play', '👁': 'search', '✨': 'sparkles', '🎖': 'medal', '🏁': 'flag', '🦊': 'user', '🐼': 'user'
};
const EMOJI_RE = /(?:\p{Extended_Pictographic}️?(?:‍\p{Extended_Pictographic}️?)*)|[✓✗✕★]/gu;
const tpl = document.createElement('template');
export function icon(name, cls = '') {
  const span = document.createElement('span');
  span.className = 'i ' + cls;
  tpl.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.star}</svg>`;
  span.append(tpl.content.firstChild);
  return span;
}
function iconify(text) {
  const out = []; let last = 0;
  EMOJI_RE.lastIndex = 0;
  for (const m of text.matchAll(EMOJI_RE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = m[0].replace(/️/g, '');
    const name = EMOJI[key] || EMOJI[[...key][0]];
    if (name) out.push(icon(name));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
const HAS_EMOJI = new RegExp(EMOJI_RE.source, 'u');
const hasEmoji = (t) => HAS_EMOJI.test(t);

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv); }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k in el && k !== 'list' && k !== 'form') { try { el[k] = v; } catch { el.setAttribute(k, v); } }
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    if (k instanceof Node) el.append(k);
    else { const t = String(k); if (hasEmoji(t)) el.append(...iconify(t).map((x) => (typeof x === 'string' ? document.createTextNode(x) : x))); else el.append(document.createTextNode(t)); }
  }
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
export const mount = (el, ...kids) => { clear(el); add(el, kids); return el; };

// ---------- brand ----------
export const logoVit = (cls = '') => h('img', { class: 'logo-vit ' + cls, src: '/img/vit.png', alt: 'Vivekananda Institute of Technology', width: 300, height: 346 });
export const logoBlh = (cls = '') => h('img', { class: 'logo-blh ' + cls, src: '/img/blh.png', alt: 'Bharath Lighthouse', width: 702, height: 246 });
export const mascot = () => null; // retired: brand logos are used instead

// ---------- feedback / motion ----------
let muted = true;
try { muted = localStorage.getItem('muted') !== '0'; } catch {}
export const isMuted = () => muted;
export function setMuted(m) { muted = m; try { localStorage.setItem('muted', m ? '1' : '0'); } catch {} }
let actx;
export function beep(kind = 'ok') {
  if (muted) return;
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)();
    const notes = kind === 'ok' ? [660, 880] : kind === 'win' ? [523, 659, 784, 1046] : [220, 165];
    notes.forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, actx.currentTime + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.08, actx.currentTime + i * 0.09 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + i * 0.09 + 0.2);
      o.connect(g).connect(actx.destination); o.start(actx.currentTime + i * 0.09); o.stop(actx.currentTime + i * 0.09 + 0.22);
    });
  } catch {}
}
export function toast(msg, type = '') {
  const t = h('div', { class: 'toast ' + type, role: 'status' }, msg);
  $('#toasts').append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 250); }, type === 'err' ? 4800 : 2400);
}
export function confetti(n = 60) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = h('div', { class: 'confetti' });
  const colors = ['#0a0a0a', '#0a0a0a', '#737373', '#a3a3a3', '#d4d4d4'];
  for (let i = 0; i < n; i++) box.append(h('i', { style: { left: Math.random() * 100 + '%', background: colors[i % colors.length], animationDuration: 1.4 + Math.random() * 1.6 + 's', animationDelay: Math.random() * 0.3 + 's', transform: `rotate(${Math.random() * 360}deg)`, width: 5 + Math.random() * 6 + 'px', height: 8 + Math.random() * 8 + 'px' } }));
  document.body.append(box); setTimeout(() => box.remove(), 3600);
}
export function xpPop(amount, anchor) {
  const r = anchor?.getBoundingClientRect?.() || { left: innerWidth / 2, top: innerHeight / 2, width: 0 };
  const p = h('div', { class: 'xp-pop', style: { left: r.left + r.width / 2 - 24 + 'px', top: r.top - 6 + 'px' } }, `+${amount} XP`);
  document.body.append(p); setTimeout(() => p.remove(), 1000);
}
export function countUp(el, to, ms = 900) {
  const from = Number(el.dataset.v || 0); el.dataset.v = to;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || from === to) { el.textContent = to.toLocaleString(); return el; }
  const t0 = performance.now();
  const step = (t) => { const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(from + (to - from) * e).toLocaleString(); if (k < 1 && el.isConnected) requestAnimationFrame(step); else el.textContent = to.toLocaleString(); };
  requestAnimationFrame(step); return el;
}
export const num = (n) => countUp(h('span', { class: 'num', 'data-v': 0 }, '0'), n);

// SVG progress ring: returns {el, set(pct)}
export function ring(size = 120, stroke = 8, pctNow = 0, ...inner) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', `0 0 ${size} ${size}`); svg.setAttribute('width', size); svg.setAttribute('height', size); svg.classList.add('ring-svg');
  const mk = (cls) => { const e = document.createElementNS(ns, 'circle'); e.setAttribute('cx', size / 2); e.setAttribute('cy', size / 2); e.setAttribute('r', r); e.setAttribute('fill', 'none'); e.setAttribute('stroke-width', stroke); e.setAttribute('class', cls); return e; };
  const track = mk('ring-track'), fg = mk('ring-fg'); fg.setAttribute('stroke-dasharray', c); fg.setAttribute('stroke-linecap', 'round'); fg.style.strokeDashoffset = c;
  svg.append(track, fg);
  const set = (p) => { fg.style.strokeDashoffset = c * (1 - Math.max(0, Math.min(100, p)) / 100); };
  const el = h('div', { class: 'ring', style: { width: size + 'px', height: size + 'px' } }, svg, h('div', { class: 'ring-in' }, ...inner));
  requestAnimationFrame(() => requestAnimationFrame(() => set(pctNow)));
  return { el, set };
}

// ----- modal -----
export function modal(build, { big = false, dismiss = true } = {}) {
  const prevFocus = document.activeElement;
  const close = () => { bg.classList.add('out'); setTimeout(() => bg.remove(), 180); document.removeEventListener('keydown', esc); prevFocus?.focus?.(); };
  const esc = (e) => { if (e.key === 'Escape' && dismiss) close(); };
  const box = h('div', { class: 'modal' + (big ? ' big' : ''), role: 'dialog', 'aria-modal': 'true' });
  const bg = h('div', { class: 'modal-bg', onclick: (e) => { if (e.target === bg && dismiss) close(); } }, box);
  add(box, [build(close)]);
  document.body.append(bg); document.addEventListener('keydown', esc);
  box.querySelector('input,textarea,select,button')?.focus?.();
  return close;
}
export function confirmBox(title, text, okLabel = 'Confirm', danger = false) {
  return new Promise((res) => modal((close) => h('div', { class: 'stack' },
    h('h2', null, title), text && h('p', { class: 'muted' }, text),
    h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } },
      h('button', { class: 'btn white', onclick: () => { close(); res(false); } }, 'Cancel'),
      h('button', { class: 'btn ' + (danger ? 'red' : 'green'), onclick: () => { close(); res(true); } }, okLabel))), { dismiss: true }));
}
export function promptBox(title, label, { okLabel = 'Send', multiline = true, required = true, placeholder = '' } = {}) {
  return new Promise((res) => modal((close) => {
    const inp = h(multiline ? 'textarea' : 'input', { class: 'in', placeholder, maxLength: 1000 });
    return h('div', { class: 'stack' }, h('h2', null, title), h('label', { class: 'f' }, label, inp),
      h('div', { class: 'rowf', style: { justifyContent: 'flex-end' } },
        h('button', { class: 'btn white', onclick: () => { close(); res(null); } }, 'Cancel'),
        h('button', { class: 'btn green', onclick: () => { if (required && !inp.value.trim()) { inp.focus(); return; } close(); res(inp.value.trim()); } }, okLabel)));
  }));
}

// ----- formatting -----
export const fmtDate = (s) => { if (!s) return ''; const d = new Date(s.length === 10 ? s + 'T12:00' : s.replace(' ', 'T') + 'Z'); return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
export const fmtDateTime = (s) => { if (!s) return ''; const d = new Date(s.replace(' ', 'T') + 'Z'); return d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
export const DOW = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
export const addDaysStr = (s, n) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + n); const p = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
export const mmss = (s) => { s = Math.max(0, Math.ceil(s)); const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60; return (hh ? hh + ':' + String(m).padStart(2, '0') : m) + ':' + String(ss).padStart(2, '0'); };
export const bar = (value, cls = '') => h('div', { class: 'bar ' + cls }, h('i', { style: { width: Math.max(0, Math.min(100, value)) + '%' } }));
export const initials = (n) => String(n || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
export const avatar = (u, cls = '') => h('div', { class: 'avatar ' + cls, 'aria-hidden': 'true' }, initials(u?.name || u?.user_name || u?.author_name));
export const chip = (text, cls = '') => h('span', { class: 'chip ' + cls }, text);
export function statusChip(s) {
  const map = { todo: ['To do', ''], submitted: ['In review', 'orange'], approved: ['Approved', 'green'], rework: ['Needs rework', 'red'], pending: ['In review', 'orange'],
    draft: ['Draft', ''], changes: ['Changes requested', 'orange'], rejected: ['Declined', 'red'] };
  const [t, c] = map[s] || [s, '']; return chip(t, c);
}
export function dueChip(due, done) {
  if (!due) return null;
  const d = daysBetween(new Date().toLocaleDateString('en-CA'), due);
  if (done) return chip('Due ' + fmtDate(due));
  if (d < 0) return chip(`Overdue ${-d}d`, 'red'); if (d === 0) return chip('Due today', 'orange'); if (d <= 2) return chip(`Due in ${d}d`, 'orange');
  return chip('Due ' + fmtDate(due));
}
export const linkOut = (url, text) => h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text || url);
