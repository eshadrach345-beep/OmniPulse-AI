export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

/** Fired when the server says the session ended or a subscription is required. */
export const AUTH_EVENT = 'omnipulse:auth-event';

const TIMEOUT_MS = 90_000; // the server's own limit is 60s; past this the request is lost, so say so instead of spinning
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function once(method: string, path: string, body?: unknown): Promise<Response> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
  try {
    return await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl?.signal,
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw new ApiError(0, 'The server did not answer in time. Please try again.', 'TIMEOUT');
    throw new ApiError(0, 'Network error. Check your connection and try again.', 'NETWORK');
  } finally { if (timer) clearTimeout(timer); }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  // Reads are safe to repeat, so a dropped connection or a cold-start gateway error gets two quiet retries.
  // Writes are never repeated automatically: they could create or charge for something twice.
  const tries = method === 'GET' ? 3 : 1;
  let res: Response | null = null;
  for (let i = 0; i < tries; i++) {
    try {
      res = await once(method, path, body);
      if (i < tries - 1 && (res.status === 502 || res.status === 503 || res.status === 504)) { await sleep(800 * (i + 1)); continue; }
      break;
    } catch (e) {
      if (i >= tries - 1) throw e;
      await sleep(800 * (i + 1));
    }
  }
  if (!res) throw new ApiError(0, 'Network error. Check your connection and try again.', 'NETWORK');
  if (!res.ok) {
    const data = await res.json().catch(() => ({} as any));
    const fallback = res.status === 502 || res.status === 504 || res.status === 503
      ? `The server took too long or had a temporary problem (HTTP ${res.status}). Please try again in a moment.`
      : `Request failed (${res.status})`;
    const err = new ApiError(res.status, data.error || fallback, data.code);
    if (res.status === 401 && data.code === 'UNAUTHENTICATED') window.dispatchEvent(new CustomEvent(AUTH_EVENT, { detail: 'signed-out' }));
    if (res.status === 402) window.dispatchEvent(new CustomEvent(AUTH_EVENT, { detail: 'subscription-required' }));
    throw err;
  }
  if ((res.headers.get('content-type') || '').includes('application/json')) return res.json();
  return res as unknown as T;
}

export const api = {
  get: <T>(p: string) => request<T>('GET', p),
  post: <T>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
  put: <T>(p: string, b: unknown) => request<T>('PUT', p, b),
};
