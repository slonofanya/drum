const $ = <T extends Element>(sel: string, root: ParentNode = document) => root.querySelector<T>(sel);
const $$ = <T extends Element>(sel: string, root: ParentNode = document) => [...root.querySelectorAll<T>(sel)];

function setAttr(el: Element, name: string, value: string): void {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

function focusTarget(el: HTMLElement): void {
  if (!el.hasAttribute('tabindex')) {
    el.setAttribute('tabindex', '-1');
    el.addEventListener('blur', () => el.removeAttribute('tabindex'), { once: true });
  }
  el.focus();
}

function setupSkip(main: HTMLElement): void {
  if (!$('.skip-link')) {
    const a = document.createElement('a');
    a.className = 'skip-link';
    a.href = '#top';
    a.textContent = 'Перейти до змісту';
    // Hash-роутер: «#top» не повинен міняти сторінку, лише переносить фокус.
    a.addEventListener('click', (e) => { e.preventDefault(); focusTarget(main); });
    document.body.prepend(a);
  }
  setAttr(main, 'tabindex', '-1');
}

function setupBanner(main: HTMLElement): void {
  const banner = $('.banner');
  const close = banner && $$<HTMLButtonElement>('button', banner).find((b) => b.textContent?.trim() === 'Закрити');
  close?.addEventListener('click', () => queueMicrotask(() => main.focus()));
}

function setupMetronome(): void {
  // Текст «Старт»/«Стоп» змінюється, тому aria-pressed дублює стан, а aria-label з PR #2
  // («Запустити/Зупинити метроном») не містить видимого тексту (WCAG 2.5.3). Ім'я кнопки = видимий текст.
  const go = $('.metro .btn.primary');
  if (!go) return;
  const strip = () => { go.removeAttribute('aria-pressed'); go.removeAttribute('aria-label'); };
  strip();
  new MutationObserver(strip).observe(go, { attributes: true, attributeFilter: ['aria-pressed', 'aria-label'] });
}

function setupTheme(): void {
  const btn = $<HTMLButtonElement>('header .theme-btn');
  if (!btn) return;
  const label = () => {
    const txt = (btn.textContent ?? '').trim();
    if (txt) setAttr(btn, 'aria-label', `${txt}. Змінити`);
  };
  label();
  new MutationObserver(label).observe(btn, { childList: true, characterData: true, subtree: true });
}

function labelContent(main: HTMLElement): void {
  for (const tr of $$('#diary tbody tr', main)) {
    // Читається лише клітинка дати (не нотатки), і лише для мітки кнопки.
    const date = tr.querySelector('td')?.textContent?.trim();
    const del = tr.querySelector('button');
    if (del && date) setAttr(del, 'aria-label', `Видалити запис за ${date}`);
  }
  // Текст кнопки змінюється («Текст»/«Сітка»), aria-pressed лише дублює.
  for (const b of $$('.grid-head button[aria-pressed]', main)) b.removeAttribute('aria-pressed');
  // Клітинки сітки ритму (PR #5) aria-hidden; озвучує їх легенда і aria-describedby, тож тут не чіпаємо.
  for (const th of $$('table th', main)) if (!th.hasAttribute('scope')) th.setAttribute('scope', 'col');
}

let region: HTMLElement | null = null;
let regionTimer: number | undefined;

/** Оголошення для скрінрідерів (зміна сторінки, додавання/видалення запису). */
export function announce(text: string): void {
  if (!region) return;
  region.textContent = text;
  window.clearTimeout(regionTimer);
  regionTimer = window.setTimeout(() => { if (region) region.textContent = ''; }, 1500);
}

/** Переносить фокус на заголовок сторінки після навігації. */
export function focusHeading(root: HTMLElement): void {
  const hd = $<HTMLElement>('h2', root);
  if (hd) focusTarget(hd); else focusTarget(root);
}

function setupLive(main: HTMLElement): void {
  region = document.createElement('div');
  region.className = 'sr-only';
  region.setAttribute('role', 'status');
  region.setAttribute('aria-live', 'polite');
  region.setAttribute('aria-atomic', 'true');
  document.body.append(region);

  // Щоденник створюється ліниво (сторінка може бути не відкрита): рахуємо рядки лише коли список у DOM.
  let prev: number | null = null;
  new MutationObserver(() => {
    const list = $('#diary .diary-list', main);
    if (!list) { prev = null; return; }
    const now = list.querySelectorAll('tbody tr').length;
    const delta = prev === null ? 0 : now - prev;
    prev = now;
    if (delta) announce(delta > 1 ? 'Записи додано' : delta === 1 ? 'Запис додано' : 'Запис видалено');
  }).observe(main, { childList: true, subtree: true });
}

export function initA11y(): void {
  const main = $<HTMLElement>('main#top');
  if (!main) return;
  setupSkip(main);
  setupBanner(main);
  setupMetronome();
  setupTheme();
  labelContent(main);
  setupLive(main);
  let scheduled = false;
  new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => { scheduled = false; labelContent(main); });
  }).observe(main, { childList: true, subtree: true });
}
