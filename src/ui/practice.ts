import { h, nextId } from '../dom';
import { getGoals, getState, resetAll, subscribe, update } from '../state';
import { goalsOn, progress, streak } from '../practice';
import { daysWord, minutesWord, sanitizeGoals, today } from '../validate';

function bar(label: string, value: number, max: number, text: string): HTMLElement {
  const id = nextId('pb');
  return h('div', { class: 'pbar' },
    h('label', { for: id }, label),
    h('progress', { id, max: Math.max(1, max), value: Math.min(value, Math.max(1, max)) }, text),
    h('span', { class: 'pbar-text' }, text));
}

function summary(): HTMLElement {
  const box = h('div', { class: 'summary' });
  const paint = () => {
    const t = today();
    const d = getState().diary;
    const s = streak(d, t);
    const p = progress(d, t);
    const g = getGoals();
    const parts: HTMLElement[] = [
      h('p', { class: 'streak' }, h('strong', {}, `Серія: ${daysWord(s.days)}`),
        s.days === 0 ? ' Позайматайтеся сьогодні — і серія почнеться.' : s.practicedToday ? ' Сьогодні вже займались.' : ' Сьогодні ще не займались.',
        s.restUsedThisWeek ? ' День відпочинку використано.' : ''),
    ];
    if (g.minutesPerDay > 0) {
      parts.push(bar('Ціль на сьогодні', p.todayMin, g.minutesPerDay, `Ціль на сьогодні: ${p.todayMin} з ${minutesWord(g.minutesPerDay)}`));
    }
    if (g.daysPerWeek > 0) {
      parts.push(bar('Ціль на тиждень', p.weekDays, g.daysPerWeek, `Цей тиждень: ${p.weekDays} з ${daysWord(g.daysPerWeek)}`));
    }
    if (!goalsOn(g)) parts.push(h('p', { class: 'empty' }, 'Ціль не задано — вкажіть її нижче.'));
    box.replaceChildren(...parts);
  };
  subscribe(paint);
  paint();
  return box;
}

function goalsForm(): HTMLElement {
  const g = getGoals();
  const idA = nextId('g');
  const idB = nextId('g');
  const a = h('input', { id: idA, type: 'number', min: 0, max: 600, value: g.minutesPerDay, inputmode: 'numeric' }) as HTMLInputElement;
  const b = h('input', { id: idB, type: 'number', min: 0, max: 7, value: g.daysPerWeek, inputmode: 'numeric' }) as HTMLInputElement;
  const msg = h('p', { role: 'status' });
  const form = h('form', { class: 'add-form', novalidate: true }, h('h3', {}, 'Цілі'),
    h('div', { class: 'field' }, h('label', { for: idA }, 'Хвилин на день (0 — без цілі)'), a),
    h('div', { class: 'field' }, h('label', { for: idB }, 'Днів на тиждень (0 — без цілі)'), b),
    h('button', { type: 'submit', class: 'btn primary' }, 'Зберегти цілі'), msg);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const goals = sanitizeGoals({ minutesPerDay: a.valueAsNumber, daysPerWeek: b.valueAsNumber });
    a.value = String(goals.minutesPerDay);
    b.value = String(goals.daysPerWeek);
    update((st) => { st.goals = goals; });
    msg.textContent = 'Цілі збережено.';
  });
  return form;
}

function eraseBlock(): HTMLElement {
  const msg = h('p', { role: 'status' });
  const dlg = h('dialog', { 'aria-labelledby': 'erase-title', class: 'dlg' }) as HTMLDialogElement;
  const cancel = h('button', { type: 'button', class: 'btn' }, 'Скасувати');
  const ok = h('button', { type: 'button', class: 'btn danger' }, 'Так, стерти все');
  dlg.append(h('h3', { id: 'erase-title' }, 'Стерти всі дані?'),
    h('p', {}, 'Буде видалено щоденник, пісні, матеріали, прогрес уроків, цілі й рутини. Це не можна скасувати. Спершу зробіть резервну копію.'),
    h('div', { class: 'dlg-actions' }, cancel, ok));
  const open = h('button', { type: 'button', class: 'btn danger' }, 'Стерти всі дані') as HTMLButtonElement;
  open.addEventListener('click', () => { dlg.showModal(); cancel.focus(); });
  cancel.addEventListener('click', () => dlg.close());
  dlg.addEventListener('close', () => open.focus());
  ok.addEventListener('click', () => {
    dlg.close();
    resetAll();
    msg.textContent = 'Усі дані стерто.';
  });
  return h('div', { class: 'erase' }, h('h3', {}, 'Небезпечна зона'),
    h('p', { class: 'empty' }, 'Дані зберігаються лише у вашому браузері. Тут їх можна стерти повністю.'), open, dlg, msg);
}

export function practice(): HTMLElement {
  return h('section', { id: 'practice', 'aria-labelledby': 'h-practice' },
    h('h2', { id: 'h-practice' }, 'Практика'),
    h('p', { class: 'empty' }, 'День зараховується, якщо у щоденнику є хвилини практики (запис лише з BPM без хвилин серію не підтримує). Один пропущений день на тиждень — день відпочинку: серія не обривається.'),
    summary(), goalsForm(), eraseBlock());
}
