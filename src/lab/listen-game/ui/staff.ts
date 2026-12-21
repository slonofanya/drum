/**
 * Власний SVG-нотний стан ударних (без бібліотек): 5 ліній, 4/4, 16-ті з променями по долях,
 * playhead і підсвітка нот від часу AudioContext, відбитки ударів гравця під станом.
 * Пресет — один такт, що повторюється; видимо 1 такт (вузький екран) або 2 (широкий).
 */
import { STEP_LABELS, type Preset } from '../../../studio/presets';
import { LANE_COLOR, type Lane } from '../audio/detector';
import { presetToStepsByLane } from '../game/chart';

const NS = 'http://www.w3.org/2000/svg';
const BAR_W = 330;
const LEFT = 50;
const STEP_W = (BAR_W - 28) / 16;
const Y = { top: 60, bottom: 100, kick: 95, snare: 75, hat: 50, ride: 60, upBeam: 26, downBeam: 122, label: 146 };
const ROW: Record<Lane, number> = { hat: 158, snare: 166, kick: 174 };
const LANE_CH: Record<Lane, string> = { hat: 'Х', snare: 'С', kick: 'К' };
const INK = '#a9b6d0';

export type MarkKind = 'good' | 'warn' | 'bad' | 'extra';
export const MARK_COLOR: Record<MarkKind, string> = { good: '#10b981', warn: '#facc15', bad: '#ff3b3b', extra: '#7b88a8' };

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.append(e);
  return e;
}
const noteX = (slot: number, step: number): number => LEFT + slot * BAR_W + 14 + step * STEP_W;

interface Glyph { x: number; y: number; src: string; ghost: boolean; level: number; lane: Lane }

export class Staff {
  readonly root: HTMLElement;
  private svg: SVGSVGElement | null = null;
  private marks!: SVGGElement;
  private head!: SVGLineElement;
  private groups = new Map<string, SVGGElement[]>();
  private perPage = 1;
  private page = -1;
  private lit = '';
  private ro: ResizeObserver;
  private t0 = 0; private barDur = 2; private stepDur = 0.125; private bars = 1;

  constructor(parent: HTMLElement, private preset: Preset) {
    this.root = document.createElement('div');
    this.root.className = 'lg-staff';
    this.root.setAttribute('role', 'img');
    this.root.setAttribute('aria-label', 'Нотний стан ударних, 4/4');
    parent.append(this.root);
    this.ro = new ResizeObserver(() => this.layout());
    this.ro.observe(this.root);
    this.layout();
  }

  setTiming(playT: number, bpm: number, bars: number): void {
    this.t0 = playT; this.stepDur = 60 / bpm / 4; this.barDur = this.stepDur * 16; this.bars = bars;
  }
  destroy(): void { this.ro.disconnect(); this.root.remove(); }

  private layout(): void {
    const w = this.root.clientWidth || 390;
    const per = w >= 640 ? 2 : 1;
    if (this.svg && per === this.perPage) return;
    this.perPage = per;
    this.build();
  }

