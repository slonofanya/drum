import '../lab/index/style.css';
import './style.css';
import { CATALOG, GROUPS, isExternal, type CatalogItem } from '../catalog';
import { h } from '../dom';
import { registerSw } from '../sw-register';

const BASE = import.meta.env.BASE_URL;
const url = (href: string): string => (isExternal(href) ? href : BASE + href);
const date = (iso: string): string => iso.split('-').reverse().join('.');

function card(i: CatalogItem): HTMLElement {
  const ext = isExternal(i.href);
  const link = (href: string, text: string, cls: string): HTMLElement =>
    h('a', { class: cls, href: url(href), ...(ext ? { target: '_blank', rel: 'noopener' } : {}) }, text);
  return h('section', { class: 'card' },
    h('h3', {}, i.letter ? `${i.letter} · ${i.name}` : i.name, h('span', { class: i.status === 'PoC' ? 'badge' : 'badge ready' }, i.status)),
    h('p', { class: 'mut small' }, `Додано ${date(i.added)}${ext ? ' · потрібна мережа' : ''}`),
    h('p', {}, i.description),
    i.demoNote ? h('p', { class: 'mut small' }, i.demoNote) : null,
    h('div', { class: 'actions' }, link(i.href, 'Відкрити', 'btn primary'), i.demo ? link(i.demo, 'Демо', 'btn') : null));
}

document.getElementById('app')!.append(
  h('a', { class: 'back', href: BASE }, '← Studio'),
  h('h1', {}, 'Усі посилання'),
  h('p', { class: 'mut' }, 'Студія, експерименти, можливості та документація проєкту drum в одному місці.'),
  h('nav', { class: 'anchors', 'aria-label': 'Групи' }, ...GROUPS.map((g) => h('a', { class: 'btn', href: `#${g.id}` }, g.label))),
  h('div', { class: 'note small' }, 'Мікрофон і офлайн працюють лише по HTTPS/localhost.'),
  ...GROUPS.map((g) => h('section', { id: g.id, 'aria-labelledby': `${g.id}-h` },
    h('h2', { id: `${g.id}-h` }, g.label),
    h('div', { class: 'cards' }, ...CATALOG.filter((i) => i.group === g.id).map(card)))),
);
registerSw();
