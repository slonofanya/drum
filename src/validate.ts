export const BPM_MIN = 20;
export const BPM_MAX = 300;

export const clampBpm = (n: number): number => Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(n)));

/** Повертає число BPM або null. */
export function parseBpm(v: string): number | null {
  const s = v.trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n >= BPM_MIN && n <= BPM_MAX ? n : null;
}

export function parseMinutes(v: string): boolean {
  const s = v.trim();
  return s === '' || (/^\d+(\.\d+)?$/.test(s) && Number(s) >= 0);
}

export function today(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
