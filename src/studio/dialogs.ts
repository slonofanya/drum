import { h } from '../dom';

function modal(build: (done: (v: unknown) => void, dlg: HTMLDialogElement) => HTMLElement[]): Promise<unknown> {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'dlg' });
    let result: unknown = null;
    const done = (v: unknown) => { result = v; dlg.close(); };
    dlg.append(...build(done, dlg));
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

/** Підтвердження дії; true лише при явній згоді. */
export function confirmDialog(text: string, okLabel = 'Так', danger = false): Promise<boolean> {
  return modal((done) => [
    h('p', {}, text),
    h('div', { class: 'dlg-actions' },
      h('button', { type: 'button', class: 'st-btn', onclick: () => done(false) }, 'Скасувати'),
      h('button', { type: 'button', class: `st-btn${danger ? ' danger' : ' primary'}`, onclick: () => done(true), autofocus: true }, okLabel)),
  ]).then((v) => v === true);
}

/** Запит назви; повертає обрізаний рядок або null. */
export function nameDialog(title: string, initial: string, okLabel: string): Promise<string | null> {
  return modal((done) => {
    const input = h('input', { type: 'text', maxlength: '60', required: true, value: initial, 'aria-label': 'Назва пресета', class: 'st-input' });
    const err = h('p', { class: 'st-err', role: 'alert' });
    const form = h('form', { method: 'dialog' }, h('p', {}, title), input, err,
      h('div', { class: 'dlg-actions' },
        h('button', { type: 'button', class: 'st-btn', onclick: () => done(null) }, 'Скасувати'),
        h('button', { type: 'submit', class: 'st-btn primary' }, okLabel)));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const n = input.value.trim().slice(0, 60);
      if (!n) { err.textContent = 'Вкажіть назву.'; return; }
      done(n);
    });
    queueMicrotask(() => input.select());
    return [form];
  }).then((v) => (typeof v === 'string' ? v : null));
}
