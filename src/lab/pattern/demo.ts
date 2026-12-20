// Синтетичний барабанщик: подає удари в той самий matcher, що й мікрофон.
import type { HitSource } from './detector';

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r: () => number): number => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());

/** Генерує удари для очікуваних часів: σ≈25 мс, зсув +10 мс, 10 % пропусків, 5 % зайвих, 3 % флемів. */
export function genDemoHits(expected: number[], stepS: number, seed: number): number[] {
  const r = rng(seed), out: number[] = [];
  for (const t of expected) {
    if (r() < 0.1) continue;
    const h = t + 0.01 + gauss(r) * 0.025;
    out.push(h);
    if (r() < 0.03) out.push(h + 0.03 + r() * 0.015);
    if (r() < 0.05) out.push(t + stepS * (0.3 + 0.4 * r()) + (r() < 0.5 ? 0 : stepS));
  }
  return out.sort((a, b) => a - b);
}

export function createDemo(times: number[]): HitSource {
  let i = 0, lastHit = -1;
  const wave = new Float32Array(1024);
  const s: HitSource = {
    kind: 'demo', hits: [], level: 0, thr: 0.06, wave,
    poll(now) {
      while (i < times.length && times[i] <= now) { s.hits.push(times[i]); lastHit = times[i]; i++; }
      const age = now - lastHit;
      s.level = lastHit < 0 ? 0.004 : 0.004 + 0.4 * Math.exp(-age / 0.06);
      for (let k = 0; k < wave.length; k++) wave[k] = (Math.sin(k * 0.21 + now * 40) * 0.8 + (Math.random() - 0.5)) * s.level;
    },
    stop() { /* нічого */ },
  };
  return s;
}
