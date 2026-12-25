import type { Session } from './analysis';
import { changed, erased } from '../../sync/signal';

export interface Calib { v: 1; offsetMs: number; noiseDb: number | null; noiseFlux: number; sens: number; tolMs: number; calibrated: boolean }
const K_SESS = 'drum:lab:c:sessions';
const K_CAL = 'drum:lab:c:calib';
export const MAX_SESSIONS = 50;
export const defaultCalib = (): Calib => ({ v: 1, offsetMs: 0, noiseDb: null, noiseFlux: 0.5, sens: 50, tolMs: 45, calibrated: false });

export let storageOk = true;

function read<T>(key: string): T | null {
  try {
    const s = localStorage.getItem(key);
    return s ? (JSON.parse(s) as T) : null;
  } catch (e) {
    if (e instanceof SyntaxError) { try { localStorage.removeItem(key); } catch { /* ignore */ } } else storageOk = false;
    return null;
  }
}
function write(key: string, v: unknown): boolean {
  try { localStorage.setItem(key, JSON.stringify(v)); changed(); return true; } catch { storageOk = false; return false; }
}

export function loadCalib(): Calib { return { ...defaultCalib(), ...(read<Partial<Calib>>(K_CAL) ?? {}) }; }
export function saveCalib(c: Calib): void { write(K_CAL, c); }
export function resetCalib(): void { try { localStorage.removeItem(K_CAL); } catch { /* ignore */ } erased('lab-c-device'); }

export function loadSessions(): Session[] {
  const s = read<Session[]>(K_SESS);
  return Array.isArray(s) ? s.filter((x) => x && x.v === 1) : [];
}
export function addSession(s: Session): boolean {
  const all = loadSessions(); all.push(s);
  return write(K_SESS, all.slice(-MAX_SESSIONS));
}
export function clearSessions(): void { try { localStorage.removeItem(K_SESS); } catch { /* ignore */ } erased('lab-c'); }
