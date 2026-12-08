/** Синтез ударних на Web Audio без семплів. */
import type { TrackId } from './pattern';

export function noiseBuffer(ctx: AudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 0.5);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function env(ctx: AudioContext, out: AudioNode, t: number, peak: number, dur: number): GainNode {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(out);
  return g;
}

function noise(ctx: AudioContext, buf: AudioBuffer, t: number, dur: number, to: AudioNode): void {
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.connect(to);
  s.start(t, Math.random() * 0.2);
  s.stop(t + dur + 0.02);
}

export function play(ctx: AudioContext, out: AudioNode, buf: AudioBuffer, track: TrackId, t: number): void {
  if (track === 'bd') {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    o.connect(env(ctx, out, t, 1, 0.32));
    o.start(t); o.stop(t + 0.35);
  } else if (track === 'sd' || track === 'gh') {
    const loud = track === 'sd';
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(190, t);
    o.connect(env(ctx, out, t, loud ? 0.45 : 0.1, 0.1));
    o.start(t); o.stop(t + 0.12);
    const f = ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = 1500;
    f.connect(env(ctx, out, t, loud ? 0.7 : 0.16, loud ? 0.2 : 0.07));
    noise(ctx, buf, t, 0.2, f);
  } else {
    const f = ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = 7000;
    f.connect(env(ctx, out, t, 0.32, 0.05));
    noise(ctx, buf, t, 0.06, f);
  }
}