  private build(): void {
    this.svg?.remove();
    this.groups.clear();
    this.page = -1; this.lit = '';
    const W = LEFT + this.perPage * BAR_W + 6;
    const svg = el('svg', { viewBox: `0 0 ${W} 182`, class: 'st-svg', preserveAspectRatio: 'xMidYMid meet' });
    this.svg = svg;
    this.root.append(svg);
    // лінії стану
    for (let i = 0; i < 5; i++) el('line', { x1: 8, x2: W - 6, y1: Y.top + i * 10, y2: Y.top + i * 10, stroke: '#4a5a7e', 'stroke-width': 1 }, svg);
    // ключ ударних і розмір
    el('rect', { x: 12, y: 70, width: 4, height: 20, fill: INK }, svg);
    el('rect', { x: 20, y: 70, width: 4, height: 20, fill: INK }, svg);
    for (const [txt, y] of [['4', 80], ['4', 100]] as const) {
      const t = el('text', { x: 36, y, 'font-size': 22, 'font-weight': 800, fill: '#e6ebf5', 'text-anchor': 'middle', 'font-family': 'system-ui, sans-serif' }, svg);
      t.textContent = txt;
    }
    // рядки відбитків: підписи
    (['hat', 'snare', 'kick'] as Lane[]).forEach((l) => {
      const t = el('text', { x: 20, y: ROW[l] + 3, 'font-size': 10, 'font-weight': 700, fill: LANE_COLOR[l], 'text-anchor': 'middle', 'font-family': 'system-ui, sans-serif' }, svg);
      t.textContent = LANE_CH[l];
      el('line', { x1: 30, x2: W - 6, y1: ROW[l], y2: ROW[l], stroke: '#2a3754', 'stroke-width': 1 }, svg);
    });
    const by = presetToStepsByLane(this.preset);
    for (let slot = 0; slot < this.perPage; slot++) {
      const x0 = LEFT + slot * BAR_W;
      el('line', { x1: x0 + BAR_W, x2: x0 + BAR_W, y1: Y.top, y2: Y.bottom, stroke: INK, 'stroke-width': slot === this.perPage - 1 ? 1 : 1.5 }, svg);
      if (slot === 0) el('line', { x1: x0, x2: x0, y1: Y.top, y2: Y.bottom, stroke: INK, 'stroke-width': 1.5 }, svg);
      // підпис рахунку 1 e & a
      STEP_LABELS.forEach((lb, s) => {
        const main = s % 4 === 0;
        const t = el('text', { x: noteX(slot, s), y: Y.label, 'font-size': main ? 14 : 12, 'font-weight': main ? 800 : 500, fill: main ? '#e6ebf5' : '#a9b6d0', 'text-anchor': 'middle', 'font-family': 'system-ui, sans-serif' }, svg);
        t.textContent = lb;
      });
      // очікувані позиції в рядках відбитків
      (['hat', 'snare', 'kick'] as Lane[]).forEach((l) => by[l].forEach((n) => el('line', { x1: noteX(slot, n.step), x2: noteX(slot, n.step), y1: ROW[l] - 3.5, y2: ROW[l] + 3.5, stroke: '#4a5a7e', 'stroke-width': 1.5 }, svg)));
      // голоси: верхній (хет/райд/снейр, штилі вгору) і нижній (кік, штилі вниз)
      const upper = new Map<number, Glyph[]>();
      const lower = new Map<number, Glyph[]>();
      for (const l of ['hat', 'snare'] as Lane[]) for (const n of by[l]) {
        const y = n.src === 'ride' ? Y.ride : l === 'hat' ? Y.hat : Y.snare;
        const arr = upper.get(n.step) ?? []; arr.push({ x: noteX(slot, n.step), y, src: n.src, ghost: n.ghost, level: n.level, lane: l }); upper.set(n.step, arr);
      }
      for (const n of by.kick) lower.set(n.step, [{ x: noteX(slot, n.step), y: Y.kick, src: 'kick', ghost: false, level: n.level, lane: 'kick' }]);
      this.voice(svg, slot, upper, true);
      this.voice(svg, slot, lower, false);
    }
    this.marks = el('g', { class: 'st-marks' }, svg);
    this.head = el('line', { x1: 0, x2: 0, y1: 8, y2: 180, class: 'st-head' }, svg);
  }

  private voice(svg: SVGSVGElement, slot: number, voice: Map<number, Glyph[]>, up: boolean): void {
    const steps = [...voice.keys()].sort((a, b) => a - b);
    const sx = (s: number): number => noteX(slot, s) + (up ? 4.6 : -4.6);
    const beamY = up ? Y.upBeam : Y.downBeam;
    const stub = (x: number, y: number, to: number): void => { el('line', { x1: x, x2: to, y1: y, y2: y, stroke: INK, 'stroke-width': 2.5 }, svg); };
    for (const s of steps) {
      const gl = voice.get(s)!;
      const g = el('g', { class: 'st-n', style: `--c:${LANE_COLOR[gl[gl.length - 1].lane]}` }, svg);
      const key = `${slot}:${s}`;
      this.groups.set(key, [...(this.groups.get(key) ?? []), g]);
      let far = gl[0].y;
      for (const n of gl) {
        far = up ? Math.max(far, n.y) : Math.min(far, n.y);
        this.head1(g, n);
        if (n.level === 2) { const t = el('text', { x: n.x, y: up ? Y.upBeam - 8 : Y.downBeam + 16, 'font-size': 11, 'font-weight': 800, fill: 'currentColor', 'text-anchor': 'middle', 'font-family': 'system-ui, sans-serif' }, g); t.textContent = '>'; }
      }
      el('line', { x1: sx(s), x2: sx(s), y1: far, y2: beamY, stroke: 'currentColor', 'stroke-width': 1.3 }, g);
    }
    for (let b = 0; b < 4; b++) {
      const m = steps.filter((s) => s >= b * 4 && s < b * 4 + 4);
      if (!m.length) continue;
      const end = b * 4 + 4;
      if (m.length === 1) {
        const d = end - m[0];
        const fl = d >= 4 ? 0 : d >= 2 ? 1 : 2;
        for (let i = 0; i < fl; i++) el('line', { x1: sx(m[0]), x2: sx(m[0]) + 7, y1: beamY + (up ? i * 5 : -i * 5), y2: beamY + (up ? 9 + i * 5 : -9 - i * 5), stroke: INK, 'stroke-width': 2 }, svg);
        continue;
      }
      el('line', { x1: sx(m[0]) - 0.6, x2: sx(m[m.length - 1]) + 0.6, y1: beamY, y2: beamY, stroke: INK, 'stroke-width': 3.5 }, svg);
      const y2 = beamY + (up ? 5 : -5);
      m.forEach((s, i) => {
        const nxt = m[i + 1], prv = m[i - 1];
        const dur = (nxt ?? end) - s;
        if (nxt !== undefined && nxt - s === 1) stub(sx(s), y2, sx(nxt));
        else if (dur === 1 && !(prv !== undefined && s - prv === 1)) stub(sx(s) - 6, y2, sx(s));
      });
    }
  }

