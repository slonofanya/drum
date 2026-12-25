import type { Band, Grid, Onset } from './types';

/** Радикс-2 FFT на місці (n — степінь двійки). */
export function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const a = re[i]; re[i] = re[j]; re[j] = a; const b = im[i]; im[i] = im[j]; im[j] = b; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

export const FFT_N = 1024;
export const HOP = 256;
export const BPM_LO = 60;
export const BPM_HI = 190;

export interface Envelopes {
  hop: number; // секунд
  kick: Float32Array; snare: Float32Array; hat: Float32Array;
  /** Сира енергія високої смуги (для відрізнення відкритого хета від закритого). */
  hatE: Float32Array;
  /** Лінійна (без логарифма) сума амплітуд у смугах — для класифікації ударів. */
  lowE: Float32Array; midE: Float32Array;
}

/** Багатосмуговий спектральний flux: <150 Гц, 150–2500 Гц, >5 кГц. Лог-стиснення, half-wave. */
export function envelopes(x: Float32Array, sr: number, progress: (v: number) => void, cancelled: () => boolean): Envelopes {
  const frames = Math.max(0, Math.floor((x.length - FFT_N) / HOP) + 1);
  const kick = new Float32Array(frames), snare = new Float32Array(frames), hat = new Float32Array(frames), hatE = new Float32Array(frames), lowE = new Float32Array(frames), midE = new Float32Array(frames);
  const win = new Float32Array(FFT_N);
  for (let i = 0; i < FFT_N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_N - 1));
  const re = new Float32Array(FFT_N), im = new Float32Array(FFT_N);
  const bin = (hz: number) => Math.max(1, Math.min(FFT_N / 2 - 1, Math.round((hz * FFT_N) / sr)));
  const b1 = bin(150), b2 = bin(2500), b3 = bin(5000), b4 = Math.min(FFT_N / 2 - 1, bin(Math.min(sr / 2 - 100, 16000)));
  const prev = new Float32Array(FFT_N / 2);
  for (let f = 0; f < frames; f++) {
    if (f % 512 === 0) { if (cancelled()) throw new Error('cancelled'); progress(f / frames); }
    const o = f * HOP;
    for (let i = 0; i < FFT_N; i++) { re[i] = x[o + i] * win[i]; im[i] = 0; }
    fft(re, im);
    let k = 0, s = 0, hh = 0, he = 0, lo = 0, mi = 0;
    for (let b = 1; b <= b4; b++) {
      const mag = Math.hypot(re[b], im[b]);
      const l = Math.log1p(mag * 20);
      const d = Math.max(0, l - prev[b]);
      prev[b] = l;
      if (b < b1) { k += d; lo += mag; } else if (b < b2) { s += d; mi += mag; } else if (b >= b3) { hh += d; he += mag; }
    }
    kick[f] = k; snare[f] = s; hat[f] = hh; hatE[f] = he; lowE[f] = lo; midE[f] = mi;
  }
  progress(1);
  return { hop: HOP / sr, kick, snare, hat, hatE, lowE, midE };
}

const median = (a: number[]): number => { const s = [...a].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };

/** Піки з адаптивним порогом median + k·MAD у ковзному вікні. */
export function pickPeaks(env: Float32Array, hop: number, band: Band, minGapSec = 0.045): Onset[] {
  const n = env.length;
  const half = Math.round(0.5 / hop);
  const out: Onset[] = [];
  const gap = Math.max(1, Math.round(minGapSec / hop));
  const near = 3;
  const sorted = [...env].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(n * 0.95)] || 0;
  const floor = p95 * 0.12;
  let last = -gap;
  const win: number[] = [];
  for (let i = 0; i < n; i++) {
    const v = env[i];
    if (v <= floor) continue;
    let isMax = true;
    for (let j = Math.max(0, i - near); j <= Math.min(n - 1, i + near); j++) if (env[j] > v || (env[j] === v && j < i)) { isMax = false; break; }
    if (!isMax || i - last < gap) continue;
    win.length = 0;
    const lo = Math.max(0, i - half), hi = Math.min(n, i + half);
    const step = Math.max(1, Math.floor((hi - lo) / 90));
    for (let j = lo; j < hi; j += step) win.push(env[j]);
    const m = median(win);
    const mad = median(win.map((w) => Math.abs(w - m)));
    if (v < m + 2.2 * mad + floor * 0.5) continue;
    last = i;
    out.push({ t: i * hop, band, s: v });
  }
  return out;
}

const pct = (a: number[], q: number): number => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : 0; };

/**
 * Події: піки загальної лог-огинаючої; кожна подія класифікується за лінійним приростом енергії
 * по смугах (кік / малий / хет), нормованим по 95-му перцентилю смуги. Одна подія може дати кілька ударів.
 */
