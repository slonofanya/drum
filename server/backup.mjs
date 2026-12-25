// Узгоджена копія бази: node backup.mjs [файл-копії]
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, existsSync } from 'node:fs';
import { dbPath } from './db.mjs';

process.umask(0o077);
const src = dbPath();
const target = process.argv[2] || `${src.replace(/\.db$/, '')}-${new Date().toISOString().replace(/[:.]/g, '-')}.backup.db`;
if (!existsSync(src)) { console.error('Бази ще немає.'); process.exit(1); }
if (existsSync(target)) { console.error('Файл копії вже існує.'); process.exit(1); }
const db = new DatabaseSync(src);
db.prepare('VACUUM INTO ?').run(target);
db.close();
chmodSync(target, 0o600);
console.log(`Копію збережено: ${target}`);
