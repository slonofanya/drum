import { h } from '../dom';
import { STEP_LABELS, TRACKS, TRACK_LABEL, type TrackId, type Tracks } from './presets';

export const TRACK_SHORT: Record<TrackId, string> = { ride: 'Ride', hat: 'Hat', snare: 'Snare', ghost: 'Ghost', kick: 'Kick' };
export const ROW_COLOR: Record<TrackId, string> = { ride: '#38bdf8', hat: '#10b981', snare: '#ec4899', ghost: '#f472b6', kick: '#f59e0b' };
const LONG_MS = 350;
const LEVEL_NAME = ['вимкнено', 'звичайний', 'акцент', 'тихий'];
const NEXT_LEVEL = [2, 2, 3, 1]; // довге натискання: 0/1 → акцент → тихий → звичайний

export const vibrate = (ms: number): void => { try { navigator.vibrate?.(ms); } catch { /* не підтримується */ } };

export interface GridHooks {
  tracks: () => Tracks;
  /** Початок жесту редагування (знімок для undo). */
  begin: () => void;
  /** Змінює рівень клітинки. */
  set: (t: TrackId, i: number, level: number) => void;
  /** Стан доріжки для затемнення: true, якщо вона не звучить. */
  silent: (t: TrackId) => boolean;
  /** Чи доріжка вимкнена кнопкою mute. */
  muted: (t: TrackId) => boolean;
  /** Перемикає mute доріжки. */
  toggleMute: (t: TrackId) => void;
  /** Чи доріжка в solo. */
  soloed: (t: TrackId) => boolean;
  /** Перемикає solo доріжки. */
  toggleSolo: (t: TrackId) => void;
}

export interface Grid {
  el: HTMLElement;
  paintCell: (t: TrackId, i: number) => void;
  paintAll: () => void;
  markStep: (s: number) => void;
}