  private head1(g: SVGGElement, n: Glyph): void {
    const f = 'currentColor';
    if (n.src === 'hat' || n.src === 'ride') {
      const r = n.src === 'ride' ? 4.4 : 3.8;
      el('line', { x1: n.x - r, x2: n.x + r, y1: n.y - r, y2: n.y + r, stroke: f, 'stroke-width': 1.9 }, g);
      el('line', { x1: n.x - r, x2: n.x + r, y1: n.y + r, y2: n.y - r, stroke: f, 'stroke-width': 1.9 }, g);
      if (n.src === 'ride') el('circle', { cx: n.x, cy: n.y, r: 6.4, fill: 'none', stroke: f, 'stroke-width': 1 }, g);
      return;
    }
    const gh = n.ghost;
    el('ellipse', { cx: n.x, cy: n.y, rx: gh ? 3.9 : 5.6, ry: gh ? 2.9 : 4.1, fill: f, transform: `rotate(-20 ${n.x} ${n.y})` }, g);
    if (gh) for (const [dx, ch] of [[-8, '('], [9, ')']] as const) {
      const t = el('text', { x: n.x + dx, y: n.y + 4, 'font-size': 12, fill: f, 'text-anchor': 'middle', 'font-family': 'system-ui, sans-serif' }, g);
      t.textContent = ch;
    }
  }

  /** Відбиток удару гравця. bar — абсолютний такт; ігнорується, якщо не на поточній сторінці. */
  mark(t: number, lane: Lane, kind: MarkKind, ring = false, label?: string): void {
    if (!this.svg) return;
    const rel = (t - this.t0) / this.barDur;
    if (rel < -0.05) return;
    const bar = Math.max(0, Math.floor(rel));
    if (Math.floor(bar / this.perPage) !== Math.max(0, this.page)) return;
    const slot = bar % this.perPage;
    const x = LEFT + slot * BAR_W + 14 + Math.min(1.02, Math.max(0, rel - bar)) * 16 * STEP_W;
    const c = MARK_COLOR[kind];
    if (ring) el('circle', { cx: x, cy: ROW[lane], r: 4.2, fill: 'none', stroke: c, 'stroke-width': 1.6 }, this.marks);
    else if (kind === 'extra') el('circle', { cx: x, cy: ROW[lane], r: 2.4, fill: c }, this.marks);
    else el('circle', { cx: x, cy: ROW[lane], r: 3.8, fill: c }, this.marks);
    // спливаючий підпис (ms-відхилення або MISS), згасає через CSS; очищається разом зі сторінкою
    if (label) {
      const tx = el('text', { x: x + 6, y: ROW[lane] + 3, class: 'st-pop', fill: c, 'font-size': 8, 'font-weight': 800, 'font-family': 'system-ui, sans-serif' }, this.marks);
      tx.textContent = label;
    }
  }

  /** Кадр: playhead + підсвітка від часу AudioContext. */
  update(now: number): void {
    if (!this.svg) return;
    const rel = (now - this.t0) / this.barDur;
    const bar = Math.min(this.bars - 1, Math.max(0, Math.floor(rel)));
    const page = Math.floor(bar / this.perPage);
    if (page !== this.page) { this.page = page; this.marks.replaceChildren(); this.setLit(''); }
    const slot = bar % this.perPage;
    const frac = rel < 0 ? 0 : Math.min(1, rel - bar);
    this.head.style.transform = `translateX(${LEFT + slot * BAR_W + 14 + frac * 16 * STEP_W}px)`;
    let key = '';
    if (rel >= 0 && rel < this.bars) {
      const step = Math.min(15, Math.floor(((rel - bar) * 16)));
      if (now - (this.t0 + bar * this.barDur + step * this.stepDur) < 0.12) key = `${slot}:${step}`;
    }
    this.setLit(key);
  }

  private setLit(key: string): void {
    if (key === this.lit) return;
    for (const g of this.groups.get(this.lit) ?? []) g.classList.remove('lit');
    this.lit = key;
    for (const g of this.groups.get(key) ?? []) g.classList.add('lit');
  }
}
