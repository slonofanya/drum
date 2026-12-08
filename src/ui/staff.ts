import { stepLabels, type Pattern } from '../audio/pattern';

const NS = 'http://www.w3.org/2000/svg';
const W = 30; // ширина кроку
const LEFT = 34;
const LINES = [40, 52, 64, 76, 88];
const Y = { hh: 26, sd: 58, gh: 58, bd: 82 };

function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

export interface Staff {
  el: SVGSVGElement;
  draw(p: Pattern): void;
  highlight(step: number | null): void;
}

/** Живий нотний стан: хет ×, малий ●, ghost (●) і бочка ● на п'ятилінійці; підсвітка поточного кроку. */
export function staff(): Staff {
  const svg = s('svg', { class: 'staff', role: 'img', preserveAspectRatio: 'xMinYMid meet' });
  let hl: SVGRectElement[] = [];
  let cur = -1;

  const draw = (p: Pattern): void => {
    const n = p.steps * p.bars;
    const width = LEFT + n * W + 10;
    svg.setAttribute('viewBox', `0 0 ${width} 120`);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', '120');
    svg.replaceChildren();
    hl = [];
    cur = -1;
    const desc = (['hh', 'sd', 'gh', 'bd'] as const)
      .map((t) => `${{ hh: 'хет', sd: 'малий', gh: 'ghost', bd: 'бочка' }[t]}: ${p.tracks[t].filter(Boolean).length}`).join(', ');
    svg.setAttribute('aria-label', `Нотний стан, ${p.bars} ${p.bars === 1 ? 'такт' : 'такти'}. Удари: ${desc}.`);
    const labels = stepLabels(p.steps);
    for (let i = 0; i < n; i++) {
      const r = s('rect', { class: 'hl', x: LEFT + i * W, y: 14, width: W, height: 84, rx: 4 });
      hl.push(r);
      svg.append(r);
    }
    for (const y of LINES) svg.append(s('line', { class: 'ln', x1: LEFT - 8, x2: width - 6, y1: y, y2: y }));
    svg.append(s('line', { class: 'bar', x1: LEFT - 8, x2: LEFT - 8, y1: LINES[0], y2: LINES[4] }));
    for (let b = 1; b <= p.bars; b++) {
      const x = LEFT + b * p.steps * W;
      svg.append(s('line', { class: 'bar', x1: x, x2: x, y1: LINES[0], y2: LINES[4] }));
    }
    for (let i = 0; i < n; i++) {
      const x = LEFT + i * W + W / 2;
      const isBeat = labels[i % p.steps].length === 1 && /\d/.test(labels[i % p.steps]);
      svg.append(s('text', { class: isBeat ? 'lab beat' : 'lab', x, y: 114, 'text-anchor': 'middle' }, labels[i % p.steps]));
      if (p.tracks.hh[i]) {
        svg.append(s('line', { class: 'nh', x1: x - 5, x2: x + 5, y1: Y.hh - 5, y2: Y.hh + 5 }),
          s('line', { class: 'nh', x1: x - 5, x2: x + 5, y1: Y.hh + 5, y2: Y.hh - 5 }),
          s('line', { class: 'st', x1: x + 5, x2: x + 5, y1: Y.hh, y2: Y.hh + 8 }));
      }
      if (p.tracks.sd[i]) {
        svg.append(s('ellipse', { class: 'nd', cx: x, cy: Y.sd, rx: 6, ry: 4.5 }),
          s('line', { class: 'st', x1: x + 6, x2: x + 6, y1: Y.sd, y2: Y.sd - 30 }));
      }
      if (p.tracks.gh[i]) {
        svg.append(s('text', { class: 'gp', x: x - 10, y: Y.gh + 4 }, '('), s('text', { class: 'gp', x: x + 5, y: Y.gh + 4 }, ')'),
          s('ellipse', { class: 'ng', cx: x, cy: Y.gh, rx: 4, ry: 3 }));
      }
      if (p.tracks.bd[i]) {
        svg.append(s('ellipse', { class: 'nd', cx: x, cy: Y.bd, rx: 6, ry: 4.5 }),
          s('line', { class: 'st', x1: x + 6, x2: x + 6, y1: Y.bd, y2: Y.bd - 30 }));
      }
    }
  };

  const highlight = (step: number | null): void => {
    if (cur >= 0) hl[cur]?.classList.remove('cur');
    cur = step ?? -1;
    if (cur >= 0) hl[cur]?.classList.add('cur');
  };
  return { el: svg, draw, highlight };
}
