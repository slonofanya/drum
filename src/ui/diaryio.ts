import { h } from '../dom';
import { getState, getExercises, update, subscribe } from '../state';
import type { DiaryEntry } from '../state';
import {
  normName, parseBpm, parseMinutes, sanitizeExercises, sanitizeGoals, sanitizeRoutines, today,
  type Exercise, type Goals, type Routine,
} from '../validate';

export interface DiaryExport {
  v: 1; note: string; exportedAt: string; diary: DiaryEntry[]; exercises?: Exercise[]; goals?: Goals; routines?: Routine[];
}
export interface Extras { exercises: Exercise[]; goals?: Goals; routines: Routine[] }
export type ParseResult = { ok: false; error: string } | { ok: true; valid: DiaryEntry[]; skipped: number; extras: Extras };

const PRIVACY_NOTE = 'Файл містить історію вашої практики (особисті дані). Зберігайте його в безпечному місці.';

const MAX_BYTES = 1048576;
const FIELDS = ['id', 'date', 'item', 'bpm', 'minutes', 'notes'] as const;
const NOT_DIARY = 'Це не файл щоденника';

export function buildExport(diary: DiaryEntry[], now: Date = new Date()): DiaryExport {
  const st = getState();
  return {
    v: 1,
    note: PRIVACY_NOTE,
    exportedAt: now.toISOString(),
    diary: diary.map((d) => ({
      id: d.id, date: d.date, item: d.item, bpm: d.bpm, minutes: d.minutes, notes: d.notes,
      ...(d.exerciseId ? { exerciseId: d.exerciseId } : {}),
    })),
    exercises: getExercises(),
    goals: st.goals,
    routines: st.routines ?? [],
  };
}

export const exportFileName = (): string => `drum-diary-${today()}.json`;

export function parseImport(text: string): ParseResult {
  const src = text.replace(/^﻿/, '');
  if (!src.trim()) return { ok: false, error: `${NOT_DIARY}: файл порожній.` };
  let data: unknown;
  try { data = JSON.parse(src); } catch { return { ok: false, error: `${NOT_DIARY}: некоректний JSON.` }; }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { ok: false, error: `${NOT_DIARY}: очікується об’єкт із полем diary.` };
  }
  const o = data as Record<string, unknown>;
  if (!Array.isArray(o.diary)) return { ok: false, error: `${NOT_DIARY}: немає списку diary.` };
  if (o.v !== 1) return { ok: false, error: 'Непідтримувана версія файлу (потрібна v: 1).' };

  const valid: DiaryEntry[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const raw of o.diary as unknown[]) {
    const r = raw as Record<string, unknown> | null;
    const ok = typeof r === 'object' && r !== null && !Array.isArray(r) && FIELDS.every((k) => typeof r[k] === 'string');
    if (!ok) { skipped++; continue; }
    const e = r as unknown as DiaryEntry;
    if (!e.id || !e.date || !e.item.trim() || (e.bpm.trim() !== '' && parseBpm(e.bpm) === null)
      || !parseMinutes(e.minutes) || seen.has(e.id)) { skipped++; continue; }
    seen.add(e.id);
    const exId = typeof r.exerciseId === 'string' && r.exerciseId ? r.exerciseId.slice(0, 40) : undefined;
    valid.push({ id: e.id, date: e.date, item: e.item, bpm: e.bpm, minutes: e.minutes, notes: e.notes, ...(exId ? { exerciseId: exId } : {}) });
  }
  const extras: Extras = {
    exercises: sanitizeExercises(o.exercises),
    goals: o.goals !== undefined ? sanitizeGoals(o.goals) : undefined,
    routines: sanitizeRoutines(o.routines),
  };
  return { ok: true, valid, skipped, extras };
}

