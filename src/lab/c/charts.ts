/** SVG-графіки без залежностей. Вставляються через innerHTML — лише числові дані. */
import { histogram } from './analysis';

const colDev = (d: number, tol: number) => (Math.abs(d) <= tol ? '#4cc38a' : d < 0 ? '#5aa9ff' : '#ff9d4d');
const f = (n: number) => n.toFixed(1);

export function sparkSvg(devs: number[], tol: number): string {
  const W = 320, H = 60, N = 16;
  const pts = devs.slice(-N).map((d, i) => {
    const x = 10 + (i / (N - 1)) * (W - 20), y = H / 2 + Math.max(-1, Math.min(1, d / 100)) * (H / 2 - 6);
    return `<circle cx="${f(x)}" cy="${f(y)}" r="5" fill="${colDev(d, tol)}"/>`;
  }).join('');
  const t = (H / 2) * (tol / 100);
  return `<line x1="0" x2="${W}" y1="${H / 2}" y2="${H / 2}" stroke="#444"/><line x1="0" x2="${W}" y1="${H / 2 - t}" y2="${H / 2 - t}" stroke="#333" stroke-dasharray="3 3"/><line x1="0" x2="${W}" y1="${H / 2 + t}" y2="${H / 2 + t}" stroke="#333" stroke-dasharray="3 3"/><text x="2" y="10" fill="#777" font-size="9">рано ↑</text><text x="2" y="${H - 2}" fill="#777" font-size="9">пізно ↓</text>${pts}`;
}

export function histSvg(devs: number[], tol: number): string {
  const W = 340, H = 150, pad = 18, bins = histogram(devs), max = Math.max(1, ...bins.map((b) => b.n));
  const bw = (W - 2 * pad) / bins.length;
  const bars = bins.map((b, i) => {
    const h = (b.n / max) * (H - 40);
    return `<rect x="${f(pad + i * bw + 1)}" y="${f(H - 22 - h)}" width="${f(bw - 2)}" height="${f(h)}" fill="${colDev(b.from + 5, tol)}" rx="2"/>`;
  }).join('');
  const x = (ms: number) => pad + ((ms + 100) / 200) * (W - 2 * pad);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Гістограма відхилень">${bars}
  <line x1="${f(x(-tol))}" x2="${f(x(-tol))}" y1="6" y2="${H - 22}" stroke="#aaa" stroke-dasharray="3 3"/><line x1="${f(x(tol))}" x2="${f(x(tol))}" y1="6" y2="${H - 22}" stroke="#aaa" stroke-dasharray="3 3"/>
  <line x1="${f(x(0))}" x2="${f(x(0))}" y1="6" y2="${H - 22}" stroke="#fff"/>
  <text x="${pad}" y="${H - 6}" fill="#888" font-size="10">−100 рано</text><text x="${f(x(0))}" y="${H - 6}" fill="#888" font-size="10" text-anchor="middle">0</text><text x="${W - pad}" y="${H - 6}" fill="#888" font-size="10" text-anchor="end">пізно +100</text></svg>`;
}

export function barsSvg(acc: number[]): string {
  if (!acc.length) return '';
  const W = 340, H = 130, pad = 14, bw = (W - 2 * pad) / acc.length;
  const mx = Math.max(...acc), mn = Math.min(...acc);
  const bars = acc.map((a, i) => {
    const h = (a / 100) * (H - 36), best = a === mx && mx !== mn, worst = a === mn && mx !== mn;
    const c = best ? '#4cc38a' : worst ? '#ff6b6b' : '#5a6b8c';
    return `<rect x="${f(pad + i * bw + 2)}" y="${f(H - 20 - h)}" width="${f(Math.max(2, bw - 4))}" height="${f(Math.max(1, h))}" fill="${c}" rx="2"/><text x="${f(pad + i * bw + bw / 2)}" y="${H - 6}" fill="#888" font-size="10" text-anchor="middle">${i + 1}</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Точність по тактах">${bars}</svg>`;
}

export function gaugeSvg(mean: number | null): string {
  const m = mean ?? 0, a = (Math.max(-40, Math.min(40, m)) / 40) * 80; // −80…+80°
  const rad = ((a - 90) * Math.PI) / 180, cx = 120, cy = 110, r = 80;
  const nx = cx + Math.cos(rad) * (r - 8), ny = cy + Math.sin(rad) * (r - 8);
  const arc = (a0: number, a1: number, c: string) => {
    const p = (d: number) => `${f(cx + Math.cos(((d - 90) * Math.PI) / 180) * r)} ${f(cy + Math.sin(((d - 90) * Math.PI) / 180) * r)}`;
    return `<path d="M ${p(a0)} A ${r} ${r} 0 0 1 ${p(a1)}" stroke="${c}" stroke-width="14" fill="none"/>`;
  };
  const z = (10 / 40) * 80;
  return `<svg viewBox="0 0 240 130" role="img" aria-label="Поспішаєш чи гальмуєш">${arc(-80, -z, '#5aa9ff')}${arc(-z, z, '#4cc38a')}${arc(z, 80, '#ff9d4d')}
  ${mean === null ? '' : `<line x1="${cx}" y1="${cy}" x2="${f(nx)}" y2="${f(ny)}" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`}<circle cx="${cx}" cy="${cy}" r="5" fill="#fff"/>
  <text x="10" y="126" fill="#5aa9ff" font-size="11">поспішаєш</text><text x="120" y="126" fill="#4cc38a" font-size="11" text-anchor="middle">рівно</text><text x="230" y="126" fill="#ff9d4d" font-size="11" text-anchor="end">гальмуєш</text></svg>`;
}

export function lineSvg(vals: (number | null)[], label: string, zero: boolean): string {
  const pts = vals.map((v, i) => ({ v, i })).filter((p): p is { v: number; i: number } => p.v !== null);
  if (pts.length < 1) return '<p class="out">Замало даних.</p>';
  const W = 340, H = 120, pad = 22;
  let lo = Math.min(...pts.map((p) => p.v), zero ? 0 : Infinity), hi = Math.max(...pts.map((p) => p.v), zero ? 0 : -Infinity);
  if (hi - lo < 1) { hi += 1; lo -= 1; }
  const X = (i: number) => pad + (vals.length < 2 ? (W - 2 * pad) / 2 : (i / (vals.length - 1)) * (W - 2 * pad));
  const Y = (v: number) => H - 16 - ((v - lo) / (hi - lo)) * (H - 30);
  const path = pts.map((p, k) => `${k ? 'L' : 'M'}${f(X(p.i))} ${f(Y(p.v))}`).join(' ');
  const dots = pts.map((p) => `<circle cx="${f(X(p.i))}" cy="${f(Y(p.v))}" r="4" fill="#5aa9ff"/>`).join('');
  const z = zero ? `<line x1="${pad}" x2="${W - pad}" y1="${f(Y(0))}" y2="${f(Y(0))}" stroke="#555" stroke-dasharray="3 3"/>` : '';
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${z}<path d="${path}" stroke="#5aa9ff" fill="none" stroke-width="2"/>${dots}
  <text x="2" y="12" fill="#888" font-size="10">${Math.round(hi)}</text><text x="2" y="${H - 18}" fill="#888" font-size="10">${Math.round(lo)}</text></svg>`;
}
