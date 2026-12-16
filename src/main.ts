import './style.css';
import './a11y.css';
import './nav.css';
import './player.css';
import './print.css';
import { announce, focusHeading, initA11y } from './a11y';
import { h } from './dom';
import { book, section } from './content';
import { renderBlocks } from './ui/blocks';
import { banner, header, metronomeBar } from './ui/chrome';
import { course } from './ui/course';
import { rhythms } from './ui/rhythms';
import { songs, materials } from './ui/lists';
import { diary } from './ui/diary';
import { practice } from './ui/practice';
import { createNav } from './ui/nav';
import { pager } from './ui/pager';
import { stopPrefix } from './audio/arbiter';
import { currentId, onRoute, pages } from './router';

function plain(id: string): HTMLElement {
  const s = section(id);
  return h('section', { id, 'aria-labelledby': `h-${id}` }, h('h2', { id: `h-${id}` }, s.title), ...renderBlocks(s.blocks));
}

// Сторінки створюються ліниво й кешуються, щоб не втрачати стан форм і програвачів.
const factories: Record<string, () => HTMLElement> = {
  howto: () => plain('howto'), basics: () => plain('basics'), course, rhythms, songs, materials, diary, practice,
  sources: () => plain('sources'),
};
const cache = new Map<string, HTMLElement>();
const page = (id: string): HTMLElement => {
  let el = cache.get(id);
  if (!el) { el = factories[id](); cache.set(id, el); }
  return el;
};

const app = document.getElementById('app')!;
const layout = h('div', { class: 'layout' });
const nav = createNav(layout);
const main = h('main', { id: 'top' });
layout.append(
  nav.sidebar,
  h('div', { class: 'content' }, header(nav.burger), banner(), main),
  metronomeBar(),
);
app.append(layout, nav.overlay);

let shown = '';
function show(id: string, initial = false): void {
  if (id === shown) return;
  shown = id;
  stopPrefix('player:'); // звук програвача не переходить між сторінками
  const info = pages.find((p) => p.id === id)!;
  const first = id === pages[0].id;
  main.replaceChildren(
    first
      ? h('div', { class: 'title' }, h('h1', {}, book.title), h('p', { class: 'byline' }, book.byline))
      : h('h1', { class: 'sr-only' }, book.title),
    page(id),
    pager(id),
  );
  nav.setCurrent(id);
  document.title = first ? book.title : `${info.title} — ${book.title}`;
  if (!initial) {
    window.scrollTo(0, 0);
    focusHeading(main);
    announce(`Сторінка: ${info.title}`);
  }
}

initA11y();
show(currentId(), true);
onRoute((id) => { nav.close(); show(id); });

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL;
    navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch((e) => console.warn('sw', e));
  });
}
