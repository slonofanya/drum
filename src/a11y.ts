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

function setupSkipAndNav(main: HTMLElement): void {
  if (!$('.skip-link')) {
    const a = document.createElement('a');
    a.className = 'skip-link';
    a.href = '#top';
    a.textContent = 'Перейти до змісту';
    document.body.prepend(a);
  }
  setAttr(main, 'tabindex', '-1');

  const links = $$<HTMLAnchorElement>('header nav a[href^="#"]');
  const setCurrent = (id: string | null) => {
    for (const l of links) {
      if (id && l.getAttribute('href') === `#${id}`) setAttr(l, 'aria-current', 'true');
      else l.removeAttribute('aria-current');
    }
  };

  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]');
    if (!a) return;
    const id = decodeURIComponent(a.getAttribute('href')!.slice(1));
    if (!id) return;
    const target = document.getElementById(id);
    if (!target) return;
    if (id === 'top') {
      setCurrent(null);
      focusTarget(main);
      return;
    }
    const heading = target.matches('h1,h2,h3') ? target : $<HTMLElement>('h2', target);
    focusTarget((heading ?? target) as HTMLElement);
    if (links.includes(a)) setCurrent(id);
  });

  if ('IntersectionObserver' in window) {
    const sections = links
      .map((l) => document.getElementById(l.getAttribute('href')!.slice(1)))
      .filter((s): s is HTMLElement => !!s);
    const visible = new Set<string>();
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (en.isIntersecting) visible.add(en.target.id); else visible.delete(en.target.id);
      }
      const first = sections.find((s) => visible.has(s.id));
      if (first && window.scrollY > 0) setCurrent(first.id);
      else if (!first) setCurrent(null);
    }, { rootMargin: '-120px 0px -60% 0px' });
    sections.forEach((s) => io.observe(s));
  }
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
  const btn = $<HTMLButtonElement>('header .top-row button');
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
  for (const c of $$('.step-grid .cell', main)) {
    // aria-label не дозволений на generic span, тому кожна клітинка отримує роль рядка таблиці.
    if (c.classList.contains('head')) { setAttr(c, 'role', 'columnheader'); continue; }
    setAttr(c, 'role', 'cell');
    if (!c.getAttribute('aria-label')) setAttr(c, 'aria-label', c.getAttribute('title') || 'пауза');
  }
  for (const th of $$('table th', main)) if (!th.hasAttribute('scope')) th.setAttribute('scope', 'col');
}

function setupLive(main: HTMLElement): void {
  const region = document.createElement('div');
  region.className = 'sr-only';
  region.setAttribute('role', 'status');
  region.setAttribute('aria-live', 'polite');
  region.setAttribute('aria-atomic', 'true');
  document.body.append(region);

  const list = $('#diary .diary-list', main);
  if (!list) return;
  const count = () => list.querySelectorAll('tbody tr').length;
  let prev = count();
  let timer: number | undefined;
  new MutationObserver(() => {
    const now = count();
    const delta = now - prev;
    prev = now;
    if (!delta) return;
    region.textContent = delta > 1 ? 'Записи додано' : delta === 1 ? 'Запис додано' : 'Запис видалено';
    window.clearTimeout(timer);
    timer = window.setTimeout(() => { region.textContent = ''; }, 1000);
  }).observe(list, { childList: true });
}

export function initA11y(): void {
  const main = $<HTMLElement>('main#top');
  if (!main) return;
  setupSkipAndNav(main);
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
