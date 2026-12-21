// Генерує docs/import-demo.wav: синтетичний барабанний луп 120 BPM, 4 такти, 16 кГц, 8 біт, моно (CC0).
// Лише матеріал для візуальної перевірки імпорту; у збірку не потрапляє.
import { writeFileSync } from 'node:fs';
const SR = 16000, BPM = 120, BARS = 4;
const step = 60 / BPM / 4;
const n = Math.round(SR * step * 16 * BARS);
const x = new Float32Array(n);
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; };
const kick = [0, 10], snare = [4, 12], ghost = [7, 15], hat = [0, 2, 4, 6, 8, 10, 12], open = [14];
const add = (at, len, f) => { const s = Math.round(at * SR); for (let i = 0; i < len * SR && s + i < n; i++) x[s + i] += f(i / SR); };
for (let b = 0; b < BARS; b++) {
  const t0 = b * 16 * step;
  for (const k of kick) add(t0 + k * step, 0.3, (t) => Math.sin(2 * Math.PI * (50 * t + 90 * (1 - Math.exp(-t * 30)) / 30 * 1)) * Math.exp(-t * 12) * 0.9);
  for (const s of snare) add(t0 + s * step, 0.2, (t) => (rnd() * 0.6 + Math.sin(2 * Math.PI * 190 * t) * 0.5) * Math.exp(-t * 22) * 0.8);
  for (const s of ghost) add(t0 + s * step, 0.1, (t) => rnd() * Math.exp(-t * 40) * 0.18);
  let p = 0;
  for (const h of hat) add(t0 + h * step, 0.06, (t) => { const v = rnd(); const o = v - p; p = v; return o * Math.exp(-t * 90) * 0.35; });
  for (const h of open) add(t0 + h * step, 0.3, (t) => { const v = rnd(); const o = v - p; p = v; return o * Math.exp(-t * 12) * 0.3; });
}
const buf = Buffer.alloc(44 + n);
buf.write('RIFF', 0); buf.writeUInt32LE(36 + n, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16);
buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR, 28);
buf.writeUInt16LE(1, 32); buf.writeUInt16LE(8, 34); buf.write('data', 36); buf.writeUInt32LE(n, 40);
for (let i = 0; i < n; i++) buf[44 + i] = Math.max(0, Math.min(255, Math.round(128 + Math.tanh(x[i]) * 120)));
writeFileSync(new URL('../docs/import-demo.wav', import.meta.url), buf);
console.log('ok', buf.length);
