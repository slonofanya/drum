// Синхронізація localStorage ↔ база. localStorage лишається робочою копією; без API все працює як раніше.
import { resetUserCache } from '../studio/userPresets';
import { applySnapshot, hash, inScope, keyOf, readLocal, stampOf, type Kind, type Meta, type Pending, type Rec } from './adapters';
import { ApiError, isHealthy, post } from './client';
import { emitRemote, setHook, type EraseScope } from './signal';

const KEY = 'drum:sync:v1';
const DEBOUNCE = 3000;
const KEEPALIVE_MAX = 60_000;

export interface SyncStatus { state: 'local' | 'synced' | 'error'; at: number | null; presets: number | null; sessions: number | null; hidden: number }
interface State extends Pending { v: 1; deviceId: string; meta: Record<string, Meta>; status: SyncStatus }

const blank = (): State => ({
  v: 1, deviceId: `${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36)).join('')}`,
  meta: {}, deletes: [], erase: [], status: { state: 'local', at: null, presets: null, sessions: null, hidden: 0 },
});

function load(): State | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as State | null;
    return s && s.v === 1 && typeof s.deviceId === 'string' && s.meta && Array.isArray(s.deletes) && Array.isArray(s.erase) ? s : null;
  } catch { return null; }
}
let state: State | null = null;
const save = (): void => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* сховище переповнене: лишається в пам'яті */ } };
/** Перечитує стан: інші вкладки пишуть у той самий ключ. */
const current = (): State => (state = load() ?? state ?? blank());

const statusListeners = new Set<(s: SyncStatus) => void>();
export const onStatus = (fn: (s: SyncStatus) => void): void => { statusListeners.add(fn); fn(state?.status ?? blank().status); };
function setStatus(patch: Partial<SyncStatus>): void {
  if (!state) return;
  state.status = { ...state.status, ...patch };
  save();
  for (const fn of statusListeners) fn(state.status);
}

/** Ставить мітки часу новим і зміненим записам. `stamp` — мітка для ще не бачених. */
function scan(s: State, stamp?: number): Rec[] {
  const recs = readLocal();
  for (const r of recs) {
    const k = keyOf(r), h = hash(r.data), m = s.meta[k];
    if (!m) s.meta[k] = { h, at: stamp ?? Date.now() };
    else if (m.h !== h) s.meta[k] = { h, at: Math.max(Date.now(), m.at + 1), s: m.s };
  }
  return recs;
}

let busy = false, again = false, applying = false, full = true, timer = 0, backoff = 30_000;
const schedule = (ms = DEBOUNCE): void => { window.clearTimeout(timer); timer = window.setTimeout(() => void sync(), ms); };

function notify(): void {
  applying = true;
  try { resetUserCache(); emitRemote(); } finally { applying = false; }
}

async function sync(leaving = false): Promise<void> {
  if (busy) { again = true; return; }
  busy = true;
  window.clearTimeout(timer);
  try {
    const s = current();
    const recs = scan(s);
    save();
    // Перший запит сторінки несе все (база могла бути відновлена з копії), далі — лише змінене.
    const wasFull = full && !leaving;
    const sent = recs.filter((r) => wasFull || s.meta[keyOf(r)].s !== s.meta[keyOf(r)].h).map((r) => ({ r, h: s.meta[keyOf(r)].h, at: stampOf(r, s.meta) }));
    const deletes = [...s.deletes], erase = [...s.erase];
    if (leaving && !sent.length && !deletes.length && !erase.length) return;
    const body = JSON.stringify({
      deviceId: s.deviceId,
      erase,
      changes: [
        ...sent.map(({ r, at }) => ({ kind: r.kind, id: r.id, data: r.data, at })),
        ...deletes.map((d) => ({ kind: 'preset' satisfies Kind, id: d.id, at: d.at, deleted: true })),
      ],
    });
    const reply = await post(body, leaving && new TextEncoder().encode(body).length < KEEPALIVE_MAX);

    const after = current();
    for (const { r, h } of sent) { const m = after.meta[keyOf(r)]; if (m?.h === h) m.s = h; }
    after.deletes = after.deletes.filter((d) => !deletes.some((x) => x.id === d.id && x.at === d.at));
    after.erase = after.erase.filter((e) => !erase.some((x) => x.scope === e.scope && x.at === e.at));
    scan(after); // зміни під час запиту отримують новішу мітку й не перезаписуються
    const applied = applySnapshot(reply.snapshot, after.meta, after);
    if (wasFull) full = false;
    backoff = 30_000;
    setStatus({ state: 'synced', at: Date.now(), presets: reply.counts.presets, sessions: reply.counts.sessions, hidden: applied.hidden });
    if (applied.changed) { notify(); scan(current()); save(); }
  } catch (e) {
    const kind = e instanceof ApiError ? e.kind : 'error';
    if (!(e instanceof ApiError)) console.warn('sync', e);
    setStatus({ state: kind });
    if (kind === 'error') { schedule(backoff); backoff = Math.min(backoff * 2, 300_000); }
  } finally {
    busy = false;
    if (again) { again = false; schedule(); }
  }
}

let started = false;
/** Вмикає синхронізацію на сторінці. Викликати до будь-яких змін даних. */
export function initSync(): void {
  if (started) return;
  started = true;
  try { localStorage.setItem('drum:probe', '1'); localStorage.removeItem('drum:probe'); } catch { return; }

  state = load();
  if (!state) { // перший запуск: наявні дані вивантажуються, але не перебивають пізніші зміни
    state = blank();
    scan(state, 1);
    save();
  }

  setHook({
    changed() {
      if (applying) return;
      scan(current());
      save();
      schedule();
    },
    deletedPreset(id) {
      const s = current();
      delete s.meta[`preset|${id}`];
      s.deletes = [...s.deletes.filter((d) => d.id !== id), { id, at: Date.now() }];
      save();
      schedule();
    },
    erased(scopes: EraseScope[]) {
      const s = current(), at = Date.now();
      for (const scope of scopes) {
        s.erase = [...s.erase.filter((e) => e.scope !== scope), { scope, at }];
        for (const k of Object.keys(s.meta)) {
          const [kind, id] = [k.slice(0, k.indexOf('|')) as Kind, k.slice(k.indexOf('|') + 1)];
          if (inScope(scope, { kind, id })) delete s.meta[k];
        }
        if (scope === 'studio') s.deletes = [];
      }
      save();
      schedule();
    },
  });

  window.addEventListener('online', () => void sync());
  document.addEventListener('visibilitychange', () => { if (document.hidden && isHealthy()) void sync(true); });
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) { const s = current(); for (const fn of statusListeners) fn(s.status); }
    else if (e.key?.startsWith('drum')) notify();
  });
  schedule(0);
}
