/**
 * Багатосмуговий детектор онсетів + груба класифікація кік/снейр/хет.
 * Вхід — кадри енергії трьох смуг (<150 Гц, 150–2500 Гц, >5 кГц) і оцінка спектрального центроїда.
 * Чиста логіка без Web Audio: однаково живиться від AudioWorklet і від AnalyserNode.
 */
export type Lane = 'kick' | 'snare' | 'hat';
export const LANES: Lane[] = ['kick', 'snare', 'hat'];
export const LANE_COLOR: Record<Lane, string> = { kick: '#f59e0b', snare: '#ec4899', hat: '#10b981' };
export const LANE_LABEL: Record<Lane, string> = { kick: 'Кік', snare: 'Снейр', hat: 'Хет' };

export interface Frame { t: number; e: [number, number, number]; c: number }
export interface HitEvent { t: number; lane: Lane; conf: number; level: number; db: [number, number, number]; centroid: number }

export const REFRACTORY = 0.04;
const COLLECT = 0.02;
const FLOOR = 2e-5;

export interface DetectorOpts { sens: number; noise: [number, number, number] | null }

const dB = (x: number): number => 20 * Math.log10(Math.max(x, 1e-9));

export function classify(db: [number, number, number], centroid: number): { lane: Lane; conf: number } {
  const [dl, dm, dh] = db;
  const s = { kick: dl - 0.5 * dh, snare: dm, hat: dh - 0.3 * dl } as Record<Lane, number>;
  if (centroid > 0) {
    if (centroid < 450) s.kick += 4; else if (centroid > 5000) s.hat += 4; else s.snare += 3;
  }
  const order = [...LANES].sort((a, b) => s[b] - s[a]);
  const margin = s[order[0]] - s[order[1]];
  return { lane: order[0], conf: Math.min(1, Math.max(0.05, 0.3 + margin / 14)) };
}

export class OnsetDetector {
  private base: [number, number, number] = [FLOOR, FLOOR, FLOOR];
  private prev: [number, number, number] = [0, 0, 0];
  private until: [number, number, number] = [0, 0, 0];
  private pend: { t: number; end: number; peak: [number, number, number]; base: [number, number, number]; cw: number; ce: number } | null = null;
  private primed = 0;
  private floor: [number, number, number] = [FLOOR, FLOOR, FLOOR];
  /** Множник порога (гейт «хвоста динаміка»), виставляє сесія. */
  boost = 1;
  constructor(private o: DetectorOpts) {}

  set sens(v: number) { this.o.sens = v; }
  /** Поріг у дБ над базовою лінією: чутливіше → нижче. */
  private thrDb(): number { return 15 - 11 * this.o.sens; }
  private gate(i: number): number {
    const n = this.o.noise ? this.o.noise[i] : FLOOR * 4;
    return Math.max(FLOOR, n * (3.2 - 2 * this.o.sens), this.floor[i] * 2.5) * this.boost;
  }
  /** Поточні пороги (для індикатора калібрування): сума гейтів по смугах. */
  gateLevel(): number { return Math.max(this.gate(0), this.gate(1), this.gate(2)); }

  push(f: Frame): HitEvent | null {
    if (this.primed < 20) { this.primed++; for (let i = 0; i < 3; i++) { this.base[i] = Math.max(f.e[i], FLOOR); this.floor[i] = this.base[i]; } this.prev = [...f.e]; return null; }
    const ratio = 10 ** (this.thrDb() / 20) * (this.boost > 1 ? 1.2 : 1);
    let out: HitEvent | null = null;
    if (this.pend) {
      const p = this.pend;
      let tot = 0;
      for (let i = 0; i < 3; i++) { p.peak[i] = Math.max(p.peak[i], f.e[i]); tot += f.e[i]; }
      if (f.c > 0) { p.cw += tot; p.ce += f.c * tot; }
      if (f.t >= p.end) {
        const db = p.peak.map((v, i) => Math.min(40, Math.max(0, dB(v) - dB(Math.max(p.base[i], FLOOR))))) as [number, number, number];
        const centroid = p.cw > 0 ? p.ce / p.cw : 0;
        const c = classify(db, centroid);
        out = { t: p.t, lane: c.lane, conf: c.conf, level: Math.max(...p.peak), db, centroid };
        this.pend = null;
      }
    }
    for (let i = 0; i < 3; i++) {
      const v = f.e[i];
      if (!this.pend && f.t >= this.until[i] && v > this.base[i] * ratio && v > this.gate(i) && v >= this.prev[i]) {
        this.until[i] = f.t + REFRACTORY;
        this.pend = { t: f.t, end: f.t + COLLECT, peak: [...f.e], base: [...this.base], cw: 0, ce: 0 };
      }
      // базова лінія: повільно вгору, швидко вниз; під час онсету не «з'їдаємо» пік
      const k = v > this.base[i] ? (this.pend ? 0 : 0.015) : 0.2;
      this.base[i] += (v - this.base[i]) * k;
      this.prev[i] = v;
      // повільна оцінка шумової підлоги (швидко вниз, дуже повільно вгору)
      this.floor[i] += (v - this.floor[i]) * (v < this.floor[i] ? 0.1 : 0.0008);
      if (this.floor[i] < FLOOR) this.floor[i] = FLOOR;
    }
    return out;
  }
}
