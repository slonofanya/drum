type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | boolean | number | ((e: Event) => void) | undefined>;

/** Створює елемент; рядки вставляються лише як текст (без HTML). */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    } else if (k === 'class') el.className = String(v);
    else if (k === 'value') (el as unknown as HTMLInputElement).value = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return el;
}

const INLINE = /\\(.)|\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`/g;

/** Мінімальний inline-markdown: посилання, **жирний**, *курсив*, `код`, екранування. */
export function inline(text: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) frag.append(text.slice(last, at));
    if (m[1] !== undefined) frag.append(m[1]);
    else if (m[2] !== undefined) {
      frag.append(h('a', { href: m[3], target: '_blank', rel: 'noopener noreferrer' }, m[2]));
    } else if (m[4] !== undefined) frag.append(h('strong', {}, m[4]));
    else if (m[5] !== undefined) frag.append(h('em', {}, m[5]));
    else if (m[6] !== undefined) frag.append(h('code', {}, m[6]));
    last = at + m[0].length;
  }
  if (last < text.length) frag.append(text.slice(last));
  return frag;
}

export function clear(el: Element): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

let uid = 0;
export const nextId = (p: string): string => `${p}-${++uid}`;
