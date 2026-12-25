// Лише числа: калібрування й підсумки сесій. Аудіо ніколи не зберігається.
import { changed, erased } from '../../sync/signal';
export interface Calib { offsetMs: number; noiseDb: number; sensitivity: number; floor: number; savedAt: number }
export interface SessionRec { date: number; mode: string; bpm: string; hitPct: number; mean: number | null; std: number | null }
const CK = 'drum:lab:a:calib:v1', SK = 'drum:lab:a:sessions:v1';
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const DEFAULT_CALIB: Calib = { offsetMs: 0, noiseDb: -60, sensitivity: 50, floor: 10, savedAt: 0 };

export function loadCalib(): Calib | null {
  try {
    const o = JSON.parse(localStorage.getItem(CK) ?? 'null');
    if (o && num(o.offsetMs) && num(o.noiseDb) && num(o.sensitivity) && num(o.floor) && num(o.savedAt)) return o as Calib;
  } catch { /* пошкоджено — ігноруємо */ }
  return null;
}
export function saveCalib(c: Calib): void { try { localStorage.setItem(CK, JSON.stringify(c)); changed(); } catch { /* ignore */ } }

export function loadSessions(): SessionRec[] {
  try {
    const a = JSON.parse(localStorage.getItem(SK) ?? '[]');
    if (Array.isArray(a)) return a.filter((r) => r && num(r.date) && typeof r.mode === 'string' && num(r.hitPct)).slice(-20);
  } catch { /* ignore */ }
  return [];
}
export function addSession(r: SessionRec): void {
  try { localStorage.setItem(SK, JSON.stringify([...loadSessions(), r].slice(-20))); changed(); } catch { /* ignore */ }
}
export function clearSessions(): void { try { localStorage.removeItem(SK); } catch { /* ignore */ } erased('lab-a'); }
