// Мікрофон + AnalyserNode + RMS-огинаюча + адаптивний поріг. Головний потік, без AudioWorklet.
export interface HitSource {
  kind: 'mic' | 'demo';
  hits: number[];       // час ударів у шкалі AudioContext (вже з калібрувальним офсетом)
  level: number;        // поточна огинаюча
  thr: number;          // поточний поріг
  wave: Float32Array;   // останній кадр для осцилограми
  poll(now: number): void;
  setSens?(s: number): void;
  stop(): void;
}

export interface MicOpts {
  offsetMs: number; noiseRms: number; sens: number;
  headphones: boolean;           // false → маскувати власні звуки
  own: () => number[];           // часи власних подій (клік/бекінг)
  minGapS?: number;              // refractory
  mask?: boolean;
}

export const insecure = (): boolean => !window.isSecureContext || !navigator.mediaDevices?.getUserMedia;

export function micError(e: unknown): string {
  const n = (e as { name?: string })?.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return 'Доступ до мікрофона заборонено. Дозвольте його в налаштуваннях браузера для цього сайту й спробуйте ще раз.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Мікрофон не знайдено. Підключіть пристрій введення або скористайтеся демо-режимом.';
  if (n === 'NotReadableError' || n === 'AbortError') return 'Мікрофон зайнятий іншою програмою або недоступний. Закрийте її й спробуйте ще раз.';
  return 'Не вдалося увімкнути мікрофон: ' + (n ?? 'невідома помилка');
}

export async function openStream(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1, latency: 0 } as MediaTrackConstraints,
  });
}

export function createMic(ctx: AudioContext, stream: MediaStream, o: MicOpts): HitSource {
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = 1024; an.smoothingTimeConstant = 0;
  src.connect(an);                      // до destination НЕ підключаємо — без луни
  const buf = new Float32Array(an.fftSize);
  let sens = o.sens, noise = Math.max(0.002, o.noiseRms), peak = 0.15;
  let env = 0, prevEnv = 0, prevT = ctx.currentTime, armed = true, armedMax = 0, last = -1;
  const off = o.offsetMs / 1000, gap = o.minGapS ?? 0.05;
  const s: HitSource = {
    kind: 'mic', hits: [], level: 0, thr: 0.05, wave: buf,
    setSens(v) { sens = v; },
    poll(now) {
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const e = Math.sqrt(sum / buf.length);
      const dt = Math.max(0.001, now - prevT);
      env = Math.max(e, env * Math.pow(0.5, dt / 0.03));
      const own = o.mask !== false && !o.headphones;
      const recent = own ? o.own().filter((t) => t > now - 0.3 && t < now + 0.05) : [];
      const k = 0.55 - 0.5 * sens;
      s.thr = Math.max(0.015, noise * 3, noise + k * (peak - noise)) * (own && recent.length ? 1.2 : 1);
      if (armed) {
        if (env < s.thr) noise += 0.01 * (env - noise);
        if (env >= s.thr && env > prevEnv && now - last > gap) {
          const f = env > prevEnv ? Math.min(1, Math.max(0, (s.thr - prevEnv) / (env - prevEnv))) : 1;
          const t = prevT + f * (now - prevT) - off;
          if (!recent.some((r) => t - r >= -0.01 && t - r <= 0.03)) s.hits.push(t);
          last = now; armed = false; armedMax = env;
        }
      } else {
        armedMax = Math.max(armedMax, env);
        if (env < s.thr * 0.6) { peak = Math.min(0.8, Math.max(0.05, 0.6 * peak + 0.4 * armedMax)); armed = true; }
      }
      peak = Math.max(0.05, peak * 0.9995);
      s.level = env; prevEnv = env; prevT = now;
    },
    stop() { try { src.disconnect(); } catch { /* ignore */ } stream.getTracks().forEach((t) => t.stop()); },
  };
  return s;
}
