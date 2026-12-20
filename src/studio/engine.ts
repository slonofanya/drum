import { clampBpm, TRACKS, type TrackId, type Tracks } from './presets';
import type { Flags, Volumes } from './store';
import { sampleBased, type CustomTrack } from './code/custom';
import { voice } from './code/strudelVoice';

const LOOKAHEAD = 0.1; // секунд
const LOOKAHEAD_HIDDEN = 1.2; // секунд, коли вкладка прихована (таймери тротляться до ~1 с)
const TICK_MS = 25;
const GHOST_VEL = 0.22;

export interface Mix {
  ghostOn: boolean; mute: Flags; solo: Flags; volumes: Volumes; swing: number;
  customMute: Record<string, boolean>; customSolo: Record<string, boolean>;
}

/** Чи є хоч один solo серед наших і кастомних треків. */
export const anySolo = (mix: Mix): boolean => TRACKS.some((k) => mix.solo[k]) || Object.values(mix.customSolo).some(Boolean);

/** Множник гучності за рівнем клітинки: 1 звичайна, 2 акцент, 3 тиха. */
export const LEVEL_VEL = [0, 1, 1.3, 0.35];

/** Чи грає доріжка за правилами mute/solo/ghost (solo перемагає mute). */
export function audible(t: TrackId, mix: Mix): boolean {
  if (t === 'ghost' && !mix.ghostOn) return false;
  return anySolo(mix) ? mix.solo[t] : !mix.mute[t];
}

/** Те саме для кастомного треку за id. */
export function audibleCustom(id: string, mix: Mix): boolean {
  return anySolo(mix) ? !!mix.customSolo[id] : !mix.customMute[id];
}

export const audioSupported = (): boolean =>
  typeof window !== 'undefined' && !!(window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext);

