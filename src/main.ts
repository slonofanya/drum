import './style.css';
import './a11y.css';
import { initA11y } from './a11y';
import { h } from './dom';
import { book, section } from './content';
import { renderBlocks } from './ui/blocks';
import { banner, header, metronomeBar } from './ui/chrome';
import { course } from './ui/course';
import { rhythms } from './ui/rhythms';
import { songs, materials } from './ui/lists';
import { diary } from './ui/diary';
import { practice } from './ui/practice';

function plain(id: string): HTMLElement {
  const s = section(id);
  return h('section', { id, 'aria-labelledby': `h-${id}` }, h('h2', { id: `h-${id}` }, s.title), ...renderBlocks(s.blocks));
}

const app = document.getElementById('app')!;
app.append(
  header(),
  banner(),
  h('main', { id: 'top' },
    h('div', { class: 'title' }, h('h1', {}, book.title), h('p', { class: 'byline' }, book.byline)),
    plain('howto'), plain('basics'), course(), rhythms(), songs(), materials(), diary(), practice(), plain('sources')),
  metronomeBar(),
);
initA11y();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL;
    navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch((e) => console.warn('sw', e));
  });
}
