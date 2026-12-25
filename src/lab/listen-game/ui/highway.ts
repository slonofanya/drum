import { LANES, LANE_COLOR, LANE_LABEL, type Lane } from '../audio/detector';
import type { Note } from '../game/chart';

interface Flash { lane: Lane; at: number; color: string }
interface Pop { lane: Lane; at: number; text: string; color: string }

const VCOL: Record<string, string> = { PERFECT: '#22d3ee', GOOD: '#10b981', EARLY: '#facc15', LATE: '#facc15', MISS: '#ff6b6b', WRONG: '#ff3b3b' };

export class Highway {
  private cv: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private flashes: Flash[] = [];
  private pops: Pop[] = [];
  private w = 0;
  private h = 0;
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  bpm = 90;
  /** Допуск, сек — для смуги «вікна влучання» навколо лінії. */
  tol = 0.05;
  /** Рівень входу 0..1 для пульсації лінії удару. */
  level = 0;

  constructor(parent: HTMLElement) {
    this.cv = document.createElement('canvas');
    this.cv.className = 'lg-canvas';
    this.cv.setAttribute('aria-label', 'Хайвей нот: кік, снейр, хет');
    this.cv.setAttribute('role', 'img');
    parent.append(this.cv);
    this.g = this.cv.getContext('2d')!;
    new ResizeObserver(() => this.resize()).observe(parent);
    this.resize();
  }

  private resize(): void {
    const r = this.cv.parentElement!.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = Math.max(1, r.width); this.h = Math.max(1, r.height);
    this.cv.width = this.w * dpr; this.cv.height = this.h * dpr;
    this.cv.style.width = this.w + 'px'; this.cv.style.height = this.h + 'px';
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** Смуга за x (клієнтські координати) для тапу. */
  laneAt(clientX: number): Lane {
    const r = this.cv.getBoundingClientRect();
    return LANES[Math.max(0, Math.min(2, Math.floor(((clientX - r.left) / r.width) * 3)))];
  }
  get el(): HTMLCanvasElement { return this.cv; }

  flash(lane: Lane, color: string, now: number): void { this.flashes.push({ lane, at: now, color }); }
  pop(lane: Lane, text: string, color: string, now: number): void { this.pops.push({ lane, at: now, text, color }); }
  static verdictColor(v: string): string { return VCOL[v] ?? '#fff'; }

  draw(now: number, notes: Note[], origin: number): void {
    const { g, w, h } = this;
    g.clearRect(0, 0, w, h);
    const hitY = h * 0.82;
    const laneW = w / 3;
    const look = Math.min(2.2, Math.max(1.0, 180 / this.bpm));
    const yOf = (t: number): number => hitY - ((t - now) / look) * hitY;
    // смуги
    LANES.forEach((l, i) => {
      g.fillStyle = i % 2 ? 'rgba(255,255,255,.025)' : 'rgba(255,255,255,.05)';
      g.fillRect(i * laneW, 0, laneW, h);
      g.fillStyle = LANE_COLOR[l] + '33';
      g.fillRect(i * laneW + laneW / 2 - 1, 0, 2, h);
    });
    // лінії долей
    const beat = 60 / this.bpm;
    const first = Math.floor((now - origin) / beat) * beat + origin;
    g.lineWidth = 1;
    for (let t = first; t < now + look; t += beat) {
      const y = yOf(t);
      if (y < 0 || y > h) continue;
      const bar = Math.round((t - origin) / beat) % 4 === 0;
      g.strokeStyle = bar ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.08)';
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
    }
    // спалахи смуг
    const dur = this.reduced ? 0.08 : 0.28;
    this.flashes = this.flashes.filter((f) => now - f.at < dur);
    for (const f of this.flashes) {
      const a = 1 - (now - f.at) / dur;
      const i = LANES.indexOf(f.lane);
      const gr = g.createLinearGradient(0, hitY - h * 0.5, 0, hitY);
      gr.addColorStop(0, 'transparent'); gr.addColorStop(1, f.color);
      g.globalAlpha = a * (this.reduced ? 0.3 : 0.55);
      g.fillStyle = gr;
      g.fillRect(i * laneW, hitY - h * 0.5, laneW, h * 0.5);
      g.globalAlpha = 1;
    }
    // ноти
    const rad = Math.min(laneW * 0.32, 30);
    for (const n of notes) {
      if (n.time > now + look + 0.1) break;
      const y = yOf(n.time);
      if (y > h + rad) continue;
      const cx = LANES.indexOf(n.lane) * laneW + laneW / 2;
      const col = LANE_COLOR[n.lane];
      if (n.result) {
        if (n.result.v === 'MISS' || n.result.v === 'WRONG') {
          g.globalAlpha = 0.45; g.fillStyle = '#ff3b3b'; this.disc(cx, y, rad * 0.8);
          g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx - rad * 0.4, y - rad * 0.4); g.lineTo(cx + rad * 0.4, y + rad * 0.4); g.moveTo(cx + rad * 0.4, y - rad * 0.4); g.lineTo(cx - rad * 0.4, y + rad * 0.4); g.stroke();
          g.globalAlpha = 1;
        }
        continue;
      }
      g.globalAlpha = n.ghost ? 0.5 : 1;
      g.fillStyle = col;
      this.disc(cx, y, n.ghost ? rad * 0.7 : rad);
      g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2; g.stroke();
      g.globalAlpha = 1;
    }
    // вікно влучання (допуск) навколо лінії
    const bandH = Math.max(3, (this.tol / look) * hitY);
    g.fillStyle = 'rgba(34,211,238,.10)';
    g.fillRect(0, hitY - bandH, w, bandH * 2);
    // лінія удару
    const pulse = this.reduced ? 0 : this.level * 6;
    g.strokeStyle = '#e6ebf5'; g.lineWidth = 3 + pulse;
    g.beginPath(); g.moveTo(0, hitY); g.lineTo(w, hitY); g.stroke();
    LANES.forEach((l, i) => {
      const cx = i * laneW + laneW / 2;
      g.strokeStyle = LANE_COLOR[l]; g.lineWidth = 3;
      g.beginPath(); g.arc(cx, hitY, rad + 4, 0, Math.PI * 2); g.stroke();
      g.fillStyle = LANE_COLOR[l]; g.font = '700 13px system-ui, sans-serif'; g.textAlign = 'center';
      g.fillText(LANE_LABEL[l], cx, Math.min(h - 8, hitY + rad + 26));
    });
    // спливаючі позначки
    this.pops = this.pops.filter((p) => now - p.at < 0.7);
    for (const p of this.pops) {
      const k = (now - p.at) / 0.7;
      g.globalAlpha = 1 - k;
      g.fillStyle = p.color; g.font = '800 15px system-ui, sans-serif'; g.textAlign = 'center';
      g.fillText(p.text, LANES.indexOf(p.lane) * laneW + laneW / 2, hitY - rad - 10 - k * (this.reduced ? 0 : 36));
      g.globalAlpha = 1;
    }
  }

  private disc(x: number, y: number, r: number): void {
    this.g.beginPath(); this.g.arc(x, y, r, 0, Math.PI * 2); this.g.fill();
  }
}
