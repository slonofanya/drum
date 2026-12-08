import { h } from '../dom';
import { section, type Block } from '../content';
import { renderBlock } from './blocks';

interface Mark { cls: string; sym: string; name: string }
interface RowInfo { label: string; short: string; hit: Mark }

const ROWS: Record<string, RowInfo> = {
  HH: { label: 'Хет', short: 'Хет', hit: { cls: 'cym', sym: '✕', name: 'хет' } },
  RD: { label: 'Райд', short: 'Райд', hit: { cls: 'cym', sym: '✕', name: 'райд' } },
  SD: { label: 'Малий', short: 'Малий', hit: { cls: 'drum', sym: '●', name: 'малий' } },
  RS: { label: 'Обідок (RS)', short: 'Обідок', hit: { cls: 'rim', sym: '◐', name: 'обідок' } },
  BD: { label: 'Бочка', short: 'Бочка', hit: { cls: 'kick', sym: '■', name: 'бочка' } },
  HF: { label: 'Хет ногою (HF)', short: 'Хет ногою', hit: { cls: 'foot', sym: '▲', name: 'хет ногою' } },
};
const FALLBACK: Record<string, Mark> = {
  x: { cls: 'cym', sym: '✕', name: 'тарілка' },
  o: { cls: 'drum', sym: '●', name: 'барабан' },
};
const REST: Mark = { cls: 'rest', sym: '·', name: 'пауза' };

function markFor(code: string, t: string): Mark {
  if (t === '.') return REST;
  if (t === 'x' || t === 'o') return ROWS[code]?.hit ?? FALLBACK[t];
  return { cls: 'rest', sym: t, name: t };
}

export function parseGrid(lines: string[]) {
  const steps = (lines[0] ?? '').trim().split(/\s+/).filter(Boolean);
  const rows = lines.slice(1).map((line) => {
    const [code = '', ...rest] = line.trim().split(/\s+/);
    return { code, cells: steps.map((_, i) => rest[i] ?? '.') };
  }).filter((r) => r.code);
  let beat = '';
  const names = steps.map((t) => {
    if (/^\d+$/.test(t)) { beat = t; return t; }
    return beat ? `${beat} ${t}` : t;
  });
  return { steps, rows, names };
}

function describe(lines: string[]): string {
  const { rows, names } = parseGrid(lines);
  const parts = rows.map((r) => {
    const hits = r.cells.flatMap((t, i) => (t === '.' ? [] : [names[i]]));
    return `${ROWS[r.code]?.label ?? r.code}: ${hits.length ? hits.join(', ') : 'немає ударів'}`;
  });
  return `Кроки: ${parts.join('; ')}.`;
}

function legend(lines: string[]): HTMLElement {
  const seen = new Map<string, Mark>();
  for (const r of parseGrid(lines).rows) {
    if (r.cells.some((t) => t !== '.')) {
      const t = r.cells.find((c) => c !== '.') as string;
      const m = markFor(r.code, t);
      seen.set(`${m.cls}${m.sym}`, m);
    }
  }
  seen.set('rest', REST);
  return h('ul', { class: 'legend', 'aria-hidden': 'true' },
    ...[...seen.values()].map((m) => h('li', {}, `${m.sym} ${m.name}`)));
}

function visualGrid(lines: string[], descId: string): HTMLElement {
  const { steps, rows } = parseGrid(lines);
  const group = steps.length === 12 ? 3 : 4;
  const cell = (cls: string, text: string, i: number) =>
    h('span', { class: `cell ${cls}${i % group === 0 ? ' beat' : ''}`, 'aria-hidden': 'true' }, text);
  const grid = h('div', { class: 'step-grid', style: `--steps:${steps.length}`, role: 'group', 'aria-describedby': descId });
  const row = (label: string, cells: Node[]) => {
    grid.append(h('div', { class: 'row' }, h('span', { class: 'label', 'aria-hidden': 'true' }, label), ...cells));
  };
  row('', steps.map((t, i) => cell('head', t, i)));
  for (const r of rows) {
    row(ROWS[r.code]?.short ?? r.code, r.cells.map((t, i) => {
      const m = markFor(r.code, t);
      return cell(m.cls, m.sym, i);
    }));
  }
  return grid;
}

let uid = 0;

function gridCard(title: string, extra: Block[], lines: string[]): HTMLElement {
  let raw = false;
  const descId = `rhythm-desc-${++uid}`;
  const desc = h('p', { id: descId, class: 'sr-only' }, describe(lines));
  const body = h('div', { class: 'grid-body' });
  const btn = h('button', { type: 'button', class: 'btn small', 'aria-pressed': 'false' }, 'Текст');
  const paint = () => {
    body.replaceChildren(raw ? h('pre', { class: 'raw' }, lines.join('\n')) : visualGrid(lines, descId));
    btn.textContent = raw ? 'Сітка' : 'Текст';
    btn.setAttribute('aria-pressed', String(raw));
  };
  btn.addEventListener('click', () => { raw = !raw; paint(); });
  paint();
  return h('article', { class: 'grid-card' },
    h('div', { class: 'grid-head' }, h('h3', {}, title), btn),
    ...extra.map(renderBlock).filter((n): n is Node => n !== null),
    legend(lines),
    desc,
    body,
  );
}

export function rhythms(): HTMLElement {
  const s = section('rhythms');
  const out: Node[] = [];
  let title = '';
  let extra: Block[] = [];
  for (const b of s.blocks) {
    if (b.type === 'h3') { title = b.text; extra = []; }
    else if (b.type === 'code') out.push(gridCard(title, extra, b.lines));
    else if (title) extra.push(b);
    else { const n = renderBlock(b); if (n) out.push(n); }
  }
  return h('section', { id: 'rhythms', 'aria-labelledby': 'h-rhythms' },
    h('h2', { id: 'h-rhythms' }, s.title), ...out);
}
