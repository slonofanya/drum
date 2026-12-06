import { h } from '../dom';
import { section, type Block } from '../content';
import { renderBlock } from './blocks';

const SYMBOL: Record<string, [string, string, string]> = {
  x: ['cym', '✕', 'тарілка'],
  o: ['drum', '●', 'барабан'],
  '.': ['rest', '·', 'пауза'],
};

function visualGrid(lines: string[]): HTMLElement {
  const steps = lines[0].trim().split(/\s+/);
  const group = steps.length === 12 ? 3 : 4;
  const cell = (cls: string, text: string, i: number, title?: string) =>
    h('span', { class: `cell ${cls}${i % group === 0 ? ' beat' : ''}`, title }, text);
  const grid = h('div', { class: 'step-grid', style: `--steps:${steps.length}`, role: 'table' });
  const row = (label: string, cells: Node[], head = false) => {
    grid.append(h('div', { class: 'row', role: 'row' },
      h('span', { class: 'label', role: head ? 'columnheader' : 'rowheader' }, label), ...cells));
  };
  row('', steps.map((t, i) => cell('head', t, i)), true);
  for (const line of lines.slice(1)) {
    const [label, ...rest] = line.trim().split(/\s+/);
    row(label, rest.map((t, i) => {
      const [cls, sym, name] = SYMBOL[t] ?? ['rest', t, t];
      const c = cell(cls, sym, i, name);
      c.setAttribute('role', 'cell');
      c.setAttribute('aria-label', name);
      return c;
    }));
  }
  return grid;
}

function gridCard(title: string, extra: Block[], lines: string[]): HTMLElement {
  let raw = false;
  const body = h('div', { class: 'grid-body' });
  const btn = h('button', { type: 'button', class: 'btn small', 'aria-pressed': 'false' }, 'Текст');
  const paint = () => {
    body.replaceChildren(raw ? h('pre', { class: 'raw' }, lines.join('\n')) : visualGrid(lines));
    btn.textContent = raw ? 'Сітка' : 'Текст';
    btn.setAttribute('aria-pressed', String(raw));
  };
  btn.addEventListener('click', () => { raw = !raw; paint(); });
  paint();
  return h('article', { class: 'grid-card' },
    h('div', { class: 'grid-head' }, h('h3', {}, title), btn),
    ...extra.map(renderBlock).filter((n): n is Node => n !== null),
    body,
  );
}

export function rhythms(): HTMLElement {
  const s = section('rhythms');
  const out: Node[] = [];
  let title = '';
  let extra: Block[] = [];
  for (const b of s.blocks) {
    if (b.type === 'h3') { title = b.text; extra = []; }
    else if (b.type === 'code') out.push(gridCard(title, extra, b.lines));
    else if (title) extra.push(b);
    else { const n = renderBlock(b); if (n) out.push(n); }
  }
  return h('section', { id: 'rhythms', 'aria-labelledby': 'h-rhythms' },
    h('h2', { id: 'h-rhythms' }, s.title), ...out);
}
