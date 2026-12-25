import { h } from '../../dom';
import { STEP_LABELS } from '../../studio/presets';
import type { Extra, StepResult } from './matcher';
import type { HitSource } from './detector';

export interface GridView {
  el: HTMLElement;
  render(steps: (StepResult | null)[], extras: { frac: number; flam: boolean }[], playhead: number, label: string): void;
  strip(perBar: (number | null)[], current: number): void;
}

export function createGrid(): GridView {
  const title = h('div', { class: 'bar-label' });
  const cells: { c: HTMLElement; d: HTMLElement; m: HTMLElement }[] = [];
  const grid = h('div', { class: 'pgrid', role: 'grid', 'aria-label': '16 кроків такту' });
  for (let i = 0; i < 16; i++) {
    const d = h('span', { class: 'dev' }), m = h('span', { class: 'marks' });
    const c = h('div', { class: 'cell', role: 'gridcell' }, h('span', { class: 'lbl' }, STEP_LABELS[i]), d, m);
    cells.push({ c, d, m }); grid.append(c);
  }
  const stripEl = h('div', { class: 'strip', 'aria-label': 'Результат по тактах' });
  const el = h('section', { class: 'card' }, title, grid, h('div', { class: 'legend' },
    h('span', { class: 'lg g' }, 'у допуску'), h('span', { class: 'lg y' }, 'неточно'), h('span', { class: 'lg r' }, 'промах'), h('span', { class: 'lg x' }, 'зайвий')), stripEl);
  return {
    el,
    render(steps, extras, playhead, label) {
      title.textContent = label;
      cells.forEach((x, i) => {
        const s = steps[i];
        x.c.className = 'cell' + (s ? ' exp ' + s.status : '') + (i === playhead ? ' now' : '');
        x.d.textContent = s && s.devMs !== null ? (s.devMs > 0 ? '+' : s.devMs < 0 ? '−' : '') + Math.abs(Math.round(s.devMs)) : '';
        x.m.replaceChildren();
      });
      for (const e of extras) {
        const i = Math.min(15, Math.max(0, Math.round(e.frac)));
        const f = Math.max(-0.5, Math.min(0.5, e.frac - i));
        const dot = h('i', { class: e.flam ? 'mk flam' : 'mk', title: e.flam ? 'флем' : 'зайвий' });
        dot.style.left = 50 + f * 100 + '%';
        cells[i].m.append(dot);
      }
    },
    strip(perBar, current) {
      stripEl.replaceChildren(...perBar.map((p, i) => {
        const t = h('div', { class: 'tile' + (i === current ? ' cur' : '') + (p === null ? ' empty' : p >= 85 ? ' g' : p >= 60 ? ' y' : ' r') }, h('b', {}, String(i + 1)), h('span', {}, p === null ? '–' : p + '%'));
        return t;
      }));
    },
  };
}

export interface MeterView { el: HTMLElement; draw(src: HitSource): void }

/** Метр рівня + маркер порогу + осцилограма (canvas 120 px). */
export function createMeter(): MeterView {
  const bar = h('i'), mark = h('u'), warn = h('span', { class: 'warn-loud' });
  const meter = h('div', { class: 'meter' }, bar, mark);
  const cv = h('canvas', { class: 'wave', height: 120, width: 360 });
  const g = cv.getContext('2d');
  return {
    el: h('div', { class: 'meterbox' }, meter, warn, cv),
    draw(src) {
      const sc = (v: number): number => Math.min(100, Math.sqrt(v) * 140);
      bar.style.width = sc(src.level) + '%';
      mark.style.left = sc(src.thr) + '%';
      warn.textContent = src.level > 0.7 ? 'занадто гучно' : '';
      if (!g) return;
      const w = cv.width, hh = cv.height;
      g.clearRect(0, 0, w, hh);
      g.strokeStyle = '#3b82f6'; g.lineWidth = 1.5; g.beginPath();
      const n = src.wave.length;
      for (let x = 0; x < w; x++) {
        const v = src.wave[Math.floor((x / w) * n)] || 0;
        const y = hh / 2 - Math.max(-1, Math.min(1, v * 3)) * (hh / 2 - 4);
        x ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
      g.strokeStyle = '#f59e0b55';
      const ty = hh / 2 - Math.min(1, src.thr * 3) * (hh / 2 - 4);
      g.beginPath(); g.moveTo(0, ty); g.lineTo(w, ty); g.moveTo(0, hh - ty); g.lineTo(w, hh - ty); g.stroke();
    },
  };
}
export type { Extra };
