export const MAX_SEGMENT_SEC = 600; // 10 хв — ліміт аналізу
export const MAX_FILE_SEC = 1800; // 30 хв — вище не тримаємо в пам'яті
export const MAX_FILE_BYTES = 80 * 1024 * 1024;
export const TARGET_SR = 22050;

export interface Decoded {
  /** Моно PCM @ sampleRate. Оригінальний AudioBuffer не зберігається. */
  mono: Float32Array;
  sampleRate: number;
  duration: number;
  /** Піки для малювання хвилі (min/max на стовпчик). */
  peaks: Float32Array;
}

export class ImportError extends Error {}

const PEAK_COLS = 600;

/** Файл → моно 22,05 кГц. Файл читається в ArrayBuffer, декодується й одразу відпускається. */
export async function decodeFile(file: File): Promise<Decoded> {
  if (!file.size) throw new ImportError('Файл порожній.');
  if (file.size > MAX_FILE_BYTES) throw new ImportError('Файл завеликий (понад 80 МБ). Оберіть коротший.');
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) throw new ImportError('Цей браузер не вміє декодувати аудіо.');
  let buf: AudioBuffer;
  const ctx = new Ctor();
  try {
    const data = await file.arrayBuffer();
    buf = await ctx.decodeAudioData(data);
  } catch (e) {
    if (e instanceof RangeError) throw new ImportError('Файл завеликий для цього пристрою.');
    throw new ImportError('Не вдалося декодувати файл. Підтримуються mp3, wav, m4a, ogg.');
  } finally {
    void ctx.close().catch(() => undefined);
  }
  if (buf.duration > MAX_FILE_SEC) throw new ImportError('Файл задовгий (понад 30 хв). Оберіть коротший.');
  const mono = toMono(buf);
  const sampleRate = TARGET_SR;
  const out = resample(mono, buf.sampleRate, sampleRate);
  return { mono: out, sampleRate, duration: out.length / sampleRate, peaks: peaksOf(out) };
}

function toMono(b: AudioBuffer): Float32Array {
  const n = b.length, c = b.numberOfChannels;
  const out = new Float32Array(n);
  for (let ch = 0; ch < c; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) out[i] += d[i] / c; }
  return out;
}

/** Усереднення в вікні (антиаліасинг) + лінійна інтерполяція. */
export function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return x;
  const ratio = from / to;
  const n = Math.floor(x.length / ratio);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = i * ratio, b = Math.min(x.length, a + ratio);
    const i0 = Math.floor(a), i1 = Math.max(i0 + 1, Math.ceil(b));
    let s = 0;
    for (let j = i0; j < i1 && j < x.length; j++) s += x[j];
    out[i] = s / (i1 - i0);
  }
  return out;
}

function peaksOf(x: Float32Array): Float32Array {
  const p = new Float32Array(PEAK_COLS);
  const per = Math.max(1, Math.floor(x.length / PEAK_COLS));
  for (let c = 0; c < PEAK_COLS; c++) {
    let m = 0;
    for (let i = c * per; i < Math.min(x.length, (c + 1) * per); i++) { const v = Math.abs(x[i]); if (v > m) m = v; }
    p[c] = m;
  }
  return p;
}

/** Малює хвилю з виділеним сегментом. */
export function drawWave(cv: HTMLCanvasElement, peaks: Float32Array, from: number, to: number): void {
  const w = cv.width, hgt = cv.height;
  const g = cv.getContext('2d');
  if (!g) return;
  g.clearRect(0, 0, w, hgt);
  let max = 0;
  for (const v of peaks) if (v > max) max = v;
  const k = max > 0 ? 1 / max : 1;
  for (let x = 0; x < w; x++) {
    const f = x / w;
    const v = peaks[Math.min(peaks.length - 1, Math.floor(f * peaks.length))] * k;
    g.fillStyle = f >= from && f <= to ? '#22d3ee' : '#4a5a7e';
    const hh = Math.max(1, v * hgt * 0.95);
    g.fillRect(x, (hgt - hh) / 2, 1, hh);
  }
}
