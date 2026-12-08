import { h, nextId } from '../dom';
import { getExercises, getGoals, getState, newId, resetAll, subscribe, update } from '../state';
import { entryMatches, goalsOn, progress, streak, tempoPoints } from '../practice';
import { tempoChart } from './chart';
import { routines } from './routines';
import { BPM_MAX, clampBpm, daysWord, minutesWord, normName, sanitizeExercises, sanitizeGoals, today, MAX_NAME } from '../validate';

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

function exerciseProgress(): HTMLElement {
  const selId = nextId('ex');
  const sel = h('select', { id: selId }) as HTMLSelectElement;
  const out = h('div', { class: 'ex-out' });
  const setBpm = (n: number) => window.dispatchEvent(new CustomEvent('drum:set-bpm', { detail: n }));
  const paintSel = () => {
    const cur = sel.value;
    sel.replaceChildren(...getExercises().map((e) => h('option', { value: e.id }, e.title)));
    if (cur) sel.value = cur;
  };
  const paint = () => {
    const ex = getExercises().find((e) => e.id === sel.value) ?? getExercises()[0];
    if (!ex) { out.replaceChildren(h('p', { class: 'empty' }, 'Немає вправ.')); return; }
    const t = today();
    const pts = tempoPoints(getState().diary, ex, t);
    const total = getState().diary.filter((e) => entryMatches(e, ex) && e.date <= t).length;
    const kids: (HTMLElement | null)[] = [];
    if (!pts.length) {
      kids.push(h('p', { class: 'empty' }, `Для «${ex.title}» ще немає записів із темпом. Додайте запис у щоденнику (записів: ${total}).`));
    } else {
      const best = Math.max(...pts.map((p) => p.bpm));
      const last = pts[pts.length - 1].bpm;
      const next = clampBpm(best + 4);
      kids.push(h('p', {}, h('strong', {}, `Найкращий темп: ${best} BPM`), `. Останній: ${last} BPM.`),
        h('div', { class: 'ex-actions' },
          h('button', { type: 'button', class: 'btn', onclick: () => setBpm(best) }, `Відкрити в метрономі з ${best} BPM`),
          best < BPM_MAX ? h('button', { type: 'button', class: 'btn', onclick: () => setBpm(next) }, `Спробувати ${next} BPM (+4)`) : null));
    }
    kids.push(tempoChart(ex.title, pts));
    out.replaceChildren(...kids.filter((k): k is HTMLElement => !!k));
  };
  sel.addEventListener('change', paint);
  subscribe(() => { paintSel(); paint(); });
  paintSel();
  paint();

  const nid = nextId('ex');
  const name = h('input', { id: nid, type: 'text', maxlength: MAX_NAME, autocomplete: 'off' }) as HTMLInputElement;
  const err = h('span', { class: 'err', role: 'alert' });
  const add = h('form', { class: 'add-form', novalidate: true }, h('h3', {}, 'Власна вправа'),
    h('div', { class: 'field' }, h('label', { for: nid }, 'Назва'), name, err),
    h('button', { type: 'submit', class: 'btn' }, 'Додати вправу'));
  add.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = name.value.trim().slice(0, MAX_NAME);
    if (!v) { err.textContent = 'Вкажіть назву'; return; }
    if (getExercises().some((x) => normName(x.title) === normName(v))) { err.textContent = 'Така вправа вже є'; return; }
    err.textContent = '';
    update((st) => { st.exercises = sanitizeExercises([...getExercises(), { id: `ex-${newId()}`, title: v, kind: 'other' }]); });
    name.value = '';
  });

  return h('div', { class: 'ex-progress' }, h('h3', {}, 'Темп по вправі'),
    h('div', { class: 'field' }, h('label', { for: selId }, 'Вправа'), sel), out, add);
}

export function practice(): HTMLElement {
  return h('section', { id: 'practice', 'aria-labelledby': 'h-practice' },
    h('h2', { id: 'h-practice' }, 'Практика'),
    h('p', { class: 'empty' }, 'День зараховується, якщо у щоденнику є хвилини практики (запис лише з BPM без хвилин серію не підтримує). Один пропущений день на тиждень — день відпочинку: серія не обривається.'),
    summary(), goalsForm(), exerciseProgress(), routines(), eraseBlock());
}
