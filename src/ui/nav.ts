import { h } from '../dom';
import { book } from '../content';
import { pageHref, pages } from '../router';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface Nav {
  sidebar: HTMLElement;
  burger: HTMLButtonElement;
  overlay: HTMLElement;
  setCurrent(id: string): void;
  close(): void;
}

/** Бічне меню (≥ 900px) і повноекранне меню з гамбургера (мобільне) з фокус-трапом. */
export function createNav(layout: HTMLElement): Nav {
  const mq = window.matchMedia('(min-width: 900px)');
  const links: HTMLAnchorElement[] = [];
  const list = (label: string) => h('nav', { 'aria-label': label },
    h('ul', { class: 'menu-list' }, ...pages.map((p) => {
      const a = h('a', { href: pageHref(p.id) }, p.title) as HTMLAnchorElement;
      links.push(a);
      return h('li', {}, a);
    })));

  const sidebar = h('div', { class: 'sidebar' }, h('p', { class: 'side-title' }, book.title), list('Розділи'));

  const closeBtn = h('button', { type: 'button', class: 'btn menu-close', 'aria-label': 'Закрити меню' }, '✕ Закрити') as HTMLButtonElement;
  const overlay = h('div', { class: 'menu-overlay', id: 'menu-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Меню розділів', hidden: true },
    h('div', { class: 'menu-top' }, h('span', { class: 'side-title' }, book.title), closeBtn),
    list('Розділи (меню)'));

  const burger = h('button', { type: 'button', class: 'btn burger', 'aria-expanded': 'false', 'aria-controls': 'menu-overlay' }, '☰ Меню') as HTMLButtonElement;

  let open = false;
  const setOpen = (v: boolean, restore = true) => {
    if (v === open) return;
    open = v;
    overlay.hidden = !v;
    burger.setAttribute('aria-expanded', String(v));
    document.body.classList.toggle('menu-open', v);
    layout.toggleAttribute('inert', v);
    if (v) closeBtn.focus();
    else if (restore) burger.focus();
  };
  burger.addEventListener('click', () => setOpen(!open));
  closeBtn.addEventListener('click', () => setOpen(false));
  overlay.addEventListener('click', (e) => { if ((e.target as Element).closest('a')) { setOpen(false, false); document.getElementById('top')?.focus(); } });
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); return; }
    if (e.key !== 'Tab') return;
    const f = [...overlay.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  mq.addEventListener('change', () => { if (mq.matches) setOpen(false, false); });

  return {
    sidebar, burger, overlay,
    setCurrent(id) {
      for (const a of links) {
        if (a.getAttribute('href') === pageHref(id)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      }
    },
    close: () => setOpen(false, false),
  };
}
