import { defineConfig, type Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = '/drum/';

// Генерує dist/sw.js зі списком файлів оболонки та версією кешу, похідною від вмісту збірки.
function swPrecache(): Plugin {
  let outDir = 'dist';
  return {
    name: 'sw-precache',
    apply: 'build',
    configResolved(c) { outDir = resolve(c.root, c.build.outDir); },
    closeBundle() {
      const files: string[] = [];
      const walk = (d: string) => {
        for (const n of readdirSync(d)) {
          const p = join(d, n);
          if (statSync(p).isDirectory()) walk(p); else files.push(relative(outDir, p).split(sep).join('/'));
        }
      };
      walk(outDir);
      const shell = files.filter((f) => f !== 'sw.js' && !f.endsWith('.map')).sort();
      const hash = createHash('sha256');
      for (const f of shell) hash.update(f).update(readFileSync(join(outDir, f)));
      const version = hash.digest('hex').slice(0, 10);
      const list = [BASE, ...shell.map((f) => BASE + f)];
      const tpl = readFileSync(fileURLToPath(new URL('./scripts/sw.template.js', import.meta.url)), 'utf8')
        .replace('__VERSION__', version)
        .replace('__PRECACHE__', JSON.stringify(list));
      if (tpl.includes('__VERSION__') || tpl.includes('__PRECACHE__')) throw new Error('sw placeholders left');
      writeFileSync(join(outDir, 'sw.js'), tpl);
    },
  };
}

// Якщо репозиторій перейменовано, змініть base на '/<нова-назва>/'.
export default defineConfig({
  base: BASE,
  plugins: [swPrecache()],
  // API бази даних (server/); preview успадковує це налаштування.
  server: { proxy: { '/drum/api': 'http://127.0.0.1:8789' } },
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        links: fileURLToPath(new URL('./links/index.html', import.meta.url)),
        'lab-index': fileURLToPath(new URL('./lab/index.html', import.meta.url)),
        labPattern: fileURLToPath(new URL('./lab/pattern/index.html', import.meta.url)),
        'lab-a': fileURLToPath(new URL('./lab/a/index.html', import.meta.url)),
        'lab-c': fileURLToPath(new URL('./lab/c/index.html', import.meta.url)),
        'lab-listen-game': fileURLToPath(new URL('./lab/listen-game/index.html', import.meta.url)),
      },
    },
  },
});
