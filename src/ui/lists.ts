import { h, nextId } from '../dom';
import { section } from '../content';
import { getState, update, subscribe, newId, type Song, type Material } from '../state';
import { parseBpm } from '../validate';
import { renderBlocks } from './blocks';
import { songPlayer, type PlayerHandle } from './player';

interface Field {
  key: string;
  label: string;
  kind: 'text' | 'bpm' | 'select' | 'link';
  required?: boolean;
  options?: string[];
}
type Item = { id: string } & Record<string, string | number>;

const STATUSES = ['Хочу', 'Вчу', 'Вмію'];

function cellView(f: Field, v: string | number): Node {
  const s = String(v);
  if (f.kind === 'link' && /^https?:\/\//i.test(s)) {
    return h('a', { href: s, target: '_blank', rel: 'noopener noreferrer' }, s);
  }
  return document.createTextNode(s);
}

function input(f: Field, value: string, id: string): HTMLInputElement | HTMLSelectElement {
  if (f.kind === 'select') {
    const sel = h('select', { id });
    const opts = f.options!.includes(value) || !value ? f.options! : [value, ...f.options!];
    for (const o of opts) sel.append(h('option', { value: o }, o));
    sel.value = value || opts[0];
    return sel;
  }
  return h('input', { id, type: 'text', value, inputmode: f.kind === 'bpm' ? 'decimal' : undefined, autocomplete: 'off' });
}

/** Повертає значення або null + показує помилку. */
function collect(fields: Field[], inputs: Record<string, HTMLInputElement | HTMLSelectElement>,
  errs: Record<string, HTMLElement>, original?: Item): Record<string, string | number> | null {
  const out: Record<string, string | number> = {};
  let ok = true;
  for (const f of fields) {
    const v = inputs[f.key].value.trim();
    let err = '';
    out[f.key] = v;
    if (f.required && !v) err = 'Обов’язкове поле';
    else if (f.kind === 'bpm') {
      if (original && String(original[f.key]) === v) out[f.key] = original[f.key];
      else {
        const n = parseBpm(v);
        if (n === null) err = 'BPM: число від 20 до 300';
        else out[f.key] = n;
      }
    }
    errs[f.key].textContent = err;
    if (err) ok = false;
  }
  return ok ? out : null;
}

function editableList(opts: {
  id: string; fields: Field[]; get: () => Item[]; save: (items: Item[]) => void; empty: string; addLabel: string;
}): { tbody: HTMLElement; form: HTMLElement; refresh: () => void } {
  const { fields } = opts;
  const tbody = h('tbody');
  const refresh = () => {
    tbody.replaceChildren();
    const items = opts.get();
    if (!items.length) {
      tbody.append(h('tr', {}, h('td', { colspan: fields.length + 1, class: 'empty' }, opts.empty)));
    }
    for (const it of items) tbody.append(viewRow(it));
  };

  function viewRow(it: Item): HTMLElement {
    const row: HTMLElement = h('tr', {},
      ...fields.map((f) => h('td', { 'data-label': f.label }, cellView(f, it[f.key]))),
      h('td', { class: 'actions' },
        h('button', { type: 'button', class: 'btn small', onclick: () => row.replaceWith(editRow(it)) }, 'Редагувати'),
        h('button', { type: 'button', class: 'btn small danger', onclick: () => {
          if (confirm('Видалити рядок?')) opts.save(opts.get().filter((x) => x.id !== it.id));
        } }, 'Видалити')));
    return row;
  }

  function editRow(it: Item): HTMLElement {
    const inputs: Record<string, HTMLInputElement | HTMLSelectElement> = {};
    const errs: Record<string, HTMLElement> = {};
    const tds = fields.map((f) => {
      const id = nextId('f');
      inputs[f.key] = input(f, String(it[f.key]), id);
      errs[f.key] = h('span', { class: 'err', role: 'alert' });
      return h('td', { 'data-label': f.label },
        h('label', { class: 'sr', for: id }, f.label), inputs[f.key], errs[f.key]);
    });
    return h('tr', { class: 'editing' }, ...tds, h('td', { class: 'actions' },
      h('button', { type: 'button', class: 'btn small primary', onclick: () => {
        const v = collect(fields, inputs, errs, it);
        if (v) opts.save(opts.get().map((x) => (x.id === it.id ? { ...x, ...v } : x)));
      } }, 'Зберегти'),
      h('button', { type: 'button', class: 'btn small', onclick: () => refresh() }, 'Скасувати')));
  }

  const inputs: Record<string, HTMLInputElement | HTMLSelectElement> = {};
  const errs: Record<string, HTMLElement> = {};
  const form = h('form', { class: 'add-form', novalidate: true, autocomplete: 'off' },
    h('h3', {}, opts.addLabel),
    ...fields.map((f) => {
      const id = nextId('a');
      inputs[f.key] = input(f, f.kind === 'select' ? f.options![0] : '', id);
      errs[f.key] = h('span', { class: 'err', role: 'alert' });
      return h('div', { class: 'field' }, h('label', { for: id }, f.label + (f.required ? ' *' : '')), inputs[f.key], errs[f.key]);
    }),
    h('button', { type: 'submit', class: 'btn primary' }, 'Додати'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = collect(fields, inputs, errs);
    if (!v) return;
    opts.save([...opts.get(), { id: newId(), ...v } as Item]);
    form.reset();
  });
  return { tbody, form, refresh: refresh };
}