/** Власний рушій студії: один AudioContext, lookahead-планувальник, синтез без семплів. */
export class StudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private timer = 0;
  private next = 0;
  private step = 0;
  private queue: { step: number; time: number }[] = [];
  private lookahead = LOOKAHEAD;
  private bpm = 174;
  playing = false;

  constructor(private getTracks: () => Tracks, private getMix: () => Mix, private getCustom: () => CustomTrack[] = () => []) {}

  get state(): AudioContextState | 'none' { return this.ctx ? this.ctx.state : 'none'; }

  setBpm(b: number): void { this.bpm = clampBpm(b); voice.setBpm(this.bpm); } // діє з наступного запланованого кроку

  /** Створює або відновлює контекст; викликати з обробника жесту. */
  async ensure(): Promise<boolean> {
    if (!audioSupported()) return false;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.2;
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.8;
      comp.connect(this.master).connect(this.ctx.destination);
      this.bus = comp;
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') { try { await this.ctx.resume(); } catch { /* ігноруємо */ } }
    this.syncCustom();
    return true;
  }
  private bus: AudioNode | null = null;

  /** Підключає рушій Strudel, коли з'являється кастомний трек (лише після жесту, коли контекст уже є). */
  syncCustom(): void {
    const c = this.getCustom();
    if (!this.ctx || !this.bus || !c.length) return;
    void voice.init(this.ctx, this.bus).then(() => { if (this.getCustom().some((t) => sampleBased(t.sound))) void voice.loadSamples(); });
  }

  async start(): Promise<boolean> {
    if (this.playing) return true;
    if (!(await this.ensure()) || !this.ctx) return false;
    this.playing = true;
    this.step = 0;
    this.queue = [];
    this.next = this.ctx.currentTime + 0.06;
    this.tick();
    this.timer = window.setInterval(() => this.tick(), TICK_MS);
    return true;
  }

  stop(): void {
    if (this.timer) window.clearInterval(this.timer);
    this.timer = 0;
    this.playing = false;
    this.queue = [];
    voice.silenceAll();
  }

  /** У прихованій вкладці таймери тротляться: збільшуємо наперед заплановану частину. */
  setHidden(hidden: boolean): void {
    this.lookahead = hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD;
    if (this.playing) this.tick();
  }

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return;
    // Відставання (згорнута вкладка): пропускаємо кроки без накопичення.
    if (this.next < ctx.currentTime - 0.05) this.next = ctx.currentTime + 0.02;
    // Викидаємо прострочені кроки, які вже не потрібні візуалу (черга лишається обмеженою і у фоні).
    while (this.queue.length > 1 && this.queue[1].time <= ctx.currentTime - 0.5) this.queue.shift();
    while (this.next < ctx.currentTime + this.lookahead) {
      const dur = 60 / this.bpm / 4;
      // Swing: непарні 16-ті (індекс 1,3,…) зсуваються пізніше; наступний крок не зсувається.
      const at = this.next + (this.step % 2 === 1 ? this.getMix().swing / 100 * dur * 0.5 : 0);
      this.schedule(this.step, at, dur);
      this.queue.push({ step: this.step, time: at });
      this.next += dur;
      this.step = (this.step + 1) % 16;
    }
  }

  private schedule(step: number, time: number, dur: number): void {
    const tracks = this.getTracks();
    const mix = this.getMix();
    for (const t of TRACKS) if (tracks[t][step] && audible(t, mix)) this.voice(t, time, (LEVEL_VEL[tracks[t][step]] ?? 1) * mix.volumes[t]);
    for (const c of this.getCustom()) if (c.steps[step] && audibleCustom(c.id, mix)) voice.play(c, time, dur);
  }

  /** Поточний крок для малювання playhead за часом контексту; -1, якщо нічого не грає. */
  currentStep(): number {
    if (!this.ctx || !this.playing) return -1;
    const c = this.ctx;
    // Компенсація затримки виводу (Bluetooth тощо), 0…0.5 с.
    const lat = Math.min(0.5, Math.max(0, (c.outputLatency || 0) + (c.baseLatency || 0)));
    const now = c.currentTime - lat;
    while (this.queue.length > 1 && this.queue[1].time <= now) this.queue.shift();
    const q = this.queue[0];
    return q && q.time <= now ? q.step : -1;
  }

  /** Миттєве прев'ю при кліку по клітинці. */
  async preview(t: TrackId, level = 1): Promise<void> {
    if (!(await this.ensure()) || !this.ctx) return;
    if (!audible(t, this.getMix())) return;
    this.voice(t, this.ctx.currentTime + 0.005, (LEVEL_VEL[level] ?? 1) * this.getMix().volumes[t]);
  }

  /** Прев'ю кастомного треку. */
  async previewCustom(c: CustomTrack): Promise<void> {
    if (!(await this.ensure()) || !this.ctx) return;
    if (!audibleCustom(c.id, this.getMix())) return;
    voice.play(c, this.ctx.currentTime + 0.005, 60 / this.bpm / 4);
  }

  private env(g: GainNode, t0: number, peak: number, dur: number): void {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  }

  private noiseSrc(t0: number, dur: number): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.start(t0, Math.random() * 0.5);
    s.stop(t0 + dur + 0.02);
    return s;
  }

  private voice(t: TrackId, t0: number, vel = 1): void {
    const ctx = this.ctx;
    const out = this.bus;
    if (!ctx || !out) return;
    const nodes: AudioNode[] = [];
    let alive = 0;
    // Розчіплюємо вузли голосу, коли закінчились усі його джерела.
    const track = <T extends AudioScheduledSourceNode>(src: T): T => {
      alive++;
      nodes.push(src);
      src.addEventListener('ended', () => { if (--alive === 0) for (const n of nodes) n.disconnect(); }, { once: true });
      return src;
    };
    const gain = (peak: number, dur: number) => { const g = ctx.createGain(); this.env(g, t0, Math.max(0.0002, peak * vel), dur); g.connect(out); nodes.push(g); return g; };
    if (t === 'kick') {
      const o = track(ctx.createOscillator());
      o.type = 'sine';
      o.frequency.setValueAtTime(160, t0);
      o.frequency.exponentialRampToValueAtTime(52, t0 + 0.04);
      o.frequency.exponentialRampToValueAtTime(38, t0 + 0.3);
      o.connect(gain(1, 0.32));
      o.start(t0); o.stop(t0 + 0.34);
    } else if (t === 'snare' || t === 'ghost') {
      const v = t === 'ghost' ? GHOST_VEL : 1;
      const o = track(ctx.createOscillator());
      o.type = 'triangle';
      o.frequency.setValueAtTime(t === 'ghost' ? 260 : 190, t0);
      o.frequency.exponentialRampToValueAtTime(t === 'ghost' ? 170 : 120, t0 + 0.08);
      o.connect(gain(0.55 * v, t === 'ghost' ? 0.07 : 0.14));
      o.start(t0); o.stop(t0 + 0.16);
      const n = track(this.noiseSrc(t0, 0.2));
      const bp = ctx.createBiquadFilter(); nodes.push(bp);
      bp.type = 'bandpass';
      bp.frequency.value = t === 'ghost' ? 2600 : 1800;
      bp.Q.value = 0.8;
      n.connect(bp).connect(gain(0.8 * v, t === 'ghost' ? 0.06 : 0.17));
    } else if (t === 'hat') {
      const n = track(this.noiseSrc(t0, 0.06));
      const hp = ctx.createBiquadFilter(); nodes.push(hp);
      hp.type = 'highpass';
      hp.frequency.value = 7600;
      n.connect(hp).connect(gain(0.45, 0.05));
    } else {
      const n = track(this.noiseSrc(t0, 0.26));
      const bp = ctx.createBiquadFilter(); nodes.push(bp);
      bp.type = 'bandpass';
      bp.frequency.value = 9000;
      bp.Q.value = 0.6;
      const hp = ctx.createBiquadFilter(); nodes.push(hp);
      hp.type = 'highpass';
      hp.frequency.value = 6000;
      n.connect(bp).connect(hp).connect(gain(0.4, 0.24));
    }
  }
}
