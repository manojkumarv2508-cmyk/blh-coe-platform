import { api } from './api.js';

// Shared app state (set up by app.js).
export const S = { me: null, boot: null, plan: null, progress: null, mode: 'learner', badges: {}, rerender: () => {}, renderTop: () => {} };

export async function loadPlan() { return (S.plan ||= await api.get('/api/plan')); }
export async function loadProgress(force = true) {
  if (force || !S.progress) S.progress = await api.get('/api/me/progress');
  return S.progress;
}
export function setProgress(p) { S.progress = p; S.renderTop(); }
export const isAdmin = () => S.me?.role === 'admin';
export const isCouncil = () => S.me?.role === 'council';
export const go = (path) => { if (location.hash === '#' + path) S.rerender(); else location.hash = path; };
