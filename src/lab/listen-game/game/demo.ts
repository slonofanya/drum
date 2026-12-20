import type { HitEvent, Lane } from '../audio/detector';
import { LANES } from '../audio/detector';
import type { Note } from './chart';

const gauss = (): number => { let u = 0; while (u === 0) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); };

/** Синтетичний барабанщик: джитер σ≈15 мс (+рідкі грубі помилки), зсув, ~10 % пропусків, ~8 % хибних барабанів. */
export function simulateDrummer(notes: Note[], tol: number): HitEvent[] {
  const bias = (Math.random() - 0.5) * 0.024;
  const ev: HitEvent[] = [];
  for (const n of notes) {
    if (Math.random() < 0.1) continue;
    const sigma = Math.random() < 0.1 ? 0.05 : 0.015;
    let lane: Lane = n.lane;
    if (Math.random() < 0.08) lane = LANES.filter((l) => l !== n.lane)[Math.floor(Math.random() * 2)];
    const conf = Math.random() < 0.12 ? 0.2 + Math.random() * 0.28 : 0.55 + Math.random() * 0.45;
    ev.push({ t: n.time + bias + gauss() * sigma, lane, conf, level: 0.2 + Math.random() * 0.5, db: [0, 0, 0], centroid: 0 });
  }
  // трохи зайвих ударів
  for (let i = 0; i < 2 && notes.length; i++) {
    const n = notes[Math.floor(Math.random() * notes.length)];
    ev.push({ t: n.time + tol * 3.5, lane: n.lane, conf: 0.8, level: 0.3, db: [0, 0, 0], centroid: 0 });
  }
  return ev.sort((a, b) => a.t - b.t);
}
