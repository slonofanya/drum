import './style.css';
import { mountStudio } from './studio/app';
import { runMigration } from './studio/migrate';

runMigration();
mountStudio(document.getElementById('app')!);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL;
    navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch((e) => console.warn('sw', e));
  });
}
