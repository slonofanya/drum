export type Theme = 'auto' | 'light' | 'dark';
const KEY = 'drum:theme';
const ORDER: Theme[] = ['auto', 'light', 'dark'];

export function getTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch { /* ignore */ }
  return 'auto';
}

export function applyTheme(t: Theme): void {
  const root = document.documentElement;
  if (t === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', t);
}

export function cycleTheme(): Theme {
  const next = ORDER[(ORDER.indexOf(getTheme()) + 1) % ORDER.length];
  try {
    if (next === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch { /* ignore */ }
  applyTheme(next);
  return next;
}

export const THEME_LABEL: Record<Theme, string> = { auto: 'Авто', light: 'Світла', dark: 'Темна' };
