import { book } from './content';

export interface Page { id: string; title: string }

/** Порядок сторінок = порядок меню й кнопок «Назад/Далі». */
export const pages: Page[] = [...book.sections.map((s) => ({ id: s.id, title: s.title })), { id: 'practice', title: 'Практика' }];

export const pageHref = (id: string): string => `#/${id}`;
const known = (id: string) => pages.some((p) => p.id === id);

/** Поточна сторінка за hash: `#/songs`; старий `#songs` і невідоме значення нормалізуються без запису в історію. */
export function currentId(): string {
  const raw = decodeURIComponent(location.hash.replace(/^#\/?/, ''));
  if (known(raw)) {
    if (location.hash !== pageHref(raw)) history.replaceState(null, '', `${location.pathname}${location.search}${pageHref(raw)}`);
    return raw;
  }
  return pages[0].id;
}

export function onRoute(cb: (id: string) => void): void {
  window.addEventListener('hashchange', () => cb(currentId()));
}

export function neighbours(id: string): { prev: Page | null; next: Page | null } {
  const i = pages.findIndex((p) => p.id === id);
  return { prev: pages[i - 1] ?? null, next: pages[i + 1] ?? null };
}
