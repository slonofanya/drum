import { h, nextId } from '../dom';
import { getExercises, getPractice, getRoutines, newId, savePractice, subscribe, update } from '../state';
import { fmtClock, RoutineTimer } from '../timer';
import {
  BPM_MAX, BPM_MIN, MAX_BLOCKS, MAX_NAME, MAX_ROUTINES, minutesWord, sanitizePractice, sanitizeRoutines, today,
  type Routine, type RoutineBlock,
} from '../validate';

// ---------- Звук / вібрація / Wake Lock (лише локальні API) ----------
let ctx: AudioContext | null = null;
function beep(freq: number, dur = 0.18): void {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = ctx ?? new AC();
    void ctx.resume();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.2, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + dur);
  } catch { /* звук необов'язковий */ }
}

interface WakeSentinel { release(): Promise<void> }
async function lockScreen(): Promise<WakeSentinel | null> {
  const wl = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<WakeSentinel> } }).wakeLock;
  if (!wl) return null;
  try { return await wl.request('screen'); } catch { return null; }
}

// ---------- Редактор ----------
function editor(initial: Routine | null, done: () => void): HTMLElement {
  const blocks: RoutineBlock[] = initial ? initial.blocks.map((b) => ({ ...b })) : [{ label: 'Розминка', minutes: 5 }];
  const nameId = nextId('r');
  const name = h('input', { id: nameId, type: 'text', maxlength: MAX_NAME, autocomplete: 'off', value: initial?.name ?? '' }) as HTMLInputElement;
  const err = h('p', { class: 'err', role: 'alert' });
  const list = h('ol', { class: 'blocks' });
  const exs = getExercises();

  const row = (b: RoutineBlock, i: number) => {
    const sid = nextId('rb');
    const sel = h('select', { id: sid }, h('option', { value: '' }, '— своя назва —'),
      ...exs.map((e) => h('option', { value: e.id, selected: e.id === b.exerciseId }, e.title))) as HTMLSelectElement;
    const lab = h('input', { type: 'text', maxlength: MAX_NAME, value: b.label, 'aria-label': `Назва блоку ${i + 1}` }) as HTMLInputElement;
    const min = h('input', { type: 'number', min: 1, max: 600, value: b.minutes, inputmode: 'numeric', 'aria-label': `Хвилин у блоці ${i + 1}` }) as HTMLInputElement;
    const bpm = h('input', { type: 'number', min: BPM_MIN, max: BPM_MAX, value: b.bpm ?? '', inputmode: 'numeric', 'aria-label': `BPM у блоці ${i + 1} (необов’язково)` }) as HTMLInputElement;
    sel.addEventListener('change', () => {
      const ex = exs.find((e) => e.id === sel.value);
      b.exerciseId = ex?.id;
      if (ex) { b.label = ex.title; lab.value = ex.title; }
    });
    lab.addEventListener('input', () => { b.label = lab.value; });
    min.addEventListener('input', () => { b.minutes = min.valueAsNumber; });
    bpm.addEventListener('input', () => { if (Number.isFinite(bpm.valueAsNumber)) b.bpm = bpm.valueAsNumber; else delete b.bpm; });
    const rm = h('button', { type: 'button', class: 'btn small danger', 'aria-label': `Видалити блок ${i + 1}`, onclick: () => {
      blocks.splice(i, 1);
      paint();
      add.focus();
    } }, 'Видалити');
    return h('li', { class: 'block-row' },
      h('div', { class: 'field' }, h('label', { for: sid }, `Блок ${i + 1}: вправа`), sel),
      h('div', { class: 'field' }, lab), h('div', { class: 'field' }, h('span', { class: 'sub' }, 'Хвилин'), min),
      h('div', { class: 'field' }, h('span', { class: 'sub' }, 'BPM'), bpm), rm);
  };
  const paint = () => list.replaceChildren(...blocks.map(row));
  const add = h('button', { type: 'button', class: 'btn', onclick: () => {
    if (blocks.length >= MAX_BLOCKS) { err.textContent = `Не більше ${MAX_BLOCKS} блоків`; return; }
    blocks.push({ label: 'Новий блок', minutes: 5 });
    paint();
    (list.lastElementChild?.querySelector('select') as HTMLElement | null)?.focus();
  } }, 'Додати блок') as HTMLButtonElement;
  paint();

  const form = h('form', { class: 'add-form', novalidate: true },
    h('h3', {}, initial ? 'Редагувати рутину' : 'Нова рутина'),
    h('div', { class: 'field' }, h('label', { for: nameId }, 'Назва рутини'), name), list, add,
    h('button', { type: 'submit', class: 'btn primary' }, 'Зберегти рутину'),
    h('button', { type: 'button', class: 'btn', onclick: done }, 'Скасувати'), err);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const r = sanitizeRoutines([{ id: initial?.id ?? `r-${newId()}`, name: name.value, blocks }])[0];
    if (!r) { err.textContent = 'Вкажіть назву рутини'; return; }
    if (!r.blocks.length || r.blocks.length !== blocks.length) { err.textContent = 'Кожен блок потребує назви; потрібен хоча б один блок'; return; }
    if (!initial && getRoutines().length >= MAX_ROUTINES) { err.textContent = `Не більше ${MAX_ROUTINES} рутин`; return; }
    update((st) => {
      const all = st.routines ?? [];
      st.routines = initial ? all.map((x) => (x.id === r.id ? r : x)) : [...all, r];
    });
    done();
  });
  return form;
}

