const MQ = '(max-width: 899px), (max-height: 520px) and (pointer: coarse)';
const FOCUSABLE = 'button:not([disabled]), input, [href], select, textarea, [tabindex]:not([tabindex="-1"])';

export interface Drawer { open: () => void; close: () => void; isOpen: () => boolean }

/** Slide-over панель на телефоні: Esc, затемнення, ×, свайп вліво, фокус-трап, inert на фоні. */
export function createDrawer(side: HTMLElement, overlay: HTMLElement, opener: HTMLElement, background: HTMLElement[]): Drawer {
  const mq = window.matchMedia(MQ);
  let isOpen = false;

  const setBg = (on: boolean) => { for (const b of background) { if (on) b.setAttribute('inert', ''); else b.removeAttribute('inert'); } };
  /** Закрита панель на телефоні не має отримувати фокус (inert); на десктопі вона завжди видима. */
  const syncInert = () => { side.inert = mq.matches && !isOpen; };
  function open(): void {
    if (!mq.matches || isOpen) return;
    isOpen = true;
    side.classList.add('open');
    overlay.classList.add('show');
    side.setAttribute('role', 'dialog');
    side.setAttribute('aria-modal', 'true');
    side.inert = false;
    setBg(true);
    opener.setAttribute('aria-expanded', 'true');
    side.querySelector<HTMLElement>('.st-search')?.focus({ preventScroll: true });
  }
  function close(): void {
    if (!isOpen) return;
    isOpen = false;
    side.classList.remove('open');
    overlay.classList.remove('show');
    side.removeAttribute('role');
    side.removeAttribute('aria-modal');
    setBg(false);
    syncInert();
    opener.setAttribute('aria-expanded', 'false');
    opener.focus({ preventScroll: true });
  }
  syncInert();
  opener.addEventListener('click', () => (isOpen ? close() : open()));
  overlay.addEventListener('click', close);
  side.querySelector('.st-close')?.addEventListener('click', close);
  mq.addEventListener('change', () => {
    if (!mq.matches && isOpen) { isOpen = false; side.classList.remove('open'); overlay.classList.remove('show'); side.removeAttribute('aria-modal'); side.removeAttribute('role'); setBg(false); opener.setAttribute('aria-expanded', 'false'); }
    syncInert();
  });
  side.addEventListener('keydown', (e) => {
    if (!isOpen) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    if (e.key !== 'Tab') return;
    const f = [...side.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });

  // Свайп вліво по панелі закриває її.
  let sx = 0; let sy = 0; let tracking = false;
  side.addEventListener('pointerdown', (e) => { if (isOpen && e.pointerType !== 'mouse') { sx = e.clientX; sy = e.clientY; tracking = true; } });
  side.addEventListener('pointermove', (e) => {
    if (!tracking) return;
    const dx = e.clientX - sx;
    if (dx < -70 && Math.abs(dx) > Math.abs(e.clientY - sy) * 1.5) { tracking = false; close(); }
  });
  for (const ev of ['pointerup', 'pointercancel']) side.addEventListener(ev, () => { tracking = false; });

  return { open, close, isOpen: () => isOpen };
}