export function createGrid(hooks: GridHooks): Grid {
  const cells = new Map<string, HTMLButtonElement>();
  const cols: HTMLElement[][] = Array.from({ length: 16 }, () => []);
  const rows = new Map<TrackId, HTMLElement[]>(TRACKS.map((t) => [t, []]));
  const ctlBtns: HTMLButtonElement[] = [];
  let active: [number, number] = [0, 0];
  let shown = -1;

  const label = (t: TrackId, i: number) => `${TRACK_LABEL[t]}, крок ${i + 1} (${STEP_LABELS[i]}): ${LEVEL_NAME[hooks.tracks()[t][i]]}`;
  const paintCell = (t: TrackId, i: number): void => {
    const c = cells.get(`${t}${i}`)!;
    const l = hooks.tracks()[t][i];
    c.dataset.l = String(l);
    c.setAttribute('aria-pressed', String(l > 0));
    c.setAttribute('aria-label', label(t, i));
  };
  const paintAll = (): void => {
    for (const t of TRACKS) {
      for (let i = 0; i < 16; i++) paintCell(t, i);
      for (const r of rows.get(t)!) r.classList.toggle('silent', hooks.silent(t));
    }
    for (const b of ctlBtns) {
      const t = b.dataset.t as TrackId;
      b.setAttribute('aria-pressed', String(b.classList.contains('solo') ? hooks.soloed(t) : hooks.muted(t)));
    }
  };
  const markStep = (s: number): void => {
    if (s === shown) return;
    for (const c of cols[shown] ?? []) c.classList.remove('now');
    for (const c of cols[s] ?? []) c.classList.add('now');
    shown = s;
  };

  const el = h('div', { class: 'st-grid', role: 'grid', 'aria-label': 'Секвенсор: 5 доріжок, 16 кроків' });
  for (let b = 0; b < 2; b++) {
    const blk = h('div', { class: 'st-blk', role: 'rowgroup', 'data-b': String(b) });
    const head = h('div', { class: 'st-row st-head', role: 'row' }, h('div', { class: 'st-lab', role: 'columnheader' }, b ? '' : '♪'));
    for (let k = 0; k < 8; k++) {
      const i = b * 8 + k;
      const c = h('div', { class: `st-step-lab${i % 4 === 0 ? ' beat' : ''}`, role: 'columnheader' }, STEP_LABELS[i]);
      cols[i].push(c);
      head.append(c);
    }
    blk.append(head);
    TRACKS.forEach((t, r) => {
      const mb = h('button', { type: 'button', class: 'st-btn st-ms st-rowmute', 'data-t': t, 'aria-pressed': 'false', 'aria-label': `Mute: ${TRACK_LABEL[t]}`, onclick: () => hooks.toggleMute(t) }, 'M');
      const sb = h('button', { type: 'button', class: 'st-btn st-ms solo st-rowmute', 'data-t': t, 'aria-pressed': 'false', 'aria-label': `Solo: ${TRACK_LABEL[t]}`, onclick: () => hooks.toggleSolo(t) }, 'S');
      ctlBtns.push(mb, sb);
      const row = h('div', { class: 'st-row', role: 'row', style: `--c:${ROW_COLOR[t]}` }, h('div', { class: 'st-lab', role: 'rowheader', title: TRACK_LABEL[t] }, h('span', { class: 'st-labname' }, TRACK_SHORT[t]), mb, sb));
      rows.get(t)!.push(row);
      for (let k = 0; k < 8; k++) {
        const i = b * 8 + k;
        const c = h('button', { type: 'button', role: 'gridcell', class: `st-cell${i % 4 === 0 ? ' beat' : ''}`, tabindex: r === 0 && i === 0 ? '0' : '-1', 'data-t': t, 'data-i': String(i) });
        c.append(h('span', { class: 'dot' }));
        cells.set(`${t}${i}`, c);
        cols[i].push(c);
        row.append(c);
      }
      blk.append(row);
    });
    el.append(blk);
  }

  // ---------- Жести: drag-paint + довге натискання ----------
  let pid = -1;
  let mode = 1;
  let last = '';
  let timer = 0;
  let longDone = false;
  const cellAt = (x: number, y: number): HTMLButtonElement | null => {
    const e = document.elementFromPoint(x, y);
    return e ? (e.closest('.st-cell') as HTMLButtonElement | null) : null;
  };
  const paintTo = (c: HTMLButtonElement, lvl: number): boolean => {
    const t = c.dataset.t as TrackId;
    const i = Number(c.dataset.i);
    if (hooks.tracks()[t][i] === lvl) return false;
    hooks.set(t, i, lvl);
    paintCell(t, i);
    return true;
  };
  const endGesture = (): void => { window.clearTimeout(timer); pid = -1; last = ''; };

  el.addEventListener('pointerdown', (e) => {
    if (pid !== -1 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const c = (e.target as HTMLElement).closest<HTMLButtonElement>('.st-cell');
    if (!c) return;
    pid = e.pointerId;
    longDone = false;
    last = c.dataset.t! + c.dataset.i!;
    const t = c.dataset.t as TrackId;
    const i = Number(c.dataset.i);
    active = [TRACKS.indexOf(t), i];
    hooks.begin();
    mode = hooks.tracks()[t][i] ? 0 : 1;
    paintTo(c, mode);
    vibrate(10);
    try { el.setPointerCapture(e.pointerId); } catch { /* ігноруємо */ }
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      longDone = true;
      const lvl = NEXT_LEVEL[hooks.tracks()[t][i]];
      hooks.set(t, i, lvl);
      paintCell(t, i);
      vibrate(20);
    }, LONG_MS);
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pid || longDone) return;
    const c = cellAt(e.clientX, e.clientY);
    if (!c) return;
    const key = c.dataset.t! + c.dataset.i!;
    if (key === last) return;
    last = key;
    window.clearTimeout(timer); // перетягування скасовує довге натискання
    if (paintTo(c, mode)) vibrate(5);
  });
  const up = (e: PointerEvent) => { if (e.pointerId === pid) endGesture(); };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- Клавіатура ----------
  const focusCell = (r: number, c: number): void => {
    const rr = (r + TRACKS.length) % TRACKS.length;
    const cc = Math.max(0, Math.min(15, c));
    const x = cells.get(`${TRACKS[rr]}${cc}`)!;
    active = [rr, cc];
    for (const y of cells.values()) y.tabIndex = -1;
    x.tabIndex = 0;
    x.focus();
  };
  el.addEventListener('click', (e) => {
    if (e.detail !== 0) return; // клік від миші/дотику вже оброблено pointer-подіями
    const c = (e.target as HTMLElement).closest<HTMLButtonElement>('.st-cell');
    if (!c) return;
    const t = c.dataset.t as TrackId;
    hooks.begin();
    paintTo(c, hooks.tracks()[t][Number(c.dataset.i)] ? 0 : 1);
  });
  el.addEventListener('keydown', (e) => {
    const [r, c] = active;
    const k = e.key;
    if (k === 'ArrowRight') focusCell(r, c + 1);
    else if (k === 'ArrowLeft') focusCell(r, c - 1);
    else if (k === 'ArrowDown') focusCell(r + 1, c);
    else if (k === 'ArrowUp') focusCell(r - 1, c);
    else if (k === 'Home') focusCell(r, 0);
    else if (k === 'End') focusCell(r, 15);
    else if (k === 'a' || k === 'A') {
      const t = TRACKS[r];
      hooks.begin();
      hooks.set(t, c, NEXT_LEVEL[hooks.tracks()[t][c]]);
      paintCell(t, c);
    } else return;
    e.preventDefault();
  });
  el.addEventListener('focusin', (e) => {
    const c = (e.target as HTMLElement).closest<HTMLButtonElement>('.st-cell');
    if (c) active = [TRACKS.indexOf(c.dataset.t as TrackId), Number(c.dataset.i)];
  });

  return { el, paintCell, paintAll, markStep };
}
