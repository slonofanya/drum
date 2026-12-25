// API синхронізації drum. Слухає лише 127.0.0.1; назовні — тільки через nginx (див. docs/deploy.md).
// Вміст запитів не логується.
import { createServer } from 'node:http';
import { openDb } from './db.mjs';
import { validDevice, validateChange, validateErase } from './validate.mjs';

const HOST = '127.0.0.1';
const PORT = Number(process.env.DRUM_PORT) || 8789;
const MAX_BODY = 2 * 1024 * 1024;
const db = openDb();

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size <= MAX_BODY) chunks.push(c); // решту дочитуємо, щоб клієнт отримав відповідь
  }
  return size > MAX_BODY ? null : Buffer.concat(chunks).toString('utf8');
}

async function handle(req, res) {
  const path = (req.url ?? '').split('?')[0];
  // Без CORS; запити зі сторонніх сайтів відхиляються.
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return send(res, 403, { error: 'forbidden' });
  if (req.method === 'GET' && path === '/drum/api/health') return send(res, 200, { ok: true, app: 'drum' });
  if (path !== '/drum/api/sync') return send(res, 404, { error: 'not found' });
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  if ((req.headers['content-type'] ?? '').split(';')[0].trim() !== 'application/json') return send(res, 415, { error: 'json only' });
  const text = await readBody(req);
  if (text === null) return send(res, 413, { error: 'too large' });
  let body;
  try { body = JSON.parse(text); } catch { return send(res, 400, { error: 'bad json' }); }
  if (!body || !validDevice(body.deviceId) || !Array.isArray(body.changes) || !Array.isArray(body.erase)) return send(res, 400, { error: 'bad request' });
  const changes = body.changes.map(validateChange).filter(Boolean); // некоректний запис пропускається
  const erasures = body.erase.map(validateErase).filter(Boolean);
  send(res, 200, { ...db.sync(body.deviceId, changes, erasures), rejected: body.changes.length - changes.length });
}

createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error('request failed:', e?.code ?? e?.name ?? 'error');
    if (!res.headersSent) send(res, 500, { error: 'server error' });
  });
}).listen(PORT, HOST, () => console.log(`drum api: http://${HOST}:${PORT}/drum/api/`));
