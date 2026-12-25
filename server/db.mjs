// База: окремий файл SQLite поза репозиторієм. Лише параметризовані запити.
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const dbPath = () => process.env.DRUM_DB || join(homedir(), '.local', 'share', 'drum', 'drum.db');

/** Які записи стирає кожна область; `device` — лише записи пристрою, що стирає. */
const ERASE = {
  studio: { kinds: ['preset', 'studio'] },
  'lab-a': { kinds: ['session-a'] },
  'lab-b': { kinds: ['session-b'] },
  'lab-c': { kinds: ['session-c'] },
  'lab-d': { kinds: ['d-best', 'd-setting'] },
  'lab-b-device': { kinds: ['device'], prefix: 'lab-b.', device: true },
  'lab-c-device': { kinds: ['device'], prefix: 'lab-c.', device: true },
  'lab-d-device': { kinds: ['device'], prefix: 'lab-d.', device: true },
};
const scopesOf = (kind, id) => Object.keys(ERASE).filter((s) => ERASE[s].kinds.includes(kind) && id.startsWith(ERASE[s].prefix ?? ''));

export function openDb(path = dbPath()) {
  process.umask(0o077);
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  chmodSync(path, 0o600);
  db.exec('PRAGMA journal_mode = WAL');
  if (db.prepare('PRAGMA user_version').get().user_version < 1) {
    db.exec(`BEGIN;
      CREATE TABLE IF NOT EXISTS records(kind TEXT NOT NULL, device TEXT NOT NULL DEFAULT '', id TEXT NOT NULL, data TEXT,
        updated_at INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(kind, device, id));
      CREATE TABLE IF NOT EXISTS erasures(scope TEXT NOT NULL, device TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY(scope, device));
      PRAGMA user_version = 1;
      COMMIT;`);
  }

  const q = {
    get: db.prepare('SELECT data, updated_at FROM records WHERE kind = ? AND device = ? AND id = ?'),
    put: db.prepare('INSERT OR REPLACE INTO records(kind, device, id, data, updated_at, deleted) VALUES (?, ?, ?, ?, ?, ?)'),
    erasedAt: db.prepare('SELECT at FROM erasures WHERE scope = ? AND device = ?'),
    putErasure: db.prepare('INSERT INTO erasures(scope, device, at) VALUES (?, ?, ?) ON CONFLICT(scope, device) DO UPDATE SET at = max(at, excluded.at)'),
    wipe: db.prepare('DELETE FROM records WHERE kind = ? AND device = ? AND substr(id, 1, ?) = ? AND updated_at < ?'),
    list: db.prepare('SELECT id, data, updated_at AS at FROM records WHERE kind = ? AND device = ? AND deleted = 0 ORDER BY updated_at, id'),
    latest: db.prepare('SELECT data FROM records WHERE kind = ? AND device = ? AND deleted = 0 ORDER BY updated_at DESC, id DESC LIMIT ?'),
    tombstones: db.prepare("SELECT id, updated_at AS at FROM records WHERE kind = 'preset' AND deleted = 1"),
    erasures: db.prepare("SELECT scope, at FROM erasures WHERE device = '' OR device = ?"),
    count: db.prepare('SELECT count(*) AS n FROM records WHERE kind = ? AND deleted = 0'),
  };

  function erase({ scope, at }, deviceId, now) {
    const rule = ERASE[scope];
    const device = rule.device ? deviceId : '';
    const t = Math.min(at, now);
    q.putErasure.run(scope, device, t);
    const prefix = rule.prefix ?? '';
    for (const kind of rule.kinds) q.wipe.run(kind, device, prefix.length, prefix, t);
  }

  function apply(c, deviceId, now) {
    const device = c.kind === 'device' ? deviceId : '';
    const at = Math.min(c.at, now); // час із майбутнього обрізається до серверного
    for (const scope of scopesOf(c.kind, c.id)) {
      const e = q.erasedAt.get(scope, ERASE[scope].device ? deviceId : '');
      if (e && at < e.at) return;
    }
    const old = q.get.get(c.kind, device, c.id);
    if (old) {
      if (c.kind.startsWith('session-')) return; // сесії лише додаються
      if (c.kind === 'd-best') { if (c.data.score <= JSON.parse(old.data).score) return; }
      else if (at <= old.updated_at) return;
    }
    q.put.run(c.kind, device, c.id, c.deleted ? null : JSON.stringify(c.data), at, c.deleted ? 1 : 0);
  }

  const parse = (rows) => rows.map((r) => ({ id: r.id, data: JSON.parse(r.data), at: r.at }));
  const last = (kind, n) => q.latest.all(kind, '', n).reverse().map((r) => JSON.parse(r.data));
  const count = (kind) => q.count.get(kind).n;

  return {
    /** Увесь запит — одна транзакція: спершу стирання, потім зміни. */
    sync(deviceId, changes, erasures) {
      const now = Date.now();
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const e of erasures) erase(e, deviceId, now);
        for (const c of changes) apply(c, deviceId, now);
        const snapshot = {
          presets: parse(q.list.all('preset', '')),
          deleted: q.tombstones.all(),
          studio: parse(q.list.all('studio', ''))[0] ?? null,
          sessions: { a: last('session-a', 20), b: last('session-b', 20), c: last('session-c', 50) },
          best: parse(q.list.all('d-best', '')),
          settings: parse(q.list.all('d-setting', '')),
          device: parse(q.list.all('device', deviceId)),
          erasures: q.erasures.all(deviceId),
        };
        const counts = { presets: count('preset'), sessions: count('session-a') + count('session-b') + count('session-c') };
        db.exec('COMMIT');
        return { now, snapshot, counts };
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
