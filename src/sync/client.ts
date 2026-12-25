// HTTP до API бази. Спершу перевіряється health, тож дані не надсилаються туди, де API немає.
import type { Snapshot } from './adapters';

const API = `${import.meta.env.BASE_URL}api/`;
export interface Reply { now: number; snapshot: Snapshot; counts: { presets: number; sessions: number }; rejected: number }

/** `local` — API тут немає (мережа, 403, 404, 405); `error` — є, але відповідає погано. */
export class ApiError extends Error {
  constructor(readonly kind: 'local' | 'error') { super(kind); }
}

async function call(path: string, init?: RequestInit): Promise<unknown> {
  let res: Response;
  try { res = await fetch(API + path, { cache: 'no-store', ...init }); } catch { throw new ApiError('local'); }
  if (!res.ok) throw new ApiError([403, 404, 405].includes(res.status) ? 'local' : 'error');
  try { return await res.json(); } catch { throw new ApiError('error'); }
}

let healthy = false;
export async function post(body: string, keepalive: boolean): Promise<Reply> {
  if (!healthy) {
    const h = (await call('health')) as { app?: unknown } | null;
    if (h?.app !== 'drum') throw new ApiError('local');
    healthy = true;
  }
  try {
    const r = (await call('sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive })) as Reply;
    if (!r?.snapshot || !r.counts) throw new ApiError('error');
    return r;
  } catch (e) {
    healthy = false;
    throw e;
  }
}
export const isHealthy = (): boolean => healthy;
