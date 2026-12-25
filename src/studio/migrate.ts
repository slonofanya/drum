const KEEP = new Set(['drum:studio:v1', 'drum:studio:presets:v1', 'drum:theme', 'drum:studio:ui:v1', 'drum:studio:migrated:v1', 'drum:sync:v1']);

/** Одноразово прибирає дані старих розділів (щоденник, журнал, цілі, рутини, метроном). */
export function runMigration(): void {
  try {
    if (localStorage.getItem('drum:studio:migrated:v1')) return;
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('drum:') && !k.startsWith('drum:lab:') && !KEEP.has(k)) keys.push(k); }
    for (const k of keys) localStorage.removeItem(k);
    localStorage.setItem('drum:studio:migrated:v1', '1');
  } catch { /* сховище недоступне: нічого чистити */ }
}
