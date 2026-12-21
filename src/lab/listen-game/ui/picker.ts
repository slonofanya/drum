/** Пікер пресетів Студії: пошук + дерево категорій (лише читання buildTree/matches зі Студії). */
import { buildTree, countNode, type Preset, type TreeNode } from '../../../studio/presets';
import { h } from './dom';

export function presetPicker(all: () => Preset[], current: () => string, onPick: (p: Preset) => void): HTMLElement {
  const search = h('input', { class: 'lg-sel', type: 'search', placeholder: 'Пошук: назва, стиль, BPM…', 'aria-label': 'Пошук пресета', autocomplete: 'off' });
  const list = h('div', { class: 'lg-tree', role: 'tree' });
  const cur = h('div', { class: 'lg-cur' });
  const wrap = h('div', { class: 'lg-picker' }, cur, search, list);
  const render = (): void => {
    const q = search.value;
    const items = all();
    const p = items.find((x) => x.id === current());
    cur.textContent = p ? `${p.name} · ${p.bpm} BPM` : '—';
    const node = (n: TreeNode): HTMLElement => h('details', { class: 'lg-node', open: q ? true : n.presets.some((x) => x.id === current()) || n.children.some((c) => c.presets.some((x) => x.id === current())) },
      h('summary', {}, `${n.label} (${countNode(n)})`),
      ...n.presets.map(btn), ...n.children.map(node));
    const btn = (x: Preset): HTMLElement => h('button', { class: 'lg-item', type: 'button', role: 'treeitem', 'aria-selected': String(x.id === current()), onclick: () => { onPick(x); render(); } }, x.name, h('small', {}, ` ${x.bpm}`));
    const tree = buildTree(items, q);
    list.replaceChildren(...(tree.length ? tree.map(node) : [h('p', { class: 'mut' }, 'Нічого не знайдено')]));
  };
  search.oninput = render;
  render();
  return wrap;
}
