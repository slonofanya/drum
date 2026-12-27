import { h } from '../dom';
import { customName, type CustomTrack } from './code/custom';
import { STEP_LABELS, TRACKS, TRACK_LABEL, type TrackId, type Tracks } from './presets';

export const TRACK_SHORT: Record<TrackId, string> = { ride: 'Ride', hat: 'Hat', snare: 'Snare', ghost: 'Ghost', kick: 'Kick' };
export const ROW_COLOR: Record<TrackId, string> = { ride: '#38bdf8', hat: '#10b981', snare: '#ec4899', ghost: '#f472b6', kick: '#f59e0b' };
const LONG_MS = 350;
const DRAG_PX = 8; // поріг, після якого дотик вважається рухом, а не тапом
const SCROLL_GUARD_MS = 100;
const LEVEL_NAME = ['вимкнено', 'звичайний', 'акцент', 'тихий'];
const NEXT_LEVEL = [2, 2, 3, 1]; // довге натискання: 0/1 → акцент → тихий → звичайний

export const vibrate = (ms: number): void => { try { navigator.vibrate?.(ms); } catch { /* не підтримується */ } };

export interface GridHooks {
  tracks: () => Tracks;
  custom: () => CustomTrack[];
  /** Початок жесту редагування (знімок для undo). */
  begin: () => void;
  /** Змінює рівень клітинки: id — наша доріжка або id кастомного треку. */
  set: (id: string, i: number, level: number) => void;
  /** Стан доріжки для затемнення: true, якщо вона не звучить. */
  silent: (id: string) => boolean;
  /** Чи заглушено доріжку кнопкою M. */
  muted: (id: string) => boolean;
  /** Чи ввімкнено solo доріжки (кнопка S). */
  soloed: (id: string) => boolean;
  /** Перемикає mute доріжки (перемальовує й зберігає). */
  toggleMute: (id: string) => void;
  /** Перемикає solo доріжки (перемальовує й зберігає). */
  toggleSolo: (id: string) => void;
  /** Проблема зі звуком кастомного треку (для ⚠ у мітці). */
  problem: (c: CustomTrack) => string | null;
}

export interface Grid {
  el: HTMLElement;
  paintCell: (id: string, i: number) => void;
  paintAll: () => void;
  markStep: (s: number) => void;
  /** Перебудовує рядки після зміни набору кастомних треків. */
  rebuild: () => void;
}

const isOur = (id: string): id is TrackId => (TRACKS as readonly string[]).includes(id);
const CUSTOM_COLOR = '#a78bfa';

