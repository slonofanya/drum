// Перевірка й очищення вхідних записів. Повертає новий об'єкт лише з відомими полями або null.
// Формати повторюють клієнтську санітизацію (src/studio/userPresets.ts, store.ts та лаб-сховища).

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v, lo = -1e12, hi = 1e12) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const numOrNull = (v) => v === null || num(v);
const str = (v, n) => typeof v === 'string' && v.length <= n;
const TRACKS = ['ride', 'hat', 'snare', 'ghost', 'kick'];
const PRESET_RE = /^[\w:.-]{1,80}$/;

/** Копіює перелічені поля, якщо кожне проходить свою перевірку. */
function pick(o, spec) {
  if (!isObj(o)) return null;
  const r = {};
  for (const [k, ok] of Object.entries(spec)) {
    if (!ok(o[k])) return null;
    r[k] = o[k];
  }
  return r;
}

const steps = (a, max) => Array.isArray(a) && a.length === 16 && a.every((x) => Number.isInteger(x) && x >= 0 && x <= max);

function custom(v) {
  if (!Array.isArray(v) || v.length > 8) return null;
  const out = [];
  for (const x of v) {
    const t = pick(x, {
      id: (s) => str(s, 24), sound: (s) => str(s, 24), gain: (n) => num(n, 0, 2), steps: (a) => steps(a, 1),
    });
    if (!t) return null;
    if (Number.isInteger(x.variant) && x.variant > 0 && x.variant < 1000) t.variant = x.variant;
    out.push(t);
  }
  return out;
}

function preset(o, id) {
  const p = pick(o, {
    id: (s) => s === id && s.startsWith('u:'), name: (s) => str(s, 60) && !!s, category: (s) => str(s, 30),
    level: (s) => s === null || ['beginner', 'intermediate', 'advanced'].includes(s), style: (s) => str(s, 30),
    bpm: (n) => num(n, 1, 1000), tags: (a) => Array.isArray(a) && a.length <= 10 && a.every((x) => str(x, 30)),
  });
  if (!p || !isObj(o.tracks) || !TRACKS.every((k) => steps(o.tracks[k], 3))) return null;
  p.tracks = Object.fromEntries(TRACKS.map((k) => [k, o.tracks[k]]));
  if (str(o.sticking, 60) && o.sticking) p.sticking = o.sticking;
  if (o.custom !== undefined) {
    const c = custom(o.custom);
    if (!c) return null;
    p.custom = c;
  }
  if (o.import !== undefined) {
    const n = (x) => num(x, 0, 100000);
    const m = pick(o.import, { method: (s) => ['dsp', 'ai', 'demucs'].includes(s), bpm: n, confidence: n, swing: n, bars: n, bar: n, skipped: n });
    if (!m) return null;
    p.import = m;
  }
  return p;
}

function flags(v) {
  if (!isObj(v)) return null;
  const e = Object.entries(v);
  if (e.length > 32 || !e.every(([k, x]) => /^[a-z0-9_]{1,24}$/.test(k) && typeof x === 'boolean')) return null;
  return Object.fromEntries(e);
}

function studio(o) {
  const s = pick(o, {
    v: (x) => x === 1, presetId: (x) => str(x, 80), bpm: (x) => num(x, 1, 1000), ghostOn: (x) => typeof x === 'boolean', swing: (x) => num(x, 0, 100),
  });
  if (!s) return null;
  for (const k of ['mute', 'solo', 'customMute', 'customSolo']) {
    s[k] = flags(o[k]);
    if (!s[k]) return null;
  }
  return s;
}

const sessionA = (o) => pick(o, {
  date: (n) => num(n, 0), mode: (s) => str(s, 40), bpm: (s) => str(s, 20), hitPct: (n) => num(n), mean: numOrNull, std: numOrNull,
});

const isoDate = (s) => str(s, 40) && Number.isFinite(Date.parse(s));
const sessionB = (o) => pick(o, {
  date: isoDate, presetId: (s) => str(s, 80), track: (s) => TRACKS.includes(s), bpm: num, hitPct: num, meanMs: num, sigmaMs: num,
  g: num, y: num, r: num, extra: num, flams: num,
});

