import { h } from '../dom';
import { book } from '../content';
import { pageHref, pages } from '../router';
import { claim } from '../audio/arbiter';
import { getMetroBpm, getMetroSettings, saveMetroBpm, saveMetroSettings, storageOk } from '../state';
import { applyTheme, cycleTheme, getTheme, THEME_LABEL } from '../theme';
import { Metronome, metronomeSupported, tapTempo } from '../metronome';
import { BPM_MAX, BPM_MIN, clampBpm, defaultAccents, sanitizeMetro, type Level, type MetroSettings, type Timbre } from '../validate';
import { nextId } from '../dom';
import { printButton } from './printbook';

export function header(burger: HTMLElement): HTMLElement {
  const btn = h('button', { type: 'button', class: 'btn small theme-btn', 'aria-label': 'Змінити тему' });
  const paint = () => { btn.textContent = `Тема: ${THEME_LABEL[getTheme()]}`; };
  btn.addEventListener('click', () => { cycleTheme(); paint(); });
  applyTheme(getTheme());
  paint();
  return h('header', { class: 'top' },
    h('div', { class: 'top-row' }, burger, h('a', { href: pageHref(pages[0].id), class: 'brand' }, book.title), printButton(), btn));
}

export function banner(): HTMLElement {
  const box = h('div', { class: 'banner', role: 'status', 'aria-live': 'polite' });
  if (!storageOk) {
    box.append(h('span', {}, 'Збереження недоступне: дані зникнуть після закриття сторінки'),
      h('button', { type: 'button', class: 'btn small', onclick: () => box.remove() }, 'Закрити'));
  }
  return box;
}

const LEVEL_NAME = ['без звуку', 'тихо', 'звичайно', 'акцент'];
const LEVEL_GLYPH = ['✕', '▫', '▪', '▲'];
const SUB_NAME: Record<number, string> = { 1: 'Чверті', 2: 'Вісімки', 3: 'Тріолі', 4: 'Шістнадцяті', 5: 'Квінтолі', 6: 'Секстолі' };
const TIMBRE_NAME: Record<Timbre, string> = { click: 'Клік', wood: 'Дерево', horn: 'Ріг', hat: 'Хай-хет' };
const PRESETS: { name: string; beats: number; sub: number; accents: Level[] }[] = [
  { name: 'Рок 4/4', beats: 4, sub: 2, accents: [3, 1, 2, 1] },
  { name: 'Вальс 3/4', beats: 3, sub: 1, accents: [3, 2, 2] },
  { name: '6/8', beats: 6, sub: 1, accents: [3, 1, 1, 2, 1, 1] },
  { name: '7/8 (2+2+3)', beats: 7, sub: 1, accents: [3, 1, 2, 1, 3, 1, 1] },
  { name: '12/8 (блюз)', beats: 12, sub: 1, accents: [3, 1, 1, 2, 1, 1, 2, 1, 1, 2, 1, 1] },
];

