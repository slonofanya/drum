import '../lab/index/style.css';
import './style.css';
import { CATALOG, GROUPS, isExternal, type CatalogItem } from '../catalog';
import { h } from '../dom';
import { registerSw } from '../sw-register';
import { initSync, onStatus, type SyncStatus } from '../sync';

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

// Блок «Дані»: лічильники видно лише там, де доступний API.
const data = h('section', { class: 'card', id: 'data', 'aria-live': 'polite' });
const STATE = {
  synced: 'Синхронізовано з базою.',
  local: 'Локально: база тут недоступна, дані лишаються в цьому браузері.',
  error: 'Помилка синхронізації: дані лишаються локально, спробуємо ще раз.',
};
function paintData(s: SyncStatus): void {
  const rows = [h('h2', {}, 'Дані'), h('p', {}, STATE[s.state])];
  if (s.state !== 'local' && s.at) {
    rows.push(h('p', { class: 'mut small' }, `Остання синхронізація: ${new Date(s.at).toLocaleString('uk')}`),
      h('p', {}, `Пресетів у базі: ${s.presets ?? 0} · сесій: ${s.sessions ?? 0}`));
    if (s.hidden) rows.push(h('p', { class: 'mut small' }, `Понад ліміт браузера лишилися тільки в базі: ${s.hidden} пресетів.`));
  }
  data.replaceChildren(...rows);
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
  data,
);
initSync();
onStatus(paintData);
registerSw();
