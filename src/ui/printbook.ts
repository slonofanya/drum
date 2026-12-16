import { h } from '../dom';
import { book, section } from '../content';
import { renderBlock } from './blocks';
import { staff } from './staff';
import { bookRhythms } from '../audio/rhythmSource';

const SECTIONS = ['basics', 'course', 'rhythms'];
let root: HTMLElement | null = null;

/** Друкована версія вправ: будується ліниво й лишається прихованою на екрані. */
export function buildPrintBook(): HTMLElement {
  if (root) return root;
  const rh = new Map(bookRhythms().map((r) => [r.title, r.pattern]));
  const parts: Node[] = [h('h1', {}, `${book.title} — вправи`)];
  for (const id of SECTIONS) {
    const s = section(id);
    if (!s.blocks.length) continue;
    parts.push(h('h2', {}, s.title));
    let title = '';
    for (const b of s.blocks) {
      const n = renderBlock(b);
      if (n) parts.push(n);
      if (b.type === 'h3') title = b.text;
      if (id === 'rhythms' && b.type === 'code' && rh.has(title)) {
        const st = staff();
        st.draw(rh.get(title)!);
        parts.push(h('figure', { class: 'print-staff' }, st.el));
      }
    }
  }
  root = h('div', { id: 'print-book', 'aria-hidden': 'true' }, ...parts);
  document.body.append(root);
  return root;
}

export function printButton(): HTMLElement {
  return h('button', { type: 'button', class: 'btn small', onclick: () => { buildPrintBook(); window.print(); } }, 'Друк вправ');
}

window.addEventListener('beforeprint', () => { buildPrintBook(); });
