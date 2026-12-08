import { h, nextId } from '../dom';
import { claim, release } from '../audio/arbiter';
import { DrumEngine, audioSupported } from '../audio/engine';
import {
  BPM_HI, BPM_LO, TRACKS, TRACK_NAME, clampBpm, clonePattern, parseBpmText, samePattern, sanitizePattern,
  sanitizePlayerBpm, stepLabels, stepName, toMini, withBars, type Pattern, type TrackId,
} from '../audio/pattern';
import { bookRhythms, defaultRhythmIndex } from '../audio/rhythmSource';
import type { Song } from '../state';
import { staff } from './staff';

const PRESETS = [60, 80, 100, 120, 140];

export interface PlayerHandle {
  el: HTMLElement;
  /** Оновити назву/темп після редагування рядка таблиці. */
  sync(song: Song): void;
  destroy(): void;
}

/** Вбудований програвач пісні: Грати/Стоп, темп, 1/2 такти, нотний стан і 16-кроковий секвенсор. */
export function songPlayer(initial: Song, save: (patch: { pattern?: Pattern; playerBpm?: number }) => void): PlayerHandle {
  let song = initial;
  const key = `player:${song.id}`;
  const rhythms = bookRhythms();
  let rhythmIdx = defaultRhythmIndex(song.title);
  const basePattern = () => clonePattern(rhythms[rhythmIdx].pattern);
  let pattern = sanitizePattern(song.pattern) ?? basePattern();
  const songBpm = () => parseBpmText(song.bpm);
  let bpm = sanitizePlayerBpm(song.playerBpm) ?? songBpm();

  const engine = new DrumEngine(pattern);
  engine.setBpm(bpm);
  const st = staff();
  const live = h('span', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const titleId = nextId('pl-t');

  // ---- транспорт ----
  const play = h('button', { type: 'button', class: 'btn primary play' }, 'Грати') as HTMLButtonElement;
  const range = h('input', { type: 'range', min: BPM_LO, max: BPM_HI, value: bpm, 'aria-label': 'Темп, BPM' }) as HTMLInputElement;
  const num = h('input', { type: 'number', min: BPM_LO, max: BPM_HI, value: bpm, inputmode: 'numeric', 'aria-label': 'Темп числом, BPM' }) as HTMLInputElement;
  const hint = h('span', { class: 'pl-hint' });
  const presetBtns = PRESETS.map((n) => h('button', { type: 'button', class: 'btn small', onclick: () => setBpm(n, true) }, String(n)));
  const bars = [1, 2].map((n) => h('button', { type: 'button', class: 'btn small seg', 'aria-pressed': 'false', onclick: () => setBars(n as 1 | 2) }, n === 1 ? '1 такт' : '2 такти')) as HTMLButtonElement[];
  const rsel = h('select', { 'aria-label': 'Ритм з книжечки' }, ...rhythms.map((r, i) => h('option', { value: i }, r.title))) as HTMLSelectElement;
  rsel.value = String(rhythmIdx);

  let saveTimer: number | undefined;
  function setBpm(n: number, commit: boolean): void {
    bpm = clampBpm(n);
    engine.setBpm(bpm);
    range.value = String(bpm);
    num.value = String(bpm);
    hint.textContent = bpm === songBpm() ? 'темп із таблиці' : `у таблиці: ${song.bpm}`;
    window.clearTimeout(saveTimer);
    const persist = () => save({ playerBpm: bpm === songBpm() ? undefined : bpm });
    if (commit) persist(); else saveTimer = window.setTimeout(persist, 400);
  }
  range.addEventListener('input', () => setBpm(range.valueAsNumber, false));
  range.addEventListener('change', () => setBpm(range.valueAsNumber, true));
  num.addEventListener('change', () => setBpm(Number.isFinite(num.valueAsNumber) ? num.valueAsNumber : bpm, true));

  // ---- секвенсор ----
  const seq = h('div', { class: 'seq', role: 'group', 'aria-label': 'Секвенсор: клітинки кроків' });
  let cells: Record<TrackId, HTMLButtonElement[]> = { hh: [], sd: [], gh: [], bd: [] };
  const mute = new Set<TrackId>();
  const solo = new Set<TrackId>();
  const sync = () => { engine.muted = mute; engine.solo = solo; };

  const cellLabel = (t: TrackId, i: number) =>
    `${TRACK_NAME[t]}, крок ${stepName(pattern.steps, i)}${pattern.bars === 2 ? `, такт ${Math.floor(i / pattern.steps) + 1}` : ''}: ${pattern.tracks[t][i] ? 'увімкнено' : 'вимкнено'}`;

  function paintCell(t: TrackId, i: number): void {
    const b = cells[t][i];
    b.setAttribute('aria-pressed', String(!!pattern.tracks[t][i]));
    b.setAttribute('aria-label', cellLabel(t, i));
  }

  function buildSeq(): void {
    const n = pattern.steps * pattern.bars;
    cells = { hh: [], sd: [], gh: [], bd: [] };
    seq.replaceChildren();
    seq.style.setProperty('--cols', String(pattern.steps));
    seq.style.setProperty('--cols-m', String(pattern.steps / 2));
    const labels = stepLabels(pattern.steps);
    seq.append(h('div', { class: 'seq-row head', 'aria-hidden': 'true' }, h('span', { class: 'seq-name' }),
      h('span', { class: 'seq-btns' }),
      h('div', { class: 'seq-cells' }, ...Array.from({ length: n }, (_, i) =>
        h('span', { class: `seq-lab${i % pattern.steps % (pattern.steps / 4) === 0 ? ' beat' : ''}` }, labels[i % pattern.steps])))));
    for (const t of TRACKS) {
      const m = h('button', { type: 'button', class: 'btn small ms', 'aria-pressed': String(mute.has(t)), 'aria-label': `Mute — ${TRACK_NAME[t]}`,
        onclick: () => { toggle(mute, t); m.setAttribute('aria-pressed', String(mute.has(t))); sync(); } }, 'M');
      const so = h('button', { type: 'button', class: 'btn small ms', 'aria-pressed': String(solo.has(t)), 'aria-label': `Solo — ${TRACK_NAME[t]}`,
        onclick: () => { toggle(solo, t); so.setAttribute('aria-pressed', String(solo.has(t))); sync(); } }, 'S');
      const row = h('div', { class: `seq-row t-${t}`, role: 'group', 'aria-label': TRACK_NAME[t] });
      const wrap = h('div', { class: 'seq-cells' });
      for (let i = 0; i < n; i++) {
        const c = h('button', { type: 'button', class: `step${i % (pattern.steps / 4) === 0 ? ' beat' : ''}${i % pattern.steps === 0 && i > 0 ? ' bar' : ''}`, tabindex: i === 0 ? '0' : '-1' }) as HTMLButtonElement;
        c.addEventListener('click', () => {
          pattern.tracks[t][i] = pattern.tracks[t][i] ? 0 : 1;
          paintCell(t, i);
          changed();
        });
        c.addEventListener('keydown', (e) => keynav(e, t, i));
        cells[t].push(c);
        wrap.append(c);
        paintCell(t, i);
      }
      row.append(h('span', { class: 'seq-name' }, TRACK_NAME[t]), h('span', { class: 'seq-btns' }, m, so), wrap);
      seq.append(row);
    }
    seq.append(h('p', { class: 'pl-hint' }, 'Клітинка — крок; натисніть, щоб додати або прибрати удар. Стрілки переміщують по кроках і доріжках.'));
  }

  function keynav(e: KeyboardEvent, t: TrackId, i: number): void {
    const n = pattern.steps * pattern.bars;
    let ti = TRACKS.indexOf(t);
    let ni = i;
    if (e.key === 'ArrowRight') ni = (i + 1) % n;
    else if (e.key === 'ArrowLeft') ni = (i + n - 1) % n;
    else if (e.key === 'ArrowDown') ti = Math.min(TRACKS.length - 1, ti + 1);
    else if (e.key === 'ArrowUp') ti = Math.max(0, ti - 1);
    else if (e.key === 'Home') ni = 0;
    else if (e.key === 'End') ni = n - 1;
    else return;
    e.preventDefault();
    cells[t][i].tabIndex = -1;
    const next = cells[TRACKS[ti]][ni];
    next.tabIndex = 0;
    next.focus();
  }

  function changed(): void {
    engine.setPattern(pattern);
    st.draw(pattern);
    save({ pattern: samePattern(pattern, basePattern()) ? undefined : clonePattern(pattern) });
  }

  function setBars(n: 1 | 2): void {
    if (pattern.bars === n) return;
    pattern = withBars(pattern, n);
    paintBars();
    buildSeq();
    changed();
    live.textContent = n === 1 ? 'Один такт' : 'Два такти';
  }
  function paintBars(): void { bars.forEach((b, i) => b.setAttribute('aria-pressed', String(pattern.bars === i + 1))); }

  rsel.addEventListener('change', () => {
    rhythmIdx = Number(rsel.value);
    const keepBars = pattern.bars;
    pattern = withBars(basePattern(), keepBars);
    paintBars();
    buildSeq();
    changed();
    live.textContent = `Ритм: ${rhythms[rhythmIdx].title}`;
  });

  // ---- відтворення й підсвітка ----
  const queue: { step: number; time: number }[] = [];
  let raf = 0;
  const lastCol = () => { for (const t of TRACKS) cells[t].forEach((c) => c.classList.remove('cur')); };
  const frame = () => {
    const now = engine.now();
    let hit: number | null = null;
    while (queue.length && queue[0].time <= now) hit = queue.shift()!.step;
    if (hit !== null) {
      st.highlight(hit);
      lastCol();
      for (const t of TRACKS) cells[t][hit]?.classList.add('cur');
    }
    if (engine.running) raf = requestAnimationFrame(frame);
  };
  engine.onStep = (step, time) => { queue.push({ step, time }); };

  function stop(): void {
    engine.stop();
    cancelAnimationFrame(raf);
    queue.length = 0;
    st.highlight(null);
    lastCol();
    release(key);
    play.textContent = 'Грати';
    play.setAttribute('aria-pressed', 'false');
  }
  play.addEventListener('click', async () => {
    if (engine.running) { stop(); return; }
    claim(key, stop);
    try { await engine.start(); } catch { live.textContent = 'Не вдалося запустити звук'; release(key); return; }
    play.textContent = 'Стоп';
    play.setAttribute('aria-pressed', 'true');
    raf = requestAnimationFrame(frame);
  });
  if (!audioSupported) {
    play.disabled = true;
    play.textContent = 'Звук недоступний';
  }

  // ---- копіювання у Strudel ----
  const out = h('textarea', { class: 'pl-mini', readonly: true, rows: 6, 'aria-label': 'Ритм у mini-нотації Strudel', hidden: true }) as HTMLTextAreaElement;
  const copy = h('button', { type: 'button', class: 'btn small' }, 'Копіювати як Strudel');
  copy.addEventListener('click', async () => {
    const text = toMini(pattern, bpm);
    out.value = text;
    try {
      await navigator.clipboard.writeText(text);
      live.textContent = 'Скопійовано';
      out.hidden = true;
    } catch {
      out.hidden = false;
      out.select();
      live.textContent = 'Виділено текст: скопіюйте вручну';
    }
  });

  const title = h('h3', { id: titleId }, '');
  const sub = h('span', { class: 'pl-sub' });
  const paintTitle = () => { title.textContent = song.title; sub.textContent = song.artist ? ` · ${song.artist}` : ''; };
  paintTitle();
  paintBars();
  buildSeq();
  st.draw(pattern);
  setBpm(bpm, false);
  window.clearTimeout(saveTimer);

  const el = h('article', { class: 'player', 'aria-labelledby': titleId },
    h('div', { class: 'pl-head' }, h('div', {}, title, sub), play),
    h('div', { class: 'pl-controls' },
      h('div', { class: 'pl-tempo' }, range, num, h('span', {}, 'BPM'), hint),
      h('div', { class: 'pl-presets', role: 'group', 'aria-label': 'Пресети темпу' }, ...presetBtns),
      h('div', { class: 'pl-bars', role: 'group', 'aria-label': 'Кількість тактів' }, ...bars),
      h('label', { class: 'pl-rhythm' }, 'Ритм ', rsel)),
    h('div', { class: 'staff-wrap', tabindex: '0', role: 'region', 'aria-label': `Нотний стан: ${song.title} (прокручується)` }, st.el),
    seq,
    h('div', { class: 'pl-foot' }, copy, live),
    out);

  const onHide = () => { if (document.hidden) stop(); };
  document.addEventListener('visibilitychange', onHide);

  return {
    el,
    sync(s) {
      song = s;
      paintTitle();
      if (sanitizePlayerBpm(s.playerBpm) === undefined && bpm !== songBpm()) setBpm(songBpm(), false);
      else setBpm(bpm, false);
      window.clearTimeout(saveTimer);
    },
    destroy() {
      stop();
      document.removeEventListener('visibilitychange', onHide);
      engine.dispose();
    },
  };
}

function toggle<T>(s: Set<T>, v: T): void {
  if (s.has(v)) s.delete(v); else s.add(v);
}
