import { h } from '../dom';
import { book } from '../content';
import { storageOk } from '../state';
import { applyTheme, cycleTheme, getTheme, THEME_LABEL } from '../theme';
import { Metronome, metronomeSupported } from '../metronome';
import { BPM_MAX, BPM_MIN, clampBpm } from '../validate';

export function header(): HTMLElement {
  const btn = h('button', { type: 'button', class: 'btn small', 'aria-label': 'Змінити тему' });
  const paint = () => { btn.textContent = `Тема: ${THEME_LABEL[getTheme()]}`; };
  btn.addEventListener('click', () => { cycleTheme(); paint(); });
  applyTheme(getTheme());
  paint();
  const links = book.sections.map((s) => h('a', { href: `#${s.id}` }, s.title));
  return h('header', { class: 'top' },
    h('div', { class: 'top-row' }, h('a', { href: '#top', class: 'brand' }, book.title), btn),
    h('nav', { 'aria-label': 'Розділи' }, ...links));
}

export function banner(): HTMLElement {
  const box = h('div', { class: 'banner', role: 'status', 'aria-live': 'polite' });
  if (!storageOk) {
    box.append(h('span', {}, 'Збереження недоступне: дані зникнуть після закриття сторінки'),
      h('button', { type: 'button', class: 'btn small', onclick: () => box.remove() }, 'Закрити'));
  }
  return box;
}

export function metronomeBar(): HTMLElement {
  const m = new Metronome();
  const num = h('input', { type: 'number', id: 'bpm-num', min: BPM_MIN, max: BPM_MAX, value: m.bpm, inputmode: 'numeric' }) as HTMLInputElement;
  const range = h('input', { type: 'range', id: 'bpm-range', min: BPM_MIN, max: BPM_MAX, value: m.bpm, 'aria-label': 'Темп, BPM' }) as HTMLInputElement;
  const pulse = h('span', { class: 'pulse', 'aria-hidden': 'true' });
  const go = h('button', { type: 'button', class: 'btn primary', 'aria-pressed': 'false' }, 'Старт') as HTMLButtonElement;

  const set = (n: number) => {
    const v = m.setBpm(Number.isFinite(n) ? n : m.bpm);
    num.value = String(v);
    range.value = String(v);
  };
  num.addEventListener('change', () => set(clampBpm(num.valueAsNumber)));
  range.addEventListener('input', () => set(range.valueAsNumber));
  const step = (d: number, label: string, aria: string) =>
    h('button', { type: 'button', class: 'btn icon', 'aria-label': aria, onclick: () => set(m.bpm + d) }, label);

  const stop = () => { m.stop(); go.textContent = 'Старт'; go.setAttribute('aria-pressed', 'false'); };
  go.addEventListener('click', async () => {
    if (m.running) { stop(); return; }
    await m.start();
    go.textContent = 'Стоп';
    go.setAttribute('aria-pressed', 'true');
  });
  m.onBeat = () => {
    pulse.classList.remove('on');
    void pulse.offsetWidth;
    pulse.classList.add('on');
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

  if (!metronomeSupported) {
    go.disabled = true;
    go.textContent = 'Недоступно';
  }
  return h('aside', { class: 'metro', 'aria-label': 'Метроном' },
    h('label', { for: 'bpm-num' }, 'BPM'),
    step(-1, '−', 'Зменшити темп'), num, step(1, '+', 'Збільшити темп'),
    range, pulse, go,
    metronomeSupported ? null : h('span', { class: 'err' }, 'Web Audio не підтримується'));
}