function wrap(id: string, title: string, intro: Node[], head: string[], list: ReturnType<typeof editableList>): HTMLElement {
  return h('section', { id, 'aria-labelledby': `h-${id}` },
    h('h2', { id: `h-${id}` }, title), ...intro,
    h('div', { class: 'table-wrap editable', tabindex: '0', role: 'region', 'aria-label': 'Таблиця (прокручується)' },
      h('table', {},
        h('thead', {}, h('tr', {}, ...head.map((c) => h('th', { scope: 'col' }, c)), h('th', { scope: 'col' }, 'Дії'))),
        list.tbody)),
    list.form);
}

function tableHead(id: string): string[] {
  const t = section(id).blocks.find((b) => b.type === 'table');
  return t && t.type === 'table' ? t.head : [];
}

export function songs(): HTMLElement {
  const s = section('songs');
  const head = tableHead('songs');
  const fields: Field[] = [
    { key: 'title', label: head[0], kind: 'text', required: true },
    { key: 'artist', label: head[1], kind: 'text' },
    { key: 'bpm', label: head[2], kind: 'bpm', required: true },
    { key: 'status', label: head[3], kind: 'select', options: STATUSES },
    { key: 'notes', label: head[4], kind: 'text' },
  ];
  const list = editableList({
    id: 'songs', fields, empty: 'Поки немає пісень.', addLabel: 'Додати пісню',
    get: () => getState().songs as unknown as Item[],
    save: (items) => update((st) => { st.songs = items as unknown as Song[]; }),
  });
  subscribe(list.refresh);
  list.refresh();

  // Програвачі: по одному на пісню; вузли зберігаються між оновленнями стану, щоб не переривати відтворення.
  const players = new Map<string, PlayerHandle>();
  const box = h('div', { class: 'players' });
  const reconcile = () => {
    const all = getState().songs;
    const ids = new Set(all.map((x) => x.id));
    for (const [id, p] of [...players]) if (!ids.has(id)) { p.destroy(); p.el.remove(); players.delete(id); }
    for (const song of all) {
      const have = players.get(song.id);
      if (have) { have.sync(song); continue; }
      const p = songPlayer(song, (patch) => update((st) => {
        const t = st.songs.find((x) => x.id === song.id);
        if (!t) return;
        if ('pattern' in patch) { if (patch.pattern) t.pattern = patch.pattern; else delete t.pattern; }
        if ('playerBpm' in patch) { if (patch.playerBpm !== undefined) t.playerBpm = patch.playerBpm; else delete t.playerBpm; }
      }));
      players.set(song.id, p);
    }
    const want: Node[] = all.map((x) => players.get(x.id)!.el);
    if (!all.length) want.push(h('p', { class: 'empty' }, 'Додайте пісню, щоб з’явився програвач.'));
    const same = want.length === box.childNodes.length && want.every((n, i) => box.childNodes[i] === n);
    if (!same) box.replaceChildren(...want); // без зайвих переміщень вузлів: інакше губиться фокус
  };
  subscribe(reconcile);
  reconcile();
  const sec = wrap('songs', s.title, renderBlocks(s.blocks.filter((b) => b.type !== 'table')), head, list);
  sec.append(h('h3', {}, 'Програвач пісень'),
    h('p', { class: 'pl-hint' }, 'Ритми взято з розділу «Рудименти та ритми». Змінюйте клітинки, темп і кількість тактів; правки зберігаються в цьому браузері.'),
    box);
  return sec;
}

export function materials(): HTMLElement {
  const s = section('materials');
  const head = tableHead('materials');
  const fields: Field[] = [
    { key: 'name', label: head[0], kind: 'text', required: true },
    { key: 'type', label: head[1], kind: 'text' },
    { key: 'link', label: head[2], kind: 'link' },
    { key: 'notes', label: head[3], kind: 'text' },
  ];
  const list = editableList({
    id: 'materials', fields, empty: 'Поки порожньо.', addLabel: 'Додати матеріал',
    get: () => getState().materials as unknown as Item[],
    save: (items) => update((st) => { st.materials = items as unknown as Material[]; }),
  });
  subscribe(list.refresh);
  list.refresh();
  return wrap('materials', s.title, renderBlocks(s.blocks.filter((b) => b.type !== 'table')), head, list);
}
