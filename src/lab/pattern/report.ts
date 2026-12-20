import { h } from '../../dom';
import type { Summary } from './matcher';

const sgn = (n: number): string => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(0);
export const TEND: Record<Summary['tendency'], string> = { rush: 'поспішаєте', drag: 'відстаєте', even: 'рівно' };

export function histogram(devs: number[]): HTMLElement {
  const bins = new Array<number>(10).fill(0);
  for (const d of devs) bins[Math.min(9, Math.max(0, Math.floor((d + 100) / 20)))]++;
  const max = Math.max(1, ...bins);
  return h('div', { class: 'hist', 'aria-label': 'Гістограма відхилень, мс' },
    ...bins.map((b, i) => {
      const col = h('div', { class: 'hb' + (i === 4 || i === 5 ? ' mid' : '') }, h('i'), h('small', {}, String(-100 + i * 20)));
      (col.firstChild as HTMLElement).style.height = Math.round((b / max) * 100) + '%';
      col.title = b + ' ударів';
      return col;
    }));
}

export function reportView(s: Summary, note: string, on: { again(): void; save(): void; clear(): void; back(): void }): HTMLElement {
  const stat = (k: string, v: string, cls = ''): HTMLElement => h('div', { class: 'stat ' + cls }, h('b', {}, v), h('span', {}, k));
  const saveBtn = h('button', { class: 'btn', onclick: () => { on.save(); saveBtn.disabled = true; saveBtn.textContent = 'Збережено'; } }, 'Зберегти в історію');
  return h('section', { class: 'card report' },
    h('h2', {}, 'Звіт'),
    note ? h('p', { class: 'hint' }, note) : null,
    h('div', { class: 'stats' },
      stat('влучань', s.hitPct + '%', 'big'),
      stat('середнє відхилення, мс', sgn(s.meanMs)),
      stat('стабільність σ, мс', s.sigmaMs.toFixed(0)),
      stat('тенденція', TEND[s.tendency]),
      stat('у допуску', String(s.green), 'g'), stat('неточно', String(s.yellow), 'y'), stat('промахи', String(s.red), 'r'),
      stat('зайві', String(s.extra)), stat('флеми', String(s.flams))),
    h('p', { class: 'hint' }, 'Відхилення: «−» — раніше за долю (поспішаєте), «+» — пізніше (відстаєте).'),
    histogram(s.devs),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', onclick: on.again }, 'Ще раз'), saveBtn,
      h('button', { class: 'btn', onclick: on.clear }, 'Стерти все'), h('button', { class: 'btn', onclick: on.back }, 'Налаштування')));
}
