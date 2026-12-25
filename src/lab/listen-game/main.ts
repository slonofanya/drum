import './style.css';
import { BUILTIN, BPM_MIN, BPM_MAX, clampBpm, type Preset } from '../../studio/presets';
import { getUserPresets } from '../../studio/userPresets';
import { LANE_COLOR, LANE_LABEL } from './audio/detector';
import { checkSupport, MIC_MESSAGES } from './audio/mic';
import { presetUsable, staffSupported } from './game/chart';
import { presetPicker } from './ui/picker';
import { summaryText, TREND_TEXT, type Summary } from './game/summary';
import { calibrationScreen } from './calibration';
import { startSession, type SessionOpts, type SessionResult, type ViewMode } from './session';
import { DIFF, store, type Difficulty } from './storage';
import { h, sgn } from './ui/dom';
import { initSync } from '../../sync';
import { onRemote } from '../../sync/signal';

const root = document.getElementById('app')!;
let dispose: (() => void) | null = null;
const go = (d: (() => void) | null): void => { dispose?.(); dispose = d; };

const sel = { presetId: BUILTIN[0].id, bpm: BUILTIN[0].bpm, bars: store.loop(), tempoPct: store.tempoPct(), view: store.view(), backing: false, headphones: false };
const allPresets = (): Preset[] => [...BUILTIN, ...getUserPresets()];
const findPreset = (id: string): Preset => allPresets().find((p) => p.id === id) ?? BUILTIN[0];
sel.bpm = findPreset(sel.presetId).bpm;

