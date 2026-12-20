// Відображення сесії: доріжка з лінією біта, велике читання відхилення, кільце стабільності, стрілка rush/drag, метр.
import type { HitEvent, Rolling } from './matcher';
import type { Level } from './audio';

export const colorFor = (ms: number): string => { const a = Math.abs(ms); return a <= 20 ? '#34d399' : a <= 45 ? '#fbbf24' : '#f87171'; };
const FADE = 2000, R = 52, CIRC = 2 * Math.PI * R;

export interface SessionView {
  push(e: HitEvent): void;
  stats(r: Rolling): void;
  level(l: Level): void;
  beat(beat: number, countIn: boolean): void;
  info(s: string): void;
  destroy(): void;
}

export function createSessionView(root: HTMLElement, opts: { tol: number; micOn: boolean; onStop: () => void }): SessionView {
  root.innerHTML = `
  <header class="bar">
    <span class="mic ${opts.micOn ? '' : 'demo'}" role="status"><i></i><b>${opts.micOn ? 'Мікрофон увімкнено' : 'Демо: мікрофон вимкнено'}</b></span>
    <button class="btn stop" id="stop">Стоп</button>
  </header>
  <div class="info" id="info"></div>
  <div class="beats" id="beats"><i></i><i></i><i></i><i></i></div>
  <div class="lane-wrap"><canvas id="lane" aria-label="Доріжка відхилень: ліворуч рано, праворуч пізно"></canvas></div>
  <div class="readout">
    <div class="ringbox">
      <svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="${R}" class="rbg"/><circle cx="60" cy="60" r="${R}" class="rfg" id="ring" stroke-dasharray="${CIRC}" stroke-dashoffset="${CIRC}" transform="rotate(-90 60 60)"/></svg>
      <div class="rc"><div class="num" id="num">—</div><div class="unit">мс · середнє</div></div>
    </div>
    <div class="side"><div class="arrow" id="arrow">·</div><div class="alab" id="alab">Грайте разом із кліком</div><div class="std" id="std">стабільність: —</div></div>
  </div>
  <div class="meter"><canvas id="strip"></canvas><div class="mbar"><i id="mfill"></i></div></div>`;
  const $ = <T extends HTMLElement>(id: string) => root.querySelector('#' + id) as T;
  $('stop').onclick = opts.onStop;
  const lane = $<HTMLCanvasElement>('lane'), strip = $<HTMLCanvasElement>('strip');
  const dots: { dev: number; kind: HitEvent['kind']; born: number; row: number }[] = [];
  let row = 0, raf = 0, curBeat = -1;
  const flux: number[] = [], thr: number[] = []; let fmax = 1;

  const size = (c: HTMLCanvasElement) => {
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); return { g, w, h };
  };

  const draw = () => {
    raf = requestAnimationFrame(draw);
    const now = performance.now();
    { const { g, w, h } = size(lane), cx = w / 2, half = cx - 14, px = (ms: number) => cx + (ms / 100) * half;
      g.clearRect(0, 0, w, h);
      g.fillStyle = 'rgba(52,211,153,.10)'; g.fillRect(px(-opts.tol), 0, px(opts.tol) - px(-opts.tol), h);
      g.strokeStyle = '#2a3754'; g.lineWidth = 1; g.fillStyle = '#a9b6d0'; g.font = '11px system-ui'; g.textAlign = 'center';
      for (const ms of [-100, -50, 50, 100]) { g.beginPath(); g.moveTo(px(ms), 18); g.lineTo(px(ms), h - 4); g.stroke(); g.fillText(String(ms), px(ms), 12); }
      g.textAlign = 'left'; g.fillText('◀ рано', 4, h - 6); g.textAlign = 'right'; g.fillText('пізно ▶', w - 4, h - 6);
      g.strokeStyle = '#e6ebf5'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, 16); g.lineTo(cx, h - 4); g.stroke();
      while (dots.length && now - dots[0].born > FADE) dots.shift();
      for (const d of dots) {
        const a = 1 - (now - d.born) / FADE, y = 34 + d.row * ((h - 70) / 4);
        g.globalAlpha = Math.max(0, a); g.beginPath(); g.arc(px(d.dev), y, 9, 0, Math.PI * 2);
        if (d.kind === 'extra') { g.fillStyle = '#7b879f'; g.fill(); }
        else if (d.kind === 'mistimed') { g.lineWidth = 3; g.strokeStyle = '#f87171'; g.stroke(); }
        else { g.fillStyle = colorFor(d.dev); g.fill(); }
      }
      g.globalAlpha = 1; }
    { const { g, w, h } = size(strip); g.clearRect(0, 0, w, h);
      const n = flux.length, dx = w / 200;
      g.strokeStyle = '#22d3ee'; g.lineWidth = 1.5; g.beginPath();
      for (let i = 0; i < n; i++) { const x = w - (n - i) * dx, y = h - 2 - Math.min(1, flux[i] / fmax) * (h - 4); i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
      g.strokeStyle = '#fbbf24'; g.setLineDash([3, 3]); g.beginPath();
      for (let i = 0; i < n; i++) { const x = w - (n - i) * dx, y = h - 2 - Math.min(1, thr[i] / fmax) * (h - 4); i ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke(); g.setLineDash([]); }
  };
  raf = requestAnimationFrame(draw);

  return {
    push(e) { dots.push({ dev: e.dev, kind: e.kind, born: performance.now(), row: row++ % 5 }); },
    stats(r) {
      const num = $('num'), arrow = $('arrow');
      if (r.mean8 === null) { num.textContent = '—'; num.style.color = ''; arrow.textContent = '·'; arrow.style.color = ''; $('alab').textContent = 'Замало даних'; }
      else {
        const m = r.mean8;
        num.textContent = (m > 0 ? '+' : '') + Math.round(m); num.style.color = colorFor(m);
        arrow.textContent = m < -8 ? '◀' : m > 8 ? '▶' : '●'; arrow.style.color = Math.abs(m) > 8 ? colorFor(m) : '#34d399';
        $('alab').textContent = m < -8 ? 'Поспішаєте (rush)' : m > 8 ? 'Відстаєте (drag)' : 'Рівно';
      }
      const ring = $('ring');
      if (r.std16 !== null) {
        ring.style.strokeDashoffset = String(CIRC * Math.min(1, r.std16 / 40)); ring.style.stroke = colorFor(r.std16);
        $('std').textContent = `стабільність: ±${r.std16.toFixed(0)} мс`;
      }
    },
    level(l) {
      flux.push(l.flux); thr.push(l.thr); if (flux.length > 200) { flux.shift(); thr.shift(); }
      fmax = Math.max(fmax * 0.995, l.flux, l.thr * 1.5, 1);
      const db = 20 * Math.log10(Math.max(1e-5, l.rms));
      $('mfill').style.width = Math.max(0, Math.min(100, ((db + 60) / 60) * 100)) + '%';
    },
    beat(b, countIn) {
      const els = $('beats').children;
      if (curBeat >= 0) els[curBeat].className = '';
      curBeat = b; els[b].className = countIn ? 'on cnt' : 'on';
    },
    info(s) { $('info').textContent = s; },
    destroy() { cancelAnimationFrame(raf); },
  };
}

export function histogram(devs: number[]): string {
  const bins = new Array(10).fill(0);
  for (const d of devs) bins[Math.max(0, Math.min(9, Math.floor((d + 100) / 20)))]++;
  const mx = Math.max(1, ...bins);
  return `<div class="hist" aria-label="Гістограма відхилень">${bins.map((b, i) => {
    const mid = -90 + i * 20;
    return `<div class="hb"><i style="height:${(b / mx) * 100}%;background:${colorFor(mid)}"></i><span>${i % 3 === 0 ? mid : ''}</span></div>`;
  }).join('')}</div>`;
}
