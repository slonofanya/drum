import { h } from '../dom';
import { BPM_MAX, BPM_MIN, clampBpm } from './presets';
import { SWING_MAX, clampSwing } from './store';
import { vibrate } from './grid';

export interface TransportDeps {
  getBpm: () => number;
  getSwing: () => number;
  setBpm: (n: number) => void;
  setSwing: (n: number) => void;
  toggle: () => void;
}
export interface Transport { el: HTMLElement; paint: (playing: boolean) => void; sync: () => void }

export function createTransport(d: TransportDeps): Transport {
  const play = h('button', { type: 'button', class: 'st-btn st-play', 'aria-label': 'Грати', onclick: () => d.toggle() }, '▶');
  const num = h('input', { type: 'text', inputmode: 'numeric', class: 'st-bpm', 'aria-label': 'Темп, BPM', maxlength: '3' });
  const info = h('div', { class: 'st-info' });
  const swingVal = h('output', { class: 'st-swing-val' });
  const swing = h('input', { type: 'range', min: 0, max: SWING_MAX, step: 1, class: 'st-range', 'aria-label': 'Свінг, %' });
  const range = h('input', { type: 'range', min: BPM_MIN, max: BPM_MAX, step: 1, class: 'st-range', 'aria-label': 'Темп, повзунок' });
  const more = h('div', { class: 'st-more', hidden: true },
    h('label', { class: 'st-field' }, h('span', {}, 'Темп'), range),
    h('label', { class: 'st-field' }, h('span', {}, 'Свінг'), swing, swingVal));
  const moreBtn = h('button', { type: 'button', class: 'st-btn', 'aria-expanded': 'false', 'aria-label': 'Темп і свінг', onclick: () => {
    more.hidden = !more.hidden;
    moreBtn.setAttribute('aria-expanded', String(!more.hidden));
  } }, '⚙');

  const stepBtn = (sign: number, text: string): HTMLButtonElement => {
    let t1 = 0; let t2 = 0;
    const stop = () => { window.clearTimeout(t1); window.clearInterval(t2); };
    const b = h('button', { type: 'button', class: 'st-btn st-step', 'aria-label': sign < 0 ? 'Темп мінус' : 'Темп плюс' }, text);
    b.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      d.setBpm(d.getBpm() + sign); vibrate(5);
      stop();
      t1 = window.setTimeout(() => { t2 = window.setInterval(() => d.setBpm(d.getBpm() + sign), 70); }, 400);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
    b.addEventListener('click', (e) => { if (e.detail === 0) d.setBpm(d.getBpm() + sign); });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    return b;
  };

  let taps: number[] = [];
  const tap = h('button', { type: 'button', class: 'st-btn st-tap', 'aria-label': 'Задати темп тапами', onclick: () => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2000) taps = [];
    taps.push(now);
    taps = taps.slice(-6);
    vibrate(8);
    if (taps.length >= 2) d.setBpm(clampBpm(60000 / ((taps[taps.length - 1] - taps[0]) / (taps.length - 1))));
  } }, 'TAP');

  num.addEventListener('change', () => {
    const v = num.value.trim();
    if (v === '' || !Number.isFinite(Number(v))) { sync(); return; }
    d.setBpm(Number(v));
  });
  range.addEventListener('input', () => d.setBpm(Number(range.value)));
  swing.addEventListener('input', () => d.setSwing(clampSwing(Number(swing.value))));

  function sync(): void {
    const b = d.getBpm();
    const s = d.getSwing();
    num.value = String(b);
    range.value = String(b);
    swing.value = String(s);
    swingVal.textContent = `${s}%`;
    info.textContent = `16 кроків · 1 такт · ${b} BPM · свінг ${s}%`;
  }
  function paint(playing: boolean): void {
    play.textContent = playing ? '■' : '▶';
    play.setAttribute('aria-label', playing ? 'Стоп' : 'Грати');
    play.classList.toggle('on', playing);
  }

  const el = h('footer', { class: 'st-transport' }, more,
    h('div', { class: 'st-tr-row' }, play, h('div', { class: 'st-bpmgrp' }, stepBtn(-1, '−'), num, stepBtn(1, '+')), tap, moreBtn),
    info);
  sync();
  return { el, paint, sync };
}