function intro(alert?: { title: string; text: string }): void {
  go(null);
  const sup = checkSupport();
  const bpmNum = h('input', { class: 'lg-num', type: 'number', min: BPM_MIN, max: BPM_MAX, value: String(sel.bpm), 'aria-label': 'BPM' });
  const bpmRange = h('input', { type: 'range', min: BPM_MIN, max: BPM_MAX, value: String(sel.bpm), 'aria-label': 'BPM' });
  const setBpm = (n: number): void => { sel.bpm = clampBpm(n); bpmNum.value = bpmRange.value = String(sel.bpm); eff(); };
  bpmNum.oninput = () => { if (bpmNum.value !== '') { sel.bpm = clampBpm(Number(bpmNum.value)); bpmRange.value = String(sel.bpm); eff(); } };
  bpmNum.onchange = () => setBpm(Number(bpmNum.value));
  bpmRange.oninput = () => setBpm(Number(bpmRange.value));
  const own = h('button', { class: 'lg-btn', type: 'button', onclick: () => setBpm(findPreset(sel.presetId).bpm) }, '');
  const effTxt = h('p', { class: 'mut' });
  const pctLab = h('span', {});
  const pct = h('input', { type: 'range', min: 50, max: 100, step: 5, value: String(sel.tempoPct), 'aria-label': 'Повільне тренування, % темпу' });
  const eff = (): void => { pctLab.textContent = `${sel.tempoPct}%`; effTxt.textContent = `Фактичний темп: ${Math.round((sel.bpm * sel.tempoPct) / 100)} BPM (допуски в мс не змінюються)`; };
  pct.oninput = () => { sel.tempoPct = Number(pct.value); store.setTempoPct(sel.tempoPct); eff(); };
  const info = h('p', { class: 'mut' });
  const staffNote = h('p', { class: 'mut' });
  const refresh = (): void => {
    const p = findPreset(sel.presetId);
    own.textContent = `Темп пресета: ${p.bpm}`;
    const bad = presetUsable(p);
    const meta = store.bestMeta(p.id, store.difficulty());
    info.textContent = bad ?? `Найкраще (${DIFF[store.difficulty()].label}): ${store.best(p.id, store.difficulty())}${meta ? ` · ${meta.grade} · ${meta.acc}%` : ''}`;
    info.className = bad ? 'lg-bad' : 'mut';
    playBtn.disabled = demoBtn.disabled = watchBtn.disabled = !!bad;
    const sb = staffSupported(p);
    staffNote.textContent = sb ?? '';
    viewBtns.forEach(([v, b]) => { b.disabled = v === 'staff' && !!sb; b.setAttribute('aria-pressed', String((sb ? 'highway' : sel.view) === v)); });
  };
  const picker = presetPicker(allPresets, () => sel.presetId, (p) => { sel.presetId = p.id; setBpm(p.bpm); refresh(); });

  const seg = h('div', { class: 'lg-seg', role: 'group', 'aria-label': 'Складність' });
  (Object.keys(DIFF) as Difficulty[]).forEach((d) => {
    const b = h('button', { class: 'lg-btn', type: 'button', 'aria-pressed': String(store.difficulty() === d), onclick: () => {
      store.setDifficulty(d);
      seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      refresh();
    } }, `${DIFF[d].label} ±${DIFF[d].tol} мс`);
    seg.append(b);
  });
  const viewSeg = h('div', { class: 'lg-seg2', role: 'group', 'aria-label': 'Вигляд' });
  const viewBtns = ([['highway', 'Хайвей'], ['staff', 'Нотний стан']] as const).map(([v, label]): [ViewMode, HTMLButtonElement] => {
    const b = h('button', { class: 'lg-btn', type: 'button', onclick: () => { sel.view = v; store.setView(v); refresh(); } }, label);
    viewSeg.append(b);
    return [v, b];
  });
  const loopSeg = h('div', { class: 'lg-seg4', role: 'group', 'aria-label': 'Повторювати тактів' });
  [1, 2, 4, 8].forEach((n) => {
    const b = h('button', { class: 'lg-btn', type: 'button', 'aria-pressed': String(sel.bars === n), onclick: () => {
      sel.bars = n; store.setLoop(n);
      loopSeg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    } }, `${n}`);
    loopSeg.append(b);
  });
  const chk = (label: string, key: 'backing' | 'headphones'): HTMLElement =>
    h('label', { class: 'lg-chk' }, h('input', { type: 'checkbox', checked: sel[key], onchange: (e: Event) => { sel[key] = (e.target as HTMLInputElement).checked; } }), label);
  const vib = h('label', { class: 'lg-chk' }, h('input', { type: 'checkbox', checked: store.haptics(), onchange: (e: Event) => store.setHaptics((e.target as HTMLInputElement).checked) }), 'Вібрація (телефон)');

  const run = (demo: boolean, mode: 'play' | 'watch'): void => {
    const o: SessionOpts = { preset: findPreset(sel.presetId), bpm: sel.bpm, tempoPct: sel.tempoPct, diff: store.difficulty(), bars: sel.bars, demo, backing: sel.backing, headphones: sel.headphones, mode, view: sel.view, haptics: store.haptics() };
    if (!demo && mode === 'play' && !sup && store.latency() === null) { calib(false, () => play(o)); return; }
    play(o);
  };
  const playBtn = h('button', { class: 'lg-btn primary', type: 'button', onclick: () => run(false, 'play') }, 'Грати');
  const watchBtn = h('button', { class: 'lg-btn', type: 'button', onclick: () => run(false, 'watch') }, 'Дивитись');
  const demoBtn = h('button', { class: 'lg-btn warn', type: 'button', onclick: () => run(true, 'play') }, 'Демо');

  const lat = store.latency();
  root.replaceChildren(h('div', { class: 'lg-screen lg-intro' },
    h('div', { class: 'lg-head' }, h('h1', {}, 'Слухай · Гра'), h('span', { class: 'lg-badge' }, 'PoC · D')),
    h('p', { class: 'mut' }, 'Барабани падають по трьох смугах (або йдуть по нотному стану) — вдаряйте в момент удару. Мікрофон лише слухає: звук не записується і нікуди не надсилається. Без мікрофона: клавіші K S H або тап по смугах.'),
    sup && h('div', { class: 'lg-alert err', role: 'alert' }, h('b', {}, MIC_MESSAGES[sup.kind].title), MIC_MESSAGES[sup.kind].text),
    alert && h('div', { class: 'lg-alert err', role: 'alert' }, h('b', {}, alert.title), alert.text),
    h('div', { class: 'lg-card' },
      h('div', { class: 'lg-f' }, 'Пресет зі Студії'), picker, info,
      h('div', { class: 'lg-f' }, 'Вигляд'), viewSeg, staffNote,
      h('div', { class: 'lg-row' }, h('label', { class: 'lg-f grow' }, 'BPM', bpmNum), own), bpmRange,
      h('div', { class: 'lg-f' }, h('span', {}, 'Повільне тренування: '), pctLab), pct, effTxt,
      h('div', { class: 'lg-f' }, 'Складність (допуск)'), seg,
      h('div', { class: 'lg-f' }, 'Повторювати тактів'), loopSeg,
      chk('Бекінг-барабани з динаміка (за замовчуванням лише клік)', 'backing'),
      chk('Я в навушниках — не глушити ехо власного кліку', 'headphones'),
      vib,
      h('p', { class: 'mut' }, 'Без навушників удари в ~30 мс після нашого кліку/бекінгу ігноруються (щоб динамік не «грав сам»); це може приховати вашу гру точно на долю. Навушники — найкращий варіант.'),
    ),
    h('div', { class: 'lg-row' }, playBtn, watchBtn, demoBtn,
      h('button', { class: 'lg-btn', type: 'button', onclick: () => calib(false, intro) }, 'Калібрування'),
      h('button', { class: 'lg-btn', type: 'button', onclick: () => calib(true, intro) }, 'Калібрування (демо)')),
    h('p', { class: 'mut' }, lat === null ? 'Калібрування ще не проходили.' : `Затримка ${lat} мс · чутливість ${Math.round(store.sensitivity() * 100)}%`),
    h('div', { class: 'lg-row' }, h('button', { class: 'lg-btn', type: 'button', onclick: () => {
      if (!confirm('Стерти дані гри? Рекорди й налаштування буде стерто на всіх пристроях, що синхронізуються з базою, калібрування — на цьому.')) return;
      store.clearAll(); sel.bars = 4; sel.tempoPct = 100; sel.view = 'highway'; intro();
    } }, 'Стерти дані')),
  ));
  eff();
  refresh();
}

