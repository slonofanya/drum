import { h } from '../dom';
import { neighbours, pageHref } from '../router';

/** Кнопки «Назад / Далі» між сторінками (на межах відповідна кнопка не показується). */
export function pager(id: string): HTMLElement {
  const { prev, next } = neighbours(id);
  return h('nav', { class: 'pager', 'aria-label': 'Сторінки книжечки' },
    prev ? h('a', { class: 'btn pg prev', href: pageHref(prev.id), rel: 'prev' }, h('span', { class: 'dir' }, '← Назад'), h('span', { class: 'nm' }, prev.title)) : h('span', {}),
    next ? h('a', { class: 'btn pg next', href: pageHref(next.id), rel: 'next' }, h('span', { class: 'dir' }, 'Далі →'), h('span', { class: 'nm' }, next.title)) : h('span', {}));
}
