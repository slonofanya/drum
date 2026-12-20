// Мікрофон + AudioWorklet (або «демо»-вхід без мікрофона). Звук лише аналізується в браузері.
import workletUrl from './worklet.ts?worker&url';

export interface Level { rms: number; flux: number; thr: number }
export interface Cfg { sens: number; floor: number; speaker: boolean; offsetMs: number }
export interface Input {
  ctx: AudioContext;
  mic: boolean;
  onOnset: ((t: number, strength: number) => void) | null;
  onLevel: ((l: Level) => void) | null;
  onEnded: (() => void) | null;
  config(c: Partial<Cfg>): void;
  click(t: number): void;
  bump(strength: number): void;
  stop(): void;
}

export function secureProblem(): string | null {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    return 'Браузер дозволяє мікрофон лише у безпечному контексті (HTTPS або localhost), а ця сторінка відкрита по звичайному HTTP. '
      + 'Що робити: відкрийте сторінку через http://localhost (наприклад, «ssh -L 8080:адреса:80 сервер»), через HTTPS-тунель або HTTPS reverse-proxy. '
      + 'Без мікрофона можна спробувати «Демо» — синтетичний барабанщик.';
  }
  if (typeof AudioWorkletNode === 'undefined') return 'Цей браузер не підтримує AudioWorklet — детектор не запуститься. Спробуйте свіжий Chrome, Edge або Safari.';
  return null;
}

export function errText(e: unknown): string {
  const n = (e as { name?: string })?.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Доступ до мікрофона заборонено. Дозвольте його в налаштуваннях сайту (значок замка біля адреси) і спробуйте ще раз.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Мікрофон не знайдено. Підключіть вхідний пристрій і спробуйте ще раз.';
  if (n === 'NotReadableError') return 'Мікрофон зайнятий іншою програмою.';
  return 'Не вдалося запустити аудіо: ' + ((e as Error)?.message || String(e));
}

export function playClick(ctx: BaseAudioContext, t: number, o: { accent?: boolean; vol: number; freq?: number }): void {
  const osc = ctx.createOscillator(), g = ctx.createGain();
  osc.frequency.value = o.freq ?? (o.accent ? 1900 : 1300);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(o.vol, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
  osc.connect(g).connect(ctx.destination);
  osc.start(t); osc.stop(t + 0.05);
}

export async function openInput(demo: boolean): Promise<Input> {
  const ctx = new AudioContext({ latencyHint: 'interactive' });
  void ctx.resume(); // у межах жесту користувача
  if (demo) {
    let energy = 0;
    const inp: Input = {
      ctx, mic: false, onOnset: null, onLevel: null, onEnded: null,
      config() {}, click() {}, bump(s) { energy = Math.max(energy, Math.min(1, 0.3 + s * 0.2)); },
      stop() { clearInterval(timer); void ctx.close(); },
    };
    const timer = window.setInterval(() => {
      energy *= 0.8;
      inp.onLevel?.({ rms: energy * 0.4 + Math.random() * 0.002, flux: energy * 120 + Math.random() * 3, thr: 30 });
    }, 40);
    return inp;
  }
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, latency: 0 } as MediaTrackConstraints,
    });
    await ctx.audioWorklet.addModule(workletUrl);
  } catch (e) { void ctx.close(); throw e; }
  const src = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'onset', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
  const mute = ctx.createGain(); mute.gain.value = 0;
  src.connect(node); node.connect(mute).connect(ctx.destination);
  const cfg: Cfg = { sens: 50, floor: 10, speaker: false, offsetMs: 0 };
  const push = () => node.port.postMessage({ type: 'cfg', sens: cfg.sens, floor: cfg.floor, speaker: cfg.speaker, offset: cfg.offsetMs / 1000 });
  push();
  const inp: Input = {
    ctx, mic: true, onOnset: null, onLevel: null, onEnded: null,
    config(c) { Object.assign(cfg, c); push(); },
    click(t) { node.port.postMessage({ type: 'click', t }); },
    bump() {},
    stop() {
      node.port.onmessage = null;
      stream.getTracks().forEach((tr) => { tr.onended = null; tr.stop(); });
      try { src.disconnect(); node.disconnect(); } catch { /* вже від'єднано */ }
      void ctx.close();
    },
  };
  node.port.onmessage = (e: MessageEvent) => {
    const m = e.data;
    if (m.type === 'onset') inp.onOnset?.(m.t, m.s);
    else if (m.type === 'level') inp.onLevel?.({ rms: m.rms, flux: m.flux, thr: m.thr });
  };
  stream.getTracks().forEach((tr) => { tr.onended = () => inp.onEnded?.(); });
  return inp;
}
