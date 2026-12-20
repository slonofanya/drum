import { OnsetDetector, LANE_COLOR, LANE_LABEL, type Frame, type HitEvent } from './audio/detector';
import { Clock } from './audio/clock';
import { openMic, MicError, MIC_MESSAGES, type Mic } from './audio/mic';
import { store } from './storage';
import { h } from './ui/dom';

const median = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Екран калібрування: затримка (8 кліків), шум кімнати (3 с), чутливість. У demo нічого не пишеться. */
export function calibrationScreen(root: HTMLElement, demo: boolean, done: () => void): () => void {
  let ctx: AudioContext | null = null;
  let mic: Mic | null = null;
  let clock: Clock | null = null;
  let sink: ((f: Frame) => void) | null = null;
  let det: OnsetDetector | null = null;
  let raf = 0;
  let alive = true;

  const lat = h('p', { class: 'mut' }, demo ? 'Демо: значення умовні й не зберігаються.' : store.latency() === null ? 'Ще не виміряно.' : `Збережено: ${store.latency()} мс`);
  const latInput = h('input', { class: 'lg-num', type: 'number', min: -50, max: 600, step: 1, 'aria-label': 'Затримка, мс', placeholder: 'мс' });
  const noiseOut = h('p', { class: 'mut' }, store.noise() ? 'Шум збережено.' : 'Ще не виміряно.');
  const status = h('div', { 'aria-live': 'polite' });
  const bar = h('i'); const thr = h('u'); thr.style.left = '0%';
  const meter = h('div', { class: 'lg-meterbar', role: 'meter', 'aria-label': 'Рівень входу' }, bar, thr);
  const lastHit = h('p', { class: 'mut' }, 'Вдарте по барабану чи плеснуть — тут з’явиться тип удару.');
  const sens = h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: String(store.sensitivity()), 'aria-label': 'Чутливість' });
  const btnLat = h('button', { class: 'lg-btn primary', type: 'button' }, 'Виміряти (8 кліків)');
  const btnNoise = h('button', { class: 'lg-btn primary', type: 'button' }, 'Виміряти шум (3 с)');
  const btnDone = h('button', { class: 'lg-btn primary', type: 'button', onclick: () => finish() }, 'Готово');

  const setStatus = (t: string, kind: 'ok' | 'bad' | '' = ''): void => { status.replaceChildren(h('p', { class: kind ? `lg-${kind}` : '' }, t)); };

  async function ensure(): Promise<boolean> {
    if (demo) return true;
    if (mic) return true;
    try {
      ctx = new AudioContext({ latencyHint: 'interactive' });
      mic = await openMic(ctx);
    } catch (e) {
      const k = e instanceof MicError ? e.kind : 'other';
      setStatus(`${MIC_MESSAGES[k].title}. ${MIC_MESSAGES[k].text}`, 'bad');
      void ctx?.close(); ctx = null;
      return false;
    }
    clock = new Clock(ctx);
    clock.start();
    det = new OnsetDetector({ sens: store.sensitivity(), noise: noiseFor() });
    mic.onFrame = (f) => {
      sink?.(f);
      const e = det!.push(f);
      if (e) onHit(e);
    };
    const buf = new Float32Array(1024);
    const loop = (): void => {
      if (!alive || !mic) return;
      const lv = mic.level();
      bar.style.width = `${Math.round(lv * 100)}%`;
      thr.style.left = `${Math.min(100, det!.gateLevel() * 4 * 100)}%`;
      mic.wave(buf);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return true;
  }
  function noiseFor(): [number, number, number] | null {
    const n = store.noise();
    return n && mic && n.path === mic.path ? n.v : null;
  }
  function onHit(e: HitEvent): void {
    lastHit.textContent = `Удар: ${LANE_LABEL[e.lane]}, впевненість ${Math.round(e.conf * 100)}%`;
    lastHit.style.color = LANE_COLOR[e.lane];
  }

  btnLat.onclick = async (): Promise<void> => {
    btnLat.disabled = true;
    if (demo) {
      setStatus('Демо: вимірюю…');
      await new Promise((r) => setTimeout(r, 700));
      lat.textContent = 'Демо: затримка 38 мс (6/8 кліків).';
      setStatus('Готово (демо)', 'ok'); btnLat.disabled = false; return;
    }
    if (!(await ensure()) || !ctx || !clock || !mic) { btnLat.disabled = false; return; }
    setStatus('Слухаю кліки… піднесіть динамік ближче до мікрофона, збільште гучність.');
    const ld = new OnsetDetector({ sens: 0.85, noise: noiseFor() });
    const t0 = ctx.currentTime + 0.5;
    const times = Array.from({ length: 8 }, (_, i) => t0 + i * 0.6);
    const found: (number | null)[] = times.map(() => null);
    times.forEach((t) => clock!.at(t, (tt) => clock!.click(tt, true)));
    sink = (f) => {
      const e = ld.push(f);
      if (!e) return;
      times.forEach((t, i) => { if (found[i] === null && e.t >= t && e.t < t + 0.5) found[i] = (e.t - t) * 1000; });
    };
    await new Promise((r) => setTimeout(r, (t0 - ctx!.currentTime + 8 * 0.6 + 0.2) * 1000));
    sink = null;
    const got = found.filter((x): x is number => x !== null);
    if (got.length < 4) {
      setStatus(`Почуто лише ${got.length}/8 кліків. Збільште гучність, піднесіть динамік до мікрофона або введіть затримку вручну (в навушниках: 0).`, 'bad');
    } else {
      const m = Math.round(median(got));
      store.setLatency(m);
      lat.textContent = `Збережено: ${m} мс (${got.length}/8 кліків)`;
      setStatus(`Затримка ${m} мс`, 'ok');
    }
    btnLat.disabled = false;
  };

  btnNoise.onclick = async (): Promise<void> => {
    btnNoise.disabled = true;
    if (demo) {
      setStatus('Демо: слухаю тишу…');
      await new Promise((r) => setTimeout(r, 800));
      noiseOut.textContent = 'Демо: шум кімнати низький.';
      setStatus('Готово (демо)', 'ok'); btnNoise.disabled = false; return;
    }
    if (!(await ensure()) || !mic) { btnNoise.disabled = false; return; }
    setStatus('Тиша 3 секунди… не торкайтеся барабанів.');
    const samples: [number, number, number][] = [];
    sink = (f) => { samples.push([...f.e]); };
    await new Promise((r) => setTimeout(r, 3000));
    sink = null;
    const q = (i: number): number => { const s = samples.map((x) => x[i]).sort((a, b) => a - b); return s[Math.floor(s.length * 0.95)] ?? 0; };
    const v: [number, number, number] = [q(0), q(1), q(2)];
    store.setNoise({ path: mic.path, v });
    det = new OnsetDetector({ sens: Number(sens.value), noise: v });
    const loud = Math.max(...v) > 0.02;
    noiseOut.textContent = `Шум (95%): низ ${v[0].toFixed(4)}, середина ${v[1].toFixed(4)}, верх ${v[2].toFixed(4)}`;
    setStatus(loud ? 'Занадто гучно: збільште чутливість лише після того, як зменшите шум, або відійдіть від джерел шуму.' : 'Кімната тиха — добре.', loud ? 'bad' : 'ok');
    btnNoise.disabled = false;
  };

  sens.oninput = (): void => {
    const v = Number(sens.value);
    if (!demo) store.setSensitivity(v);
    if (det) det.sens = v;
  };

  const finish = (): void => { dispose(); done(); };
  const dispose = (): void => {
    alive = false;
    cancelAnimationFrame(raf);
    clock?.stop();
    mic?.stop();
    void ctx?.close();
    mic = null; ctx = null;
  };

  const manual = h('button', { class: 'lg-btn', type: 'button', onclick: () => {
    const v = Number(latInput.value);
    if (latInput.value === '' || !Number.isFinite(v)) return setStatus('Введіть число (мс).', 'bad');
    if (!demo) store.setLatency(v);
    lat.textContent = `${demo ? 'Демо: ' : 'Збережено: '}${Math.round(v)} мс`;
  } }, 'Застосувати');

  root.replaceChildren(h('div', { class: 'lg-screen' },
    h('div', { class: 'lg-head' }, h('h1', {}, 'Калібрування'), demo && h('span', { class: 'lg-badge' }, 'ДЕМО')),
    h('p', { class: 'mut' }, 'Аудіо обробляється лише в браузері й нікуди не записується.'),
    h('div', { class: 'lg-card' }, h('h2', {}, '1. Затримка'),
      h('p', { class: 'mut' }, 'Програю 8 кліків; мікрофон має їх «почути». Медіана різниці = зсув, який віднімається від усіх ударів.'),
      btnLat, lat, h('div', { class: 'lg-row' }, h('div', { class: 'grow' }, latInput), manual)),
    h('div', { class: 'lg-card' }, h('h2', {}, '2. Шум кімнати'), btnNoise, noiseOut),
    h('div', { class: 'lg-card' }, h('h2', {}, '3. Чутливість'), meter, sens,
      h('div', { class: 'lg-row mut' }, h('span', {}, 'менше хибних'), h('span', { class: 'grow' }), h('span', {}, 'вловлює тихіше')), lastHit),
    status,
    h('div', { class: 'lg-row' }, btnDone),
  ));
  if (!demo) void ensure();
  return dispose;
}