const sessionC = (o) => pick(o, {
  v: (x) => x === 1, id: (s) => str(s, 40), ts: (n) => num(n, 0), bpm: num, mode: (s) => s === 'real' || s === 'demo',
  target: (s) => s === 'quarters' || s === 'eighths', bars: num, hitPct: numOrNull, mean: numOrNull, std: numOrNull,
  missed: num, extra: num, barAcc: (a) => Array.isArray(a) && a.length <= 1000 && a.every((x) => numOrNull(x)),
});

function best(o) {
  if (!isObj(o) || !num(o.score, 0, 1e9)) return null;
  if (o.meta === null || o.meta === undefined) return { score: o.score, meta: null };
  const meta = pick(o.meta, { acc: (n) => num(n, 0, 100), grade: (s) => str(s, 2), date: (s) => str(s, 10) });
  return meta && { score: o.score, meta };
}

const SETTINGS = ['difficulty', 'view', 'tempoPct', 'loop', 'haptics'];
const setting = (o, id) => (SETTINGS.includes(id) && str(o, 20) ? o : null);

const DEVICE = {
  'lab-a.calib': (o) => pick(o, { offsetMs: num, noiseDb: num, sensitivity: num, floor: num, savedAt: num }),
  'lab-b.calib': (o) => pick(o, { offsetMs: num, noiseRms: num, sens: num, tolMs: num, calibrated: (x) => typeof x === 'boolean' }),
  'lab-c.calib': (o) => pick(o, { v: (x) => x === 1, offsetMs: num, noiseDb: numOrNull, noiseFlux: num, sens: num, tolMs: num, calibrated: (x) => typeof x === 'boolean' }),
  'lab-d.latency': (s) => (str(s, 20) ? s : null),
  'lab-d.noise': (s) => (str(s, 200) ? s : null),
  'lab-d.sensitivity': (s) => (str(s, 30) ? s : null),
};

/** id сесії та її власний час — з даних, а не від клієнта. */
const SESSION = {
  'session-a': { clean: sessionA, id: (d) => String(d.date), time: (d) => d.date },
  'session-b': { clean: sessionB, id: (d) => `${d.date}|${d.presetId}|${d.track}`, time: (d) => Date.parse(d.date) },
  'session-c': { clean: sessionC, id: (d) => d.id, time: (d) => d.ts },
};

/** Один запис із запиту → { kind, id, data, at, deleted } або null. */
export function validateChange(c) {
  if (!isObj(c) || !str(c.kind, 20) || !str(c.id, 200) || !c.id) return null;
  const { kind, id } = c;
  const at = num(c.at, 0) ? Math.floor(c.at) : null;
  const session = Object.hasOwn(SESSION, kind) ? SESSION[kind] : null;
  if (session) {
    const data = session.clean(c.data);
    return data && { kind, id: session.id(data), data, at: Math.floor(session.time(data)), deleted: false };
  }
  if (at === null) return null;
  if (kind === 'preset' && c.deleted === true) return PRESET_RE.test(id) ? { kind, id, data: null, at, deleted: true } : null;
  let data = null;
  if (kind === 'preset') data = preset(c.data, id);
  else if (kind === 'studio') data = id === 'state' ? studio(c.data) : null;
  else if (kind === 'd-best') data = PRESET_RE.test(id) ? best(c.data) : null;
  else if (kind === 'd-setting') data = setting(c.data, id);
  else if (kind === 'device') data = Object.hasOwn(DEVICE, id) ? DEVICE[id](c.data) : null;
  return data === null || data === undefined ? null : { kind, id, data, at, deleted: false };
}

export const SCOPES = ['studio', 'lab-a', 'lab-b', 'lab-c', 'lab-d', 'lab-b-device', 'lab-c-device', 'lab-d-device'];

export function validateErase(e) {
  return isObj(e) && SCOPES.includes(e.scope) && num(e.at, 0) ? { scope: e.scope, at: Math.floor(e.at) } : null;
}

export const validDevice = (s) => typeof s === 'string' && /^[a-z0-9-]{8,64}$/.test(s);
