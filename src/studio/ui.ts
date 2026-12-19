import { h } from '../dom';
import { announce } from '../a11y';
import { claim, release } from '../audio/arbiter';
import { audioSupported, StudioEngine } from './engine';
import {
  BPM_MAX, BPM_MIN, BUILTIN, STEP_LABELS, TRACKS, TRACK_LABEL, LEVEL_LABEL, USER_CATEGORY,
  buildTree, clampBpm, cloneTracks, countNode, emptyTracks, flatOrder,
  type Level, type Preset, type TrackId, type TreeNode,
} from './presets';
import { eraseStudio, isStorageOk, loadStudio, saveStudio, defaults } from './store';
import {
  addUserPreset, applyImport, deleteUserPreset, exportFileName, exportJson, getUserPresets, newUserId, parseImport,
  renameUserPreset, resetUserCache,
} from './userPresets';

let stopper: (() => void) | null = null;
/** Зупиняє студію (виклик при зміні сторінки). */
export function stopStudio(): void { stopper?.(); }

const BPM_QUICK = [90, 120, 150, 174];
const ROW_COLOR: Record<TrackId, string> = { ride: '#38bdf8', hat: '#10b981', snare: '#ec4899', ghost: '#f472b6', kick: '#f59e0b' };

export function studio(): HTMLElement {
  const st = loadStudio();
  const all = (): Preset[] => [...BUILTIN, ...getUserPresets()];
  let cur: Preset = all().find((p) => p.id === st.presetId) ?? BUILTIN[0];
  let tracks = cloneTracks(cur.tracks);
  let dirty = false;
  let query = '';
  let open = false;
  const expanded = new Set<string>();
  let treeFocusKey = '';

  const engine = new StudioEngine(() => tracks, () => ({ ghostOn: st.ghostOn, mute: st.mute, solo: st.solo }));
  engine.setBpm(st.bpm);

  const root = h('section', { class: 'studio', id: 'studio', 'aria-labelledby': 'h-studio' });
  const save = () => saveStudio({ ...st, presetId: cur.id });
  const msg = h('p', { class: 'st-msg', role: 'status', 'aria-live': 'polite' });
  const say = (t: string) => { msg.textContent = t; };

  // ---------- Транспорт ----------
  const playBtn = h('button', { type: 'button', class: 'st-btn st-play', 'aria-pressed': 'false' }, 'Грати') as HTMLButtonElement;
  const stopBtn = h('button', { type: 'button', class: 'st-btn' }, 'Стоп');
  const bpmNum = h('input', { type: 'text', inputmode: 'numeric', class: 'st-bpm', 'aria-label': 'Темп, BPM', value: String(st.bpm), size: 3 }) as HTMLInputElement;
  const bpmRange = h('input', { type: 'range', min: BPM_MIN, max: BPM_MAX, step: 1, value: String(st.bpm), class: 'st-range', 'aria-label': 'Темп, повзунок' }) as HTMLInputElement;
  const quick = BPM_QUICK.map((b) => h('button', { type: 'button', class: 'st-btn small', onclick: () => setBpm(b) }, String(b)));

  function setBpm(n: number): void {
    const b = clampBpm(n);
    st.bpm = b;
    engine.setBpm(b);
    bpmNum.value = String(b);
    bpmRange.value = String(b);
    quick.forEach((q) => q.setAttribute('aria-pressed', String(q.textContent === String(b))));
    save();
  }
  bpmNum.addEventListener('change', () => {
    const n = Number(bpmNum.value.trim());
    if (!Number.isFinite(n) || bpmNum.value.trim() === '') { bpmNum.value = String(st.bpm); return; }
    setBpm(n);
    announce(`Темп: ${st.bpm} BPM`);
  });
  bpmRange.addEventListener('input', () => setBpm(Number(bpmRange.value)));

  let raf = 0;
  let shown = -1;
  const paintPlay = () => {
    playBtn.textContent = engine.playing ? 'Пауза' : 'Грати';
    playBtn.setAttribute('aria-pressed', String(engine.playing));
  };
  const markStep = (s: number) => {
    if (s === shown) return;
    for (const c of cols[shown] ?? []) c.classList.remove('now');
    for (const c of cols[s] ?? []) c.classList.add('now');
    shown = s;
  };
  const loop = () => {
    if (!engine.playing) { raf = 0; return; }
    markStep(engine.currentStep());
    raf = requestAnimationFrame(loop);
  };
  const halt = () => {
    engine.stop();
    release('studio');
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    markStep(-1);
    paintPlay();
  };
  stopper = () => { if (engine.playing) halt(); };

  async function toggle(): Promise<void> {
    if (engine.playing) { halt(); return; }
    if (!audioSupported()) { say('Web Audio не підтримується в цьому браузері: сітку можна редагувати без звуку.'); return; }
    claim('studio', () => { engine.stop(); if (raf) cancelAnimationFrame(raf); raf = 0; markStep(-1); paintPlay(); });
    const ok = await engine.start();
    if (!ok) { release('studio'); say('Не вдалося запустити звук.'); return; }
    paintPlay();
    raf = requestAnimationFrame(loop);
    say(engine.state === 'suspended' ? 'Звук може бути вимкнений: перевірте гучність і перемикач «без звуку» на пристрої.' : '');
  }
  playBtn.addEventListener('click', () => void toggle());
  stopBtn.addEventListener('click', halt);

  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.repeat || !root.isConnected) return;
    const t = e.target as HTMLElement | null;
    if (t && t.closest('input, textarea, select, button, a, summary, dialog, [role=gridcell], [role=treeitem]')) return;
    e.preventDefault(); // capture: метроном (bubble) бачить defaultPrevented і не стартує
    void toggle();
  }, true);

  const transport = h('div', { class: 'st-transport' },
    h('div', { class: 'st-brand' }, h('span', { class: 'st-logo', 'aria-hidden': 'true' }, '◉'), h('h2', { id: 'h-studio' }, 'DnB Drum Studio'), h('span', { class: 'st-badge' }, 'DRUMS ONLY')),
    h('div', { class: 'st-ctl' }, playBtn, stopBtn,
      h('label', { class: 'st-bpmbox' }, bpmNum, h('span', {}, 'BPM')), bpmRange,
      h('div', { class: 'st-quick', role: 'group', 'aria-label': 'Швидкі темпи' }, ...quick)));

  // ---------- Сітка ----------
  const cols: HTMLElement[][] = Array.from({ length: 16 }, () => []);
  const cells = new Map<string, HTMLButtonElement>();
  const rows = new Map<TrackId, HTMLElement>();
  const muteBtns = new Map<TrackId, HTMLButtonElement>();
  const soloBtns = new Map<TrackId, HTMLButtonElement>();
  let activeCell: [number, number] = [0, 0];

  const cellLabel = (t: TrackId, i: number) => `${TRACK_LABEL[t]}, крок ${i + 1} (${STEP_LABELS[i]}), ${tracks[t][i] ? 'увімкнено' : 'вимкнено'}`;
  const paintCell = (t: TrackId, i: number) => {
    const c = cells.get(`${t}${i}`)!;
    c.classList.toggle('on', !!tracks[t][i]);
    c.setAttribute('aria-pressed', String(!!tracks[t][i]));
    c.setAttribute('aria-label', cellLabel(t, i));
  };
  const focusCell = (r: number, c: number) => {
    const rr = (r + TRACKS.length) % TRACKS.length;
    const cc = Math.max(0, Math.min(15, c));
    const t = TRACKS[rr];
    const el = cells.get(`${t}${cc}`)!;
    activeCell = [rr, cc];
    for (const x of cells.values()) x.tabIndex = -1;
    el.tabIndex = 0;
    el.focus();
  };

  const head = h('div', { class: 'st-row st-head', role: 'row' }, h('div', { class: 'st-lab', role: 'columnheader' }, ''), h('div', { class: 'st-ms' }));
  STEP_LABELS.forEach((l, i) => {
    const c = h('div', { class: `st-step-lab${i % 4 === 0 ? ' beat' : ''}`, role: 'columnheader' }, l);
    cols[i].push(c);
    head.append(c);
  });
  const grid = h('div', { class: 'st-grid', role: 'grid', 'aria-label': 'Секвенсор, 16 кроків' }, head);

  TRACKS.forEach((t, r) => {
    const mute = h('button', { type: 'button', class: 'st-ms-btn', 'aria-pressed': String(st.mute[t]), 'aria-label': `Mute: ${TRACK_LABEL[t]}`, onclick: () => { st.mute[t] = !st.mute[t]; mute.setAttribute('aria-pressed', String(st.mute[t])); paintMix(); save(); } }, 'M') as HTMLButtonElement;
    const solo = h('button', { type: 'button', class: 'st-ms-btn solo', 'aria-pressed': String(st.solo[t]), 'aria-label': `Solo: ${TRACK_LABEL[t]}`, onclick: () => { st.solo[t] = !st.solo[t]; solo.setAttribute('aria-pressed', String(st.solo[t])); paintMix(); save(); } }, 'S') as HTMLButtonElement;
    muteBtns.set(t, mute); soloBtns.set(t, solo);
    const row = h('div', { class: `st-row tr-${t}`, role: 'row', style: `--c:${ROW_COLOR[t]}` }, h('div', { class: 'st-lab', role: 'rowheader' }, TRACK_LABEL[t]), h('div', { class: 'st-ms' }, mute, solo));
    for (let i = 0; i < 16; i++) {
      const c = h('button', { type: 'button', role: 'gridcell', class: `st-cell${i % 4 === 0 ? ' beat' : ''}`, tabindex: r === 0 && i === 0 ? '0' : '-1' }) as HTMLButtonElement;
      c.addEventListener('click', () => {
        tracks[t][i] = tracks[t][i] ? 0 : 1;
        activeCell = [r, i];
        markDirty();
        paintCell(t, i);
        if (tracks[t][i]) void engine.preview(t);
      });
      c.addEventListener('focus', () => { activeCell = [r, i]; });
      c.addEventListener('keydown', (e) => {
        const k = e.key;
        const [ar, ac] = activeCell;
        if (k === 'ArrowRight') focusCell(ar, ac + 1);
        else if (k === 'ArrowLeft') focusCell(ar, ac - 1);
        else if (k === 'ArrowDown') focusCell(ar + 1, ac);
        else if (k === 'ArrowUp') focusCell(ar - 1, ac);
        else if (k === 'Home') focusCell(ar, 0);
        else if (k === 'End') focusCell(ar, 15);
        else return;
        e.preventDefault();
      });
      cells.set(`${t}${i}`, c);
      cols[i].push(c);
      row.append(c);
    }
    rows.set(t, row);
    grid.append(row);
  });

  function paintMix(): void {
    rows.get('ghost')!.classList.toggle('dim', !st.ghostOn);
    const anySolo = TRACKS.some((t) => st.solo[t]);
    for (const t of TRACKS) rows.get(t)!.classList.toggle('silent', anySolo ? !st.solo[t] : st.mute[t]);
  }
  const paintAll = () => { for (const t of TRACKS) for (let i = 0; i < 16; i++) paintCell(t, i); paintMix(); };

  // ---------- Інформація про пресет ----------
  const dirtyTag = h('span', { class: 'st-dirty', hidden: true }, 'змінено') as HTMLElement;
  const stickLine = h('p', { class: 'st-stick' });
  const hintLine = h('p', { class: 'st-hint' });
  const slower = h('button', { type: 'button', class: 'st-btn small', onclick: () => { setBpm(st.bpm - 5); announce(`Темп: ${st.bpm} BPM`); } }, 'Повільніше −5');
  const faster = h('button', { type: 'button', class: 'st-btn small', onclick: () => { setBpm(st.bpm + 5); announce(`Темп: ${st.bpm} BPM`); } }, 'Швидше +5');

  function markDirty(): void { dirty = true; dirtyTag.hidden = false; }
  function paintInfo(): void {
    dirtyTag.hidden = !dirty;
    stickLine.textContent = cur.sticking ? `Sticking: ${cur.sticking}` : '';
    stickLine.hidden = !cur.sticking;
    const lvl = cur.level ? `${LEVEL_LABEL[cur.level]} · ` : '';
    hintLine.textContent = cur.hint ?? `${lvl}${cur.style} · ${cur.bpm} BPM · ${cur.tags.join(', ')}`;
    userActions.hidden = !cur.id.startsWith('u:');
    toggleLabel.textContent = `${cur.category}${cur.level ? ` / ${LEVEL_LABEL[cur.level]}` : ''} / ${cur.name}`;
  }

  function loadPreset(p: Preset, say_ = true): void {
    cur = p;
    tracks = cloneTracks(p.tracks);
    dirty = false;
    setBpm(p.bpm);
    paintAll();
    paintInfo();
    save();
    if (say_) announce(`Пресет: ${p.name}, ${p.bpm} BPM`);
  }

  // ---------- Бібліотека ----------
  const toggleLabel = h('span', { class: 'st-sel-label' });
  const toggleBtn = h('button', { type: 'button', class: 'st-btn st-sel', 'aria-haspopup': 'tree', 'aria-expanded': 'false', 'aria-controls': 'st-panel' }, toggleLabel, h('span', { 'aria-hidden': 'true' }, ' ▾'));
  const search = h('input', { type: 'search', class: 'st-search', placeholder: 'Пошук…', 'aria-label': 'Пошук пресетів: назва, тег, стиль, sticking, BPM', autocomplete: 'off' }) as HTMLInputElement;
  const clearSearch = h('button', { type: 'button', class: 'st-btn small st-x', 'aria-label': 'Очистити пошук', hidden: true }, '×') as HTMLButtonElement;
  const tree = h('ul', { class: 'st-tree', role: 'tree', 'aria-label': 'Бібліотека пресетів' });
  const panel = h('div', { class: 'st-panel', id: 'st-panel', hidden: true },
    h('div', { class: 'st-panel-bar' },
      h('button', { type: 'button', class: 'st-btn small', onclick: () => { for (const n of buildTree(all(), query)) walkKeys(n).forEach((k) => expanded.add(k)); renderTree(); } }, 'Розгорнути все'),
      h('button', { type: 'button', class: 'st-btn small', onclick: () => { expanded.clear(); renderTree(); } }, 'Згорнути все')),
    tree);

  const walkKeys = (n: TreeNode): string[] => [n.key, ...n.children.flatMap(walkKeys)];
  const isOpen = (n: TreeNode) => !!query.trim() || expanded.has(n.key);

  function renderTree(): void {
    const nodes = buildTree(all(), query);
    tree.replaceChildren();
    if (!nodes.length) tree.append(h('li', { role: 'none', class: 'st-empty' }, 'Нічого не знайдено'));
    const leaf = (p: Preset): HTMLElement => {
      const b = h('button', { type: 'button', role: 'treeitem', class: 'st-leaf', 'aria-selected': String(p.id === cur.id), tabindex: '-1', 'data-key': p.id,
        onclick: () => { loadPreset(p); closePanel(true); } }, h('span', {}, p.name), h('span', { class: 'st-leaf-bpm' }, `${p.bpm}`));
      return h('li', { role: 'none' }, b);
    };
    const branch = (n: TreeNode, level: number): HTMLElement => {
      const o = isOpen(n);
      const b = h('button', { type: 'button', role: 'treeitem', class: 'st-node', 'aria-expanded': String(o), 'aria-level': String(level), tabindex: '-1', 'data-key': n.key,
        onclick: () => { if (expanded.has(n.key)) expanded.delete(n.key); else expanded.add(n.key); treeFocusKey = n.key; renderTree(); } },
        h('span', { 'aria-hidden': 'true', class: 'st-caret' }, o ? '▾' : '▸'), h('span', {}, n.label), h('span', { class: 'st-count' }, `${countNode(n)}`));
      const li = h('li', { role: 'none' }, b);
      if (o) li.append(h('ul', { role: 'group' }, ...n.children.map((c) => branch(c, level + 1)), ...n.presets.map(leaf)));
      return li;
    };
    for (const n of nodes) tree.append(branch(n, 1));
    const target = (treeFocusKey && tree.querySelector<HTMLElement>(`[data-key="${CSS.escape(treeFocusKey)}"]`)) || tree.querySelector<HTMLElement>('[aria-selected=true]') || tree.querySelector<HTMLElement>('[role=treeitem]');
    if (target) target.tabIndex = 0;
    if (treeFocusKey && open) { (tree.querySelector<HTMLElement>(`[data-key="${CSS.escape(treeFocusKey)}"]`))?.focus(); }
  }

  tree.addEventListener('keydown', (e) => {
    const items = [...tree.querySelectorAll<HTMLElement>('[role=treeitem]')];
    const el = (e.target as HTMLElement).closest<HTMLElement>('[role=treeitem]');
    if (!el) return;
    const i = items.indexOf(el);
    const go = (n: number) => { const t = items[Math.max(0, Math.min(items.length - 1, n))]; items.forEach((x) => { x.tabIndex = -1; }); t.tabIndex = 0; t.focus(); treeFocusKey = t.dataset.key ?? ''; };
    const isNode = el.classList.contains('st-node');
    const key = el.dataset.key ?? '';
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(items.length - 1);
    else if (e.key === 'ArrowRight' && isNode && el.getAttribute('aria-expanded') === 'false') { expanded.add(key); treeFocusKey = key; renderTree(); }
    else if (e.key === 'ArrowRight' && isNode) go(i + 1);
    else if (e.key === 'ArrowLeft' && isNode && el.getAttribute('aria-expanded') === 'true' && !query.trim()) { expanded.delete(key); treeFocusKey = key; renderTree(); }
    else if (e.key === 'ArrowLeft') {
      const lvl = Number(el.getAttribute('aria-level') ?? 2);
      for (let j = i - 1; j >= 0; j--) if (items[j].classList.contains('st-node') && Number(items[j].getAttribute('aria-level')) < (isNode ? lvl : 99)) { go(j); break; }
    } else return;
    e.preventDefault();
  });

  function openPanel(): void { open = true; panel.hidden = false; toggleBtn.setAttribute('aria-expanded', 'true'); renderTree(); }
  function closePanel(focus: boolean): void { open = false; panel.hidden = true; toggleBtn.setAttribute('aria-expanded', 'false'); treeFocusKey = ''; if (focus) toggleBtn.focus(); }
  toggleBtn.addEventListener('click', () => { if (open) closePanel(false); else { treeFocusKey = ''; openPanel(); } });
  root.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); closePanel(true); } });
  search.addEventListener('input', () => {
    query = search.value;
    clearSearch.hidden = !query;
    treeFocusKey = '';
    if (!open) openPanel(); else renderTree();
  });
  search.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && open) { e.preventDefault(); tree.querySelector<HTMLElement>('[role=treeitem]')?.focus(); }
  });
  clearSearch.addEventListener('click', () => { search.value = ''; query = ''; clearSearch.hidden = true; renderTree(); search.focus(); });

  const step = (d: number) => {
    const order = flatOrder(all());
    const i = order.findIndex((p) => p.id === cur.id);
    loadPreset(order[(i + d + order.length) % order.length]);
    if (open) renderTree();
  };
  const prev = h('button', { type: 'button', class: 'st-btn', onclick: () => step(-1) }, '← Попередній');
  const next = h('button', { type: 'button', class: 'st-btn', onclick: () => step(1) }, 'Далі →');

  const ghostBtn = h('button', { type: 'button', class: 'st-btn', 'aria-pressed': String(st.ghostOn) }) as HTMLButtonElement;
  const paintGhost = () => { ghostBtn.textContent = `Гост-ноти: ${st.ghostOn ? 'УВІМК' : 'ВИМК'}`; ghostBtn.setAttribute('aria-pressed', String(st.ghostOn)); paintMix(); };
  ghostBtn.addEventListener('click', () => { st.ghostOn = !st.ghostOn; paintGhost(); save(); announce(`Гост-ноти: ${st.ghostOn ? 'увімкнено' : 'вимкнено'}`); });
  const clearBtn = h('button', { type: 'button', class: 'st-btn', onclick: () => { tracks = emptyTracks(); markDirty(); paintAll(); announce('Сітку очищено'); } }, 'Очистити сітку');

  const lib = h('div', { class: 'st-lib' },
    h('div', { class: 'st-libbar' },
      h('div', { class: 'st-selwrap' }, toggleBtn, panel),
      h('div', { class: 'st-searchwrap' }, search, clearSearch)),
    h('div', { class: 'st-actions' }, prev, next, ghostBtn, clearBtn, dirtyTag));

  // ---------- Власні пресети та дані ----------
  const nameIn = h('input', { type: 'text', maxlength: '60', required: true, id: 'st-name' }) as HTMLInputElement;
  const tagsIn = h('input', { type: 'text', id: 'st-tags', placeholder: 'через кому' }) as HTMLInputElement;
  const stickIn = h('input', { type: 'text', maxlength: '60', id: 'st-stick', placeholder: 'R L R R L R L L' }) as HTMLInputElement;
  const levelIn = h('select', { id: 'st-level' }, h('option', { value: '' }, 'Без рівня'),
    ...(['beginner', 'intermediate', 'advanced'] as Level[]).map((l) => h('option', { value: l }, LEVEL_LABEL[l]))) as HTMLSelectElement;
  const saveForm = h('form', { class: 'st-form' },
    h('label', { for: 'st-name' }, 'Назва'), nameIn, h('label', { for: 'st-tags' }, 'Теги'), tagsIn,
    h('label', { for: 'st-stick' }, 'Sticking'), stickIn, h('label', { for: 'st-level' }, 'Рівень'), levelIn,
    h('button', { type: 'submit', class: 'st-btn' }, 'Зберегти'));
  saveForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = nameIn.value.trim().slice(0, 60);
    if (!name) { say('Вкажіть назву.'); return; }
    const p: Preset = {
      id: newUserId(), name, category: USER_CATEGORY, level: (levelIn.value || null) as Level | null, style: 'Custom', bpm: st.bpm,
      tags: tagsIn.value.split(',').map((x) => x.trim().slice(0, 30)).filter(Boolean).slice(0, 10),
      ...(stickIn.value.trim() ? { sticking: stickIn.value.trim().slice(0, 60) } : {}), tracks: cloneTracks(tracks),
    };
    if (!addUserPreset(p)) { say('Досягнуто ліміт власних пресетів (200).'); return; }
    expanded.add(USER_CATEGORY);
    loadPreset(p);
    saveForm.reset();
    say(`Пресет «${p.name}» збережено.`);
    if (!isStorageOk()) say('Збереження недоступне: пресет зникне після закриття сторінки.');
  });
  const saveBox = h('details', { class: 'st-details' }, h('summary', {}, 'Зберегти як…'), saveForm);

  const renameBtn = h('button', { type: 'button', class: 'st-btn small', onclick: () => {
    const n = prompt('Нова назва пресета', cur.name);
    if (n && n.trim()) { renameUserPreset(cur.id, n); paintInfo(); if (open) renderTree(); announce('Пресет перейменовано'); }
  } }, 'Перейменувати');
  const delBtn = h('button', { type: 'button', class: 'st-btn small danger', onclick: () => {
    if (!confirm(`Видалити пресет «${cur.name}»?`)) return;
    deleteUserPreset(cur.id);
    loadPreset(BUILTIN[0]);
    if (open) renderTree();
    announce('Пресет видалено');
  } }, 'Видалити');
  const userActions = h('div', { class: 'st-user', hidden: true }, renameBtn, delBtn);

  const fileIn = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, 'aria-label': 'Файл пресетів' }) as HTMLInputElement;
  fileIn.addEventListener('change', async () => {
    const f = fileIn.files?.[0];
    fileIn.value = '';
    if (!f) return;
    try {
      if (f.size > 1024 * 1024) throw new Error('Файл більший за 1 МБ.');
      const plan = parseImport(await f.text(), f.size);
      if (!plan.fresh.length) { say(`Нових пресетів немає (пропущено: ${plan.skipped}).`); return; }
      if (!confirm(`Імпортувати нових пресетів: ${plan.fresh.length}? Пропущено: ${plan.skipped}.`)) return;
      const n = applyImport(plan);
      expanded.add(USER_CATEGORY);
      if (open) renderTree();
      say(`Імпортовано пресетів: ${n}.`);
    } catch (err) {
      say(`Імпорт не вдався: ${(err as Error).message} Дані не змінено.`);
    }
  });
  const exportBtn = h('button', { type: 'button', class: 'st-btn small', onclick: () => {
    const blob = new Blob([exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: exportFileName() });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say('Пресети експортовано.');
  } }, 'Експорт пресетів');
  const importBtn = h('button', { type: 'button', class: 'st-btn small', onclick: () => fileIn.click() }, 'Імпорт пресетів');
  const eraseBtn = h('button', { type: 'button', class: 'st-btn small danger', onclick: () => {
    if (!confirm('Стерти дані студії (власні пресети й налаштування)? Журнал практики не буде змінено.')) return;
    halt();
    eraseStudio();
    resetUserCache();
    Object.assign(st, defaults());
    ghostBtn.setAttribute('aria-pressed', 'true');
    for (const t of TRACKS) { muteBtns.get(t)!.setAttribute('aria-pressed', 'false'); soloBtns.get(t)!.setAttribute('aria-pressed', 'false'); }
    cur = BUILTIN[0];
    loadPreset(cur, false);
    setBpm(st.bpm);
    paintGhost();
    if (open) renderTree();
    say('Дані студії стерто.');
  } }, 'Стерти дані студії');
  const dataBox = h('details', { class: 'st-details' }, h('summary', {}, 'Дані студії'),
    h('div', { class: 'st-data' }, exportBtn, importBtn, eraseBtn, fileIn));

  // ---------- Збірка ----------
  root.append(
    transport,
    h('div', { class: 'st-body' },
      lib, stickLine,
      h('div', { class: 'st-scroll', tabindex: '-1' }, grid),
      hintLine,
      h('div', { class: 'st-trainer' }, h('span', { class: 'st-trainer-lab' }, 'Тренування:'), slower, faster),
      userActions, saveBox, dataBox, msg));
  if (!audioSupported()) say('Web Audio не підтримується в цьому браузері: сітку можна редагувати без звуку.');
  else if (!isStorageOk()) say('Збереження недоступне: налаштування студії зникнуть після закриття сторінки.');
  paintGhost();
  paintAll();
  paintInfo();
  setBpm(st.bpm);
  document.addEventListener('click', (e) => { if (open && !(e.target as HTMLElement).closest('.st-selwrap')) closePanel(false); });
  return root;
}
