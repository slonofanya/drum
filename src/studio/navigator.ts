import { h } from '../dom';
import { buildTree, countNode, LEVEL_LABEL, type Preset, type TreeNode } from './presets';
import { loadOpen, saveOpen } from './store';

export interface NavDeps {
  all: () => Preset[];
  currentId: () => string;
  onSelect: (p: Preset) => void;
  onImport?: (opener: HTMLElement) => void;
}
export interface Navigator { el: HTMLElement; render: () => void; reveal: () => void }

export function createNavigator(d: NavDeps): Navigator {
  let query = '';
  const saved = loadOpen();
  const open = saved ?? new Set<string>();
  const persist = () => saveOpen(open);

  const search = h('input', { type: 'search', class: 'st-search', placeholder: 'Пошук: назва, тег, стиль, BPM…', 'aria-label': 'Пошук пресетів', autocomplete: 'off', enterkeyhint: 'search' });
  const clear = h('button', { type: 'button', class: 'st-btn icon', 'aria-label': 'Очистити пошук', hidden: true }, '×');
  const list = h('ul', { class: 'st-tree' });
  const counter = h('p', { class: 'st-navcount' });
  const walk = (n: TreeNode): string[] => [n.key, ...n.children.flatMap(walk)];

  const bar = h('div', { class: 'st-navbar' },
    h('button', { type: 'button', class: 'st-btn small', onclick: () => { for (const n of buildTree(d.all(), query)) walk(n).forEach((k) => open.add(k)); persist(); render(); } }, 'Розгорнути все'),
    h('button', { type: 'button', class: 'st-btn small', onclick: () => { open.clear(); persist(); render(); } }, 'Згорнути все'));

  const importBtn = d.onImport ? h('button', { type: 'button', class: 'st-btn small st-import', onclick: (e) => d.onImport?.(e.currentTarget as HTMLElement) }, '♫ Імпорт з треку') : null;
  const isOpen = (n: TreeNode) => !!query.trim() || open.has(n.key);

  function leaf(p: Preset): HTMLElement {
    const cur = p.id === d.currentId();
    const meta = [p.level ? LEVEL_LABEL[p.level] : '', p.style].filter(Boolean).join(' · ');
    const b = h('button', { type: 'button', class: 'st-leaf', 'aria-current': cur ? 'true' : undefined, 'data-id': p.id, onclick: () => d.onSelect(p) },
      h('span', { class: 'st-leaf-main' }, h('span', { class: 'st-leaf-name' }, p.name), h('span', { class: 'st-leaf-meta' }, meta)),
      h('span', { class: 'st-leaf-bpm' }, String(p.bpm)));
    return h('li', {}, b);
  }
  function branch(n: TreeNode, depth: number): HTMLElement {
    const o = isOpen(n);
    const b = h('button', { type: 'button', class: 'st-node', 'aria-expanded': String(o), 'data-depth': String(depth),
      onclick: () => { if (open.has(n.key)) open.delete(n.key); else open.add(n.key); persist(); render(); } },
      h('span', { class: 'st-caret', 'aria-hidden': 'true' }, o ? '▾' : '▸'), h('span', { class: 'st-node-name' }, n.label), h('span', { class: 'st-count' }, String(countNode(n))));
    const li = h('li', {}, b);
    if (o) li.append(h('ul', {}, ...n.children.map((c) => branch(c, depth + 1)), ...n.presets.map(leaf)));
    return li;
  }

  function render(): void {
    const all = d.all();
    const nodes = buildTree(all, query);
    list.replaceChildren();
    if (!nodes.length) list.append(h('li', { class: 'st-empty' }, 'Нічого не знайдено'));
    for (const n of nodes) list.append(branch(n, 0));
    const shownCount = nodes.reduce((a, n) => a + countNode(n), 0);
    counter.textContent = query.trim() ? `Знайдено: ${shownCount} з ${all.length}` : `Пресетів: ${all.length}`;
  }

  /** Розгортає гілку поточного пресета й прокручує до нього. */
  function reveal(): void {
    const p = d.all().find((x) => x.id === d.currentId());
    if (p) { open.add(p.category); if (p.level) open.add(`${p.category}/${p.level}`); }
    render();
    list.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'center' });
  }

  search.addEventListener('input', () => { query = search.value; clear.hidden = !query; render(); });
  clear.addEventListener('click', () => { search.value = ''; query = ''; clear.hidden = true; render(); search.focus(); });

  const el = h('div', { class: 'st-nav' }, h('div', { class: 'st-searchrow' }, search, clear), importBtn, bar, counter, list);
  if (!saved) { const p = d.all().find((x) => x.id === d.currentId()); if (p) open.add(p.category); }
  render();
  return { el, render, reveal };
}
