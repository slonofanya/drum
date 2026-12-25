import { h } from '../../dom';
import type { ParseError } from './parse';
import type { Editor } from './editor';

export interface ApplyOutcome { ok: boolean; errors?: ParseError[]; hints?: string[] }

export interface CodePanel {
  el: HTMLElement;
  /** Оновлює код із сітки (не чіпає текст, поки редактор у фокусі). */
  setCode: (text: string) => void;
  /** Розгортає панель (пряме посилання ?open=code). */
  expand: () => void;
  /** Розміщує панель: під сіткою (десктоп) або шторкою над транспортом (≤600px). */
  place: (desktop: HTMLElement, sheet: HTMLElement) => void;
}

const DEBOUNCE = 600;

export function createCodePanel(hooks: { apply: (text: string) => ApplyOutcome }): CodePanel {
  const mq = window.matchMedia('(max-width: 600px)');
  let open = !mq.matches;
  let ed: Editor | null = null;
  let loading = false;
  let code = '';
  let timer = 0;

  const status = h('span', { class: 'st-code-status', role: 'status' }, 'Синхронізовано');
  const toggle = h('button', { type: 'button', class: 'st-code-head', 'aria-expanded': String(open), 'aria-controls': 'st-code-body' },
    h('span', { class: 'st-code-title' }, '{ } Код Strudel'), status, h('span', { class: 'st-code-caret', 'aria-hidden': 'true' }, '▴'));
  const host = h('div', { class: 'st-code-host' });
  const msg = h('p', { class: 'st-code-msg', 'aria-live': 'polite' });
  const apply = h('button', { type: 'button', class: 'st-btn primary st-code-apply' }, 'Застосувати');
  const body = h('div', { class: 'st-code-body', id: 'st-code-body' }, host, msg,
    h('div', { class: 'st-code-actions' }, apply, h('span', { class: 'st-code-keys' }, 'Ctrl/⌘ + Enter · авто через 0,6 с')));
  const el = h('section', { class: 'st-code', 'aria-label': 'Редактор коду Strudel' }, toggle, body);

  const show = (o: ApplyOutcome | null): void => {
    if (!o) { status.textContent = 'Є непримінені зміни'; el.dataset.state = 'dirty'; return; }
    if (o.ok) {
      status.textContent = 'Синхронізовано';
      el.dataset.state = 'ok';
      msg.textContent = o.hints?.length ? `Підказки: ${o.hints.join('; ')}.` : '';
      msg.classList.remove('err');
      ed?.setErrorLine(null);
    } else {
      const e = o.errors![0];
      status.textContent = `Помилка у рядку ${e.line}`;
      el.dataset.state = 'err';
      msg.textContent = `Рядок ${e.line}, стовпець ${e.col}: ${e.msg}`;
      msg.classList.add('err');
      ed?.setErrorLine(e.line);
    }
  };
  const run = (): void => {
    window.clearTimeout(timer);
    if (!ed) return;
    const text = ed.getValue();
    const o = hooks.apply(text);
    if (o.ok) code = text;
    show(o);
  };

  async function ensureEditor(): Promise<void> {
    if (ed || loading) return;
    loading = true;
    host.textContent = 'Завантаження редактора…';
    try {
      const m = await import('./editor');
      host.textContent = '';
      ed = m.createEditor(host, code, { onChange: () => { show(null); window.clearTimeout(timer); timer = window.setTimeout(run, DEBOUNCE); }, onRun: run });
    } catch {
      host.textContent = 'Не вдалося завантажити редактор.';
    }
    loading = false;
  }

  const paintOpen = (): void => {
    body.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    el.classList.toggle('open', open);
    if (open) void ensureEditor();
  };
  toggle.addEventListener('click', () => { open = !open; paintOpen(); });
  apply.addEventListener('click', run);

  let desk: HTMLElement | null = null;
  let sheet: HTMLElement | null = null;
  const put = (): void => { (mq.matches ? sheet : desk)?.append(el); el.classList.toggle('sheet', mq.matches); };
  mq.addEventListener('change', () => { open = !mq.matches; paintOpen(); put(); });

  paintOpen();
  return {
    el,
    expand: () => { open = true; paintOpen(); },
    setCode: (text) => {
      code = text;
      if (!ed) return;
      if (ed.hasFocus()) return;
      ed.setValue(text);
      show({ ok: true });
    },
    place: (d, s) => { desk = d; sheet = s; put(); },
  };
}
