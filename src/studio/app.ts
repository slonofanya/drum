import { createWakeLock } from './wakelock';
import { announce, h } from '../dom';
import { confirmDialog, nameDialog } from './dialogs';
import { createDrawer } from './drawer';
import { cloneSnap, History, randomize, shift, type Snap } from './edit';
import { clampGain, cloneCustom, MAX_CUSTOM, nextId, SOUND_RE, type CustomTrack } from './code/custom';
import { parse } from './code/parse';
import { createCodePanel, type ApplyOutcome } from './code/panel';
import { serialize } from './code/serialize';
import { voice } from './code/strudelVoice';
import { anySolo, audioSupported, StudioEngine } from './engine';
import { applyImport, download, exportFileName, exportJson, parseImport } from './exchange';
import { createGrid, vibrate } from './grid';
import { createNavigator } from './navigator';
import {
  BUILTIN, IMPORT_CATEGORY, LEVEL_LABEL, TRACKS, USER_CATEGORY, cloneTracks, emptyTracks, flatOrder,
  type Preset, type TrackId, type Tracks,
} from './presets';
import { clampSwing, defaults, eraseStudio, isStorageOk, loadStudio, saveStudio, DEFAULT_PRESET } from './store';
import { createTransport } from './transport';
import {
  addUserPreset, deleteUserPreset, duplicateUserPreset, getUserPresets, newUserId, renameUserPreset, resetUserCache, updateUserTracks,
} from './userPresets';
import { clampBpm } from './presets';
import { onRemote } from '../sync/signal';

