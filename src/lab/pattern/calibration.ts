import { h } from '../../dom';
import { createMeter } from './grid';
import { createMic, insecure, micError, openStream, type HitSource } from './detector';
import { getCalib, setCalib } from './storage';
import { Player } from './player';

/** Екран калібрування: (a) латентність 8 кліків, (b) шум кімнати 2 с, (c) чутливість. */
export function calibrationView(demo: boolean, done: () => void): { el: HTMLElement; destroy(): void } {
  const calib = getCalib();
  let ctx: AudioContext | null = null, src: HitSource | null = null, raf = 0, dead = false;
  let busy: 'idle' | 'lat' | 'noise' = 'idle';
  let frames: number[] = [];
  const meter = createMeter();
  const status = h('p', { class: 'hint' }, demo ? 'ДЕМО: калібрування симулюється, мікрофон не використовується.' : 'Увімкніть мікрофон, щоб почати.');
  const result = h('p', { class: 'res' }, calib.calibrated ? `Збережено: офсет ${calib.offsetMs.toFixed(0)} мс, шум ${calib.noiseRms.toFixed(3)}` : 'Калібрування ще не виконано (офсет 0, шум 0.01, чутливість 0.5).');
  const micBtn = h('button', { class: 'btn primary', onclick: () => void enable() }, demo ? 'Почати демо' : '🎤 Увімкнути мікрофон');
  const latBtn = h('button', { class: 'btn', disabled: true, onclick: () => void latency() }, '1. Латентність: 8 кліків');
  const noiseBtn = h('button', { class: 'btn', disabled: true, onclick: () => void noise() }, '2. Шум кімнати (2 с тиші)');
  const sens = h('input', { type: 'range', min: 0, max: 100, value: Math.round(calib.sens * 100), 'aria-label': 'Чутливість' }) as HTMLInputElement;
  sens.oninput = () => { setCalib({ sens: +sens.value / 100 }); src?.setSens?.(+sens.value / 100); };

  const tick = (): void => {
    if (dead || !ctx || !src) return;
    src.poll(ctx.currentTime);
    if (demo) { src.level = 0.006 + Math.random() * 0.004; for (let i = 0; i < src.wave.length; i++) src.wave[i] = (Math.random() - 0.5) * 0.02; }
    if (busy === 'noise') frames.push(src.level);
    meter.draw(src);
    raf = requestAnimationFrame(tick);
  };

  async function enable(): Promise<void> {
    if (src) return;
    try {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      await ctx.resume();
      if (demo) {
        const sim: HitSource = { kind: 'demo', hits: [], level: 0.006, thr: 0.03, wave: new Float32Array(1024), poll() {}, stop() {} };
        src = sim;
      } else {
        if (insecure()) throw Object.assign(new Error('insecure'), { name: 'SecurityError' });
        src = createMic(ctx, await openStream(), { offsetMs: 0, noiseRms: calib.noiseRms, sens: calib.sens, headphones: true, own: () => [], mask: false });
      }
      latBtn.disabled = noiseBtn.disabled = false; micBtn.disabled = true;
      status.textContent = '🎤 Мікрофон увімкнено. Пройдіть кроки 1 і 2, потім налаштуйте чутливість.';
      raf = requestAnimationFrame(tick);
    } catch (e) {
      status.textContent = micError(e); status.className = 'hint err';
      void ctx?.close(); ctx = null;
    }
  }

  async function latency(): Promise<void> {
    if (!ctx || !src || busy !== 'idle') return;
    busy = 'lat'; latBtn.disabled = noiseBtn.disabled = true;
    status.textContent = 'Слухайте клік і вдаряйте разом з ним (8 разів)…';
    const bpm = 90, p = new Player({ ctx, bpm, tracks: { ride: [], hat: [], snare: [], ghost: [], kick: [] }, bars: 0, backing: [], onEnd() {} });
    const start = ctx.currentTime + 1.2, gap = 60 / bpm, clicks: number[] = [];
    for (let i = 0; i < 8; i++) { clicks.push(start + i * gap); p.click(start + i * gap, i === 0); }
    src.hits.length = 0;
    const simulated = demo ? clicks.map((c) => c + 0.045 + (Math.random() - 0.5) * 0.02) : [];
    await new Promise((r) => setTimeout(r, (start - ctx!.currentTime + 8 * gap + 0.6) * 1000));
    const hits = demo ? simulated : src.hits.slice();
    const diffs: number[] = [];
    for (const c of clicks) {
      let best: number | null = null;
      for (const hh of hits) if (Math.abs(hh - c) <= 0.15 && (best === null || Math.abs(hh - c) < Math.abs(best - c))) best = hh;
      if (best !== null) diffs.push((best - c) * 1000);
    }
    busy = 'idle'; latBtn.disabled = noiseBtn.disabled = false;
    if (diffs.length < 5) { status.textContent = `Зафіксовано лише ${diffs.length} з 8 ударів — спробуйте ще раз гучніше / підвищте чутливість.`; status.className = 'hint err'; return; }
    diffs.sort((a, b) => a - b);
    const med = diffs[Math.floor(diffs.length / 2)];
    setCalib({ offsetMs: Math.round(med), calibrated: true });
    status.className = 'hint'; status.textContent = `Латентність: ${med.toFixed(0)} мс (${diffs.length} ударів).`;
    result.textContent = `Збережено: офсет ${med.toFixed(0)} мс`;
  }

  async function noise(): Promise<void> {
    if (busy !== 'idle') return;
    busy = 'noise'; frames = []; latBtn.disabled = noiseBtn.disabled = true;
    status.textContent = 'Тиша… 2 секунди';
    await new Promise((r) => setTimeout(r, 2000));
    busy = 'idle'; latBtn.disabled = noiseBtn.disabled = false;
    const sorted = frames.slice().sort((a, b) => a - b);
    const v = sorted.length ? sorted[Math.floor(sorted.length * 0.9)] : 0.01;
    setCalib({ noiseRms: Math.max(0.001, +v.toFixed(4)), calibrated: true });
    status.textContent = `Рівень шуму кімнати: ${v.toFixed(3)}`;
  }

  const el = h('section', { class: 'card' },
    h('h2', {}, 'Калібрування'), status, meter.el,
    h('div', { class: 'col' }, micBtn, latBtn, noiseBtn),
    h('label', { class: 'fld' }, h('span', {}, '3. Чутливість (оранжева лінія — поріг)'), sens),
    result,
    h('button', { class: 'btn primary', onclick: done }, 'Готово'));
  return { el, destroy() { dead = true; cancelAnimationFrame(raf); src?.stop(); void ctx?.close(); } };
}
