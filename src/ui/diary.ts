import { h, nextId } from '../dom';
import { section } from '../content';
import { getState, update, subscribe, newId } from '../state';
import { parseBpm, parseMinutes, today } from '../validate';
import { tableEl } from './blocks';
import { diaryIoControls } from './diaryio';

export function diary(): HTMLElement {
  const s = section('diary');
  const t = s.blocks.find((b) => b.type === 'table');
  const head = t && t.type === 'table' ? t.head : ['Дата', 'Урок або пісня', 'BPM', 'Хвилин', 'Що вийшло, що ні'];

  const keys = ['date', 'item', 'bpm', 'minutes', 'notes'] as const;
  const inputs = {} as Record<(typeof keys)[number], HTMLInputElement>;
  const errs = {} as Record<(typeof keys)[number], HTMLElement>;
  const fields = keys.map((k, i) => {
    const id = nextId('d');
    inputs[k] = h('input', {
      id, type: k === 'date' ? 'date' : 'text', autocomplete: 'off',
      inputmode: k === 'bpm' || k === 'minutes' ? 'decimal' : undefined,
    });
    errs[k] = h('span', { class: 'err', role: 'alert' });
    return h('div', { class: 'field' }, h('label', { for: id }, head[i] + (k === 'item' ? ' *' : '')), inputs[k], errs[k]);
  });
  inputs.date.value = today();

  const form = h('form', { class: 'add-form', novalidate: true }, h('h3', {}, 'Додати запис'), ...fields,
    h('button', { type: 'submit', class: 'btn primary' }, 'Додати'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = Object.fromEntries(keys.map((k) => [k, inputs[k].value.trim()])) as Record<(typeof keys)[number], string>;
    errs.date.textContent = v.date ? '' : 'Вкажіть дату';
    errs.item.textContent = v.item ? '' : 'Обов’язкове поле';
    errs.bpm.textContent = !v.bpm || parseBpm(v.bpm) !== null ? '' : 'BPM: число від 20 до 300';
    errs.minutes.textContent = parseMinutes(v.minutes) ? '' : 'Хвилини: число від 0';
    if (keys.some((k) => errs[k].textContent)) return;
    update((st) => { st.diary.push({ id: newId(), ...v }); });
    form.reset();
    inputs.date.value = today();
  });

  const list = h('div', { class: 'diary-list' });
  const paint = () => {
    const items = [...getState().diary].reverse().sort((a, b) => b.date.localeCompare(a.date));
    if (!items.length) { list.replaceChildren(h('p', { class: 'empty' }, 'Поки немає записів.')); return; }
    const tbl = tableEl([...head, 'Дії'], items.map((d) => [d.date, d.item, d.bpm, d.minutes, d.notes, '']));
    // Текст вставляється як text (inline лише для статичного контенту), тому замінюємо клітинки на безпечні
    const rows = tbl.querySelectorAll('tbody tr');
    rows.forEach((tr, i) => {
      const d = items[i];
      const cells = tr.querySelectorAll('td');
      [d.date, d.item, d.bpm, d.minutes, d.notes].forEach((val, c) => { cells[c].textContent = val; });
      cells[5].replaceChildren(h('button', { type: 'button', class: 'btn small danger', onclick: () => {
        if (confirm('Видалити запис?')) update((st) => { st.diary = st.diary.filter((x) => x.id !== d.id); });
      } }, 'Видалити'));
    });
    list.replaceChildren(tbl);
  };
  subscribe(paint);
  paint();

  return h('section', { id: 'diary', 'aria-labelledby': 'h-diary' }, h('h2', { id: 'h-diary' }, s.title), list, form, diaryIoControls());
}
