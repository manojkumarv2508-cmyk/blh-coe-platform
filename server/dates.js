// Every server-side "today" goes through here, so the app's calendar is APP_TZ (default Asia/Kolkata)
// whatever the process clock or TZ is (serverless functions run in UTC).
import { APP_TZ, IS_PROD } from './config.js';

// APP_FAKE_NOW freezes the calendar for automated tests (ignored in production)
let clock = () => (process.env.APP_FAKE_NOW && !IS_PROD ? new Date(process.env.APP_FAKE_NOW) : new Date());
/** Current instant. Tests can replace the clock with setClock(() => new Date('2026-03-10T20:00:00Z')). */
export const now = () => clock();
export const setClock = (fn) => { clock = typeof fn === 'function' ? fn : () => (process.env.APP_FAKE_NOW && !IS_PROD ? new Date(process.env.APP_FAKE_NOW) : new Date()); };

const fmtCache = new Map();
function formatter(tz) {
  let f = fmtCache.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }); fmtCache.set(tz, f); }
  return f;
}
/** YYYY-MM-DD of an instant in the given time zone (default APP_TZ). */
export function localDate(d = now(), tz = APP_TZ) {
  const parts = {};
  for (const p of formatter(tz).formatToParts(d)) parts[p.type] = p.value;
  return `${parts.year}-${parts.month}-${parts.day}`;
}

// ---- pure calendar arithmetic on YYYY-MM-DD strings (UTC maths, so independent of any time zone) ----
const pad = (n) => String(n).padStart(2, '0');
export function parseDate(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)); }
const fmtUtc = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const addDays = (s, n) => { const d = parseDate(s); d.setUTCDate(d.getUTCDate() + n); return fmtUtc(d); };
export const dow = (s) => { const g = parseDate(s).getUTCDay(); return g === 0 ? 7 : g; }; // Mon=1..Sun=7
export const weekStartOf = (s) => addDays(s, -(dow(s) - 1));
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(parseDate(s));
/** UTC timestamp text 'YYYY-MM-DD HH:MM:SS' (same shape the database writes for created_at etc.). */
export const utcStamp = (d = now()) => d.toISOString().slice(0, 19).replace('T', ' ');
/** Compact stamp in APP_TZ for file names: 20260310-0215 */
export function fileStamp(d = now(), tz = APP_TZ) {
  const parts = {};
  for (const p of new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d)) parts[p.type] = p.value;
  return `${parts.year}${parts.month}${parts.day}-${parts.hour}${parts.minute}`;
}