export function createGrid(hooks: GridHooks): Grid {
  let cells = new Map<string, HTMLButtonElement>();
  let cols: HTMLElement[][] = [];
  let rows = new Map<string, HTMLElement[]>();
  let ids: string[] = [];
  let active: [number, number] = [0, 0];
  let shown = -1;

  const customOf = (id: string): CustomTrack | undefined => hooks.custom().find((c) => c.id === id);
  const levelOf = (id: string, i: number): number => (isOur(id) ? hooks.tracks()[id][i] : customOf(id)?.steps[i] ?? 0);
  const nameOf = (id: string): string => (isOur(id) ? TRACK_LABEL[id] : `${customName(customOf(id)!)} (Strudel)`);
  const label = (id: string, i: number) => `${nameOf(id)}, крок ${i + 1} (${STEP_LABELS[i]}): ${LEVEL_NAME[levelOf(id, i)]}`;
  const paintCell = (id: string, i: number): void => {
    const c = cells.get(`${id}|${i}`);
    if (!c) return;
    const l = levelOf(id, i);
    c.dataset.l = String(l);
    c.setAttribute('aria-pressed', String(l > 0));
    c.setAttribute('aria-label', label(id, i));
  };
  const paintAll = (): void => {
    for (const id of ids) {
      for (let i = 0; i < 16; i++) paintCell(id, i);
      const mu = hooks.muted(id);
      for (const r of rows.get(id) ?? []) {
        r.classList.toggle('silent', hooks.silent(id));
        r.classList.toggle('muted', mu);
        r.querySelector('.st-gm.mute')?.setAttribute('aria-pressed', String(mu));
        r.querySelector('.st-gm.solo')?.setAttribute('aria-pressed', String(hooks.soloed(id)));
      }
    }
    for (const c of hooks.custom()) {
      const bad = hooks.problem(c);
      for (const l of document.querySelectorAll<HTMLElement>(`.st-lab[data-id="${c.id}"] .st-name`)) {
        l.textContent = shortName(c, bad);
        l.title = bad ? `${nameOf(c.id)} — ${bad}` : nameOf(c.id);
      }
    }
  };
  const markStep = (s: number): void => {
    if (s === shown) return;
    for (const c of cols[shown] ?? []) c.classList.remove('now');
    for (const c of cols[s] ?? []) c.classList.add('now');
    shown = s;
  };

  const el = h('div', { class: 'st-grid', role: 'grid' });
  const shortName = (c: CustomTrack, bad: string | null): string => `${bad ? '⚠' : ''}${customName(c)}`.slice(0, 6);
  function build(): void {
    cells = new Map();
    cols = Array.from({ length: 16 }, () => []);
    rows = new Map();
    ids = [...TRACKS, ...hooks.custom().map((c) => c.id)];
    for (const id of ids) rows.set(id, []);
    shown = -1;
    el.setAttribute('aria-label', `Секвенсор: ${ids.length} доріжок, 16 кроків`);
    const blks: HTMLElement[] = [];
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
      ids.forEach((id, r) => {
        if (r === TRACKS.length) blk.append(h('div', { class: 'st-sep', 'aria-hidden': 'true' }, b ? '' : 'Strudel'));
        const c0 = customOf(id);
        const color = isOur(id) ? ROW_COLOR[id] : CUSTOM_COLOR;
        const mute = h('button', { type: 'button', class: 'st-gm mute', 'aria-label': `Mute: ${nameOf(id)}`, 'aria-pressed': String(hooks.muted(id)), onclick: () => hooks.toggleMute(id) }, 'M');
        const solo = h('button', { type: 'button', class: 'st-gm solo', 'aria-label': `Solo: ${nameOf(id)}`, 'aria-pressed': String(hooks.soloed(id)), onclick: () => hooks.toggleSolo(id) }, 'S');
        const lab = h('div', { class: 'st-lab', role: 'rowheader', title: nameOf(id), ...(c0 ? { 'data-id': id } : {}) }, mute, solo, h('span', { class: 'st-name' }, isOur(id) ? TRACK_SHORT[id] : shortName(c0!, null)));
        const row = h('div', { class: 'st-row', role: 'row', style: `--c:${color}` }, lab);
        rows.get(id)!.push(row);
        for (let k = 0; k < 8; k++) {
          const i = b * 8 + k;
          const c = h('button', { type: 'button', role: 'gridcell', class: `st-cell${i % 4 === 0 ? ' beat' : ''}`, tabindex: r === 0 && i === 0 ? '0' : '-1', 'data-t': id, 'data-i': String(i) });
          c.append(h('span', { class: 'dot' }));
          cells.set(`${id}|${i}`, c);
          cols[i].push(c);
          row.append(c);
        }
        blk.append(row);
      });
      blks.push(blk);
    }
    el.replaceChildren(...blks);
    active = [Math.min(active[0], ids.length - 1), active[1]];
    paintAll();
  }

  // ---------- Жести: drag-paint + довге натискання ----------
  // Миша малює одразу. Дотик і перо чекають: тап, горизонтальне малювання чи довге натискання;
  // вертикальний рух лишається браузеру для прокрутки й нічого не змінює.
  let pid = -1;
  let mode = 1;
  let last = '';
  let timer = 0;
  let phase: 'pending' | 'paint' | 'done' = 'done';
  let origin: HTMLButtonElement | null = null;
  let startX = 0;
  let startY = 0;
  let downAt = 0;
  let scrolledAt = -Infinity;
  const cellAt = (x: number, y: number): HTMLButtonElement | null => {
    const e = document.elementFromPoint(x, y);
    return e ? (e.closest('.st-cell') as HTMLButtonElement | null) : null;
  };
  const paintTo = (c: HTMLButtonElement, lvl: number): boolean => {
    const t = c.dataset.t!;
    const i = Number(c.dataset.i);
    if (levelOf(t, i) === lvl) return false;
    hooks.set(t, i, lvl);
    paintCell(t, i);
    return true;
  };
  /** Палець, що зупиняє інерційну прокрутку або прокручує, не має редагувати ноти. */
  const scrolling = (): boolean => scrolledAt > downAt - SCROLL_GUARD_MS;
  const endGesture = (): void => { window.clearTimeout(timer); pid = -1; last = ''; phase = 'done'; origin = null; };
  /** Починає редагування з клітинки: знімок для undo й перемикання. */
  const startPaint = (c: HTMLButtonElement): void => {
    const t = c.dataset.t!;
    const i = Number(c.dataset.i);
    active = [ids.indexOf(t), i];
    last = `${t}|${i}`;
    phase = 'paint';
    hooks.begin();
    mode = levelOf(t, i) ? 0 : 1;
    paintTo(c, mode);
    vibrate(10);
    try { el.setPointerCapture(pid); } catch { /* ігноруємо */ }
  };
  const longPress = (c: HTMLButtonElement): void => {
    if (phase === 'pending') {
      if (scrolling()) return;
      hooks.begin();
      active = [ids.indexOf(c.dataset.t!), Number(c.dataset.i)];
    }
    phase = 'done';
    const t = c.dataset.t!;
    const i = Number(c.dataset.i);
    hooks.set(t, i, NEXT_LEVEL[levelOf(t, i)]);
    paintCell(t, i);
    vibrate(20);
  };

  document.addEventListener('scroll', (e) => { if ((e.target as Node).contains(el)) scrolledAt = performance.now(); }, { capture: true, passive: true });
  el.addEventListener('pointerdown', (e) => {
    if (pid !== -1 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const c = (e.target as HTMLElement).closest<HTMLButtonElement>('.st-cell');
    if (!c) return;
    pid = e.pointerId;
    origin = c;
    startX = e.clientX;
    startY = e.clientY;
    downAt = performance.now();
    phase = 'pending';
    if (e.pointerType === 'mouse') startPaint(c);
    window.clearTimeout(timer);
    if (!isOur(c.dataset.t!)) return; // кастомні: лише увімк/вимк
    timer = window.setTimeout(() => longPress(c), LONG_MS);
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pid || phase === 'done') return;
    if (phase === 'pending') {
      const dx = Math.abs(e.clientX - startX);
      const dy = Math.abs(e.clientY - startY);
      if (Math.max(dx, dy) < DRAG_PX) return;
      window.clearTimeout(timer);
      if (dx <= dy) { phase = 'done'; return; }
      startPaint(origin!);
    }
    const c = cellAt(e.clientX, e.clientY);
    if (!c) return;
    const key = c.dataset.t! + '|' + c.dataset.i!;
    if (key === last) return;
    last = key;
    window.clearTimeout(timer); // перетягування скасовує довге натискання
    if (paintTo(c, mode)) vibrate(5);
  });
  el.addEventListener('pointerup', (e) => {
    if (e.pointerId !== pid) return;
    if (phase === 'pending' && !scrolling()) startPaint(origin!); // тап
    endGesture();
  });
  el.addEventListener('pointercancel', (e) => { if (e.pointerId === pid) endGesture(); });
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------- Клавіатура ----------
  const focusCell = (r: number, c: number): void => {
    const rr = (r + ids.length) % ids.length;
    const cc = Math.max(0, Math.min(15, c));
    const x = cells.get(`${ids[rr]}|${cc}`)!;
    active = [rr, cc];
    for (const y of cells.values()) y.tabIndex = -1;
    x.tabIndex = 0;
    x.focus();
  };
  el.addEventListener('click', (e) => {
    if (e.detail !== 0) return; // клік від миші/дотику вже оброблено pointer-подіями
    const c = (e.target as HTMLElement).closest<HTMLButtonElement>('.st-cell');
    if (!c) return;
    hooks.begin();
    paintTo(c, levelOf(c.dataset.t!, Number(c.dataset.i)) ? 0 : 1);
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
    else if ((k === 'a' || k === 'A') && isOur(ids[r])) {
      const t = ids[r];
      hooks.begin();
      hooks.set(t, c, NEXT_LEVEL[levelOf(t, c)]);
      paintCell(t, c);
    } else return;
    e.preventDefault();
  });
  el.addEventListener('focusin', (e) => {
    const c = (e.target as HTMLElement).closest<HTMLButtonElement>('.st-cell');
    if (c) active = [ids.indexOf(c.dataset.t!), Number(c.dataset.i)];
  });

  build();
  return { el, paintCell, paintAll, markStep, rebuild: build };
}
