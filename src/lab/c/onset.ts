/** Детектор ударів: AudioWorklet (кадри 512) → Meyda amplitudeSpectrum → спектральний flux → адаптивний поріг + peak picking. */
const FRAME = 512;
const WORKLET = `
class Tap extends AudioWorkletProcessor {
  constructor(){ super(); this.b = new Float32Array(${FRAME}); this.n = 0; }
  process(inputs){
    const c = inputs[0] && inputs[0][0]; if (!c) return true;
    for (let i = 0; i < c.length; i++) {
      this.b[this.n++] = c[i];
      if (this.n === ${FRAME}) {
        const t = currentTime + (i + 1) / sampleRate - ${FRAME} / sampleRate;
        const d = this.b; this.b = new Float32Array(${FRAME}); this.n = 0;
        this.port.postMessage({ t, d }, [d.buffer]);
      }
    }
    return true;
  }
}
registerProcessor('lab-c-tap', Tap);`;

export interface OnsetOpts { sens: number; noiseFlux: number; noRms: number; speaker: boolean }
export interface FrameInfo { t: number; rms: number; flux: number; thr: number }
type MeydaT = { extract: (f: string, s: Float32Array) => unknown; bufferSize: number; sampleRate: number };

export async function loadMeyda(): Promise<MeydaT> {
  const m = (await import('meyda')).default as unknown as MeydaT;
  return m;
}

export class Onset {
  opts: OnsetOpts = { sens: 50, noiseFlux: 0.5, noRms: 0.003, speaker: true };
  onHit: ((tRaw: number) => void) | null = null;
  onFrame: ((f: FrameInfo) => void) | null = null;
  clickTimes: () => number[] = () => [];
  private node: AudioWorkletNode | null = null;
  private src: MediaStreamAudioSourceNode | null = null;
  private prev: Float32Array | null = null;
  private hist: number[] = [];
  private r1 = 0; private f1 = 0; private f2 = 0; private t1 = 0; private lastHit = -1;
  /** Для калібрування шуму. */
  collect: { flux: number[]; rms: number[] } | null = null;

  constructor(private ctx: AudioContext, private meyda: MeydaT, public stream: MediaStream, public analyser: AnalyserNode) {}

  async start(): Promise<void> {
    this.meyda.bufferSize = FRAME;
    this.meyda.sampleRate = this.ctx.sampleRate;
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    try { await this.ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, 'lab-c-tap', { numberOfInputs: 1, numberOfOutputs: 0 });
    this.node.port.onmessage = (e: MessageEvent<{ t: number; d: Float32Array }>) => this.frame(e.data.t, e.data.d);
    this.src.connect(this.node);
    this.src.connect(this.analyser);
  }

  stop(): void {
    this.node?.port.close(); this.node?.disconnect(); this.src?.disconnect();
    this.stream.getTracks().forEach((t) => t.stop());
    this.node = null; this.src = null;
  }

  threshold(): number {
    const s = this.opts.sens / 100;
    const sorted = [...this.hist].sort((a, b) => a - b);
    const med = sorted.length ? sorted[sorted.length >> 1] : 0;
    let thr = Math.max(med * (1.5 + 4 * (1 - s)), this.opts.noiseFlux * (1.5 + 3 * (1 - s)));
    if (this.opts.speaker) thr *= 1.2;
    return thr;
  }

  private frame(t: number, d: Float32Array): void {
    let e = 0;
    for (let i = 0; i < d.length; i++) e += d[i] * d[i];
    const rms = Math.sqrt(e / d.length);
    const spec = this.meyda.extract('amplitudeSpectrum', d) as Float32Array | null;
    let flux = 0;
    if (spec && this.prev) {
      for (let i = 0; i < spec.length; i++) { const x = Math.log1p(100 * spec[i]) - Math.log1p(100 * this.prev[i]); if (x > 0) flux += x; }
    }
    if (spec) this.prev = Float32Array.from(spec);
    const thr = this.threshold();
    this.collect?.flux.push(flux); this.collect?.rms.push(rms);
    // peak picking: попередній кадр — локальний максимум над порогом
    if (this.f1 > thr && this.f1 >= this.f2 && this.f1 > flux && this.r1 > this.opts.noRms * 1.5) {
      const th = this.t1 + (FRAME / this.ctx.sampleRate) / 2;
      const nearClick = this.opts.speaker && this.clickTimes().some((c) => th - c >= 0 && th - c < 0.03);
      if (th - this.lastHit > 0.06 && !nearClick) { this.lastHit = th; this.onHit?.(th); }
    }
    this.hist.push(flux); if (this.hist.length > 47) this.hist.shift();
    this.f2 = this.f1; this.f1 = flux; this.t1 = t; this.r1 = rms;
    this.onFrame?.({ t, rms, flux, thr });
  }
}
