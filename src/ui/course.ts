import { h, inline, nextId } from '../dom';
import { section, type Block } from '../content';
import { getState, update } from '../state';
import { renderBlocks } from './blocks';

interface Lesson { n: string; title: string; blocks: Block[]; done: string }

export function course(): HTMLElement {
  const s = section('course');
  const intro: Block[] = [];
  const lessons: Lesson[] = [];
  for (const b of s.blocks) {
    if (b.type === 'h3') {
      const m = /^Урок (\d+)\./.exec(b.text);
      lessons.push({ n: m ? m[1] : String(lessons.length + 1), title: b.text, blocks: [], done: '' });
    } else if (!lessons.length) intro.push(b);
    else if (b.type === 'done') lessons[lessons.length - 1].done = b.text;
    else lessons[lessons.length - 1].blocks.push(b);
  }

  const counter = h('p', { class: 'counter', 'aria-live': 'polite' });
  const cards = lessons.map((l) => {
    const id = nextId('lesson');
    const box = h('input', { type: 'checkbox', id }) as HTMLInputElement;
    const card = h('article', { class: 'lesson', id: `lesson-${l.n}` },
      h('h3', {}, l.title),
      ...renderBlocks(l.blocks),
      h('label', { class: 'done', for: id }, box, h('span', {}, inline(l.done))),
    );
    box.addEventListener('change', () => {
      update((st) => {
        if (box.checked) st.lessons[l.n] = true;
        else delete st.lessons[l.n];
      });
      sync();
    });
    return { l, box, card };
  });

  function sync(): void {
    const st = getState();
    let n = 0;
    for (const c of cards) {
      const on = !!st.lessons[c.l.n];
      c.box.checked = on;
      c.card.classList.toggle('is-done', on);
      if (on) n++;
    }
    counter.textContent = `Пройдено: ${n}/${lessons.length}`;
  }
  sync();

  return h('section', { id: 'course', 'aria-labelledby': 'h-course' },
    h('h2', { id: 'h-course' }, s.title),
    ...renderBlocks(intro),
    counter,
    ...cards.map((c) => c.card),
  );
}
