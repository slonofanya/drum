// Калібрування: (1) затримка за 8 клік-ударами, (2) шум кімнати 2 с, (3) чутливість.
import { openInput, playClick, errText, type Input } from './audio';
import { loadCalib, saveCalib, DEFAULT_CALIB, type Calib } from './storage';
import { DEMO_LATENCY, gauss } from './demo';

const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };

export async function openCalibration(root: HTMLElement, o: { demo: boolean; onClose: (notice?: string) => void }): Promise<void> {
  let input: Input;
  try { input = await openInput(o.demo); } catch (e) { o.onClose(errText(e)); return; }
  const cal: Calib = { ...DEFAULT_CALIB, ...(loadCalib() ?? {}) };
  root.innerHTML = `
  <header class="bar"><h1>Калібрування</h1>
    ${o.demo ? '<span class="mic demo"><i></i><b>Демо</b></span>' : '<span class="mic" role="status"><i></i><b>Мікрофон увімкнено</b></span>'}</header>
  <section class="card"><h2>1. Затримка</h2>
    <p>Натисніть «Старт» і вдаряйте точно в 8 кліків (100 BPM). Зсув буде віднято від усіх часів.${o.demo ? ' (Демо: синтетичний барабанщик із затримкою ~28 мс.)' : ''}</p>
    <button class="btn" id="lat">Старт: 8 кліків</button><p class="res" id="latRes">Зараз: ${cal.offsetMs.toFixed(0)} мс</p></section>
  <section class="card"><h2>2. Шум кімнати</h2>
    <p>Помовчіть 2 секунди: поріг детектора підніметься над фоном.</p>
    <button class="btn" id="noi">Виміряти тишу (2 с)</button><p class="res" id="noiRes">Зараз: ${cal.noiseDb.toFixed(0)} дБ</p></section>
  <section class="card"><h2>3. Чутливість</h2>
    <label class="row">Нижча <input type="range" id="sens" min="0" max="100" value="${cal.sensitivity}" aria-label="Чутливість"> Вища</label>
    <div class="meter"><div class="mbar"><i id="mfill"></i></div><span class="flash" id="flash">удар</span></div>
    ${o.demo ? '<button class="btn" id="test">Тест-удар</button>' : '<p>Вдарте — індикатор «удар» має спалахнути.</p>'}</section>
  <div class="actions"><button class="btn primary" id="save">Зберегти</button><button class="btn" id="cancel">Скасувати</button></div>`;
  const $ = <T extends HTMLElement>(id: string) => root.querySelector('#' + id) as T;
  let busy = false, collecting: ((t: number) => void) | null = null, levels: ((rms: number, flux: number) => void) | null = null;
  const apply = () => input.config({ sens: cal.sensitivity, floor: cal.floor, speaker: false, offsetMs: 0 });
  apply();
  const flash = () => { const f = $('flash'); f.classList.add('on'); setTimeout(() => f.classList.remove('on'), 160); };
  input.onOnset = (t) => { flash(); collecting?.(t); };
  input.onLevel = (l) => {
    levels?.(l.rms, l.flux);
    const db = 20 * Math.log10(Math.max(1e-5, l.rms));
    $('mfill').style.width = Math.max(0, Math.min(100, ((db + 60) / 60) * 100)) + '%';
  };
  input.onEnded = () => close('Мікрофон відключено.');
  const close = (n?: string) => { input.stop(); o.onClose(n); };
  $('sens').oninput = (e) => { cal.sensitivity = +(e.target as HTMLInputElement).value; apply(); };
  if (o.demo) $('test').onclick = () => { input.bump(3); flash(); };

  $('lat').onclick = async () => {
    if (busy) return; busy = true;
    const btn = $<HTMLButtonElement>('lat'); btn.disabled = true;
    const ctx = input.ctx, spb = 0.6, start = ctx.currentTime + 1, clicks: number[] = [], hits: number[] = [];
    for (let i = 0; i < 8; i++) { const t = start + i * spb; clicks.push(t); playClick(ctx, t, { accent: i === 0, vol: 0.4 }); if (o.demo) hits.push(t + DEMO_LATENCY + (gauss() * 6) / 1000); }
    collecting = (t) => hits.push(t);
    $('latRes').textContent = 'Вдаряйте разом із кліками…';
    await new Promise((r) => setTimeout(r, (start + 8 * spb + 0.4 - ctx.currentTime) * 1000));
    collecting = null;
    const devs: number[] = [];
    for (const c of clicks) {
      const near = hits.filter((h) => Math.abs(h - c) < 0.3).sort((a, b) => Math.abs(a - c) - Math.abs(b - c))[0];
      if (near !== undefined) devs.push((near - c) * 1000);
    }
    if (devs.length < 4) $('latRes').textContent = `Зафіксовано лише ${devs.length} з 8 ударів — спробуйте ще раз (підвищте чутливість).`;
    else {
      const m = med(devs), mad = med(devs.map((d) => Math.abs(d - m)));
      const keep = devs.filter((d) => Math.abs(d - m) <= Math.max(15, 3 * 1.4826 * mad));
      cal.offsetMs = med(keep);
      $('latRes').textContent = `Затримка: ${cal.offsetMs.toFixed(0)} мс (використано ${keep.length} з 8 ударів)`;
    }
    btn.disabled = false; busy = false;
  };

  $('noi').onclick = async () => {
    if (busy) return; busy = true;
    const btn = $<HTMLButtonElement>('noi'); btn.disabled = true;
    $('noiRes').textContent = 'Тиша… 2 с';
    const rs: number[] = []; let fmax = 0;
    levels = (r, f) => { rs.push(r); fmax = Math.max(fmax, f); };
    await new Promise((r) => setTimeout(r, 2000));
    levels = null;
    if (o.demo) { cal.noiseDb = -58; cal.floor = 8; }
    else if (rs.length) {
      cal.noiseDb = 20 * Math.log10(Math.max(1e-5, rs.reduce((s, x) => s + x, 0) / rs.length));
      cal.floor = Math.max(5, Math.min(400, fmax * 1.3));
    }
    apply();
    $('noiRes').textContent = `Шум: ${cal.noiseDb.toFixed(0)} дБ, поріг-мінімум ${cal.floor.toFixed(0)}`
      + (cal.noiseDb > -35 ? ' — надто шумно: знизьте чутливість або наблизьтесь до мікрофона' : '');
    btn.disabled = false; busy = false;
  };

  $('save').onclick = () => { cal.savedAt = Date.now(); saveCalib(cal); close('Калібрування збережено.'); };
  $('cancel').onclick = () => close();
}
