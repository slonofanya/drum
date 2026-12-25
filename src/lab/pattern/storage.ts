// Сховище варіанта B: лише числа/ідентифікатори (жодного аудіо).
import { changed, erased, onRemote } from '../../sync/signal';

export const KEY = 'drum.lab.pattern.v1';

export interface Calib { offsetMs: number; noiseRms: number; sens: number; tolMs: number; calibrated: boolean }
export interface HistoryItem {
  date: string; presetId: string; track: string; bpm: number;
  hitPct: number; meanMs: number; sigmaMs: number; g: number; y: number; r: number; extra: number; flams: number;
}
interface Store { v: 1; calib: Calib; history: HistoryItem[] }

export const DEFAULT_CALIB: Calib = { offsetMs: 0, noiseRms: 0.01, sens: 0.5, tolMs: 45, calibrated: false };

const num = (x: unknown, d: number, lo: number, hi: number): number =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d;

function load(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const o = JSON.parse(raw) as Partial<Store>;
      if (o && o.v === 1) {
        const c = (o.calib ?? {}) as Partial<Calib>;
        return {
          v: 1,
          calib: {
            offsetMs: num(c.offsetMs, 0, -500, 500), noiseRms: num(c.noiseRms, 0.01, 0, 1),
            sens: num(c.sens, 0.5, 0, 1), tolMs: num(c.tolMs, 45, 20, 80), calibrated: c.calibrated === true,
          },
          history: Array.isArray(o.history) ? (o.history as HistoryItem[]).slice(-20) : [],
        };
      }
    }
  } catch { /* пошкоджені дані → дефолти */ }
  return { v: 1, calib: { ...DEFAULT_CALIB }, history: [] };
}

let store = load();
// Дані з бази: оновити копію в пам'яті, щоб наступний запис їх не перезаписав.
onRemote(() => { store = load(); });
const save = (): void => { try { localStorage.setItem(KEY, JSON.stringify(store)); changed(); } catch { /* ignore */ } };

export const getCalib = (): Calib => ({ ...store.calib });
export function setCalib(p: Partial<Calib>): void { store.calib = { ...store.calib, ...p }; save(); }
export const getHistory = (): HistoryItem[] => store.history.slice();
export function addHistory(h: HistoryItem): void { store.history = [...store.history, h].slice(-20); save(); }
export function clearAll(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  store = { v: 1, calib: { ...DEFAULT_CALIB }, history: [] };
  erased('lab-b', 'lab-b-device');
}