export function detectEvents(e: Envelopes): Onset[] {
  const c = combined(e);
  const peaks = pickPeaks(c, e.hop, 'snare', 0.05);
  const inc = (arr: Float32Array, i: number): number => {
    let hi = 0, lo = Infinity;
    for (let j = i; j <= Math.min(arr.length - 1, i + 5); j++) hi = Math.max(hi, arr[j]);
    for (let j = Math.max(0, i - 3); j <= i; j++) lo = Math.min(lo, arr[j]);
    return Math.max(0, hi - lo);
  };
  const feats = peaks.map((p) => { const i = Math.round(p.t / e.hop); return { t: p.t, k: inc(e.lowE, i), s: inc(e.midE, i), h: inc(e.hatE, i), i }; });
  const nk = pct(feats.map((f) => f.k), 0.95) || 1, ns = pct(feats.map((f) => f.s), 0.95) || 1, nh = pct(feats.map((f) => f.h), 0.95) || 1;
  const out: Onset[] = [];
  for (const f of feats) {
    const k = f.k / nk, s = f.s / ns, h = f.h / nh;
    if (k >= 0.4) out.push({ t: f.t, band: 'kick', s: k });
    // Малий: чіткий приріст середньої смуги, не «хвіст» кіка; ghost — слабкий, без кіка й хета.
    if ((s >= 0.45 && s > 0.6 * k) || (s >= 0.1 && s < 0.45 && k < 0.3 && h < 0.4)) out.push({ t: f.t, band: 'snare', s });
    if (h >= 0.3) { const o: Onset = { t: f.t, band: 'hat', s: h }; if (isOpenHat(e, f.t)) o.open = true; out.push(o); }
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Відкритий хет: висока смуга ще звучить через ~90 мс. */
export function isOpenHat(e: Envelopes, t: number): boolean {
  const i = Math.round(t / e.hop);
  let peak = 0;
  for (let j = i; j <= Math.min(e.hatE.length - 1, i + 3); j++) peak = Math.max(peak, e.hatE[j]);
  const later = Math.round(0.09 / e.hop);
  let tail = 0, c = 0;
  for (let j = i + later; j <= i + later + 2 && j < e.hatE.length; j++) { tail += e.hatE[j]; c++; }
  return peak > 0 && c > 0 && tail / c > 0.3 * peak;
}

const norm = (a: Float32Array): Float32Array => {
  let m = 0;
  for (const v of a) if (v > m) m = v;
  const o = new Float32Array(a.length);
  if (m > 0) for (let i = 0; i < a.length; i++) o[i] = a[i] / m;
  return o;
};

/** Загальна огинаюча онсетів (нормалізовані смуги). */
export function combined(e: Envelopes): Float32Array {
  const k = norm(e.kick), s = norm(e.snare), h = norm(e.hat);
  const o = new Float32Array(k.length);
  for (let i = 0; i < o.length; i++) o[i] = k[i] + s[i] + 0.5 * h[i];
  return o;
}

export interface Tempo { bpm: number; confidence: number }

/** Темп за автокореляцією огинаючої (60–190 BPM) із мʼяким пріором навколо 120 BPM. */
export function estimateTempo(env: Float32Array, hop: number): Tempo {
  const n = env.length;
  const mean = env.reduce((a, b) => a + b, 0) / (n || 1);
  const x = Float32Array.from(env, (v) => v - mean);
  let r0 = 0;
  for (const v of x) r0 += v * v;
  if (r0 <= 0) return { bpm: 120, confidence: 0 };
  const lagLo = Math.floor(60 / BPM_HI / hop), lagHi = Math.min(n - 1, Math.ceil(60 / BPM_LO / hop) * 2);
  const ac = new Float32Array(lagHi + 2);
  for (let l = Math.max(1, lagLo - 1); l <= lagHi + 1 && l < n; l++) {
    let s = 0;
    for (let i = 0; i + l < n; i++) s += x[i] * x[i + l];
    ac[l] = s / r0;
  }
  // Підсумовуємо кратні лаги (такт ≈ 2×, 4× доби) для стійкості.
  let best = 0, bestScore = -Infinity, bestRaw = 0;
  const scoreAt = (l: number): number => {
    const get = (q: number) => { const i = Math.round(q); return i >= 1 && i < ac.length ? ac[i] : 0; };
    return get(l) + 0.5 * get(2 * l) + 0.25 * get(4 * l);
  };
  const lagMin = Math.max(2, lagLo), lagMax = Math.ceil(60 / BPM_LO / hop);
  for (let l = lagMin; l <= lagMax; l++) {
    const bpm = 60 / (l * hop);
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 120) / 1.1) ** 2);
    const sc = scoreAt(l) * (0.6 + 0.4 * prior);
    if (sc > bestScore) { bestScore = sc; best = l; bestRaw = ac[l]; }
  }
  // Параболічне уточнення
  const a = ac[best - 1] ?? 0, b = ac[best], c = ac[best + 1] ?? 0;
  const den = a - 2 * b + c;
  const off = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0;
  const bpm = 60 / ((best + off) * hop);
  return { bpm, confidence: Math.max(0, Math.min(1, bestRaw * 2.2)) };
}

