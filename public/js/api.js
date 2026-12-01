export class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }
let onUnauthed = () => {};
export const setUnauthedHandler = (fn) => { onUnauthed = fn; };

async function call(method, url, body) {
  let res;
  try {
    res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  } catch { throw new ApiError('No connection to the server. Check your internet and try again.', 0); }
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    if (res.status === 401 && !url.endsWith('/login')) onUnauthed();
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }
  return data;
}
export const api = {
  get: (u) => call('GET', u), post: (u, b = {}) => call('POST', u, b), put: (u, b = {}) => call('PUT', u, b),
  patch: (u, b = {}) => call('PATCH', u, b), del: (u) => call('DELETE', u, {})
};
