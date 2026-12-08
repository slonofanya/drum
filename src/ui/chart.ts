import type { TempoPoint } from '../practice';

const NS = 'http://www.w3.org/2000/svg';
function svg(tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Лінійний графік BPM у часі + завжди видима таблиця. Кольори беруться зі змінних теми. */
export function tempoChart(title: string, pts: TempoPoint[]): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'chart';
  const table = document.createElement('table');
  const cap = document.createElement('caption');
  cap.textContent = `Темп по днях: ${title}`;
  table.append(cap);
  const head = document.createElement('thead');
  head.innerHTML = '<tr><th scope="col">Дата</th><th scope="col">BPM</th><th scope="col">Хвилин</th></tr>';
  table.append(head);
  const body = document.createElement('tbody');
  for (const p of [...pts].reverse()) {
    const tr = document.createElement('tr');
    const bpmText = p.all.length > 1 ? `${p.bpm} (усі: ${p.all.map((a) => a.bpm).join(', ')})` : String(p.bpm);
    for (const t of [p.date, bpmText, String(Math.round(p.minutes * 10) / 10)]) {
      const td = document.createElement('td');
      td.textContent = t;
      tr.append(td);
    }
    body.append(tr);
  }
  table.append(body);
  const tw = document.createElement('div');
  tw.className = 'table-wrap';
  tw.append(table);

  if (pts.length < 2) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = 'Замало даних для графіка: потрібно щонайменше два дні із записаним BPM.';
    wrap.append(p, ...(pts.length ? [tw] : []));
    return wrap;
  }

  const W = 640, H = 260, L = 48, R = 16, T = 16, B = 44;
  const bpms = pts.map((p) => p.bpm);
  let lo = Math.min(...bpms), hi = Math.max(...bpms);
  if (hi - lo < 10) { lo -= 5; hi += 5; }
  lo = Math.max(0, Math.floor((lo - 2) / 5) * 5);
  hi = Math.ceil((hi + 2) / 5) * 5;
  const x = (i: number) => L + (i * (W - L - R)) / (pts.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));

  const first = pts[0], last = pts[pts.length - 1];
  const dir = last.bpm > first.bpm ? 'виріс' : last.bpm < first.bpm ? 'знизився' : 'не змінився';
  const desc = `BPM ${dir === 'не змінився' ? `не змінився: ${first.bpm}` : `${dir} з ${first.bpm} до ${last.bpm}`} за ${pts.length} днів занять, з ${first.date} по ${last.date}.`;

  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', class: 'chart-svg', 'aria-labelledby': 'chart-t chart-d' });
  s.append(svg('title', { id: 'chart-t' }, `Графік темпу: ${title}`), svg('desc', { id: 'chart-d' }, desc));
  for (let k = 0; k <= 4; k++) {
    const v = lo + ((hi - lo) * k) / 4;
    s.append(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }),
      svg('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'tick' }, String(Math.round(v))));
  }
  s.append(svg('text', { x: 12, y: T + 6, class: 'tick' }, 'BPM'));
  s.append(svg('text', { x: L, y: H - 8, class: 'tick' }, first.date),
    svg('text', { x: W - R, y: H - 8, 'text-anchor': 'end', class: 'tick' }, last.date));
  s.append(svg('polyline', { points: pts.map((p, i) => `${x(i)},${y(p.bpm)}`).join(' '), class: 'line', fill: 'none' }));
  const best = Math.max(...bpms);
  pts.forEach((p, i) => {
    // Найвищий темп — ромб, решта — кола (форма, а не лише колір).
    if (p.bpm === best) {
      const cx = x(i), cy = y(p.bpm);
      s.append(svg('polygon', { points: `${cx},${cy - 7} ${cx + 7},${cy} ${cx},${cy + 7} ${cx - 7},${cy}`, class: 'pt best' }));
    } else s.append(svg('circle', { cx: x(i), cy: y(p.bpm), r: 4.5, class: 'pt' }));
  });
  const legend = document.createElement('p');
  legend.className = 'empty';
  legend.textContent = '● день занять, ◆ найвищий темп. Усі значення — у таблиці нижче.';
  wrap.append(s, legend, tw);
  return wrap;
}