function calib(demo: boolean, next: () => void): void {
  go(calibrationScreen(root, demo, () => { dispose = null; next(); }));
}

function play(o: SessionOpts): void {
  go(null);
  const s = startSession(root, o, (title, text) => intro({ title, text }));
  dispose = () => s.stop();
  void s.result.then((r) => {
    dispose = null;
    if (r) summary(o, r);
    else if (root.querySelector('.lg-game')) intro();
  });
}

function summary(o: SessionOpts, r: SessionResult): void {
  const s: Summary = r.summary;
  const c = s.counts;
  const stat = (v: string, l: string): HTMLElement => h('div', { class: 'lg-stat' }, h('b', {}, v), h('span', {}, l));
  const text = summaryText(s, o.preset.name, Math.round((o.bpm * o.tempoPct) / 100), DIFF[o.diff].label);
  const copy = h('button', { class: 'lg-btn', type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(text); copy.textContent = 'Скопійовано'; } catch { copy.textContent = 'Не вдалося'; }
  } }, 'Копіювати підсумок');
  root.replaceChildren(h('div', { class: 'lg-screen' },
    h('div', { class: 'lg-head' }, h('h1', {}, 'Підсумок'), o.demo && h('span', { class: 'lg-badge' }, 'ДЕМО')),
    h('p', { class: 'mut' }, `${o.preset.name} · ${Math.round((o.bpm * o.tempoPct) / 100)} BPM (${o.tempoPct}%) · ${DIFF[o.diff].label} · ${o.bars} т.`),
    h('div', { class: `lg-grade g-${s.grade}`, 'aria-label': `Оцінка ${s.grade}` }, s.grade),
    r.newBest && h('div', { class: 'lg-alert' }, h('b', {}, 'Новий рекорд!'), `${s.score} очок`),
    h('div', { class: 'lg-big' },
      stat(`${s.hitPct.toFixed(0)}%`, 'влучань (PERFECT+GOOD)'),
      stat(String(s.score), `рахунок${o.demo ? '' : ` · рекорд ${r.best}`}`),
      stat(`${sgn(s.mean)} мс`, 'середнє відхилення'),
      stat(`${s.std.toFixed(0)} мс`, 'стабільність (σ)'),
      stat(String(s.maxCombo), 'макс. комбо'),
      stat(TREND_TEXT[s.trend], 'тенденція (поріг ±5 мс)')),
    h('div', { class: 'lg-card' }, h('h2', {}, 'За смугами'),
      h('table', { class: 'lg-table' },
        h('tr', {}, h('th', {}, 'Смуга'), h('th', {}, 'Влучань'), h('th', {}, 'Промахів'), h('th', {}, 'Середнє')),
        ...s.lanes.map((l) => h('tr', {}, h('td', {}, h('span', { class: 'lg-chip', style: `background:${LANE_COLOR[l.lane]}` }), LANE_LABEL[l.lane]), h('td', {}, `${l.hit}/${l.total}`), h('td', {}, String(l.miss)), h('td', {}, `${sgn(l.mean)} мс`))))),
    h('p', { class: 'mut' }, `PERFECT ${c.PERFECT} · GOOD ${c.GOOD} · EARLY ${c.EARLY} · LATE ${c.LATE} · MISS ${c.MISS} · не той барабан ${c.WRONG} · зайві удари ${s.extras} · низька впевненість ${s.lowConf}`),
    h('div', { class: 'lg-row' },
      h('button', { class: 'lg-btn primary', type: 'button', onclick: () => play(o) }, 'Ще раз'),
      h('button', { class: 'lg-btn', type: 'button', onclick: () => intro() }, 'Змінити'), copy),
  ));
}

window.addEventListener('pagehide', () => { dispose?.(); });
initSync();
onRemote(() => {
  if (!root.querySelector('.lg-intro')) return; // під час гри чи калібрування не перемальовуємо
  sel.bars = store.loop(); sel.tempoPct = store.tempoPct(); sel.view = store.view();
  intro();
});
intro();