export function mountStudio(root: HTMLElement): void {
  const st = loadStudio();
  const all = (): Preset[] => { // «Мої пресети», далі «Імпорт», далі вбудовані
    const u = getUserPresets();
    return [...u.filter((p) => p.category !== IMPORT_CATEGORY), ...u.filter((p) => p.category === IMPORT_CATEGORY), ...BUILTIN];
  };
  let cur: Preset = all().find((p) => p.id === st.presetId) ?? BUILTIN.find((p) => p.id === DEFAULT_PRESET) ?? BUILTIN[0];
  let tracks: Tracks = cloneTracks(cur.tracks);
  let custom: CustomTrack[] = cloneCustom(cur.custom ?? []);
  const snap = (): Snap => ({ tracks, custom });
  let dirty = false;
  let clip: Tracks | null = null;
  const hist = new History(50);
  const isUser = () => cur.id.startsWith('u:');

  const msg = h('p', { class: 'st-msg', role: 'status' });
  const say = (t: string) => { msg.textContent = t; announce(t); };
  const save = () => saveStudio({ ...st, presetId: cur.id });

  const engine = new StudioEngine(() => tracks, () => st, () => custom);
  engine.setBpm(st.bpm);

  // ---------- Сітка ----------
  const isOurId = (id: string): id is TrackId => (TRACKS as readonly string[]).includes(id);
  const silent = (id: string): boolean => {
    if (!isOurId(id)) return anySolo(st) ? !st.customSolo[id] : !!st.customMute[id];
    if (id === 'ghost' && !st.ghostOn) return true;
    return anySolo(st) ? !st.solo[id] : st.mute[id];
  };
  const grid = createGrid({
    tracks: () => tracks,
    custom: () => custom,
    begin: () => { hist.push(snap()); markDirty(); paintHistory(); },
    set: (id, i, l) => {
      if (isOurId(id)) { tracks[id][i] = l; if (l) void engine.preview(id, l); }
      else { const c = custom.find((x) => x.id === id); if (c) { c.steps[i] = l ? 1 : 0; if (l) void engine.previewCustom(c); } }
      syncCode();
    },
    silent,
    muted: (id) => (isOurId(id) ? !!st.mute[id] : !!st.customMute[id]),
    soloed: (id) => (isOurId(id) ? !!st.solo[id] : !!st.customSolo[id]),
    toggleMute: (id) => {
      if (isOurId(id)) st.mute[id] = !st.mute[id];
      else { st.customMute[id] = !st.customMute[id]; if (!st.customMute[id]) delete st.customMute[id]; }
      paintMix();
      save();
    },
    toggleSolo: (id) => {
      if (isOurId(id)) st.solo[id] = !st.solo[id];
      else { st.customSolo[id] = !st.customSolo[id]; if (!st.customSolo[id]) delete st.customSolo[id]; }
      paintMix();
      save();
    },
    problem: (c) => voice.problem(c.sound),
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
    setBpm: (n) => { st.bpm = clampBpm(n); engine.setBpm(st.bpm); transport.sync(); save(); syncCode(); },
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
    onImport: (opener) => void openImport(opener),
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
  const ghostBtn = h('button', { type: 'button', class: 'st-btn st-tool', onclick: () => { st.ghostOn = !st.ghostOn; paintMix(); save(); } });
  const tools = h('div', { class: 'st-tools', role: 'group', 'aria-label': 'Інструменти патерну' },
    undoBtn, redoBtn, copyBtn, pasteBtn,
    tb('◀', 'Зсунути вліво', () => edit(shift(tracks, -1), 'Зсув вліво.', custom.map((c) => shiftC(c, -1)))),
    tb('▶', 'Зсунути вправо', () => edit(shift(tracks, 1), 'Зсув вправо.', custom.map((c) => shiftC(c, 1)))),
    tb('🎲', 'Рандомізувати', () => edit(randomize(), 'Випадковий патерн.')),
    tb('Очистити', 'Очистити сітку', () => void confirmDialog('Очистити всю сітку? Це можна скасувати кнопкою «Скасувати».', 'Очистити', true).then((ok) => { if (ok) edit(emptyTracks(), 'Сітку очищено.', custom.map((c) => ({ ...c, steps: Array(16).fill(0) }))); })),
    ghostBtn);

  const shiftC = (c: CustomTrack, d: number): CustomTrack => ({ ...c, steps: c.steps.map((_, i) => c.steps[(i - d + 64) % 16]) });
  function edit(t: Tracks, text: string, c: CustomTrack[] = custom): void {
    hist.push(snap());
    tracks = t;
    custom = c;
    afterModelChange();
    vibrate(10);
    say(text);
  }
  function restore(x: Snap | null): void { if (!x) return; tracks = x.tracks; custom = x.custom; afterModelChange(); }
  function undo(): void { restore(hist.undo(cloneSnap(snap()))); }
  function redo(): void { restore(hist.redo(cloneSnap(snap()))); }
  function paintHistory(): void { undoBtn.disabled = !hist.canUndo; redoBtn.disabled = !hist.canRedo; }
  function markDirty(): void { dirty = true; dirtyTag.hidden = false; }

  let gridIds = '';
  /** Після будь-якої зміни моделі (сітка/код/undo): чистить M/S, перебудовує рядки, синхронізує код. */
  function afterModelChange(): void {
    const ids = new Set(custom.map((c) => c.id));
    for (const m of [st.customMute, st.customSolo]) for (const k of Object.keys(m)) if (!ids.has(k)) delete m[k];
    markDirty();
    const key = custom.map((c) => c.id).join(',');
    if (key !== gridIds) { gridIds = key; grid.rebuild(); }
    paintMix();
    paintHistory();
    save();
    syncCode();
    engine.syncCustom();
  }

  // ---------- Гост-ноти та перемальовка ----------
  function paintMix(): void {
    ghostBtn.textContent = `Гост-ноти: ${st.ghostOn ? 'УВІМК' : 'ВИМК'}`;
    ghostBtn.setAttribute('aria-pressed', String(st.ghostOn));
    grid.paintAll();
  }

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
    custom = cloneCustom(p.custom ?? []);
    st.customMute = {}; st.customSolo = {};
    gridIds = custom.map((c) => c.id).join(',');
    grid.rebuild();
    dirty = false;
    hist.reset();
    st.bpm = clampBpm(p.bpm);
    engine.setBpm(st.bpm);
    transport.sync();
    paintMix();
    paintInfo();
    paintHistory();
    nav.reveal();
    save();
    syncCode();
    engine.syncCustom();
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

  /** Лист імпорту з треку: окремий lazy-чанк, вантажиться лише після тапу. */
  async function openImport(opener: HTMLElement | null): Promise<void> {
    if (dirty && !(await confirmDialog('Є незбережені зміни. Відкинути їх і відкрити імпорт?', 'Відкинути', true))) return;
    drawer.close();
    halt();
    try {
      const m = await import('./import');
      m.openImportSheet({
        opener, stopMain: halt,
        onSaved: (presets, swing) => {
          dirty = false;
          if (swing !== null) { st.swing = clampSwing(swing); transport.sync(); }
          loadPreset(presets[0]);
          say(presets.length > 1 ? `Збережено пресетів: ${presets.length} (категорія «${IMPORT_CATEGORY}»).` : `Пресет «${presets[0].name}» збережено в «${IMPORT_CATEGORY}».`);
        },
      });
    } catch { say('Не вдалося завантажити модуль імпорту. Перевірте з\'єднання й повторіть.'); }
  }

  async function saveAs(): Promise<void> {
    const name = await nameDialog('Зберегти як мій пресет', isUser() ? `${cur.name} (копія)` : cur.name, 'Зберегти');
    if (!name) return;
    const p: Preset = { id: newUserId(), name, category: USER_CATEGORY, level: cur.level, style: 'Custom', bpm: st.bpm, tags: [...cur.tags], ...(cur.sticking ? { sticking: cur.sticking } : {}), tracks: cloneTracks(tracks), ...(custom.length ? { custom: cloneCustom(custom) } : {}) };
    if (!addUserPreset(p)) { say('Досягнуто ліміт власних пресетів (200).'); return; }
    loadPreset(p);
    say(isStorageOk() ? `Пресет «${p.name}» збережено.` : 'Збереження недоступне: пресет зникне після закриття сторінки.');
  }
  function saveCur(): void {
    if (!isUser()) return;
    updateUserTracks(cur.id, tracks, st.bpm, custom);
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
    const p = duplicateUserPreset({ ...cur, tracks, custom });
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
        Object.assign(st, { ghostOn: plan.settings.ghostOn, mute: plan.settings.mute, solo: plan.settings.solo, swing: plan.settings.swing, bpm: plan.settings.bpm, customMute: plan.settings.customMute, customSolo: plan.settings.customSolo });
        engine.setBpm(st.bpm); transport.sync(); afterModelChange();
      }
      nav.render();
      say(`Імпортовано пресетів: ${n}.`);
    } catch (err) {
      say(`Імпорт не вдався: ${(err as Error).message} Дані не змінено.`);
    }
  });

  async function erase(): Promise<void> {
    if (!(await confirmDialog('Стерти дані студії: власні пресети й налаштування? Їх буде стерто на всіх пристроях, що синхронізуються з базою.', 'Стерти', true))) return;
    halt();
    eraseStudio();
    resetUserCache();
    Object.assign(st, defaults());
    paintMix();
    dirty = false;
    loadPreset(BUILTIN.find((p) => p.id === DEFAULT_PRESET) ?? BUILTIN[0]);
    say('Дані студії стерто.');
  }

  // ---------- Дані з бази чи іншої вкладки ----------
  // Чернетку (сітку, BPM) не чіпаємо; під час відтворення пресет не перемикаємо.
  function applyRemote(): void {
    const remote = loadStudio();
    const busy = dirty || engine.playing;
    const mine = all().find((p) => p.id === cur.id);
    const gone = isUser() && !mine;
    const bpm = st.bpm;
    Object.assign(st, remote);
    if (!busy) {
      const target = all().find((p) => p.id === remote.presetId) ?? mine ?? BUILTIN.find((p) => p.id === DEFAULT_PRESET) ?? BUILTIN[0];
      if (target.id !== cur.id || JSON.stringify(target) !== JSON.stringify(cur)) {
        loadPreset(target);
        Object.assign(st, remote);
        saveStudio({ ...st, presetId: cur.id });
      }
    } else {
      st.bpm = bpm;
      if (gone) {
        cur = { ...cur, id: 'x:deleted' };
        markDirty();
        say('Цей пресет видалено на іншому пристрої. Щоб лишити його, оберіть «Зберегти як мій пресет…» у меню ⋯.');
      } else if (mine) cur = { ...cur, name: mine.name };
      paintInfo();
    }
    engine.setBpm(st.bpm);
    transport.sync();
    paintMix();
    nav.render();
    syncCode();
  }

  // ---------- Меню дій ----------
  function paintMenu(): void {
    const item = (text: string, fn: () => void) => h('button', { type: 'button', role: 'menuitem', class: 'st-menuitem', onclick: () => { closeMenu(); fn(); } }, text);
    menu.replaceChildren(
      item('Зберегти як мій пресет…', () => void saveAs()),
      ...(isUser() ? [item('Зберегти зміни', saveCur), item('Дублювати', duplicate), item('Перейменувати…', () => void rename()), item('Видалити…', () => void remove())] : []),
      item('Імпорт з треку…', () => void openImport(menuBtn)),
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
  // ---------- Код Strudel ----------
  const panel = createCodePanel({ apply: applyCode });
  const deskCode = h('div', { class: 'st-deskcode' });
  const sheetCode = h('div', { class: 'st-sheet' });
  panel.place(deskCode, sheetCode);
  let syncQueued = false;
  function syncCode(): void {
    if (syncQueued) return;
    syncQueued = true;
    requestAnimationFrame(() => { syncQueued = false; panel.setCode(serialize(tracks, custom, st.bpm)); });
  }
  /** Код → сітка. Помилка не чіпає ні сітку, ні звук. */
  function applyCode(text: string): ApplyOutcome {
    const r = parse(text, custom);
    if (!r.ok) return { ok: false, errors: r.errors };
    const bpm = r.bpm ?? st.bpm;
    if (JSON.stringify([r.tracks, r.custom]) !== JSON.stringify([tracks, custom]) || bpm !== st.bpm) {
      hist.push(snap());
      tracks = r.tracks;
      custom = r.custom;
      if (bpm !== st.bpm) { st.bpm = bpm; engine.setBpm(bpm); transport.sync(); }
      afterModelChange();
      announce('Код застосовано.');
    }
    return { ok: true, hints: r.hints };
  }

  // ---------- Strudel-треки: додавання, стан рушія ----------
  const addBtn = h('button', { type: 'button', class: 'st-btn st-add', onclick: () => void addCustom() }, '＋ Strudel-трек');
  const voiceMsg = h('span', { class: 'st-voicemsg', role: 'status' });
  const retryBtn = h('button', { type: 'button', class: 'st-btn small', hidden: true, onclick: () => voice.retry() }, 'Повторити');
  const importBtn = h('button', { type: 'button', class: 'st-btn st-add', onclick: (e) => void openImport(e.currentTarget as HTMLElement) }, '♫ Імпорт з треку');
  const addRow = h('div', { class: 'st-addrow' }, addBtn, importBtn, voiceMsg, retryBtn);
  async function addCustom(): Promise<void> {
    if (custom.length >= MAX_CUSTOM) { say(`Максимум ${MAX_CUSTOM} кастомних треків.`); return; }
    const raw = await nameDialog('Звук Strudel (наприклад cp, rim, sawtooth, cp:2)', 'cp', 'Додати');
    if (!raw) return;
    const m = /^([a-z][a-z0-9_]{0,23})(?::(\d{1,3}))?$/.exec(raw.toLowerCase());
    if (!m || !SOUND_RE.test(m[1])) { say('Недопустима назва звуку: a-z, 0-9, _, з літери.'); return; }
    hist.push(snap());
    custom = [...custom, { id: nextId(custom.map((c) => c.id)), sound: m[1], ...(m[2] && Number(m[2]) ? { variant: Number(m[2]) } : {}), gain: clampGain(1), steps: Array(16).fill(0) }];
    afterModelChange();
    say(`Додано трек ${raw}. Торкніться клітинок, щоб задати ритм.`);
  }
  function paintVoice(): void {
    grid.paintAll();
    const sample = custom.find((c) => voice.problem(c.sound));
    voiceMsg.textContent = voice.state === 'unavailable' ? 'Strudel недоступний: кастомні треки не звучать.'
      : voice.samples === 'loading' ? 'Завантаження семплів Strudel…'
      : sample ? (voice.problem(sample.sound) ?? '') : '';
    retryBtn.hidden = voice.samples !== 'offline';
  }
  voice.onChange(paintVoice);
  window.addEventListener('online', () => voice.retry());
  const foot = h('footer', { class: 'st-foot' },
    'Вихідний код — AGPL-3.0-or-later: ', h('a', { href: 'https://github.com/slonofanya/drum', target: '_blank', rel: 'noopener' }, 'github.com/slonofanya/drum'),
    '. Звуки й редактор: ', h('a', { href: 'https://strudel.cc', target: '_blank', rel: 'noopener' }, 'Strudel'), ' (AGPL). Семпли Strudel завантажуються з мережі лише за потреби. ',
    h('a', { href: import.meta.env.BASE_URL + 'links/' }, 'Усі посилання'), '.');

  const main = h('div', { class: 'st-col' }, topbar,
    h('main', { class: 'st-scroll', id: 'top' }, hint, h('div', { class: 'st-gridwrap' }, grid.el), addRow, tools, deskCode, msg, fileIn, foot),
    sheetCode,
    transport.el);
  const drawer = createDrawer(side, overlay, burger, [main]);
  root.append(side, overlay, main);

  document.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement | null;
    if (t?.closest('.cm-editor')) return; // у редакторі коду — власна історія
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

  onRemote(applyRemote);
  gridIds = custom.map((c) => c.id).join(',');
  grid.rebuild();
  paintMix();
  paintInfo();
  paintHistory();
  syncCode();
  transport.sync();
  nav.reveal();
  if (!audioSupported()) say('Web Audio не підтримується в цьому браузері: сітку можна редагувати без звуку.');
  else if (!isStorageOk()) say('Збереження недоступне: налаштування зникнуть після закриття сторінки.');

  // Прямі посилання з каталогу: ?open=import, ?open=code.
  const params = new URLSearchParams(location.search);
  const want = params.get('open');
  if (want !== null) {
    params.delete('open');
    const rest = params.toString();
    history.replaceState(history.state, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
    if (want === 'import') void openImport(null);
    else if (want === 'code') { panel.expand(); requestAnimationFrame(() => panel.el.scrollIntoView({ block: 'nearest' })); }
  }
}
