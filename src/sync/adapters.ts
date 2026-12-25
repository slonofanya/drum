// Переклад ключів localStorage у записи бази й назад. Формати ключів не змінюються.
import { sanitizeState, PRESETS_KEY } from '../studio/store';
import { MAX_PRESETS, sanitizePreset } from '../studio/userPresets';
import type { EraseScope } from './signal';

export type Kind = 'preset' | 'studio' | 'session-a' | 'session-b' | 'session-c' | 'd-best' | 'd-setting' | 'device';
export interface Rec { kind: Kind; id: string; data: unknown }
export interface Remote { id: string; data: unknown; at: number }
export interface Snapshot {
  presets: Remote[];
  deleted: { id: string; at: number }[];
  studio: Remote | null;
  sessions: { a: unknown[]; b: unknown[]; c: unknown[] };
  best: Remote[];
  settings: Remote[];
  device: Remote[];
  erasures: { scope: EraseScope; at: number }[];
}
export interface Meta { h: string; at: number; s?: string }

const STUDIO_KEY = 'drum:studio:v1';
const A_SESS = 'drum:lab:a:sessions:v1';
const B_KEY = 'drum.lab.pattern.v1';
const C_SESS = 'drum:lab:c:sessions';
const CALIB = { 'lab-a.calib': 'drum:lab:a:calib:v1', 'lab-c.calib': 'drum:lab:c:calib' } as const;
const D = 'drum.lab.listen.';
const D_DEVICE = ['latency', 'noise', 'sensitivity'];
const D_SETTING = ['difficulty', 'view', 'tempoPct', 'loop', 'haptics'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const json = (key: string): unknown => {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
};
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);

/** Незалежне від порядку ключів представлення значення. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (isObj(v)) return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}
export function hash(v: unknown): string {
  const s = stable(v);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return `${(h >>> 0).toString(36)}.${s.length}`;
}
export const keyOf = (r: { kind: Kind; id: string }): string => `${r.kind}|${r.id}`;

function sessionRec(kind: 'session-a' | 'session-b' | 'session-c', d: unknown): Rec | null {
  if (!isObj(d)) return null;
  if (kind === 'session-a') return typeof d.date === 'number' ? { kind, id: String(d.date), data: d } : null;
  if (kind === 'session-b') return typeof d.date === 'string' ? { kind, id: `${d.date}|${String(d.presetId)}|${String(d.track)}`, data: d } : null;
  return d.v === 1 && typeof d.id === 'string' && typeof d.ts === 'number' ? { kind, id: d.id, data: d } : null;
}
const sessionTime = (r: Rec): number => {
  const d = r.data as { date?: number | string; ts?: number };
  if (r.kind === 'session-c') return d.ts ?? 0;
  return typeof d.date === 'string' ? Date.parse(d.date) : (d.date ?? 0);
};
/** Час запису для злиття й стирання. */
export const stampOf = (r: Rec, meta: Record<string, Meta>): number =>
  r.kind.startsWith('session-') ? sessionTime(r) : (meta[keyOf(r)]?.at ?? 0);

export function inScope(scope: EraseScope, r: { kind: Kind; id: string }): boolean {
  switch (scope) {
    case 'studio': return r.kind === 'preset' || r.kind === 'studio';
    case 'lab-a': return r.kind === 'session-a';
    case 'lab-b': return r.kind === 'session-b';
    case 'lab-c': return r.kind === 'session-c';
    case 'lab-d': return r.kind === 'd-best' || r.kind === 'd-setting';
    default: return r.kind === 'device' && r.id.startsWith(`${scope.slice(0, 5)}.`);
  }
}

/** Усі локальні записи. Пошкоджені пропускаються. */
export function readLocal(): Rec[] {
  const out: Rec[] = [];
  const presets = json(PRESETS_KEY) as { v?: number; presets?: unknown } | null;
  if (presets?.v === 1) for (const x of list(presets.presets)) { const p = sanitizePreset(x); if (p) out.push({ kind: 'preset', id: p.id, data: p }); }
  const studio = json(STUDIO_KEY);
  const st = isObj(studio) ? sanitizeState(studio) : null;
  if (st) out.push({ kind: 'studio', id: 'state', data: st });

  const b = json(B_KEY) as { v?: number; calib?: unknown; history?: unknown } | null;
  const sessions = [
    ['session-a', list(json(A_SESS))], ['session-b', b?.v === 1 ? list(b.history) : []], ['session-c', list(json(C_SESS))],
  ] as const;
  for (const [kind, items] of sessions) for (const x of items) { const r = sessionRec(kind, x); if (r) out.push(r); }
  if (b?.v === 1 && isObj(b.calib) && 'offsetMs' in b.calib) out.push({ kind: 'device', id: 'lab-b.calib', data: b.calib });
  for (const [id, key] of Object.entries(CALIB)) { const v = json(key); if (isObj(v)) out.push({ kind: 'device', id, data: v }); }

  for (const full of Object.keys(localStorage)) {
    if (!full.startsWith(D)) continue;
    const k = full.slice(D.length);
    const v = localStorage.getItem(full);
    if (v === null) continue;
    if (D_DEVICE.includes(k)) out.push({ kind: 'device', id: `lab-d.${k}`, data: v });
    else if (D_SETTING.includes(k)) out.push({ kind: 'd-setting', id: k, data: v });
    else if (k.startsWith('best.')) {
      const id = k.slice(5);
      const meta = json(`${D}bestmeta.${id}`);
      if (Number.isFinite(Number(v))) out.push({ kind: 'd-best', id, data: { score: Number(v), meta: isObj(meta) ? meta : null } });
    }
  }
  return out;
}