export function metronomeBar(): HTMLElement {
  const m = new Metronome();
  m.setBpm(getMetroBpm());
  let cfg: MetroSettings = getMetroSettings();
  m.configure(cfg);
  const num = h('input', { type: 'number', id: 'bpm-num', min: BPM_MIN, max: BPM_MAX, value: m.bpm, inputmode: 'numeric' }) as HTMLInputElement;
  const range = h('input', { type: 'range', id: 'bpm-range', min: BPM_MIN, max: BPM_MAX, value: m.bpm, 'aria-label': 'Темп, BPM' }) as HTMLInputElement;
  const pulse = h('span', { class: 'pulse', 'aria-hidden': 'true' });
  const go = h('button', { type: 'button', class: 'btn primary', 'aria-pressed': 'false' }, 'Старт') as HTMLButtonElement;
  const live = h('span', { class: 'sr-only', 'aria-live': 'polite' });
  let taps: number[] = [];
  let saveTimer: number | undefined;
  const save = () => { window.clearTimeout(saveTimer); saveMetroBpm(m.bpm); };
  const announce = (t: string) => { live.textContent = t; };

  const set = (n: number) => {
    const v = m.setBpm(Number.isFinite(n) ? n : m.bpm);
    num.value = String(v);
    range.value = String(v);
  };
  num.addEventListener('change', () => { set(clampBpm(num.valueAsNumber)); save(); });
  range.addEventListener('input', () => {
    set(range.valueAsNumber);
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(save, 300);
  });
  range.addEventListener('change', save);
  const step = (d: number, label: string, aria: string) =>
    h('button', { type: 'button', class: 'btn icon', 'aria-label': aria, onclick: () => { set(m.bpm + d); save(); } }, label);

  const tap = h('button', { type: 'button', class: 'btn', 'aria-label': 'Задати темп тапами' }, 'Тап');
  tap.addEventListener('click', () => {
    const r = tapTempo(taps, performance.now());
    taps = r.times;
    if (r.bpm === null) return;
    set(r.bpm);
    save();
    announce(`Темп: ${m.bpm} BPM`);
  });

  // --- розширені налаштування ---
  const commit = () => { m.configure(cfg); saveMetroSettings(cfg); };
  const field = (label: string, control: HTMLElement, id: string) => {
    control.id = id;
    return h('div', { class: 'mfield' }, h('label', { for: id }, label), control);
  };
  const opt = (v: string | number, t: string, sel: boolean) => h('option', { value: v, selected: sel }, t);
  const numIn = (id: string, label: string, min: number, max: number, val: number, on: (n: number) => void) => {
    const i = h('input', { type: 'number', min, max, value: val, inputmode: 'numeric' }) as HTMLInputElement;
    i.addEventListener('change', () => {
      const n = Math.min(max, Math.max(min, Math.round(i.valueAsNumber)));
      if (Number.isFinite(n)) { i.value = String(n); on(n); commit(); } else i.value = String(val);
    });
    return field(label, i, id);
  };
  const volIn = (id: string, label: string, val: number, on: (n: number) => void) => {
    const i = h('input', { type: 'range', min: 0, max: 100, value: Math.round(val * 100) }) as HTMLInputElement;
    i.addEventListener('input', () => { on(i.valueAsNumber / 100); commit(); });
    return field(label, i, id);
  };
  const check = (id: string, label: string, val: boolean, on: (b: boolean) => void) => {
    const i = h('input', { type: 'checkbox', id, checked: val }) as HTMLInputElement;
    i.checked = val;
    i.addEventListener('change', () => { on(i.checked); commit(); });
    return h('div', { class: 'mfield check' }, i, h('label', { for: id }, label));
  };

  const accRow = h('div', { class: 'acc-row', role: 'group', 'aria-label': 'Акценти по ударах' });
  const dots: HTMLButtonElement[] = [];
  const accLabel = (i: number) => `Удар ${i + 1}: ${LEVEL_NAME[cfg.accents[i]]}`;
  const paintAcc = (i: number) => {
    const b = dots[i];
    b.dataset.level = String(cfg.accents[i]);
    b.setAttribute('aria-label', accLabel(i));
    b.replaceChildren(h('span', { class: 'n' }, String(i + 1)), h('span', { class: 'g', 'aria-hidden': 'true' }, LEVEL_GLYPH[cfg.accents[i]]));
  };
  const buildAcc = () => {
    dots.length = 0;
    accRow.replaceChildren();
    cfg.accents.forEach((_, i) => {
      const b = h('button', { type: 'button', class: 'btn acc' }) as HTMLButtonElement;
      b.addEventListener('click', () => {
        cfg.accents[i] = ((cfg.accents[i] + 3) % 4) as Level; // акцент → звичайно → тихо → без звуку → акцент
        paintAcc(i);
        commit();
        announce(accLabel(i));
      });
      dots.push(b);
      accRow.append(b);
      paintAcc(i);
    });
  };
  const beatsIn = h('input', { type: 'number', min: 1, max: 12, value: cfg.beats, inputmode: 'numeric' }) as HTMLInputElement;
  const subSel = h('select', {}, ...Object.entries(SUB_NAME).map(([k, v]) => opt(k, v, Number(k) === cfg.sub))) as HTMLSelectElement;
  const timbreSel = h('select', {}, ...(Object.keys(TIMBRE_NAME) as Timbre[]).map((k) => opt(k, TIMBRE_NAME[k], k === cfg.timbre))) as HTMLSelectElement;
  const presetSel = h('select', {}, opt('', 'Оберіть…', true), ...PRESETS.map((p, i) => opt(i, p.name, false))) as HTMLSelectElement;
  const setBeats = (n: number) => {
    cfg.beats = n;
    cfg.accents = defaultAccents(n).map((d, i) => cfg.accents[i] ?? d);
    beatsIn.value = String(n);
    buildAcc();
    announce(`Розмір: ${n} ударів`);
  };
  beatsIn.addEventListener('change', () => {
    const n = Math.min(12, Math.max(1, Math.round(beatsIn.valueAsNumber)));
    if (Number.isFinite(n)) { setBeats(n); commit(); } else beatsIn.value = String(cfg.beats);
  });
  subSel.addEventListener('change', () => { cfg.sub = Number(subSel.value); commit(); announce(`Поділ: ${SUB_NAME[cfg.sub]}`); });
  timbreSel.addEventListener('change', () => { cfg.timbre = timbreSel.value as Timbre; commit(); });
  presetSel.addEventListener('change', () => {
    const p = PRESETS[Number(presetSel.value)];
    presetSel.value = '';
    if (!p) return;
    cfg = sanitizeMetro({ ...cfg, beats: p.beats, sub: p.sub, accents: p.accents });
    beatsIn.value = String(cfg.beats);
    subSel.value = String(cfg.sub);
    buildAcc();
    commit();
    announce(`Пресет: ${p.name}`);
  });
  buildAcc();

  const tr = cfg.trainer;
  const trainer = h('fieldset', { class: 'mgroup' }, h('legend', {}, 'Тренажер темпу'),
    check(nextId('m'), 'Поступове прискорення', tr.speedOn, (b) => { cfg.trainer.speedOn = b; }),
    numIn(nextId('m'), 'Додавати BPM', 1, 50, tr.step, (n) => { cfg.trainer.step = n; }),
    numIn(nextId('m'), 'Кожні N тактів', 1, 32, tr.every, (n) => { cfg.trainer.every = n; }),
    numIn(nextId('m'), 'До темпу, BPM', BPM_MIN, BPM_MAX, tr.target, (n) => { cfg.trainer.target = n; }),
    check(nextId('m'), 'Тиха пауза', tr.silentOn, (b) => { cfg.trainer.silentOn = b; }),
    numIn(nextId('m'), 'Тактів звучить', 1, 16, tr.play, (n) => { cfg.trainer.play = n; }),
    numIn(nextId('m'), 'Тактів тиші', 1, 16, tr.mute, (n) => { cfg.trainer.mute = n; }));

  const panelId = nextId('metro-more');
  const panel = h('div', { class: 'metro-more', id: panelId, hidden: true },
    h('div', { class: 'mgrid' },
      field('Пресет', presetSel, nextId('m')),
      field('Ударів у такті (розмір)', beatsIn, nextId('m')),
      field('Поділ долі', subSel, nextId('m')),
      field('Тембр', timbreSel, nextId('m')),
      volIn(nextId('m'), 'Гучність', cfg.volume, (n) => { cfg.volume = n; }),
      volIn(nextId('m'), 'Гучність поділів', cfg.subVolume, (n) => { cfg.subVolume = n; })),
    h('p', { class: 'mhint' }, 'Акценти: натисніть удар, щоб змінити рівень (▲ акцент, ▪ звичайно, ▫ тихо, ✕ без звуку).'),
    accRow, trainer);
  const more = h('button', { type: 'button', class: 'btn', 'aria-expanded': 'false', 'aria-controls': panelId }, 'Налаштування') as HTMLButtonElement;
  more.addEventListener('click', () => {
    const open = more.getAttribute('aria-expanded') !== 'true';
    more.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
  });

  // Інші розділи просять виставити темп: window.dispatchEvent(new CustomEvent('drum:set-bpm', { detail: 84 })).
  window.addEventListener('drum:set-bpm', (e) => {
    const n = Number((e as CustomEvent).detail);
    if (!Number.isFinite(n)) return;
    set(clampBpm(n));
    save();
    announce(`Темп: ${m.bpm} BPM`);
    num.focus();
  });

  m.onTempo = (b) => { set(b); save(); announce(`Темп: ${b} BPM`); };

  const render = () => {
    go.textContent = m.running ? 'Стоп' : 'Старт';
    go.setAttribute('aria-pressed', String(m.running));
    go.setAttribute('aria-label', m.running ? 'Зупинити метроном' : 'Запустити метроном');
  };
  const clearCur = () => dots.forEach((d) => d.classList.remove('cur'));
  const stop = () => { m.stop(); clearCur(); render(); };
  go.addEventListener('click', async () => {
    if (m.running) { stop(); return; }
    claim('metro', stop);
    await m.start();
    render();
  });
  render();
  m.onBeat = (b) => {
    if (b.sub === 0) {
      clearCur();
      dots[b.beat]?.classList.add('cur');
      pulse.classList.toggle('silent', b.silent);
      pulse.classList.remove('on');
      void pulse.offsetWidth;
      pulse.classList.add('on');
    }
  };
  // Гарячі клавіші: Пробіл — старт/стоп, ←/→ — темп ±1 (Shift — ±10).
  let announceTimer: number | undefined;
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !metronomeSupported) return;
    const isSpace = e.key === ' ' || e.code === 'Space';
    const isArrow = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
    if (!isSpace && !isArrow) return;
    const t = e.target as Element | null;
    if (t?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="tab"], [role="slider"], [role="radio"]')) return;
    if (isSpace && t?.closest('button, a, summary, [role="button"], [role="tab"]')) return;
    if (document.querySelector('dialog[open], .menu-overlay:not([hidden])')) return;
    if (isSpace) {
      e.preventDefault();
      if (!e.repeat) go.click();
      return;
    }
    e.preventDefault();
    set(m.bpm + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1));
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(save, 300);
    window.clearTimeout(announceTimer);
    announceTimer = window.setTimeout(() => announce(`Темп: ${m.bpm} BPM`), 400);
  });
  go.setAttribute('aria-keyshortcuts', 'Space');
  num.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight');
  range.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight');
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

  if (!metronomeSupported) {
    go.disabled = true;
    go.textContent = 'Недоступно';
    go.setAttribute('aria-label', 'Метроном недоступний');
  }
  return h('aside', { class: 'metro', 'aria-label': 'Метроном' },
    h('label', { for: 'bpm-num' }, 'BPM'),
    step(-1, '−', 'Зменшити темп'), num, step(1, '+', 'Збільшити темп'),
    range, pulse, tap, go, more, live,
    h('small', { class: 'mhint keys' }, 'Пробіл — старт/стоп, ←/→ — темп ±1, Shift+←/→ — ±10'),
    panel,
    metronomeSupported ? null : h('span', { class: 'err' }, 'Web Audio не підтримується'));
}
