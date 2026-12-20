import { type Frame } from './detector';

export type MicErrorKind = 'insecure' | 'unsupported' | 'denied' | 'nodevice' | 'busy' | 'other';
export class MicError extends Error { constructor(public kind: MicErrorKind, msg: string) { super(msg); } }

export const MIC_MESSAGES: Record<MicErrorKind, { title: string; text: string }> = {
  insecure: {
    title: 'Потрібне захищене з’єднання',
    text: 'Браузер дозволяє мікрофон лише на HTTPS або на localhost, а ця сторінка відкрита по звичайному HTTP. Обхід: відкрийте її через http://localhost (порт-форвард/ssh -L) або через HTTPS-тунель (наприклад, cloudflared чи ngrok). Тим часом спробуйте «Демо» — синтетичний барабанщик без мікрофона.',
  },
  unsupported: { title: 'Мікрофон недоступний', text: 'Цей браузер не підтримує getUserMedia. Спробуйте свіжий Chrome, Firefox чи Safari. Режим «Демо» працює без мікрофона.' },
  denied: { title: 'Доступ до мікрофона заборонено', text: 'Дозвольте мікрофон для цього сайту (значок замка біля адреси → Мікрофон → Дозволити) і спробуйте ще раз. Аудіо не записується й нікуди не надсилається.' },
  nodevice: { title: 'Мікрофон не знайдено', text: 'Підключіть мікрофон або виберіть пристрій введення в системі та спробуйте знову.' },
  busy: { title: 'Мікрофон зайнятий', text: 'Інший застосунок використовує мікрофон. Закрийте його й спробуйте знову.' },
  other: { title: 'Не вдалося увімкнути мікрофон', text: 'Сталася помилка під час доступу до мікрофона.' },
};

const WORKLET = `
class Bands extends AudioWorkletProcessor {
  constructor() {
    super();
    const sr = sampleRate;
    const bq = (type, f) => {
      const w = 2 * Math.PI * f / sr, c = Math.cos(w), a = Math.sin(w) / (2 * Math.SQRT1_2);
      let b0, b1, b2;
      if (type === 0) { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; } else { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
      const a0 = 1 + a;
      return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: -2 * c / a0, a2: (1 - a) / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
    };
    this.lp150 = bq(0, 150); this.hp150 = bq(1, 150); this.lp2500 = bq(0, 2500); this.hp5k = bq(1, 5000);
    this.acc = [0, 0, 0]; this.n = 0; this.z = 0; this.last = 0; this.blocks = 0;
  }
  run(f, x) {
    const y = f.b0 * x + f.b1 * f.x1 + f.b2 * f.x2 - f.a1 * f.y1 - f.a2 * f.y2;
    f.x2 = f.x1; f.x1 = x; f.y2 = f.y1; f.y1 = y; return y;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i];
      const lo = this.run(this.lp150, x);
      const mid = this.run(this.lp2500, this.run(this.hp150, x));
      const hi = this.run(this.hp5k, x);
      this.acc[0] += lo * lo; this.acc[1] += mid * mid; this.acc[2] += hi * hi;
      if ((x > 0) !== (this.last > 0)) this.z++;
      this.last = x;
    }
    this.n += ch.length; this.blocks++;
    if (this.blocks >= 2) {
      this.port.postMessage({ t: currentTime + ch.length / sampleRate, e: [Math.sqrt(this.acc[0] / this.n), Math.sqrt(this.acc[1] / this.n), Math.sqrt(this.acc[2] / this.n)], c: this.z * sampleRate / (2 * this.n) });
      this.acc = [0, 0, 0]; this.n = 0; this.z = 0; this.blocks = 0;
    }
    return true;
  }
}
registerProcessor('lab-bands', Bands);
`;

export interface Mic {
  ctx: AudioContext;
  path: 'worklet' | 'analyser';
  onFrame: ((f: Frame) => void) | null;
  /** Рівень 0..1 і форма хвилі для індикатора. */
  level(): number;
  wave(buf: Float32Array): void;
  stop(): void;
}

export function checkSupport(): MicError | null {
  if (!window.isSecureContext) return new MicError('insecure', MIC_MESSAGES.insecure.text);
  if (!navigator.mediaDevices?.getUserMedia) return new MicError('unsupported', MIC_MESSAGES.unsupported.text);
  return null;
}

export async function openMic(ctx: AudioContext): Promise<Mic> {
  const bad = checkSupport();
  if (bad) throw bad;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, latency: 0 } as MediaTrackConstraints,
    });
  } catch (e) {
    const n = (e as DOMException).name;
    if (n === 'NotAllowedError' || n === 'SecurityError') throw new MicError('denied', MIC_MESSAGES.denied.text);
    if (n === 'NotFoundError' || n === 'OverconstrainedError') throw new MicError('nodevice', MIC_MESSAGES.nodevice.text);
    if (n === 'NotReadableError' || n === 'AbortError') throw new MicError('busy', MIC_MESSAGES.busy.text);
    throw new MicError('other', MIC_MESSAGES.other.text);
  }
  if (ctx.state === 'suspended') await ctx.resume();
  const src = ctx.createMediaStreamSource(stream);
  const meter = ctx.createAnalyser();
  meter.fftSize = 1024;
  src.connect(meter);
  const silent = ctx.createGain();
  silent.gain.value = 0;
  silent.connect(ctx.destination);

  const self: Mic = {
    ctx, path: 'analyser', onFrame: null,
    level() {
      const b = new Float32Array(meter.fftSize);
      meter.getFloatTimeDomainData(b);
      let s = 0;
      for (const v of b) s += v * v;
      return Math.min(1, Math.sqrt(s / b.length) * 4);
    },
    wave(buf) { meter.getFloatTimeDomainData(buf as Float32Array<ArrayBuffer>); },
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      try { node?.disconnect(); } catch { /* ігноруємо */ }
      try { src.disconnect(); } catch { /* ігноруємо */ }
      stream.getTracks().forEach((t) => t.stop());
    },
  };
  let stopped = false;
  let raf = 0;
  let node: AudioWorkletNode | null = null;

  try {
    if (!ctx.audioWorklet) throw new Error('no worklet');
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    node = new AudioWorkletNode(ctx, 'lab-bands', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 });
    node.port.onmessage = (m: MessageEvent<Frame>) => { if (!stopped) self.onFrame?.(m.data); };
    src.connect(node);
    node.connect(silent);
    self.path = 'worklet';
  } catch {
    // Фолбек (Safari/старі браузери): AnalyserNode + FFT на кожен кадр анімації
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    an.smoothingTimeConstant = 0;
    src.connect(an);
    const spec = new Float32Array(an.frequencyBinCount);
    const hz = ctx.sampleRate / an.fftSize;
    const tick = (): void => {
      if (stopped) return;
      an.getFloatFrequencyData(spec);
      const e: [number, number, number] = [0, 0, 0];
      let sw = 0, sf = 0;
      for (let i = 1; i < spec.length; i++) {
        const f = i * hz;
        const p = 10 ** (spec[i] / 10);
        sw += p; sf += p * f;
        if (f < 150) e[0] += p; else if (f < 2500) e[1] += p; else if (f > 5000) e[2] += p;
      }
      const norm = (x: number): number => Math.sqrt(x) / 16;
      self.onFrame?.({ t: ctx.currentTime, e: [norm(e[0]), norm(e[1]), norm(e[2])], c: sw > 0 ? sf / sw : 0 });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  return self;
}