// ---------- Запуск ----------
function runner(r: Routine, close: () => void): HTMLElement {
  const t = new RoutineTimer(r.blocks);
  const set = getPractice();
  const title = h('h3', { id: 'run-title' }, `Рутина: ${r.name}`);
  const label = h('p', { class: 'run-label' });
  const clock = h('div', { class: 'clock', role: 'timer', 'aria-label': 'Залишилось часу в блоці' });
  const live = h('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const pause = h('button', { type: 'button', class: 'btn' }, 'Пауза') as HTMLButtonElement;
  const next = h('button', { type: 'button', class: 'btn' }, 'Далі') as HTMLButtonElement;
  const stop = h('button', { type: 'button', class: 'btn danger' }, 'Зупинити') as HTMLButtonElement;
  const after = h('div', { class: 'run-after' });
  const note = h('p', { class: 'empty' });
  let lock: WakeSentinel | null = null;
  let iv = 0;

  const announceBlock = () => {
    const b = r.blocks[t.index];
    const n = t.index + 1;
    live.textContent = `Блок ${n} з ${r.blocks.length}: ${b.label}, ${minutesWord(b.minutes)}${b.bpm ? `, ${b.bpm} BPM` : ''}`;
    if (set.sound) beep(880);
    if (set.vibrate && 'vibrate' in navigator) navigator.vibrate(150);
  };
  const paint = () => {
    const b = r.blocks[t.index];
    label.textContent = t.done ? 'Рутину завершено' : `Блок ${t.index + 1} з ${r.blocks.length}: ${b.label}${b.bpm ? ` — ${b.bpm} BPM` : ''}`;
    clock.textContent = t.done ? '00:00' : fmtClock(t.remaining());
  };
  const end = () => {
    window.clearInterval(iv);
    void lock?.release();
    lock = null;
    pause.disabled = next.disabled = stop.disabled = true;
    live.textContent = 'Рутину завершено';
    if (set.sound) { beep(660); window.setTimeout(() => beep(880), 220); }
    if (set.vibrate && 'vibrate' in navigator) navigator.vibrate([200, 100, 200]);
    const toLog = r.blocks.map((b, i) => ({ b, min: Math.round(t.spent[i] / 6000) / 10 })).filter((x) => x.min > 0);
    const log = h('button', { type: 'button', class: 'btn primary' }, 'Записати сесію в щоденник') as HTMLButtonElement;
    const msg = h('p', { role: 'status' });
    log.disabled = !toLog.length;
    log.addEventListener('click', () => {
      update((st) => {
        for (const x of toLog) {
          st.diary.push({
            id: newId(), date: today(), item: x.b.label, bpm: x.b.bpm ? String(x.b.bpm) : '', minutes: String(x.min),
            notes: `Рутина: ${r.name}`, ...(x.b.exerciseId ? { exerciseId: x.b.exerciseId } : {}),
          });
        }
      });
      log.disabled = true;
      msg.textContent = `Записано блоків: ${toLog.length}.`;
    });
    after.replaceChildren(log, h('button', { type: 'button', class: 'btn', onclick: close }, 'Закрити'), msg);
    paint();
    log.focus();
  };
  t.onBlock = () => { announceBlock(); paint(); };
  t.onEnd = end;

  pause.addEventListener('click', () => {
    if (t.paused) { t.resume(); pause.textContent = 'Пауза'; live.textContent = 'Продовжено'; }
    else { t.pause(); pause.textContent = 'Продовжити'; live.textContent = 'Пауза'; }
    paint();
  });
  next.addEventListener('click', () => { t.next(); paint(); });
  stop.addEventListener('click', () => { t.stop(); end(); });
  const onVis = () => { if (!document.hidden) { t.tick(); paint(); if (set.wakeLock && !lock && !t.done) void lockScreen().then((l) => { lock = l; }); } };
  document.addEventListener('visibilitychange', onVis);
  iv = window.setInterval(() => { t.tick(); if (!t.done) paint(); }, 250);

  const box = h('div', { class: 'runner', role: 'group', 'aria-labelledby': 'run-title' }, title, label, clock, live,
    h('div', { class: 'run-actions' }, pause, next, stop), note, after);
  const origRemove = box.remove.bind(box);
  box.remove = () => { window.clearInterval(iv); document.removeEventListener('visibilitychange', onVis); void lock?.release(); origRemove(); };

  if (set.wakeLock) {
    void lockScreen().then((l) => {
      lock = l;
      if (!l) note.textContent = 'Екран може згаснути: утримання екрана недоступне на цьому пристрої.';
    });
  }
  announceBlock();
  paint();
  return box;
}

export function routines(): HTMLElement {
  const host = h('div', { class: 'routines' });
  const stage = h('div', { class: 'routine-stage' });
  const msg = h('p', { role: 'status' });
  let busy = false;

  const settings = () => {
    const cur = getPractice();
    const box = (id: string, label: string, key: 'sound' | 'vibrate' | 'wakeLock', hint = '') => {
      const i = h('input', { type: 'checkbox', id, checked: cur[key] }) as HTMLInputElement;
      i.checked = cur[key];
      i.addEventListener('change', () => { savePractice(sanitizePractice({ ...getPractice(), [key]: i.checked })); });
      return h('div', { class: 'mfield check' }, i, h('label', { for: id }, label + hint));
    };
    return h('fieldset', { class: 'mgroup' }, h('legend', {}, 'Налаштування таймера'),
      box(nextId('p'), 'Звуковий сигнал на зміні блоку', 'sound'),
      box(nextId('p'), 'Вібрація', 'vibrate', ' (не на всіх пристроях)'),
      box(nextId('p'), 'Не гасити екран під час рутини', 'wakeLock', ' (якщо підтримується)'));
  };

  const closeStage = (focus?: HTMLElement | null) => {
    stage.querySelector('.runner')?.remove();
    stage.replaceChildren();
    busy = false;
    paint();
    focus?.focus();
  };
  const paint = () => {
    if (busy) return;
    const rs = getRoutines();
    const newBtn = h('button', { type: 'button', class: 'btn', onclick: () => {
      busy = true;
      const ed = editor(null, () => closeStage(newBtn));
      stage.replaceChildren(ed);
      (ed.querySelector('input') as HTMLElement).focus();
    } }, 'Нова рутина') as HTMLButtonElement;
    const items = rs.map((r) => {
      const total = r.blocks.reduce((s, b) => s + b.minutes, 0);
      const startBtn = h('button', { type: 'button', class: 'btn primary', disabled: !r.blocks.length, onclick: () => {
        busy = true;
        host.querySelector('.rlist')?.setAttribute('hidden', '');
        const run = runner(r, () => { host.querySelector('.rlist')?.removeAttribute('hidden'); closeStage(startBtn); });
        stage.replaceChildren(run);
        (run.querySelector('button') as HTMLElement).focus();
      } }, 'Розпочати рутину') as HTMLButtonElement;
      return h('li', { class: 'routine' },
        h('strong', {}, r.name), ` — ${r.blocks.length} бл., ${minutesWord(total)}. `, startBtn,
        h('button', { type: 'button', class: 'btn small', 'aria-label': `Редагувати рутину ${r.name}`, onclick: () => {
          busy = true;
          stage.replaceChildren(editor(r, () => closeStage()));
          (stage.querySelector('input') as HTMLElement).focus();
        } }, 'Редагувати'),
        h('button', { type: 'button', class: 'btn small danger', 'aria-label': `Видалити рутину ${r.name}`, onclick: () => {
          if (!confirm(`Видалити рутину «${r.name}»?`)) return;
          update((st) => { st.routines = (st.routines ?? []).filter((x) => x.id !== r.id); });
          msg.textContent = 'Рутину видалено.';
        } }, 'Видалити'));
    });
    host.replaceChildren(
      h('div', { class: 'rlist' }, rs.length ? h('ul', { class: 'rl' }, ...items) : h('p', { class: 'empty' }, 'Рутин поки немає. Зберіть послідовність блоків — вправа, хвилини, темп.'), newBtn),
      settings(), stage, msg);
  };
  subscribe(paint);
  paint();
  return h('div', { class: 'routines-wrap' }, h('h3', {}, 'Рутини з таймером'), host);
}