export function diaryIoControls(): HTMLElement {
  const msg = h('p', { role: 'status' });
  const confirmBox = h('div', {});
  const setMsg = (text: string, error = false) => {
    msg.setAttribute('role', error ? 'alert' : 'status');
    msg.className = error ? 'err' : '';
    msg.textContent = text;
  };

  const exportBtn = h('button', { type: 'button', class: 'btn' }, 'Експорт');
  const syncExport = () => { exportBtn.disabled = getState().diary.length === 0; };
  subscribe(syncExport);
  syncExport();
  exportBtn.addEventListener('click', () => {
    try {
      const json = JSON.stringify(buildExport(getState().diary), null, 2);
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = exportFileName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMsg('Файл збережено.');
    } catch {
      setMsg('Не вдалося створити файл експорту.', true);
    }
  });

  const fileInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-label': 'Файл щоденника для імпорту' });
  const importBtn = h('button', { type: 'button', class: 'btn' }, 'Імпорт');
  importBtn.addEventListener('click', () => fileInput.click());

  const showConfirm = (valid: DiaryEntry[], skipped: number, extras: Extras) => {
    const have = new Set(getState().diary.map((d) => d.id));
    const fresh = valid.filter((d) => !have.has(d.id)).length;
    const extraCount = extras.exercises.length + extras.routines.length + (extras.goals ? 1 : 0);
    if (!fresh && !extraCount) {
      confirmBox.replaceChildren();
      setMsg(`Нових записів немає.${skipped ? ` Пропущено некоректних: ${skipped}.` : ''}`);
      return;
    }
    setMsg('');
    const doImport = h('button', { type: 'button', class: 'btn small primary' }, 'Імпортувати');
    const cancel = h('button', { type: 'button', class: 'btn small' }, 'Скасувати');
    cancel.addEventListener('click', () => { confirmBox.replaceChildren(); setMsg(''); });
    doImport.addEventListener('click', () => {
      let added = 0;
      update((st) => {
        // Вправи зливаються за id або нормалізованою назвою; id із файлу переписуються на локальні.
        const exs = [...getExercises()];
        const map = new Map<string, string>();
        for (const ex of extras.exercises) {
          const hit = exs.find((x) => x.id === ex.id || normName(x.title) === normName(ex.title));
          if (hit) map.set(ex.id, hit.id);
          else { exs.push(ex); map.set(ex.id, ex.id); }
        }
        st.exercises = sanitizeExercises(exs);
        if (extras.goals) st.goals = extras.goals;
        if (extras.routines.length) {
          const rs = [...(st.routines ?? [])];
          for (const r of extras.routines) if (!rs.some((x) => x.id === r.id)) rs.push(r);
          st.routines = sanitizeRoutines(rs);
        }
        const ids = new Set(st.diary.map((d) => d.id));
        for (const d of valid) {
          if (ids.has(d.id)) continue;
          const copy = { ...d };
          if (copy.exerciseId) {
            const m = map.get(copy.exerciseId) ?? (st.exercises.some((x) => x.id === copy.exerciseId) ? copy.exerciseId : undefined);
            if (m) copy.exerciseId = m; else delete copy.exerciseId;
          }
          st.diary.push(copy); ids.add(d.id); added++;
        }
      });
      confirmBox.replaceChildren();
      setMsg(`Імпортовано записів: ${added}. Пропущено дублікатів: ${valid.length - added}. Пропущено некоректних: ${skipped}.`);
    });
    confirmBox.replaceChildren(
      h('p', {}, `У файлі ${valid.length} записів, нових ${fresh}${extraCount ? `, також вправ, цілей і рутин: ${extraCount}` : ''} — імпортувати?${skipped ? ` Пропущено некоректних: ${skipped}.` : ''}`),
      doImport, cancel,
    );
  };

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    confirmBox.replaceChildren();
    setMsg('');
    if (!file) return;
    try {
      if (file.size > MAX_BYTES) { setMsg('Файл завеликий (понад 1 МБ).', true); return; }
      let text: string;
      try { text = await file.text(); } catch { setMsg('Не вдалося прочитати файл.', true); return; }
      const res = parseImport(text);
      if (!res.ok) { setMsg(res.error, true); return; }
      showConfirm(res.valid, res.skipped, res.extras);
    } finally {
      fileInput.value = '';
    }
  });

  return h('div', { class: 'diary-io' },
    h('h3', {}, 'Резервна копія'),
    exportBtn, ' ', importBtn, fileInput,
    h('p', { class: 'empty' }, 'Файл містить історію вашої практики — особисті дані. Він зберігається на вашому пристрої поза браузером.'),
    confirmBox, msg);
}
