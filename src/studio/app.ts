import { createWakeLock } from './wakelock';
import { announce, h } from '../dom';
import { confirmDialog, nameDialog } from './dialogs';
import { createDrawer } from './drawer';
import { History, randomize, shift } from './edit';
import { audioSupported, StudioEngine } from './engine';
import { applyImport, download, exportFileName, exportJson, parseImport } from './exchange';
import { createGrid, ROW_COLOR, TRACK_SHORT, vibrate } from './grid';
import { createNavigator } from './navigator';
import {
  BUILTIN, LEVEL_LABEL, TRACKS, TRACK_LABEL, USER_CATEGORY, cloneTracks, emptyTracks, flatOrder,
  type Preset, type TrackId, type Tracks,
} from './presets';
import { clampSwing, defaults, eraseStudio, isStorageOk, loadStudio, saveStudio, DEFAULT_PRESET } from './store';
import { createTransport } from './transport';
import {
  addUserPreset, deleteUserPreset, duplicateUserPreset, getUserPresets, newUserId, renameUserPreset, resetUserCache, updateUserTracks,
} from './userPresets';
import { clampBpm } from './presets';

export function mountStudio(root: HTMLElement): void {
  const st = loadStudio();
  const all = (): Preset[] => [...getUserPresets(), ...BUILTIN]; // «Мої пресети» — нагорі
  let cur: Preset = all().find((p) => p.id === st.presetId) ?? BUILTIN.find((p) => p.id === DEFAULT_PRESET) ?? BUILTIN[0];
  let tracks: Tracks = cloneTracks(cur.tracks);
  let dirty = false;
  let clip: Tracks | null = null;
  const hist = new History(50);
  const isUser = () => cur.id.startsWith('u:');

  const msg = h('p', { class: 'st-msg', role: 'status' });
  const say = (t: string) => { msg.textContent = t; announce(t); };
  const save = () => saveStudio({ ...st, presetId: cur.id });

  const engine = new StudioEngine(() => tracks, () => st);
  engine.setBpm(st.bpm);

  // ---------- Сітка ----------
  const silent = (t: TrackId): boolean => {
    if (t === 'ghost' && !st.ghostOn) return true;
    return TRACKS.some((k) => st.solo[k]) ? !st.solo[t] : st.mute[t];
  };
  const grid = createGrid({
    tracks: () => tracks,
    begin: () => { hist.push(tracks); markDirty(); paintHistory(); },
    set: (t, i, l) => { tracks[t][i] = l; if (l) void engine.preview(t, l); },
    silent,
    muted: (t) => st.mute[t],
    toggleMute: (t) => { st.mute[t] = !st.mute[t]; paintMix(); save(); },
    soloed: (t) => st.solo[t],
    toggleSolo: (t) => { st.solo[t] = !st.solo[t]; paintMix(); save(); },
  });

  // ---------- Транспорт ----------
  let raf = 0;
  const loop = () => {
    if (!engine.playing) { raf = 0; return; }
    grid.markStep(engine.currentStep());
    raf = requestAnimationFrame(loop);
  };
  const wake = createWakeLock(() => engine.playing);
  const halt = () => {
    engine.stop();
    wake.release();
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    grid.markStep(-1);
    transport.paint(false);
  };
  async function toggle(): Promise<void> {
    if (engine.playing) { halt(); return; }
    if (!audioSupported()) { say('Web Audio не підтримується в цьому браузері: сітку можна редагувати без звуку.'); return; }
    if (!(await engine.start())) { say('Не вдалося запустити звук.'); return; }
    transport.paint(true);
    wake.acquire();
    raf = requestAnimationFrame(loop);
    vibrate(10);
    say(engine.state === 'suspended' ? 'Звук може бути вимкнений: перевірте гучність і перемикач «без звуку» на пристрої.' : '');
  }
  const transport = createTransport({
    getBpm: () => st.bpm, getSwing: () => st.swing,
    setBpm: (n) => { st.bpm = clampBpm(n); engine.setBpm(st.bpm); transport.sync(); save(); },
    setSwing: (n) => { st.swing = clampSwing(n); transport.sync(); save(); },
    toggle: () => void toggle(),
  });

  // ---------- Верхня панель ----------
  const burger = h('button', { type: 'button', class: 'st-btn icon st-burger', 'aria-label': 'Пресети', 'aria-expanded': 'false', 'aria-controls': 'st-side' }, '☰');
  const title = h('div', { class: 'st-title' });
  const dirtyTag = h('span', { class: 'st-dirty', hidden: true }, 'змінено');
  const subLine = h('div', { class: 'st-sub' });
  const step = (d: number) => void select(() => {
    const order = flatOrder(all());
    const i = order.findIndex((p) => p.id === cur.id);
    return order[(i + d + order.length) % order.length];
  });
  const prev = h('button', { type: 'button', class: 'st-btn icon', 'aria-label': 'Попередній пресет', onclick: () => step(-1) }, '‹');
  const next = h('button', { type: 'button', class: 'st-btn icon', 'aria-label': 'Наступний пресет', onclick: () => step(1) }, '›');
  const menuBtn = h('button', { type: 'button', class: 'st-btn icon', 'aria-label': 'Меню дій', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, '⋯');
  const menu = h('div', { class: 'st-menu', role: 'menu', hidden: true });
  const topbar = h('header', { class: 'st-top' }, burger, h('div', { class: 'st-titlebox' }, h('div', { class: 'st-titleline' }, title, dirtyTag), subLine), prev, next, h('div', { class: 'st-menuwrap' }, menuBtn, menu));

  // ---------- Навігатор і drawer ----------
  const nav = createNavigator({
    all, currentId: () => cur.id,
    onSelect: (p) => { void select(() => p).then((ok) => { if (ok) drawer.close(); }); },
  });
  const side = h('aside', { class: 'st-side', id: 'st-side', 'aria-label': 'Навігатор пресетів' },
    h('div', { class: 'st-sidehead' }, h('span', { class: 'st-logo', 'aria-hidden': 'true' }, '◉'), h('h1', {}, 'DnB Drum Studio'),
      h('button', { type: 'button', class: 'st-btn icon st-close', 'aria-label': 'Закрити панель' }, '×')),
    nav.el);
  const overlay = h('div', { class: 'st-overlay' });

  // ---------- Інструменти патерну ----------
  const tb = (label: string, aria: string, fn: () => void) => h('button', { type: 'button', class: 'st-btn st-tool', 'aria-label': aria, onclick: fn }, label);
  const undoBtn = tb('↶', 'Скасувати', () => undo());
  const redoBtn = tb('↷', 'Повторити', () => redo());
  const copyBtn = tb('Копія', 'Копіювати патерн', () => { clip = cloneTracks(tracks); pasteBtn.disabled = false; say('Патерн скопійовано.'); });
  const pasteBtn = tb('Вставити', 'Вставити патерн', () => { if (clip) edit(cloneTracks(clip), 'Патерн вставлено.'); });
  pasteBtn.disabled = true;
  const tools = h('div', { class: 'st-tools', role: 'group', 'aria-label': 'Інструменти патерну' },
    undoBtn, redoBtn, copyBtn, pasteBtn,
    tb('◀', 'Зсунути вліво', () => edit(shift(tracks, -1), 'Зсув вліво.')),
    tb('▶', 'Зсунути вправо', () => edit(shift(tracks, 1), 'Зсув вправо.')),
    tb('🎲', 'Рандомізувати', () => edit(randomize(), 'Випадковий патерн.')),
    tb('Очистити', 'Очистити сітку', () => void confirmDialog('Очистити всю сітку? Це можна скасувати кнопкою «Скасувати».', 'Очистити', true).then((ok) => { if (ok) edit(emptyTracks(), 'Сітку очищено.'); })));

  function edit(t: Tracks, text: string): void {
    hist.push(tracks);
    tracks = t;
    markDirty();
    grid.paintAll();
    paintHistory();
    vibrate(10);
    say(text);
  }
  function undo(): void { const t = hist.undo(tracks); if (t) { tracks = t; markDirty(); grid.paintAll(); paintHistory(); } }
  function redo(): void { const t = hist.redo(tracks); if (t) { tracks = t; markDirty(); grid.paintAll(); paintHistory(); } }
  function paintHistory(): void { undoBtn.disabled = !hist.canUndo; redoBtn.disabled = !hist.canRedo; }
  function markDirty(): void { dirty = true; dirtyTag.hidden = false; }

  // ---------- Мікшер ----------
  const mixRows = TRACKS.map((t) => {
    const m = h('button', { type: 'button', class: 'st-btn st-ms', 'aria-label': `Mute: ${TRACK_LABEL[t]}`, onclick: () => { st.mute[t] = !st.mute[t]; paintMix(); save(); } }, 'M');
    const s = h('button', { type: 'button', class: 'st-btn st-ms solo', 'aria-label': `Solo: ${TRACK_LABEL[t]}`, onclick: () => { st.solo[t] = !st.solo[t]; paintMix(); save(); } }, 'S');
    const v = h('input', { type: 'range', min: 0, max: 100, step: 1, class: 'st-range', 'aria-label': `Гучність: ${TRACK_LABEL[t]}` });
    v.addEventListener('input', () => { st.volumes[t] = Number(v.value) / 100; });
    v.addEventListener('change', save);
    return { t, m, s, v, row: h('div', { class: 'st-mixrow', style: `--c:${ROW_COLOR[t]}` }, h('span', { class: 'st-mixname' }, TRACK_SHORT[t]), m, s, v) };
  });
  const ghostBtn = h('button', { type: 'button', class: 'st-btn', onclick: () => { st.ghostOn = !st.ghostOn; paintMix(); save(); } });
  function paintMix(): void {
    for (const r of mixRows) {
      r.m.setAttribute('aria-pressed', String(st.mute[r.t]));
      r.s.setAttribute('aria-pressed', String(st.solo[r.t]));
      r.v.value = String(Math.round(st.volumes[r.t] * 100));
    }
    ghostBtn.textContent = `Гост-ноти: ${st.ghostOn ? 'УВІМК' : 'ВИМК'}`;
    ghostBtn.setAttribute('aria-pressed', String(st.ghostOn));
    grid.paintAll();
  }
  const mixer = h('details', { class: 'st-details' }, h('summary', {}, 'Мікшер: mute · solo · гучність'), ...mixRows.map((r) => r.row), ghostBtn);

  // ---------- Пресет ----------
  function paintInfo(): void {
    title.textContent = cur.name;
    dirtyTag.hidden = !dirty;
    const lvl = cur.level ? ` / ${LEVEL_LABEL[cur.level]}` : '';
    subLine.textContent = `${cur.category}${lvl} · ${cur.bpm} BPM${cur.sticking ? ` · ${cur.sticking}` : ''}`;
    hint.textContent = cur.hint ?? '';
    hint.hidden = !cur.hint;
    paintMenu();
  }
  const hint = h('p', { class: 'st-hint' });

  function loadPreset(p: Preset): void {
    cur = p;
    tracks = cloneTracks(p.tracks);
    dirty = false;
    hist.reset();
    st.bpm = clampBpm(p.bpm);
    engine.setBpm(st.bpm);
    transport.sync();
    grid.paintAll();
    paintInfo();
    paintHistory();
    nav.reveal();
    save();
    announce(`Пресет: ${p.name}, ${p.bpm} BPM`);
  }
  /** Вибір пресета із запитом на відкидання чернетки; true, якщо перейшли. */
  async function select(pick: () => Preset): Promise<boolean> {
    const p = pick();
    if (p.id === cur.id && !dirty) return true;
    if (dirty && !(await confirmDialog('Є незбережені зміни. Відкинути їх?', 'Відкинути', true))) return false;
    loadPreset(p);
    return true;
  }

  async function saveAs(): Promise<void> {
    const name = await nameDialog('Зберегти як мій пресет', isUser() ? `${cur.name} (копія)` : cur.name, 'Зберегти');
    if (!name) return;
    const p: Preset = { id: newUserId(), name, category: USER_CATEGORY, level: cur.level, style: 'Custom', bpm: st.bpm, tags: [...cur.tags], ...(cur.sticking ? { sticking: cur.sticking } : {}), tracks: cloneTracks(tracks) };
    if (!addUserPreset(p)) { say('Досягнуто ліміт власних пресетів (200).'); return; }
    loadPreset(p);
    say(isStorageOk() ? `Пресет «${p.name}» збережено.` : 'Збереження недоступне: пресет зникне після закриття сторінки.');
  }
  function saveCur(): void {
    if (!isUser()) return;
    updateUserTracks(cur.id, tracks, st.bpm);
    cur = getUserPresets().find((x) => x.id === cur.id) ?? cur;
    dirty = false;
    paintInfo();
    say('Збережено.');
  }
  async function rename(): Promise<void> {
    const n = await nameDialog('Нова назва пресета', cur.name, 'Перейменувати');
    if (!n) return;
    renameUserPreset(cur.id, n);
    cur = getUserPresets().find((x) => x.id === cur.id) ?? cur;
    paintInfo(); nav.render(); say('Пресет перейменовано.');
  }
  function duplicate(): void {
    const p = duplicateUserPreset({ ...cur, tracks });
    if (!p) { say('Досягнуто ліміт власних пресетів (200).'); return; }
    dirty = false;
    loadPreset(p);
    say('Пресет продубльовано.');
  }
  async function remove(): Promise<void> {
    if (!(await confirmDialog(`Видалити пресет «${cur.name}»?`, 'Видалити', true))) return;
    const order = flatOrder(all());
    const i = order.findIndex((p) => p.id === cur.id);
    deleteUserPreset(cur.id);
    const rest = flatOrder(all());
    dirty = false;
    loadPreset(rest[Math.min(i, rest.length - 1)] ?? BUILTIN[0]);
    say('Пресет видалено.');
  }

  const fileIn = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, 'aria-label': 'Файл пресетів' });
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files?.[0];
    fileIn.value = '';
    if (!f) return;
    try {
      const plan = parseImport(await f.text(), f.size);
      if (!plan.fresh.length && !plan.settings) { say(`Нових пресетів немає (пропущено: ${plan.skipped}).`); return; }
      if (!(await confirmDialog(`Імпортувати пресетів: ${plan.fresh.length} (пропущено: ${plan.skipped})${plan.settings ? ' і налаштування' : ''}?`, 'Імпортувати'))) return;
      const n = applyImport(plan);
      if (plan.settings) {
        Object.assign(st, { ghostOn: plan.settings.ghostOn, mute: plan.settings.mute, solo: plan.settings.solo, volumes: plan.settings.volumes, swing: plan.settings.swing, bpm: plan.settings.bpm });
        engine.setBpm(st.bpm); transport.sync(); paintMix(); save();
      }
      nav.render();
      say(`Імпортовано пресетів: ${n}.`);
    } catch (err) {
      say(`Імпорт не вдався: ${(err as Error).message} Дані не змінено.`);
    }
  });

  async function erase(): Promise<void> {
    if (!(await confirmDialog('Стерти дані студії: власні пресети й налаштування?', 'Стерти', true))) return;
    halt();
    eraseStudio();
    resetUserCache();
    Object.assign(st, defaults());
    paintMix();
    dirty = false;
    loadPreset(BUILTIN.find((p) => p.id === DEFAULT_PRESET) ?? BUILTIN[0]);
    say('Дані студії стерто.');
  }

  // ---------- Меню дій ----------
  function paintMenu(): void {
    const item = (text: string, fn: () => void) => h('button', { type: 'button', role: 'menuitem', class: 'st-menuitem', onclick: () => { closeMenu(); fn(); } }, text);
    menu.replaceChildren(
      item('Зберегти як мій пресет…', () => void saveAs()),
      ...(isUser() ? [item('Зберегти зміни', saveCur), item('Дублювати', duplicate), item('Перейменувати…', () => void rename()), item('Видалити…', () => void remove())] : []),
      item('Експорт JSON', () => { download(exportJson(st), exportFileName()); say('Експортовано.'); }),
      item('Імпорт JSON…', () => fileIn.click()),
      item('Стерти дані студії…', () => void erase()));
  }
  function closeMenu(): void { menu.hidden = true; menuBtn.setAttribute('aria-expanded', 'false'); }
  menuBtn.addEventListener('click', () => {
    menu.hidden = !menu.hidden;
    menuBtn.setAttribute('aria-expanded', String(!menu.hidden));
    if (!menu.hidden) menu.querySelector<HTMLElement>('button')?.focus();
  });
  document.addEventListener('click', (e) => { if (!menu.hidden && !(e.target as HTMLElement).closest('.st-menuwrap')) closeMenu(); });
  menu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeMenu(); menuBtn.focus(); return; }
    const items = [...menu.querySelectorAll<HTMLElement>('button')];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') items[(i + 1) % items.length].focus();
    else if (e.key === 'ArrowUp') items[(i - 1 + items.length) % items.length].focus();
    else return;
    e.preventDefault();
  });

  // ---------- Збірка ----------
  const main = h('div', { class: 'st-col' }, topbar,
    h('main', { class: 'st-scroll', id: 'top' }, hint, h('div', { class: 'st-gridwrap' }, grid.el), tools, mixer, msg, fileIn),
    transport.el);
  const drawer = createDrawer(side, overlay, burger, [main]);
  root.append(side, overlay, main);

  document.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement | null;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (t?.closest('input, textarea, select, dialog')) return;
    if (e.code === 'Space' && !e.repeat && !t?.closest('button, summary, a')) { e.preventDefault(); void toggle(); }
    else if (e.key === 'ArrowLeft' && !t?.closest('[role=grid], button')) step(-1);
    else if (e.key === 'ArrowRight' && !t?.closest('[role=grid], button')) step(1);
  });
  // Звук іде у фоні; rAF зупиняємо у прихованій вкладці й відновлюємо при поверненні.
  document.addEventListener('visibilitychange', () => {
    engine.setHidden(document.hidden);
    if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = 0; }
    else if (engine.playing && !raf) { grid.markStep(-1); raf = requestAnimationFrame(loop); }
  });

  paintMix();
  paintInfo();
  paintHistory();
  transport.sync();
  nav.reveal();
  if (!audioSupported()) say('Web Audio не підтримується в цьому браузері: сітку можна редагувати без звуку.');
  else if (!isStorageOk()) say('Збереження недоступне: налаштування зникнуть після закриття сторінки.');
}
