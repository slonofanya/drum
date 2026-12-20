import './style.css';
import { BUILTIN, BPM_MIN, BPM_MAX, clampBpm, type Preset } from '../../studio/presets';
import { getUserPresets } from '../../studio/userPresets';
import { LANE_COLOR, LANE_LABEL } from './audio/detector';
import { checkSupport, MIC_MESSAGES } from './audio/mic';
import { presetUsable } from './game/chart';
import { summaryText, TREND_TEXT, type Summary } from './game/summary';
import { calibrationScreen } from './calibration';
import { startSession, type SessionOpts, type SessionResult } from './session';
import { DIFF, store, type Difficulty } from './storage';
import { h, sgn } from './ui/dom';

const root = document.getElementById('app')!;
let dispose: (() => void) | null = null;
const go = (d: (() => void) | null): void => { dispose?.(); dispose = d; };

const sel = { presetId: '', bpm: 90, bars: 4, backing: false, headphones: false };
const allPresets = (): Preset[] => [...BUILTIN, ...getUserPresets()];
const findPreset = (id: string): Preset => allPresets().find((p) => p.id === id) ?? BUILTIN[0];
sel.presetId = BUILTIN[0].id;

function intro(alert?: { title: string; text: string }): void {
  go(null);
  const sup = checkSupport();
  const presets = allPresets();
  const cats = [...new Set(presets.map((p) => p.category))];
  const preset = h('select', { class: 'lg-sel', id: 'lg-preset', 'aria-label': 'Пресет' },
    ...cats.map((c) => h('optgroup', { label: c }, ...presets.filter((p) => p.category === c).map((p) => h('option', { value: p.id, selected: p.id === sel.presetId }, p.name)))));
  const bpmNum = h('input', { class: 'lg-num', type: 'number', min: BPM_MIN, max: BPM_MAX, value: String(sel.bpm), 'aria-label': 'BPM' });
  const bpmRange = h('input', { type: 'range', min: BPM_MIN, max: BPM_MAX, value: String(sel.bpm), 'aria-label': 'BPM' });
  const setBpm = (n: number): void => { sel.bpm = clampBpm(n); bpmNum.value = bpmRange.value = String(sel.bpm); };
  bpmNum.oninput = () => { if (bpmNum.value !== '') { sel.bpm = clampBpm(Number(bpmNum.value)); bpmRange.value = String(sel.bpm); } };
  bpmNum.onchange = () => setBpm(Number(bpmNum.value));
  bpmRange.oninput = () => setBpm(Number(bpmRange.value));
  const own = h('button', { class: 'lg-btn', type: 'button', onclick: () => setBpm(findPreset(sel.presetId).bpm) }, '');
  const info = h('p', { class: 'mut' });
  const refresh = (): void => {
    const p = findPreset(sel.presetId);
    own.textContent = `Темп пресета: ${p.bpm}`;
    const bad = presetUsable(p);
    info.textContent = bad ?? `Найкраще (${DIFF[store.difficulty()].label}): ${store.best(p.id, store.difficulty())}`;
    info.className = bad ? 'lg-bad' : 'mut';
    playBtn.disabled = demoBtn.disabled = !!bad;
  };
  preset.onchange = () => { sel.presetId = preset.value; refresh(); };

  const seg = h('div', { class: 'lg-seg', role: 'group', 'aria-label': 'Складність' });
  (Object.keys(DIFF) as Difficulty[]).forEach((d) => {
    const b = h('button', { class: 'lg-btn', type: 'button', 'aria-pressed': String(store.difficulty() === d), onclick: () => {
      store.setDifficulty(d);
      seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      refresh();
    } }, `${DIFF[d].label} ±${DIFF[d].tol} мс`);
    seg.append(b);
  });
  const bars = h('select', { class: 'lg-sel', 'aria-label': 'Тактів' }, ...[4, 8].map((n) => h('option', { value: n, selected: n === sel.bars }, `${n} такти`)));
  bars.onchange = () => { sel.bars = Number(bars.value); };
  const chk = (label: string, key: 'backing' | 'headphones'): HTMLElement =>
    h('label', { class: 'lg-chk' }, h('input', { type: 'checkbox', checked: sel[key], onchange: (e: Event) => { sel[key] = (e.target as HTMLInputElement).checked; } }), label);

  const run = (demo: boolean): void => {
    const o: SessionOpts = { preset: findPreset(sel.presetId), bpm: sel.bpm, diff: store.difficulty(), bars: sel.bars, demo, backing: sel.backing, headphones: sel.headphones };
    if (!demo && store.latency() === null) { calib(false, () => play(o)); return; }
    play(o);
  };
  const playBtn = h('button', { class: 'lg-btn primary', type: 'button', onclick: () => run(false) }, 'Грати');
  const demoBtn = h('button', { class: 'lg-btn warn', type: 'button', onclick: () => run(true) }, 'Демо');

  const lat = store.latency();
  root.replaceChildren(h('div', { class: 'lg-screen' },
    h('div', { class: 'lg-head' }, h('h1', {}, 'Слухай · Гра'), h('span', { class: 'lg-badge' }, 'PoC · D')),
    h('p', { class: 'mut' }, 'Барабани падають по трьох смугах — вдаряйте в момент, коли нота торкається лінії. Мікрофон лише слухає: звук не записується і нікуди не надсилається.'),
    sup && h('div', { class: 'lg-alert err', role: 'alert' }, h('b', {}, MIC_MESSAGES[sup.kind].title), MIC_MESSAGES[sup.kind].text),
    alert && h('div', { class: 'lg-alert err', role: 'alert' }, h('b', {}, alert.title), alert.text),
    h('div', { class: 'lg-card' },
      h('label', { class: 'lg-f' }, 'Пресет зі Студії', preset), info,
      h('div', { class: 'lg-row' }, h('label', { class: 'lg-f grow' }, 'BPM', bpmNum), own), bpmRange,
      h('div', { class: 'lg-f' }, 'Складність (допуск)'), seg,
      h('label', { class: 'lg-f' }, 'Довжина', bars),
      chk('Бекінг-барабани з динаміка (за замовчуванням лише клік)', 'backing'),
      chk('Я в навушниках — не глушити ехо власного кліку', 'headphones'),
      h('p', { class: 'mut' }, 'Без навушників удари в ~30 мс після нашого кліку/бекінгу ігноруються (щоб динамік не «грав сам»); це може приховати вашу гру точно на долю. Навушники — найкращий варіант.'),
    ),
    h('div', { class: 'lg-row' }, playBtn, demoBtn,
      h('button', { class: 'lg-btn', type: 'button', onclick: () => calib(false, intro) }, 'Калібрування'),
      h('button', { class: 'lg-btn', type: 'button', onclick: () => calib(true, intro) }, 'Калібрування (демо)')),
    h('p', { class: 'mut' }, lat === null ? 'Калібрування ще не проходили.' : `Затримка ${lat} мс · чутливість ${Math.round(store.sensitivity() * 100)}%`),
    h('div', { class: 'lg-row' }, h('button', { class: 'lg-btn', type: 'button', onclick: () => { store.clearAll(); intro(); } }, 'Стерти дані')),
  ));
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
  const text = summaryText(s, o.preset.name, o.bpm, DIFF[o.diff].label);
  const copy = h('button', { class: 'lg-btn', type: 'button', onclick: async () => {
    try { await navigator.clipboard.writeText(text); copy.textContent = 'Скопійовано'; } catch { copy.textContent = 'Не вдалося'; }
  } }, 'Копіювати підсумок');
  root.replaceChildren(h('div', { class: 'lg-screen' },
    h('div', { class: 'lg-head' }, h('h1', {}, 'Підсумок'), o.demo && h('span', { class: 'lg-badge' }, 'ДЕМО')),
    h('p', { class: 'mut' }, `${o.preset.name} · ${o.bpm} BPM · ${DIFF[o.diff].label}`),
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
        h('tr', {}, h('th', {}, 'Смуга'), h('th', {}, 'Влучань'), h('th', {}, 'Середнє')),
        ...s.lanes.map((l) => h('tr', {}, h('td', {}, h('span', { class: 'lg-chip', style: `background:${LANE_COLOR[l.lane]}` }), LANE_LABEL[l.lane]), h('td', {}, `${l.hit}/${l.total}`), h('td', {}, `${sgn(l.mean)} мс`))))),
    h('p', { class: 'mut' }, `PERFECT ${c.PERFECT} · GOOD ${c.GOOD} · EARLY ${c.EARLY} · LATE ${c.LATE} · MISS ${c.MISS} · не той барабан ${c.WRONG} · зайві удари ${s.extras} · низька впевненість ${s.lowConf}`),
    h('div', { class: 'lg-row' },
      h('button', { class: 'lg-btn primary', type: 'button', onclick: () => play(o) }, 'Ще раз'),
      h('button', { class: 'lg-btn', type: 'button', onclick: () => intro() }, 'Змінити'), copy),
  ));
}

window.addEventListener('pagehide', () => { dispose?.(); });
intro();