const at = (env: Float32Array, pos: number): number => {
  const i = Math.floor(pos);
  if (i < 0 || i + 1 >= env.length) return 0;
  const f = pos - i;
  return env[i] * (1 - f) + env[i + 1] * f;
};

/** Підбір темпу й фази 16-ї сітки: максимум суми огинаючої у вузлах сітки. */
export function fitGrid(env: Float32Array, hop: number, bpm0: number): { bpm: number; phase: number; step: number; score: number } {
  let best = { bpm: bpm0, phase: 0, step: 60 / bpm0 / 4, score: -1 };
  const total = env.length;
  for (let d = -3; d <= 3.0001; d += 0.1) {
    const bpm = bpm0 + d;
    if (bpm < BPM_LO || bpm > BPM_HI) continue;
    const stepF = 60 / bpm / 4 / hop;
    const phases = Math.max(8, Math.round(stepF * 2));
    for (let p = 0; p < phases; p++) {
      const ph = (p / phases) * stepF;
      let s = 0, cnt = 0;
      for (let pos = ph; pos < total - 1; pos += stepF) { s += at(env, pos); cnt++; }
      const sc = cnt ? s / cnt : 0;
      if (sc > best.score) best = { bpm, phase: ph * hop, step: stepF * hop, score: sc };
    }
  }
  return best;
}

/** Вибір даунбіта (0..15): кік на «1», малий на «2» і «4». */
export function pickDownbeat(onsets: Onset[], g: { phase: number; step: number }): number {
  const K = new Float64Array(16), S = new Float64Array(16);
  for (const o of onsets) {
    if (o.band === 'hat') continue;
    const n = Math.round((o.t - g.phase) / g.step);
    const i = ((n % 16) + 16) % 16;
    (o.band === 'kick' ? K : S)[i] += o.s;
  }
  let best = 0, bestSc = -Infinity;
  for (let d = 0; d < 16; d++) {
    const sc = K[d] + S[(d + 4) % 16] + S[(d + 12) % 16] - S[d] - S[(d + 8) % 16] + 0.3 * K[(d + 8) % 16];
    if (sc > bestSc) { bestSc = sc; best = d; }
  }
  return best;
}

/** Swing за шкалою рушія: затримка непарних 16-х = swing/200 кроку. */
export function estimateSwing(onsets: Onset[], g: Grid): number {
  let sum = 0, w = 0;
  for (const o of onsets) {
    const x = (o.t - g.phase) / g.step;
    const n = Math.round(x);
    if (n % 2 === 0) continue;
    // Лише ті, що ближче до непарної 16-ї, ніж до сусідньої парної: δ = x − n (відносно прямої сітки).
    const d = x - n;
    if (Math.abs(d) > 0.45) continue;
    sum += d * o.s; w += o.s;
  }
  const odd = w ? sum / w : 0;
  return Math.max(0, Math.min(60, Math.round(odd * 200)));
}

const medOf = (a: number[]): number => { const s = [...a].sort((p, r) => p - r); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/** Дрейф темпу: розкид медіанних зсувів онсетів від вузлів сітки по чвертях фрагмента (у кроках). */
export function tempoDrift(onsets: Onset[], g: { phase: number; step: number }, duration: number): number {
  const parts = 4;
  const bins: number[][] = Array.from({ length: parts }, () => []);
  for (const o of onsets) {
    if (o.band === 'hat') continue;
    const x = (o.t - g.phase) / g.step;
    const d = x - Math.round(x);
    bins[Math.min(parts - 1, Math.floor((o.t / Math.max(duration, 1e-6)) * parts))].push(d);
  }
  const meds = bins.filter((b) => b.length >= 4).map(medOf);
  return meds.length < 2 ? 0 : Math.max(...meds) - Math.min(...meds);
}

/** Евристика «не 4/4»: акценти кіка/малого повторюються радше через 3 долі, ніж через 4. */
export function guessNon44(onsets: Onset[], g: { phase: number; step: number }): boolean {
  const beats = new Map<number, number>();
  for (const o of onsets) {
    if (o.band === 'hat') continue;
    const b = Math.round((o.t - g.phase) / g.step / 4);
    beats.set(b, (beats.get(b) ?? 0) + (o.band === 'kick' ? o.s : 0));
  }
  const keys = [...beats.keys()];
  if (keys.length < 12) return false;
  const lo = Math.min(...keys), n = Math.max(...keys) - lo + 1;
  const a = Float64Array.from({ length: n }, (_, i) => beats.get(lo + i) ?? 0);
  const mean = a.reduce((s, v) => s + v, 0) / n;
  const ac = (l: number): number => { let s = 0; for (let i = 0; i + l < n; i++) s += (a[i] - mean) * (a[i + l] - mean); return s / (n - l); };
  const r3 = ac(3), r4 = ac(4);
  return r3 > 0 && r3 > 1.3 * Math.max(r4, 0) && r3 > 0.25 * ac(0);
}
