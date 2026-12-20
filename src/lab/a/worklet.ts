// Детектор онсетів: власний FFT, вікно Ганна, спектральний flux (log-стиснення, half-wave),
// адаптивний поріг median + k·MAD, пік з випередженням на 1 кадр, мін. інтервал 60 мс.
// Аудіо обробляється лише тут, у пам'яті; нічого не записується й не надсилається.
export {};
declare const sampleRate: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor { readonly port: MessagePort; constructor(); }
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

const N = 1024, HOP = 256, BINS = 300, HIST = 88, MIN_GAP = 0.06;

const win = new Float32Array(N), cosT = new Float32Array(N / 2), sinT = new Float32Array(N / 2), rev = new Uint16Array(N);
for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / N); sinT[i] = Math.sin((2 * Math.PI * i) / N); }
for (let i = 0, bits = Math.log2(N); i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); rev[i] = r; }

function fft(re: Float32Array, im: Float32Array): void {
  for (let i = 0; i < N; i++) { const j = rev[i]; if (j > i) { const a = re[i]; re[i] = re[j]; re[j] = a; const b = im[i]; im[i] = im[j]; im[j] = b; } }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size;
    for (let s = 0; s < N; s += size) {
      for (let k = 0; k < half; k++) {
        const wr = cosT[k * step], wi = -sinT[k * step];
        const a = s + k, b = a + half;
        const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
}

function median(a: Float32Array, n: number, tmp: Float32Array): number {
  tmp.set(a.subarray(0, n)); const s = tmp.subarray(0, n).sort(); return s[n >> 1];
}

class OnsetProcessor extends AudioWorkletProcessor {
  private ring = new Float32Array(N); private wp = 0; private since = 0;
  private re = new Float32Array(N); private im = new Float32Array(N);
  private prev = new Float32Array(BINS + 1);
  private hist = new Float32Array(HIST); private hn = 0; private hp = 0;
  private tmp = new Float32Array(HIST); private dev = new Float32Array(HIST);
  private f1 = 0; private f2 = 0; private thr1 = 1; private frames = 0; private lastT = -1;
  private sumSq = 0; private cnt = 0; private peak = 0;
  private sens = 50; private floor = 10; private speaker = false; private offset = 0;
  private clicks: number[] = [];

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent) => {
      const m = e.data;
      if (m.type === 'cfg') { this.sens = m.sens; this.floor = m.floor; this.speaker = m.speaker; this.offset = m.offset; }
      else if (m.type === 'click') this.clicks.push(m.t);
    };
  }

  process(inputs: Float32Array[][]): boolean {
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i];
      this.ring[this.wp] = x; this.wp = (this.wp + 1) & (N - 1);
      this.sumSq += x * x; this.cnt++; const ax = Math.abs(x); if (ax > this.peak) this.peak = ax;
      if (++this.since === HOP) { this.since = 0; this.frame(currentFrame + i + 1); }
    }
    return true;
  }

  private frame(endSample: number): void {
    for (let i = 0; i < N; i++) { this.re[i] = this.ring[(this.wp + i) & (N - 1)] * win[i]; this.im[i] = 0; }
    fft(this.re, this.im);
    let flux = 0;
    for (let k = 1; k <= BINS; k++) {
      const m = Math.hypot(this.re[k], this.im[k]) / (N / 2);
      const l = Math.log(1 + 1000 * m);
      const d = l - this.prev[k]; if (d > 0) flux += d;
      this.prev[k] = l;
    }
    // Поріг для поточного кадру з історії попередніх.
    const n = this.hn;
    let thr = this.floor;
    if (n > 10) {
      const med = median(this.hist, n, this.tmp);
      for (let i = 0; i < n; i++) this.dev[i] = Math.abs(this.hist[i] - med);
      const mad = median(this.dev, n, this.tmp);
      const k = 9 - 0.08 * this.sens;
      thr = Math.max(this.floor, med + k * 1.4826 * mad + this.floor * 0.5);
    }
    // Кандидат — попередній кадр (випередження на 1 кадр).
    const cand = this.f1;
    if (this.frames > 20 && cand > this.f2 && cand >= flux) {
      const t = (endSample - HOP - HOP / 2) / sampleRate;
      let th = this.thr1;
      if (this.speaker) {
        while (this.clicks.length && this.clicks[0] < t - this.offset - 0.2) this.clicks.shift();
        for (const c of this.clicks) { const dt = t - this.offset - c; if (dt >= 0 && dt < 0.04) { th *= 3; break; } }
      }
      if (cand > th && t - this.lastT >= MIN_GAP) {
        this.lastT = t;
        this.port.postMessage({ type: 'onset', t, s: cand / th });
      }
    }
    this.f2 = this.f1; this.f1 = flux; this.thr1 = thr; this.frames++;
    this.hist[this.hp] = flux; this.hp = (this.hp + 1) % HIST; if (this.hn < HIST) this.hn++;
    if ((this.frames & 1) === 0) {
      this.port.postMessage({ type: 'level', rms: Math.sqrt(this.sumSq / Math.max(1, this.cnt)), peak: this.peak, flux, thr });
      this.sumSq = 0; this.cnt = 0; this.peak = 0;
    }
  }
}
registerProcessor('onset', OnsetProcessor);
