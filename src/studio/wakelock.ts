/** Не даємо екрану гаснути під час відтворення: Screen Wake Lock, інакше беззвучне відео з canvas-потоку (iOS < 16.4). */
interface Sentinel { released: boolean; release(): Promise<void>; addEventListener(t: 'release', f: () => void): void }
type WakeNav = Navigator & { wakeLock?: { request(t: 'screen'): Promise<Sentinel> } };

export interface WakeLock { acquire(): void; release(): void }

export function createWakeLock(isPlaying: () => boolean): WakeLock {
  let want = false;
  let sentinel: Sentinel | null = null;
  let pending = false;
  let video: HTMLVideoElement | null = null;

  const fallbackOn = (): void => {
    try {
      if (!video) {
        const cv = document.createElement('canvas');
        cv.width = cv.height = 2;
        const stream = (cv as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream?.(1);
        if (!stream) return;
        cv.getContext('2d')?.fillRect(0, 0, 2, 2);
        const v = document.createElement('video');
        v.muted = true; v.loop = true; v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true');
        v.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:0;top:0';
        v.srcObject = stream;
        document.body.append(v);
        video = v;
      }
      void video.play().catch(() => { /* ігноруємо */ });
    } catch { /* ігноруємо */ }
  };
  const fallbackOff = (): void => { try { video?.pause(); } catch { /* ігноруємо */ } };

  const request = async (): Promise<void> => {
    const wl = (navigator as WakeNav).wakeLock;
    if (!wl) { fallbackOn(); return; }
    if (sentinel && !sentinel.released) return;
    if (pending) return;
    pending = true;
    try {
      const s = await wl.request('screen');
      if (!want) { void s.release().catch(() => {}); return; }
      sentinel = s;
      s.addEventListener('release', () => { if (sentinel === s) sentinel = null; });
    } catch { /* відмова: мовчки */ } finally { pending = false; }
  };

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && want && isPlaying()) void request();
  });

  return {
    acquire() { want = true; void request(); },
    release() {
      want = false;
      const s = sentinel;
      sentinel = null;
      if (s) void s.release().catch(() => {});
      fallbackOff();
    },
  };
}