/** Пише ключ лише тоді, коли зміст справді змінився. */
function put(key: string, value: unknown, raw = false): boolean {
  const old = localStorage.getItem(key);
  if (value === null) {
    if (old === null) return false;
    localStorage.removeItem(key);
    return true;
  }
  const next = raw ? String(value) : JSON.stringify(value);
  if (old === next || (!raw && old !== null && hash(json(key)) === hash(value))) return false;
  localStorage.setItem(key, next);
  return true;
}

export interface Pending { deletes: { id: string; at: number }[]; erase: { scope: EraseScope; at: number }[] }

/** Зливає знімок бази з локальними даними. `meta` оновлюється на місці. */
export function applySnapshot(snap: Snapshot, meta: Record<string, Meta>, pending: Pending): { changed: boolean; hidden: number } {
  const local = readLocal();
  const erasures = [...snap.erasures, ...pending.erase];
  const cutoff = (r: { kind: Kind; id: string }): number => erasures.reduce((m, e) => (inScope(e.scope, r) ? Math.max(m, e.at) : m), 0);
  const tomb = new Map(snap.deleted.map((d) => [d.id, d.at]));
  const queued = new Set(pending.deletes.map((d) => d.id));

  const next = new Map<string, Rec>();
  for (const r of local) {
    const at = stampOf(r, meta);
    const gone = at < cutoff(r) || (r.kind === 'preset' && at <= (tomb.get(r.id) ?? -1));
    if (gone) delete meta[keyOf(r)];
    else next.set(keyOf(r), r);
  }

  const take = (r: Rec, at: number): void => {
    const h = hash(r.data);
    meta[keyOf(r)] = { h, at, s: h };
    next.set(keyOf(r), r);
  };
  const merge = (r: Rec, at: number): void => {
    if (at < cutoff(r) || (r.kind === 'preset' && queued.has(r.id))) return;
    const mine = next.get(keyOf(r));
    if (!mine) { take(r, at); return; }
    if (r.kind.startsWith('session-')) return;
    if (hash(mine.data) === hash(r.data)) return;
    if (r.kind === 'd-best') { if ((r.data as { score: number }).score > (mine.data as { score: number }).score) take(r, at); }
    else if (at >= stampOf(mine, meta)) take(r, at);
  };
  for (const x of snap.presets) { const p = sanitizePreset(x.data); if (p) merge({ kind: 'preset', id: p.id, data: p }, x.at); }
  if (snap.studio && isObj(snap.studio.data)) {
    const st = sanitizeState(snap.studio.data);
    if (st) merge({ kind: 'studio', id: 'state', data: st }, snap.studio.at);
  }
  for (const [kind, items] of [['session-a', snap.sessions.a], ['session-b', snap.sessions.b], ['session-c', snap.sessions.c]] as const) {
    for (const x of items) { const r = sessionRec(kind, x); if (r) merge(r, sessionTime(r)); }
  }
  for (const [kind, items] of [['d-best', snap.best], ['d-setting', snap.settings], ['device', snap.device]] as const) {
    for (const x of items) merge({ kind, id: x.id, data: x.data }, x.at);
  }

  let changed = false;
  const write = (key: string, value: unknown, raw = false): void => { if (put(key, value, raw)) changed = true; };
  const of = (kind: Kind): Rec[] => [...next.values()].filter((r) => r.kind === kind);
  const data = (kind: Kind, id: string): unknown => next.get(`${kind}|${id}`)?.data ?? null;
  const touched = (kind: Kind): boolean => local.some((r) => r.kind === kind) || of(kind).length > 0;

  // Пресети: локальні лишаються першими, понад ліміт — тільки в базі.
  let hidden = 0;
  if (touched('preset')) {
    const all = of('preset');
    hidden = Math.max(0, all.length - MAX_PRESETS);
    for (const r of all.slice(MAX_PRESETS)) delete meta[keyOf(r)];
    write(PRESETS_KEY, { v: 1, presets: all.slice(0, MAX_PRESETS).map((r) => r.data) });
  }
  if (touched('studio')) write(STUDIO_KEY, data('studio', 'state'));

  const recent = (kind: Kind, n: number): unknown[] => of(kind).sort((x, y) => sessionTime(x) - sessionTime(y)).slice(-n).map((r) => r.data);
  if (touched('session-a')) write(A_SESS, recent('session-a', 20));
  if (touched('session-c')) write(C_SESS, recent('session-c', 50));
  const bCalib = data('device', 'lab-b.calib');
  const bHad = local.some((r) => r.id === 'lab-b.calib' || r.kind === 'session-b');
  if (bHad || bCalib || of('session-b').length) write(B_KEY, { v: 1, calib: bCalib ?? {}, history: recent('session-b', 20) });
  for (const [id, key] of Object.entries(CALIB)) if (local.some((r) => r.id === id) || next.has(`device|${id}`)) write(key, data('device', id));

  const dKeys = new Map<string, unknown>();
  for (const r of [...local, ...next.values()]) {
    if (r.kind === 'd-setting') dKeys.set(r.id, data('d-setting', r.id));
    else if (r.kind === 'device' && r.id.startsWith('lab-d.')) dKeys.set(r.id.slice(6), data('device', r.id));
    else if (r.kind === 'd-best') {
      const b = data('d-best', r.id) as { score: number; meta: unknown } | null;
      dKeys.set(`best.${r.id}`, b ? String(b.score) : null);
      write(`${D}bestmeta.${r.id}`, b?.meta ?? null);
    }
  }
  for (const [k, v] of dKeys) write(D + k, v, true);

  return { changed, hidden };
}
