import { h, inline } from '../dom';
import type { Block } from '../content';

export function tableEl(head: string[], rows: string[][], cls = ''): HTMLElement {
  return h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Таблиця (прокручується)' },
    h('table', { class: cls },
      h('thead', {}, h('tr', {}, ...head.map((c) => h('th', { scope: 'col' }, inline(c))))),
      h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c) => h('td', {}, inline(c)))))),
    ));
}

export function renderBlock(b: Block): Node | null {
  switch (b.type) {
    case 'p': return h('p', {}, inline(b.text));
    case 'h3': return h('h3', {}, b.text);
    case 'ul': return h('ul', {}, ...b.items.map((i) => h('li', {}, inline(i))));
    case 'table': return tableEl(b.head, b.rows);
    case 'code': return h('pre', { class: 'raw' }, b.lines.join('\n'));
    case 'done': return null;
  }
}

export function renderBlocks(blocks: Block[]): Node[] {
  return blocks.map(renderBlock).filter((n): n is Node => n !== null);
}
