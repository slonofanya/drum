export type MicErrorKind = 'insecure' | 'denied' | 'nodevice' | 'busy' | 'unsupported' | 'other';
export class MicError extends Error { constructor(public kind: MicErrorKind) { super(kind); } }

export const MIC_ERRORS: Record<MicErrorKind, string> = {
  insecure: 'Браузер дозволяє мікрофон лише на захищених адресах (HTTPS або localhost), а ця сторінка відкрита по звичайному HTTP. Обхід: відкрий сторінку через localhost (наприклад, SSH-тунель `ssh -L 8080:127.0.0.1:80 сервер` і http://localhost:8080/drum/lab/c/) або через HTTPS-тунель. Без мікрофона можна спробувати Demo-режим.',
  denied: 'Доступ до мікрофона заборонено. Дозволь його в налаштуваннях сайту в браузері й спробуй ще раз — або скористайся Demo-режимом.',
  nodevice: 'Мікрофон не знайдено. Підключи пристрій або скористайся Demo-режимом.',
  busy: 'Мікрофон зайнятий іншим застосунком або недоступний. Закрий інші програми, що його використовують.',
  unsupported: 'Цей браузер не підтримує потрібне API звуку (getUserMedia / AudioWorklet). Скористайся Demo-режимом.',
  other: 'Не вдалося увімкнути мікрофон. Скористайся Demo-режимом.',
};

export async function openMic(): Promise<MediaStream> {
  if (!window.isSecureContext) throw new MicError('insecure');
  if (!navigator.mediaDevices?.getUserMedia) throw new MicError('unsupported');
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, latency: 0 } as MediaTrackConstraints,
    });
  } catch (e) {
    const n = (e as DOMException).name;
    if (n === 'NotAllowedError' || n === 'SecurityError') throw new MicError('denied');
    if (n === 'NotFoundError' || n === 'OverconstrainedError') throw new MicError('nodevice');
    if (n === 'NotReadableError' || n === 'AbortError') throw new MicError('busy');
    throw new MicError('other');
  }
}
