/** «Один активний звук»: старт нового зупиняє попередні (метроном і програвачі). */
const active = new Map<string, () => void>();

export function claim(key: string, stop: () => void): void {
  for (const [k, s] of [...active]) if (k !== key) { active.delete(k); s(); }
  active.set(key, stop);
}
export function release(key: string): void { active.delete(key); }
/** Зупиняє всіх, чий ключ починається з prefix. */
export function stopPrefix(prefix: string): void {
  for (const [k, s] of [...active]) if (k.startsWith(prefix)) { active.delete(k); s(); }
}
